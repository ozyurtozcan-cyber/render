# frozen_string_literal: true

require 'minitest/autorun'
require 'json'
require_relative 'demo_scene'

# Ağ kullanmadan Sync'in ne göndereceğini yakalayan sahte sunucu.
class CaptureServer
  attr_reader :sent

  Client = Struct.new(:data) do
    def pending_bytes
      0
    end
  end

  def initialize
    @sent = []
    @client = Client.new({})
    @connected = false
  end

  def on_open(&blk)
    @open = blk
  end

  def on_message(&blk); end

  def connect
    @connected = true
    @open.call(@client)
  end

  def websocket_clients
    @connected ? [@client] : []
  end

  def poll(_budget = 0); end

  def send_text(_c, s)
    @sent << JSON.parse(s)
  end

  def broadcast(s)
    @sent << JSON.parse(s)
  end

  def take
    out = @sent
    @sent = []
    out
  end
end

class SyncTest < Minitest::Test
  def setup
    @scene = DemoScene.build
    @model = @scene[:model]
    @server = CaptureServer.new
    @sync = LensRender::Sync.new(@server)
    @sync.attach(@model)
    @server.connect
    20.times { @sync.tick }
    @initial = @server.take
  end

  def test_initial_sync_sends_whole_tree
    types = @initial.map { |m| m['t'] }
    assert_equal 'hello', types.first
    assert_includes types, 'reset'
    assert_equal 'ready', types.last
    defs = @initial.select { |m| m['t'] == 'def' }
    ids = defs.map { |m| m['id'] }
    assert_equal ids.uniq, ids, 'her tanım bir kez gitmeli'
    assert_equal 5, ids.size # kök, küp, sandalye, sırtlık, cam
    root = defs.find { |m| m['id'] == 'root' }
    assert_equal 6, root['children'].size # küp + 4 sandalye + cam
    chair_ids = root['children'].map { |c| c['def'] }.tally.select { |_, n| n == 4 }
    assert_equal 1, chair_ids.size, 'sandalye tek tanım, 4 örnek'
    assert_equal 3, @initial.count { |m| m['t'] == 'mat' }
    assert(@initial.any? { |m| m['t'] == 'cam' })
  end

  def test_units_are_metres
    cube = @initial.find { |m| m['t'] == 'def' && m['meshes'].any? && m['meshes'][0]['p'].max.round(3) == 1.0 }
    refute_nil cube, '1 m küpün köşesi 1.0 olmalı'
    assert_equal 12, cube['meshes'].sum { |p| p['i'].size / 3 } # 6 yüz x 2 üçgen
  end

  def test_moving_a_group_sends_only_its_matrix
    @scene[:cube].transformation = Geom::Transformation.translation(100, 0, 0)
    @model.entities.modified(@scene[:cube])
    @sync.tick
    out = @server.take
    assert_equal ['xf'], out.map { |m| m['t'] }
    assert_in_delta 2.54, out[0]['m'][12], 1e-6
    assert_equal "i#{@scene[:cube].entityID}", out[0]['id']
  end

  def test_many_events_in_one_tick_collapse
    5.times do |k|
      @scene[:cube].transformation = Geom::Transformation.translation(k * 10, 0, 0)
      @model.entities.modified(@scene[:cube])
    end
    @sync.tick
    out = @server.take
    assert_equal 1, out.size
    assert_in_delta 40 * 0.0254, out[0]['m'][12], 1e-6
  end

  def test_editing_geometry_resends_definition
    @scene[:chair].entities.add_face([0, 0, 30], [10, 0, 30], [10, 10, 30])
    @sync.tick
    out = @server.take
    assert_equal ['def'], out.map { |m| m['t'] }
    assert_equal "d#{@scene[:chair].entityID}", out[0]['id']
  end

  def test_material_change_on_instance_resends_parent
    @scene[:cube].material = @model.materials.to_a[1]
    @model.entities.modified(@scene[:cube])
    @sync.tick
    out = @server.take
    assert_equal ['def'], out.map { |m| m['t'] }
    assert_equal 'root', out[0]['id']
  end

  def test_material_color_change
    @scene[:red].color = Sketchup::Color.new(1, 2, 3)
    @model.materials.changed(@scene[:red])
    @sync.tick
    out = @server.take
    assert_equal [1, 2, 3], out.find { |m| m['t'] == 'mat' }['c']
  end

  def test_new_component_sends_its_definition_too
    lamp = @model.definitions.add('Lamba')
    lamp.entities.add_box(10, 10, 10)
    @model.entities.add_instance(lamp, Geom::Transformation.new)
    @sync.tick
    out = @server.take
    ids = out.select { |m| m['t'] == 'def' }.map { |m| m['id'] }
    assert_includes ids, 'root'
    assert_includes ids, "d#{lamp.entityID}"
  end

  def test_camera_change
    @model.active_view.camera.eye = Geom::Point3d.new(0, -100, 50)
    @model.active_view.changed
    @sync.tick
    out = @server.take
    assert_equal ['cam'], out.map { |m| m['t'] }
    assert_in_delta(-2.54, out[0]['eye'][1], 1e-6)
  end

  def test_undo_rescan_finds_moved_instance
    @scene[:cube].transformation = Geom::Transformation.translation(5, 0, 0)
    @sync.rescan_instances
    @sync.tick
    out = @server.take
    assert_equal ['xf'], out.map { |m| m['t'] }
  end
end
