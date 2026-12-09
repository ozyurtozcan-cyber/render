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
require 'erb'
require_relative 'kutuphane_islem'
require_relative 'kaplama'
require_relative 'lens_nesne'
require_relative 'cevre'

module LensRender
  class Sync
    include KutuphaneIslem
    include KaplamaIslem
    include LensNesneIslem
    include CevreIslem
    PROTOCOL = 3
    # Yüklü Ruby'nin sürümü (1.2.2): görüntüleyici dosyaları yeni, SketchUp yeniden açılmamışsa ikisi farklı olur.
    SURUM = if defined?(LensRender::VERSION) then LensRender::VERSION
            else (File.read(File.join(__dir__, '..', '000_lens_render.rb'), encoding: 'UTF-8')[/VERSION = '([^']+)'/, 1] rescue nil)
            end
    ENV_DICT = 'LensRender'
    ENV_KEY = 'env'
    LSCENES_KEY = 'scenes'      # Lens sahneleri (SketchUp sahnesi değil; 0.4.72)
    GORUNUM_KEY = 'gorunum'     # kaydedilen görüntü (1.3.2): kip, renk, ortam, gölge düğmeleri, konum ve tarih
    MAX_LSCENES_BYTES = 128 * 1024
    MAX_LSCENES = 200 # Lens sahnesi üst sınırı (görüntüleyici de bu sınırı bilir)
    OLD_LENS_SCENE = /\ALens sahne \d+\z/ # 0.4.72 öncesi Lens'in SketchUp'a eklediği sahneler
    MAX_ENV_BYTES = 16 * 1024 # ortam ayarı JSON'u için üst sınır
    MAX_PENDING = 64 * 1024 * 1024 # istemci başına bekleyen veri sınırı
    SWEEP_S = 30.0                # silinmiş örnek kayıtlarını bırakma taraması aralığı
    MAT_BUDGET_S = 0.004          # ilk gönderimde malzemelere tik başına ayrı süre (geometrinin payından değil)
    SCENES_POLL_S = 0.5           # sahne listesi/seçili sahne denetim aralığı
    MAX_SCENE_NAME = 64
    STYLE_POLL_S = 0.5            # SketchUp stil renkleri (gökyüzü/zemin) denetim aralığı
    VIEWER_POLL_S = 1.0           # görüntüleyici dosyaları değişti mi (yeni sürüm kuruldu)
    VIEWER_DIR = File.join(__dir__, 'viewer')
    TAGS_POLL_S = 0.5             # etiket görünürlüğü denetimi (sahne geçişi olay göndermeyebilir)
    PAGE_RECHECK_S = [1.2, 3.0]   # sahne geçişinden sonra gizli nesneleri yeniden denetleme anları
    VIS_SCAN_BUDGET_S = 0.006     # gizlilik taramasına adım başına ayrılan süre

    attr_reader :model, :stats

    # Kullanıcı başına tek Lens kütüphanesi (Özcan 01.12 karma yol: proje yanında dosya yok).
    # Windows: %APPDATA%\Lens\kutuphane. Görüntüleyici /kutuphane/... adresinden okur.
    # 1.1.0'dan beri burada yalnız Lens'in kendi ayarları kalır (genel.json, varsayilan_ayar.json).
    LIB_DIR = File.join(ENV['APPDATA'] || File.join(Dir.home, '.config'), 'Lens', 'kutuphane')

    # Klasör düzeni (KARAR, Özcan 06.12 02:50): Belgeler\Lens\Kütüphane\{Malzeme, Nesne, Aydınlatma, Gökyüzü, Cephe},
    # Belgeler\Lens\Projeler\<proje adı> (kütüphaneye kaydedilmemiş, projeye özel öğeler), Belgeler\Lens\Görseller.
    # Belgeler\Lens Google Drive ile yedeklenir. Proje kütüphaneden dosya kopyalamaz (kullanılanlar .skp içinde
    # adıyla durur). Proje yanında klasör yok.
    KUTUP_KLASORLER = { 'malzeme' => 'Malzeme', 'nesne' => 'Nesne', 'aydinlatma' => 'Aydınlatma', 'hdri' => 'Gökyüzü', 'cephe' => 'Cephe' }.freeze

    def self.belgeler_dizini
      if Object.const_defined?(:WIN32OLE) || (begin
        require 'win32ole'
        true
      rescue LoadError
        false
      end)
        d = WIN32OLE.new('WScript.Shell').SpecialFolders('MyDocuments').to_s.encode('UTF-8')
        return d if !d.empty? && File.directory?(d)
      end
      File.join(Dir.home, 'Documents')
    rescue StandardError
      File.join(Dir.home, 'Documents')
    end

    LENS_DIR = (ENV['LENS_DIR'] || File.join(belgeler_dizini, 'Lens')).tr('\\', '/').freeze
    KUTUP_DIR = File.join(LENS_DIR, 'Kütüphane').freeze

    def initialize(server, logger: nil)
      @server = server
      @logger = logger
      kutuphane_hazirla
      if @server.respond_to?(:mount)
        # Eski adres (/kutuphane/hdri/<ad>) modellerde kayıtlı: Gökyüzü klasörüne çıkar.
        @server.mount('/kutuphane/hdri/', File.join(KUTUP_DIR, KUTUP_KLASORLER['hdri']))
        @server.mount('/kutuphane/', KUTUP_DIR)
        @server.mount('/doku/', SceneExporter::DOKU_DIR)
      end
      @doku_kuyrugu = []   # [istemci, malzeme] görüntüleyicinin istediği doku resimleri
      @model = nil
      @xf_cache = {}        # inst_id => [matris, imza, örnek]
      @def_cache = {}       # def_id => { frames:, child_defs:, tris:, edges: }
      @all_edges = (Sketchup.read_default('LensRender', 'cizgi', false) == true) # Çizgiler: tüm kenarlar
      @dirty_defs = {}      # def_id => true (içerik değişti, yeniden gönderilecek)
      @dirty_mats = {}      # mat entityID => Material
      @mat_msgs = {}        # mat entityID => mat mesajı (önbellek)
      @pending_xf = {}      # inst_id => matris
      @job_queue = []       # dışa aktarılacak def_id'ler
      @job = nil            # şu an çalışan SceneExporter::DefJob
      @camera_dirty = false
      @tags_dirty = false
      @sun_dirty = false
      @env_json = nil       # modelde kayıtlı ortam ayarı (JSON metni)
      @lscenes_json = nil   # Lens sahneleri (JSON dizi metni)
      @gorunum_json = nil   # Lens görüntüsü (1.3.2), model kaydedilirken yazılır
      @scenes_sig = nil     # son gönderilen sahne listesi imzası
      @scenes_next = 0.0
      @style_sig = nil      # son gönderilen stil renkleri
      @style_next = 0.0
      @viewer_sig = nil     # görüntüleyici dosyalarının imzası (ad, boyut, değişme zamanı)
      @viewer_seen = nil    # son denetimde görülen imza (yazma bitti mi)
      @viewer_next = 0.0
      @tags_sig = nil       # son gönderilen etiket görünürlüğü
      @tags_next = 0.0
      @sel_seen = :none     # son görülen seçili sahne
      @page_rechecks = []   # sahne geçişinden sonra gizlilik taraması zamanları
      @vis_scan = nil       # sürmekte olan gizlilik taraması: [örnek kimlikleri, sıra]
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
      QuitWatcher.install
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
      # Model oturumu (0.4.98, Codex incelemesi): görüntüleyici yeni modele geçildiğini anlar; eski modelin
      # Lens sahneleri ve ortam ayarı yeni modele yazılmaz (oturumu eski olan mesaj yok sayılır).
      @oturum = (@oturum || 0) + 1
      @xf_cache.clear
      @def_cache.clear
      @mat_msgs.clear
      @kaplama_tablo = nil
      @kaplamali = {}
      @kaplama_ents = {}
      @ln_tablo = nil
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
      @tags_sig = nil
      @sel_seen = model.respond_to?(:pages) ? model.pages.selected_page&.name&.to_s : nil
      @page_rechecks = []
      @vis_scan = nil
      @env_json = read_env
      @lscenes_json = read_lscenes
      @gorunum_json = read_gorunum
      model.active_view.add_observer(@view_observer) if model.respond_to?(:active_view) && model.active_view
      log("modele bağlanıldı: #{model_title}")
      @server.websocket_clients.each { |c| start_initial_sync(c) }
    end

    # release_only: model siliniyor ya da SketchUp kapanıyor. Silinmekte olan
    # modelin nesnelerine dokunulmaz (gözlemciler modelle birlikte gider);
    # yalnız Lens'in tuttuğu başvurular bırakılır. (Testçi: kapanış çökmeleri
    # 'File New' sırasında, SketchUp içinde aynı adreste.)
    def detach(release_only: false)
      return unless @model
      unless release_only
        @attached.each do |ents, obs|
          begin
            ents.remove_observer(obs)
          rescue StandardError
            nil
          end
        end
        safe { @model.definitions.remove_observer(@definitions_observer) }
        safe { @model.materials.remove_observer(@materials_observer) }
        safe { @model.layers.remove_observer(@layers_observer) }
        safe { @model.remove_observer(@model_observer) }
        safe { @model.shadow_info.remove_observer(@shadow_observer) }
        safe { @model.pages.remove_observer(@pages_observer) }
        safe { @model.active_view.remove_observer(@view_observer) }
      end
      @attached.clear
      @observed.clear
      @def_index.clear
      @xf_cache.clear
      @vis_scan = nil
      @page_rechecks = []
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
      LensRender.kapanis_log('onDeleteModel') if LensRender.respond_to?(:kapanis_log)
      detach(release_only: true) if model.equal?(@model)
    end

    # Kapanmış modele bağlı kalındıysa (Testçi: model kapandıktan sonra her 2 sn'de
    # 'selected_page for nil' hatası) bırak; SketchUp'ta açık bir model varsa ona geç.
    def model_alive?
      return false unless @model
      return false if @model.respond_to?(:valid?) && !@model.valid?
      return false if @model.respond_to?(:pages) && @model.pages.nil?
      !(@model.respond_to?(:rendering_options) && @model.rendering_options.nil?)
    rescue StandardError
      false
    end

    def ensure_model
      return true if model_alive?
      detach(release_only: true) if @model
      am = Sketchup.respond_to?(:active_model) ? Sketchup.active_model : nil
      return false if am.nil? || (am.respond_to?(:valid?) && !am.valid?)
      attach(am)
      true
    rescue StandardError
      false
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

    # Tanım silindi (Kullanılmayanları temizle; 0.4.98): önbellek kayıtları ve gözlemci çifti bırakılır.
    # Silinmiş tanımın Entities nesnesine dokunulmaz (gözlemci onunla birlikte gider).
    def definition_removed(defn)
      id = @def_index.find { |_, d| d.equal?(defn) }&.first
      id ||= (SceneExporter.def_id(defn) rescue nil) # silinmiş nesnede okunamayabilir
      return unless id
      d = @def_index.delete(id)
      @def_cache.delete(id)
      @dirty_defs.delete(id)
      @job_queue.delete(id) if @job_queue.respond_to?(:delete)
      @job = nil if @job && @job.id == id
      return unless d
      ents = (d.entities rescue nil)
      return unless ents
      @observed.delete(ents.object_id)
      @attached.reject! { |e, _| e.equal?(ents) }
    rescue StandardError
      nil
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
    end

    def request_full_resync
      @resync_all = true
    end

    # Geri al / yinele sonrası: bilinen tüm örnekleri tarayıp değişeni bul.
    def rescan_instances
      refresh_context
      silinen = []
      @xf_cache.each do |id, entry|
        inst = entry[2]
        next if inst.nil?
        if inst.respond_to?(:valid?) && !inst.valid?
          # Geri Al ile silinen örnek (0.4.98): içinde durduğu tanım yeniden gönderilir, kaydı bırakılır.
          silinen << id
          mark_def_dirty(entry[3]) if entry[3]
          next
        end
        parent = inst.parent
        owner = parent.is_a?(Sketchup::ComponentDefinition) ? SceneExporter.def_id(parent) : SceneExporter::ROOT_ID
        if SceneExporter.instance_signature(inst) != entry[1]
          mark_def_dirty(owner)
          next
        end
        next unless parent.respond_to?(:entities)
        update_instance_matrix(id, entry, instance_matrix(inst, parent.entities), owner)
      end
      silinen.each { |id| @xf_cache.delete(id) }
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
      send_to(client, t: 'hello', protocol: PROTOCOL, surum: SURUM, model: model_title, units: 'm', up: 'z', cizgi: @all_edges, oturum: @oturum)
      send_to(client, t: 'reset')
      sun = SceneExporter.sun_message(@model)
      send_to(client, sun) if sun
      # Boş olsa da gönderilir: yeni modelde eski modelin sahneleri/kuzeyi kalmasın. Görüntü ortamdan önce gider.
      send_gorunum(client)
      send_env(client)
      send_lscenes(client)
      send_onayar(client)
      send_lib_list(client)
      send_kaplamalar(client)
      send_lens_nesneler(client)
      send_cevre(client)
      scenes = scenes_message
      send_to(client, scenes) if scenes
      style = style_message
      send_to(client, style) if style
      send_to(client, SceneExporter.tags_message(@model))
      d = client.data
      # Malzemeler tek seferde değil, adım adım gider (0.4.98, Testçi: satış ofisinde açılışta ~1 sn donma;
      # dokulu malzemede renk örneklemesi pahalı). Görüntüleyici gelmemiş malzemeye yer tutucu koyar.
      d[:mats] = @model.materials.to_a
      d[:queue] = [SceneExporter::ROOT_ID]  # ilk gönderim sırası
      d[:updates] = []                      # değişen tanımlar (öncelikli)
      d[:seen] = { SceneExporter::ROOT_ID => true }
      d[:started] = now
      d[:sent_defs] = 0
      d[:sent_tris] = 0
      d[:sent_edges] = 0
      d[:initial] = true
      d[:need_camera] = true
    end

    # ------------------------------------------------------------------
    # Kütüphane kataloğu (v1.0): indir.ps1'in yazdığı katalog.json (plan bölüm 3). Görüntüleyici dosyaları
    # /kutuphane/ adresinden okur. Dosya yoksa ya da bozuksa boş liste gider; Lens çalışmaya devam eder.
    # ------------------------------------------------------------------
    KATALOG_MAX_BYTES = 4 * 1024 * 1024
    KATALOG_TURLER = %w[malzeme nesne hdri isik aydinlatma cephe].freeze

    def kutup_dir
      KUTUP_DIR
    end

    def katalog_yolu
      File.join(kutup_dir, 'katalog.json')
    end

    # Açılışta: Belgeler\Lens, Kütüphane ve alt klasörleri; eski kütüphane (%APPDATA%\Lens\kutuphane) bir kez buraya
    # taşınır (Özcan 06.12). Geçici doku kopyaları temizlenir. Hata Lens'i durdurmaz.
    def kutuphane_hazirla
      KUTUP_KLASORLER.each_value { |k| FileUtils.mkdir_p(File.join(KUTUP_DIR, k)) }
      %w[Projeler Görseller].each { |k| FileUtils.mkdir_p(File.join(LENS_DIR, k)) }
      kutuphane_tasi
      FileUtils.rm_rf(SceneExporter::DOKU_DIR)
    rescue StandardError => e
      log("kütüphane klasörü hazırlanamadı: #{e.message}")
    end

    def kutuphane_tasi(eski_dir = LIB_DIR, yeni_dir = KUTUP_DIR)
      eski_katalog = File.join(eski_dir, 'katalog.json')
      yeni_katalog = File.join(yeni_dir, 'katalog.json')
      return unless File.file?(eski_katalog)
      return if File.file?(yeni_katalog)
      { 'hdri' => 'hdri', 'malzeme' => 'malzeme', 'nesne' => 'nesne' }.each do |eski, tur|
        kaynak = File.join(eski_dir, eski)
        next unless File.directory?(kaynak)
        hedef = File.join(yeni_dir, KUTUP_KLASORLER[tur])
        FileUtils.mkdir_p(hedef)
        Dir.children(kaynak).each do |ad|
          dst = File.join(hedef, ad)
          next if File.exist?(dst)
          FileUtils.mv(File.join(kaynak, ad), dst)
        end
        Dir.rmdir(kaynak) if Dir.empty?(kaynak)
      end
      veri = JSON.parse(File.read(eski_katalog, mode: 'rb').force_encoding('UTF-8').scrub('').delete_prefix("\uFEFF"))
      ogeler = veri['ogeler']
      ogeler = [ogeler] if ogeler.is_a?(Hash)
      (ogeler || []).each do |o|
        next unless o.is_a?(Hash)
        %w[klasor dosya gltf onizleme].each { |k| o[k] = katalog_yolu_cevir(o[k]) if o[k].is_a?(String) }
      end
      veri['ogeler'] = ogeler || []
      File.write(yeni_katalog, JSON.pretty_generate(veri))
      File.delete(eski_katalog)
      log("kütüphane taşındı: #{yeni_dir}")
    end

    # 'malzeme/tas/X' -> 'Malzeme/tas/X', 'hdri/a.hdr' -> 'Gökyüzü/a.hdr'
    def katalog_yolu_cevir(yol)
      bas, kalan = yol.split('/', 2)
      k = KUTUP_KLASORLER[bas.to_s.downcase]
      k && kalan ? "#{k}/#{kalan}" : yol
    end

    def katalog_oge(id)
      (lib_list_message[:ogeler] || []).find { |o| o['id'] == id }
    end

    def kutup_klasor_ac
      UI.openURL("file:///#{KUTUP_DIR}") if defined?(UI) && UI.respond_to?(:openURL)
    rescue StandardError => e
      log("kütüphane klasörü açılamadı: #{e.message}")
    end

    # ------------------------------------------------------------------
    # Malzeme (v1 Adım 2). SketchUp'ın boya kovası gibi: tıklanan yüzey boyanır; Shift ile aynı gruptaki aynı
    # malzemeli bütün yüzler, Ctrl ile bitişik aynı malzemeli yüzler. Yüzeyi SketchUp kendisi bulur (raytest):
    # görüntüleyici yalnız tıklamanın ışınını gönderir. Kütüphane malzemesi modele bir kez eklenir (adı
    # kütüphanedeki ad, lib özniteliğiyle), sonraki tıklamalar aynı malzemeyi kullanır. Tek işlem, Ctrl+Z.
    # ------------------------------------------------------------------
    def malzeme_bul(id)
      return nil unless @model && id.is_a?(String)
      @model.materials.each { |m| return m if SceneExporter.mat_id(m) == id }
      nil
    end

    def harita(oge, tur)
      f = Array(oge['haritalar']).find { |h| h.to_s =~ /_#{tur}\.(jpe?g|png)\z/i }
      f && File.join(kutup_dir, oge['klasor'].to_s, f)
    end

    # Varsayılan doku eni (metre): kütüphane notu (traverten/mermer 1,2 m, öbürleri ~1 m).
    def lib_olcek(oge)
      o = oge['olcek'].to_f
      return o if o.positive?
      oge['ad'].to_s =~ /traverten|mermer/i ? 1.2 : 1.0
    end

    # Işının çarptığı yüz: [yüz, arka mı, görünen malzeme]. Gizli olanlar sayılmaz.
    def isin_yuzu(ray)
      return nil unless @model && ray.is_a?(Hash) && ray['o'].is_a?(Array) && ray['d'].is_a?(Array)
      o = Geom::Point3d.new(*ray['o'].first(3).map { |v| v.to_f / SceneExporter::INCH })
      d = Geom::Vector3d.new(*ray['d'].first(3).map(&:to_f))
      hit = @model.raytest([o, d], true)
      return nil unless hit
      path = hit[1] || []
      ent = path.last
      face = ent.is_a?(Sketchup::Face) ? ent : (ent.is_a?(Sketchup::Edge) ? ent.faces.first : nil)
      return nil unless face
      insts = path.select { |e| SceneExporter.instance?(e) }
      tr = insts.reduce(Geom::Transformation.new) { |t, i| t * i.transformation }
      arka = face.normal.transform(tr).dot(d).positive?
      gorunen = arka ? face.back_material : face.material
      insts.reverse_each { |i| break if gorunen; gorunen = i.material }
      [face, arka, gorunen]
    rescue StandardError => e
      log("yüzey bulunamadı: #{e.message}")
      nil
    end

    def kutup_malzemesi(oge)
      @model.materials.each { |m| return m if m.get_attribute(SceneExporter::LENS_DICT, 'lib') == oge['id'] }
      mat = @model.materials.add(oge['ad'].to_s.empty? ? oge['id'].to_s.split('/').last : oge['ad'].to_s)
      mat.texture = harita(oge, 'Color')
      mat.texture.size = lib_olcek(oge) / SceneExporter::INCH if mat.texture
      mat.set_attribute(SceneExporter::LENS_DICT, 'lib', oge['id'])
      mat.set_attribute(SceneExporter::LENS_DICT, 'r', oge['r'].to_f) if oge['r'].is_a?(Numeric)
      pbr_yaz(mat, oge)
      mat
    end

    # mod: 'tek' tıklanan yüz, 'grup' aynı gruptaki aynı malzemeli yüzler, 'bitisik' bitişik aynı malzemeliler.
    def boyanacak_yuzler(face, arka, mod)
      eski = arka ? face.back_material : face.material
      ayni = ->(f) { f.is_a?(Sketchup::Face) && (arka ? f.back_material : f.material) == eski }
      case mod
      when 'grup' then face.parent.entities.grep(Sketchup::Face).select(&ayni)
      when 'bitisik'
        gorulen = { face => true }
        sira = [face]
        until sira.empty? || gorulen.size > 200_000
          f = sira.shift
          f.edges.each { |e| e.faces.each { |g| next if gorulen[g] || !ayni.(g); gorulen[g] = true; sira << g } }
        end
        gorulen.keys
      else [face]
      end
    end

    def mat_uygula(client, msg)
      return kaplama_uygula(client, msg) if msg['lens'] # yalnız Lens'te (1.2.1)
      hedef = isin_yuzu(msg['ray'])
      return send_to(client, t: 'mat_sonuc', ok: false, neden: 'bos') unless hedef
      face, arka, = hedef
      oge = msg['lib'].is_a?(String) ? katalog_oge(msg['lib']) : nil
      uret = msg['uret'].is_a?(Hash) && msg['uret']['id'].to_s.start_with?('cephe/') ? msg['uret'] : nil
      if uret
        nil
      elsif oge
        renk = harita(oge, 'Color')
        return send_to(client, t: 'mat_sonuc', ok: false, neden: 'dosya') unless oge['tur'] == 'malzeme' && renk && File.file?(renk)
      else
        mat = malzeme_bul(msg['mat'])
        return send_to(client, t: 'mat_sonuc', ok: false, neden: 'yok') unless mat
      end
      @model.start_operation('Lens malzeme', true)
      begin
        mat = kutup_malzemesi(oge) if oge
        mat = uretilen_malzeme(uret) if uret
        raise 'malzeme üretilemedi' unless mat
        yuzler = boyanacak_yuzler(face, arka, msg['mod'])
        yuzler.each { |f| arka ? f.back_material = mat : f.material = mat }
        yuz_kaplamasini_kaldir(yuzler)
        @model.commit_operation
      rescue StandardError => e
        @model.abort_operation if @model.respond_to?(:abort_operation)
        log("malzeme uygulanamadı: #{e.message}")
        return send_to(client, t: 'mat_sonuc', ok: false, neden: 'hata')
      end
      material_changed(mat)
      send_to(client, t: 'mat_sonuc', ok: true, id: SceneExporter.mat_id(mat))
    end

    # Pipet: tıklanan yüzün görünen malzemesi (boyasızsa id yok).
    def mat_pipet(client, ray)
      hedef = isin_yuzu(ray)
      kid = hedef && yuz_kaplama_var? ? hedef[0].get_attribute(KD, 'kaplama') : nil
      id = kid.is_a?(String) && kaplama_tablosu.key?(kid) ? kid : hedef && SceneExporter.mat_id(hedef[2])
      id ||= '_v' if hedef && kaplama_tablosu.key?('_v')
      send_to(client, t: 'pipet', ok: !hedef.nil?, id: id)
    end

    # SketchUp 2025+ PBR alanları: SketchUp'ta da aynı görünsün. Eski sürümde ya da adı farklıysa sessizce geçer.
    def pbr_yaz(mat, oge)
      { 'NormalGL' => [:normal_texture=, :normal_enabled=], 'Roughness' => [:roughness_texture=, :roughness_enabled=],
        'AmbientOcclusion' => [:ao_texture=, :ao_enabled=] }.each do |tur, (yaz, ac)|
        yol = harita(oge, tur)
        next unless yol && File.file?(yol) && mat.respond_to?(yaz)
        begin
          mat.public_send(yaz, yol)
          mat.public_send(ac, true) if mat.respond_to?(ac)
        rescue StandardError
          nil
        end
      end
      mat.roughness_factor = oge['r'].to_f if oge['r'].is_a?(Numeric) && mat.respond_to?(:roughness_factor=)
    rescue StandardError
      nil
    end

    # Parlaklık (pürüzlülük) ve Ölçek (doku eni, metre). Tek işlem.
    def mat_ayar(id, r, olcek)
      return if kaplama_ayar(id, r, olcek)
      mat = malzeme_bul(id)
      return unless mat
      @model.start_operation('Lens malzeme ayarı', true)
      if r.is_a?(Numeric)
        r = r.to_f.clamp(0.0, 1.0)
        mat.set_attribute(SceneExporter::LENS_DICT, 'r', r)
        begin
          mat.roughness_factor = r if mat.respond_to?(:roughness_factor=)
        rescue StandardError
          nil
        end
      end
      mat.texture.size = olcek.to_f.clamp(0.05, 50.0) / SceneExporter::INCH if olcek.is_a?(Numeric) && mat.texture
      @model.commit_operation
      material_changed(mat)
    rescue StandardError => e
      @model.abort_operation if @model.respond_to?(:abort_operation)
      log("malzeme ayarı yazılamadı: #{e.message}")
    end

    # Görüntüleyici bir dokunun resmini istedi: tik başına bir tane hazırlanır (açılış takılmasın).
    def flush_doku(deadline)
      until @doku_kuyrugu.empty? || now > deadline
        client, id = @doku_kuyrugu.shift
        mat = kaplama_kaynagi(id) || malzeme_bul(id)
        next unless mat
        url = SceneExporter.doku_dosyasi(mat)
        send_to(client, t: 'doku', id: id, url: url) if url
      end
    end

    def lib_list_message
      yol = katalog_yolu
      return { t: 'lib_list', kok: '/kutuphane/', ogeler: [], mevsim: mevsim } unless File.file?(yol)
      raise 'katalog çok büyük' if File.size(yol) > KATALOG_MAX_BYTES
      veri = JSON.parse(File.read(yol, mode: 'rb').force_encoding('UTF-8').scrub('').delete_prefix("\uFEFF"))
      ogeler = veri.is_a?(Hash) ? veri['ogeler'] : nil
      ogeler = [ogeler] if ogeler.is_a?(Hash) # PowerShell tek öğeli diziyi nesneye çevirir
      ogeler = (ogeler || []).select { |o| o.is_a?(Hash) && o['id'].is_a?(String) && KATALOG_TURLER.include?(o['tur']) }
      ogeler.each do |o|
        # PowerShell tek elemanlı listeyi düz yazıya çevirebiliyor: hep dizi olsun.
        o['haritalar'] = [o['haritalar']] if o.key?('haritalar') && !o['haritalar'].is_a?(Array)
      end
      { t: 'lib_list', kok: '/kutuphane/', ogeler: ogeler, mevsim: mevsim }
    rescue StandardError => e
      log("kütüphane kataloğu okunamadı: #{e.message}")
      { t: 'lib_list', kok: '/kutuphane/', ogeler: [], hata: e.message }
    end

    def send_lib_list(client)
      send_to(client, lib_list_message)
    end

    # HDRI "Dosya aç": SketchUp'ın dosya penceresiyle seçilir, Lens kütüphanesine kopyalanır
    # (Özcan 02.12). Model başka zaman açılınca da aynı ad kütüphaneden yüklenir; .skp'ye yalnız ad yazılır.
    def pick_hdri(client)
      path = modal { UI.openpanel('HDRI seç', '', 'HDRI (*.hdr)|*.hdr||') }
      return if path.nil? || path.empty?
      name = File.basename(path)
      dir = File.join(KUTUP_DIR, KUTUP_KLASORLER['hdri'])
      FileUtils.mkdir_p(dir)
      dest = File.join(dir, name)
      FileUtils.cp(path, dest) unless File.exist?(dest) && File.size(dest) == File.size(path)
      send_to(client, { t: 'hdri_file', name: name, url: "/kutuphane/hdri/#{ERB::Util.url_encode(name)}" })
    rescue StandardError => e
      log("HDRI kopyalanamadı: #{e.message}")
      send_to(client, { t: 'hdri_file', error: e.message })
    end

    # Çizgiler aç/kapa (Özcan 02.12 "ok"): açıkken tüm kenarlar tanım başına bir kez gelir,
    # görüntüleyici hepsini tek toplu çizgi olarak çizer. Değişince tanımlar yeniden hazırlanır.
    def set_all_edges(client, on)
      Sketchup.write_default('LensRender', 'cizgi', on)
      return if on == @all_edges
      @all_edges = on
      @def_cache.clear
      @job_queue.clear
      @job = nil
      # Kenar verisi ortak önbellekte: açık bütün pencereler yeniden alır (0.4.98; ikinci pencere eski kenarla kalıyordu).
      @server.websocket_clients.each { |c| start_initial_sync(c) }
      log("çizgiler #{on ? 'açık: tüm kenarlar' : 'kapalı: yalnız serbest kenarlar'}")
    end

    # ------------------------------------------------------------------
    # Görüntü ön ayarları (Özcan 02.12). Kullanıcının seçtiği klasörde ayar başına bir .json;
    # klasör yolu ve kullanıcı varsayılanı Lens kütüphanesinde (her projede aynı, .skp'ye yazılmaz).
    # ------------------------------------------------------------------
    GENEL_FILE = File.join(LIB_DIR, 'genel.json')

    def genel_ayar
      File.exist?(GENEL_FILE) ? JSON.parse(File.read(GENEL_FILE, encoding: 'UTF-8')) : {}
    rescue StandardError
      {}
    end

    def onayar_folder
      f = genel_ayar['onayar_klasor']
      f.is_a?(String) && File.directory?(f) ? f : nil
    end

    def onayar_names(folder)
      return [] unless folder
      Dir.glob(File.join(folder.gsub('\\', '/'), '*.json')).map { |f| File.basename(f, '.json') }.sort_by { |n| [n.downcase] }
    rescue StandardError
      []
    end

    def send_onayar(client)
      folder = onayar_folder
      send_to(client, t: 'oa_durum', klasor: folder, liste: onayar_names(folder), boyut: genel_ayar['boyut2'])
    end

    # Arayüz boyu (Özcan 03.12): 60 / 50 / 40 (30 kalktı), Lens genel ayarı; açılışta oa_durum ile geri gelir.
    def save_boyut(v)
      v = v.to_s
      return unless %w[60 50 40].include?(v)
      FileUtils.mkdir_p(LIB_DIR)
      File.write(GENEL_FILE, JSON.pretty_generate(genel_ayar.merge('boyut2' => v))) # 50 temelli yeni kademe (03.12)
    rescue StandardError => e
      log("arayüz boyu kaydedilemedi: #{e.message}")
    end

    def pick_onayar_folder(client)
      dir = modal { UI.select_directory(title: 'Lens ön ayar klasörü seç') }
      return if dir.nil? || dir.empty?
      FileUtils.mkdir_p(LIB_DIR)
      File.write(GENEL_FILE, JSON.pretty_generate(genel_ayar.merge('onayar_klasor' => dir)))
      send_onayar(client)
    rescue StandardError => e
      log("ön ayar klasörü kaydedilemedi: #{e.message}")
    end

    def onayar_file_name(name)
      n = name.to_s.gsub(%r{[\\/:*?"<>|\x00-\x1f]}, '').strip[0, 60]
      n.empty? ? 'Ayar' : n
    end

    def save_onayar(client, name, ayar)
      folder = onayar_folder
      return unless folder && ayar.is_a?(Hash)
      File.write(File.join(folder, "#{onayar_file_name(name)}.json"), JSON.pretty_generate(ayar))
      send_onayar(client)
    rescue StandardError => e
      log("ön ayar kaydedilemedi: #{e.message}")
    end

    # Yükle (Özcan 02.12, Lens içinde liste yok): Windows dosya penceresi ayar klasöründe açılır.
    def pick_onayar_file(client)
      folder = onayar_folder
      return unless folder
      path = modal { UI.openpanel('Lens ayarı yükle', folder + File::SEPARATOR, 'Lens ayarı (*.json)|*.json||') }
      return if path.nil? || path.empty? || !File.exist?(path)
      ayar = JSON.parse(File.read(path, encoding: 'UTF-8'))
      return unless ayar.is_a?(Hash)
      send_to(client, t: 'oa_ayar', ad: File.basename(path, '.json'), ayar: ayar)
    rescue StandardError => e
      log("ön ayar okunamadı: #{e.message}")
    end

    # Hız testi sonucu eklenti klasörüne yazılır (lens_render/hiz_testi.json).
    def save_perf(data)
      return unless data.is_a?(Hash)
      File.write(File.join(__dir__, 'hiz_testi.json'), JSON.pretty_generate(data))
    rescue StandardError => e
      log("hız testi kaydedilemedi: #{e.message}")
    end

    # Pencere boyutlandırma günlüğü (03.12): görüntüleyicinin özet satırları veri/boyut.log'a eklenir, 64 KB'ı geçince baştan.
    BOYUT_LOG = File.join(__dir__, 'veri', 'boyut.log')
    def boyut_log(satir)
      return unless satir.is_a?(Hash)
      FileUtils.mkdir_p(File.dirname(BOYUT_LOG))
      File.delete(BOYUT_LOG) if File.exist?(BOYUT_LOG) && File.size(BOYUT_LOG) > 64 * 1024
      File.open(BOYUT_LOG, 'a') { |f| f.puts("#{Time.now.strftime('%Y-%m-%d %H:%M:%S.%L')} #{JSON.generate(satir)}") }
    rescue StandardError => e
      log("boyut günlüğü yazılamadı: #{e.message}")
    end

    def handle_client_message(client, text)
      msg = JSON.parse(text)
      # Başka bir model oturumunda yazılmış ayar bu modele geçmez.
      return if %w[env lscenes gorunum].include?(msg['t']) && msg.key?('oturum') && msg['oturum'] != @oturum
      case msg['t']
      when 'resync' then start_initial_sync(client)
      when 'camera' then send_to(client, camera_payload) if @model
      when 'env' then save_env(client, msg['env'])
      when 'gorunum' then save_gorunum(msg['ayar'])
      when 'scene_go' then go_scene(msg['name'])
      when 'scene_add' then add_scene(msg['name'], msg['cam'])
      when 'lscenes' then save_lscenes(client, msg['list'])
      when 'camera_set' then set_camera(msg['cam'])
      when 'scene_move' then move_scene(msg['name'])
      when 'perf' then save_perf(msg['data'])
      when 'lib_yenile' then send_lib_list(client)
      when 'hdri_pick' then UI.start_timer(0, false) { pick_hdri(client) }
      when 'cizgi' then set_all_edges(client, msg['on'] == true)
      when 'oa_klasor' then UI.start_timer(0, false) { pick_onayar_folder(client) }
      when 'oa_kaydet' then save_onayar(client, msg['ad'], msg['ayar'])
      when 'oa_sec' then UI.start_timer(0, false) { pick_onayar_file(client) }
      when 'boyut' then save_boyut(msg['v'])
      when 'boyut_log' then boyut_log(msg['satir'])
      when 'mat_uygula' then mat_uygula(client, msg)
      when 'mat_pipet' then mat_pipet(client, msg['ray'])
      when 'mat_ayar' then mat_ayar(msg['id'], msg['r'], msg['olcek'])
      when 'doku' then @doku_kuyrugu << [client, msg['id']] if @doku_kuyrugu.length < 4096
      when 'kutup_klasor' then UI.start_timer(0, false) { kutup_klasor_ac }
      when 'nesne_koy' then nesne_koy(client, msg)
      when 'mevsim' then mevsim_ayarla(client, msg['v'])
      when 'cephe_mantola' then cephe_mantola(client, msg)
      when 'cephe_bol' then cephe_bol(client, msg)
      when 'cephe_derz' then cephe_derz(client, msg)
      when 'kaplama_gonder' then kaplama_gonder(client, msg)
      when 'lens_nesne_sil' then lens_nesne_sil(client, msg['anahtar'])
      when 'cevre_kaydet' then cevre_kaydet(client, msg['veri'])
      when 'cevre_sil' then cevre_sil(client)
      when 'cevre_indir' then cevre_indir(client, msg)
      when 'cevre_gonder' then cevre_gonder(client, msg)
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

    # Lens'teki ortam ayarı bellekte tutulur; düğmeye basınca ya da kaydırınca modele
    # hiç yazılmaz, Geri Al listesine adım eklemez (Özcan 01.12: ayar .skp'de kalsın,
    # model yük almasın). Model kaydedilirken (onPreSaveModel) son hâli yazılır.
    # 0.4.65: "model değişmemişse hemen yaz" kaldırıldı (Testçi 01.12 22:55: düğmeye
    # basılır basılmaz SketchUp kapandı; ilişkisi kesin değil, risk alınmadı).
    def save_env(client, env)
      return unless @model && env.is_a?(Hash)
      json = JSON.generate(env)
      return if json.bytesize > MAX_ENV_BYTES || json == @env_json
      @env_json = json
      # Diğer açık görüntüleyiciler de aynı ortama geçsin.
      @server.websocket_clients.each { |c| send_env(c) unless c.equal?(client) }
    end

    # Kaydetmeden hemen önce: bellekteki ayar modeldekinden farklıysa yaz.
    def flush_env(model = @model)
      return unless @model && model.equal?(@model)
      write_env if @env_json && read_env != @env_json
      write_lscenes if @lscenes_json && read_lscenes != @lscenes_json
      write_gorunum if @gorunum_json && read_gorunum != @gorunum_json
    end

    # Saydam işlem: önceki SketchUp işlemine katılır, Geri Al'da ayrı adım olmaz.
    # O işlem geri alınırsa modeldeki eski değer kalır ama Lens bellekteki ayarı
    # kullanmaya devam eder ve bir sonraki kayıtta yeniden yazar.
    def write_env
      @model.start_operation('Lens ortam ayarı', true, false, true)
      @model.set_attribute(ENV_DICT, ENV_KEY, @env_json)
      @model.commit_operation
    end

    # ------------------------------------------------------------------
    # Lens sahneleri (Özcan 02.12): SketchUp'ın sahne listesine geçmez, Lens'te
    # eklenir/silinir. Ortam ayarı gibi bellekte tutulur, model kaydedilirken
    # saydam işlemle .skp'ye yazılır (Geri Al adımı yok, ek dosya yok).
    # ------------------------------------------------------------------

    def save_lscenes(client, list)
      return unless @model && list.is_a?(Array)
      clean = list.first(MAX_LSCENES).filter_map do |it|
        next unless it.is_a?(Hash) && it['name'].is_a?(String) && it['cam'].is_a?(Hash) && valid_cam?(it['cam'])
        { 'name' => it['name'].strip[0, MAX_SCENE_NAME], 'cam' => it['cam'] }
      end
      json = JSON.generate(clean)
      if list.length > MAX_LSCENES || json.bytesize > MAX_LSCENES_BYTES
        # Sınır aşıldı: kayıtlı liste değişmez, isteyen pencere gerçek listeye döner (0.4.98).
        send_lscenes(client)
        return
      end
      return if json == @lscenes_json
      @lscenes_json = json
      @server.websocket_clients.each { |c| send_lscenes(c) unless c.equal?(client) }
      # 0.4.73 (Testçi 02.12): sahne ekleme/silme modeli "değişti" işaretlemiyordu; kaydetmeden
      # kapatılırsa Lens sahneleri kayboluyordu. Artık hemen saydam işlemle yazılır (SketchUp
      # sahnesi eklemek gibi model değişmiş sayılır), Geri Al'da ayrı adım olmaz.
      write_lscenes
    end

    def send_lscenes(client)
      @server.send_text(client, %({"t":"lscenes","list":#{@lscenes_json || '[]'},"sinir":#{MAX_LSCENES}}))
    end

    def write_lscenes
      @model.start_operation('Lens sahneleri', true, false, true)
      @model.set_attribute(ENV_DICT, LSCENES_KEY, @lscenes_json)
      @model.commit_operation
    end

    def read_lscenes
      v = @model.get_attribute(ENV_DICT, LSCENES_KEY)
      return nil unless v.is_a?(String) && !v.empty? && v.bytesize <= MAX_LSCENES_BYTES
      JSON.parse(v).is_a?(Array) ? v : nil
    rescue JSON::ParserError
      nil
    end

    # Lens sahnesine geçiş: SketchUp'ın bakışı o kameraya alınır (Lens izler).
    # Kamera değişimi SketchUp'ta Geri Al adımı değildir; seçili sahne değişmez.
    def set_camera(cam)
      return unless @model && cam.is_a?(Hash) && valid_cam?(cam)
      @model.active_view.camera.set(point_in(cam['eye']), point_in(cam['target']), Geom::Vector3d.new(*cam['up'].map(&:to_f)))
    end

    # Eski "Lens sahne N" SketchUp sahnesini Lens sahnesine taşı: kamerası
    # görüntüleyiciye gider, SketchUp sahnesi silinir (Özcan basınca; Geri Al ile döner).
    def move_scene(name)
      return unless @model.respond_to?(:pages) && name.is_a?(String)
      page = @model.pages.find { |pg| pg.name == name }
      return unless page
      cam = SceneExporter.page_camera(page.camera)
      return unless cam
      @model.start_operation('Lens sahnesine taşı', true)
      @model.pages.erase(page)
      @model.commit_operation
      broadcast(t: 'scene_moved', name: name, cam: cam)
      scenes_changed
    end

    # Kaydedilen görüntü (1.3.2, Özcan 09.12 21:51 "model kaydedilirse varsayılan görüntü ile başlamasın kaydedilenle
    # başlasın"): görüntüleyici son hâlini yollar, bellekte tutulur; yalnız model kaydedilirken saydam işlemle yazılır.
    # Görüntü değişikliği tek başına modeli "değişti" yapmaz (kaydet sorusu çıkmaz, Geri Al'a adım eklemez).
    def save_gorunum(ayar)
      return unless @model && ayar.is_a?(Hash)
      json = JSON.generate(ayar)
      return if json.bytesize > MAX_ENV_BYTES
      @gorunum_json = json
    end

    def write_gorunum
      @model.start_operation('Lens görüntüsü', true, false, true)
      @model.set_attribute(ENV_DICT, GORUNUM_KEY, @gorunum_json)
      @model.commit_operation
    end

    def read_gorunum
      v = @model.get_attribute(ENV_DICT, GORUNUM_KEY)
      return nil unless v.is_a?(String) && !v.empty? && v.bytesize <= MAX_ENV_BYTES
      JSON.parse(v).is_a?(Hash) ? v : nil
    rescue JSON::ParserError
      nil
    end

    def send_gorunum(client)
      @server.send_text(client, %({"t":"gorunum","ayar":#{@gorunum_json || 'null'}}))
    end

    def read_env
      v = @model.get_attribute(ENV_DICT, ENV_KEY)
      return nil unless v.is_a?(String) && !v.empty? && v.bytesize <= MAX_ENV_BYTES
      JSON.parse(v).is_a?(Hash) ? v : nil
    rescue JSON::ParserError
      nil
    end

    # ------------------------------------------------------------------
    # Sahneler: SketchUp sahneleri Lens'te listelenir; Lens'ten eklenen sahne
    # SketchUp'a gerçek bir sahne olarak eklenir (.skp ile kaydedilir).
    # ------------------------------------------------------------------

    def scenes_message
      return nil unless @model.respond_to?(:pages)
      pages = @model.pages
      sel = pages.selected_page
      list = pages.map do |pg|
        item = { name: pg.name.to_s }
        item[:old_lens] = true if pg.name.to_s =~ OLD_LENS_SCENE
        cam = pg.respond_to?(:camera) ? SceneExporter.page_camera(pg.camera) : nil
        item[:cam] = cam if cam
        item
      end
      { t: 'scenes', list: list, selected: sel&.name&.to_s }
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
      # Malzemesiz yüzeylerin ön ve arka yüz renkleri (Stiller > Düzenle > Yüz). Ters dönmüş
      # malzemesiz yüzey SketchUp'ta arka yüz rengiyle (çoğunlukla gri-mavi) görünür.
      { t: 'style', sky: sky, ground: ground, bg: bg, face_front: col.call('FaceFrontColor'), face_back: col.call('FaceBackColor'),
        edge: col.call('ForegroundColor'),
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
      @sel_seen = page.name.to_s
      page_changed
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

    # Dosya penceresi açıkken (0.4.98): Windows zamanlayıcıyı çalıştırmayı sürdürür; o arada gelen mesaj
    # (sahne ekleme vb.) pencerenin ortasında model işlemi başlatmasın diye adımlar bekletilir.
    def modal
      @modal = true
      yield
    ensure
      @modal = false
    end

    def tick(budget_s = 0.020)
      return if @modal
      @server.poll(0.006)
      return unless ensure_model
      refresh_context
      return if @server.websocket_clients.empty?

      deadline = now + budget_s

      if @resync_all
        @resync_all = false
        @dirty_defs.clear
        @server.websocket_clients.each { |c| start_initial_sync(c) }
      end

      flush_materials
      flush_doku(now + MAT_BUDGET_S)
      flush_sun
      flush_scenes
      flush_page_recheck
      # Arada bir tüm bilinen örnekler taranır: silinmiş örneklerin kaydı bırakılır (0.4.98, bellek).
      if @vis_scan.nil? && now > (@next_sweep ||= now + SWEEP_S)
        @next_sweep = now + SWEEP_S
        start_visibility_scan
      end
      step_visibility_scan
      flush_tags
      flush_style
      flush_viewer_files
      flush_dirty_defs
      flush_xf
      flush_camera
      # İlk gönderimde malzemeler kendi küçük payıyla (0.4.99): 0.4.98'de geometrinin payından yiyordu,
      # dokulu malzemelerin rengi hesaplanırken tanımlar bekledi (satış ofisi 44 -> 53 sn, Testçi).
      mat_deadline = now + MAT_BUDGET_S
      @server.websocket_clients.each { |c| send_pending_materials(c, mat_deadline) }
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
        @mat_msgs.delete(mat.entityID)
        broadcast(material_msg(mat))
      end
      @dirty_mats.clear
    end

    # Malzeme mesajı önbellekte (0.4.98): dokulu malzemenin ortalama rengi bir kez hesaplanır,
    # malzeme değişince yeniden (flush_materials önbelleği siler).
    def material_msg(mat)
      @mat_msgs[mat.entityID] ||= begin
        k = malzeme_kaplamasi(mat)
        (k && kaplama_mesaji(SceneExporter.mat_id(mat), k, mat.respond_to?(:display_name) ? mat.display_name : mat.name)) ||
          SceneExporter.material_message(mat)
      end
    end

    def send_pending_materials(client, deadline)
      q = client.data[:mats]
      return if q.nil? || q.empty?
      until q.empty?
        mat = q.shift
        send_to(client, material_msg(mat)) unless mat.respond_to?(:valid?) && !mat.valid?
        break if now > deadline
      end
    end

    # Etiket görünürlüğü yalnızca küçük bir harita olarak gider; geometri
    # yeniden gönderilmez.
    # SketchUp sahne geçişinde etiketleri değiştirirken etiket olayı
    # göndermeyebiliyor (Testçi, Hürriyet: l803 önceki sahnede gizli kaldı);
    # bu yüzden arada bir de karşılaştırılır. Değişmediyse gönderilmez.
    def flush_tags
      t = now
      return unless @tags_dirty || t >= @tags_next
      @tags_next = t + TAGS_POLL_S
      @tags_dirty = false
      msg = SceneExporter.tags_message(@model)
      return if msg[:items] == @tags_sig
      @tags_sig = msg[:items]
      broadcast(msg)
    end

    # Başka sahneye geçildi (SketchUp'ta sekmeyle ya da Lens'ten). Sahne
    # etiketleri ve gizli nesneleri değiştirir ama bunlar için olay gelmeyebilir
    # (Hürriyet '1.Kat': SketchUp 12 örneği gizliyor, Lens hepsini gösteriyordu).
    # Etiketler hemen, bilinen örneklerin gizliliği hemen ve geçiş animasyonu
    # sürerken/bittikten sonra yeniden denetlenir.
    def page_changed
      @tags_dirty = true
      t = now
      @page_rechecks = PAGE_RECHECK_S.map { |d| t + d }
      start_visibility_scan
    end

    def flush_page_recheck
      return if @page_rechecks.empty? || now < @page_rechecks.first
      @page_rechecks.shift
      @tags_dirty = true
      start_visibility_scan
    end

    # Gizlilik taraması: yalnızca hidden? okunur, matris hesaplanmaz. Büyük
    # modelde (on binlerce örnek) SketchUp'ı kilitlememek için adımlara bölünür.
    def start_visibility_scan
      @vis_scan = [@xf_cache.keys, 0]
    end

    def step_visibility_scan(budget_s = VIS_SCAN_BUDGET_S)
      return unless @vis_scan
      ids, i = @vis_scan
      deadline = now + budget_s
      n = ids.length
      while i < n
        check_instance_hidden(ids[i])
        i += 1
        break if (i & 255).zero? && now > deadline
      end
      if i >= n
        @vis_scan = nil
      else
        @vis_scan[1] = i
      end
    end

    def check_instance_hidden(id)
      entry = @xf_cache[id]
      return unless entry
      inst = entry[2]
      return if inst.nil?
      if inst.respond_to?(:valid?) && !inst.valid?
        @xf_cache.delete(id) # silinmiş örnek: Ruby nesnesi bırakılır (içindeki tanım silinirken zaten yenilendi)
        return
      end
      return if SceneExporter.hidden?(inst) == entry[1][2]
      parent = inst.parent
      owner = parent.is_a?(Sketchup::ComponentDefinition) ? SceneExporter.def_id(parent) : SceneExporter::ROOT_ID
      mark_def_dirty(owner)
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
      if msg[:selected] != @sel_seen
        @sel_seen = msg[:selected]
        page_changed
      end
      sig = [msg[:list].map { |x| [x[:name], x[:cam]] }, msg[:selected]]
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
      sig = msg.values_at(:sky, :ground, :bg, :draw_sky, :draw_ground, :face_front, :face_back, :edge)
      return if sig == @style_sig
      @style_sig = sig
      broadcast(msg)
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

    # Uzaktan hız testi: lens_render/hiz_testi_baslat dosyası konunca açık Lens
    # pencerelerinde Hız testi başlar, dosya silinir; sonuç hiz_testi.json'a yazılır.
    def check_perf_trigger
      f = File.join(__dir__, 'hiz_testi_baslat')
      return unless File.exist?(f)
      File.delete(f)
      log('uzaktan hız testi başlatıldı')
      broadcast(t: 'perf_run')
    rescue StandardError => e
      log("hız testi tetiklenemedi: #{e.message}")
    end

    def flush_viewer_files
      t = now
      return if t < @viewer_next
      @viewer_next = t + VIEWER_POLL_S
      check_perf_trigger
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
      @server.send_text(client, %({"t":"env","env":#{@env_json || '{}'}}))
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
            d[:sent_edges] = (d[:sent_edges] || 0) + (entry[:edges] || 0)
            enqueue_unseen(c, entry[:child_defs])
            break if now > deadline
          end
        end
        finish_initial(c) if d[:initial] && d[:queue].empty? && d[:updates].empty? && (d[:mats].nil? || d[:mats].empty?)
      end
    end

    def finish_initial(client)
      d = client.data
      d[:initial] = false
      ms = ((now - d[:started]) * 1000).round
      send_to(client, t: 'ready', defs: d[:sent_defs], tris: d[:sent_tris], edges: d[:sent_edges] || 0, cizgi: @all_edges, ms: ms)
      @stats = { defs: d[:sent_defs], tris: d[:sent_tris], edges: d[:sent_edges] || 0, last_ms: ms }
      log("ilk gönderim bitti: #{d[:sent_defs]} tanım, #{d[:sent_tris]} üçgen, #{d[:sent_edges]} kenar, #{ms} ms")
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
          @job = SceneExporter::DefJob.new(@model, id, ents, @xf_cache, @context, all_edges: @all_edges, yuz_kaplama: yuz_kaplama_var?)
        end
        job = @job
        finished = job.step(deadline)
        # step sırasında iş iptal edilmiş olabilir (invalidate).
        next unless finished && @job.equal?(job)
        @def_cache[job.id] = { frames: job.frames, child_defs: job.child_defs, tris: job.tris, edges: job.edges, mats: job.mats }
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

    def onComponentRemoved(_definitions, definition)
      guard { @sync.definition_removed(definition) }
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
      guard { @sync.rescan_instances; @sync.kaplama_geri_al; @sync.cevre_geri_al }
    end

    def onTransactionRedo(_model)
      guard { @sync.rescan_instances; @sync.kaplama_geri_al; @sync.cevre_geri_al }
    end

    def onPreSaveModel(model)
      guard { @sync.flush_env(model) }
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

  # SketchUp kapanırken Lens kendini önce durdurur: zamanlayıcı, gözlemciler ve
  # sunucu, modeller silinmeden kapanır (Özcan: Lens açıkken kapatılan üç
  # SketchUp'tan ikisi BugSplat verdi). AppObserver listesi değiştirilmez.
  class QuitWatcher < Sketchup::AppObserver
    def self.install
      return if @installed || !Sketchup.respond_to?(:add_observer)
      Sketchup.add_observer(new)
      @installed = true
    end

    def onQuit
      LensRender.quit_cleanup
    rescue StandardError
      nil
    end
  end

  # Kapanış (Testçi, 0.4.37 kapanis.log + elle denemeler): onQuit içinde pencereyi
  # kapatmak çökmeye yol açıyor (log 'onQuit'te kalıyor). Belirleyici olan Lens'in
  # durması: zamanlayıcı ve gözlemcilerin modelden ayrılması; pencereye ve sunucuya
  # dokunulmaz, SketchUp kendisi kapatır. AppObserver listesi değiştirilmez.
  def self.quit_cleanup
    kapanis_log('onQuit')
    timer = instance_variable_get(:@timer)
    UI.stop_timer(timer) if timer
    instance_variable_set(:@timer, nil)
    sync = instance_variable_get(:@sync)
    begin
      sync&.detach
    rescue StandardError
      nil
    end
    # Sunucu durdurulmaz: açık WebSocket soketini kapatmak kapanmakta olan pencereyi
    # tetikleyip çöktürüyor (Testçi 0.4.38, adım adım log). Süreç bitince soketler kapanır.
    kapanis_log('Lens durdu')
  end

  KAPANIS_LOG = File.join(__dir__, 'veri', 'kapanis.log')
  def self.kapanis_log(event)
    dir = File.dirname(KAPANIS_LOG)
    return unless File.directory?(dir)
    File.delete(KAPANIS_LOG) if File.exist?(KAPANIS_LOG) && File.size(KAPANIS_LOG) > 32 * 1024
    File.open(KAPANIS_LOG, 'a') { |f| f.puts("#{Time.now.strftime('%Y-%m-%d %H:%M:%S.%L')} pid #{Process.pid} #{event}") }
  rescue StandardError
    nil
  end
end
