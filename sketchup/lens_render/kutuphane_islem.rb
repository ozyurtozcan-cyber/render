# frozen_string_literal: true
#
# Lens - Kütüphane işlemleri (v1 Adım 3-5): Nesne, Aydınlatma, Cephe kaplama.
#
# Görüntüleyici nesneyi kendisi üretir (lens/viewer/nesne_uret.js: alçak çokgen ağaç, insan, araç, armatür...)
# ve üçgenlerini bir kez gönderir. Burada SketchUp bileşeni olur ("Lens · Çınar", lib özniteliğiyle); sonraki
# yerleştirmeler aynı tanımın kopyasıdır. Böylece model başka bilgisayarda da aynı görünür, SketchUp'ta taşınır,
# kopyalanır, silinir ve her yerleştirme tek işlemdir (Ctrl+Z).
#
# Çizgi boyunca / Alan doldur ile takımlar (Kalabalık, Aile, Kafe masası...) tek grup olur: taşınınca birlikte
# taşınır, patlatılırsa tek tek düzenlenir. Takıma sağ tıkla kişi eklemek grubun içini yeniden yazar.
#
# Işıklar da bileşendir: tanımda (ve gerekirse örnekte) "isik" özniteliği {tip, k, guc, aci}. Görüntüleyici
# bunu okuyup gece ışık yakar (scene_exporter çocuk kaydına ekler).
#
# Cephe: 1 Mantolama (yüzü 5 cm dışarı iter, pencere dönüşleri 1 cm), 2 Sıva ve 4 Kaplama (boyama; Lens'in
# ürettiği desenler Kütüphane\Cephe'ye png olarak yazılır), 3 Bölme (yüzü çizgiyle böler).

require 'json'
require 'base64'
require 'digest'

