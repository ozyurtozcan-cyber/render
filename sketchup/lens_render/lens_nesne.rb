# frozen_string_literal: true

require 'json'

module LensRender
  # Yalnız Lens'te nesneler (1.2.3, Özcan 07.12 "Lens'te yaptığımız düzenlemeler varsayılan çizime gitmesin, gitmesi
  # bir seçenek olsun"). Kütüphane > Nesne / Aydınlatma ile konan nesneler SketchUp modeline bileşen olarak
  # eklenmez; yerleri .skp içinde gizli bir not (model özniteliği "lens_nesneler", JSON) olarak durur ve
  # görüntüleyici onları kendisi çizer. "SketchUp'a gönder" hepsini tek işlemle gerçek bileşene çevirir.
  # Tablo: { anahtar => { ad, takim?, ogeler: [{ id, p: [x,y,z] (m), a (derece), s?, isik? }] } }.
  # Her yerleştirme (tek tıklama, çizgi, alan, takım) bir satırdır: Silgi satırı siler, takıma +1 satırı yeniden yazar.
  module LensNesneIslem
    ND = 'LensRender'

    def lens_nesne_tablosu
      return {} unless @model
      @ln_tablo ||= begin
        v = @model.get_attribute(ND, 'lens_nesneler')
        h = v.is_a?(String) && !v.empty? ? JSON.parse(v) : {}
        h.is_a?(Hash) ? h : {}
      rescue StandardError
        {}
      end
    end

    def lens_nesne_tablosu_yaz(h)
      @ln_tablo = h
      @model.set_attribute(ND, 'lens_nesneler', JSON.generate(h))
    end

    def send_lens_nesneler(client)
      send_to(client, t: 'lens_nesneler', tablo: lens_nesne_tablosu)
    end

    # Dönüşümden yer, Z açısı ve ölçek (Lens nesneleri yalnız Z çevresinde döner).
    def yer_bilgisi(tr)
      a = tr.to_a.map(&:to_f)
      s = Math.sqrt(a[0]**2 + a[1]**2 + a[2]**2)
      o = { 'p' => [a[12], a[13], a[14]].map { |v| (v * SceneExporter::INCH).round(3) },
            'a' => (Math.atan2(a[1], a[0]) * 180 / Math::PI).round(1) }
      o['s'] = s.round(3) if (s - 1).abs > 1e-3
      o
    end

    def lens_nesne_koy(client, msg)
      return send_to(client, t: 'nesne_sonuc', ok: false, neden: 'model', lens: true) unless @model
      yerler = Array(msg['yerler']).select { |y| y.is_a?(Hash) && y['id'].is_a?(String) }.first(self.class::MAX_YER)
      grup = msg['grup'].is_a?(Hash) ? msg['grup'] : nil
      tab = lens_nesne_tablosu.dup
      anahtar = grup && grup['anahtar'].is_a?(String) && !grup['anahtar'].empty? ? grup['anahtar'] : nil
      return send_to(client, t: 'nesne_sonuc', ok: false, neden: 'bos', lens: true) if yerler.empty? && !(anahtar && tab.key?(anahtar))
      ogeler = []
      yerler.each do |y|
        o = if y['ray']
              tr = montaj_matrisi(y)
              tr && yer_bilgisi(tr)
            else
              x, yy, z = Array(y['p']).first(3).map(&:to_f)
              h = { 'p' => [x || 0.0, yy || 0.0, z || 0.0].map { |v| v.round(3) }, 'a' => y['a'].to_f.round(1) }
              h['s'] = y['s'].to_f.round(3) if y['s'].is_a?(Numeric) && (y['s'].to_f - 1).abs > 1e-3
              h
            end
        next unless o
        o = { 'id' => y['id'].to_s[0, 120] }.merge(o)
        isik = isik_temiz(y['isik'])
        o['isik'] = isik if isik
        ogeler << o
      end
      return send_to(client, t: 'nesne_sonuc', ok: false, neden: 'bos', lens: true) if ogeler.empty? && !anahtar
      unless anahtar
        sayac = @model.get_attribute(ND, 'lens_nesne_sayac').to_i + 1
        anahtar = "n#{sayac}"
      end
      @model.start_operation(grup ? "Lens #{grup['ad'] || 'takım'}" : 'Lens nesne', true)
      begin
        @model.set_attribute(ND, 'lens_nesne_sayac', sayac) if sayac
        if ogeler.empty?
          tab.delete(anahtar)
        else
          kayit = { 'ad' => (grup && grup['ad']).to_s[0, 60], 'ogeler' => ogeler }
          kayit['takim'] = grup['takim'].to_s if grup && grup['takim']
          tab[anahtar] = kayit
        end
        lens_nesne_tablosu_yaz(tab)
        @model.commit_operation
      rescue StandardError => e
        @model.abort_operation if @model.respond_to?(:abort_operation)
        @ln_tablo = nil
        log("Lens nesnesi konamadı: #{e.message}")
        return send_to(client, t: 'nesne_sonuc', ok: false, neden: 'hata', lens: true)
      end
      broadcast(t: 'lens_nesne', anahtar: anahtar, kayit: tab[anahtar])
      send_to(client, t: 'nesne_sonuc', ok: true, n: ogeler.length, anahtar: anahtar, lens: true)
    end

    # Silgi: bir yerleştirme (satır) kalkar. Tek işlem, Ctrl+Z geri getirir.
    def lens_nesne_sil(client, anahtar)
      tab = lens_nesne_tablosu.dup
      return send_to(client, t: 'lens_nesne_silindi', ok: false) unless anahtar.is_a?(String) && tab.key?(anahtar)
      @model.start_operation('Lens nesne sil', true)
      tab.delete(anahtar)
      lens_nesne_tablosu_yaz(tab)
      @model.commit_operation
      broadcast(t: 'lens_nesne', anahtar: anahtar, kayit: nil)
      send_to(client, t: 'lens_nesne_silindi', ok: true)
    rescue StandardError => e
      @model.abort_operation if @model.respond_to?(:abort_operation)
      @ln_tablo = nil
      log("Lens nesnesi silinemedi: #{e.message}")
      send_to(client, t: 'lens_nesne_silindi', ok: false)
    end

    # Geri al / yinele: tablo yeniden okunur, değiştiyse tamamı gider.
    def lens_nesne_geri_al
      eski = @ln_tablo
      @ln_tablo = nil
      yeni = lens_nesne_tablosu
      broadcast(t: 'lens_nesneler', tablo: yeni) unless eski == yeni
    end

    # SketchUp'a gönder (kaplama_gonder'in işlemi içinde): her satır gerçek bileşen olur. Birden çok öğeli satır
    # ya da takım tek grup ("Lens · Çınar × 12" gibi). Tanımlar görüntüleyiciden (tanimlar: id => tanım).
    def lens_nesne_gonder_icinde(tanimlar)
      tab = lens_nesne_tablosu
      return 0 if tab.empty?
      tanimlar = {} unless tanimlar.is_a?(Hash)
      n = 0
      defs = {}
      tab.each do |anahtar, kayit|
        ogeler = Array(kayit['ogeler'])
        next if ogeler.empty?
        grup = ogeler.length > 1 || kayit['takim']
        mx, my, mz = grup ? ogeler.first['p'].map(&:to_f) : [0.0, 0.0, 0.0]
        hedef = @model.entities
        if grup
          g = @model.entities.add_group
          g.name = "Lens · #{kayit['ad'].to_s.empty? ? 'nesneler' : kayit['ad']}" if g.respond_to?(:name=)
          g.set_attribute(ND, 'anahtar', anahtar)
          g.set_attribute(ND, 'takim', kayit['takim'].to_s) if kayit['takim']
          g.transformation = yer_matrisi(mx, my, mz)
          hedef = g.entities
        end
        ogeler.each do |o|
          defn = (defs[o['id']] ||= nesne_tanimi(o['id'], tanimlar[o['id']]))
          next unless defn
          x, y, z = o['p'].map(&:to_f)
          inst = hedef.add_instance(defn, yer_matrisi(x - mx, y - my, z - mz, o['a'], o['s'] || 1))
          isik = isik_temiz(o['isik'])
          inst.set_attribute(ND, 'isik', JSON.generate(isik)) if isik
          n += 1
        end
      end
      lens_nesne_tablosu_yaz({})
      broadcast(t: 'lens_nesneler', tablo: {})
      n
    end
  end
end
