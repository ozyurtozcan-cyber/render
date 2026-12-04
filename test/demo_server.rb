# frozen_string_literal: true
#
# SketchUp olmadan uçtan uca deneme: sahte modeli sunar ve kırmızı küpü
# sürekli taşır, rengini değiştirir. Tarayıcıda http://127.0.0.1:PORT/ açın.
#   ruby test/demo_server.rb [port]

require_relative 'demo_scene'

port = (ARGV[0] || 8765).to_i
scene = DemoScene.build
model = scene[:model]
viewer = File.expand_path('../sketchup/lens_render/viewer', __dir__)
server = LensRender::WsServer.new(static_root: viewer, port: port, logger: ->(m) { warn m })
server.start
sync = LensRender::Sync.new(server, logger: ->(m) { warn m })
sync.attach(model)
$stdout.puts "PORT=#{server.port}"
$stdout.flush

m = DemoScene::M
t0 = Process.clock_gettime(Process::CLOCK_MONOTONIC)
last_color = 0
loop do
  t = Process.clock_gettime(Process::CLOCK_MONOTONIC) - t0
  # DEMO_DURGUN=1: sahne kımıldamaz (görüntü karşılaştırma testleri için).
  t = 1.0 if ENV['DEMO_DURGUN']
  # Küp çember üzerinde dönsün (SketchUp'ta Taşı aracının yaptığı gibi).
  x = Math.cos(t) * 2 * m - 0.5 * m
  y = Math.sin(t) * 1.2 * m - 0.5 * m
  scene[:cube].transformation = Geom::Transformation.rotz_translation(t, x, y, 0)
  model.entities.modified(scene[:cube])
  if (t / 3).floor != last_color
    last_color = (t / 3).floor
    scene[:red].color = Sketchup::Color.new(*(last_color.even? ? [214, 64, 52] : [52, 120, 214]))
    model.materials.changed(scene[:red])
  end
  sync.tick
  sleep 0.03
end
