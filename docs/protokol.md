# Lens canlı senkron protokolü (sürüm 3)

SketchUp eklentisi `127.0.0.1:8765` adresinde (doluysa 8766…8774) bir HTTP + WebSocket
sunucusu açar. Görüntüleyici `ws://127.0.0.1:<port>/ws` adresine bağlanır. Geometri (`def`) ikili
çerçeveyle, diğer her şey JSON metin çerçevesiyle gider. Protokol motordan bağımsızdır: bugün three.js
görüntüleyicisi, yarın UE5 istemcisi aynı mesajları okur.

**Birim:** metre. **Eksen:** Z yukarı (SketchUp ile aynı). **Matris:** 16 sayı, sütun
öncelikli (OpenGL / three.js `Matrix4.fromArray` düzeni), öteleme 12-13-14'te.
**`ts`:** gönderim anı, Unix milisaniye (gecikme ölçümü için).

## Kavramlar

- **Tanım (`def`)**: SketchUp bileşen/grup tanımı ya da modelin kökü (`id: "root"`).
  Kendi yüzeyleri (`meshes`) ve alt örnekleri (`children`) vardır.
- **Örnek (`inst`)**: bir tanımın yerleştirilmiş kopyası. Kimliği `i<entityID>`.
  Aynı alt örnek, üst tanımın her kopyasında görünür; `xf` hepsine uygulanır.
- **Malzeme**: `m<entityID>`. Yüzeyin malzemesi yoksa en yakın üst örneğin malzemesi
  kullanılır (SketchUp kuralı).

Kimlikler SketchUp oturumu boyunca geçerlidir (`entityID`), dosyaya kalıcı değildir.

## Eklenti → görüntüleyici

