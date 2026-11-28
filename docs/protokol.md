# Lens canlı senkron protokolü (sürüm 2)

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
| `cam` | SketchUp kamerası değişince | `eye`, `target`, `up`, `fov` (dikey, derece), `persp` |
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
- Yumuşatılmış kenarlar düz gölgelenir (yüzey başına tek normal).
- Kökteki gruplanmamış geometri değişince kökün tamamı yeniden gönderilir.
- Dışa aktarılan tanımlar bellekte önbelleklenir (ikinci görüntüleyici anında beslenir);
  çok büyük modellerde bu önbellek birkaç yüz MB tutabilir.
