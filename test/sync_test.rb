# frozen_string_literal: true

require 'minitest/autorun'
require 'json'
require_relative 'demo_scene'

# İkili tanım çerçevesini çözer (görüntüleyicinin yaptığı gibi).
def decode_def(bytes)
  len = bytes.byteslice(0, 4).unpack1('V')
  header = JSON.parse(bytes.byteslice(4, len))
  body = bytes.byteslice(4 + len, bytes.bytesize - 4 - len)
  (header['lines'] || []).each { |l| l['pos'] = body.byteslice(l['p'], l['vc'] * 12).unpack('e*') }
  header['meshes'].each do |m|
    m['pos'] = body.byteslice(m['p'], m['vc'] * 12).unpack('e*')
    m['nrm'] = body.byteslice(m['n'], m['vc'] * 3).unpack('c*')
    m['idx'] = body.byteslice(m['i'], m['ic'] * (m['i32'] ? 4 : 2)).unpack(m['i32'] ? 'V*' : 'v*')
  end
  header
end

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
    @clients = []
  end

  def on_open(&blk)
    @open = blk
  end

  def on_message(&blk)
    @message = blk
  end

  # Görüntüleyiciden eklentiye mesaj.
  def receive(client, hash)
    @message.call(client, JSON.generate(hash))
  end

  # [istemci, mesaj] çiftleri (kime gittiği önemli olan testler için).
  def sent_to
    @sent_to ||= []
  end

  def connect
    c = Client.new({})
    @clients << c
    @open.call(c)
    c
  end

  def websocket_clients
    @clients
  end

  def poll(_budget = 0); end

  def send_text(c, s)
    @sent << JSON.parse(s)
    sent_to << [c, JSON.parse(s)]
  end

  def send_binary(_c, b)
    @sent << decode_def(b)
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
  M = DemoScene::M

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

  def defs_in(msgs)
    msgs.select { |m| m['t'] == 'def' }
  end

  def test_initial_sync_sends_whole_tree
    types = @initial.map { |m| m['t'] }
    assert_equal 'hello', types.first
    assert_includes types, 'reset'
    assert_includes types, 'tags'
    assert_equal 'ready', types.last
    defs = defs_in(@initial)
    ids = defs.map { |m| m['id'] }
    assert_equal ids.uniq, ids, 'her tanım bir kez gitmeli'
    assert_equal 5, ids.size # kök, küp, sandalye, sırtlık, cam
    assert(defs.all? { |d| d['final'] })
    root = defs.find { |m| m['id'] == 'root' }
    assert_equal 6, root['children'].size # küp + 4 sandalye + cam
    chair_ids = root['children'].map { |c| c['def'] }.tally.select { |_, n| n == 4 }
    assert_equal 1, chair_ids.size, 'sandalye tek tanım, 4 örnek'
    assert_equal 3, @initial.count { |m| m['t'] == 'mat' }
    assert(@initial.any? { |m| m['t'] == 'cam' })
  end

  def test_binary_geometry_in_metres
    cube = defs_in(@initial).find { |m| m['meshes'].any? && m['meshes'][0]['pos'].max.round(3) == 1.0 }
    refute_nil cube, '1 m küpün köşesi 1.0 olmalı'
    assert_equal 12, cube['meshes'].sum { |p| p['ic'] / 3 } # 6 yüz x 2 üçgen
    nrm = cube['meshes'][0]['nrm']
    assert(nrm.all? { |v| v.abs == 127 || v.zero? })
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

  # Test raporundaki kritik hata: grup içinde düzenlerken dünya koordinatı.
  def test_editing_inside_open_group_stays_local
    cube = @scene[:cube]
    cube.transformation = Geom::Transformation.translation(3 * M, 2 * M, 0)
    @model.entities.modified(cube)
    @sync.tick
    @server.take
    @model.active_path = [cube] # kullanıcı küpün içine girdi
    cube.definition.entities.add_face([0, 0, 2 * M], [M, 0, 2 * M], [M, M, 2 * M])
    @sync.tick
    d = defs_in(@server.take).first
    pts = d['meshes'].flat_map { |m| m['pos'] }
    xs = pts.each_slice(3).map(&:first)
    assert_in_delta 1.0, xs.max, 1e-4, 'yerel koordinat olmalı (dünya değil: 4.0)'
    assert_in_delta 0.0, xs.min, 1e-4
  end

  def test_moving_child_inside_open_component_sends_local_matrix
    chair = @scene[:chair]
    inst = @model.entities.find { |e| e.is_a?(Sketchup::ComponentInstance) && e.definition == chair }
    back = chair.entities.find { |e| e.is_a?(Sketchup::Group) }
    @model.active_path = [inst]
    back.transformation = Geom::Transformation.translation(0, 0.30 * M, 0.45 * M)
    chair.entities.modified(back)
    @sync.tick
    out = @server.take
    assert_equal ['xf'], out.map { |m| m['t'] }
    assert_in_delta 0.30, out[0]['m'][13], 1e-4
    assert_in_delta 0.45, out[0]['m'][14], 1e-4
  end

  # SketchUp 2027 testi: grubun içindeyken Geri Al, açık grubun kendisini
  # (SketchUp onu birim matrisle gösterdiği için) orijine gönderiyordu.
  def test_undo_inside_open_group_keeps_group_in_place
    cube = @scene[:cube]
    @model.active_path = [cube]
    @sync.rescan_instances # Geri Al / Yinele sonrası
    @sync.tick
    out = @server.take
    assert_empty out.select { |m| %w[xf xfs].include?(m['t']) }, 'açık grup yerinden oynamamalı'
  end

  def test_new_viewer_while_inside_group_gets_true_positions
    cube = @scene[:cube]
    @model.active_path = [cube]
    # Kökte bir değişiklik (ör. Geri Al) kökün yeniden dışa aktarılmasını gerektirir.
    floor = @model.entities.find { |e| e.is_a?(Sketchup::Face) }
    @model.entities.modified(floor)
    @sync.tick
    @server.take
    @server.connect
    20.times { @sync.tick }
    root = defs_in(@server.take).find { |m| m['id'] == 'root' }
    c = root['children'].find { |x| x['id'] == "i#{cube.entityID}" }
    assert_in_delta(-0.5, c['m'][12], 1e-4, 'açık grup birim matrisle değil, gerçek konumuyla gitmeli')
  end

  # İki kat iç içe: sandalyenin içinde sırtlığa girilmiş. Üst tanımdaki
  # (sandalye) yüzler ve yeni kardeş grup da yerel koordinatta gitmeli.
  def test_nested_context_parent_definition_stays_local
    chair = @scene[:chair]
    inst = @model.entities.find { |e| e.is_a?(Sketchup::ComponentInstance) && e.definition == chair }
    back = chair.entities.find { |e| e.is_a?(Sketchup::Group) }
    @model.active_path = [inst, back]
    @sync.rescan_instances
    @sync.tick
    assert_empty(@server.take.select { |m| %w[xf xfs].include?(m['t']) })
    lamp = @model.definitions.add('Lamba')
    lamp.entities.add_box(5, 5, 5)
    sib = chair.entities.add_instance(lamp, Geom::Transformation.translation(0.1 * M, 0.2 * M, 0))
    3.times { @sync.tick }
    d = defs_in(@server.take).find { |m| m['id'] == "d#{chair.entityID}" }
    refute_nil d
    xs = d['meshes'].flat_map { |m| m['pos'] }.each_slice(3).map(&:first)
    assert_in_delta 0.0, xs.min, 1e-4, 'sandalye yüzleri yerel olmalı'
    assert_in_delta 0.45, xs.max, 1e-4
    by_id = d['children'].to_h { |c| [c['id'], c['m']] }
    assert_in_delta 0.40, by_id["i#{back.entityID}"][13], 1e-4, 'açık sırtlık gerçek matrisiyle'
    assert_in_delta 0.45, by_id["i#{back.entityID}"][14], 1e-4
    assert_in_delta 0.1, by_id["i#{sib.entityID}"][12], 1e-4, 'kardeş grup yerel'
    assert_in_delta 0.2, by_id["i#{sib.entityID}"][13], 1e-4
  end

  # Eklenti kullanıcı zaten iç içe bir grubun içindeyken bağlanırsa üst
  # örneğin gerçek matrisi bilinemez; gruptan çıkınca kendiliğinden düzelmeli.
  def test_attach_inside_nested_context_heals_on_exit
    chair = @scene[:chair]
    inst = @model.entities.find { |e| e.is_a?(Sketchup::ComponentInstance) && e.definition == chair }
    back = chair.entities.find { |e| e.is_a?(Sketchup::Group) }
    @model.active_path = [inst, back]
    sync = LensRender::Sync.new(server = CaptureServer.new)
    sync.attach(@model)
    server.connect
    20.times { sync.tick }
    server.take
    @model.active_path = nil
    sync.tick
    out = server.take
    fixed = out.flat_map { |m| m['t'] == 'xfs' ? m['items'] : (m['t'] == 'xf' ? [m] : []) }
    xf = fixed.find { |m| m['id'] == "i#{inst.entityID}" }
    refute_nil xf, 'gruptan çıkınca doğru matris gönderilmeli'
    assert_in_delta(-2.5, xf['m'][12], 1e-4)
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

  def test_tag_toggle_sends_only_visibility
    layer = @model.layers.add('Mobilya')
    @scene[:cube].layer = layer
    @model.entities.modified(@scene[:cube]) # etiket değişti -> kök yeniden
    @sync.tick
    @server.take
    layer.visible = false
    @model.layers.changed(layer)
    @sync.tick
    out = @server.take
    assert_equal ['tags'], out.map { |m| m['t'] }
    assert_equal false, out[0]['items']["l#{layer.entityID}"]
  end

  def test_new_component_sends_its_definition_too
    lamp = @model.definitions.add('Lamba')
    lamp.entities.add_box(10, 10, 10)
    @model.entities.add_instance(lamp, Geom::Transformation.new)
    @sync.tick
    @sync.tick
    out = @server.take
    ids = defs_in(out).map { |m| m['id'] }
    assert_includes ids, 'root'
    assert_includes ids, "d#{lamp.entityID}"
  end

  def test_camera_change_and_ortho
    cam = @model.active_view.camera
    cam.eye = Geom::Point3d.new(0, -100, 50)
    cam.perspective = false
    @model.active_view.changed
    @sync.tick
    out = @server.take
    assert_equal ['cam'], out.map { |m| m['t'] }
    assert_in_delta(-2.54, out[0]['eye'][1], 1e-6)
    assert_equal false, out[0]['persp']
    assert_in_delta 400 * 0.0254, out[0]['h'], 1e-6
  end

  def test_undo_rescan_finds_moved_instance
    @scene[:cube].transformation = Geom::Transformation.translation(5, 0, 0)
    @sync.rescan_instances
    @sync.tick
    out = @server.take
    assert_equal ['xf'], out.map { |m| m['t'] }
  end

  # İkinci görüntüleyici önbellekten beslenir ve taşınan küpün güncel
  # konumunu alır (önbellek eski matrisi tutmamalı).
  def test_second_client_uses_fresh_cache
    @scene[:cube].transformation = Geom::Transformation.translation(7 * M, 0, 0)
    @model.entities.modified(@scene[:cube])
    @sync.tick
    @server.take
    @server.connect
    20.times { @sync.tick }
    out = @server.take
    root = defs_in(out).find { |m| m['id'] == 'root' }
    cube = root['children'].find { |c| c['id'] == "i#{@scene[:cube].entityID}" }
    assert_in_delta 7.0, cube['m'][12], 1e-4
    assert_equal 5, defs_in(out).size
  end

  def test_large_definition_is_split_into_parts
    big = @model.definitions.add('Büyük')
    n = 0
    200.times do |x|
      160.times do |y|
        big.entities.add_face([x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0])
        n += 1
      end
    end
    @model.entities.add_instance(big, Geom::Transformation.new)
    100.times { @sync.tick }
    parts = defs_in(@server.take).select { |m| m['id'] == "d#{big.entityID}" }
    assert_operator parts.size, :>=, 2, 'büyük tanım parçalara bölünmeli'
    assert_equal [true], parts.map { |p| p['final'] }.uniq.last(1)
    assert parts.last['final']
    assert_equal n * 2, parts.sum { |p| p['meshes'].sum { |m| m['ic'] / 3 } }
  end

  # ------------------------------------------------------------------
  # Ortam: güneş, ufuk, kayıtlı ortam ayarı
  # ------------------------------------------------------------------

  def test_initial_sync_sends_sketchup_sun
    sun = @initial.find { |m| m['t'] == 'sun' }
    refute_nil sun
    assert_in_delta 41.01, sun['lat'], 1e-6
    assert_equal [2026, 6, 21, 12, 0], sun['date']
    assert_in_delta 0.8, sun['dir'][2], 1e-6
    assert_equal 'İstanbul', sun['city']
  end

  def test_shadow_time_change_sends_sun_once
    si = @model.shadow_info
    si['ShadowTime'] = Time.utc(2026, 12, 21, 16, 30)
    si['SunDirection'] = Geom::Vector3d.new(-0.9, -0.3, 0.05)
    si['NorthAngle'] = 25.0
    @sync.tick
    out = @server.take.select { |m| m['t'] == 'sun' }
    assert_equal 1, out.size
    assert_equal [2026, 12, 21, 16, 30], out[0]['date']
    assert_in_delta 25.0, out[0]['north'], 1e-6
  end

  def test_camera_sends_fov_axis_and_aspect_for_horizon
    @model.active_view.changed
    @sync.tick
    cam = @server.take.find { |m| m['t'] == 'cam' }
    assert_equal true, cam['fovh']
    assert_in_delta 1600.0 / 900, cam['aspect'], 1e-4
  end

  def test_env_is_saved_in_model_and_shared
    a = @server.websocket_clients.first
    b = @server.connect
    20.times { @sync.tick }
    @server.sent_to.clear
    env = { 'v' => 1, 'preset' => 'gece', 'hour' => 22.5, 'cloud' => 0.3 }
    @server.receive(a, t: 'env', env: env)
    assert_nil @model.get_attribute('LensRender', 'env'), 'düğmeye basınca modele yazılmaz'
    assert_empty @model.operations
    @model.notify(:onPreSaveModel, @model)
    assert_equal env, JSON.parse(@model.get_attribute('LensRender', 'env'))
    assert_equal [true, false, true], @model.op_flags.last, 'saydam işlem: Geri Al listesinde ayrı adım yok'
    to_b = @server.sent_to.select { |c, m| c.equal?(b) && m['t'] == 'env' }
    to_a = @server.sent_to.select { |c, m| c.equal?(a) && m['t'] == 'env' }
    assert_equal 1, to_b.size
    assert_equal env, to_b[0][1]['env']
    assert_empty to_a, 'gönderen pencereye geri yollanmamalı'
    # Aynı ayar tekrar gelirse hiçbir şey yazılmaz.
    @server.receive(a, t: 'env', env: env)
    assert_equal 1, @model.operations.size
  end

  def test_env_changes_wait_for_save
    a = @server.websocket_clients.first
    @model.modified = true # kullanıcı zaten çizim yapmış
    10.times { |i| @server.receive(a, t: 'env', env: { 'v' => 1, 'hour' => 8 + i }) }
    assert_empty @model.operations, 'kaydırırken modele yazılmaz'
    assert_nil @model.get_attribute('LensRender', 'env')
    @model.notify(:onPreSaveModel, @model)
    assert_equal 17, JSON.parse(@model.get_attribute('LensRender', 'env'))['hour']
    assert_equal ['Lens ortam ayarı'], @model.operations
    assert_equal [true, false, true], @model.op_flags.last
    # Değişiklik yoksa ikinci kayıtta yazılmaz.
    @model.notify(:onPreSaveModel, @model)
    assert_equal 1, @model.operations.size
  end

  def test_saved_env_comes_with_new_viewer
    @model.set_attribute('LensRender', 'env', JSON.generate('v' => 1, 'preset' => 'karli'))
    @sync.attach(@model)
    @server.take
    @server.connect
    20.times { @sync.tick }
    out = @server.take
    env = out.find { |m| m['t'] == 'env' }
    assert_equal 'karli', env['env']['preset']
    assert out.index(env) < out.index { |m| m['t'] == 'ready' }
  end

  def test_undo_does_not_revert_lens_env
    a = @server.websocket_clients.first
    @server.receive(a, t: 'env', env: { 'v' => 1, 'hour' => 9 })
    @server.take
    # Saydam yazım katıldığı işlem geri alınınca modelde eski değer kalabilir.
    @model.set_attribute('LensRender', 'env', JSON.generate('v' => 1, 'hour' => 15))
    @model.notify(:onTransactionUndo, @model)
    assert_empty @server.take.select { |m| m['t'] == 'env' }, 'Lens bellekteki ayarı kullanır'
    @model.notify(:onPreSaveModel, @model)
    assert_equal 9, JSON.parse(@model.get_attribute('LensRender', 'env'))['hour'], 'kayıtta yeniden yazılır'
  end

  def test_oversized_or_bad_env_is_ignored
    a = @server.websocket_clients.first
    @server.receive(a, t: 'env', env: { 'x' => 'a' * 20_000 })
    @server.receive(a, t: 'env', env: 'metin')
    assert_nil @model.get_attribute('LensRender', 'env')
  end
  def test_initial_sync_lists_sketchup_scenes
    @model.pages.add('Giriş')
    @model.pages.add('Bahçe')
    @server.connect
    20.times { @sync.tick }
    sc = @server.take.find { |m| m['t'] == 'scenes' }
    assert_equal %w[Giriş Bahçe], sc['list'].map { |x| x['name'] }
    cam = sc['list'].first['cam']
    refute_nil cam, 'sahne kamerası (küçük resim için) gitmeli'
    assert_equal 3, cam['eye'].size
    assert_equal true, cam['persp']
    assert_equal 'Bahçe', sc['selected']
  end

  def test_scene_added_from_lens_becomes_sketchup_scene_with_lens_camera
    a = @server.websocket_clients.first
    @server.receive(a, t: 'scene_add', name: '', cam: { eye: [2.54, -5.08, 1.27], target: [0, 0, 0.254], up: [0, 0, 1] })
    @server.receive(a, t: 'scene_add', name: 'Lens sahne 1')
    assert_equal ['Lens sahne 1', 'Lens sahne 1 (2)'], @model.pages.map(&:name)
    cam = @model.pages.first.camera
    assert_in_delta 100.0, cam.eye.x, 1e-6, 'metre inçe çevrilmeli'
    assert_in_delta(-200.0, cam.eye.y, 1e-6)
    assert_in_delta 10.0, cam.target.z, 1e-6
    assert_equal ['Lens sahne ekle'] * 2, @model.operations
    @sync.tick
    sc = @server.take.select { |m| m['t'] == 'scenes' }.last
    assert_equal ['Lens sahne 1', 'Lens sahne 1 (2)'], sc['list'].map { |x| x['name'] }
    assert_equal 'Lens sahne 1 (2)', sc['selected']
  end

  def test_style_colors_are_sent_and_follow_changes
    st = @initial.find { |m| m['t'] == 'style' }
    refute_nil st, 'ilk gönderimde stil renkleri olmalı'
    assert_equal [154, 214, 239], st['sky']
    assert_equal [191, 191, 198], st['ground']
    assert_equal true, st['draw_ground']
    @sync.tick
    assert_empty(@server.take.select { |m| m['t'] == 'style' }, 'değişmeyen stil yeniden gönderilmez')
    @model.rendering_options['GroundColor'] = Sketchup::Color.new(120, 130, 90)
    @model.rendering_options['DrawHorizon'] = false
    @sync.instance_variable_set(:@style_next, 0.0)
    @sync.tick
    st = @server.take.select { |m| m['t'] == 'style' }.last
    assert_equal [120, 130, 90], st['ground']
    assert_equal false, st['draw_sky']
  end

  def test_viewer_files_change_triggers_reload_once_writes_settle
    sigs = [[['a.js', 1, 1.0]], [['a.js', 2, 2.0]], [['a.js', 3, 3.0]], [['a.js', 3, 3.0]], [['a.js', 3, 3.0]]]
    @sync.define_singleton_method(:viewer_signature) { sigs.shift || [['a.js', 3, 3.0]] }
    out = []
    5.times do
      @sync.instance_variable_set(:@viewer_next, 0.0)
      @sync.tick
      out.concat(@server.take.select { |m| m['t'] == 'viewer_updated' })
    end
    assert_equal 1, out.size, 'yazma bitince bir kez yenile'
  end

  def test_choosing_scene_in_lens_switches_sketchup_scene
    @model.pages.add('Ön')
    @model.active_view.camera = Sketchup::Camera.new([900, 900, 900], [0, 0, 0], [0, 0, 1])
    @model.pages.add('Arka')
    @sync.tick
    @server.take
    @server.receive(@server.websocket_clients.first, t: 'scene_go', name: 'Ön')
    @server.receive(@server.websocket_clients.first, t: 'scene_go', name: 'yok')
    assert_equal 'Ön', @model.pages.selected_page.name
    @sync.tick
    out = @server.take
    assert_equal 'Ön', out.select { |m| m['t'] == 'scenes' }.last['selected']
    assert out.any? { |m| m['t'] == 'cam' }, 'kamera sahneye geçmeli'
  end

  def test_bad_scene_camera_is_ignored_but_scene_added
    a = @server.websocket_clients.first
    before = @model.active_view.camera.eye.x
    @server.receive(a, t: 'scene_add', name: 'x' * 200, cam: { eye: [1, 2], target: [0, 0, 0], up: [0, 0, 1] })
    assert_equal 64, @model.pages.first.name.size
    assert_equal before, @model.active_view.camera.eye.x
  end
  # SketchUp sahne geçişinde etiket/gizleme değişiklikleri için olay göndermeyebilir
  # (Özcan: "tam proje" sahnesinde Lens hâlâ bodrumu gösteriyordu).
  def test_scene_switch_updates_tags_and_hidden_objects_without_events
    upper = @model.layers.add('Üst katlar')
    @scene[:cube].layer = upper
    @model.pages.add('Bodrum')
    @model.pages.add('Tam proje')
    @model.pages.selected_page = @model.pages.find { |p| p.name == 'Bodrum' }
    upper.visible = false # olay yok
    @sync.instance_variable_set(:@scenes_next, 0.0)
    @sync.instance_variable_set(:@tags_next, 0.0)
    @sync.tick
    @server.take
    # SketchUp'ta "Tam proje" sekmesine tıklandı: etiket açılır, sandalye gizlenir; hiçbir olay gelmez.
    @model.pages.instance_variable_set(:@selected_page, @model.pages.find { |p| p.name == 'Tam proje' })
    upper.visible = true
    chair = @model.entities.find { |e| e.is_a?(Sketchup::ComponentInstance) && !e.equal?(@scene[:cube]) && e.definition.name.include?('Sandalye') }
    chair ||= @model.entities.find { |e| e.is_a?(Sketchup::ComponentInstance) && !e.equal?(@scene[:cube]) }
    chair.hidden = true
    @sync.instance_variable_set(:@scenes_next, 0.0)
    10.times { @sync.tick }
    out = @server.take
    tags = out.select { |m| m['t'] == 'tags' }.last
    refute_nil tags, 'etiket görünürlüğü yeniden gitmeli'
    assert_equal true, tags['items']["l#{upper.entityID}"]
    root = out.select { |m| m['t'] == 'def' && m['id'] == 'root' }.last
    refute_nil root, 'gizlenen nesne için kök yeniden gitmeli'
    refute(root['children'].any? { |c| c['id'] == "i#{chair.entityID}" }, 'gizli sandalye çizilmez')
    # Olay olmadan etiket değişimi de yoklamayla yakalanır.
    upper.visible = false
    @sync.instance_variable_set(:@tags_next, 0.0)
    @sync.tick
    tags = @server.take.select { |m| m['t'] == 'tags' }.last
    assert_equal false, tags['items']["l#{upper.entityID}"]
    @sync.tick
    assert_empty(@server.take.select { |m| m['t'] == 'tags' }, 'değişmeyen etiketler yeniden gitmez')
  end
  # Testçi: model kapandıktan sonra Lens her adımda 'selected_page for nil' hatası
  # veriyordu. Kapanmış modelin nesnelerine dokunulmaz, adım sessizce geçer.
  def test_closed_model_is_released_without_errors
    @model.instance_variable_set(:@pages, nil)
    @model.instance_variable_set(:@rendering_options, nil)
    Sketchup.fake_model = nil if Sketchup.respond_to?(:fake_model=)
    5.times { @sync.tick }
    assert_nil @sync.model
    @sync.model_closed(@model)
    @sync.tick
    assert_nil @sync.model
  end
  # Hürriyet bodrum: DWG'den gelen araba sembolleri yalnız kenar (yüz yok). Serbest
  # kenarlar çizgi olarak gider; yüz kenarları gitmez.
  def test_loose_edges_are_sent_as_lines
    sym = @model.definitions.add('Otopark.dwg#1')
    park = @model.layers.add('Otopark')
    e1 = sym.entities.add_line([0, 0, 0], [M, 0, 0])
    e1.layer = park
    sym.entities.add_line([M, 0, 0], [M, 2 * M, 0]).layer = park
    face_edge = sym.entities.add_line([0, 0, 0], [0, M, 0])
    face_edge.faces = [:yuz]
    sym.entities.add_line([5, 5, 0], [6, 6, 0]).hidden = true
    @model.entities.add_instance(sym, Geom::Transformation.translation(2 * M, 0, 0))
    10.times { @sync.tick }
    d = defs_in(@server.take).find { |m| m['id'] == "d#{sym.entityID}" }
    refute_nil d, 'sembol tanımı gitmeli'
    assert_equal 1, d['lines'].size
    l = d['lines'].first
    assert_equal 4, l['vc'], 'iki serbest kenar = 4 uç; yüz kenarı ve gizli kenar yok'
    assert_equal "l#{park.entityID}", l['tag']
    assert_in_delta 1.0, l['pos'][3], 1e-4, 'uçlar metre'
  end

  # Çizgiler açılınca (Özcan 02.12 "ok") yüz kenarları da gider; yumuşak/pürüzsüz ve gizli
  # kenarlar gitmez. Tanım başına bir kez, kapatınca yine yalnız serbest kenarlar.
  def test_cizgi_on_sends_face_edges_once_per_definition
    box = @model.definitions.add('Kutu')
    box.entities.add_line([0, 0, 0], [M, 0, 0]).faces = [:yuz]
    box.entities.add_line([M, 0, 0], [M, M, 0]).faces = [:yuz]
    soft = box.entities.add_line([0, 0, 0], [M, M, 0])
    soft.faces = [:yuz]
    soft.soft = true
    soft.smooth = true
    3.times { |i| @model.entities.add_instance(box, Geom::Transformation.translation(i * 3 * M, 0, 0)) }
    10.times { @sync.tick }
    d = defs_in(@server.take).find { |m| m['id'] == "d#{box.entityID}" }
    assert_nil d && d['lines'], 'kapalıyken yüz kenarı gitmez'
    @server.receive(@server.websocket_clients.first, t: 'cizgi', on: true)
    30.times { @sync.tick }
    msgs = @server.take
    assert(msgs.find { |m| m['t'] == 'hello' }['cizgi'])
    boxes = defs_in(msgs).select { |m| m['id'] == "d#{box.entityID}" }
    assert_equal 1, boxes.size, 'üç örnek, tek tanım gönderimi'
    assert_equal 4, boxes.first['lines'].sum { |l| l['vc'] }, 'iki görünür kenar; yumuşak kenar yok'
    ready = msgs.find { |m| m['t'] == 'ready' }
    assert ready['cizgi']
    assert_operator ready['edges'], :>=, 2
    assert_equal true, Sketchup.read_default('LensRender', 'cizgi')
    @server.receive(@server.websocket_clients.first, t: 'cizgi', on: false)
    30.times { @sync.tick }
    d = defs_in(@server.take).find { |m| m['id'] == "d#{box.entityID}" }
    assert_nil d['lines'], 'kapatınca yine yalnız serbest kenarlar'
  ensure
    Sketchup.defaults.clear
  end

  # 0.4.98 (Codex incelemesi): başka modele geçince eski modelin Lens sahneleri yeni modele yazılmaz.
  def test_switching_model_sends_empty_scene_list_and_ignores_old_session
    a = @server.websocket_clients.first
    @server.receive(a, t: 'lscenes', list: [{ 'name' => 'A sahnesi', 'cam' => { 'eye' => [1, 2, 3], 'target' => [0, 0, 0], 'up' => [0, 0, 1] } }])
    eski = @initial.find { |m| m['t'] == 'hello' }['oturum']
    refute_nil @model.get_attribute('LensRender', 'scenes')
    yeni = DemoScene.build[:model]
    @sync.attach(yeni)
    out = @server.take
    hello = out.find { |m| m['t'] == 'hello' }
    refute_equal eski, hello['oturum'], 'yeni model yeni oturum'
    ls = out.find { |m| m['t'] == 'lscenes' }
    assert_equal [], ls['list'], 'kayıtlı sahnesi olmayan modelde boş liste gelir'
    assert_equal 200, ls['sinir']
    env = out.find { |m| m['t'] == 'env' }
    assert_equal({}, env['env'], 'kayıtlı ortamı yoksa boş ortam gelir')
    # Eski oturumdan gecikmiş gelen liste yeni modele yazılmaz.
    @server.receive(a, t: 'lscenes', oturum: eski, list: [{ 'name' => 'A sahnesi', 'cam' => { 'eye' => [1, 2, 3], 'target' => [0, 0, 0], 'up' => [0, 0, 1] } }])
    assert_nil yeni.get_attribute('LensRender', 'scenes')
    @server.receive(a, t: 'lscenes', oturum: hello['oturum'], list: [{ 'name' => 'B sahnesi', 'cam' => { 'eye' => [1, 2, 3], 'target' => [0, 0, 0], 'up' => [0, 0, 1] } }])
    assert_equal ['B sahnesi'], JSON.parse(yeni.get_attribute('LensRender', 'scenes')).map { |x| x['name'] }
  end

  def test_scene_limit_is_refused_and_window_gets_real_list
    a = @server.websocket_clients.first
    cam = { 'eye' => [1, 2, 3], 'target' => [0, 0, 0], 'up' => [0, 0, 1] }
    @server.receive(a, t: 'lscenes', list: (1..200).map { |i| { 'name' => "S#{i}", 'cam' => cam } })
    assert_equal 200, JSON.parse(@model.get_attribute('LensRender', 'scenes')).size
    @server.sent_to.clear
    @server.receive(a, t: 'lscenes', list: (1..201).map { |i| { 'name' => "S#{i}", 'cam' => cam } })
    assert_equal 200, JSON.parse(@model.get_attribute('LensRender', 'scenes')).size, 'sınır aşılınca kayıt değişmez'
    geri = @server.sent_to.select { |c, m| c.equal?(a) && m['t'] == 'lscenes' }
    assert_equal 1, geri.size, 'isteyen pencere kayıtlı listeye döner'
    assert_equal 200, geri[0][1]['list'].size
  end

  def test_undo_removed_instance_resends_its_parent_and_is_released
    id = "i#{@scene[:cube].entityID}"
    @scene[:cube].erase!
    @sync.rescan_instances
    10.times { @sync.tick }
    out = @server.take
    assert(defs_in(out).any? { |m| m['id'] == 'root' }, 'içinde durduğu tanım yeniden gönderilir')
    refute @sync.instance_variable_get(:@xf_cache).key?(id), 'silinen örneğin kaydı bırakılır'
  end

  def test_removed_definition_is_forgotten
    d = @model.definitions.add('Silinecek')
    d.entities.add_face([0, 0, 0], [M, 0, 0], [M, M, 0], [0, M, 0])
    @model.definitions.notify(:onComponentAdded, @model.definitions, d)
    idx = @sync.instance_variable_get(:@def_index)
    assert idx.key?("d#{d.entityID}")
    n = @sync.instance_variable_get(:@attached).size
    @model.definitions.notify(:onComponentRemoved, @model.definitions, d)
    refute idx.key?("d#{d.entityID}")
    assert_equal n - 1, @sync.instance_variable_get(:@attached).size
  end

  def test_definition_with_many_instances_is_split_by_child_count
    leaf = @model.definitions.add('Blok')
    leaf.entities.add_face([0, 0, 0], [M, 0, 0], [M, M, 0], [0, M, 0])
    holder = @model.definitions.add('Bloklar')
    9000.times { |i| holder.entities.add_instance(leaf, Geom::Transformation.translation(i * M, 0, 0)) }
    @model.entities.add_instance(holder, Geom::Transformation.new)
    200.times { @sync.tick }
    parts = defs_in(@server.take).select { |m| m['id'] == "d#{holder.entityID}" }
    assert_operator parts.size, :>=, 3, 'yalnız örnekli tanım çocuk sayısıyla bölünür'
    assert_equal 9000, parts.sum { |p| p['children'].size }
    assert parts.all? { |p| p['children'].size <= 4000 }
  end

  def test_line_toggle_resyncs_every_window
    a = @server.websocket_clients.first
    b = @server.connect
    20.times { @sync.tick }
    @server.sent_to.clear
    @server.receive(a, t: 'cizgi', on: true)
    hellos = @server.sent_to.select { |_, m| m['t'] == 'hello' }.map(&:first)
    assert(hellos.any? { |c| c.equal?(a) } && hellos.any? { |c| c.equal?(b) }, 'iki pencere de yeniden alır')
  ensure
    Sketchup.defaults.clear
  end

  # Görüntü ön ayarları (Özcan 02.12): klasörde ayar başına .json, klasör yolu Lens kütüphanesinde.
  # 0.4.99 (Testçi, satış ofisi 44 -> 53 sn): yavaş (dokulu) malzemeler geometrinin payını yemez.
  def test_slow_materials_do_not_hold_back_geometry
    model = DemoScene.build[:model]
    40.times { |i| model.materials.add("Doku #{i}", [i, i, i]) }
    server = CaptureServer.new
    sync = LensRender::Sync.new(server)
    sync.attach(model)
    yavas = LensRender::SceneExporter.singleton_class
    yavas.alias_method(:hizli_material_message, :material_message)
    yavas.define_method(:material_message) { |m| sleep 0.01; hizli_material_message(m) }
    begin
      server.connect
      sync.tick
      ilk = server.take
      assert defs_in(ilk).size >= 3, 'ilk tikte malzemeler beklerken de tanımlar gider'
      assert ilk.count { |m| m['t'] == 'mat' } < 43, 'malzemeler tek tikte bitmez (kendi payı)'
      80.times { sync.tick }
      kalan = server.take
      assert_equal 43, (ilk + kalan).count { |m| m['t'] == 'mat' }
      assert_equal 'ready', kalan.last['t']
    ensure
      yavas.alias_method(:material_message, :hizli_material_message)
      yavas.remove_method(:hizli_material_message)
    end
  end

  # v1.0 Kütüphane: katalog.json açılışta görüntüleyiciye gider; yoksa ya da bozuksa boş liste.
  def test_library_catalog_is_sent
    Dir.mktmpdir do |dir|
      yol = File.join(dir, 'katalog.json')
      @sync.define_singleton_method(:katalog_yolu) { yol }
      a = @server.websocket_clients.first
      @server.receive(a, t: 'lib_yenile')
      assert_equal [], @server.take.find { |m| m['t'] == 'lib_list' }['ogeler'], 'katalog yoksa boş'
      File.write(yol, "\uFEFF" + JSON.generate(surum: 1, ogeler: [
        { id: 'malzeme/Travertine009', tur: 'malzeme', ad: 'Traverten', kategori: 'tas', haritalar: 'Travertine009_1K-JPG_Color.jpg' },
        { id: 'hdri/qwantani', tur: 'hdri', ad: 'Saf gök', dosya: 'hdri/q_1k.hdr' },
        { id: 'tuhaf', tur: 'bilinmiyor' }, 'bozuk'
      ]))
      @server.receive(a, t: 'lib_yenile')
      ls = @server.take.find { |m| m['t'] == 'lib_list' }
      assert_equal '/kutuphane/', ls['kok']
      assert_equal %w[malzeme/Travertine009 hdri/qwantani], ls['ogeler'].map { |o| o['id'] }
      assert_equal ['Travertine009_1K-JPG_Color.jpg'], ls['ogeler'][0]['haritalar'], 'tek harita da dizi olur'
      File.write(yol, '{bozuk')
      @server.receive(a, t: 'lib_yenile')
      ls = @server.take.find { |m| m['t'] == 'lib_list' }
      assert_equal [], ls['ogeler']
      refute_nil ls['hata']
    end
  end

  # v1 Adım 2 (1.1.0): eski kütüphane (AppData) Belgeler\Lens\Kütüphane'ye bir kez taşınır, yollar yeni adlarla.
  def test_old_library_moves_to_documents
    Dir.mktmpdir do |dir|
      eski = File.join(dir, 'eski')
      yeni = File.join(dir, 'Lens', 'Kütüphane')
      FileUtils.mkdir_p(File.join(eski, 'malzeme', 'tas', 'T1'))
      FileUtils.mkdir_p(File.join(eski, 'hdri'))
      File.write(File.join(eski, 'malzeme', 'tas', 'T1', 'a.jpg'), 'x')
      File.write(File.join(eski, 'hdri', 'g_1k.hdr'), 'h')
      File.write(File.join(eski, 'genel.json'), '{}')
      File.write(File.join(eski, 'katalog.json'), JSON.generate(ogeler: [
        { id: 'malzeme/T1', tur: 'malzeme', klasor: 'malzeme/tas/T1' }, { id: 'hdri/g', tur: 'hdri', dosya: 'hdri/g_1k.hdr' }
      ]))
      @sync.kutuphane_tasi(eski, yeni)
      assert File.file?(File.join(yeni, 'Malzeme', 'tas', 'T1', 'a.jpg'))
      assert File.file?(File.join(yeni, 'Gökyüzü', 'g_1k.hdr'))
      assert File.file?(File.join(eski, 'genel.json')), 'ayarlar yerinde kalır'
      refute File.exist?(File.join(eski, 'katalog.json'))
      k = JSON.parse(File.read(File.join(yeni, 'katalog.json')))['ogeler']
      assert_equal ['Malzeme/tas/T1', 'Gökyüzü/g_1k.hdr'], [k[0]['klasor'], k[1]['dosya']]
      @sync.kutuphane_tasi(eski, yeni) # ikinci kez bir şey yapmaz
      assert File.file?(File.join(yeni, 'katalog.json'))
    end
  end

  # Boya kovası: kütüphane malzemesi tıklanan yüze, model malzemesi olarak bir kez eklenir; pipet görünen malzemeyi verir.
  def test_library_material_paints_face_and_pipet_reads_visible_material
    Dir.mktmpdir do |dir|
      klasor = File.join(dir, 'Malzeme', 'tas', 'T1')
      FileUtils.mkdir_p(klasor)
      File.write(File.join(klasor, 'T1_1K-JPG_Color.jpg'), 'x')
      File.write(File.join(dir, 'katalog.json'), JSON.generate(ogeler: [
        { id: 'malzeme/T1', tur: 'malzeme', ad: 'Traverten', kategori: 'tas', r: 0.45, klasor: 'Malzeme/tas/T1', haritalar: ['T1_1K-JPG_Color.jpg'] }
      ]))
      @sync.define_singleton_method(:kutup_dir) { dir }
      a = @server.websocket_clients.first
      zemin = { o: [0, -2.5, 5], d: [0, 0, -1] }
      @server.receive(a, t: 'mat_uygula', ray: zemin, lib: 'malzeme/T1', mod: 'tek')
      3.times { @sync.tick }
      out = @server.take
      assert out.find { |m| m['t'] == 'mat_sonuc' }['ok']
      floor = @model.entities.find { |e| e.is_a?(Sketchup::Face) }
      mat = floor.material
      assert_equal 'Traverten', mat.name
      assert_equal 'malzeme/T1', mat.get_attribute('LensRender', 'lib')
      assert_in_delta 1.2 * M, mat.texture.width, 1e-3, 'traverten 1,2 m'
      mm = out.find { |m| m['t'] == 'mat' && m['lib'] == 'malzeme/T1' }
      refute_nil mm
      assert_in_delta 1.2, mm['tw'], 1e-3
      assert_in_delta 0.45, mm['r'], 1e-6
      n = @model.materials.count
      @server.receive(a, t: 'mat_uygula', ray: zemin, lib: 'malzeme/T1', mod: 'tek')
      assert_equal n, @model.materials.count, 'aynı kütüphane malzemesi yeniden eklenmez'
      # Dokulu yüz doku koordinatıyla gider (metre).
      @model.entities.modified(floor)
      10.times { @sync.tick }
      root = @server.take.find { |m| m['t'] == 'def' && m['id'] == 'root' }
      assert(root['meshes'].any? { |m| m['mat'] == "m#{mat.entityID}" && m.key?('uv') })
      # Pipet: küpün üstü boyasız, grup kırmızı -> kırmızı.
      @server.receive(a, t: 'mat_pipet', ray: { o: [0, 0, 5], d: [0, 0, -1] })
      p = @server.take.find { |m| m['t'] == 'pipet' }
      assert_equal "m#{@scene[:red].entityID}", p['id']
      @server.receive(a, t: 'mat_pipet', ray: { o: [30, 30, 5], d: [0, 0, -1] })
      refute @server.take.find { |m| m['t'] == 'pipet' }['ok'], 'boşluk'
      # Ölçek ve parlaklık tek işlemle.
      @server.receive(a, t: 'mat_ayar', id: "m#{mat.entityID}", r: 0.3, olcek: 2)
      assert_in_delta 2 * M, mat.texture.width, 1e-3
      assert_in_delta 0.3, mat.get_attribute('LensRender', 'r'), 1e-6
    end
  end

  # 1.2.1: yalnız Lens'te kaplama. SketchUp yüzeyleri ve malzeme listesi değişmez; eşleme öznitelikte.
  def test_lens_only_covering_keeps_sketchup_faces
    Dir.mktmpdir do |dir|
      klasor = File.join(dir, 'Malzeme', 'tas', 'T1')
      FileUtils.mkdir_p(klasor)
      File.write(File.join(klasor, 'T1_1K-JPG_Color.jpg'), 'x')
      File.write(File.join(dir, 'katalog.json'), JSON.generate(ogeler: [
        { id: 'malzeme/T1', tur: 'malzeme', ad: 'Traverten', kategori: 'tas', r: 0.45, klasor: 'Malzeme/tas/T1', haritalar: ['T1_1K-JPG_Color.jpg'] }
      ]))
      @sync.define_singleton_method(:kutup_dir) { dir }
      a = @server.websocket_clients.first
      zemin = { o: [0, -2.5, 5], d: [0, 0, -1] }
      ust = { o: [0, 0, 5], d: [0, 0, -1] }
      floor = @model.entities.find { |e| e.is_a?(Sketchup::Face) }
      n = @model.materials.count
      ops = @model.operations.length
      # Boyasız zemin: varsayılan malzemenin her yeri ('_v').
      @server.receive(a, t: 'mat_uygula', ray: zemin, lib: 'malzeme/T1', mod: 'malzeme', lens: true)
      out = @server.take
      assert_equal '_v', out.find { |m| m['t'] == 'mat_sonuc' }['id']
      v = out.find { |m| m['t'] == 'mat' && m['id'] == '_v' }
      assert_equal 'malzeme/T1', v['lib']
      assert v['kaplama'] && v['tex']
      assert_in_delta 1.2, v['tw'], 1e-3
      assert_nil floor.material, 'SketchUp yüzü boyanmadı'
      assert_equal n, @model.materials.count, 'SketchUp malzemesi eklenmedi'
      assert_equal ops + 1, @model.operations.length, 'tek geri alma adımı'
      assert_equal 'malzeme/T1', JSON.parse(@model.get_attribute('LensRender', 'kaplamalar'))['_v']['lib']
      # Kırmızı grup: kırmızı malzemenin her yeri; kırmızı yine kırmızı.
      red = @scene[:red]
      kirmizi = red.color.red
      @server.receive(a, t: 'mat_uygula', ray: ust, lib: 'malzeme/T1', mod: 'malzeme', lens: true)
      3.times { @sync.tick }
      out = @server.take
      assert_equal "m#{red.entityID}", out.find { |m| m['t'] == 'mat_sonuc' }['id']
      rm = out.find { |m| m['t'] == 'mat' && m['id'] == "m#{red.entityID}" }
      assert_equal 'malzeme/T1', rm['lib']
      assert_equal kirmizi, red.color.red
      # Parlaklık / Ölçek Lens tarifine yazılır, SketchUp malzemesine değil.
      @server.receive(a, t: 'mat_ayar', id: "m#{red.entityID}", r: 0.2, olcek: 2)
      3.times { @sync.tick }
      rm = @server.take.find { |m| m['t'] == 'mat' && m['id'] == "m#{red.entityID}" }
      assert_in_delta 2.0, rm['tw'], 1e-6
      assert_in_delta 0.2, rm['r'], 1e-6
      assert_nil red.get_attribute('LensRender', 'r')
      # Yalnız bu yüz (istisna): yüzün kendi satırı k1, tanım yeniden gider.
      @server.receive(a, t: 'mat_uygula', ray: zemin, uret: { id: 'cephe/lens/kompozit-antrasit', ad: 'Kompozit', renk: [60, 62, 66], w: 1.2, derz: 8 }, mod: 'yuz', lens: true)
      10.times { @sync.tick }
      out = @server.take
      assert_equal 'k1', floor.get_attribute('LensRender', 'kaplama')
      k = out.find { |m| m['t'] == 'mat' && m['id'] == 'k1' }
      assert_equal({ 'id' => 'cephe/lens/kompozit-antrasit', 'derz' => 8.0, 'olcek' => 1.2 }, k['uret'])
      root = out.find { |m| m['t'] == 'def' && m['id'] == 'root' }
      assert(root['meshes'].any? { |m| m['mat'] == 'k1' })
      assert_nil floor.material
      @server.receive(a, t: 'mat_pipet', ray: zemin)
      assert_equal 'k1', @server.take.find { |m| m['t'] == 'pipet' }['id']
      # Derz Lens tarifine.
      @server.receive(a, t: 'cephe_derz', mat: 'k1', w: 0.6, derz: 4)
      k = @server.take.find { |m| m['t'] == 'mat' && m['id'] == 'k1' }
      assert_in_delta 0.6, k['uret']['olcek'], 1e-6
      # Silgi: kırmızının Lens kaplaması kalkar.
      @server.receive(a, t: 'mat_uygula', ray: ust, mod: 'malzeme', lens: true, sil: true)
      3.times { @sync.tick }
      rm = @server.take.find { |m| m['t'] == 'mat' && m['id'] == "m#{red.entityID}" }
      assert_nil rm['lib']
      # Geri al: tablo yeniden okunur.
      @model.set_attribute('LensRender', 'kaplamalar', JSON.generate({ 'k1' => JSON.parse(@model.get_attribute('LensRender', 'kaplamalar'))['k1'] }))
      @sync.kaplama_geri_al
      v = @server.take.find { |m| m['t'] == 'mat' && m['id'] == '_v' }
      assert v['varsayilan'], 'varsayılan geri döner'
      # SketchUp'a da uygula: yüz boyanır, yüzün Lens kaplaması kalkar.
      @server.receive(a, t: 'mat_uygula', ray: zemin, lib: 'malzeme/T1', mod: 'tek')
      refute floor.get_attribute('LensRender', 'kaplama')
      assert_equal 'Traverten', floor.material.name
    end
  end

  # 1.2.2: görüntüleyici sürümü yükleyicideki VERSION ile aynı (uyuşmazsa "SketchUp'ı yeniden açın" uyarısı çıkar).
  def test_viewer_version_matches_loader
    kok = File.expand_path('../sketchup', __dir__)
    v = File.read(File.join(kok, '000_lens_render.rb'), encoding: 'UTF-8')[/VERSION = '([^']+)'/, 1]
    g = File.read(File.join(kok, 'lens_render', 'viewer', 'viewer.js'), encoding: 'UTF-8')[/const LENS_SURUM = '([^']+)'/, 1]
    assert_equal v, g
    assert_equal v, LensRender::Sync::SURUM
  end

  # 1.2.2: SketchUp'a gönder. Bütün Lens kaplamaları tek işlemle yüzlere geçer, eşlemeler silinir.
  def test_send_lens_covering_to_sketchup
    Dir.mktmpdir do |dir|
      klasor = File.join(dir, 'Malzeme', 'tas', 'T1')
      FileUtils.mkdir_p(klasor)
      File.write(File.join(klasor, 'T1_1K-JPG_Color.jpg'), 'x')
      File.write(File.join(dir, 'katalog.json'), JSON.generate(ogeler: [
        { id: 'malzeme/T1', tur: 'malzeme', ad: 'Traverten', kategori: 'tas', r: 0.45, klasor: 'Malzeme/tas/T1', haritalar: ['T1_1K-JPG_Color.jpg'] }
      ]))
      @sync.define_singleton_method(:kutup_dir) { dir }
      a = @server.websocket_clients.first
      zemin = { o: [0, -2.5, 5], d: [0, 0, -1] }
      ust = { o: [0, 0, 5], d: [0, 0, -1] }
      floor = @model.entities.find { |e| e.is_a?(Sketchup::Face) }
      red = @scene[:red]
      @server.receive(a, t: 'mat_uygula', ray: ust, lib: 'malzeme/T1', mod: 'malzeme', lens: true)
      @server.receive(a, t: 'mat_uygula', ray: zemin, uret: { id: 'cephe/lens/sari', ad: 'Sarı', renk: [230, 200, 90] }, mod: 'yuz', lens: true)
      @server.take
      ops = @model.operations.length
      @server.receive(a, t: 'kaplama_gonder', desenler: {})
      10.times { @sync.tick }
      out = @server.take
      s = out.find { |m| m['t'] == 'kaplama_gonder_sonuc' }
      assert s['ok']
      assert_operator s['n'], :>=, 2
      assert_equal ops + 1, @model.operations.length, 'tek geri alma adımı'
      assert_equal 'Sarı', floor.material.name
      refute floor.get_attribute('LensRender', 'kaplama')
      kup = @scene[:cube]
      assert_equal 'Traverten', kup.material.name, 'kırmızı örnek traverten oldu'
      refute red.get_attribute('LensRender', 'kaplama').to_s.length.positive?
      assert_equal({}, JSON.parse(@model.get_attribute('LensRender', 'kaplamalar')))
      rm = out.find { |m| m['t'] == 'mat' && m['id'] == "m#{red.entityID}" }
      assert_nil rm['lib'], 'kırmızı yine kırmızı'
      @server.receive(a, t: 'kaplama_gonder', desenler: {})
      assert_equal 0, @server.take.find { |m| m['t'] == 'kaplama_gonder_sonuc' }['n'], 'gönderilecek kalmadı'
    end
  end

  # Kütüphane v1 Adım 3: üretilen nesne bir kez tanım olur, kopyaları yerleşir; takım tek grup, +1 yeniden yazar.
  def kup_tanimi(ad = 'Deneme')
    { 'ad' => ad, 'parcalar' => [
      { 'ad' => 'yaprak', 'renk' => [80, 140, 60], 'mevsim' => true,
        'p' => [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1],
        'i' => [0, 1, 2, 0, 2, 3, 0, 1, 4] },
      { 'ad' => 'govde', 'renk' => [110, 80, 50], 'p' => [0, 0, 0, 0.1, 0, 0, 0, 0.1, 0], 'i' => [0, 1, 2] },
    ] }
  end

  # 1.2.3: nesneler varsayılan olarak yalnız Lens'te; SketchUp'a gönder gerçek bileşene çevirir.
  def test_lens_only_objects_are_stored_and_sent_to_sketchup
    a = @server.websocket_clients.first
    ndef = @model.definitions.count
    nent = @model.entities.count
    ops = @model.operations.length
    @server.receive(a, t: 'nesne_koy', lens: true, yerler: [{ id: 'nesne/lens/kup', p: [1, 2, 0], a: 45 }])
    out = @server.take
    s = out.find { |m| m['t'] == 'nesne_sonuc' }
    assert s['ok'] && s['lens']
    assert_equal 'n1', s['anahtar']
    assert_equal ndef, @model.definitions.count, 'SketchUp tanımı eklenmedi'
    assert_equal nent, @model.entities.count, 'SketchUp örneği eklenmedi'
    assert_equal ops + 1, @model.operations.length
    ln = out.find { |m| m['t'] == 'lens_nesne' }
    assert_equal [1.0, 2.0, 0.0], ln['kayit']['ogeler'][0]['p']
    assert_equal 45.0, ln['kayit']['ogeler'][0]['a']
    # Takım: aynı anahtar yeniden yazılır, boş yerler satırı siler.
    grup = { ad: 'Kalabalık', takim: 'kalabalik', anahtar: 't9', merkez: [0, 0, 0] }
    @server.receive(a, t: 'nesne_koy', lens: true, grup: grup, yerler: [{ id: 'nesne/lens/kup', p: [0, 0, 0] }, { id: 'nesne/lens/kup', p: [1, 0, 0] }])
    @server.receive(a, t: 'nesne_koy', lens: true, grup: grup, yerler: [{ id: 'nesne/lens/kup', p: [0, 0, 0] }, { id: 'nesne/lens/kup', p: [1, 0, 0] }, { id: 'nesne/lens/kup', p: [2, 0, 0] }])
    tab = JSON.parse(@model.get_attribute('LensRender', 'lens_nesneler'))
    assert_equal 3, tab['t9']['ogeler'].length
    # Silgi.
    @server.receive(a, t: 'nesne_koy', lens: true, yerler: [{ id: 'nesne/lens/kup', p: [5, 5, 0] }])
    @server.take
    @server.receive(a, t: 'lens_nesne_sil', anahtar: 'n2')
    out = @server.take
    assert out.find { |m| m['t'] == 'lens_nesne_silindi' }['ok']
    assert_nil out.find { |m| m['t'] == 'lens_nesne' }['kayit']
    # Geri al: tablo yeniden okunur.
    @model.set_attribute('LensRender', 'lens_nesneler', JSON.generate(tab.reject { |k, _| k == 'n1' }))
    @sync.kaplama_geri_al
    t = @server.take.find { |m| m['t'] == 'lens_nesneler' }['tablo']
    assert t.key?('t9') && !t.key?('n1')
    # SketchUp'a gönder: tek işlem, t9 üç kişilik grup.
    ops = @model.operations.length
    @server.receive(a, t: 'kaplama_gonder', desenler: {}, tanimlar: { 'nesne/lens/kup' => kup_tanimi('Küp') })
    out = @server.take
    s = out.find { |m| m['t'] == 'kaplama_gonder_sonuc' }
    assert s['ok']
    assert_equal 3, s['n']
    assert_equal ops + 1, @model.operations.length
    d = @model.definitions.find { |x| x.get_attribute('LensRender', 'lib') == 'nesne/lens/kup' }
    refute_nil d
    g = @model.entities.find { |e| e.is_a?(Sketchup::Group) && e.get_attribute('LensRender', 'anahtar') == 't9' }
    assert_equal 3, g.entities.count
    assert_equal({}, JSON.parse(@model.get_attribute('LensRender', 'lens_nesneler')))
    assert_equal({}, out.find { |m| m['t'] == 'lens_nesneler' }['tablo'])
  end

  def test_library_object_places_instances_groups_and_season
    a = @server.websocket_clients.first
    @server.receive(a, t: 'nesne_koy', tanimlar: { 'nesne/lens/deneme' => kup_tanimi },
                       yerler: [{ id: 'nesne/lens/deneme', p: [1, 2, 0], a: 90, s: 1.1 }])
    assert @server.take.find { |m| m['t'] == 'nesne_sonuc' }['ok']
    defn = @model.definitions.find { |d| d.get_attribute('LensRender', 'lib') == 'nesne/lens/deneme' }
    refute_nil defn
    assert_equal 'Lens · Deneme', defn.name
    assert_equal 4, defn.entities.grep(Sketchup::Face).length
    inst = @model.entities.grep(Sketchup::ComponentInstance).find { |e| e.definition == defn }
    m = inst.transformation.to_a
    assert_in_delta 1 / 0.0254, m[12], 1e-6
    assert_in_delta 2 / 0.0254, m[13], 1e-6
    assert_in_delta 1.1, Math.hypot(m[0], m[1]), 1e-9, 'ölçek'
    assert_in_delta 1.1, m[1], 1e-9, '90° döner'
    yaprak = @model.materials.find { |x| x.get_attribute('LensRender', 'parca') == 'yaprak' }
    assert yaprak.get_attribute('LensRender', 'mevsim')
    # İkinci yerleştirmede aynı tanım ve malzeme kullanılır (parça gönderilmese de).
    nd = @model.definitions.count
    nm = @model.materials.count
    @server.receive(a, t: 'nesne_koy', tanimlar: {}, yerler: [{ id: 'nesne/lens/deneme', p: [5, 5, 0] }])
    assert_equal nd, @model.definitions.count
    assert_equal nm, @model.materials.count
    # Takım: tek grup, merkezine göre; aynı anahtarla yeniden yazılır, boş liste grubu siler.
    tk = { ad: 'Kalabalık', takim: 'kalabalik', anahtar: 'tk_1', merkez: [10, 0, 0] }
    yer = ->(x) { { id: 'nesne/lens/deneme', p: [10 + x, 0, 0] } }
    @server.receive(a, t: 'nesne_koy', tanimlar: {}, yerler: [yer.(0), yer.(1)], grup: tk)
    g = @model.entities.grep(Sketchup::Group).find { |e| e.get_attribute('LensRender', 'anahtar') == 'tk_1' }
    refute_nil g
    assert_equal 2, g.entities.count
    assert_in_delta 10 / 0.0254, g.transformation.to_a[12], 1e-6
    assert_in_delta 1 / 0.0254, g.entities.to_a[1].transformation.to_a[12], 1e-6, 'grup içinde yerel'
    @server.receive(a, t: 'nesne_koy', tanimlar: {}, yerler: [yer.(0), yer.(1), yer.(2)], grup: tk)
    assert_equal 1, @model.entities.grep(Sketchup::Group).count { |e| e.get_attribute('LensRender', 'anahtar') == 'tk_1' }
    assert_equal 3, g.entities.count
    @server.receive(a, t: 'nesne_koy', tanimlar: {}, yerler: [], grup: tk)
    refute g.valid?, 'boş takım silinir'
    # Mevsim: yaprak rengi değişir, yaz eski renge döner; katalogla birlikte gelir.
    @server.take
    @server.receive(a, t: 'mevsim', v: 'kis')
    assert_equal 'kis', @model.get_attribute('LensRender', 'mevsim')
    assert_equal [148, 136, 118], [yaprak.color.red, yaprak.color.green, yaprak.color.blue]
    assert @server.take.any? { |x| x['t'] == 'mevsim' && x['v'] == 'kis' }
    @server.receive(a, t: 'mevsim', v: 'yaz')
    assert_equal [80, 140, 60], [yaprak.color.red, yaprak.color.green, yaprak.color.blue]
    @server.receive(a, t: 'lib_yenile')
    assert_equal 'yaz', @server.take.find { |x| x['t'] == 'lib_list' }['mevsim']
  end

  def test_light_fixture_hangs_from_ceiling_and_exports_light
    a = @server.websocket_clients.first
    tanim = kup_tanimi('Spot').merge('isik' => { 'tip' => 'spot', 'k' => 3000, 'guc' => 1, 'aci' => 40 })
    # Zemine tıklandı: yukarıda tavan yok -> 2,7 m yukarı; örnek kendi Kelvin'ini taşır.
    @server.receive(a, t: 'nesne_koy', tanimlar: { 'isik/lens/spot' => tanim },
                       yerler: [{ id: 'isik/lens/spot', ray: { o: [0, -2.5, 5], d: [0, 0, -1] }, montaj: 'tavan', isik: { tip: 'spot', k: 2400 } }])
    assert @server.take.find { |m| m['t'] == 'nesne_sonuc' }['ok']
    defn = @model.definitions.find { |d| d.get_attribute('LensRender', 'lib') == 'isik/lens/spot' }
    inst = @model.entities.grep(Sketchup::ComponentInstance).find { |e| e.definition == defn }
    assert_in_delta 2.7 / 0.0254, inst.transformation.to_a[14], 1e-3
    @model.entities.modified(inst)
    10.times { @sync.tick }
    root = @server.take.find { |m| m['t'] == 'def' && m['id'] == 'root' }
    c = root['children'].find { |x| x['def'] == "d#{defn.entityID}" }
    assert_equal({ 'tip' => 'spot', 'k' => 2400, 'guc' => 1.0, 'aci' => 40.0 }, c['isik'])
    isik = @model.materials.find { |x| x.get_attribute('LensRender', 'parca') == 'yaprak' }
    refute_nil isik
  end

  def test_facade_insulation_split_and_generated_material
    Dir.mktmpdir do |dir|
      @sync.define_singleton_method(:kutup_dir) { dir }
      a = @server.websocket_clients.first
      floor = @model.entities.find { |e| e.is_a?(Sketchup::Face) }
      z0 = floor.points.first.z
      zemin = { o: [0, -2.5, 5], d: [0, 0, -1] }
      @server.receive(a, t: 'cephe_mantola', ray: zemin, mod: 'tek')
      assert @server.take.find { |m| m['t'] == 'cephe_sonuc' }['ok']
      assert_in_delta z0 + 0.05 / 0.0254, floor.points.first.z, 1e-6, 'görülen tarafa 5 cm'
      assert_equal 'cephe/lens/mantolama', floor.material.get_attribute('LensRender', 'lib')
      # Küpün ön yüzü (grup içinde): hafif eğik çizgi yataya düzelir ve yüzün iki kenarına uzar.
      kup = @scene[:cube].definition.entities
      n = kup.grep(Sketchup::Edge).length
      @server.receive(a, t: 'cephe_bol', ray1: { o: [-0.2, -1.5, 0.3], d: [0, 1, 0] }, ray2: { o: [0.2, -1.5, 0.33], d: [0, 1, 0] })
      r = @server.take.find { |m| m['t'] == 'cephe_sonuc' }
      assert r['ok'], r.inspect
      e = kup.grep(Sketchup::Edge)[n]
      refute_nil e, 'çizgi yüzün kendi grubuna'
      assert_in_delta M, (e.end.position.x - e.start.position.x).abs, 1e-3, 'kenardan kenara'
      assert_in_delta 0.3 * M, e.start.position.z, 1e-3, 'yataya düzeltildi'
      assert_in_delta 0.3 * M, e.end.position.z, 1e-3
      # Lens'in ürettiği desen Kütüphane\Cephe'ye yazılır, malzeme bir kez eklenir.
      png = 'data:image/png;base64,' + ['89504e470d0a1a0a'].pack('H*').then { |b| [b].pack('m0') }
      u = { id: 'cephe/lens/kompozit-antrasit', ad: 'Kompozit antrasit', renk: [60, 62, 66], png: png, w: 1.2, h: 0.6, derz: 10 }
      @server.receive(a, t: 'mat_uygula', ray: zemin, mod: 'tek', uret: u)
      out = @server.take.find { |m| m['t'] == 'mat_sonuc' }
      assert out['ok']
      mat = floor.material
      assert_equal 'Kompozit antrasit', mat.name
      assert_in_delta 1.2 / 0.0254, mat.texture.width, 1e-6
      assert_in_delta 0.6 / 0.0254, mat.texture.height, 1e-6
      assert_equal 1, Dir[File.join(dir, 'Cephe', '*.png')].length
      @server.receive(a, t: 'cephe_derz', mat: out['id'], png: png, w: 1.5, h: 0.5, derz: 4)
      assert_in_delta 1.5 / 0.0254, mat.texture.width, 1e-6
      assert_in_delta 4.0, mat.get_attribute('LensRender', 'derz'), 1e-9
    end
  end

  def test_onayar_save_load_default
    require 'tmpdir'
    Dir.mktmpdir do |dir|
      genel = LensRender::Sync::GENEL_FILE
      eski = [genel].map { |f| File.exist?(f) ? File.read(f) : nil }
      begin
        FileUtils.mkdir_p(File.dirname(genel))
        File.write(genel, JSON.generate('onayar_klasor' => dir))
        c = @server.websocket_clients.first
        @server.receive(c, t: 'resync')
        durum = @server.take.find { |m| m['t'] == 'oa_durum' }
        assert_equal dir, durum['klasor']
        assert_equal [], durum['liste']
        @server.receive(c, t: 'oa_kaydet', ad: 'Akşam/ışık?', ayar: { 'kip' => 'keskin' })
        durum = @server.take.find { |m| m['t'] == 'oa_durum' }
        assert_equal ['Akşamışık'], durum['liste'], 'yasak karakterler ayıklanır'
        ENV['DEMO_DOSYA'] = File.join(dir, 'Akşamışık.json')
        @server.receive(c, t: 'oa_sec')
        ayar = @server.take.find { |m| m['t'] == 'oa_ayar' }
        ENV.delete('DEMO_DOSYA')
        assert_equal ['Akşamışık', 'keskin'], [ayar['ad'], ayar['ayar']['kip']], 'Yükle dosya penceresinden seçileni uygular'
        @server.receive(c, t: 'boyut', v: '50')
        assert_equal '50', JSON.parse(File.read(genel))['boyut2'], 'arayüz boyu genel.json\'a yazılır (50 temelli kademe)'
        @server.receive(c, t: 'boyut', v: '30')
        assert_equal '50', JSON.parse(File.read(genel))['boyut2'], '30 artık yok'
      ensure
        [genel].zip(eski).each { |f, e| e ? File.write(f, e) : (File.delete(f) if File.exist?(f)) }
      end
    end
  end

  # 1.3.0 Çevre (OpenStreetMap): veri .skp notunda (lens_cevre) durur, yeni görüntüleyiciye gider, Sil kaldırır,
  # SketchUp'a gönder "Lens · Çevre" grubu kurar ve notu siler; bozuk veri yazılmaz.
  def test_cevre_stored_resent_deleted_and_sent_to_sketchup
    c = @server.websocket_clients.first
    veri = { 'v' => 1, 'lat' => 41.0422, 'lon' => 29.0083, 'r' => 250, 'ox' => 0, 'oy' => 0,
             'b' => [[96, [0, 0, 120, 0, 120, 160, 0, 160]]], 'y' => [['a', 60, 1, 1, [-500, 0, 500, 0]]], 'a' => [] }
    @server.receive(c, t: 'cevre_kaydet', veri: { 'lat' => 'x' })
    assert_equal false, @server.take.find { |m| m['t'] == 'cevre_sonuc' }['ok'], 'bozuk veri yazılmaz'
    @server.receive(c, t: 'cevre_kaydet', veri: veri)
    assert @server.take.find { |m| m['t'] == 'cevre_sonuc' }['ok']
    assert_equal veri, JSON.parse(@model.get_attribute('LensRender', 'lens_cevre'))
    @server.receive(c, t: 'resync')
    gelen = @server.take.find { |m| m['t'] == 'cevre' }
    assert_equal 1, gelen['veri']['b'].length, 'yeni açılışta çevre gelir'
    geo = { 'bina' => [[9.6, [0, 0, 12, 0, 12, 16, 0, 16]], [6.0, [20, 0, 40, 0, 40, 20, 20, 20], [25, 5, 25, 15, 35, 15, 35, 5]]],
            'yuzey' => { 'asfalt' => { 'z' => 0.07, 'parca' => [[[-50, -3, 0, -3, 0, 3, -50, 3], [0, -3, 50, -3, 50, 3, 0, 3]]] },
                         'cizgi' => { 'z' => 0.09, 'parca' => [[[-10, -0.08, -7, -0.08, -7, 0.08, -10, 0.08]]] } },
            'bm' => [{ 'renk' => [235, 214, 181] }, nil] } # 1.3.3: Cephe rengi duvara
    n0 = @model.entities.count
    @server.receive(c, t: 'cevre_gonder', geo: geo)
    sonuc = @server.take
    s = sonuc.find { |m| m['t'] == 'cevre_sonuc' }
    assert s['ok']
    assert_operator s['n'], :>=, 4
    assert_equal n0 + 1, @model.entities.count, 'tek "Lens · Çevre" grubu'
    kok = @model.entities.to_a.last
    assert_equal 'Lens · Çevre (OpenStreetMap)', kok.name
    binalar = kok.entities.find { |g| g.respond_to?(:name) && g.name == 'Binalar' }
    assert_equal 2, binalar.entities.count
    cati = binalar.entities.to_a.first.entities.grep(Sketchup::Face).max_by { |f| f.normal.z }
    assert_in_delta 9.6 / 0.0254, cati.vertices.map { |v| v.position.z }.max, 1e-6 if cati.respond_to?(:vertices)
    duvar = binalar.entities.to_a.first.entities.grep(Sketchup::Face).find { |f| f.normal.y < -0.9 }
    refute_nil duvar, 'güney duvarı dışa (-y) bakar'
    assert_equal 'Lens çevre cephe EBD6B5', duvar.material.name, 'Cephe rengi duvarda'
    duvar2 = binalar.entities.to_a.last.entities.grep(Sketchup::Face).find { |f| f.normal.y < -0.9 }
    assert_equal 'Lens çevre bina', duvar2.material.name, 'boyasız (Kütle) bina beyaz'
    assert_nil @model.get_attribute('LensRender', 'lens_cevre').then { |v| v.to_s.empty? ? nil : v }, 'not silinir'
    assert(sonuc.any? { |m| m['t'] == 'cevre' && m['veri'].nil? })
    @server.receive(c, t: 'cevre_kaydet', veri: veri)
    @server.take
    @server.receive(c, t: 'cevre_sil')
    assert(@server.take.any? { |m| m['t'] == 'cevre' && m['veri'].nil? })
    assert @model.get_attribute('LensRender', 'lens_cevre').to_s.empty?
  end

  # 1.3.2 Kaydedilen görüntü: düğmeyle modele yazılmaz (kaydet sorusu çıkmaz), model kaydedilirken saydam işlemle
  # yazılır, sonraki açılışta görüntüleyiciye ortamdan önce gider; başka oturumun isteği yok sayılır.
  def test_gorunum_saved_with_model_and_sent_before_env
    c = @server.websocket_clients.first
    @server.receive(c, t: 'resync')
    ilk = @server.take
    assert_nil ilk.find { |m| m['t'] == 'gorunum' }['ayar'], 'kaydedilmemiş modelde görüntü yok'
    ayar = { 'kip' => 'keskin', 'renk' => 'sinematik', 'ortam' => { 'zaman' => 'aksam' }, 'grup' => { 'Gölgeler' => true }, 'konum' => { 'month' => 6, 'day' => 21 } }
    @server.receive(c, t: 'gorunum', ayar: ayar)
    assert_nil @model.get_attribute('LensRender', 'gorunum'), 'değişiklikle modele yazılmaz'
    assert_empty @model.operations
    @model.notify(:onPreSaveModel, @model)
    assert_equal ayar, JSON.parse(@model.get_attribute('LensRender', 'gorunum'))
    assert_equal [true, false, true], @model.op_flags.last, 'saydam işlem'
    @server.receive(c, t: 'gorunum', ayar: { 'kip' => 'hizli' }, oturum: -1)
    @server.receive(c, t: 'resync')
    msgs = @server.take
    i = msgs.index { |m| m['t'] == 'gorunum' }
    assert_equal ayar, msgs[i]['ayar']
    assert_operator i, :<, msgs.index { |m| m['t'] == 'env' }, 'görüntü ortamdan önce'
  end
end