| `t` | Ne zaman | Alanlar |
|---|---|---|
| `hello` | bağlanınca | `protocol`, `model`, `units`, `up` |
| `reset` | tam gönderim başında | – |
| `mat` | başta + malzeme eklenince/değişince | `id`, `name`, `c` [r,g,b 0-255], `a` (0-1), `tex` |
| `def` (ikili) | başta + tanımın içi değişince | aşağıya bakın |
| `tags` | başta + etiket/etiket klasörü değişince | `items` {etiket kimliği: görünür mü} |
| `undef` | tanım silinince | `id` |
| `xf` | yalnızca bir örneğin konumu değişince | `id`, `m`, `ts` |
| `xfs` | aynı adımda birden çok örnek taşınınca | `items` [{`id`, `m`}], `ts` |
| `cam` | SketchUp kamerası değişince | `eye`, `target`, `up`, `fov` (derece), `persp`, `fovh` (`fov` dikey mi), `aspect` (SketchUp penceresinin en/boy oranı) |
| `sun` | başta + SketchUp Gölgeler paneli değişince | `dir` (güneşe doğru birim vektör, model ekseni, kuzey dahil), `lat`, `lon`, `tz`, `north`, `city`, `date` [yıl, ay, gün, saat, dakika] (SketchUp'ın gösterdiği saat), `shadows` |
| `env` | başta (modelde kayıtlıysa) + başka pencere ortamı değiştirince + Geri Al | `env` (ortam ayarı nesnesi, aşağıda) |
| `scenes` | başta + sahne eklenince/silinince/adı ya da kamerası değişince/başka sahneye geçilince (en geç 0,5 sn) | `list` (`[{name, cam, cut, hide?, objs?}]`, SketchUp'taki sırayla; `cam`: sahne kamerası `eye`, `target` (m), `up`, `fov`, `fovh`, `persp`, paralelse `h`; küçük resim için. `cut`: sahnenin kesitleri `[[a,b,c,d], ...]` (m, normal görünen tarafa), `"live"` sahne kesit saklamıyorsa (o anki kesit geçerli), `"unknown"` henüz öğrenilmediyse. `hide`: sahnenin gizlediği etiket kimlikleri (sahne etiket saklıyorsa), `objs`: sahnenin gizlediği örnek kimlikleri), `selected` (seçili sahnenin adı ya da `null`) |
| `section` | başta + SketchUp'taki etkin kesit düzlemleri değişince (en geç 0,7 sn) | `planes`: `[[a,b,c,d], ...]`, a·x+b·y+c·z+d=0 (m); normal görünen tarafa bakar. Görünüm > Kesit kesimleri kapalıysa boş liste. Model malzemeleri bu düzlemlerle kesilir. |
| `scenes_scanned` | `scenes_scan` sonrası | `count`: kesiti okunan sahne sayısı |
| `style` | başta + SketchUp stilinde gökyüzü/zemin rengi ya da açık/kapalı değişince (en geç 0,5 sn) | `sky`, `ground`, `bg` (`[r,g,b]` 0-255), `draw_sky`, `draw_ground` (Stiller > Arka plan: Gökyüzü, Zemin) |
| `viewer_updated` | eklentinin `viewer/` klasöründeki dosyalar değişip bir denetim (1 sn) boyunca sabit kalınca | (yok) görüntüleyici sayfayı yeniler |
| `ready` | ilk gönderim bitince | `defs`, `tris`, `ms` |

### İkili `def` çerçevesi

```
[uint32 LE: başlık uzunluğu L][L bayt JSON başlık, boşlukla 4'e hizalı][gövde]
```

Başlık: `{t:"def", id, part, final, meshes:[...], children:[{id, def, m, mat?, tag?}]}`.
Her mesh: `vc` köşe sayısı, `ic` indis sayısı, `mat`?, `tag`?, `i32`? ve gövdeye göre bayt
konumları `p` (float32 x3, metre), `n` (int8 x3, /127 normal), `i` (uint16, `i32` ise uint32).
Tüm konumlar 4 bayta hizalıdır. Büyük tanımlar ~60.000 üçgenlik parçalara bölünür
(`part` 0,1,2…); görüntüleyici `final:true` gelince parçaları birleştirip uygular.

İlk gönderim parça parça yapılır (kök önce, sonra alt tanımlar); görüntüleyici henüz
gelmemiş tanımlara boş yer tutucu koyar, tanım gelince doldurur.

## Görüntüleyici → eklenti

| `t` | Anlamı |
|---|---|
| `resync` | tüm sahneyi baştan gönder |
| `camera` | güncel SketchUp kamerasını gönder |
| `env` | ortam ayarını kaydet: `env` nesnesi. Eklenti onu modelin `LensRender` sözlüğüne `env` anahtarıyla JSON olarak yazar (tek "Lens ortam ayarı" geri-al adımı), diğer pencerelere yollar. En fazla 16 KB. |
| `scene_go` | SketchUp'ta `name` adlı sahneye geç (SketchUp sahne geçişini yapar; kamera `cam` ile gelir). |
| `scenes_scan` | Kesiti bilinmeyen sahneleri tara: SketchUp geçişsiz olarak sırayla bu sahnelere geçer, etkin kesitleri okur, sonra başlangıçtaki sahneye ve kameraya döner. Kesitler `veri/sahne_kesitleri.json` dosyasında modelin kimliğiyle saklanır (model değişmez). Sahneye her geçişte de o sahnenin kesiti öğrenilir. |
| `scene_add` | SketchUp'a yeni sahne ekle (tek "Lens sahne ekle" geri-al adımı). `name` boşsa "Lens sahne N"; aynı ad varsa "(2)" eklenir; en fazla 64 karakter. İsteğe bağlı `cam` (`eye`, `target`, `up`, metre): Lens'te kamera elle gezdirildiyse SketchUp kamerası önce bu bakışa getirilir. |

## Ortam ayarı (`env`)

Küçük, düz bir JSON nesnesi; .skp dosyasında saklanır, motordan bağımsızdır (UE5 istemcisi de
aynı alanları okuyacak). Bilinmeyen alanlar yok sayılır, eksikler varsayılanla dolar.

| Alan | Anlamı |
|---|---|
| `follow` | `true`: güneş SketchUp Gölgeler panelinden (`sun` mesajı) gelir |
| `hour`, `month`, `day` | yerel saat (ondalık) ve tarih (izleme kapalıyken) |
| `city`, `lat`, `lon`, `tz` | konum ve saat dilimi |
| `north` | kuzeyin yeşil eksenden saat yönünde açısı (derece) |
| `sunPower`, `skyPower`, `exposure`, `autoExp` | güneş/gökyüzü ışığı çarpanı, pozlama (EV), otomatik pozlama |
| `sky` | `sketchup` (stilin gökyüzü/zemin renkleri, varsayılan; `v` < 2 kayıtlarda `fiziksel` buna çevrilir) \| `fiziksel` \| `hdri` \| `renk`; `color`, `hdriName`, `hdriRot`, `hdriPower`, `hdriSun` |
| `cloud`, `fog`, `rain`, `snow`, `wet`, `wind` | 0-1 arası hava durumu; `snowCover`: yüzeylerde kar birikmesi |
| `zaman` | seçili zaman kartı (`sabah`, `ogle`, `aksam`, `gece`) ya da boş; elle saat/konum değişince boşalır |
| `hava` | seçili hava kartı (`acik`, `bulutlu`, `yagmur`, `kar`, `sis`) ya da boş; elle hava değeri değişince boşalır |
| `preset` | eski sürümlerin tek hazır ayarı (geriye uyum için okunur; yeni arayüz `zaman` ve `hava` kullanır) |

HDRI dosyasının kendisi kaydedilmez (büyük olabilir), yalnızca adı ve ayarları.

### Güneş, saat ve kuzey

SketchUp'ın `ShadowTime` değerinin hangi saat dilimiyle yorumlanacağı belirsiz olduğundan,
görüntüleyici `date` + konumdan güneşi kendisi de hesaplar ve `dir` ile karşılaştırır: yükseklik
1,5° içinde tutan yorumu (yerel ya da ±`tz`) seçer, kuzey açısını da `dir`'in yönünden bulur.
İzlemeyi bırakınca elle ayar aynı güneşten devam eder.

### Ufuk

Ufkun SketchUp ile aynı satırda olması için: `fovh` yanlışsa yatay görüş açısı `aspect` ile dikeye
çevrilir; "SketchUp ile aynı kadraj" açıkken görüntü tüm pencereyi doldurur ve görüş alanı, `aspect`
oranındaki SketchUp kadrajı pencereye tam sığacak kadar genişletilir; zemin
kamerayı izleyen 20 km'lik bir düzlemdir (kenarı gerçek ufka 0,01°'den yakın) ve gökyüzü kubbesi
ufkun altını zemin rengiyle çizer. Uçtan uca test (`test/env_e2e.js`) ufuk satırını 0-1 piksel
farkla doğrular.

## Güvenlik

Sunucu yalnızca 127.0.0.1'i dinler. Ayrıca `Host` başlığı yalnızca `127.0.0.1:<port>` ya da
`localhost:<port>` olabilir (DNS rebinding'e karşı) ve WebSocket el sıkışmasında `Origin`
varsa görüntüleyicinin kendi adresi olmalıdır; başka bir web sitesi tarayıcı üzerinden
bağlanamaz. `Origin` göndermeyen yerel uygulamalar (ör. ileride UE5 istemcisi) bağlanabilir.

## Grup içinde düzenleme

Kullanıcı bir grubun/bileşenin içine girdiğinde (`model.active_path`), SketchUp 2027'de
ölçüldüğü gibi:

- açık yoldaki **her** tanımın içindeki yüzeyleri ve alt örnek matrislerini (yalnızca en
  içtekini değil, iç içe yolun üst tanımlarını da) o tanıma kadar birikmiş dönüşümle, yani
  dünya koordinatında verir;
- yoldaki örneklerin kendi `transformation`'ını **birim matris** olarak verir.

Eklenti yoldaki her tanım için dünya → yerel ters dönüşümü uygular ve yoldaki örneklerin
gerçek matrisini SketchUp'tan okumak yerine önbellekteki son değerden, bağlama adım adım
girerken kaydedilen `edit_transform`'lardan ve en içteki örnek için `edit_transform`'un
kendisinden bulur. Böylece grup içindeyken yapılan Geri Al / Yinele, sahnenin yeniden
gönderilmesi ya da yeni bir görüntüleyicinin bağlanması açık grubu yerinden oynatmaz.
Eklenti kullanıcı zaten iç içe bir grubun içindeyken başlatılırsa üst örneğin matrisi
bilinemeyebilir; kullanıcı gruptan çıkınca doğru matris `xf` ile gönderilir.

## Değişiklik nasıl ayırt ediliyor

`EntitiesObserver#onElementModified` bir grup/bileşen için gelirse önbellekteki
imzaya (tanım + malzeme + görünürlük) bakılır. Yalnızca matris değiştiyse hafif `xf`
gider; başka bir şey değiştiyse üst tanım yeniden gönderilir. Yüzey/çizgi değişiklikleri
sahibi olan tanımı "kirli" işaretler. Kirli işler 30 ms'lik zamanlayıcı adımında toplanıp
gönderilir; bir taşıma onlarca olay üretse bile tek mesaj gider.

## Bilinen sınırlar (deneme sürümü)

- Doku (texture) yok; dokulu malzemeler ortalama renkleriyle gelir.
- Yağmur/kar parçacıkları çatı altında da görünür; kar birikmesi yukarı bakan her yüzeye
  (kapalı mekân zeminine de) uygulanır. SketchUp'ın 2 noktalı perspektifi (`is_2d?`) henüz yok.
- Yumuşatılmış kenarlar düz gölgelenir (yüzey başına tek normal).
- Kökteki gruplanmamış geometri değişince kökün tamamı yeniden gönderilir.
- Dışa aktarılan tanımlar bellekte önbelleklenir (ikinci görüntüleyici anında beslenir);
  çok büyük modellerde bu önbellek birkaç yüz MB tutabilir.
