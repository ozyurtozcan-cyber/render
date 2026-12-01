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

    { model: model, cube: cube, red: red, chair: chair }
  end
end
