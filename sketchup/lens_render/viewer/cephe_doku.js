// Cephe kaplama desenleri (v1 Adım 5): Lens'in kendisi ürettiği, indirme gerektirmeyen kaplamalar.
// Bir resim = bir panel (derz sağda ve altta yarım yarım değil, tek çizgi olarak: yan yana gelince tam derz).
// SketchUp'a png olarak gider (Kütüphane\Cephe), doku boyu panel ölçüsü (metre). Derz (mm) ve Ölçek
// (panel eni, m) değişince desen yeniden çizilir.

export const SIVA_RENK = [
  { id: 'cephe/lens/siva-beyaz', ad: 'Beyaz sıva', renk: [244, 242, 236] },
  { id: 'cephe/lens/siva-kirik-beyaz', ad: 'Kırık beyaz sıva', renk: [236, 230, 216] },
  { id: 'cephe/lens/siva-krem', ad: 'Krem sıva', renk: [234, 220, 190] },
  { id: 'cephe/lens/siva-bej', ad: 'Bej sıva', renk: [214, 196, 166] },
  { id: 'cephe/lens/siva-kum', ad: 'Kum rengi sıva', renk: [200, 182, 144] },
  { id: 'cephe/lens/siva-acik-gri', ad: 'Açık gri sıva', renk: [204, 204, 200] },
  { id: 'cephe/lens/siva-gri', ad: 'Gri sıva', renk: [150, 152, 150] },
  { id: 'cephe/lens/siva-antrasit', ad: 'Antrasit sıva', renk: [72, 74, 78] },
  { id: 'cephe/lens/siva-somon', ad: 'Somon sıva', renk: [226, 172, 142] },
  { id: 'cephe/lens/siva-kiremit', ad: 'Kiremit sıva', renk: [180, 98, 72] },
  { id: 'cephe/lens/siva-sari', ad: 'Açık sarı sıva', renk: [236, 214, 150] },
  { id: 'cephe/lens/siva-adacayi', ad: 'Adaçayı sıva', renk: [168, 180, 152] },
].map((o) => ({ ...o, tur: 'cephe', kategori: 'siva', duz: true, r: 0.9 }));

// tip: kompozit (düz, ince derz), laminat (ahşap damarlı), siding (yatay bindirme tahta), boardex (vida izli),
// prekast (beton lekeli), tas (söve, ince benekli).
export const KAPLAMA_URET = [
  { id: 'cephe/lens/kompozit-antrasit', ad: 'Kompozit antrasit', tip: 'kompozit', renk: [64, 66, 70], panel: [1.2, 0.6], derz: 10, r: 0.35 },
  { id: 'cephe/lens/kompozit-gumus', ad: 'Kompozit gümüş', tip: 'kompozit', renk: [176, 180, 184], panel: [1.2, 0.6], derz: 10, r: 0.3 },
  { id: 'cephe/lens/kompozit-beyaz', ad: 'Kompozit beyaz', tip: 'kompozit', renk: [234, 234, 230], panel: [1.2, 0.6], derz: 10, r: 0.35 },
  { id: 'cephe/lens/kompozit-bronz', ad: 'Kompozit bronz', tip: 'kompozit', renk: [118, 92, 62], panel: [1.2, 0.6], derz: 10, r: 0.35 },
  { id: 'cephe/lens/laminat-ceviz', ad: 'Kompakt laminat ceviz', tip: 'laminat', renk: [120, 82, 52], panel: [1.5, 0.6], derz: 8, r: 0.5 },
  { id: 'cephe/lens/laminat-mese', ad: 'Kompakt laminat meşe', tip: 'laminat', renk: [180, 140, 94], panel: [1.5, 0.6], derz: 8, r: 0.5 },
  { id: 'cephe/lens/laminat-antrasit', ad: 'Kompakt laminat antrasit', tip: 'kompozit', renk: [70, 70, 72], panel: [1.5, 0.6], derz: 8, r: 0.55 },
  { id: 'cephe/lens/fibercement-gri', ad: 'Fibercement gri', tip: 'siding', renk: [160, 160, 156], panel: [1.2, 0.6], derz: 6, r: 0.8 },
  { id: 'cephe/lens/fibercement-krem', ad: 'Fibercement krem', tip: 'siding', renk: [222, 210, 184], panel: [1.2, 0.6], derz: 6, r: 0.8 },
  { id: 'cephe/lens/boardex', ad: 'Boardex', tip: 'boardex', renk: [212, 210, 202], panel: [1.2, 1.2], derz: 4, r: 0.85 },
  { id: 'cephe/lens/prekast-beyaz', ad: 'Prekast beyaz', tip: 'prekast', renk: [222, 220, 212], panel: [3.0, 1.5], derz: 15, r: 0.85 },
  { id: 'cephe/lens/prekast-gri', ad: 'Prekast gri', tip: 'prekast', renk: [168, 166, 160], panel: [3.0, 1.5], derz: 15, r: 0.85 },
  { id: 'cephe/lens/sove-bej', ad: 'Söve bej taş', tip: 'tas', renk: [216, 198, 166], panel: [0.6, 0.3], derz: 3, r: 0.7 },
  { id: 'cephe/lens/sove-beyaz', ad: 'Söve beyaz', tip: 'tas', renk: [236, 234, 228], panel: [0.6, 0.3], derz: 3, r: 0.6 },
].map((o) => ({ ...o, tur: 'cephe', kategori: 'kaplama' }));

