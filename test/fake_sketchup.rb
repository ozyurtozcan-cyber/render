# frozen_string_literal: true
#
# SketchUp olmadan test için en küçük sahte SketchUp Ruby API'si.
# Yalnızca Lens'in kullandığı yöntemleri taklit eder.

require 'fileutils'

module Sketchup
  class << self
    attr_accessor :fake_model

    def defaults
      @defaults ||= {}
    end

    def read_default(section, key, default = nil)
      defaults.fetch([section, key], default)
    end

    def write_default(section, key, value)
      defaults[[section, key]] = value
      true
    end
  end

  class EntitiesObserver; end
  class DefinitionsObserver; end
  class MaterialsObserver; end
  class ViewObserver; end
  class LayersObserver; end
  class ModelObserver; end
  class AppObserver; end
  class ShadowInfoObserver; end
  class PagesObserver; end

  module Observable
    def observers
      @observers ||= []
    end

    def add_observer(o)
      observers << o unless observers.include?(o)
      true
    end

    def remove_observer(o)
      observers.delete(o)
      true
    end

    def notify(name, *args)
      observers.each { |o| o.public_send(name, *args) if o.respond_to?(name) }
    end
  end

  class Entity
    @@next_id = 100
    attr_reader :entityID

    def initialize
      @entityID = (@@next_id += 1)
      @valid = true
    end

    def valid?
      @valid
    end

    def erase!
      @valid = false
    end

    # Öznitelikler (tanım, örnek, grup): Material kendi sözlüğünü tutar.
    def get_attribute(dict, key, default = nil)
      ((@attrs ||= {})[dict] || {}).fetch(key, default)
    end

    def set_attribute(dict, key, value)
      ((@attrs ||= {})[dict] ||= {})[key] = value
    end
  end

  class Layer < Entity
    attr_accessor :visible, :folder

    def initialize
      super
      @visible = true
      @folder = nil
    end

    def visible?
      @visible
    end
  end

  DEFAULT_LAYER = Layer.new

  class Color
    attr_reader :red, :green, :blue

    def initialize(r, g, b)
      @red = r
      @green = g
      @blue = b
    end
  end

  class Material < Entity
    attr_accessor :color, :alpha, :name

    def initialize(name, rgb, alpha = 1.0)
      super()
      @name = name
      @color = Color.new(*rgb)
      @alpha = alpha
    end

    def display_name
      @name
    end

    attr_reader :texture

    # Doku: dosya yolu verilince (SketchUp gibi) varsayılan 1 m boyunda.
    def texture=(path)
      @texture = path ? Texture.new(path) : nil
    end

    def colorize_type
      0
    end

    def get_attribute(dict, key, default = nil)
      ((@attrs ||= {})[dict] || {}).fetch(key, default)
    end

    def set_attribute(dict, key, value)
      ((@attrs ||= {})[dict] ||= {})[key] = value
    end
  end

  class Texture
    attr_reader :filename, :width, :height

    def initialize(path)
      @filename = path
      @width = 39.3701
      @height = 39.3701
    end

    def size=(v)
      w, h = v.is_a?(Array) ? v : [v, v * @height / @width]
      @width = w.to_f
      @height = h.to_f
    end

    def image_width
      256
    end

    def image_height
      256
    end

    # Ortalama renk örneklemesi ve geçici kopya için.
    def image_rep(_colorize = false)
      src = @filename
      Object.new.tap do |r|
        r.define_singleton_method(:save_file) { |dst| FileUtils.cp(src, dst) }
      end
    end
  end

  # Doku koordinatı: düzlem izdüşümü (u = x, v = y ya da z) / doku boyu.
  class UVHelper
    def initialize(face, front)
      @face = face
      @front = front
    end

    def get_front_UVQ(pt)
      uvq(pt)
    end

    def get_back_UVQ(pt)
      uvq(pt)
    end

    def uvq(pt)
      mat = @front ? @face.material : @face.back_material
      t = mat&.texture
      w = t ? t.width : 39.3701
      h = t ? t.height : 39.3701
      n = @face.normal
      v = n.z.abs > 0.9 ? pt.y : pt.z
      Geom::Point3d.new(pt.x / w, v / h, 1.0)
    end
  end

  def self.create_texture_writer
    Object.new
  end

  class Drawingelement < Entity
    attr_accessor :hidden, :layer, :parent
    attr_reader :material

    # SketchUp gibi: boyanınca içinde durduğu öğe listesine "değişti" bildirilir.
    def material=(m)
      @material = m
      ents = @parent.respond_to?(:entities) ? @parent.entities : nil
      ents.modified(self) if ents.respond_to?(:modified)
    end

    # SketchUp, kullanıcı bir grubun içindeyken açık yoldaki HER tanımın
    # öğelerini o tanıma kadar birikmiş dönüşümle (dünya koordinatında) verir
    # (gerçek SketchUp 2027'de ölçüldü). Bu yardımcı o davranışı taklit eder.
    def active_context_transform
      model = Sketchup.fake_model
      return nil if model.nil? || model.active_path.nil? || model.active_path.empty?
      tr = Geom::Transformation.new
      model.active_path.each do |inst|
        tr = tr * inst.local_transformation
        return tr if inst.definition.equal?(@parent)
      end
      nil
    end

    def on_active_path?
      model = Sketchup.fake_model
      !model.nil? && !model.active_path.nil? && model.active_path.any? { |i| i.equal?(self) }
    end

    def initialize
      super
      @hidden = false
      @layer = DEFAULT_LAYER
    end

    def hidden?
      @hidden
    end
  end

  class PolygonMesh
    attr_reader :points, :polygons

    def initialize(points)
      @points = points
      @polygons = (1...(points.length - 1)).map { |k| [1, k + 1, -(k + 2)] }
    end

    def transform!(tr)
      @points = @points.map { |p| p.transform(tr) }
      self
    end
  end

  class Face < Drawingelement
    attr_accessor :back_material

    def initialize(points)
      super()
      @points = points.map { |p| Geom::Point3d.new(*p) }
    end

    def mesh(_flags = 0)
      tr = active_context_transform
      PolygonMesh.new(tr ? @points.map { |p| p.transform(tr) } : @points)
    end

    def points
      @points
    end

    def get_UVHelper(front = true, _back = true, _tw = nil)
      UVHelper.new(self, front)
    end

    def edges
      @points.each_with_index.map do |p, k|
        q = @points[(k + 1) % @points.length]
        e = Edge.new([p.x, p.y, p.z], [q.x, q.y, q.z])
        e.faces = [self]
        e
      end
    end

    def vertices
      @points.map { |p| Vertex.new(p) }
    end

    Loop = Struct.new(:edges, :outer) do
      def outer?
        outer
      end
    end

    def loops
      [Loop.new(edges, true)]
    end

    def plane
      n = raw_normal
      a = @points[0]
      [n.x, n.y, n.z, -(n.x * a.x + n.y * a.y + n.z * a.z)]
    end

    # İtme/çekme: yüz normali yönünde taşınır (yan yüzler kurulmaz; sınamada yeter).
    def pushpull(d)
      n = raw_normal
      @points = @points.map { |p| Geom::Point3d.new(p.x + n.x * d, p.y + n.y * d, p.z + n.z * d) }
      (@pushed ||= []) << d
      nil
    end

    attr_reader :pushed

    def raw_normal
      a, b, c = @points
      u = [b.x - a.x, b.y - a.y, b.z - a.z]
      v = [c.x - a.x, c.y - a.y, c.z - a.z]
      n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      l = Math.sqrt(n.sum { |x| x * x })
      Geom::Vector3d.new(*n.map { |x| x / l })
    end

    def normal
      a, b, c = @points
      u = [b.x - a.x, b.y - a.y, b.z - a.z]
      v = [c.x - a.x, c.y - a.y, c.z - a.z]
      n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      l = Math.sqrt(n.sum { |x| x * x })
      v = Geom::Vector3d.new(*n.map { |x| x / l })
      tr = active_context_transform
      tr ? v.transform(tr).normalize : v
    end
  end

  # Kenar: iki uç; faces boşsa serbest çizgi (DWG sembolleri gibi).
  class Edge < Drawingelement
    attr_accessor :faces, :soft, :smooth

    def soft?
      @soft == true
    end

    def smooth?
      @smooth == true
    end

    def initialize(a, b)
      super()
      @a = a.is_a?(Geom::Point3d) ? a : Geom::Point3d.new(*a)
      @b = b.is_a?(Geom::Point3d) ? b : Geom::Point3d.new(*b)
      @faces = []
    end

    def start
      Vertex.new(@a)
    end

    def end
      Vertex.new(@b)
    end
  end

  Vertex = Struct.new(:position)

  class ComponentInstance < Drawingelement
    attr_accessor :definition
    attr_writer :transformation

    def initialize(definition, transformation)
      super()
      @definition = definition
      @transformation = transformation
    end

    # Açık yoldaki örnek kendini birim matrisle gösterir (SketchUp davranışı).
    def transformation
      return Geom::Transformation.new if on_active_path?
      tr = active_context_transform
      tr ? tr * @transformation : @transformation
    end

    def local_transformation
      @transformation
    end
  end

  class Group < ComponentInstance
    attr_accessor :name

    def entities
      definition.entities
    end

    def erase!
      return unless valid?
      @valid = false
      parent.entities.remove(self) if parent.respond_to?(:entities)
    end
  end

  class Entities
    include Observable
    include Enumerable
    attr_reader :parent

    def initialize(parent)
      @parent = parent
      @items = []
    end

    def each(&blk)
      @items.each(&blk)
    end

    def add(e)
      e.parent = @parent
      @items << e
      notify(:onElementAdded, self, e)
      e
    end

    def add_face(*pts)
      add(Face.new(pts))
    end

    def add_line(a, b)
      add(Edge.new(a, b))
    end

    def add_instance(defn, tr)
      add(ComponentInstance.new(defn, tr))
    end

    def add_group_of(defn, tr)
      add(Group.new(defn, tr))
    end

    def add_group
      add(Group.new(ComponentDefinition.new('Grup'), Geom::Transformation.new))
    end

    def clear!
      @items.dup.each { |e| remove(e) }
    end

    # Gerçek API gibi: çokgen ağdan yüzler (her çokgen bir yüz), hepsine aynı malzeme.
    def add_faces_from_mesh(mesh, _flags = 0, mat = nil)
      mesh.polygons.each do |poly|
        f = add_face(*poly.map { |i| p = mesh.points[i.abs - 1]; [p.x, p.y, p.z] })
        f.material = mat if mat
      end
      mesh.polygons.length
    end

    def modified(e)
      notify(:onElementModified, self, e)
    end

    def remove(e)
      return unless @items.delete(e)
      e.erase! if e.valid?
      notify(:onElementRemoved, self, e.entityID)
    end

    # Kutu: orijinde, (sx, sy, sz) inç boyutunda 6 yüz.
    def add_box(sx, sy, sz)
      x = sx
      y = sy
      z = sz
      add_face([0, 0, 0], [0, y, 0], [x, y, 0], [x, 0, 0])
      add_face([0, 0, z], [x, 0, z], [x, y, z], [0, y, z])
      add_face([0, 0, 0], [x, 0, 0], [x, 0, z], [0, 0, z])
      add_face([0, y, 0], [0, y, z], [x, y, z], [x, y, 0])
      add_face([0, 0, 0], [0, 0, z], [0, y, z], [0, y, 0])
      add_face([x, 0, 0], [x, y, 0], [x, y, z], [x, 0, z])
    end
  end

  class ComponentDefinition < Entity
    attr_reader :entities, :name

    def initialize(name)
      super()
      @name = name
      @entities = Entities.new(self)
    end

    def image?
      false
    end
  end

  class Definitions
    include Observable
    include Enumerable

    def initialize
      @items = []
    end

    def each(&blk)
      @items.each(&blk)
    end

    def add(name)
      d = ComponentDefinition.new(name)
      @items << d
      notify(:onComponentAdded, self, d)
      d
    end
  end

  class Materials
    include Observable
    include Enumerable

    def initialize
      @items = []
    end

    def each(&blk)
      @items.each(&blk)
    end

    def add(name, rgb = [200, 200, 200], alpha = 1.0)
      name = "#{name}#{@items.count { |x| x.name.start_with?(name) }}" if @items.any? { |x| x.name == name }
      m = Material.new(name, rgb, alpha)
      @items << m
      notify(:onMaterialAdd, self, m)
      m
    end

    def changed(m)
      notify(:onMaterialChange, self, m)
    end
  end

  class Layers
    include Observable
    include Enumerable

    def initialize
      @items = [DEFAULT_LAYER]
    end

    def each(&blk)
      @items.each(&blk)
    end

    def add(_name)
      l = Layer.new
      @items << l
      notify(:onLayerAdded, self, l)
      l
    end

    def changed(layer)
      notify(:onLayerChanged, self, layer)
    end
  end

  class Camera
    attr_accessor :eye, :target, :up, :fov, :perspective, :height

    def initialize(eye, target, up, fov = 35.0)
      @eye = Geom::Point3d.new(*eye)
      @target = Geom::Point3d.new(*target)
      @up = Geom::Vector3d.new(*up)
      @fov = fov
      @perspective = true
      @height = 400.0
    end

    def perspective?
      @perspective
    end

    def fov_is_height?
      true
    end

    def set(eye, target, up)
      @eye = eye
      @target = target
      @up = up
      self
    end
  end

  class Page
    attr_accessor :name, :camera

    def initialize(name, camera)
      @name = name
      @camera = camera
    end
  end

  # Sahneler: SketchUp'taki gibi eklenen sahne seçili olur.
  class Pages
    include Observable
    include Enumerable
    attr_reader :selected_page

    def initialize(view)
      @view = view
      @list = []
      @selected_page = nil
    end

    def each(&blk)
      @list.each(&blk)
    end

    def size
      @list.size
    end

    def add(name)
      cam = @view.camera
      pg = Page.new(name, Camera.new([cam.eye.x, cam.eye.y, cam.eye.z], [cam.target.x, cam.target.y, cam.target.z], [cam.up.x, cam.up.y, cam.up.z], cam.fov))
      @list << pg
      @selected_page = pg
      notify(:onElementAdded, self, pg)
      pg
    end

    def erase(pg)
      return false unless @list.delete(pg)
      @selected_page = @list.first if @selected_page.equal?(pg)
      notify(:onElementRemoved, self, pg)
      true
    end

    def selected_page=(pg)
      @selected_page = pg
      @view.camera = Camera.new([pg.camera.eye.x, pg.camera.eye.y, pg.camera.eye.z], [pg.camera.target.x, pg.camera.target.y, pg.camera.target.z], [0, 0, 1], pg.camera.fov)
      notify(:onContentsModified, self)
      @view.changed
    end
  end

  class View
    include Observable
    attr_accessor :camera, :vpwidth, :vpheight

    def initialize
      @camera = Camera.new([400, -500, 300], [0, 0, 20], [0, 0, 1])
      @vpwidth = 1600
      @vpheight = 900
    end

    def changed
      notify(:onViewChanged, self)
    end
  end

  # Gölgeler paneli: SketchUp'taki gibi anahtar/değer erişimi.
  class ShadowInfo
    include Observable

    def initialize
      @v = {
        'City' => 'İstanbul', 'Latitude' => 41.01, 'Longitude' => 28.97, 'NorthAngle' => 0.0,
        'TZOffset' => 3.0, 'DisplayShadows' => false,
        'ShadowTime' => Time.utc(2026, 6, 21, 12, 0),
        'SunDirection' => Geom::Vector3d.new(0.0, -0.6, 0.8)
      }
    end

    def [](k)
      @v[k]
    end

    def []=(k, val)
      @v[k] = val
      notify(:onShadowInfoChanged, self, 0)
    end
  end

  class Model
    include Observable
    attr_reader :entities, :definitions, :materials, :layers, :active_view, :title, :shadow_info, :operations, :pages, :rendering_options
    attr_accessor :active_path, :modified
    attr_reader :op_flags

    def modified?
      !!@modified
    end

    # Kullanıcı bir grubun içine girdiğinde SketchUp'ın yaptığı gibi.
    def active_entities
      @active_path.nil? || @active_path.empty? ? @entities : @active_path.last.definition.entities
    end

    def edit_transform
      tr = Geom::Transformation.new
      (@active_path || []).each { |i| tr = tr * i.local_transformation }
      tr
    end

    def initialize(title)
      Sketchup.fake_model = self
      @active_path = nil
      @title = title
      @entities = Entities.new(self)
      @definitions = Definitions.new
      @materials = Materials.new
      @layers = Layers.new
      @active_view = View.new
      @shadow_info = ShadowInfo.new
      @pages = Pages.new(@active_view)
      @rendering_options = {
        'SkyColor' => Color.new(154, 214, 239), 'GroundColor' => Color.new(191, 191, 198),
        'BackgroundColor' => Color.new(255, 255, 255), 'DrawHorizon' => true, 'DrawGround' => true,
      }
      @attrs = {}
      @operations = []
      @op_flags = []
      @modified = false
    end

    def get_attribute(dict, key, default = nil)
      (@attrs[dict] || {}).fetch(key, default)
    end

    def set_attribute(dict, key, value)
      (@attrs[dict] ||= {})[key] = value
    end

    def start_operation(name, *flags)
      @operations << name
      @op_flags << flags
      true
    end

    def commit_operation
      @modified = true
      true
    end

    def abort_operation
      true
    end

    # Işın testi: kök ve iç içe gruplardaki yüzler (üçgen yelpazesi), en yakın vuruş.
    def raytest(ray, _wysiwyg = true)
      o, d = ray
      best = nil
      walk = lambda do |ents, tr, path|
        ents.each do |e|
          next if e.respond_to?(:hidden?) && e.hidden?
          if e.is_a?(Sketchup::Face)
            pts = e.points.map { |p| p.transform(tr) }
            (1...(pts.length - 1)).each do |k|
              t = Sketchup::Model.tri_hit(o, d, pts[0], pts[k], pts[k + 1])
              best = [t, path + [e]] if t && (best.nil? || t < best[0])
            end
          elsif e.is_a?(Sketchup::ComponentInstance)
            walk.call(e.definition.entities, tr * e.transformation, path + [e])
          end
        end
      end
      walk.call(@entities, Geom::Transformation.new, [])
      return nil unless best
      t = best[0]
      [Geom::Point3d.new(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t), best[1]]
    end

    def self.tri_hit(o, d, a, b, c)
      e1 = [b.x - a.x, b.y - a.y, b.z - a.z]
      e2 = [c.x - a.x, c.y - a.y, c.z - a.z]
      dv = [d.x, d.y, d.z]
      cr = ->(u, v) { [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]] }
      dt = ->(u, v) { u[0] * v[0] + u[1] * v[1] + u[2] * v[2] }
      pv = cr.(dv, e2)
      det = dt.(e1, pv)
      return nil if det.abs < 1e-12
      tv = [o.x - a.x, o.y - a.y, o.z - a.z]
      u = dt.(tv, pv) / det
      return nil if u.negative? || u > 1
      qv = cr.(tv, e1)
      v = dt.(dv, qv) / det
      return nil if v.negative? || u + v > 1
      t = dt.(e2, qv) / det
      t.positive? ? t : nil
    end
  end
