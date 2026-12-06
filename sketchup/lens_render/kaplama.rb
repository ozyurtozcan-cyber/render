# frozen_string_literal: true

require 'json'

module LensRender
  # Yalnız Lens'te kaplama (1.2.1, Özcan 06.12): SketchUp'taki yüzeyler değişmez, Lens'te başka malzeme görünür.
  # Eşleme .skp içinde gizli not (öznitelik) olarak durur; ek dosya, katman ya da SketchUp malzemesi eklenmez.
  #  - Esas: SketchUp malzemesi -> Lens malzemesi. Malzemenin kendi "kaplama" özniteliği (JSON tarif).
  #    Boyasız (varsayılan) yüzler modeldeki "kaplamalar" tablosunun '_v' satırı.
  #  - İstisna: tek tek yüz. Yüzün "kaplama" özniteliği tablodaki bir satırın adı (k1, k2...), tarif tabloda.
  # Tarif: {lib: katalog id} | {uret: cephe id, renk, derz, olcek} | {mat: SketchUp malzeme adı}; isteğe r, olcek.
  # Görüntüleyiciye her zamanki "mat" mesajı gider (aynı kimlikle), yanında kaplama: true.
  module KaplamaIslem
    KD = 'LensRender'
    VARSAYILAN_MESAJ = { t: 'mat', id: '_v', name: 'Varsayılan', c: [230, 227, 222], a: 1.0, r: 0.8, varsayilan: true }.freeze

    # ---------------------------------------------------------------- tablo
    def kaplama_tablosu
      return {} unless @model
      @kaplama_tablo ||= begin
        v = @model.get_attribute(KD, 'kaplamalar')
        h = v.is_a?(String) && !v.empty? ? JSON.parse(v) : {}
        h.is_a?(Hash) ? h : {}
      rescue StandardError
        {}
      end
    end

    def kaplama_tablosu_yaz(h)
      @kaplama_tablo = h
      @model.set_attribute(KD, 'kaplamalar', JSON.generate(h))
    end

    def yuz_kaplama_var?
      kaplama_tablosu.keys.any? { |k| k.start_with?('k') }
    end

    def malzeme_kaplamasi(mat)
      v = mat.respond_to?(:get_attribute) ? mat.get_attribute(KD, 'kaplama') : nil
      return nil unless v.is_a?(String) && !v.empty?
      h = JSON.parse(v)
      h.is_a?(Hash) ? h : nil
    rescue StandardError
      nil
    end

    def malzeme_adla(ad)
      @model.materials.each { |m| return m if m.name == ad }
      nil
    end

    # Görüntülenen kimliğin tarifi ('_v', 'k3' ya da 'm123').
    def kaplama_tarifi_bul(id)
      return [kaplama_tablosu[id], nil] if id == '_v' || id.to_s.match?(/\Ak\d+\z/)
      mat = malzeme_bul(id)
      [mat && malzeme_kaplamasi(mat), mat]
    end

    # Doku istendi: kimlik başka bir SketchUp malzemesine eşlendiyse onun resmi.
    def kaplama_kaynagi(id)
      t, = kaplama_tarifi_bul(id)
      t && t['mat'] ? malzeme_adla(t['mat']) : nil
    end

    # ---------------------------------------------------------------- mesaj
    def kaplama_mesaji(id, t, ad)
      if t['mat']
        m = malzeme_adla(t['mat'])
        return nil unless m
        return SceneExporter.material_message(m).merge(id: id, name: ad, kaplama: true)
      end
      msg = { t: 'mat', id: id, name: ad, a: 1.0, kaplama: true }
      if t['lib']
        oge = katalog_oge(t['lib'])
        w = (t['olcek'] || (oge ? lib_olcek(oge) : 1.0)).to_f
        r = t['r'] || oge&.dig('r')
        msg.merge!(c: [200, 200, 200], tex: true, tw: w.round(4), th: w.round(4), lib: t['lib'])
        msg[:r] = r.to_f.round(3) if r.is_a?(Numeric)
      elsif t['uret']
        msg.merge!(c: Array(t['renk']).first(3).map(&:to_i), lib: t['uret'], uret: { id: t['uret'], derz: t['derz'], olcek: t['olcek'] }.compact)
        msg[:c] = [200, 200, 200] unless msg[:c].length == 3
        msg[:r] = t['r'].to_f.round(3) if t['r'].is_a?(Numeric)
      else
        return nil
      end
      msg
    end

    def kaplama_satiri_mesaji(k, t)
      return VARSAYILAN_MESAJ.dup if t.nil? && k == '_v'
      return nil unless t
      kaplama_mesaji(k, t, k == '_v' ? 'Varsayılan' : "Lens · #{t['ad'] || t['mat'] || t['lib'] || t['uret']}")
    end

    # Yeni bağlanan görüntüleyiciye tablodaki satırlar (malzemelerinkiler material_msg ile gider).
    def send_kaplamalar(client)
      kaplama_tablosu.each do |k, t|
        m = kaplama_satiri_mesaji(k, t)
        send_to(client, m) if m
      end
    end

    # ---------------------------------------------------------------- boyama
    def kaplama_tarifi(msg)
      if msg['sil']
        nil
      elsif msg['uret'].is_a?(Hash) && msg['uret']['id'].to_s.start_with?('cephe/')
        u = msg['uret']
        t = { 'uret' => u['id'].to_s, 'ad' => u['ad'].to_s[0, 60] }
        renk = Array(u['renk']).first(3).map { |v| v.to_i.clamp(0, 255) }
        t['renk'] = renk if renk.length == 3
        t['r'] = u['r'].to_f.clamp(0.0, 1.0) if u['r'].is_a?(Numeric)
        t['derz'] = u['derz'].to_f if u['derz'].is_a?(Numeric)
        t['olcek'] = u['w'].to_f.round(4) if u['w'].is_a?(Numeric) && u['w'].to_f.positive?
        t
      elsif msg['lib'].is_a?(String)
        oge = katalog_oge(msg['lib'])
        oge && oge['tur'] == 'malzeme' ? { 'lib' => oge['id'], 'ad' => oge['ad'].to_s[0, 60] } : false
      elsif msg['mat'].is_a?(String)
        m = malzeme_bul(msg['mat'])
        m ? { 'mat' => m.name } : false
      else
        false
      end
    end

    # mod: 'malzeme' (esas: yüzün SketchUp malzemesinin her yeri), 'yuz' (yalnız bu yüz), 'bitisik' (bitişik aynı
    # malzemeli yüzler, tek tek). msg['sil'] Lens kaplamasını kaldırır (SketchUp'taki görünüme döner).
    def kaplama_uygula(client, msg)
      hedef = isin_yuzu(msg['ray'])
      return send_to(client, t: 'mat_sonuc', ok: false, neden: 'bos', lens: true) unless hedef
      face, arka, gorunen = hedef
      t = kaplama_tarifi(msg)
      return send_to(client, t: 'mat_sonuc', ok: false, neden: msg['mat'] ? 'yok' : 'dosya', lens: true) if t == false
      kendi = face.get_attribute(KD, 'kaplama')
      kendi = nil unless kendi.is_a?(String) && kaplama_tablosu.key?(kendi)
      @model.start_operation('Lens kaplama', true)
      begin
        id = if msg['mod'] == 'malzeme' && !kendi
               malzeme_esle(face.material || face.back_material || gorunen, t)
             else
               yuzler = msg['mod'] == 'bitisik' ? boyanacak_yuzler(face, arka, 'bitisik') : [face]
               yuzlere_kaplama(yuzler, t)
             end
        @model.commit_operation
      rescue StandardError => e
        @model.abort_operation if @model.respond_to?(:abort_operation)
        log("Lens kaplaması yapılamadı: #{e.message}")
        return send_to(client, t: 'mat_sonuc', ok: false, neden: 'hata', lens: true)
      end
      send_to(client, t: 'mat_sonuc', ok: true, id: id, lens: true, sil: t.nil?)
    end

    # Esas eşleme. t nil: kaldır. Bir malzemeyi kendisine eşlemek de kaldırmaktır.
    def malzeme_esle(mat, t)
      if mat.nil?
        tab = kaplama_tablosu.dup
        t ? tab['_v'] = t : tab.delete('_v')
        kaplama_tablosu_yaz(tab)
        broadcast(kaplama_satiri_mesaji('_v', t) || VARSAYILAN_MESAJ.dup)
        return '_v'
      end
      t = nil if t && t['mat'] == mat.name
      if t
        mat.set_attribute(KD, 'kaplama', JSON.generate(t))
      elsif mat.respond_to?(:delete_attribute)
        mat.delete_attribute(KD, 'kaplama')
      else
        mat.set_attribute(KD, 'kaplama', '')
      end
      (@kaplamali ||= {})[mat.entityID] = mat
      material_changed(mat)
      SceneExporter.mat_id(mat)
    end

    # İstisna: yüzlerin kendi kaplaması. Aynı tarif aynı satırı kullanır.
    def yuzlere_kaplama(yuzler, t)
      tab = kaplama_tablosu.dup
      kid = nil
      if t
        kid = tab.find { |k, v| k.start_with?('k') && v == t }&.first
        unless kid
          kid = "k#{(tab.keys.grep(/\Ak\d+\z/).map { |k| k[1..].to_i }.max || 0) + 1}"
          tab[kid] = t
          kaplama_tablosu_yaz(tab)
        end
      end
      yuzler.each do |f|
        if kid then f.set_attribute(KD, 'kaplama', kid)
        elsif f.respond_to?(:delete_attribute) then f.delete_attribute(KD, 'kaplama')
        else f.set_attribute(KD, 'kaplama', nil)
        end
      end
      yuzler.map { |f| f.parent.entities }.uniq.each do |ents|
        (@kaplama_ents ||= {})[ents.object_id] = ents
        mark_dirty(ents)
      end
      if kid
        m = kaplama_satiri_mesaji(kid, t)
        broadcast(m) if m
        kid
      else
        g = yuzler.first
        SceneExporter.mat_id(g.material || g.back_material)
      end
    end

    # SketchUp'a da uygula açıkken boyanan yüzlerin Lens kaplaması kalkar (SketchUp'ta ne varsa o görünür).
    def yuz_kaplamasini_kaldir(yuzler)
      bulunan = yuzler.select { |f| f.get_attribute(KD, 'kaplama').is_a?(String) }
      return if bulunan.empty?
      bulunan.each { |f| f.respond_to?(:delete_attribute) ? f.delete_attribute(KD, 'kaplama') : f.set_attribute(KD, 'kaplama', nil) }
      bulunan.map { |f| f.parent.entities }.uniq.each do |ents|
        (@kaplama_ents ||= {})[ents.object_id] = ents
        mark_dirty(ents)
      end
    end

    # ---------------------------------------------------------------- ayar
    # Parlaklık / Ölçek Lens kaplamasının tarifine yazılır (SketchUp malzemesine değil). Kaplama yoksa false.
    def kaplama_ayar(id, r, olcek)
      t, mat = kaplama_tarifi_bul(id)
      return false unless t
      return true if t['mat'] # başka SketchUp malzemesi: ayarı onun kendisi taşır
      t = t.dup
      t['r'] = r.to_f.clamp(0.0, 1.0).round(3) if r.is_a?(Numeric)
      t['olcek'] = olcek.to_f.clamp(0.05, 50.0).round(4) if olcek.is_a?(Numeric) && t['lib']
      kaplama_tarif_yaz(id, mat, t, 'Lens kaplama ayarı')
      true
    end

    # Cephe deseninde Derz / Ölçek değişti: desen görüntüleyicide yeniden çizilir, tarif güncellenir.
    def kaplama_derz(msg)
      t, mat = kaplama_tarifi_bul(msg['mat'])
      return false unless t && t['uret']
      t = t.dup
      t['derz'] = msg['derz'].to_f if msg['derz'].is_a?(Numeric)
      t['olcek'] = msg['w'].to_f.round(4) if msg['w'].is_a?(Numeric) && msg['w'].to_f.positive?
      kaplama_tarif_yaz(msg['mat'], mat, t, 'Lens derz')
      true
    end

    def kaplama_tarif_yaz(id, mat, t, islem)
      @model.start_operation(islem, true)
      if mat
        mat.set_attribute(KD, 'kaplama', JSON.generate(t))
        material_changed(mat)
      else
        tab = kaplama_tablosu.dup
        tab[id] = t
        kaplama_tablosu_yaz(tab)
        m = kaplama_satiri_mesaji(id, t)
        broadcast(m) if m
      end
      @model.commit_operation
    rescue StandardError => e
      @model.abort_operation if @model.respond_to?(:abort_operation)
      log("Lens kaplama ayarı yazılamadı: #{e.message}")
    end

    # ---------------------------------------------------------------- geri al
    # Ctrl+Z / yinele: tablo yeniden okunur, değişen satırlar, eşlenmiş malzemeler ve yüz kaplaması olan
    # tanımlar yeniden gönderilir.
    def kaplama_geri_al
      return unless @model
      eski = @kaplama_tablo || {}
      @kaplama_tablo = nil
      yeni = kaplama_tablosu
      (eski.keys | yeni.keys).each do |k|
        next if eski[k] == yeni[k]
        m = kaplama_satiri_mesaji(k, yeni[k])
        broadcast(m) if m
      end
      @model.materials.each do |m|
        if (@kaplamali ||= {})[m.entityID] || malzeme_kaplamasi(m)
          @kaplamali[m.entityID] = m
          material_changed(m)
        end
      end
      (@kaplama_ents || {}).each_value { |e| mark_dirty(e) if !e.respond_to?(:valid?) || e.valid? }
    rescue StandardError => e
      log("Lens kaplaması geri alınamadı: #{e.message}")
    end
  end
end
