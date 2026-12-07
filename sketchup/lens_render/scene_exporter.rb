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
require 'fileutils'
require 'tmpdir'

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
      # Dokulu malzemede mat.color dokunun gerçek ortalamasından çok açık çıkabiliyor
      # (gri halı: 211 yerine SketchUp'ta ~116). Doku desteği gelene kadar dokudan
      # örnekleyip ortalamasını kullan.
      rgb = (mat.respond_to?(:texture) && mat.texture && texture_average(mat.texture)) || [c.red, c.green, c.blue]
      msg = {
        t: 'mat',
        id: mat_id(mat),
        name: mat.respond_to?(:display_name) ? mat.display_name : mat.name,
        c: rgb,
        a: mat.respond_to?(:alpha) ? mat.alpha.to_f.round(3) : 1.0
      }
      tex = mat.respond_to?(:texture) ? mat.texture : nil
      if tex
        # Gerçek doku (v1 Adım 2): ölçü metre; resim dosyası görüntüleyici isteyince hazırlanır (doku_dosyasi).
        msg[:tex] = true
        msg[:tw] = (tex.width.to_f * INCH).round(5)
        msg[:th] = (tex.height.to_f * INCH).round(5)
      end
      if mat.respond_to?(:get_attribute)
        lib = mat.get_attribute(LENS_DICT, 'lib')
        msg[:lib] = lib if lib.is_a?(String) && !lib.empty?
        r = mat.get_attribute(LENS_DICT, 'r')
        msg[:r] = r.to_f.round(3) if r.is_a?(Numeric)
        msg[:isik] = true if mat.get_attribute(LENS_DICT, 'isik') # armatürün ışık veren yüzü (gece parlar)
      end
      msg
    end

    LENS_DICT = 'LensRender'

    # Lens armatürü: tanımın "isik" özniteliği {tip, k, guc, aci}, örnekteki aynı öznitelik üstüne yazılır.
    def isik_bilgisi(inst, defn)
      d = defn.respond_to?(:get_attribute) ? defn.get_attribute(LENS_DICT, 'isik') : nil
      return nil unless d.is_a?(String)
      h = (@isik_cache ||= {})[d] ||= JSON.parse(d)
      o = inst.respond_to?(:get_attribute) ? inst.get_attribute(LENS_DICT, 'isik') : nil
      o.is_a?(String) ? h.merge(JSON.parse(o)) : h
    rescue StandardError
      nil
    end
    # SketchUp dokularının görüntüleyiciye verilen kopyaları: geçici klasörde, Lens açılınca temizlenir
    # (Özcan: dosya birikmesin; kütüphaneye ya da proje yanına yazılmaz).
    DOKU_DIR = File.join(Dir.tmpdir, 'Lens', 'doku')

    # Malzemenin dokusunu (renklendirme dahil) geçici klasöre bir kez yazar, adresini döndürür.
    def doku_dosyasi(mat)
      tex = mat.respond_to?(:texture) ? mat.texture : nil
      return nil unless tex
      imza = [tex.respond_to?(:filename) ? tex.filename.to_s : '', tex.respond_to?(:image_width) ? tex.image_width : 0,
              tex.respond_to?(:image_height) ? tex.image_height : 0, mat.color.to_a.inspect,
              mat.respond_to?(:colorize_type) ? mat.colorize_type : 0].join('|')
      ad = "#{mat.entityID}_#{imza.hash.abs.to_s(36)}.png"
      yol = File.join(DOKU_DIR, ad)
      unless File.file?(yol)
        FileUtils.mkdir_p(DOKU_DIR)
        rep = begin
          tex.image_rep(true)
        rescue ArgumentError
          tex.image_rep
        end
        rep.save_file(yol)
      end
      "/doku/#{ad}"
    rescue StandardError
      nil
    end

    # Ön ya da arka yüzün doku koordinatları için yardımcı (UVHelper). Okunamazsa nil.
    def uv_helper(face, front)
      @tw ||= Sketchup.create_texture_writer
      face.get_UVHelper(front, !front, @tw)
    rescue StandardError
      nil
    end

    # Dokunun 16x16 noktadan örneklenmiş ortalama rengi (renklendirme dahil,
    # saydam pikseller sayılmaz). Okunamazsa nil: çağıran mat.color'a döner.
    TEX_SAMPLES = 16
    def texture_average(tex)
      return nil unless tex.respond_to?(:image_rep)
      rep = begin
        tex.image_rep(true)
      rescue ArgumentError
        tex.image_rep
      end
      return nil unless rep.respond_to?(:color_at_uv)
      n = TEX_SAMPLES
      r = g = b = w = 0.0
      n.times do |i|
        n.times do |j|
          col = rep.color_at_uv((i + 0.5) / n, (j + 0.5) / n)
          next unless col
          a = col.alpha / 255.0
          next if a < 0.05
          r += col.red * a
          g += col.green * a
          b += col.blue * a
          w += a
        end
      end
      return nil if w <= 0
      [(r / w).round, (g / w).round, (b / w).round]
    rescue StandardError
      nil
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

    # SketchUp kamerası -> protokol.
    # Sahne (Page) kamerası: Lens sahne kartlarının küçük resmi bu bakışla çizilir.
    def page_camera(cam)
      return nil unless cam
      out = { eye: point_m(cam.eye), target: point_m(cam.target),
              up: [cam.up.x.to_f, cam.up.y.to_f, cam.up.z.to_f], fov: cam.fov.to_f, persp: cam.perspective? ? true : false }
      out[:fovh] = cam.fov_is_height? if cam.respond_to?(:fov_is_height?)
      out[:h] = cam.height.to_f * INCH if !out[:persp] && cam.respond_to?(:height)
      frame_extras(cam, out)
      out[:eye] = out[:eye].map { |v| v.round(4) }
      out[:target] = out[:target].map { |v| v.round(4) }
      out[:up] = out[:up].map { |v| v.round(5) }
      out
    rescue StandardError
      nil
    end

    # Kadrajı değiştiren kamera ayarları (Testçi: bazı sahnelerde Lens ~%20 geniş):
    # sabit en/boy oranı (SketchUp'ta gri şeritli kadraj) ve 2B yakınlaştırma/kaydırma
    # (iki noktalı perspektifte). Yoksa gönderilmez.
    def frame_extras(cam, out)
      ar = cam.respond_to?(:aspect_ratio) ? cam.aspect_ratio.to_f : 0.0
      out[:ar] = ar.round(5) if ar.positive?
      if cam.respond_to?(:is_2d?) && cam.is_2d?
        s = cam.scale_2d.to_f
        out[:s2d] = s.round(5) if s.positive? && (s - 1.0).abs > 1e-4
        c = cam.center_2d
        out[:c2d] = [c.x.to_f.round(5), c.y.to_f.round(5)] if c && (c.x.to_f.abs > 1e-6 || c.y.to_f.abs > 1e-6)
      end
      out
    rescue StandardError
      out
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
      frame_extras(cam, msg)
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
      # Coğrafi konum verilmemiş model (SketchUp varsayılanı Boulder): Lens kendi konumunu (varsayılan İstanbul) kullanır.
      msg[:geo] = model.georeferenced? ? true : false if model.respond_to?(:georeferenced?)
      msg[:tz] = si['TZOffset'].to_f
      city = si['City'].to_s
      msg[:city] = city unless city.empty?
      t = si['ShadowTime']
      if t.respond_to?(:getutc)
        u = t.getutc # SketchUp yerel saati UTC alanlarında tutar
        msg[:date] = [u.year, u.month, u.day, u.hour, u.min]
      end
      msg[:shadows] = si['DisplayShadows'] ? true : false
      # Gölgeler panelindeki Açık / Koyu (0-100): 'SketchUp gibi' renklerde yüz parlaklığı.
      light = si['Light']
      dark = si['Dark']
      msg[:light] = light.to_f if light.is_a?(Numeric)
      msg[:dark] = dark.to_f if dark.is_a?(Numeric)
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
      # Yalnız örneklerden oluşan tanım (ör. DWG'den binlerce blok) tek parçada birikmesin (0.4.98).
      PART_CHILDREN = 4000

      attr_reader :id, :frames, :child_defs, :tris, :edges, :mats

      # xf_cache: { inst_id => [matris, imza, örnek] }
      # context: EditContext (kullanıcı bir grubun içindeyse koordinat düzeltmesi)
      # all_edges: Çizgiler açıkken yüz kenarları da gelir (yumuşak/pürüzsüz olanlar hariç,
      # SketchUp da onları çizmez). Kapalıyken yalnız serbest kenarlar (DWG sembolleri).
      def initialize(model, id, entities, xf_cache, context = nil, all_edges: false, yuz_kaplama: false)
        @model = model
        @yuz_kaplama = yuz_kaplama # yalnız Lens'te tek tek yüz kaplaması var mı (1.2.1): yoksa öznitelik okunmaz
        @all_edges = all_edges
        @edges = 0
        @id = id
        @entities = entities
        @items = entities.to_a
        @pos = 0
        @xf_cache = xf_cache
        @context = context
        @frames = []
        @child_defs = []
        @tris = 0
        @mats = {} # bu tanımın yüzlerinde doğrudan kullanılan malzemeler (malzeme uygulanınca yeniden gönderilir)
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
          emit(false) if @buf_tris >= PART_TRIS || @children.length >= PART_CHILDREN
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
        @lines = {} # etiket => [x1,y1,z1,x2,y2,z2,...] (serbest kenarlar)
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
        elsif e.is_a?(Sketchup::Edge)
          # Serbest kenarlar (DWG çizim sembolleri, Hürriyet bodrum arabaları) her zaman;
          # yüz kenarları yalnız Çizgiler açıkken. Tanım başına bir kez gelir, örnekler paylaşır.
          return if SceneExporter.hidden?(e)
          unless e.faces.empty?
            return unless @all_edges
            return if e.soft? || e.smooth?
          end
          add_edge(e, inv)
          @edges += 1
          @buf_tris += 1
        elsif SceneExporter.instance?(e)
          defn = e.definition
          return if defn.nil? || (defn.respond_to?(:image?) && defn.image?)
          iid = SceneExporter.inst_id(e)
          # Yoldaki (açık) örneğin transformation'ı SketchUp'ta birim görünür.
          m = @context&.path_matrix(iid) || SceneExporter.local_matrix(e, inv)
          @xf_cache[iid] = [m, SceneExporter.instance_signature(e), e, @id] # 4.: içinde durduğu tanım (silinince yenilenir)
          return if SceneExporter.hidden?(e)
          child = { id: iid, def: SceneExporter.def_id(defn), m: m }
          mid = SceneExporter.mat_id(e.material)
          child[:mat] = mid if mid
          tid = SceneExporter.tag_id(e)
          child[:tag] = tid if tid
          isik = SceneExporter.isik_bilgisi(e, defn)
          child[:isik] = isik if isik
          @children << child
          @child_defs << defn
        end
      end

      def add_edge(edge, inv)
        a = edge.start.position
        b = edge.end.position
        if inv
          a = a.transform(inv)
          b = b.transform(inv)
        end
        l = (@lines[SceneExporter.tag_id(edge)] ||= [])
        l << a.x.to_f * INCH << a.y.to_f * INCH << a.z.to_f * INCH
        l << b.x.to_f * INCH << b.y.to_f * INCH << b.z.to_f * INCH
      end

      # Yüzeyi üçgenler. Yüzey düzlemsel olduğu için tek normal yeterli.
      def add_face(face, inv)
        front = !face.material.nil?
        mat = face.material || face.back_material
        kid = @yuz_kaplama ? face.get_attribute(LENS_DICT, 'kaplama') : nil
        if kid.is_a?(String) && !kid.empty?
          # Yüzün kendi Lens kaplaması: malzeme kimliği tablodaki satır (k3); doku koordinatı görüntüleyicide.
          mid = kid
          tex = nil
        else
          mid = SceneExporter.mat_id(mat)
          @mats[mid] = true if mid
          tex = mat.respond_to?(:texture) ? mat.texture : nil
        end
        tid = SceneExporter.tag_id(face)
        b = (@by_key[[mid, tid]] ||= { mat: mid, tag: tid, p: [], n: [], i: [], uv: (tex ? [] : nil) })
        mesh = face.mesh(0)
        add_uv(b[:uv], face, front, tex, mesh.points) if b[:uv]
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

      # Dokulu yüzün doku koordinatları, metre cinsinden (tekrar × doku boyu): görüntüleyici doku boyuna böler.
      # Böylece Ölçek değişince koordinatlar yeniden gönderilmez. Okunamayan nokta 0 olur.
      def add_uv(uv, face, front, tex, points)
        uvh = SceneExporter.uv_helper(face, front)
        tw = tex.width.to_f * INCH
        th = tex.height.to_f * INCH
        out = []
        points.each do |pt|
          q = uvh && (front ? uvh.get_front_UVQ(pt) : uvh.get_back_UVQ(pt))
          z = q ? q.z.to_f : 1.0
          z = 1.0 if z.abs < 1e-12
          out << (q ? q.x.to_f / z * tw : 0.0) << (q ? q.y.to_f / z * th : 0.0)
        end
        uv.concat(out)
      rescue StandardError
        uv.concat([0.0] * (points.length * 2))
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
          buffers << { ref: h, key: :uv, data: b[:uv].pack('e*') } if b[:uv] && b[:uv].length == vc * 2
          meshes << h
        end
        lines = []
        @lines.each do |tag, pts|
          h = { vc: pts.length / 3 }
          h[:tag] = tag if tag
          buffers << { ref: h, key: :p, data: pts.pack('e*') }
          lines << h
        end
        header = { t: 'def', id: @id, part: @part, final: final, meshes: meshes, children: @children }
        header[:lines] = lines unless lines.empty?
        @frames << SceneExporter.encode_binary(header, buffers)
        @part += 1
        reset_buffer
      end
    end
  end
end
