# frozen_string_literal: true
#
# Testler ve demo için örnek sahne: döşeme + kırmızı küp (grup) +
# aynı sandalye bileşeninden 4 kopya.

require_relative 'fake_sketchup'
$LOAD_PATH.unshift File.expand_path('../sketchup/lens_render', __dir__)
require 'ws_server'
require 'scene_exporter'
require 'sync'

module DemoScene
  M = 39.3701 # 1 metre = 39.37 inç

  def self.build
    model = Sketchup::Model.new('Deneme ofis')
    red = model.materials.add('Kırmızı', [214, 64, 52])
    wood = model.materials.add('Meşe', [176, 132, 86])
    glass = model.materials.add('Cam', [150, 200, 230], 0.35)

    floor = model.entities.add_face([-4 * M, -3 * M, 0], [4 * M, -3 * M, 0], [4 * M, 3 * M, 0], [-4 * M, 3 * M, 0])
    floor.material = nil

    cube_def = model.definitions.add('Grup#1')
    cube_def.entities.add_box(1 * M, 1 * M, 1 * M)
    cube = model.entities.add_group_of(cube_def, Geom::Transformation.translation(-0.5 * M, -0.5 * M, 0))
    cube.material = red

    chair = model.definitions.add('Sandalye')
    chair.entities.add_box(0.45 * M, 0.45 * M, 0.45 * M)
    back_def = model.definitions.add('Sırtlık')
    back_def.entities.add_box(0.45 * M, 0.05 * M, 0.45 * M)
    chair.entities.add_group_of(back_def, Geom::Transformation.translation(0, 0.40 * M, 0.45 * M))
    chair.entities.each { |e| e.material = wood if e.is_a?(Sketchup::Face) }
    [[-2.5, 1.5], [-1.5, 1.5], [1.5, 1.5], [2.5, 1.5]].each do |x, y|
      model.entities.add_instance(chair, Geom::Transformation.translation(x * M, y * M, 0))
    end

    pane_def = model.definitions.add('Cam panel')
    pane_def.entities.add_face([0, 0, 0], [2 * M, 0, 0], [2 * M, 0, 2 * M], [0, 0, 2 * M])
    pane = model.entities.add_group_of(pane_def, Geom::Transformation.translation(1 * M, -2 * M, 0))
    pane.material = glass

    # DEMO_CIZGI=1: yalnız kenardan oluşan otopark sembolü (DWG gibi), iki kopya.
    if ENV['DEMO_CIZGI']
      sym = model.definitions.add('Otopark.dwg#1')
      w = 1.8 * M
      h = 4.5 * M
      [[[0, 0, 0], [w, 0, 0]], [[w, 0, 0], [w, h, 0]], [[w, h, 0], [0, h, 0]], [[0, h, 0], [0, 0, 0]],
       [[0, 0, 0], [w, h, 0]]].each { |a, b| sym.entities.add_line(a, b) }
      [-3.6, -1.4].each { |x| model.entities.add_instance(sym, Geom::Transformation.translation(x * M, -2.8 * M, 0.01 * M)) }
    end

    # DEMO_CIZGI=1: küp ve sandalyenin yüz kenarları da (Çizgiler açılınca gider).
    # DEMO_KENAR=N: yük ölçümü için N yüz kenarlı ızgara tanımı, 10 kopya (N*10 kenar).
    if ENV['DEMO_CIZGI']
      [[cube_def, 1.0], [chair, 0.45]].each { |d, a| box_edges(d, a * M) }
    end
    n = ENV['DEMO_KENAR'].to_i
    if n.positive?
      grid = model.definitions.add('Izgara')
      side = (n / 2.0).ceil
      step = 0.6 * M / side
      side.times do |i|
        grid.entities.add_line([i * step, 0, 0], [i * step, 0, side * step]).faces = [:yuz]
        grid.entities.add_line([0, 0, i * step], [side * step, 0, i * step]).faces = [:yuz]
      end
      10.times { |k| model.entities.add_instance(grid, Geom::Transformation.translation((-3 + k * 0.7) * M, 2.9 * M, 0)) }
    end

    # DEMO_KORKULUK=1: uzun teras + ince korkuluk dikmeleri + uzakta bina (gölge ek yeri denemesi).
    if ENV['DEMO_KORKULUK']
      slab = model.definitions.add('Teras')
      slab.entities.add_box(40 * M, 6 * M, 0.2 * M)
      model.entities.add_group_of(slab, Geom::Transformation.translation(-20 * M, 4 * M, 0))
      post = model.definitions.add('Dikme')
      post.entities.add_box(0.02 * M, 0.02 * M, 1.0 * M)
      333.times { |i| model.entities.add_instance(post, Geom::Transformation.translation((-20 + i * 0.12) * M, 4.2 * M, 0.2 * M)) }
      rail = model.definitions.add('Küpeşte')
      rail.entities.add_box(40 * M, 0.05 * M, 0.05 * M)
      model.entities.add_group_of(rail, Geom::Transformation.translation(-20 * M, 4.185 * M, 1.2 * M))
      wire = model.definitions.add('Tel')
      wire.entities.add_box(40 * M, 0.006 * M, 0.006 * M)
      5.times { |k| model.entities.add_group_of(wire, Geom::Transformation.translation(-20 * M, 4.3 * M, (0.35 + k * 0.17) * M)) }
      far = model.definitions.add('Uzak bina')
      far.entities.add_box(10 * M, 10 * M, 20 * M)
      model.entities.add_group_of(far, Geom::Transformation.translation(120 * M, 120 * M, 0))
    end

    # DEMO_AGIR=N: yük ölçümü için iç içe bileşenli bina (N kat x 8 daire x 12 pencere + 20 sandalye),
    # 60 malzeme. İlk yükleme takılmalarını ölçmek için.
    n = ENV['DEMO_AGIR'].to_i
    if n.positive?
      mats = (0...60).map { |i| model.materials.add("Renk #{i}", [(i * 37) % 255, (i * 91) % 255, (i * 53) % 255]) }
      cam = model.definitions.add('Pencere camı')
      cam.entities.add_face([0, 0, 0], [0.8 * M, 0, 0], [0.8 * M, 0, 1.2 * M], [0, 0, 1.2 * M])
      kasa = model.definitions.add('Pencere kasası')
      kasa.entities.add_box(0.9 * M, 0.08 * M, 1.3 * M)
      pen = model.definitions.add('Pencere')
      pen.entities.add_group_of(kasa, Geom::Transformation.translation(0, 0, 0)).material = mats[1]
      pen.entities.add_group_of(cam, Geom::Transformation.translation(0.05 * M, 0.1 * M, 0.05 * M)).material = glass
      daire = model.definitions.add('Daire')
      daire.entities.add_box(10 * M, 8 * M, 0.2 * M)
      12.times { |k| daire.entities.add_instance(pen, Geom::Transformation.translation(k * 0.8 * M, -0.1 * M, 0.9 * M)).material = mats[k % 60] }
      20.times { |k| daire.entities.add_instance(chair, Geom::Transformation.translation((k % 5) * 1.5 * M, (1 + k / 5) * 1.5 * M, 0.2 * M)).material = mats[(k * 7) % 60] }
      kat = model.definitions.add('Kat')
      8.times { |k| kat.entities.add_instance(daire, Geom::Transformation.translation((k % 4) * 11 * M, (k / 4) * 9 * M, 0)) }
      n.times { |k| model.entities.add_instance(kat, Geom::Transformation.translation(10 * M, 10 * M, k * 3 * M)) }
    end

    { model: model, cube: cube, red: red, chair: chair }
  end

  def self.box_edges(defn, a)
    c = [[0, 0, 0], [a, 0, 0], [a, a, 0], [0, a, 0]]
    t = c.map { |x, y, _| [x, y, a] }
    4.times do |i|
      j = (i + 1) % 4
      defn.entities.add_line(c[i], c[j]).faces = [:yuz]
      defn.entities.add_line(t[i], t[j]).faces = [:yuz]
      defn.entities.add_line(c[i], t[i]).faces = [:yuz]
    end
  end
end
