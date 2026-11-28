# frozen_string_literal: true
#
# Lens - canlı senkron denetleyicisi.
#
# Gözlemciler (observer) yalnızca "neyin kirlendiğini" not eder; asıl iş
# zamanlayıcı adımında (tick) yapılır. Böylece:
#   * Bir taşıma işlemi onlarca olay üretse bile tek mesaj gider.
#   * İşlem (operation) ortasında yarım durum okunmaz.
#   * SketchUp'ın arayüzü kilitlenmez: her adımın süre bütçesi var, büyük
#     tanımlar birden çok adıma bölünerek dışa aktarılır.
#
# Dışa aktarılan her tanımın ikili çerçeveleri önbellekte tutulur. İkinci bir
# görüntüleyici bağlandığında ya da sahne yeniden istendiğinde değişmemiş
# tanımlar yeniden hesaplanmaz.

require 'json'
require 'fileutils'

module LensRender
  class Sync
    PROTOCOL = 3
    ENV_DICT = 'LensRender'
    ENV_KEY = 'env'
    MAX_ENV_BYTES = 16 * 1024 # ortam ayarı JSON'u için üst sınır
    MAX_PENDING = 64 * 1024 * 1024 # istemci başına bekleyen veri sınırı
    SCENES_POLL_S = 0.5           # sahne listesi/seçili sahne denetim aralığı
    MAX_SCENE_NAME = 64
    STYLE_POLL_S = 0.5            # SketchUp stil renkleri (gökyüzü/zemin) denetim aralığı
    VIEWER_POLL_S = 1.0           # görüntüleyici dosyaları değişti mi (yeni sürüm kuruldu)
    VIEWER_DIR = File.join(__dir__, 'viewer')
    SECTION_POLL_S = 0.7          # etkin kesit düzlemleri denetim aralığı
    PAGE_LEARN_S = 6.0            # sahneye geçtikten sonra kesiti o sahneye yazma süresi
    PAGE_EXTRA_S = 10.0           # sahne gizleme bilgisini yeniden okuma aralığı
    CUTS_FILE = ENV['LENS_CUTS_FILE'] || File.join(__dir__, 'veri', 'sahne_kesitleri.json')
    MAX_CUT_MODELS = 40

    attr_reader :model, :stats

    def initialize(server, logger: nil)
      @server = server
      @logger = logger
      @model = nil
      @xf_cache = {}        # inst_id => [matris, imza, örnek]
      @def_cache = {}       # def_id => { frames:, child_defs:, tris: }
      @dirty_defs = {}      # def_id => true (içerik değişti, yeniden gönderilecek)
      @dirty_mats = {}      # mat entityID => Material
      @pending_xf = {}      # inst_id => matris
      @job_queue = []       # dışa aktarılacak def_id'ler
      @job = nil            # şu an çalışan SceneExporter::DefJob
      @camera_dirty = false
      @tags_dirty = false
      @sun_dirty = false
      @env_json = nil       # modelde kayıtlı ortam ayarı (JSON metni)
      @scenes_sig = nil     # son gönderilen sahne listesi imzası
      @scenes_next = 0.0
      @style_sig = nil      # son gönderilen stil renkleri
      @style_next = 0.0
      @viewer_sig = nil     # görüntüleyici dosyalarının imzası (ad, boyut, değişme zamanı)
      @viewer_seen = nil    # son denetimde görülen imza (yazma bitti mi)
      @viewer_next = 0.0
      @section_sig = nil    # son gönderilen etkin kesitler
      @section_next = 0.0
      @sel_page = nil       # seçili sahnenin adı
      @sel_at = -1e9        # seçili sahnenin değiştiği an
      @page_cuts = {}       # sahne adı => kesitler (sahneye geçilince öğrenilir)
      @page_extra = {}      # sahne adı => { hide:, objs: } (önbellek)
      @page_extra_at = -1e9
      @scanned = false
      @resync_all = false
      @attached = []        # [entities, observer] çiftleri
      @observed = {}        # entities.object_id => true
      @def_index = {}       # def_id => ComponentDefinition (hızlı arama)
      @context = SceneExporter::EditContext.new # açık grup/bileşen yolu
      @known_xf = ->(id) { (e = @xf_cache[id]) ? e[0] : nil }
      @stats = { defs: 0, tris: 0, last_ms: 0 }

      @entities_observer = EntitiesWatcher.new(self)
      @definitions_observer = DefinitionsWatcher.new(self)
      @materials_observer = MaterialsWatcher.new(self)
      @view_observer = ViewWatcher.new(self)
      @layers_observer = LayersWatcher.new(self)
      @model_observer = ModelWatcher.new(self)
      @shadow_observer = ShadowWatcher.new(self)
      @pages_observer = PagesWatcher.new(self)

      @server.on_open { |c| start_initial_sync(c) }
      @server.on_message { |c, text| handle_client_message(c, text) }
    end

    def log(msg)
      @logger&.call("[Lens] #{msg}")
    end

    # ------------------------------------------------------------------
    # Modele bağlanma
    # ------------------------------------------------------------------

    def attach(model)
      detach
      return if model.nil?
      @model = model
      @xf_cache.clear
      @def_cache.clear
      @dirty_defs.clear
      @pending_xf.clear
      @job_queue.clear
      @job = nil
      @context.reset
      refresh_context
      attach_entities(model.entities)
      @def_index.clear
      model.definitions.each do |d|
        next if image_def?(d)
        @def_index[SceneExporter.def_id(d)] = d
        attach_entities(d.entities)
      end
      model.definitions.add_observer(@definitions_observer)
      model.materials.add_observer(@materials_observer)
      model.layers.add_observer(@layers_observer)
      model.add_observer(@model_observer)
      model.shadow_info.add_observer(@shadow_observer) if model.respond_to?(:shadow_info)
      model.pages.add_observer(@pages_observer) if model.respond_to?(:pages)
      @scenes_sig = nil
      @style_sig = nil
      @section_sig = nil
      @sel_page = model.respond_to?(:pages) ? model.pages.selected_page&.name&.to_s : nil
      @sel_at = -1e9
      @page_cuts = load_cuts
      @page_extra = {}
      @page_extra_at = -1e9
      @scanned = false
      @env_json = read_env
      model.active_view.add_observer(@view_observer) if model.respond_to?(:active_view) && model.active_view
      log("modele bağlanıldı: #{model_title}")
      @server.websocket_clients.each { |c| start_initial_sync(c) }
    end

    def detach
      return unless @model
      @attached.each do |ents, obs|
        begin
          ents.remove_observer(obs)
        rescue StandardError
          nil
        end
      end
      @attached.clear
      @observed.clear
      safe { @model.definitions.remove_observer(@definitions_observer) }
      safe { @model.materials.remove_observer(@materials_observer) }
      safe { @model.layers.remove_observer(@layers_observer) }
      safe { @model.remove_observer(@model_observer) }
      safe { @model.shadow_info.remove_observer(@shadow_observer) }
      safe { @model.pages.remove_observer(@pages_observer) }
      safe { @model.active_view.remove_observer(@view_observer) }
      @model = nil
      @job = nil
      @job_queue.clear
      @def_cache.clear
      @context.reset
    end

    def attach_entities(entities)
      key = entities.object_id
      return if @observed[key]
      entities.add_observer(@entities_observer)
      @attached << [entities, @entities_observer]
      @observed[key] = true
    end

    def image_def?(defn)
      defn.respond_to?(:image?) && defn.image?
    end

    def model_title
      return '' unless @model
      t = @model.respond_to?(:title) ? @model.title.to_s : ''
      t.empty? ? 'Adsız' : t
    end

    def model_closed(model)
      detach if model.equal?(@model)
    end

    # ------------------------------------------------------------------
    # Gözlemcilerden gelen bildirimler
    # ------------------------------------------------------------------

    def mark_dirty(entities)
      mark_def_dirty(SceneExporter.owner_id(entities))
    end

    def mark_def_dirty(id)
      @dirty_defs[id] = true
      invalidate(id)
    end

    def entity_modified(entities, entity)
      if SceneExporter.instance?(entity)
        id = SceneExporter.inst_id(entity)
        cached = @xf_cache[id]
        if cached && cached[1] == SceneExporter.instance_signature(entity)
          update_instance_matrix(id, cached, instance_matrix(entity, entities), SceneExporter.owner_id(entities))
          return
        end
      end
      mark_dirty(entities)
    end

    # Kullanıcı bir grubun içine girdi / çıktı (ModelObserver ve her adımda).
    def active_path_changed
      refresh_context
    end

    # Bir örneğin gerçek yerel matrisi. Açık yoldaki örnekler SketchUp'ta birim
    # görünür, onların matrisi düzenleme bağlamından gelir.
    def instance_matrix(inst, entities)
      refresh_context
      id = SceneExporter.inst_id(inst)
      @context.path_matrix(id) || SceneExporter.local_matrix(inst, @context.inverse_for(entities))
    end

    def definition_added(defn)
      return if image_def?(defn)
      @def_index[SceneExporter.def_id(defn)] = defn
      attach_entities(defn.entities)
    end

    def material_changed(mat)
      @dirty_mats[mat.entityID] = mat
    end

    def camera_changed
      @camera_dirty = true
    end

    def tags_changed
      @tags_dirty = true
    end

    # SketchUp'ın Gölgeler panelinde saat/tarih/konum değişti.
    def sun_changed
      @sun_dirty = true
    end

    # Sahne eklendi, silindi, adı değişti ya da başka sahneye geçildi.
    def scenes_changed
      @scenes_next = 0.0
      @section_next = 0.0
      @page_extra_at = -1e9
    end

    def request_full_resync
      @resync_all = true
    end

    # Geri al / yinele sonrası: bilinen tüm örnekleri tarayıp değişeni bul.
    def rescan_instances
      check_env
      refresh_context
      @xf_cache.each do |id, entry|
        inst = entry[2]
        next if inst.nil? || (inst.respond_to?(:valid?) && !inst.valid?)
        parent = inst.parent
        owner = parent.is_a?(Sketchup::ComponentDefinition) ? SceneExporter.def_id(parent) : SceneExporter::ROOT_ID
        if SceneExporter.instance_signature(inst) != entry[1]
          mark_def_dirty(owner)
          next
        end
        next unless parent.respond_to?(:entities)
        update_instance_matrix(id, entry, instance_matrix(inst, parent.entities), owner)
      end
    end

    # Açık yol değiştiyse bağlamı yeniden kurar. Yoldan çıkan örnekler artık
    # SketchUp'tan doğru okunabilir; önbellekteki değerle farklıysa düzeltilir.
    def refresh_context
      return unless @model
      old = @context.update(@model, @known_xf)
      return if old.nil?
      left = old.reject { |inst| @context.path.any? { |p| p.equal?(inst) } }
      left.each { |inst| recheck_instance(inst) }
    end

    # ------------------------------------------------------------------
    # İstemciler
    # ------------------------------------------------------------------

    # Yeni bağlanan görüntüleyiciye tüm sahneyi parça parça yollar.
    def start_initial_sync(client)
      return unless @model
      send_to(client, t: 'hello', protocol: PROTOCOL, model: model_title, units: 'm', up: 'z')
      send_to(client, t: 'reset')
      sun = SceneExporter.sun_message(@model)
      send_to(client, sun) if sun
      send_env(client) if @env_json
      scenes = scenes_message
      send_to(client, scenes) if scenes
      style = style_message
      send_to(client, style) if style
      send_to(client, t: 'section', planes: SceneExporter.active_sections(@model))
      @model.materials.each { |m| send_to(client, SceneExporter.material_message(m)) }
      send_to(client, SceneExporter.tags_message(@model))
      d = client.data
      d[:queue] = [SceneExporter::ROOT_ID]  # ilk gönderim sırası
      d[:updates] = []                      # değişen tanımlar (öncelikli)
      d[:seen] = { SceneExporter::ROOT_ID => true }
      d[:started] = now
      d[:sent_defs] = 0
      d[:sent_tris] = 0
      d[:initial] = true
      d[:need_camera] = true
    end

    def handle_client_message(client, text)
      msg = JSON.parse(text)
      case msg['t']
      when 'resync' then start_initial_sync(client)
      when 'camera' then send_to(client, camera_payload) if @model
      when 'env' then save_env(client, msg['env'])
      when 'scene_go' then go_scene(msg['name'])
      when 'scene_add' then add_scene(msg['name'], msg['cam'])
      when 'scenes_scan' then scan_scenes
      end
    rescue JSON::ParserError
      nil
    end

    # ------------------------------------------------------------------
    # Zamanlayıcı adımı
    # ------------------------------------------------------------------

    # ------------------------------------------------------------------
    # Ortam ayarı (gökyüzü, saat, hava). .skp dosyasının içinde saklanır;
    # model başka bilgisayarda açılınca da aynı ortamla gelir.
    # ------------------------------------------------------------------

    def save_env(client, env)
      return unless @model && env.is_a?(Hash)
      json = JSON.generate(env)
      return if json.bytesize > MAX_ENV_BYTES || json == @env_json
      @env_json = json
      @model.start_operation('Lens ortam ayarı', true)
      @model.set_attribute(ENV_DICT, ENV_KEY, json)
      @model.commit_operation
      # Diğer açık görüntüleyiciler de aynı ortama geçsin.
      @server.websocket_clients.each { |c| send_env(c) unless c.equal?(client) }
    end

    def read_env
      v = @model.get_attribute(ENV_DICT, ENV_KEY)
      return nil unless v.is_a?(String) && !v.empty? && v.bytesize <= MAX_ENV_BYTES
      JSON.parse(v).is_a?(Hash) ? v : nil
    rescue JSON::ParserError
      nil
    end

    # Geri Al / Yinele ortam ayarını da geri alabilir.
    def check_env
      return unless @model
      v = read_env
      return if v == @env_json
      @env_json = v
      @server.websocket_clients.each { |c| send_env(c) } if v
    end

    # ------------------------------------------------------------------
    # Sahneler: SketchUp sahneleri Lens'te listelenir; Lens'ten eklenen sahne
    # SketchUp'a gerçek bir sahne olarak eklenir (.skp ile kaydedilir).
    # ------------------------------------------------------------------

    def scenes_message
      return nil unless @model.respond_to?(:pages)
      pages = @model.pages
      sel = pages.selected_page
      refresh_page_extra(pages)
      list = pages.map do |pg|
        name = pg.name.to_s
        item = { name: name }
        cam = pg.respond_to?(:camera) ? SceneExporter.page_camera(pg.camera) : nil
        item[:cam] = cam if cam
        extra = @page_extra[name] || {}
        item[:hide] = extra[:hide] if extra[:hide]
        item[:objs] = extra[:objs] if extra[:objs]
        # Kesit: sahne kesit durumunu saklamıyorsa SketchUp'taki o anki kesit
        # geçerlidir (live); saklıyorsa öğrenilen kesit, bilinmiyorsa unknown.
        if pg.respond_to?(:use_section_planes?) && !pg.use_section_planes?
          item[:cut] = 'live'
        elsif @page_cuts.key?(name)
          item[:cut] = @page_cuts[name]
        else
          item[:cut] = 'unknown'
        end
        item
      end
      { t: 'scenes', list: list, selected: sel&.name&.to_s }
    end

    # Sahnelerin gizlediği etiket ve nesneler: sahneler değişince ya da arada bir.
    def refresh_page_extra(pages)
      t = now
      return if t - @page_extra_at < PAGE_EXTRA_S
      @page_extra_at = t
      @page_extra = {}
      pages.each do |pg|
        @page_extra[pg.name.to_s] = { hide: SceneExporter.page_hidden_tags(@model, pg),
                                      objs: SceneExporter.page_hidden_instances(pg) }
      end
    end

    # Kesit düzlemi bilgisi sahneden doğrudan okunamıyor (SketchUp API'sinde
    # yok); sahneye geçilince o anki kesit o sahnenin kesiti olarak öğrenilir.
    # Bilinmeyen sahneler için bir kez tarama: geçişsiz sırayla her sahneye
    # geçilir, sonra başlangıçtaki sahne ve kamera geri yüklenir.
    def scan_scenes
      return unless @model.respond_to?(:pages)
      pages = @model.pages
      orig = pages.selected_page
      todo = pages.select { |pg| (!pg.respond_to?(:use_section_planes?) || pg.use_section_planes?) && !@page_cuts.key?(pg.name.to_s) }
      if orig.nil? || todo.empty?
        broadcast(t: 'scenes_scanned', count: 0)
        return
      end
      view = @model.active_view
      saved = save_camera(view.camera)
      opts = page_options
      show = opts ? opts['ShowTransition'] : nil
      begin
        opts['ShowTransition'] = false if opts
        todo.each do |pg|
          pages.selected_page = pg
          @page_cuts[pg.name.to_s] = SceneExporter.active_sections(@model)
        end
      ensure
        pages.selected_page = orig
        @page_cuts[orig.name.to_s] = SceneExporter.active_sections(@model) unless orig.respond_to?(:use_section_planes?) && !orig.use_section_planes?
        restore_camera(view, saved)
        opts['ShowTransition'] = show if opts && !show.nil?
      end
      @sel_page = orig.name.to_s
      @sel_at = -1e9 # tarama sonrası seçimi "yeni geçiş" sayma
      save_cuts
      scenes_changed
      broadcast(t: 'scenes_scanned', count: todo.size)
    rescue StandardError => e
      log("sahne taraması: #{e.message}")
    end

    def page_options
      return nil unless @model.respond_to?(:options)
      @model.options['PageOptions']
    rescue StandardError
      nil
    end

    def save_camera(cam)
      { eye: cam.eye.clone, target: cam.target.clone, up: cam.up.clone, persp: cam.perspective?,
        fov: cam.fov, height: (cam.respond_to?(:height) && !cam.perspective? ? cam.height : nil) }
    end

    def restore_camera(view, s)
      cam = view.camera
      cam.set(s[:eye], s[:target], s[:up])
      cam.perspective = s[:persp] if cam.respond_to?(:perspective=)
      if s[:persp]
        cam.fov = s[:fov] if cam.respond_to?(:fov=)
      elsif s[:height] && cam.respond_to?(:height=)
        cam.height = s[:height]
      end
      view.camera = cam if view.respond_to?(:camera=)
    rescue StandardError
      nil
    end

    # Öğrenilen kesitler modelin kimliğiyle dosyada saklanır (modeli değiştirmez).
    def model_key
      @model.respond_to?(:guid) ? @model.guid.to_s : model_title
    end

    def read_cuts_file
      return {} unless File.file?(CUTS_FILE)
      data = JSON.parse(File.read(CUTS_FILE, encoding: 'UTF-8'))
      data.is_a?(Hash) ? data : {}
    rescue StandardError
      {}
    end

    def load_cuts
      v = read_cuts_file[model_key]
      return {} unless v.is_a?(Hash) && v['cuts'].is_a?(Hash)
      v['cuts'].select { |k, p| k.is_a?(String) && p.is_a?(Array) && p.all? { |q| q.is_a?(Array) && q.size == 4 && q.all? { |x| x.is_a?(Numeric) } } }
    rescue StandardError
      {}
    end

    def save_cuts
      data = read_cuts_file
      data[model_key] = { 'at' => Time.now.to_i, 'cuts' => @page_cuts }
      data = data.sort_by { |_k, v| -(v.is_a?(Hash) ? v['at'].to_i : 0) }.first(MAX_CUT_MODELS).to_h
      FileUtils.mkdir_p(File.dirname(CUTS_FILE))
      File.write(CUTS_FILE, JSON.generate(data), encoding: 'UTF-8')
    rescue StandardError => e
      log("kesitler kaydedilemedi: #{e.message}")
    end

    # SketchUp stilindeki gökyüzü ve zemin renkleri (Stiller > Arka plan).
    # Lens'in "SketchUp" gökyüzü bu renklerle çizilir.
    def style_message
      return nil unless @model.respond_to?(:rendering_options)
      ro = @model.rendering_options
      col = lambda do |key|
        c = ro[key]
        c.respond_to?(:red) ? [c.red.to_i, c.green.to_i, c.blue.to_i] : nil
      end
      sky = col.call('SkyColor')
      ground = col.call('GroundColor')
      bg = col.call('BackgroundColor')
      return nil unless sky || ground || bg
      { t: 'style', sky: sky, ground: ground, bg: bg,
        draw_sky: ro['DrawHorizon'] ? true : false, draw_ground: ro['DrawGround'] ? true : false }
    rescue StandardError => e
      log("stil okunamadı: #{e.message}")
      nil
    end

    def go_scene(name)
      return unless @model.respond_to?(:pages) && name.is_a?(String)
      page = @model.pages.find { |pg| pg.name == name }
      return unless page
      @model.pages.selected_page = page # SketchUp sahne geçişini yapar; kamera izlenir
      @sel_page = page.name.to_s
      @sel_at = now
      scenes_changed
    end

    def add_scene(name, cam)
      return unless @model.respond_to?(:pages)
      name = unique_scene_name(name)
      @model.start_operation('Lens sahne ekle', true)
      # Lens'te kamera elle gezdirildiyse sahne o bakışla kaydedilir.
      if cam.is_a?(Hash) && valid_cam?(cam)
        @model.active_view.camera.set(point_in(cam['eye']), point_in(cam['target']), Geom::Vector3d.new(*cam['up'].map(&:to_f)))
      end
      @model.pages.add(name)
      @model.commit_operation
      scenes_changed
      name
    end

    def tick(budget_s = 0.020)
      @server.poll(0.006)
      refresh_context
      return unless @model && !@server.websocket_clients.empty?

      deadline = now + budget_s

      if @resync_all
        @resync_all = false
        @dirty_defs.clear
        @server.websocket_clients.each { |c| start_initial_sync(c) }
      end

      flush_materials
      flush_tags
      flush_sun
      flush_sections
      flush_scenes
      flush_style
      flush_viewer_files
      flush_dirty_defs
      flush_xf
      flush_camera
      # Teslim et -> eksik tanımları dışa aktar -> tekrar teslim et; süre
      # bitene ya da yapılacak iş kalmayana kadar.
      loop do
        deliver(deadline)
        break if @job.nil? && @job_queue.empty?
        run_jobs(deadline)
        break if now > deadline
      end
      deliver(deadline)
      @server.poll(0.006)
    end

    private

    def now
      Process.clock_gettime(Process::CLOCK_MONOTONIC)
    end

    def epoch_ms
      (Time.now.to_f * 1000).round
    end

    def safe
      yield
    rescue StandardError
      nil
    end

    def same_matrix?(a, b)
      return false if a.nil? || b.nil?
      16.times { |k| return false if (a[k] - b[k]).abs > 1e-9 }
      true
    end

    def send_to(client, hash)
      @server.send_text(client, JSON.generate(hash))
    end

    def broadcast(hash)
      @server.broadcast(JSON.generate(hash))
    end

    def invalidate(id)
      @def_cache.delete(id)
      @job = nil if @job && @job.id == id
    end

    def update_instance_matrix(id, entry, m, owner)
      return if same_matrix?(entry[0], m)
      entry[0] = m
      @pending_xf[id] = m
      @context.forget(id)
      # Önbellekteki üst tanım artık eski matrisi taşıyor.
      invalidate(owner)
    end

    def recheck_instance(inst)
      return if inst.nil? || (inst.respond_to?(:valid?) && !inst.valid?)
      id = SceneExporter.inst_id(inst)
      entry = @xf_cache[id]
      parent = inst.parent
      return if entry.nil? || !parent.respond_to?(:entities)
      owner = parent.is_a?(Sketchup::ComponentDefinition) ? SceneExporter.def_id(parent) : SceneExporter::ROOT_ID
      update_instance_matrix(id, entry, instance_matrix(inst, parent.entities), owner)
    end

    def flush_materials
      return if @dirty_mats.empty?
      @dirty_mats.each_value do |mat|
        next if mat.respond_to?(:valid?) && !mat.valid?
        broadcast(SceneExporter.material_message(mat))
      end
      @dirty_mats.clear
    end

    # Etiket görünürlüğü yalnızca küçük bir harita olarak gider; geometri
    # yeniden gönderilmez.
    def flush_tags
      return unless @tags_dirty
      @tags_dirty = false
      broadcast(SceneExporter.tags_message(@model))
    end

    # Değişen tanımları, onu daha önce almış her istemcinin öncelikli
    # kuyruğuna koyar. Asıl dışa aktarma iş kuyruğunda yapılır.
    def flush_dirty_defs
      return if @dirty_defs.empty?
      ids = @dirty_defs.keys
      @dirty_defs.clear
      ids.each do |id|
        if entities_for(id).nil?
          broadcast(t: 'undef', id: id)
          next
        end
        @server.websocket_clients.each do |c|
          d = c.data
          next unless d[:seen] && d[:seen][id]
          next if d[:queue]&.include?(id)
          d[:updates] << id unless d[:updates].include?(id)
        end
      end
    end

    def flush_sun
      return unless @sun_dirty
      @sun_dirty = false
      sun = SceneExporter.sun_message(@model)
      broadcast(sun) if sun
    end

    def flush_scenes
      t = now
      return if t < @scenes_next
      @scenes_next = t + SCENES_POLL_S
      msg = scenes_message
      return unless msg
      sig = [msg[:list], msg[:selected]]
      return if sig == @scenes_sig
      @scenes_sig = sig
      broadcast(msg)
    end

    def flush_style
      t = now
      return if t < @style_next
      @style_next = t + STYLE_POLL_S
      msg = style_message
      return unless msg
      sig = msg.values_at(:sky, :ground, :bg, :draw_sky, :draw_ground)
      return if sig == @style_sig
      @style_sig = sig
      broadcast(msg)
    end

    # Etkin kesitler değişince görüntüleyiciye gider. Bir sahneye geçildikten
    # sonraki birkaç saniye içindeki kesit o sahnenin kesiti olarak öğrenilir.
    def flush_sections
      t = now
      return if t < @section_next
      @section_next = t + SECTION_POLL_S
      planes = SceneExporter.active_sections(@model)
      learn_page_section(planes, t)
      return if planes == @section_sig
      @section_sig = planes
      broadcast(t: 'section', planes: planes)
    end

    def learn_page_section(planes, t)
      return unless @model.respond_to?(:pages)
      pg = @model.pages.selected_page
      name = pg&.name&.to_s
      if name != @sel_page
        @sel_page = name
        @sel_at = t
      end
      return if pg.nil? || t - @sel_at > PAGE_LEARN_S
      return if pg.respond_to?(:use_section_planes?) && !pg.use_section_planes?
      return if @page_cuts[name] == planes
      @page_cuts[name] = planes
      save_cuts
      @scenes_next = 0.0
    end

    # Yeni Lens sürümü kurulunca açık pencere kendini yenilesin: görüntüleyici
    # dosyaları değişip bir denetim boyunca sabit kalınca haber verilir.
    def viewer_signature
      Dir.glob(File.join(VIEWER_DIR, '*')).sort.select { |f| File.file?(f) }.map do |f|
        st = File.stat(f)
        [File.basename(f), st.size, st.mtime.to_f]
      end
    rescue StandardError
      nil
    end

    def flush_viewer_files
      t = now
      return if t < @viewer_next
      @viewer_next = t + VIEWER_POLL_S
      sig = viewer_signature
      return unless sig
      if @viewer_sig.nil?
        @viewer_sig = sig
      elsif sig != @viewer_sig && sig == @viewer_seen
        @viewer_sig = sig
        log('görüntüleyici dosyaları güncellendi, pencere yenileniyor')
        broadcast(t: 'viewer_updated')
      end
      @viewer_seen = sig
    end

    def unique_scene_name(name)
      base = name.is_a?(String) ? name.strip[0, MAX_SCENE_NAME] : ''
      taken = @model.pages.map { |pg| pg.name.to_s }
      if base.empty?
        n = 1
        n += 1 while taken.include?("Lens sahne #{n}")
        return "Lens sahne #{n}"
      end
      return base unless taken.include?(base)
      n = 2
      n += 1 while taken.include?("#{base} (#{n})")
      "#{base} (#{n})"
    end

    def valid_cam?(cam)
      %w[eye target up].all? do |k|
        v = cam[k]
        v.is_a?(Array) && v.size == 3 && v.all? { |x| x.is_a?(Numeric) && x.to_f.finite? }
      end && cam['eye'] != cam['target']
    end

    # Görüntüleyici metre kullanır, SketchUp inç.
    def point_in(a)
      Geom::Point3d.new(*a.map { |x| x.to_f / SceneExporter::INCH })
    end

    def send_env(client)
      @server.send_text(client, %({"t":"env","env":#{@env_json}}))
    end

    def flush_xf
      return if @pending_xf.empty?
      ts = epoch_ms
      if @pending_xf.size == 1
        id, m = @pending_xf.first
        broadcast(t: 'xf', id: id, m: m, ts: ts)
      else
        broadcast(t: 'xfs', items: @pending_xf.map { |id, m| { id: id, m: m } }, ts: ts)
      end
      @pending_xf.clear
    end

    def flush_camera
      return unless @camera_dirty
      @camera_dirty = false
      broadcast(camera_payload)
    end

    def camera_payload
      msg = SceneExporter.camera_message(@model.active_view)
      msg[:ts] = epoch_ms
      msg
    end

    # Önbellekte hazır olan tanımları istemcilere yollar; hazır olmayanlar
    # için iş kuyruğuna istek bırakır.
    def deliver(deadline)
      @server.websocket_clients.each do |c|
        d = c.data
        next if d[:queue].nil?
        if d[:need_camera]
          send_to(c, camera_payload)
          d[:need_camera] = false
        end
        [d[:updates], d[:queue]].each do |q|
          until q.empty?
            break if c.pending_bytes > MAX_PENDING
            id = q.first
            entry = @def_cache[id]
            if entry.nil?
              if entities_for(id).nil?
                q.shift
                next
              end
              request_job(id, q.equal?(d[:updates]))
              break
            end
            q.shift
            entry[:frames].each { |f| @server.send_binary(c, f) }
            d[:sent_defs] += 1
            d[:sent_tris] += entry[:tris]
            enqueue_unseen(c, entry[:child_defs])
            break if now > deadline
          end
        end
        finish_initial(c) if d[:initial] && d[:queue].empty? && d[:updates].empty?
      end
    end

    def finish_initial(client)
      d = client.data
      d[:initial] = false
      ms = ((now - d[:started]) * 1000).round
      send_to(client, t: 'ready', defs: d[:sent_defs], tris: d[:sent_tris], ms: ms)
      @stats = { defs: d[:sent_defs], tris: d[:sent_tris], last_ms: ms }
      log("ilk gönderim bitti: #{d[:sent_defs]} tanım, #{d[:sent_tris]} üçgen, #{ms} ms")
    end

    def enqueue_unseen(client, defs)
      d = client.data
      defs.each do |defn|
        id = SceneExporter.def_id(defn)
        next if d[:seen][id]
        d[:seen][id] = true
        # İlk gönderim bittiyse yeni tanım (ör. yeni eklenen bileşen) öncelikli gider.
        (d[:initial] ? d[:queue] : d[:updates]) << id
      end
    end

    def request_job(id, urgent)
      return if (@job && @job.id == id) || @def_cache.key?(id)
      if @job_queue.include?(id)
        return unless urgent
        @job_queue.delete(id)
      end
      urgent ? @job_queue.unshift(id) : @job_queue.push(id)
    end

    def run_jobs(deadline)
      while now < deadline
        if @job.nil?
          id = @job_queue.shift
          return if id.nil?
          next if @def_cache.key?(id)
          ents = entities_for(id)
          next if ents.nil?
          @job = SceneExporter::DefJob.new(@model, id, ents, @xf_cache, @context)
        end
        job = @job
        finished = job.step(deadline)
        # step sırasında iş iptal edilmiş olabilir (invalidate).
        next unless finished && @job.equal?(job)
        @def_cache[job.id] = { frames: job.frames, child_defs: job.child_defs, tris: job.tris }
        @job = nil
      end
    end

    def entities_for(id)
      return @model.entities if id == SceneExporter::ROOT_ID
      defn = @def_index[id]
      return nil if defn.nil? || (defn.respond_to?(:valid?) && !defn.valid?)
      defn.entities
    end
  end

  # ----------------------------------------------------------------------
  # Gözlemciler. Hepsi yalnızca Sync'e haber verir; hata asla SketchUp'a sızmaz.
  # ----------------------------------------------------------------------

  module Guarded
    def guard
      yield
    rescue StandardError => e
      @sync.log("gözlemci hatası: #{e.class}: #{e.message}")
    end
  end

  class EntitiesWatcher < Sketchup::EntitiesObserver
    include Guarded
    def initialize(sync)
      super()
      @sync = sync
    end

    def onElementAdded(entities, _entity)
      guard { @sync.mark_dirty(entities) }
    end

    def onElementModified(entities, entity)
      guard { @sync.entity_modified(entities, entity) }
    end

    def onElementRemoved(entities, _entity_id)
      guard { @sync.mark_dirty(entities) }
    end

    def onEraseEntities(entities)
      guard { @sync.mark_dirty(entities) }
    end
  end

  class DefinitionsWatcher < Sketchup::DefinitionsObserver
    include Guarded
    def initialize(sync)
      super()
      @sync = sync
    end

    def onComponentAdded(_definitions, definition)
      guard { @sync.definition_added(definition) }
    end
  end

  class MaterialsWatcher < Sketchup::MaterialsObserver
    include Guarded
    def initialize(sync)
      super()
      @sync = sync
    end

    def onMaterialAdd(_materials, material)
      guard { @sync.material_changed(material) }
    end

    def onMaterialChange(_materials, material)
      guard { @sync.material_changed(material) }
    end
  end

  class ViewWatcher < Sketchup::ViewObserver
    include Guarded
    def initialize(sync)
      super()
      @sync = sync
    end

    def onViewChanged(_view)
      guard { @sync.camera_changed }
    end
  end

  class ModelWatcher < Sketchup::ModelObserver
    include Guarded
    def initialize(sync)
      super()
      @sync = sync
    end

    def onTransactionUndo(_model)
      guard { @sync.rescan_instances }
    end

    def onTransactionRedo(_model)
      guard { @sync.rescan_instances }
    end

    def onActivePathChanged(_model)
      guard { @sync.active_path_changed }
    end

    def onDeleteModel(model)
      guard { @sync.model_closed(model) }
    end
  end

  class ShadowWatcher < Sketchup::ShadowInfoObserver
    include Guarded
    def initialize(sync)
      super()
      @sync = sync
    end

    def onShadowInfoChanged(_shadow_info, _type)
      guard { @sync.sun_changed }
    end
  end

  class PagesWatcher < Sketchup::PagesObserver
    include Guarded
    def initialize(sync)
      super()
      @sync = sync
    end

    %i[onContentsModified onElementAdded onElementRemoved].each do |name|
      define_method(name) { |*_args| guard { @sync.scenes_changed } }
    end
  end

  # Etiket (katman) ve etiket klasörü değişimleri: yalnızca görünürlük haritası
  # yeniden gönderilir, geometri değil.
  class LayersWatcher < Sketchup::LayersObserver
    include Guarded
    def initialize(sync)
      super()
      @sync = sync
    end

    %i[onLayerAdded onLayerChanged onLayerRemoved onCurrentLayerChanged].each do |name|
      define_method(name) { |*_args| guard { @sync.tags_changed } }
    end

    %i[onLayerFolderAdded onLayerFolderChanged onLayerFolderRemoved].each do |name|
      define_method(name) { |*_args| guard { @sync.tags_changed } }
    end
  end
end
