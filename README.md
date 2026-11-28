# Lens: SketchUp için canlı render (teknik deneme)

SketchUp'ta yaptığınız her değişiklik ayrı bir render penceresinde anında görünür.
Bu sürüm bir **teknik deneme**: amacı, SketchUp 2027'den değişiklikleri yakalayıp
yerel bağlantıyla gecikmesiz aktarmanın çalıştığını göstermek.

## Kurulum (SketchUp 2027, Windows)

1. `lens_render_0.4.1.rbz` dosyasını alın (ya da `python tools/paketle.py` ile üretin).
2. SketchUp > **Uzantılar > Extension Manager > Install Extension** ile .rbz'yi seçin.
3. Bir model açın, **Uzantılar > Lens > Canlı görüntüleyiciyi tarayıcıda aç**.
4. Tarayıcı penceresini SketchUp'ın yanına koyun. Bir grubu taşıyın: render
   penceresinde aynı anda taşınır. SketchUp kamerasını döndürün: render kamerası izler.

**Fare (SketchUp ile aynı):** orta tuş tıklanan noktanın çevresinde döndürür, Shift + orta tuş
kaydırır, tekerlek imlecin olduğu yere yakınlaştırır, çift orta tık o noktayı ortaya getirir,
Shift + Z tümünü gösterir. Ek olarak sağ tuşa basılı tutup sürükleyince kaydırır (pan).
Tuş atamaları Ayarlar > Fare bölümünden değişir: sol, orta ve sağ tuşa Döndür / Kaydır / Yok
seçilir (tarayıcıda hatırlanır, "Varsayılan" ilk hâline döndürür).
Tekerlek ve kaydırma imlecin altındaki noktaya göre çalışır: yüzeye çok yaklaşınca da takılmadan
yaklaşır, kaydırırken o nokta imleçle gider. Tam tepeden (plan) bakarken de orta tuşla döndürme
çalışır.

**Yeni sürüm kurulunca** açık Lens penceresi kendini yeniler (eklenti görüntüleyici dosyalarının
değiştiğini görür ve pencereye haber verir).

### Üst çubuk ve modüller (Ada tasarımı)

Görüntü tüm pencereyi doldurur. Üstte ortada yüzen bir çubuk var; düğmeler yalnız ikondur, adı
fare üstüne gelince çıkar. Düğmeye basılan modülün paneli sağ altta açılır (yeniden basınca kapanır):

- **Ortam:** aşağıda.
- **Sahne:** üstte hazır görünümler: Üst (plan), Ön, Sağ, Arka, Sol, İzometrik (model ekrana
  sığar, SketchUp kamerasını izleme kapanır; İzo'ya art arda basınca proje sırayla dört köşeden
  gösterilir, beşincide başa döner). Altında SketchUp sahneleri listelenir; tıklayınca SketchUp o sahneye geçer. "Sahne ekle"
  SketchUp'a gerçek bir sahne ekler (Lens'te kamera elle gezdirildiyse o bakışla); .skp ile kaydedilir.
- **Lens grupları:** Lens'in sahneye kattığı öğeler türlerine göre: Yardımcılar (zemin, kuzey
  rozeti, pusula, gölgeler, SketchUp eksenleri: kırmızı/yeşil/mavi, artı yönde düz, eksi yönde
  noktalı), Hava efektleri (yağmur damlaları, kar taneleri). Grup başlığı topluca
  açar/kapatır. Aydınlatma ve Kütüphane grupları o modüller gelince dolacak.
- Malzeme, Kütüphane, Aydınlatma, Cephe kaplama, Görsel / Video: yakında (soluk).
- Sağda: bağlantı noktası ve kare hızı, **göz** (SketchUp kamerasını izle), **dişli** (Ayarlar:
  koyu/açık tema, kamera ve görünüm seçenekleri, model bilgisi). Tema tarayıcıda hatırlanır.

**Sahne yelpazesi (sol alt):** sahneler küçük resimli kartlar olarak üst üste bir yığında durur
(üstünde sahne sayısı). Yığına tıklayınca kartlar Mac yığınları gibi hafif açılı bir yay hâlinde
yukarı açılır; karta tıklayınca SketchUp o sahneye geçer, boşluğa tıklayınca ya da Esc ile kapanır.
En üstteki "+ Sahne ekle" o anki bakışı SketchUp'a sahne olarak ekler. Küçük resimler her sahnenin
kendi kamerasıyla Lens'te çizilir (model yüklenince, model değişince ve yelpaze açılınca yenilenir).
Her kart kendi sahnesinin **kesit düzlemini** ve sahnenin gizlediği **etiket ve nesneleri** kullanır;
"1.Kat", "Bodrum" gibi kesitli sahneler o katı gösterir. Kesit bilgisi SketchUp API'sinden doğrudan
okunamadığı için sahneye her geçişte öğrenilir; kesiti bilinmeyen sahne varken yelpaze ilk açıldığında
SketchUp bu sahnelere geçişsiz olarak bir an uğrar ve başlangıçtaki sahneye ve kameraya döner
(öğrenilenler `lens_render/veri/` içinde saklanır, model değişmez).

