# Lens: SketchUp için canlı render (teknik deneme)

SketchUp'ta yaptığınız her değişiklik ayrı bir render penceresinde anında görünür.
Bu sürüm bir **teknik deneme**: amacı, SketchUp 2027'den değişiklikleri yakalayıp
yerel bağlantıyla gecikmesiz aktarmanın çalıştığını göstermek.

## Kurulum (SketchUp 2027, Windows)

1. `lens_render_0.3.6.rbz` dosyasını alın (ya da `python tools/paketle.py` ile üretin).
2. SketchUp > **Uzantılar > Extension Manager > Install Extension** ile .rbz'yi seçin.
3. Bir model açın, **Uzantılar > Lens > Canlı görüntüleyiciyi tarayıcıda aç**.
4. Tarayıcı penceresini SketchUp'ın yanına koyun. Bir grubu taşıyın: render
   penceresinde aynı anda taşınır. SketchUp kamerasını döndürün: render kamerası izler.

**Fare (SketchUp ile aynı):** orta tuş tıklanan noktanın çevresinde döndürür, Shift + orta tuş
kaydırır, tekerlek imlecin olduğu yere yakınlaştırır, çift orta tık o noktayı ortaya getirir,
Shift + Z tümünü gösterir. Ek olarak sol tuşa basılı tutup sürükleyince de kaydırır (pan).

### Üst çubuk ve modüller (Ada tasarımı)

Görüntü tüm pencereyi doldurur. Üstte ortada yüzen bir çubuk var; düğmeler yalnız ikondur, adı
fare üstüne gelince çıkar. Düğmeye basılan modülün paneli sağ altta açılır (yeniden basınca kapanır):

- **Ortam:** aşağıda.
- **Sahne:** SketchUp sahneleri listelenir; tıklayınca SketchUp o sahneye geçer. "Sahne ekle"
  SketchUp'a gerçek bir sahne ekler (Lens'te kamera elle gezdirildiyse o bakışla); .skp ile kaydedilir.
- **Lens grupları:** Lens'in sahneye kattığı öğeler türlerine göre: Yardımcılar (zemin, kuzey
  rozeti, pusula, gölgeler), Hava efektleri (yağmur damlaları, kar taneleri). Grup başlığı topluca
  açar/kapatır. Aydınlatma ve Kütüphane grupları o modüller gelince dolacak.
- Malzeme, Kütüphane, Aydınlatma, Cephe kaplama, Görsel / Video: yakında (soluk).
- Sağda: bağlantı noktası ve kare hızı, **göz** (SketchUp kamerasını izle), **dişli** (Ayarlar:
  koyu/açık tema, kamera ve görünüm seçenekleri, model bilgisi). Tema tarayıcıda hatırlanır.

### Ortam paneli

- **Hazır ayarlar:** Sabah, Öğle, Gün batımı, Gece, Bulutlu, Yağmurlu, Karlı, Sisli.
- **Güneş ve saat:** "SketchUp gölge ayarını izle" açıkken güneş SketchUp'ın Gölgeler
  panelindeki konum, tarih, saat ve kuzey yönünden gelir; SketchUp'ta saati değiştirince render
  da değişir. Kapatınca saat kaydırıcısı (▶ ile günü oynatma), tarih, Türkiye şehirleri ya da
  enlem/boylam ve **kuzey yönü** ile güneş gerçek konumuna göre hesaplanır.
  **Kuzeyi elle yerleştir:** düğmeye basıp zeminde iki nokta tıklayın (önce bir nokta, sonra
  kuzeyin olduğu yön); zeminde pusula görünür, güneş o yöne göre yeniden hesaplanır.
  Bitince modelin köşesine, zemine kalıcı bir **kuzey rozeti** konur ("Kuzey rozeti" kutusuyla
  gizlenir/gösterilir, .skp ile kaydedilir).