function rastgele(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const kirp = (v) => Math.max(0, Math.min(255, Math.round(v)));
const rgb = (c, k = 1) => `rgb(${kirp(c[0] * k)},${kirp(c[1] * k)},${kirp(c[2] * k)})`;

/** Desen: { canvas, w, h } (w, h metre). derz mm, olcek panel eni (m); boş bırakılırsa öğenin değerleri. */
export function desen(oge, { derz = oge.derz ?? 6, olcek = null, boyut = 512 } = {}) {
  const [pw, ph] = oge.panel || [1, 1];
  const w = olcek > 0 ? olcek : pw;
  const h = w * (ph / pw);
  const W = pw >= ph ? boyut : Math.max(64, Math.round(boyut * pw / ph));
  const H = pw >= ph ? Math.max(64, Math.round(boyut * ph / pw)) : boyut;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const r = rastgele([...oge.id].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7));
  const pxm = W / w; // metre başına piksel
  const dz = Math.max(1, Math.round((derz / 1000) * pxm));
  g.fillStyle = rgb(oge.renk);
  g.fillRect(0, 0, W, H);
  const lekeler = (n, en, guc) => {
    for (let i = 0; i < n; i++) {
      const x = r() * W, y = r() * H, rr = en * (0.3 + r());
      const k = 1 + (r() - 0.5) * guc;
      const gr = g.createRadialGradient(x, y, 0, x, y, rr);
      gr.addColorStop(0, rgb(oge.renk, k).replace('rgb', 'rgba').replace(')', ',0.5)'));
      gr.addColorStop(1, rgb(oge.renk, k).replace('rgb', 'rgba').replace(')', ',0)'));
      g.fillStyle = gr;
      g.fillRect(x - rr, y - rr, rr * 2, rr * 2);
    }
  };
  const benek = (n, guc, boy = 1) => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = rgb(oge.renk, 1 + (r() - 0.5) * guc);
      g.fillRect(r() * W, r() * H, boy, boy);
    }
  };
  switch (oge.tip) {
    case 'laminat': {
      for (let y = 0; y < H; y += 2) {
        const k = 1 + 0.07 * Math.sin(y * 0.09 + Math.sin(y * 0.013) * 4) + (r() - 0.5) * 0.05;
        g.fillStyle = rgb(oge.renk, k);
        g.fillRect(0, y, W, 2);
      }
      for (let i = 0; i < 40; i++) { g.fillStyle = rgb(oge.renk, 0.85); g.fillRect(r() * W, r() * H, 20 + r() * 80, 1); }
      break;
    }
    case 'siding': {
      // Panel yüksekliğinde üç bindirme tahta: üstü açık, altı gölgeli.
      const n = 3, th = H / n;
      for (let i = 0; i < n; i++) {
        const y0 = i * th;
        const gr = g.createLinearGradient(0, y0, 0, y0 + th);
        gr.addColorStop(0, rgb(oge.renk, 1.06));
        gr.addColorStop(0.85, rgb(oge.renk, 0.96));
        gr.addColorStop(1, rgb(oge.renk, 0.7));
        g.fillStyle = gr;
        g.fillRect(0, y0, W, th);
        g.fillStyle = rgb(oge.renk, 0.45);
        g.fillRect(0, y0 + th - dz, W, dz);
      }
      benek(W * H / 60, 0.08);
      return { canvas: c, w, h };
    }
    case 'boardex': {
      benek(W * H / 20, 0.07);
      g.fillStyle = rgb(oge.renk, 0.55);
      const ad = 0.3 * pxm;
      for (let x = ad / 2; x < W; x += ad) for (let y = ad / 2; y < H; y += ad) { g.beginPath(); g.arc(x, y, Math.max(1, pxm * 0.004), 0, Math.PI * 2); g.fill(); }
      break;
    }
    case 'prekast': lekeler(60, W / 6, 0.12); benek(W * H / 25, 0.1); break;
    case 'tas': lekeler(30, W / 5, 0.1); benek(W * H / 8, 0.14); break;
    default: benek(W * H / 40, 0.03); // kompozit: düz, çok hafif
  }
  if (oge.tip !== 'siding') {
    g.fillStyle = rgb(oge.renk, 0.35);
    g.fillRect(W - dz, 0, dz, H);
    g.fillRect(0, H - dz, W, dz);
    // Derzin bir yanı hafif aydınlık (kalınlık izlenimi).
    g.fillStyle = rgb(oge.renk, 1.08);
    g.fillRect(0, 0, W, 1);
    g.fillRect(0, 0, 1, H);
  }
  return { canvas: c, w, h };
}

/** Kart resmi: küçük desen (dataURL). */
const onizlemeler = new Map();
export function onizleme(oge) {
  if (oge.duz) return null;
  if (!onizlemeler.has(oge.id)) onizlemeler.set(oge.id, desen(oge, { boyut: 176 }).canvas.toDataURL('image/png'));
  return onizlemeler.get(oge.id);
}

/** SketchUp'a gidecek üretim bilgisi (mat_uygula uret alanı). */
export function uretBilgisi(oge, ayar = {}) {
  if (oge.duz) return { id: oge.id, ad: oge.ad, renk: oge.renk, r: oge.r };
  const d = desen(oge, ayar);
  return { id: oge.id, ad: oge.ad, renk: oge.renk, r: oge.r, png: d.canvas.toDataURL('image/png'), w: +d.w.toFixed(4), h: +d.h.toFixed(4), derz: ayar.derz ?? oge.derz };
}
