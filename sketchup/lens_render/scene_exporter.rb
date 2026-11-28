# frozen_string_literal: true
#
# Lens - SketchUp sahnesini görüntüleyici protokolüne çevirir.
#
# SketchUp'ın yapısı olduğu gibi korunur:
#   * "def"  = bir bileşen tanımı (veya grup tanımı, ya da modelin kökü).
#              Kendi yüzeyleri (üçgen ağları) ve alt örnek listesi vardır.
#   * "inst" = bir tanımın yerleştirilmiş örneği (grup / bileşen), 4x4 matrisli.
# Böylece aynı bileşenin 500 kopyası tek bir geometri olarak gider, bir örnek
# taşındığında yalnızca 16 sayılık matrisi gönderilir.
#
# Birimler: SketchUp içte inç kullanır; protokol metre kullanır.
# Eksenler: SketchUp gibi Z yukarı.

module LensRender
  module SceneExporter
    INCH = 0.0254
    ROOT_ID = 'root'

    module_function

    def def_id(defn)
      defn.nil? ? ROOT_ID : "d#{defn.entityID}"
    end

    def inst_id(inst)
      "i#{inst.entityID}"
    end

    def mat_id(mat)
      mat.nil? ? nil : "m#{mat.entityID}"
    end

    # entities.parent -> Sketchup::Model ise kök, değilse tanım.
    def owner_id(entities)
      parent = entities.parent
      parent.is_a?(Sketchup::ComponentDefinition) ? def_id(parent) : ROOT_ID
    end

    # Ruby dizisi olarak 16 sayı (sütun öncelikli), öteleme metreye çevrilmiş.
    def matrix(tr)
      a = tr.to_a.map(&:to_f)
      a[12] *= INCH
      a[13] *= INCH
      a[14] *= INCH
      a.map { |v| v.round(6) }
    end

    def visible?(entity)
      return false if entity.respond_to?(:hidden?) && entity.hidden?
      layer = entity.respond_to?(:layer) ? entity.layer : nil
      return false if layer && layer.respond_to?(:visible?) && !layer.visible?
      true
    end

    def instance?(entity)
      entity.is_a?(Sketchup::Group) || entity.is_a?(Sketchup::ComponentInstance)
    end

    # Önbellek anahtarı: bir örneğin "yapısal" durumu (tanım + malzeme + görünürlük).
    # Yalnızca matris değiştiyse hafif "xf" mesajı, diğer durumlarda üst tanım
    # yeniden gönderilir.
    def instance_signature(inst)
      [def_id(inst.definition), mat_id(inst.material), visible?(inst)]
    end

    def material_message(mat)
      c = mat.color
      msg = {
        t: 'mat',
        id: mat_id(mat),
        name: mat.respond_to?(:display_name) ? mat.display_name : mat.name,
        c: [c.red, c.green, c.blue],
        a: mat.respond_to?(:alpha) ? mat.alpha.to_f.round(3) : 1.0
      }
      msg[:tex] = true if mat.respond_to?(:texture) && mat.texture
      msg
    end

    # Bir tanımın (ya da kökün) içeriğini mesaja çevirir.
    # cache: { inst_id => [matris, imza, örnek] } ; gözlemciler değişimi bununla ayırt eder.
    # Dönen: [mesaj, alt tanımlar listesi, üçgen sayısı]
    def export_definition(entities, id, cache = nil)
      by_mat = {}
      children = []
      child_defs = []
      tris = 0

      entities.each do |e|
        if e.is_a?(Sketchup::Face)
          next unless visible?(e)
          tris += add_face(e, by_mat)
        elsif instance?(e)
          defn = e.definition
          next if defn.nil? || (defn.respond_to?(:image?) && defn.image?)
          m = matrix(e.transformation)
          cache[inst_id(e)] = [m, instance_signature(e), e] if cache
          next unless visible?(e)
          child = { id: inst_id(e), def: def_id(defn), m: m }
          mid = mat_id(e.material)
          child[:mat] = mid if mid
          children << child
          child_defs << defn
        end
      end

      meshes = by_mat.map do |mid, b|
        h = { p: b[:p], n: b[:n], i: b[:i] }
        h[:mat] = mid if mid
        h
      end
      [{ t: 'def', id: id, meshes: meshes, children: children }, child_defs, tris]
    end

    # Yüzeyi üçgenler. Yüzey düzlemsel olduğu için tek normal yeterli.
    def add_face(face, by_mat)
      mat = face.material || face.back_material
      mid = mat_id(mat)
      b = (by_mat[mid] ||= { p: [], n: [], i: [] })
      mesh = face.mesh(0)
      base = b[:p].length / 3
      nrm = face.normal
      nx = nrm.x.to_f.round(4)
      ny = nrm.y.to_f.round(4)
      nz = nrm.z.to_f.round(4)
      pts = mesh.points
      pts.each do |pt|
        b[:p] << (pt.x.to_f * INCH).round(5) << (pt.y.to_f * INCH).round(5) << (pt.z.to_f * INCH).round(5)
        b[:n] << nx << ny << nz
      end
      count = 0
      mesh.polygons.each do |poly|
        next if poly.length < 3
        a = poly[0].abs - 1
        (1...(poly.length - 1)).each do |k|
          b[:i] << (base + a) << (base + poly[k].abs - 1) << (base + poly[k + 1].abs - 1)
          count += 1
        end
      end
      count
    end

    # SketchUp kamerası -> protokol.
    def camera_message(view)
      cam = view.camera
      {
        t: 'cam',
        eye: point_m(cam.eye),
        target: point_m(cam.target),
        up: [cam.up.x.to_f.round(5), cam.up.y.to_f.round(5), cam.up.z.to_f.round(5)],
        fov: cam.fov.to_f.round(3),
        persp: cam.perspective?
      }
    end

    def point_m(pt)
      [(pt.x.to_f * INCH).round(5), (pt.y.to_f * INCH).round(5), (pt.z.to_f * INCH).round(5)]
    end
  end
end