- **Gökyüzü:** fiziksel gökyüzü (saate göre renk, gece yıldız ve ay), kendi HDRI dosyanız
  (.hdr; döndürme, parlaklık, güneşi HDRI'den bulma) ya da düz renk.
- **Hava durumu:** bulut, sis, yağmur, kar (yüzeylerde birikme), ıslaklık, rüzgar.
- **Pozlama:** otomatik (gece açılır) ya da elle.
- Ayarlar **.skp dosyasının içine** kaydedilir; model açılınca aynı ortamla gelir.
- **SketchUp ile aynı kadraj:** render görüntüsü her zaman tüm pencereyi doldurur (boş şerit
  kalmaz). SketchUp'ın gördüğü alan pencerenin ortasına tam sığar; pencere daha genişse yanlarda,
  daha darsa üstte ve altta biraz fazlası görünür. Ufuk çizgisi ve kadraj SketchUp ile aynı yerdedir.

**Menüdeki yeri:** Lens'in yükleyici dosyası `000_lens_render.rb` adındadır; SketchUp eklentileri
ada göre yükleyip menüye o sırayla eklediği için Lens, Uzantılar menüsünde üstte, `000_` ile
başlayan diğer eklentilerin arasında durur.

**Araç çubuğu:** Lens logolu "Lens" araç çubuğu ilk açılışta görünür; düğmesi render
penceresini SketchUp içinde açar. Logo dosyaları `sketchup/lens_render/icons/` altındadır.

Menüdeki diğer seçenekler: SketchUp içinde ayrı pencerede açma, sahneyi yeniden
gönderme, durum (port, bağlı pencere, ilk gönderim süresi), sunucuyu durdurma.

> **Akıcılık:** Render penceresi boyutlandırılırken görüntü hemen yeni boyuta uyar, asıl
> çözünürlük bırakınca güncellenir. Kare hızı 24'ün altına düşerse çözünürlük kendiliğinden
> azalır (en az %50; HUD'da "çözünürlük %…" yazar), hızlanınca geri yükselir.

> İpucu (dizüstü): Windows **Ayarlar > Sistem > Ekran > Grafik** bölümünden tarayıcıyı
> "Yüksek performans" (RTX) olarak ayarlayın; yoksa tarayıcı dahili Intel GPU'yu kullanabilir.

## Nasıl çalışıyor

```
SketchUp 2027 (Ruby eklentisi)                     Render penceresi
┌─────────────────────────────┐   WebSocket    ┌──────────────────────────┐
│ Observer'lar → "kirli" liste │  127.0.0.1    │ Sahne ağacı (tanım/örnek)│
│ 30 ms zamanlayıcı → dışa aktar├──────────────►│ PBR ışık, gölge, ortam    │
│ HTTP + WebSocket sunucusu    │◄──────────────┤ Kamera izleme             │
└─────────────────────────────┘   JSON mesaj   └──────────────────────────┘
```

- **Eklenti** (`sketchup/lens_render/`): `EntitiesObserver`, `DefinitionsObserver`,
  `MaterialsObserver`, `ViewObserver`, `LayersObserver`, `ModelObserver` değişiklikleri
  yakalar. Bir grup yalnızca taşındıysa 16 sayılık matrisi gider; içi değiştiyse yalnızca
  o tanım yeniden gönderilir. Aynı bileşenin 500 kopyası tek geometri olarak gider.
  Büyük tanımlar parça parça dışa aktarılır, SketchUp arayüzü kilitlenmez. Geometri ikili
  biçimde gider ve önbelleklenir. Sunucu yalnızca 127.0.0.1'i dinler, başka sitelerden
  gelen bağlantıları reddeder.
- **Görüntüleyici** (`sketchup/lens_render/viewer/`): three.js (WebGL) ile, eklentinin
  kendi sunucusundan açılır; kurulacak ayrı program yok, internet gerekmez.
- **Protokol**: [docs/protokol.md](docs/protokol.md). Motordan bağımsız.

### Neden deneme için UE5 değil de hafif görüntüleyici?

Mimari belge MVP için UE5 öneriyor ve bu karar geçerli. Ancak bu denemenin sorusu
"SketchUp tarafı değişikliği anında ve doğru yakalayıp aktarabiliyor mu?". Bunun için
UE5 projesi, C++ eklentisi ve paketleme haftalar alırdı ve Özcan'ın denemesi için
gigabaytlık kurulum gerekirdi. Bu görüntüleyici tek .rbz ile çalışıyor. Protokol motordan
bağımsız olduğu için sonraki adımda UE5 istemcisi aynı mesajları okuyacak; SketchUp
tarafındaki kodun tamamı korunuyor.

## Testler (SketchUp olmadan)

```
ruby -Itest test/sync_test.rb        # senkron mantığı, sahte SketchUp API'siyle
ruby -Itest test/ws_server_test.rb   # WebSocket/HTTP sunucusu (Node 22 gerekir)
ruby test/demo_server.rb             # demo: küp sürekli döner, renk değişir
node test/viewer_e2e.js              # demo açıkken tarayıcı testi (Playwright)
node test/env_e2e.js [klasör]        # demo açıkken ortam testi: ufuk, HDRI, güneş + ekran görüntüleri
node test/mouse_e2e.js               # demo açıkken fare testi (sol tuş kaydırır, orta tuş döndürür, Shift+orta kaydırır)
node test/resize_e2e.js              # demo açıkken pencere boyutlandırma testi
node test/frame_e2e.js               # demo açıkken tam pencere kadraj testi
node test/modules_e2e.js             # demo açıkken üst çubuk, sahne ve Lens grupları testi
```

## Bilinen sınırlar

Doku ve resim yok (ortalama renk), yumuşak kenarlar düz gölgeli. Ayrıntı:
[docs/protokol.md](docs/protokol.md#bilinen-sınırlar-deneme-sürümü).
