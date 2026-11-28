# frozen_string_literal: true
#
# SketchUp olmadan test için en küçük sahte SketchUp Ruby API'si.
# Yalnızca Lens'in kullandığı yöntemleri taklit eder.

module Sketchup
  class EntitiesObserver; end
  class DefinitionsObserver; end
  class MaterialsObserver; end
  class ViewObserver; end
  class LayersObserver; end
  class ModelObserver; end
  class AppObserver; end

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
  end

  class Layer < Entity
    attr_accessor :visible

    def initialize
      super
      @visible = true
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

    def texture
      nil
    end
  end

  class Drawingelement < Entity
    attr_accessor :material, :hidden, :layer, :parent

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
  end

  class Face < Drawingelement
    attr_accessor :back_material

    def initialize(points)
      super()
      @points = points.map { |p| Geom::Point3d.new(*p) }
    end

    def mesh(_flags = 0)
      PolygonMesh.new(@points)
    end

    def normal
      a, b, c = @points
      u = [b.x - a.x, b.y - a.y, b.z - a.z]
      v = [c.x - a.x, c.y - a.y, c.z - a.z]
      n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      l = Math.sqrt(n.sum { |x| x * x })
      Geom::Vector3d.new(*n.map { |x| x / l })
    end
  end

  class ComponentInstance < Drawingelement
    attr_accessor :definition, :transformation

    def initialize(definition, transformation)
      super()
      @definition = definition
      @transformation = transformation
    end
  end

  class Group < ComponentInstance; end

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

    def add_instance(defn, tr)
      add(ComponentInstance.new(defn, tr))
    end

    def add_group_of(defn, tr)
      add(Group.new(defn, tr))
    end

    def modified(e)
      notify(:onElementModified, self, e)
    end

    def remove(e)
      @items.delete(e)
      e.erase!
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

    def add(name, rgb, alpha = 1.0)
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
  end

  class Camera
    attr_accessor :eye, :target, :up, :fov

    def initialize(eye, target, up, fov = 35.0)
      @eye = Geom::Point3d.new(*eye)
      @target = Geom::Point3d.new(*target)
      @up = Geom::Vector3d.new(*up)
      @fov = fov
    end

    def perspective?
      true
    end
  end

  class View
    include Observable
    attr_accessor :camera

    def initialize
      @camera = Camera.new([400, -500, 300], [0, 0, 20], [0, 0, 1])
    end

    def changed
      notify(:onViewChanged, self)
    end
  end

  class Model
    include Observable
    attr_reader :entities, :definitions, :materials, :layers, :active_view, :title

    def initialize(title)
      @title = title
      @entities = Entities.new(self)
      @definitions = Definitions.new
      @materials = Materials.new
      @layers = Layers.new
      @active_view = View.new
    end
  end
end

module Geom
  class Point3d
    attr_reader :x, :y, :z

    def initialize(x, y, z)
      @x = x.to_f
      @y = y.to_f
      @z = z.to_f
    end
  end

  class Vector3d < Point3d; end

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
  end
end