**Kesit düzlemleri:** SketchUp'ta etkin kesit düzlemi Lens'te de aynı yerden keser (kesilen kısım
gölge de düşürmez). Görünüm > Kesit kesimleri kapalıysa Lens de kesmez.

Paneller ve kartlar yarı saydamdır (arkası bulanık görünür).

### Ortam paneli

Panel kaydırma çubuğu olmadan sığar. Üstte her zaman görünen hazır ayar kartları, altında
ikonlu sekmeler (Güneş, Gökyüzü, Hava, Pozlama) var.

- **Hazır ayarlar ikiye ayrılır:** Zaman (Sabah, Öğle, Akşam, Gece) ve Hava (Açık, Bulutlu,
  Yağmur, Kar, Sis). İkisi bağımsız birleşir (ör. Akşam + Kar). Elle bir saat ya da hava değeri
  değişince ilgili kartın işareti söner.
- **Kartlar yer değiştirir:** zaman ve hava kartları kendi sıralarında, sekmelerdeki kartlar kendi
  sekmelerinde sürükle-bırak ile sıralanır; kart kalkar, bırakılacağı yer çizgiyle görünür. Sıra
  tarayıcıda hatırlanır; "Varsayılan" düğmesi ayarlarla birlikte sırayı da sıfırlar.
- **Sağ tık mini ayar:** çubuktaki Ortam düğmesine sağ tıklayınca büyük panel açılmadan küçük bir
  pencere çıkar: zaman kartları ve gün şeridi. Dışarı tıklayınca ya da Esc ile kapanır.
- **Güneş ve saat:** "SketchUp gölgesini izle" açıkken güneş SketchUp'ın Gölgeler panelindeki
  konum, tarih, saat ve kuzey yönünden gelir. Kapatınca **24 saatlik gün şeridi** (her saatin gök
  rengi, doğuş ve batış işaretli; tıkla ya da sürükle, ▶ ile günü oynat), tarih, Türkiye şehirleri
  ya da enlem/boylam ile güneş gerçek konumuna göre hesaplanır.
- **Kuzey kadranı:** kadranı döndürün ya da ortadaki sayıya tıklayıp açıyı yazın. **Zeminde
  işaretle:** zeminde iki nokta tıklayın (önce bir nokta, sonra kuzeyin olduğu yön). **Rozet**
  (modelin köşesinde kalıcı kuzey işareti, .skp ile kaydedilir) ve **Pusula** düğmeleri yanında.
- **Sayısal ayarlar dolgu kaydırıcıdır:** ad ve değer çubuğun içinde yazar; sürükleyin, çift
  tıklayıp sayı yazın, sağ tıklayınca varsayılana döner.
- **Gökyüzü:** varsayılan **SketchUp**: gökyüzü ve zemin, modelin stilindeki (Stiller > Arka plan)
  gökyüzü ve zemin renkleriyle birebir aynıdır; SketchUp'ta renk değişince Lens de değişir. Zemin
  düz renktir, gölgeler üstünde görünür. Zaman kartı ya da bulutlu/yağmur/kar/sis seçilince
  fiziksel gökyüzüne geçer. Diğerleri: fiziksel gökyüzü (saate göre renk, gece yıldız ve ay; zemin
  yine stilin renginde, ışıkla), kendi HDRI dosyanız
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
node test/mouse_e2e.js               # demo açıkken fare testi (sağ tuş kaydırır, orta tuş döndürür, Shift+orta kaydırır, atamalar değişir)
node test/ortam_v2_e2e.js           # demo açıkken Ortam paneli testi (kartlar, sekmeler, gün şeridi, kadran, sıralama, mini ayar)
node test/resize_e2e.js              # demo açıkken pencere boyutlandırma testi
node test/frame_e2e.js               # demo açıkken tam pencere kadraj testi
node test/modules_e2e.js             # demo açıkken üst çubuk, sahne ve Lens grupları testi
node test/kesit_e2e.js               # demo açıkken kesit düzlemi ve sahne kartı (kesit, gizli nesne, tarama) testi
```

## Bilinen sınırlar

Doku ve resim yok (ortalama renk), yumuşak kenarlar düz gölgeli. Ayrıntı:
[docs/protokol.md](docs/protokol.md#bilinen-sınırlar-deneme-sürümü).
