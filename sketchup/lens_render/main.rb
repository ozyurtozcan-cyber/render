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
        # Sunucu durdurulup başka bir portta açıldıysa pencere yeni adrese geçer (0.4.98).
        @dialog.set_url(url) if @dialog_url != url
        @dialog_url = url
        @dialog.bring_to_front
        return
      end
      @dialog = UI::HtmlDialog.new(
        dialog_title: 'Lens - Canlı Render',
        preferences_key: 'LensRender.viewer',
        scrollable: false,
        # Kenardan boyutlama 0.4.86'da kilitlenmişti (Intel ekran kartı donmaları); Özcan Discrete GPU moduna geçti,
        # Testçi donma olmadığını doğruladı → yeniden açık (Özcan 03.12 23:05 "test et sorun yoksa açalım").
        resizable: true,
        width: 1100,
        height: 720,
        # Kenarından sıfıra kadar küçültülünce görüntü siyah kalıyordu (Özcan 03.12): en küçük boy.
        min_width: 480,
        min_height: 320,
        style: UI::HtmlDialog::STYLE_WINDOW
      )
      @dialog_url = url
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

  ICON_DIR = File.join(PLUGIN_DIR, 'icons')

  # Lens logosu: Windows'ta SVG (her ölçekte keskin), diğerlerinde PNG.
  def self.icon(size)
    svg = File.join(ICON_DIR, 'lens.svg')
    return svg if Sketchup.platform == :platform_win && File.exist?(svg)
    File.join(ICON_DIR, "lens_#{size}.png")
  end

  def self.command(text, tip, title = tip, &block)
    cmd = UI::Command.new(text, &block)
    cmd.small_icon = icon(16)
    cmd.large_icon = icon(32)
    cmd.tooltip = title
    cmd.status_bar_text = tip
    cmd
  end

  unless file_loaded?(__FILE__)
    open_cmd = command('Lens canlı render', 'Canlı Render', 'Lens') do
      LensRender.open_in_dialog
    end
    browser_cmd = command('Canlı görüntüleyiciyi tarayıcıda aç',
                          'Lens canlı render penceresini tarayıcıda aç') { LensRender.open_in_browser }

    menu = UI.menu('Extensions').add_submenu('Lens')
    menu.add_item(browser_cmd)
    open_cmd_menu = command('Canlı görüntüleyiciyi SketchUp penceresinde aç',
                            'Lens canlı render penceresini SketchUp içinde aç') { LensRender.open_in_dialog }
    menu.add_item(open_cmd_menu)
    menu.add_separator
    menu.add_item('Sahneyi yeniden gönder') { LensRender.resync }
    menu.add_item('Durum') { UI.messagebox(LensRender.status_text) }
    menu.add_item('Sunucuyu durdur') { LensRender.stop }

    # Araç çubuğu: Lens logolu tek düğme (render penceresini açar). İlk
    # kurulumda görünür; kullanıcı kapatırsa SketchUp o tercihi hatırlar.
    toolbar = UI::Toolbar.new('Lens')
    toolbar.add_item(open_cmd)
    toolbar.get_last_state == TB_NEVER_SHOWN ? toolbar.show : toolbar.restore
    file_loaded(__FILE__)
  end
end
