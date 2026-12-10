# frozen_string_literal: true

require 'json'
require 'uri'

module LensRender
  # Çevre (1.3.0, Özcan 09.12 "yollar ve 3b binalar", OpenStreetMap). Görüntüleyici çevredeki yolları, kaldırımları,
  # yeşil alanları ve binaları OpenStreetMap'ten (Overpass) indirip sade veriye çevirir ve çizer. Varsayılan olarak
  # yalnız Lens'te durur (KURAL 07.12): veri .skp içinde gizli not (model özniteliği "lens_cevre", JSON) olarak
  # saklanır, SketchUp çizimine girmez. "SketchUp'a gönder" görünen katmanları tek işlemle gerçek gruplara çevirir.
  # Görüntüleyici Overpass'a kendisi çıkamazsa (ağ, güvenlik) indirme buradan, SketchUp'ın Http isteğiyle yapılır.
  module CevreIslem
    CD = 'LensRender'
    CEVRE_MAX = 8 * 1024 * 1024
    OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'].freeze
    # SketchUp'a gönderilen katmanların malzemeleri (görüntüleyicideki renklerle aynı).
    CEVRE_RENK = {
      'bina' => ['Lens çevre bina', [237, 236, 232]], 'asfalt' => ['Lens çevre asfalt', [51, 52, 55]],
      'kaldirim' => ['Lens çevre kaldırım', [168, 166, 158]], 'yaya' => ['Lens çevre yaya yolu', [189, 181, 168]],
      'yaya_alan' => ['Lens çevre yaya yolu', [189, 181, 168]], 'cizgi' => ['Lens çevre yol çizgisi', [237, 237, 230]],
      'yesil' => ['Lens çevre yeşil', [97, 133, 74]], 'su' => ['Lens çevre su', [69, 115, 143]], 'kum' => ['Lens çevre kum', [219, 201, 158]]
    }.freeze
    CEVRE_AD = { 'asfalt' => 'Yollar', 'kaldirim' => 'Kaldırımlar', 'yaya' => 'Yaya yolları', 'yaya_alan' => 'Yaya alanları',
                 'cizgi' => 'Yol çizgileri', 'yesil' => 'Yeşil alanlar', 'su' => 'Su', 'kum' => 'Kumsal' }.freeze

    def cevre_json
      return nil unless @model
      v = @model.get_attribute(CD, 'lens_cevre')
      v.is_a?(String) && !v.empty? ? v : nil
    end

    def send_cevre(client)
      @cevre_son = cevre_json
      @server.send_text(client, %({"t":"cevre","veri":#{@cevre_son || 'null'}}))
    end

    def cevre_digerlerine(client, json)
      @server.websocket_clients.each { |c| @server.send_text(c, %({"t":"cevre","veri":#{json || 'null'}})) unless c.equal?(client) }
    end

    def cevre_gecerli?(v)
      v.is_a?(Hash) && v['lat'].is_a?(Numeric) && v['lon'].is_a?(Numeric) && %w[b y a].all? { |k| v[k].is_a?(Array) }
    end

    # İndirilen çevre: tek işlem (Ctrl+Z kaldırır), diğer açık görüntüleyicilere de gider.
    def cevre_kaydet(client, veri)
      return send_to(client, t: 'cevre_sonuc', is: 'kaydet', ok: false, neden: 'model') unless @model
      return send_to(client, t: 'cevre_sonuc', is: 'kaydet', ok: false, neden: 'veri') unless cevre_gecerli?(veri)
      json = JSON.generate(veri)
      return send_to(client, t: 'cevre_sonuc', is: 'kaydet', ok: false, neden: 'buyuk') if json.bytesize > CEVRE_MAX
      @model.start_operation('Lens çevre', true)
      @model.set_attribute(CD, 'lens_cevre', json)
      @model.commit_operation
      @cevre_son = json
      cevre_digerlerine(client, json)
      send_to(client, t: 'cevre_sonuc', is: 'kaydet', ok: true)
    rescue StandardError => e
      @model.abort_operation if @model.respond_to?(:abort_operation)
      log("Lens çevresi kaydedilemedi: #{e.message}")
      send_to(client, t: 'cevre_sonuc', is: 'kaydet', ok: false, neden: 'hata')
    end

    def cevre_sil(client)
      return send_to(client, t: 'cevre_sonuc', is: 'sil', ok: false) unless @model && cevre_json
      @model.start_operation('Lens çevre sil', true)
      cevre_ozniteligi_sil
      @model.commit_operation
      @cevre_son = nil
      @server.websocket_clients.each { |c| @server.send_text(c, '{"t":"cevre","veri":null}') }
      send_to(client, t: 'cevre_sonuc', is: 'sil', ok: true)
    rescue StandardError => e
      @model.abort_operation if @model.respond_to?(:abort_operation)
      log("Lens çevresi silinemedi: #{e.message}")
      send_to(client, t: 'cevre_sonuc', is: 'sil', ok: false)
    end

    def cevre_ozniteligi_sil
      d = @model.attribute_dictionary(CD) if @model.respond_to?(:attribute_dictionary)
      if d.respond_to?(:delete_key) then d.delete_key('lens_cevre')
      else @model.set_attribute(CD, 'lens_cevre', '')
      end
    end

    # Geri al / yinele: not değiştiyse görüntüleyicilere yeniden gider.
    def cevre_geri_al
      return unless @model
      yeni = cevre_json
      return if yeni == @cevre_son
      @cevre_son = yeni
      @server.broadcast(%({"t":"cevre","veri":#{yeni || 'null'}}))
    end

    # ---------------------------------------------------------------- indirme (yedek yol)
    def cevre_indir(client, msg)
      sorgu = msg['sorgu'].to_s
      unless defined?(Sketchup::Http::Request) && !sorgu.empty? && sorgu.bytesize < 4096 && sorgu.start_with?('[out:json]')
        return send_to(client, t: 'cevre_ham', ok: false, neden: 'http')
      end
      cevre_http(client, OVERPASS.dup, sorgu)
    end

    def cevre_http(client, adresler, sorgu)
      adres = adresler.shift
      req = Sketchup::Http::Request.new(adres, Sketchup::Http::POST)
      req.headers = { 'Content-Type' => 'application/x-www-form-urlencoded' }
      req.body = "data=#{URI.encode_www_form_component(sorgu)}"
      @cevre_istek = req # istek bitene kadar çöpe gitmesin
      req.start do |_r, res|
        govde = res.body.to_s.dup.force_encoding('UTF-8').strip
        if res.status_code.to_i == 200 && govde.start_with?('{') && govde.end_with?('}') && govde.valid_encoding?
          @cevre_istek = nil
          @server.send_text(client, %({"t":"cevre_ham","ok":true,"veri":#{govde}}))
        elsif adresler.any?
          cevre_http(client, adresler, sorgu)
        else
          @cevre_istek = nil
          send_to(client, t: 'cevre_ham', ok: false, neden: res.status_code.to_i)
        end
      end
    rescue StandardError => e
      log("Çevre indirilemedi: #{e.message}")
      send_to(client, t: 'cevre_ham', ok: false, neden: 'hata')
    end

    # ---------------------------------------------------------------- SketchUp'a gönder
    # Görüntüleyici görünen katmanları model ekseninde çokgen olarak yollar (geo: { oz, bina: [[h, dış, iç...]],
    # yuzey: { ad: { z, parca: [[çokgen...]] } } }, metre). Hepsi "Lens · Çevre (OpenStreetMap)" grubunda: her bina
    # ayrı grup (komşu duvarlar birbirine yapışmasın), her yol ayrı grup; Lens'teki not silinir. Tek Ctrl+Z.
    def cevre_gonder(client, msg)
      geo = msg['geo']
      return send_to(client, t: 'cevre_sonuc', is: 'gonder', ok: false, n: 0) unless @model && geo.is_a?(Hash)
      binalar = Array(geo['bina'])
      yuzey = geo['yuzey'].is_a?(Hash) ? geo['yuzey'] : {}
      return send_to(client, t: 'cevre_sonuc', is: 'gonder', ok: true, n: 0) if binalar.empty? && yuzey.empty?
      n = 0
      @model.start_operation("Lens çevresini SketchUp'a gönder", true)
      begin
        kok = @model.entities.add_group
        kok.name = 'Lens · Çevre (OpenStreetMap)' if kok.respond_to?(:name=)
        kok.set_attribute(CD, 'cevre', true)
        unless binalar.empty?
          g = kok.entities.add_group
          g.name = 'Binalar' if g.respond_to?(:name=)
          m = cevre_malzemesi('bina')
          oz = geo['oz'].is_a?(Numeric) ? geo['oz'].to_f : 0.0
          bm = Array(geo['bm'])
          duvarlar = {}
          binalar.each_with_index do |b, i|
            d = bm[i]
            duvar = d.is_a?(Hash) ? (duvarlar[JSON.generate(d)] ||= [cevre_duvar_malzemesi(d)])[0] : nil
            n += 1 if cevre_bina(g.entities, b, m, oz, duvar)
          end
        end
        yuzey.each do |ad, y|
          next unless y.is_a?(Hash) && CEVRE_RENK.key?(ad)
          z = y['z'].to_f
          m = cevre_malzemesi(ad)
          g = kok.entities.add_group
          g.name = CEVRE_AD[ad] || ad if g.respond_to?(:name=)
          Array(y['parca']).each do |parca|
            cokgenler = Array(parca).select { |c| c.is_a?(Array) && c.length >= 6 }
            next if cokgenler.empty?
            pg = cokgenler.length > 1 || ad != 'cizgi' ? g.entities.add_group : g
            cokgenler.each { |c| n += 1 if cevre_yuz(pg.entities, cevre_noktalar(c, z), m) }
            cevre_ic_kenarlari_yumusat(pg.entities)
          end
        end
        cevre_ozniteligi_sil
        @cevre_son = nil
        @model.commit_operation
      rescue StandardError => e
        @model.abort_operation if @model.respond_to?(:abort_operation)
        log("Lens çevresi SketchUp'a gönderilemedi: #{e.message}")
        return send_to(client, t: 'cevre_sonuc', is: 'gonder', ok: false, n: 0)
      end
      @server.broadcast('{"t":"cevre","veri":null}')
      send_to(client, t: 'cevre_sonuc', is: 'gonder', ok: true, n: n)
    end

    def cevre_malzemesi(ad)
      isim, renk = CEVRE_RENK[ad]
      m = malzeme_adla(isim)
      return m if m
      m = @model.materials.add(isim)
      m.color = Sketchup::Color.new(*renk)
      m
    end

    def cevre_noktalar(duz, z)
      out = []
      i = 0
      while i + 1 < duz.length
        out << [duz[i].to_f / SceneExporter::INCH, duz[i + 1].to_f / SceneExporter::INCH, z / SceneExporter::INCH]
        i += 2
      end
      out
    end

    def cevre_yuz(ents, pts, m)
      return nil if pts.length < 3
      f = ents.add_face(*pts)
      return nil unless f
      f.reverse! if f.respond_to?(:reverse!) && f.normal.z < -0.5 # yatay yüz yukarı baksın (SketchUp z=0'da çevirir)
      f.material = m
      f
    rescue ArgumentError
      nil # düz değil ya da çok küçük
    end

    # Bina: çatı (avlular delik) + dış ve iç halkanın duvarları. Kendi grubunda.
    # Duvar malzemesi (1.3.3): Cephe görünümünün rengi, ya da çevre binasına Lens'te verilen boya (kütüphane
    # malzemesi, model malzemesi, cephe deseni). Bulunamazsa nil (bina rengi).
    def cevre_duvar_malzemesi(d)
      if d['renk'].is_a?(Array) && d['renk'].length == 3
        r = d['renk'].map { |v| [[v.to_i, 0].max, 255].min }
        isim = format('Lens çevre cephe %02X%02X%02X', *r)
        m = malzeme_adla(isim)
        return m if m
        m = @model.materials.add(isim)
        m.color = Sketchup::Color.new(*r)
        m
      elsif d['lib'].is_a?(String)
        oge = katalog_oge(d['lib'])
        renk = oge && harita(oge, 'Color')
        oge && oge['tur'] == 'malzeme' && renk && File.file?(renk) ? kutup_malzemesi(oge) : nil
      elsif d['mat'].is_a?(String)
        malzeme_bul(d['mat'])
      elsif d['uret'].is_a?(Hash) && respond_to?(:uretilen_malzeme, true)
        uretilen_malzeme(d['uret'])
      end
    rescue StandardError => e
      log("çevre duvar malzemesi: #{e.message}")
      nil
    end

    def cevre_bina(ents, b, m, oz = 0.0, duvar = nil)
      return false unless b.is_a?(Array) && b[0].is_a?(Numeric) && b[1].is_a?(Array)
      h = b[0].to_f
      g = ents.add_group
      e = g.entities
      halkalar = b[1..].select { |r| r.is_a?(Array) && r.length >= 6 }.map { |r| cevre_noktalar(r, h + oz) }
      return false if halkalar.empty?
      cati = cevre_yuz(e, halkalar[0], m)
      return false unless cati
      halkalar[1..].each { |r| d = cevre_yuz(e, r, m); d&.erase! }
      taban = h / SceneExporter::INCH
      # Duvarlar: dış halka saat yönü tersine, avlular tersine; nokta sırası (alt a, alt b, üst b, üst a) yüzü dışa çevirir.
      halkalar.each do |r|
        r.each_with_index do |a, i|
          b2 = r[(i + 1) % r.length]
          next if (a[0] - b2[0]).abs + (a[1] - b2[1]).abs < 0.05 / SceneExporter::INCH
          cevre_yuz(e, [[a[0], a[1], a[2] - taban], [b2[0], b2[1], b2[2] - taban], b2, a], duvar || m)
        end
      end
      true
    end

    # Aynı düzlemdeki şerit parçaları arasındaki çizgiler görünmesin.
    def cevre_ic_kenarlari_yumusat(ents)
      ents.grep(Sketchup::Edge).each do |ed|
        next unless ed.faces.length == 2
        ed.soft = true
        ed.smooth = true
      end
    end
  end
end