end

module Geom
  # Görüntüleyicinin gönderdiği üçgenlerden tanım kurmak için (gerçek API: noktalar tekilleşir, 1'den başlar).
  class PolygonMesh
    AUTO_SOFTEN = 4
    SMOOTH_SOFT_EDGES = 8
    attr_reader :points, :polygons

    def initialize(_np = 0, _npoly = 0)
      @points = []
      @polygons = []
    end

    def add_point(pt)
      i = @points.index { |q| (q.x - pt.x).abs < 1e-9 && (q.y - pt.y).abs < 1e-9 && (q.z - pt.z).abs < 1e-9 }
      return i + 1 if i
      @points << pt
      @points.length
    end

    def add_polygon(*idx)
      @polygons << idx.flatten
      @polygons.length
    end
  end

  # İki doğrunun (nokta, yön) kesişimi; paralelse ya da kesişmiyorsa nil.
  def self.intersect_line_line(l1, l2)
    p, u = l1
    q, v = l2
    w = [p.x - q.x, p.y - q.y, p.z - q.z]
    dot = ->(a, b) { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
    uu = [u.x, u.y, u.z]
    vv = [v.x, v.y, v.z]
    a = dot.(uu, uu)
    b = dot.(uu, vv)
    c = dot.(vv, vv)
    d = dot.(uu, w)
    e = dot.(vv, w)
    den = a * c - b * b
    return nil if den.abs < 1e-12
    s = (b * e - c * d) / den
    t = (a * e - b * d) / den
    p1 = [p.x + uu[0] * s, p.y + uu[1] * s, p.z + uu[2] * s]
    p2 = [q.x + vv[0] * t, q.y + vv[1] * t, q.z + vv[2] * t]
    return nil if p1.zip(p2).sum { |x, y| (x - y)**2 } > 1e-8
    Point3d.new(*p1)
  end

  class Point3d
    attr_reader :x, :y, :z

    def initialize(x, y, z)
      @x = x.to_f
      @y = y.to_f
      @z = z.to_f
    end
  end

  class Point3d
    def transform(tr)
      a = tr.to_a
      Point3d.new(a[0] * x + a[4] * y + a[8] * z + a[12],
                  a[1] * x + a[5] * y + a[9] * z + a[13],
                  a[2] * x + a[6] * y + a[10] * z + a[14])
    end
  end

  class Vector3d < Point3d
    def transform(tr)
      a = tr.to_a
      Vector3d.new(a[0] * x + a[4] * y + a[8] * z,
                   a[1] * x + a[5] * y + a[9] * z,
                   a[2] * x + a[6] * y + a[10] * z)
    end

    def normalize
      l = Math.sqrt(x * x + y * y + z * z)
      Vector3d.new(x / l, y / l, z / l)
    end

    def dot(o)
      x * o.x + y * o.y + z * o.z
    end
  end

  class Transformation
    def initialize(arr = nil)
      @a = arr || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1].map(&:to_f)
    end

    def self.translation(x, y, z)
      new([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1].map(&:to_f))
    end

    # Z ekseni etrafında döndürme + öteleme (inç).
    def self.rotz_translation(angle, x, y, z)
      c = Math.cos(angle)
      s = Math.sin(angle)
      new([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, x, y, z, 1].map(&:to_f))
    end

    def to_a
      @a.dup
    end

    # Sütun öncelikli 4x4 çarpım: self * other
    def *(other)
      a = @a
      b = other.to_a
      r = Array.new(16, 0.0)
      4.times do |c|
        4.times do |row|
          r[c * 4 + row] = (0..3).sum { |k| a[k * 4 + row] * b[c * 4 + k] }
        end
      end
      Transformation.new(r)
    end

    # Afin dönüşümün tersi.
    def inverse
      a = @a
      m = [[a[0], a[4], a[8]], [a[1], a[5], a[9]], [a[2], a[6], a[10]]]
      det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
            m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
            m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
      inv = Array.new(3) { Array.new(3, 0.0) }
      3.times do |i|
        3.times do |j|
          r = [0, 1, 2] - [j]
          c = [0, 1, 2] - [i]
          minor = m[r[0]][c[0]] * m[r[1]][c[1]] - m[r[0]][c[1]] * m[r[1]][c[0]]
          inv[i][j] = ((i + j).even? ? 1 : -1) * minor / det
        end
      end
      t = [a[12], a[13], a[14]]
      it = (0..2).map { |i| -(0..2).sum { |k| inv[i][k] * t[k] } }
      Transformation.new([inv[0][0], inv[1][0], inv[2][0], 0,
                          inv[0][1], inv[1][1], inv[2][1], 0,
                          inv[0][2], inv[1][2], inv[2][2], 0,
                          it[0], it[1], it[2], 1].map(&:to_f))
    end
  end
end

# Sahte UI: zamanlayıcı hemen çalışır; klasör seçme penceresi DEMO_KLASOR, dosya penceresi DEMO_DOSYA ortam değişkenini döndürür.
module UI
  def self.start_timer(_sec, _repeat = false)
    yield
    0
  end

  def self.select_directory(**_opts)
    ENV['DEMO_KLASOR']
  end

  def self.openpanel(*_args)
    ENV['DEMO_DOSYA'] # dosya penceresi: testte seçilecek dosya
  end
end unless defined?(UI)
