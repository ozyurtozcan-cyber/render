# frozen_string_literal: true
#
# Lens - canlı senkron denetleyicisi.
#
# Gözlemciler (observer) yalnızca "neyin kirlendiğini" not eder; asıl iş
# zamanlayıcı adımında (tick) yapılır. Böylece:
#   * Bir taşıma işlemi onlarca olay üretse bile tek mesaj gider.
#   * İşlem (operation) ortasında yarım durum okunmaz.
#   * SketchUp'ın arayüzü kilitlenmez (her adımda süre bütçesi var).

require 'json'

module LensRender
  class Sync
    PROTOCOL = 1

    attr_reader :model, :stats

    def initialize(server, logger: nil)
      @server = server
      @logger = logger
      @model = nil
      @xf_cache = {}        # inst_id => [matris, imza]
      @dirty_defs = {}      # def_id => true
      @dirty_mats = {}      # mat entityID => Material
      @pending_xf = {}      # inst_id => matris
      @camera_dirty = false
      @resync_all = false
      @attached = []        # [entities, observer] çiftleri
      @observed = {}        # entities.object_id => true
      @def_index = {}       # def_id => ComponentDefinition (hızlı arama)
      @stats = { defs: 0, tris: 0, last_ms: 0 }

      @entities_observer = EntitiesWatcher.new(self)
      @definitions_observer = DefinitionsWatcher.new(self)
      @materials_observer = MaterialsWatcher.new(self)
      @view_observer = ViewWatcher.new(self)
      @layers_observer = LayersWatcher.new(self)
      @model_observer = ModelWatcher.new(self)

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
      @model = model
      @xf_cache.clear
      @dirty_defs.clear
      @pending_xf.clear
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
      safe { @model.active_view.remove_observer(@view_observer) }
      @model = nil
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

    # ------------------------------------------------------------------
    # Gözlemcilerden gelen bildirimler
    # ------------------------------------------------------------------

    def mark_dirty(entities)
      @dirty_defs[SceneExporter.owner_id(entities)] = true
    end

    def entity_modified(entities, entity)
      if SceneExporter.instance?(entity)
        id = SceneExporter.inst_id(entity)
        cached = @xf_cache[id]
        sig = SceneExporter.instance_signature(entity)
        if cached && cached[1] == sig
          m = SceneExporter.matrix(entity.transformation)
          if cached[0] != m
            cached[0] = m
            @pending_xf[id] = m
          end
          return
        end
      end
      mark_dirty(entities)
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

    def request_full_resync
      @resync_all = true
    end

    # Geri al / yinele sonrası: bilinen tüm örnekleri tarayıp değişeni bul.
    def rescan_instances
      @xf_cache.each do |id, entry|
        inst = entry[2]
        next if inst.nil?
        if inst.respond_to?(:valid?) && !inst.valid?
          next
        end
        sig = SceneExporter.instance_signature(inst)
        if sig != entry[1]
          parent = inst.parent
          @dirty_defs[parent.is_a?(Sketchup::ComponentDefinition) ? SceneExporter.def_id(parent) : SceneExporter::ROOT_ID] = true
          next
        end
        m = SceneExporter.matrix(inst.transformation)
        next if m == entry[0]
        entry[0] = m
        @pending_xf[id] = m
      end
    end

    # ------------------------------------------------------------------
    # İstemciler
    # ------------------------------------------------------------------

    # Yeni bağlanan görüntüleyiciye tüm sahneyi parça parça yollar.
    def start_initial_sync(client)
      return unless @model
      send_to(client, t: 'hello', protocol: PROTOCOL, model: model_title, units: 'm', up: 'z')
      send_to(client, t: 'reset')
      @model.materials.each { |m| send_to(client, SceneExporter.material_message(m)) }
      client.data[:queue] = [SceneExporter::ROOT_ID]
      client.data[:seen] = { SceneExporter::ROOT_ID => true }
      client.data[:started] = now
      client.data[:sent_defs] = 0
      client.data[:sent_tris] = 0
      client.data[:need_camera] = true
    end

    def handle_client_message(client, text)
      msg = JSON.parse(text)
      case msg['t']
      when 'resync' then start_initial_sync(client)
      when 'camera' then send_to(client, camera_payload)
      end
    rescue JSON::ParserError
      nil
    end

    # ------------------------------------------------------------------
    # Zamanlayıcı adımı
    # ------------------------------------------------------------------

    def tick(budget_s = 0.025)
      @server.poll(0.008)
      return unless @model && !@server.websocket_clients.empty?

      deadline = now + budget_s

      if @resync_all
        @resync_all = false
        @dirty_defs.clear
        @server.websocket_clients.each { |c| start_initial_sync(c) }
      end

      flush_materials
      flush_defs
      flush_xf
      flush_camera
      continue_initial_syncs(deadline)
      @server.poll(0.008)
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

    def send_to(client, hash)
      @server.send_text(client, JSON.generate(hash))
    end

    def broadcast(hash)
      @server.broadcast(JSON.generate(hash))
    end

    def flush_materials
      return if @dirty_mats.empty?
      @dirty_mats.each_value do |mat|
        next if mat.respond_to?(:valid?) && !mat.valid?
        broadcast(SceneExporter.material_message(mat))
      end
      @dirty_mats.clear
    end

    def flush_defs
      return if @dirty_defs.empty?
      ids = @dirty_defs.keys
      @dirty_defs.clear
      ids.each do |id|
        ents = entities_for(id)
        if ents.nil?
          broadcast(t: 'undef', id: id)
          next
        end
        msg, child_defs, = SceneExporter.export_definition(ents, id, @xf_cache)
        msg[:ts] = epoch_ms
        broadcast(msg)
        # Yeni eklenen bir bileşen, henüz gönderilmemiş tanımlar getirebilir.
        @server.websocket_clients.each { |c| enqueue_unseen(c, child_defs) }
      end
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

    def continue_initial_syncs(deadline)
      @server.websocket_clients.each do |c|
        q = c.data[:queue]
        next if q.nil?
        if c.data[:need_camera]
          send_to(c, camera_payload)
          c.data[:need_camera] = false
        end
        until q.empty?
          # Tarayıcı yetişemiyorsa bekle (bellek şişmesin).
          break if c.pending_bytes > 32 * 1024 * 1024
          id = q.shift
          ents = entities_for(id)
          next if ents.nil?
          msg, child_defs, tris = SceneExporter.export_definition(ents, id, @xf_cache)
          send_to(c, msg)
          c.data[:sent_defs] += 1
          c.data[:sent_tris] += tris
          enqueue_unseen(c, child_defs)
          break if now > deadline
        end
        next unless q.empty?
        ms = ((now - c.data[:started]) * 1000).round
        send_to(c, t: 'ready', defs: c.data[:sent_defs], tris: c.data[:sent_tris], ms: ms)
        @stats = { defs: c.data[:sent_defs], tris: c.data[:sent_tris], last_ms: ms }
        log("ilk gönderim bitti: #{c.data[:sent_defs]} tanım, #{c.data[:sent_tris]} üçgen, #{ms} ms")
        c.data[:queue] = nil
      end
    end

    def enqueue_unseen(client, defs)
      seen = client.data[:seen]
      return if seen.nil?
      q = client.data[:queue]
      defs.each do |d|
        id = SceneExporter.def_id(d)
        next if seen[id]
        seen[id] = true
        if q
          q << id
        else
          # İlk gönderim bitmiş: yeni tanımı hemen yolla.
          msg, child_defs, = SceneExporter.export_definition(d.entities, id, @xf_cache)
          send_to(client, msg)
          enqueue_unseen(client, child_defs)
        end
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
  end

  class LayersWatcher < Sketchup::LayersObserver
    include Guarded
    def initialize(sync)
      super()
      @sync = sync
    end

    # Etiket (katman) görünürlüğü değişince en güvenli yol tam yeniden gönderim.
    def onLayerChanged(_layers, _layer)
      guard { @sync.request_full_resync }
    end

    def onLayerRemoved(_layers, _layer)
      guard { @sync.request_full_resync }
    end
  end
end
