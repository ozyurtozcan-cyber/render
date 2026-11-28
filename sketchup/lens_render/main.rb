# frozen_string_literal: true
#
# Lens - menü, zamanlayıcı ve model değişimi takibi.

require 'sketchup'
require_relative 'ws_server'
require_relative 'scene_exporter'
require_relative 'sync'

module LensRender
  DEFAULT_PORT = 8765
  TICK_SECONDS = 0.03 # ~33 güncelleme/saniye

  class << self
    attr_reader :server, :sync

    def logger
      @logger ||= ->(msg) { puts msg }
    end

    def running?
      !@server.nil? && @server.running?
    end

    def start
      return @server.port if running?
      viewer_dir = File.join(PLUGIN_DIR, 'viewer')
      @server = WsServer.new(static_root: viewer_dir, port: DEFAULT_PORT, logger: logger)
      @server.start
      @sync = Sync.new(@server, logger: logger)
      @sync.attach(Sketchup.active_model) if Sketchup.active_model
      @timer = UI.start_timer(TICK_SECONDS, true) { safe_tick }
      Sketchup.add_observer(app_observer)
      @server.port
    end

    def stop
      UI.stop_timer(@timer) if @timer
      @timer = nil
      @sync&.detach
      @server&.stop
      Sketchup.remove_observer(app_observer) if @app_observer
      @server = nil
      @sync = nil
    end

    def safe_tick
      @sync&.tick
    rescue StandardError => e
      # Hata olsa bile zamanlayıcı dursun istemiyoruz; yalnızca kaydet.
      logger.call("[Lens] adım hatası: #{e.class}: #{e.message}\n#{e.backtrace&.first(5)&.join("\n")}")
    end

    def url
      "http://127.0.0.1:#{@server.port}/"
    end

    def open_in_browser
      start
      UI.openURL(url)
    end

    def open_in_dialog
      start
      if @dialog&.visible?
        @dialog.bring_to_front
        return
      end
      @dialog = UI::HtmlDialog.new(
        dialog_title: 'Lens - Canlı Render',
        preferences_key: 'LensRender.viewer',
        scrollable: false,
        resizable: true,
        width: 1100,
        height: 720,
        style: UI::HtmlDialog::STYLE_WINDOW
      )
      @dialog.set_url(url)
      @dialog.show
    end

    def resync
      @sync&.request_full_resync
    end

    def status_text
      return 'Sunucu kapalı.' unless running?
      s = @sync.stats
      "Sunucu açık: #{url}\n" \
        "Bağlı görüntüleyici: #{@server.websocket_clients.size}\n" \
        "Son ilk gönderim: #{s[:defs]} tanım, #{s[:tris]} üçgen, #{s[:last_ms]} ms"
    end

    def app_observer
      @app_observer ||= AppWatcher.new
    end
  end

  # Yeni model açılınca / modeller arası geçişte senkronu yeni modele taşır.
  class AppWatcher < Sketchup::AppObserver
    def onNewModel(model)
      reattach(model)
    end

    def onOpenModel(model)
      reattach(model)
    end

    def onActivateModel(model)
      reattach(model)
    end

    private

    def reattach(model)
      return if model.nil? || !LensRender.running?
      LensRender.sync.attach(model)
    rescue StandardError => e
      LensRender.logger.call("[Lens] model değişimi hatası: #{e.message}")
    end
  end

  unless file_loaded?(__FILE__)
    menu = UI.menu('Extensions').add_submenu('Lens')
    menu.add_item('Canlı görüntüleyiciyi tarayıcıda aç') { LensRender.open_in_browser }
    menu.add_item('Canlı görüntüleyiciyi SketchUp penceresinde aç') { LensRender.open_in_dialog }
    menu.add_separator
    menu.add_item('Sahneyi yeniden gönder') { LensRender.resync }
    menu.add_item('Durum') { UI.messagebox(LensRender.status_text) }
    menu.add_item('Sunucuyu durdur') { LensRender.stop }
    file_loaded(__FILE__)
  end
end
