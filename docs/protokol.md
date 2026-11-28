# Lens canlı senkron protokolü (sürüm 1)

SketchUp eklentisi `127.0.0.1:8765` adresinde (doluysa 8766…8774) bir HTTP + WebSocket
sunucusu açar. Görüntüleyici `ws://127.0.0.1:<port>/ws` adresine bağlanır. Her mesaj
tek bir JSON metin çerçevesidir. Protokol motordan bağımsızdır: bugün three.js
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
| `def` | başta + tanımın içi değişince | `id`, `meshes` [{`mat`?, `p` konumlar, `n` normaller, `i` üçgen indisleri}], `children` [{`id`, `def`, `m`, `mat`?}] |
| `undef` | tanım silinince | `id` |
| `xf` | yalnızca bir örneğin konumu değişince | `id`, `m`, `ts` |
| `xfs` | aynı adımda birden çok örnek taşınınca | `items` [{`id`, `m`}], `ts` |
| `cam` | SketchUp kamerası değişince | `eye`, `target`, `up`, `fov` (dikey, derece), `persp` |
| `ready` | ilk gönderim bitince | `defs`, `tris`, `ms` |

İlk gönderim parça parça yapılır (kök önce, sonra alt tanımlar); görüntüleyici henüz
gelmemiş tanımlara boş yer tutucu koyar, tanım gelince doldurur.

## Görüntüleyici → eklenti

| `t` | Anlamı |
|---|---|
| `resync` | tüm sahneyi baştan gönder |
| `camera` | güncel SketchUp kamerasını gönder |

## Değişiklik nasıl ayırt ediliyor

`EntitiesObserver#onElementModified` bir grup/bileşen için gelirse önbellekteki
imzaya (tanım + malzeme + görünürlük) bakılır. Yalnızca matris değiştiyse hafif `xf`
gider; başka bir şey değiştiyse üst tanım yeniden gönderilir. Yüzey/çizgi değişiklikleri
sahibi olan tanımı "kirli" işaretler. Kirli işler 30 ms'lik zamanlayıcı adımında toplanıp
gönderilir; bir taşıma onlarca olay üretse bile tek mesaj gider.

## Bilinen sınırlar (deneme sürümü)

- Doku (texture) yok; dokulu malzemeler ortalama renkleriyle gelir.
- Yumuşatılmış kenarlar düz gölgelenir (yüzey başına tek normal).
- Etiket görünürlüğü değişince tüm sahne yeniden gönderilir.
- Kökteki gruplanmamış geometri değişince kökün tamamı yeniden gönderilir.
- JSON metin protokolü; büyük modeller için ikili (binary) sürüm sonraki adım.