module LensRender
  module KutuphaneIslem
    D = SceneExporter::LENS_DICT
    MAX_NOKTA = 60_000      # bir tanımın en çok nokta sayısı (ilk paket ~1500 üçgen; güvenlik sınırı)
    MAX_YER = 5000          # bir yerleştirmede en çok kopya
    MAX_PNG = 8 * 1024 * 1024
    MEVSIMLER = %w[yaz sonbahar kis].freeze
    # Sonbahar: yaprak rengine göre sarı/turuncu/kızıl; kış: kuru gri-kahve (yapraksız görünüm yerine, KARAR 06.12).
    SONBAHAR = [[214, 142, 48], [196, 98, 38], [226, 178, 64]].freeze
    KIS = [148, 136, 118].freeze
    MANTOLAMA_M = 0.05
    DONUS_M = 0.01
    KAT_YUKSEKLIK_M = 2.7 # tavan bulunamazsa ışık zeminden bu kadar yukarı

    def inch(m)
      m.to_f / SceneExporter::INCH
    end

    def lib_tanimi(id)
      @model.definitions.each { |d| return d if d.get_attribute(D, 'lib') == id }
      nil
    end

    # Parça malzemesi: aynı "ad" tüm nesnelerde aynı malzeme ("Lens yaprak" gibi).
    def parca_malzemesi(p)
      ad = p['ad'].to_s[0, 40]
      return nil if ad.empty?
      @model.materials.each { |m| return m if m.get_attribute(D, 'parca') == ad }
      renk = Array(p['renk']).first(3).map { |v| v.to_i.clamp(0, 255) }
      renk = [200, 200, 200] unless renk.length == 3
      m = @model.materials.add("Lens #{ad}")
      m.color = Sketchup::Color.new(*renk)
      a = p['saydam']
      m.alpha = a.to_f.clamp(0.05, 1.0) if a.is_a?(Numeric) && a < 1
      m.set_attribute(D, 'parca', ad)
      m.set_attribute(D, 'lib', "parca/#{ad}")
      m.set_attribute(D, 'isik', true) if p['isik']
      if p['mevsim']
        m.set_attribute(D, 'mevsim', true)
        m.set_attribute(D, 'renk_yaz', renk)
        mevsim_rengi(m, mevsim)
      end
      m
    end

    # Tanım yoksa görüntüleyicinin gönderdiği üçgenlerden kurulur.
    def nesne_tanimi(id, tanim)
      d = lib_tanimi(id)
      if d
        # Eski Lens'in kurduğu armatürde ışık bilgisi yoksa eklenir.
        isik = tanim.is_a?(Hash) ? isik_temiz(tanim['isik']) : nil
        d.set_attribute(D, 'isik', JSON.generate(isik)) if isik && !d.get_attribute(D, 'isik')
        return d
      end
      return nil unless tanim.is_a?(Hash) && tanim['parcalar'].is_a?(Array)
      ad = tanim['ad'].to_s.strip
      ad = id.split('/').last if ad.empty?
      defn = @model.definitions.add("Lens · #{ad[0, 60]}")
      bayrak = Geom::PolygonMesh::AUTO_SOFTEN | Geom::PolygonMesh::SMOOTH_SOFT_EDGES
      tanim['parcalar'].each do |p|
        next unless p.is_a?(Hash) && p['p'].is_a?(Array) && p['i'].is_a?(Array)
        pts = p['p']
        idx = p['i']
        next if pts.length > MAX_NOKTA * 3 || pts.length < 9 || idx.length < 3
        mesh = Geom::PolygonMesh.new(pts.length / 3, idx.length / 3)
        harita = pts.each_slice(3).map { |x, y, z| mesh.add_point(Geom::Point3d.new(inch(x), inch(y), inch(z))) }
        idx.each_slice(3) do |a, b, c|
          ia = harita[a.to_i]
          ib = harita[b.to_i]
          ic = harita[c.to_i]
          next unless ia && ib && ic && ia != ib && ib != ic && ia != ic
          begin
            mesh.add_polygon(ia, ib, ic)
          rescue StandardError
            nil
          end
        end
        defn.entities.add_faces_from_mesh(mesh, bayrak, parca_malzemesi(p))
      end
      defn.set_attribute(D, 'lib', id)
      isik = isik_temiz(tanim['isik'])
      defn.set_attribute(D, 'isik', JSON.generate(isik)) if isik
      defn
    end

    def isik_temiz(h)
      return nil unless h.is_a?(Hash)
      tip = h['tip'].to_s
      return nil unless %w[spot nokta serit panel].include?(tip)
      out = { 'tip' => tip }
      out['k'] = h['k'].to_f.clamp(1500.0, 10_000.0).round if h['k'].is_a?(Numeric)
      out['guc'] = h['guc'].to_f.clamp(0.0, 10.0).round(3) if h['guc'].is_a?(Numeric)
      out['aci'] = h['aci'].to_f.clamp(5.0, 170.0).round(1) if h['aci'].is_a?(Numeric)
      out
    end

    # Z çevresinde döndürme (derece), eşit ölçek, öteleme (metre) -> SketchUp dönüşümü (inç).
    def yer_matrisi(x, y, z, aci = 0, olcek = 1)
      s = olcek.to_f
      s = 1.0 unless s.positive? && s < 100
      r = aci.to_f * Math::PI / 180
      c = Math.cos(r) * s
      n = Math.sin(r) * s
      Geom::Transformation.new([c, n, 0, 0, -n, c, 0, 0, 0, 0, s, 0, inch(x), inch(y), inch(z), 1].map(&:to_f))
    end

    # Işının çarptığı nokta ve görülen tarafa bakan dünya normali (metre değil, inç nokta).
    def isin_noktasi(ray)
      return nil unless @model && ray.is_a?(Hash) && ray['o'].is_a?(Array) && ray['d'].is_a?(Array)
      o = Geom::Point3d.new(*ray['o'].first(3).map { |v| inch(v) })
      d = Geom::Vector3d.new(*ray['d'].first(3).map(&:to_f))
      hit = @model.raytest([o, d], true)
      return nil unless hit
      path = hit[1] || []
      ent = path.last
      face = ent.is_a?(Sketchup::Face) ? ent : (ent.is_a?(Sketchup::Edge) ? ent.faces.first : nil)
      n = Geom::Vector3d.new(0, 0, 1)
      if face
        tr = path.select { |e| SceneExporter.instance?(e) }.reduce(Geom::Transformation.new) { |t, i| t * i.transformation }
        n = face.normal.transform(tr).normalize
        n = Geom::Vector3d.new(-n.x, -n.y, -n.z) if n.dot(d).positive?
      end
      [hit[0], n]
    rescue StandardError => e
      log("ışın noktası bulunamadı: #{e.message}")
      nil
    end

    # Armatür nereye asılır: tavan (aşağı bakan yüz; zemine tıklanırsa yukarıdaki tavan), duvar (dışa bakar).
    def montaj_matrisi(y)
      hit = isin_noktasi(y['ray'])
      return nil unless hit
      pt, n = hit
      aci = y['a'].to_f
      case y['montaj']
      when 'tavan'
        unless n.z < -0.5
          bas = Geom::Point3d.new(pt.x, pt.y, pt.z + inch(0.02))
          ust = @model.raytest([bas, Geom::Vector3d.new(0, 0, 1)], true)
          pt = if ust && (ust[0].z - pt.z) < inch(12)
                 ust[0]
               else
                 Geom::Point3d.new(pt.x, pt.y, pt.z + inch(KAT_YUKSEKLIK_M))
               end
        end
      when 'duvar'
        aci = Math.atan2(-n.x, n.y) * 180 / Math::PI if n.z.abs < 0.7
      end
      yer_matrisi(pt.x * SceneExporter::INCH, pt.y * SceneExporter::INCH, pt.z * SceneExporter::INCH, aci, y['s'] || 1)
    end

    def lens_grubu(anahtar)
      return nil unless anahtar.is_a?(String) && !anahtar.empty?
      @model.entities.each do |e|
        return e if e.is_a?(Sketchup::Group) && e.valid? && e.get_attribute(D, 'anahtar') == anahtar
      end
      nil
    end

    # msg: tanimlar {id => {ad, parcalar, isik}}, yerler [{id, p:[x,y,z], a, s, ray?, montaj?, isik?}],
    # grup {ad, takim, anahtar, merkez:[x,y,z]} (çizgi/alan/takım; yoksa tek tek kök öğelere).
    def nesne_koy(client, msg)
      return lens_nesne_koy(client, msg) if msg['lens'] # yalnız Lens'te (1.2.3)
      return send_to(client, t: 'nesne_sonuc', ok: false, neden: 'model') unless @model
      tanimlar = msg['tanimlar'].is_a?(Hash) ? msg['tanimlar'] : {}
      yerler = Array(msg['yerler']).select { |y| y.is_a?(Hash) && y['id'].is_a?(String) }.first(MAX_YER)
      grup = msg['grup'].is_a?(Hash) ? msg['grup'] : nil
      eski = grup && lens_grubu(grup['anahtar'])
      return send_to(client, t: 'nesne_sonuc', ok: false, neden: 'bos') if yerler.empty? && !eski
      @model.start_operation(grup ? "Lens #{grup['ad'] || 'takım'}" : 'Lens nesne', true)
      n = 0
      begin
        hedef = @model.entities
        mx = my = mz = 0.0
        if grup
          mx, my, mz = Array(grup['merkez']).first(3).map(&:to_f)
          mx ||= 0.0
          my ||= 0.0
          mz ||= 0.0
          if eski && yerler.empty?
            eski.erase!
            @model.commit_operation
            return send_to(client, t: 'nesne_sonuc', ok: true, n: 0, anahtar: grup['anahtar'])
          end
          g = eski || @model.entities.add_group
          if eski
            g.entities.clear!
          else
            g.name = "Lens · #{grup['ad'].to_s[0, 60]}" if g.respond_to?(:name=)
            g.set_attribute(D, 'anahtar', grup['anahtar'].to_s) if grup['anahtar']
            g.set_attribute(D, 'takim', grup['takim'].to_s) if grup['takim']
          end
          g.transformation = yer_matrisi(mx, my, mz) unless eski # SketchUp'ta taşındıysa yeri korunur
          hedef = g.entities
        end
        defs = {}
        yerler.each do |y|
          defn = (defs[y['id']] ||= nesne_tanimi(y['id'], tanimlar[y['id']]))
          next unless defn
          tr = if y['ray']
                 montaj_matrisi(y)
               else
                 x, yy, z = Array(y['p']).first(3).map(&:to_f)
                 yer_matrisi((x || 0) - mx, (yy || 0) - my, (z || 0) - mz, y['a'], y['s'] || 1)
               end
          next unless tr
          tr = Geom::Transformation.translation(-inch(mx), -inch(my), -inch(mz)) * tr if y['ray'] && grup
          inst = hedef.add_instance(defn, tr)
          isik = isik_temiz(y['isik'])
          inst.set_attribute(D, 'isik', JSON.generate(isik)) if isik
          n += 1
        end
        if n.zero?
          @model.abort_operation
          return send_to(client, t: 'nesne_sonuc', ok: false, neden: 'bos')
        end
        @model.commit_operation
      rescue StandardError => e
        @model.abort_operation
        log("nesne yerleştirilemedi: #{e.message}")
        return send_to(client, t: 'nesne_sonuc', ok: false, neden: 'hata')
      end
      send_to(client, t: 'nesne_sonuc', ok: true, n: n, anahtar: grup && grup['anahtar'])
    end

    # ---------------------------------------------------------------- mevsim
    def mevsim
      v = @model&.get_attribute(D, 'mevsim')
      MEVSIMLER.include?(v) ? v : 'yaz'
    end

    def mevsim_rengi(m, v)
      yaz = m.get_attribute(D, 'renk_yaz')
      return unless yaz.is_a?(Array) && yaz.length == 3
      renk = case v
             when 'sonbahar' then SONBAHAR[yaz.sum % SONBAHAR.length]
             when 'kis' then KIS
             else yaz
             end
      m.color = Sketchup::Color.new(*renk)
    end

    def mevsim_ayarla(client, v)
      return unless @model && MEVSIMLER.include?(v)
      degisen = []
      @model.start_operation('Lens mevsim', true)
      @model.set_attribute(D, 'mevsim', v)
      @model.materials.each do |m|
        next unless m.get_attribute(D, 'mevsim')
        mevsim_rengi(m, v)
        degisen << m
      end
      @model.commit_operation
      degisen.each { |m| material_changed(m) }
      broadcast(t: 'mevsim', v: v)
    rescue StandardError => e
      @model.abort_operation
      log("mevsim değişmedi: #{e.message}")
    end

    # ---------------------------------------------------------------- cephe
    # Lens'in ürettiği cephe malzemesi: düz sıva rengi ya da desen (png). Aynı kimlik bir kez eklenir.
    def uretilen_malzeme(u)
      id = u['id'].to_s
      return nil unless id.start_with?('cephe/')
      @model.materials.each { |m| return m if m.get_attribute(D, 'lib') == id }
      m = @model.materials.add(u['ad'].to_s.empty? ? id.split('/').last : u['ad'].to_s[0, 60])
      renk = Array(u['renk']).first(3).map { |v| v.to_i.clamp(0, 255) }
      m.color = Sketchup::Color.new(*renk) if renk.length == 3
      m.set_attribute(D, 'lib', id)
      m.set_attribute(D, 'r', u['r'].to_f.clamp(0.0, 1.0)) if u['r'].is_a?(Numeric)
      cephe_dokusu_yaz(m, u) if u['png']
      m
    end

    # Deseni Kütüphane\Cephe'ye yazar (aynı desen aynı dosya), malzemeye doku olarak verir.
    def cephe_dokusu_yaz(m, u)
      veri = u['png'].to_s.sub(%r{\Adata:image/png;base64,}, '')
      return false if veri.empty? || veri.length > MAX_PNG
      bayt = Base64.strict_decode64(veri)
      klasor = File.join(kutup_dir, self.class::KUTUP_KLASORLER['cephe'])
      FileUtils.mkdir_p(klasor)
      ad = u['id'].to_s.split('/').last.gsub(/[^a-z0-9_-]/i, '_')
      yol = File.join(klasor, "#{ad}_#{Digest::MD5.hexdigest(bayt)[0, 8]}.png")
      File.binwrite(yol, bayt) unless File.file?(yol)
      m.texture = yol
      w = u['w'].to_f
      h = u['h'].to_f
      m.texture.size = [inch(w), inch(h)] if m.texture && w.positive? && h.positive?
      m.set_attribute(D, 'derz', u['derz'].to_f) if u['derz'].is_a?(Numeric)
      m.set_attribute(D, 'panel', [w, h]) if w.positive? && h.positive?
      true
    rescue StandardError => e
      log("cephe dokusu yazılamadı: #{e.message}")
      false
    end

    # Derz değişti: aynı malzemenin deseni yenilenir (tek işlem).
    def cephe_derz(client, msg)
      return send_to(client, t: 'mat_sonuc', ok: true, id: msg['mat'], sessiz: true, lens: true) if kaplama_derz(msg)
      m = malzeme_bul(msg['mat'])
      return unless m && m.get_attribute(D, 'lib').to_s.start_with?('cephe/')
      @model.start_operation('Lens derz', true)
      ok = cephe_dokusu_yaz(m, msg.merge('id' => m.get_attribute(D, 'lib')))
      ok ? @model.commit_operation : @model.abort_operation
      material_changed(m) if ok
      send_to(client, t: 'mat_sonuc', ok: ok, id: SceneExporter.mat_id(m), sessiz: true)
    end

    # 1 Mantolama: yüz görünen tarafa 5 cm itilir; pencere/kapı boşluklarının yan yüzleri (dönüşler) 1 cm.
    # mod 'grup' (Shift): aynı gruptaki aynı düzlemde, aynı yöne bakan yüzler de.
    def cephe_mantola(client, msg)
      hedef = isin_yuzu(msg['ray'])
      return send_to(client, t: 'cephe_sonuc', ok: false, neden: 'bos') unless hedef
      face, arka, = hedef
      yuzler = [face]
      if msg['mod'] == 'grup'
        n = face.normal
        yuzler = face.parent.entities.grep(Sketchup::Face).select do |f|
          f.valid? && f.normal.dot(n) > 0.999 && duzlemde?(face, f.vertices.first.position)
        end
      end
      mat = mantolama_malzemesi
      @model.start_operation('Lens mantolama', true)
      begin
        yuzler.each do |f|
          donusler = f.loops.reject(&:outer?).flat_map { |l| l.edges.flat_map(&:faces) }.uniq - [f]
          donusler.each { |g| g.pushpull(inch(DONUS_M)) if g.valid? }
          f.pushpull(inch(arka ? -MANTOLAMA_M : MANTOLAMA_M)) if f.valid?
          next unless f.valid?
          arka ? f.back_material = mat : f.material = mat
        end
        @model.commit_operation
      rescue StandardError => e
        @model.abort_operation
        log("mantolama yapılamadı: #{e.message}")
        return send_to(client, t: 'cephe_sonuc', ok: false, neden: 'hata')
      end
      send_to(client, t: 'cephe_sonuc', ok: true, is: 'mantolama', n: yuzler.length)
    end

    def duzlemde?(face, v)
      pl = face.plane
      (pl[0] * v.x + pl[1] * v.y + pl[2] * v.z + pl[3]).abs < inch(0.005)
    end

    def mantolama_malzemesi
      @model.materials.each { |m| return m if m.get_attribute(D, 'lib') == 'cephe/lens/mantolama' }
      m = @model.materials.add('Mantolama')
      m.color = Sketchup::Color.new(236, 234, 226)
      m.set_attribute(D, 'lib', 'cephe/lens/mantolama')
      m
    end

    # 3 Bölme: iki tıklama aynı yüzde; çizgi yatay/düşeye yakınsa düzeltilir ve yüzün kenarına kadar uzatılır,
    # böylece yüz iki bölgeye ayrılır (sıvayı renklere ayırmak için).
    def cephe_bol(client, msg)
      h1 = isin_yuzu(msg['ray1'])
      a = isin_noktasi(msg['ray1'])
      b = isin_noktasi(msg['ray2'])
      return send_to(client, t: 'cephe_sonuc', ok: false, neden: 'bos') unless h1 && a && b
      face = h1[0]
      p1 = a[0]
      p2 = b[0]
      dx = p2.x - p1.x
      dy = p2.y - p1.y
      dz = p2.z - p1.z
      yatay = Math.sqrt(dx * dx + dy * dy)
      if dz.abs < yatay * Math.tan(10 * Math::PI / 180)
        p2 = Geom::Point3d.new(p2.x, p2.y, p1.z)
      elsif yatay < dz.abs * Math.tan(10 * Math::PI / 180)
        p2 = Geom::Point3d.new(p1.x, p1.y, p2.z)
      end
      tr = yuz_donusumu(msg['ray1'], face)
      inv = tr.inverse
      l1 = p1.transform(inv)
      l2 = p2.transform(inv)
      uc = yuz_siniri(face, l1, l2)
      return send_to(client, t: 'cephe_sonuc', ok: false, neden: 'kisa') unless uc
      @model.start_operation('Lens bölme', true)
      begin
        face.parent.entities.add_line(uc[0], uc[1])
        @model.commit_operation
      rescue StandardError => e
        @model.abort_operation
        log("bölme çizilemedi: #{e.message}")
        return send_to(client, t: 'cephe_sonuc', ok: false, neden: 'hata')
      end
      send_to(client, t: 'cephe_sonuc', ok: true, is: 'bolme')
    end

    def yuz_donusumu(ray, face)
      o = Geom::Point3d.new(*ray['o'].first(3).map { |v| inch(v) })
      d = Geom::Vector3d.new(*ray['d'].first(3).map(&:to_f))
      hit = @model.raytest([o, d], true)
      path = hit ? hit[1] : []
      return Geom::Transformation.new unless path.include?(face) || path.last.is_a?(Sketchup::Edge)
      path.select { |e| SceneExporter.instance?(e) }.reduce(Geom::Transformation.new) { |t, i| t * i.transformation }
    end

    # Doğrunun yüz kenarlarını kestiği noktalar içinde iki tıklamanın ortasını çevreleyen aralık.
    def yuz_siniri(face, l1, l2)
      d = Geom::Vector3d.new(l2.x - l1.x, l2.y - l1.y, l2.z - l1.z)
      boy2 = d.x * d.x + d.y * d.y + d.z * d.z
      return nil if boy2 < inch(0.01)**2
      ts = []
      face.edges.each do |e|
        a = e.start.position
        b = e.end.position
        q = Geom.intersect_line_line([l1, d], [a, Geom::Vector3d.new(b.x - a.x, b.y - a.y, b.z - a.z)])
        next unless q
        ab = (b.x - a.x)**2 + (b.y - a.y)**2 + (b.z - a.z)**2
        u = ((q.x - a.x) * (b.x - a.x) + (q.y - a.y) * (b.y - a.y) + (q.z - a.z) * (b.z - a.z)) / ab
        next if u < -1e-6 || u > 1 + 1e-6
        ts << ((q.x - l1.x) * d.x + (q.y - l1.y) * d.y + (q.z - l1.z) * d.z) / boy2
      end
      alt = ts.select { |t| t <= 0.5 }.max || 0.0
      ust = ts.select { |t| t >= 0.5 }.min || 1.0
      nokta = ->(t) { Geom::Point3d.new(l1.x + d.x * t, l1.y + d.y * t, l1.z + d.z * t) }
      [nokta.(alt), nokta.(ust)]
    end
  end
end
