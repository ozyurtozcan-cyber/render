# frozen_string_literal: true
#
# Lens - SketchUp sahnesini görüntüleyici protokolüne çevirir.
#
# SketchUp'ın yapısı olduğu gibi korunur:
#   * "def"  = bir bileşen tanımı (veya grup tanımı, ya da modelin kökü).
#              Kendi yüzeyleri (üçgen ağları) ve alt örnek listesi vardır.
#   * "inst" = bir tanımın yerleştirilmiş örneği (grup / bileşen), 4x4 matrisli.
# Böylece aynı bileşenin 500 kopyası tek bir geometri olarak gider, bir örnek
# taşındığında yalnızca 16 sayılık matrisi gönderilir.
#
# Birimler: SketchUp içte inç kullanır; protokol metre kullanır.
# Eksenler: SketchUp gibi Z yukarı.
#
# Geometri ikili (binary) WebSocket çerçevesiyle gider (bkz. docs/protokol.md):
#   [uint32 başlık uzunluğu][JSON başlık, 4'e hizalı][ham tamponlar]
# Konumlar float32, normaller int8, indisler uint16/uint32.

require 'json'

module LensRender
  module SceneExporter
    INCH = 0.0254
    ROOT_ID = 'root'

    module_function

    def def_id(defn)
      defn.nil? ? ROOT_ID : "d#{defn.entityID}"
    end

    def inst_id(inst)
      "i#{inst.entityID}"
    end

    def mat_id(mat)
      mat.nil? ? nil : "m#{mat.entityID}"
    end

    def tag_id(entity)
      layer = entity.respond_to?(:layer) ? entity.layer : nil
      layer.nil? ? nil : "l#{layer.entityID}"
    end

    # entities.parent -> Sketchup::Model ise kök, değilse tanım.
    def owner_id(entities)
      parent = entities.parent
      parent.is_a?(Sketchup::ComponentDefinition) ? def_id(parent) : ROOT_ID
    end

    # Bir örneğin yerel matrisi (16 sayı, sütun öncelikli, öteleme metre).
    # inv: örnek bir düzenleme bağlamındaysa dünya -> yerel ters dönüşüm.
    def local_matrix(inst, inv = nil)
      tr = inst.transformation
      matrix_m(inv ? inv * tr : tr)
    end

    # Geom::Transformation (inç) -> protokol matrisi (öteleme metre).
    def matrix_m(tr)
      a = tr.to_a.map(&:to_f)
      a[12] *= INCH
      a[13] *= INCH
      a[14] *= INCH
      a
    end

    # Protokol matrisi -> Geom::Transformation (inç).
    def transformation_from_m(a)
      b = a.dup
      b[12] /= INCH
      b[13] /= INCH
      b[14] /= INCH
      Geom::Transformation.new(b)
    end

    # ------------------------------------------------------------------
    # Düzenleme bağlamı (active_path).
    #
    # Kullanıcı bir grubun/bileşenin içine girdiğinde SketchUp, gerçek
    # SketchUp 2027 ölçümüne göre:
    #   * yoldaki örneklerin (active_path) transformation'ını BİRİM matris verir;
    #   * yoldaki HER tanımın içindeki öğeleri (yüzler, alt örnekler) o tanıma
    #     kadar birikmiş dönüşümle, yani dünya koordinatında verir. Bu yalnızca
    #     en içteki (etkin) tanım için değil, iç içe yolun üst tanımları için de
    #     geçerlidir.
    # Bu sınıf yoldaki örneklerin gerçek yerel matrislerini ve her yol tanımı
    # için dünya -> yerel ters dönüşümünü tutar.
    #
    # Yoldaki örneklerin gerçek matrisi bağlam açıkken SketchUp'tan okunamaz;
    # sırasıyla şuralardan bulunur: önbellekte bilinen son matris, bağlama
    # adım adım girerken kaydedilen edit_transform'lar, en içteki örnek için
    # edit_transform'un kendisi.
    # ------------------------------------------------------------------
    class EditContext
      IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1].map(&:to_f).freeze

      attr_reader :path

      def initialize
        reset
      end

      def reset
        @path = []
        @ids = []
        @local = {}   # inst_id => protokol matrisi (gerçek yerel)
        @inv = {}     # def_id => Geom::Transformation (dünya -> o tanımın yereli)
        @records = {} # [inst_id, ...] => o yol açıkken okunan edit_transform
      end

      def active?
        !@path.empty?
      end

      # Yoldaki bir örnek mi? Öyleyse gerçek yerel matrisi, değilse nil.
      def path_matrix(inst_id)
        @local[inst_id]
      end

      # Bu öğe listesinin koordinatlarını yerele çeviren ters dönüşüm (yoksa nil).
      def inverse_for(entities)
        return nil if @inv.empty?
        @inv[SceneExporter.owner_id(entities)]
      end

      # Bir örneğin matrisi bağlam dışında değişti: onu içeren kayıtlar eskidi.
      def forget(inst_id)
        @records.delete_if { |k, _| k.include?(inst_id) }
      end

      # Yol değiştiyse yeniden hesaplar ve eski yolu döndürür; değişmediyse nil.
      # known: inst_id -> bilinen gerçek matris (protokol dizisi) ya da nil.
      def update(model, known)
        path = current_path(model)
        return nil if same_path?(path)
        old = @path
        @path = path
        @ids = path.map { |e| SceneExporter.inst_id(e) }
        @local = {}
        @inv = {}
        compute(model, known) unless path.empty?
        old
      end

      private

      def current_path(model)
        return [] unless model.respond_to?(:active_path)
        (model.active_path || []).to_a
      rescue StandardError
        []
      end

      def same_path?(path)
        path.length == @path.length && path.each_with_index.all? { |e, i| e.equal?(@path[i]) }
      end

      def compute(model, known)
        et = model.edit_transform
        @records[@ids.dup] = et
        acc = Geom::Transformation.new # yoldaki gerçek dönüşümlerin birikimi
        last = @path.length - 1
        @path.each_with_index do |inst, k|
          tr =
            if k == last
              # En içteki örnek: edit_transform her zaman günceldir.
              acc.inverse * et
            else
              from_known(known, @ids[k]) || from_records(k) || Geom::Transformation.new(IDENTITY.dup)
            end
          acc = k == last ? et : acc * tr
          @local[@ids[k]] = SceneExporter.matrix_m(tr)
          defn = inst.respond_to?(:definition) ? inst.definition : nil
          @inv[SceneExporter.def_id(defn)] = acc.inverse if defn
        end
      end

      def from_known(known, id)
        m = known.call(id)
        m && SceneExporter.transformation_from_m(m)
      end

      def from_records(k)
        a = k.zero? ? Geom::Transformation.new : @records[@ids[0...k]]
        b = @records[@ids[0..k]]
        a && b ? a.inverse * b : nil
      end
    end

    def hidden?(entity)
      entity.respond_to?(:hidden?) && entity.hidden?
    end

    def instance?(entity)
      entity.is_a?(Sketchup::Group) || entity.is_a?(Sketchup::ComponentInstance)
    end

    # Bir örneğin "yapısal" durumu (tanım + malzeme + gizlilik + etiket).
    # Yalnızca matris değiştiyse hafif "xf" mesajı, diğer durumlarda üst tanım
    # yeniden gönderilir.
    def instance_signature(inst)
      [def_id(inst.definition), mat_id(inst.material), hidden?(inst), tag_id(inst)]
    end

    def material_message(mat)
      c = mat.color
      msg = {
        t: 'mat',
        id: mat_id(mat),
        name: mat.respond_to?(:display_name) ? mat.display_name : mat.name,
        c: [c.red, c.green, c.blue],
        a: mat.respond_to?(:alpha) ? mat.alpha.to_f.round(3) : 1.0
      }
      msg[:tex] = true if mat.respond_to?(:texture) && mat.texture
      msg
    end

    # Etiketin gerçek görünürlüğü: kendisi ve bulunduğu tüm klasörler görünür mü.
    def layer_visible?(layer)
      return false if layer.respond_to?(:visible?) && !layer.visible?
      folder = layer.respond_to?(:folder) ? layer.folder : nil
      depth = 0
      while folder && depth < 64
        return false if folder.respond_to?(:visible?) && !folder.visible?
        folder = folder.respond_to?(:folder) ? folder.folder : nil
        depth += 1
      end
      true
    end

    def tags_message(model)
      items = {}
      model.layers.each { |l| items["l#{l.entityID}"] = layer_visible?(l) }
      { t: 'tags', items: items }
    end

    # ------------------------------------------------------------------
    # Kesit düzlemleri ve sahneye özel gizleme
    # ------------------------------------------------------------------

    MAX_SECTIONS = 6
    MAX_PAGE_HIDDEN = 4000

    # SketchUp'ta şu an etkin kesit düzlemleri, dünya koordinatında (metre):
    # [a, b, c, d] ile a*x + b*y + c*z + d = 0. Normal görünen tarafa bakar
    # (SketchUp'taki ok yönü). Görünüm > Kesit kesimleri kapalıysa boş liste.
    def active_sections(model)
      ro = model.respond_to?(:rendering_options) ? model.rendering_options : nil
      return [] if ro && ro['DisplaySectionCuts'] == false
      out = []
      root = model.entities.respond_to?(:active_section_plane) ? model.entities.active_section_plane : nil
      out << world_plane(root, nil) if root
      model.definitions.each do |d|
        break if out.size >= MAX_SECTIONS
        next if d.respond_to?(:image?) && d.image?
        sp = d.entities.respond_to?(:active_section_plane) ? d.entities.active_section_plane : nil
        next unless sp
        world_transforms(d, 0).each do |tr|
          out << world_plane(sp, tr)
          break if out.size >= MAX_SECTIONS
        end
      end
      out.compact.uniq
    rescue StandardError
      []
    end

    # Bir tanımın modeldeki tüm yerleşimlerinin dünya dönüşümleri (az sayıda).
    def world_transforms(defn, depth)
      return [] if depth > 6 || !defn.respond_to?(:instances)
      list = []
      defn.instances.each do |inst|
        parent = inst.parent
        local = inst.respond_to?(:local_transformation) ? inst.local_transformation : inst.transformation
        if parent.is_a?(Sketchup::ComponentDefinition)
          world_transforms(parent, depth + 1).each { |p| list << (p * local) }
        else
          list << local
        end
        break if list.size >= MAX_SECTIONS
      end
      list
    end

    def world_plane(sp, tr)
      a, b, c, d = sp.get_plane.map(&:to_f)
      n = Geom::Vector3d.new(a, b, c)
      len = Math.sqrt(a * a + b * b + c * c)
      return nil if len < 1e-9
      p0 = Geom::Point3d.new(-d * a / (len * len), -d * b / (len * len), -d * c / (len * len))
      if tr
        n = n.transform(tr)
        p0 = p0.transform(tr)
      end
      l = Math.sqrt(n.x * n.x + n.y * n.y + n.z * n.z)
      return nil if l < 1e-9
      nx = n.x / l
      ny = n.y / l
      nz = n.z / l
      dm = -(nx * p0.x + ny * p0.y + nz * p0.z) * INCH
      [nx.round(6), ny.round(6), nz.round(6), dm.round(5)]
    end

    # Sahnenin gizlediği etiketler (sahne etiket durumunu saklıyorsa), etiket
    # klasörleri dahil. nil: sahne etiketlere dokunmuyor.
    def page_hidden_tags(model, page)
      return nil unless page.respond_to?(:use_hidden_layers?) && page.use_hidden_layers?
      hidden = {}
      (page.respond_to?(:layers) ? page.layers : []).each { |l| hidden[l.entityID] = true }
      folders = {}
      if page.respond_to?(:layer_folders)
        (page.layer_folders || []).each { |f| folders[f.entityID] = true }
      end
      model.layers.each do |l|
        next if hidden[l.entityID]
        f = l.respond_to?(:folder) ? l.folder : nil
        depth = 0
        while f && depth < 64
          if folders[f.entityID]
            hidden[l.entityID] = true
            break
          end
          f = f.respond_to?(:folder) ? f.folder : nil
          depth += 1
        end
      end
      hidden.keys.map { |id| "l#{id}" }.sort
    rescue StandardError
      nil
    end

    # Sahnenin gizlediği grup/bileşen örnekleri. nil: sahne gizli nesne saklamıyor.
    def page_hidden_instances(page)
      uses = (page.respond_to?(:use_hidden_objects?) && page.use_hidden_objects?) ||
             (page.respond_to?(:use_hidden_geometry?) && page.use_hidden_geometry?)
      return nil unless uses && page.respond_to?(:hidden_entities)
      ids = []
      page.hidden_entities.each do |e|
        ids << inst_id(e) if instance?(e)
        break if ids.size >= MAX_PAGE_HIDDEN
      end
      ids.sort
    rescue StandardError
      nil
    end

    # SketchUp kamerası -> protokol.
    # Sahne (Page) kamerası: Lens sahne kartlarının küçük resmi bu bakışla çizilir.
    def page_camera(cam)
      return nil unless cam
      out = { eye: point_m(cam.eye), target: point_m(cam.target),
              up: [cam.up.x.to_f, cam.up.y.to_f, cam.up.z.to_f], fov: cam.fov.to_f, persp: cam.perspective? ? true : false }
      out[:fovh] = cam.fov_is_height? if cam.respond_to?(:fov_is_height?)
      out[:h] = cam.height.to_f * INCH if !out[:persp] && cam.respond_to?(:height)
      out[:eye] = out[:eye].map { |v| v.round(4) }
      out[:target] = out[:target].map { |v| v.round(4) }
      out[:up] = out[:up].map { |v| v.round(5) }
      out
    rescue StandardError
      nil
    end

    def camera_message(view)
      cam = view.camera
      msg = {
        t: 'cam',
        eye: point_m(cam.eye),
        target: point_m(cam.target),
        up: [cam.up.x.to_f, cam.up.y.to_f, cam.up.z.to_f],
        fov: cam.fov.to_f,
        persp: cam.perspective?
      }
      msg[:h] = cam.height.to_f * INCH if !msg[:persp] && cam.respond_to?(:height)
      # Ufuk çizgisinin aynı yerde olması için görüş açısının hangi kenara göre
      # ölçüldüğü ve SketchUp penceresinin en/boy oranı da gider.
      msg[:fovh] = cam.fov_is_height? if cam.respond_to?(:fov_is_height?)
      if view.respond_to?(:vpwidth) && view.vpheight.to_i.positive?
        msg[:aspect] = (view.vpwidth.to_f / view.vpheight.to_f).round(5)
      end
      msg
    end

    # SketchUp Gölgeler panelindeki güneş: yön (model ekseninde, kuzey açısı
    # dahil), konum ve saat. Saat, SketchUp'ın gösterdiği yerel saattir.
    def sun_message(model)
      return nil unless model.respond_to?(:shadow_info)
      si = model.shadow_info
      dir = si['SunDirection']
      msg = { t: 'sun' }
      msg[:dir] = [dir.x.to_f, dir.y.to_f, dir.z.to_f] if dir
      msg[:lat] = si['Latitude'].to_f
      msg[:lon] = si['Longitude'].to_f
      msg[:north] = si['NorthAngle'].to_f
      msg[:tz] = si['TZOffset'].to_f
      city = si['City'].to_s
      msg[:city] = city unless city.empty?
      t = si['ShadowTime']
      if t.respond_to?(:getutc)
        u = t.getutc # SketchUp yerel saati UTC alanlarında tutar
        msg[:date] = [u.year, u.month, u.day, u.hour, u.min]
      end
      msg[:shadows] = si['DisplayShadows'] ? true : false
      msg
    rescue StandardError
      nil
    end

    def point_m(pt)
      [pt.x.to_f * INCH, pt.y.to_f * INCH, pt.z.to_f * INCH]
    end

    # İkili çerçeve gövdesi: başlık + tamponlar.
    def encode_binary(header, buffers)
      offset = 0
      chunks = []
      buffers.each do |b|
        header_ref = b[:ref]
        header_ref[b[:key]] = offset
        pad = (4 - (b[:data].bytesize % 4)) % 4
        chunks << b[:data]
        chunks << ("\0" * pad).b if pad.positive?
        offset += b[:data].bytesize + pad
      end
      json = JSON.generate(header).b
      json_pad = (4 - ((4 + json.bytesize) % 4)) % 4
      json << (' ' * json_pad).b
      out = [json.bytesize].pack('V').b
      out << json
      chunks.each { |c| out << c }
      out
    end

    # ------------------------------------------------------------------
    # Bir tanımı parça parça dışa aktaran iş.
    #
    # SketchUp'ı dondurmamak için her `step` çağrısı verilen süre dolunca
    # bırakır, bir sonraki adımda kaldığı yerden devam eder. Çok büyük
    # tanımlar birden çok "part" çerçevesine bölünür; görüntüleyici son
    # parça (final) gelince hepsini birden uygular.
    # ------------------------------------------------------------------
    class DefJob
      PART_TRIS = 60_000

      attr_reader :id, :frames, :child_defs, :tris

      # xf_cache: { inst_id => [matris, imza, örnek] }
      # context: EditContext (kullanıcı bir grubun içindeyse koordinat düzeltmesi)
      def initialize(model, id, entities, xf_cache, context = nil)
        @model = model
        @id = id
        @entities = entities
        @items = entities.to_a
        @pos = 0
        @xf_cache = xf_cache
        @context = context
        @frames = []
        @child_defs = []
        @tris = 0
        @part = 0
        @done = false
        reset_buffer
      end

      def done?
        @done
      end

      # Süre bitene ya da iş tamamlanana kadar çalışır. Tamamlandıysa true.
      def step(deadline)
        return true if @done
        inv = @context&.inverse_for(@entities)
        count = 0
        while @pos < @items.length
          e = @items[@pos]
          @pos += 1
          process(e, inv)
          emit(false) if @buf_tris >= PART_TRIS
          count += 1
          next unless (count & 31).zero?
          break if Process.clock_gettime(Process::CLOCK_MONOTONIC) > deadline
        end
        if @pos >= @items.length
          emit(true)
          @done = true
        end
        @done
      end

      private

      def reset_buffer
        @by_key = {}
        @children = []
        @buf_tris = 0
      end

      def process(e, inv)
        return if e.respond_to?(:valid?) && !e.valid?
        if e.is_a?(Sketchup::Face)
          return if SceneExporter.hidden?(e)
          n = add_face(e, inv)
          @buf_tris += n
          @tris += n
        elsif SceneExporter.instance?(e)
          defn = e.definition
          return if defn.nil? || (defn.respond_to?(:image?) && defn.image?)
          iid = SceneExporter.inst_id(e)
          # Yoldaki (açık) örneğin transformation'ı SketchUp'ta birim görünür.
          m = @context&.path_matrix(iid) || SceneExporter.local_matrix(e, inv)
          @xf_cache[iid] = [m, SceneExporter.instance_signature(e), e]
          return if SceneExporter.hidden?(e)
          child = { id: iid, def: SceneExporter.def_id(defn), m: m }
          mid = SceneExporter.mat_id(e.material)
          child[:mat] = mid if mid
          tid = SceneExporter.tag_id(e)
          child[:tag] = tid if tid
          @children << child
          @child_defs << defn
        end
      end

      # Yüzeyi üçgenler. Yüzey düzlemsel olduğu için tek normal yeterli.
      def add_face(face, inv)
        mat = face.material || face.back_material
        mid = SceneExporter.mat_id(mat)
        tid = SceneExporter.tag_id(face)
        b = (@by_key[[mid, tid]] ||= { mat: mid, tag: tid, p: [], n: [], i: [] })
        mesh = face.mesh(0)
        mesh.transform!(inv) if inv
        nrm = face.normal
        nrm = nrm.transform(inv).normalize if inv
        nx = (nrm.x.to_f * 127).round
        ny = (nrm.y.to_f * 127).round
        nz = (nrm.z.to_f * 127).round
        p = b[:p]
        nb = b[:n]
        base = p.length / 3
        mesh.points.each do |pt|
          p << pt.x.to_f * INCH << pt.y.to_f * INCH << pt.z.to_f * INCH
          nb << nx << ny << nz
        end
        idx = b[:i]
        count = 0
        mesh.polygons.each do |poly|
          next if poly.length < 3
          a = base + poly[0].abs - 1
          (1...(poly.length - 1)).each do |k|
            idx << a << (base + poly[k].abs - 1) << (base + poly[k + 1].abs - 1)
            count += 1
          end
        end
        count
      end

      def emit(final)
        meshes = []
        buffers = []
        @by_key.each_value do |b|
          vc = b[:p].length / 3
          wide = vc > 65_535
          h = { vc: vc, ic: b[:i].length }
          h[:mat] = b[:mat] if b[:mat]
          h[:tag] = b[:tag] if b[:tag]
          h[:i32] = true if wide
          buffers << { ref: h, key: :p, data: b[:p].pack('e*') }
          buffers << { ref: h, key: :n, data: b[:n].pack('c*') }
          buffers << { ref: h, key: :i, data: b[:i].pack(wide ? 'V*' : 'v*') }
          meshes << h
        end
        header = { t: 'def', id: @id, part: @part, final: final, meshes: meshes, children: @children }
        @frames << SceneExporter.encode_binary(header, buffers)
        @part += 1
        reset_buffer
      end
    end
  end
end
