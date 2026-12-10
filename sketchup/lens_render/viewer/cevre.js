// Çevre (1.3.0, Özcan 09.12 "yollar ve 3b binalar", 1. yol: OpenStreetMap). Seçilen noktanın çevresindeki yollar,
// kaldırımlar, yeşil alanlar ve bina tabanları ücretsiz OpenStreetMap verisinden (Overpass) indirilir. Binalar kat
// sayısına göre yükseltilmiş sade beyaz kütle, yollar asfalt + kaldırım + orta şerit çizgisi olarak çizilir.
// Her şey yalnız Lens'te durur (KURAL 07.12): SketchUp veriyi .skp içinde gizli not ("lens_cevre") olarak saklar,
// "SketchUp'a gönder" seçenektir.
//
// Veri (yerel doğu/kuzey metre, onda bir metre tamsayı; başlangıç lat/lon noktası):
//   { v: 1, lat, lon, ox, oy, r, kaynak: 'su' | 'elle', tarih,
//     b: [[yükseklik_dm, dış halka[x,y,...], iç halka?...]],       // binalar (dış saat yönü tersine)
//     y: [[tür 'a'|'p'|'o', en_dm, kaldırım 0/1, orta çizgi 0/1, [x,y,...]]],   // yollar
//     a: [[tür 'y'|'s'|'k'|'p', [x,y,...]]] }                        // yeşil, su, kum, yaya alanı
// Model yerleşimi: (lat, lon) noktası modelde (ox, oy)'a oturur; kuzey Lens'in kuzeyinden (yeşil eksenden saat
// yönünde) gelir. Modelin kendi alanındaki (kutusundaki) binalar çizilmez, yollar orada kesilir.

import * as THREE from 'three';

const D = Math.PI / 180;
const R_DUNYA = 6378137;
export const ADRESLER = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
export const YARICAPLAR = [250, 500, 1000];

// ---------------------------------------------------------------- konum
/** Yapıştırılan yazıdan enlem/boylam: "41.0422, 29.0083", "41,0422 29,0083", Google Haritalar bağlantısı
 * (…/@41.04,29.00,17z ya da !3d41.04!4d29.00), derece-dakika-saniye (41°02'32"N 29°00'30"E). */
export function konumCoz(metin) {
  const s = String(metin || '').trim();
  if (!s) return null;
  const ok = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 && (a || b) ? { lat: a, lon: b } : null);
  let m = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(s);
  if (m) return ok(+m[1], +m[2]);
  m = /[@=](-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/.exec(s);
  if (m) return ok(+m[1], +m[2]);
  const dms = [...s.matchAll(/(\d{1,3})\s*°\s*(\d{1,2})?\s*['′]?\s*(\d{1,2}(?:[.,]\d+)?)?\s*(?:"|″|'')?\s*([NSEWKGDB])/gi)];
  if (dms.length >= 2) {
    const v = (x) => {
      const d = +x[1] + (+(x[2] || 0)) / 60 + (+(String(x[3] || 0).replace(',', '.'))) / 3600;
      return /[SWGB]/i.test(x[4]) ? -d : d; // G: güney, B: batı
    };
    const [a, b] = [dms[0], dms[1]];
    return /[NSKG]/i.test(a[4]) ? ok(v(a), v(b)) : ok(v(b), v(a));
  }
  m = /(-?\d{1,2}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)/.exec(s);
  if (m) return ok(+m[1], +m[2]);
  m = /(-?\d{1,2},\d+)\s*[;\s]\s*(-?\d{1,3},\d+)/.exec(s);
  if (m) return ok(+m[1].replace(',', '.'), +m[2].replace(',', '.'));
  return null;
}

// ---------------------------------------------------------------- indirme
export function sorgu(lat, lon, r) {
  // Kare alan (kenar 2r): güney, batı, kuzey, doğu.
  const dla = r / (R_DUNYA * D), dlo = r / (R_DUNYA * D * Math.cos(lat * D));
  const a = `(${(lat - dla).toFixed(6)},${(lon - dlo).toFixed(6)},${(lat + dla).toFixed(6)},${(lon + dlo).toFixed(6)})`;
  return `[out:json][timeout:90];(way["building"]${a};relation["building"]["type"="multipolygon"]${a};way["highway"]${a};`
    + `way["leisure"~"^(park|garden|playground|pitch|common)$"]${a};`
    + `way["landuse"~"^(grass|forest|meadow|recreation_ground|village_green|cemetery|orchard|vineyard|allotments)$"]${a};`
    + `way["natural"~"^(water|wood|scrub|grassland|heath|beach|sand)$"]${a};way["waterway"="riverbank"]${a};);out geom;`;
}

/** Overpass'tan ham JSON. Sırayla adresler denenir; hepsi düşerse hata fırlar. */
export async function indir(lat, lon, r, { fetchFn = fetch, sure = 100000 } = {}) {
  let son = null;
  for (const adres of ADRESLER) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const z = ctl ? setTimeout(() => ctl.abort(), sure) : 0;
    try {
      const yanit = await fetchFn(adres, { method: 'POST', body: new URLSearchParams({ data: sorgu(lat, lon, r) }), signal: ctl?.signal });
      if (!yanit.ok) { son = new Error(`HTTP ${yanit.status}`); continue; }
      return await yanit.json();
    } catch (e) {
      son = e;
    } finally {
      clearTimeout(z);
    }
  }
  throw son || new Error('indirilemedi');
}

// ---------------------------------------------------------------- çözümleme
const sayi = (s) => { const m = /^\s*(\d+(?:[.,]\d+)?)/.exec(String(s ?? '')); return m ? parseFloat(m[1].replace(',', '.')) : NaN; };
const KUCUK_BINA = new Set(['garage', 'garages', 'shed', 'hut', 'kiosk', 'cabin', 'carport', 'toilets', 'container', 'service', 'roof', 'bunker', 'gatehouse', 'greenhouse']);
function yukseklik(t) {
  let h = sayi(t.height);
  if (h > 0 && /ft|'/.test(t.height)) h *= 0.3048;
  if (!(h > 0)) {
    const k = sayi(t['building:levels']);
    if (k > 0) h = k * 3.2 + (sayi(t['roof:levels']) > 0 ? sayi(t['roof:levels']) * 2.4 : 0);
  }
  if (!(h > 0)) h = t.building === 'roof' || t.building === 'carport' ? 4 : KUCUK_BINA.has(t.building) ? 3.2 : t.building === 'house' || t.building === 'detached' ? 6.5 : 9.6;
  return Math.min(450, Math.max(2.5, h));
}

const ARAC = { motorway: [14, 'o'], trunk: [12, 'o'], primary: [11, 'a'], secondary: [9, 'a'], tertiary: [7.5, 'a'], unclassified: [6, 'a'], residential: [6, 'a'], living_street: [5, 'a'], road: [6, 'a'], busway: [7, 'a'], service: [4, 'a'],
  motorway_link: [6, 'o'], trunk_link: [6, 'o'], primary_link: [6, 'a'], secondary_link: [6, 'a'], tertiary_link: [5.5, 'a'], track: [3, 'p'] };
const YAYA = { pedestrian: 5, footway: 2, path: 1.8, cycleway: 2, steps: 2.2, bridleway: 2 };
const KALDIRIMSIZ = new Set(['motorway', 'trunk', 'motorway_link', 'trunk_link', 'service', 'track', 'busway']);
const CIZGILI = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'trunk', 'road']);

function alanTuru(t) {
  if (t.natural === 'water' || t.waterway === 'riverbank') return 's';
  if (t.natural === 'beach' || t.natural === 'sand') return 'k';
  if (t.leisure || t.landuse || t.natural) return 'y';
  return null;
}

function alanHesap(p) { let s = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) s += (p[j][0] - p[i][0]) * (p[j][1] + p[i][1]); return s / 2; }
function temizHalka(p) {
  const q = [];
  for (const v of p) { const s = q[q.length - 1]; if (!s || Math.abs(s[0] - v[0]) > 0.05 || Math.abs(s[1] - v[1]) > 0.05) q.push(v); }
  while (q.length > 1 && Math.abs(q[0][0] - q[q.length - 1][0]) < 0.05 && Math.abs(q[0][1] - q[q.length - 1][1]) < 0.05) q.pop();
  return q.length >= 3 ? q : null;
}
const kapali = (g) => g.length > 3 && g[0] && g[g.length - 1] && g[0].lat === g[g.length - 1].lat && g[0].lon === g[g.length - 1].lon;
function noktaIcinde(x, y, p) {
  let ic = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) ic = !ic;
  }
  return ic;
}
// Çok parçalı ilişkinin üye yollarını uç uca ekleyip kapalı halkalar yapar.
function halkalar(uyeler, xy) {
  const parcalar = uyeler.map((m) => m.geometry.filter(Boolean));
  const out = [];
  while (parcalar.length) {
    let h = parcalar.shift().slice();
    let ilerledi = true;
    while (!kapali(h) && ilerledi) {
      ilerledi = false;
      const son = h[h.length - 1];
      for (let i = 0; i < parcalar.length; i++) {
        const p = parcalar[i];
        const es = (a, b) => a && b && a.lat === b.lat && a.lon === b.lon;
        if (es(p[0], son)) h = h.concat(p.slice(1));
        else if (es(p[p.length - 1], son)) h = h.concat(p.slice(0, -1).reverse());
        else continue;
        parcalar.splice(i, 1);
        ilerledi = true;
        break;
      }
    }
    if (kapali(h)) out.push(h.map(xy));
  }
  return out;
}

// Sutherland–Hodgman: halka kare alana [-r, r]² kırpılır.
function kirpKare(p, r) {
  let q = p;
  const kenarlar = [[0, 1, -r], [0, -1, -r], [1, 1, -r], [1, -1, -r]]; // eksen, yön, eşik: yön·v >= eşik içeride
  for (const [e, s, esik] of kenarlar) {
    if (!q.length) break;
    const g = q; q = [];
    const ic = (v) => s * v[e] >= esik;
    for (let i = 0; i < g.length; i++) {
      const a = g[i], b = g[(i + 1) % g.length];
      const ia = ic(a), ib = ic(b);
      if (ia) q.push(a);
      if (ia !== ib) { const t = (esik - s * a[e]) / (s * b[e] - s * a[e]); q.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
  }
  return q.length >= 3 ? q : null;
}
// Liang–Barsky: [a, b] parçasının kutu içindeki aralığı (t0, t1) ya da null.
function kutuAraligi(ax, ay, bx, by, x0, y0, x1, y1) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dy = by - ay;
  for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return null; if (t > t0) t0 = t; } else { if (t < t0) return null; if (t < t1) t1 = t; }
  }
  return [t0, t1];
}
// Çoklu çizginin kutu içindeki (icerisi=true) ya da dışındaki parçaları.
function cizgiKes(p, kutu, icerisi, donustur = (v) => v) {
  const out = [];
  let cur = null;
  const ekle = (v) => { if (!cur) { cur = [v]; out.push(cur); } else cur.push(v); };
  const bitir = () => { cur = null; };
  for (let i = 0; i + 1 < p.length; i++) {
    const a = p[i], b = p[i + 1];
    const A = donustur(a), B = donustur(b);
    const ar = kutuAraligi(A[0], A[1], B[0], B[1], kutu[0], kutu[1], kutu[2], kutu[3]);
    const nok = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const araliklar = icerisi ? (ar ? [ar] : []) : !ar ? [[0, 1]] : [[0, ar[0]], [ar[1], 1]].filter(([u, v]) => v - u > 1e-6);
    for (const [u, v] of araliklar) {
      if (cur && u > 1e-6) bitir();
      if (!cur) ekle(nok(u));
      ekle(nok(v));
      if (v < 1 - 1e-6) bitir();
    }
    if (!araliklar.length) bitir();
  }
  return out.filter((c) => c.length >= 2);
}

const tamsayi = (p) => { const o = new Array(p.length * 2); for (let i = 0; i < p.length; i++) { o[2 * i] = Math.round(p[i][0] * 10); o[2 * i + 1] = Math.round(p[i][1] * 10); } return o; };
const noktalar = (a) => { const o = []; for (let i = 0; i + 1 < a.length; i += 2) o.push([a[i] / 10, a[i + 1] / 10]); return o; };

/** Overpass JSON'u -> saklanan sade veri (bkz. baştaki açıklama). */
export function cozumle(json, lat, lon, r) {
  const kx = Math.cos(lat * D) * R_DUNYA * D, ky = R_DUNYA * D;
  const xy = (g) => [(g.lon - lon) * kx, (g.lat - lat) * ky];
  const b = [], y = [], a = [];
  const kare = [-r, -r, r, r];
  const binaEkle = (dis, icler, t) => {
    let d = temizHalka(dis);
    if (!d) return;
    const A = alanHesap(d);
    if (Math.abs(A) < 3) return;
    if (A < 0) d = d.reverse();
    let cx = 0, cy = 0;
    for (const v of d) { cx += v[0]; cy += v[1]; }
    cx /= d.length; cy /= d.length;
    if (Math.abs(cx) > r || Math.abs(cy) > r) return;
    const kayit = [Math.round(yukseklik(t) * 10), tamsayi(d)];
    for (const h of icler) {
      let q = temizHalka(h);
      if (!q) continue;
      if (alanHesap(q) > 0) q = q.reverse();
      kayit.push(tamsayi(q));
    }
    b.push(kayit);
  };
  for (const e of json?.elements || []) {
    const t = e.tags || {};
    if (e.type === 'way' && Array.isArray(e.geometry)) {
      const g = e.geometry.filter(Boolean);
      if (g.length < 2) continue;
      if (t.building && t.building !== 'no') {
        if (kapali(g) && !(sayi(t.layer) < 0 && t.location === 'underground')) binaEkle(g.map(xy), [], t);
        continue;
      }
      if (t.highway) {
        if (t.tunnel && t.tunnel !== 'no') continue;
        if (/^(proposed|construction|platform|bus_stop|elevator|corridor|raceway|abandoned|razed)$/.test(t.highway) || t.indoor === 'yes') continue;
        const p = g.map(xy);
        if (t.area === 'yes' && kapali(g)) {
          const q = temizHalka(p);
          const k = q && kirpKare(q, r);
          if (k) a.push(['p', tamsayi(k)]);
          continue;
        }
        const arac = ARAC[t.highway];
        const yaya = YAYA[t.highway];
        if (!arac && !yaya) continue;
        let w = sayi(t.width);
        if (!(w > 0) && arac && sayi(t.lanes) > 0) w = sayi(t.lanes) * 3.2;
        if (!(w > 0)) w = arac ? (t.highway === 'service' && /parking_aisle|driveway|alley/.test(t.service || '') ? 3.5 : arac[0]) : yaya;
        w = Math.min(40, Math.max(1, w));
        const tur = arac ? arac[1] : 'p';
        const kaldirim = arac && !KALDIRIMSIZ.has(t.highway) && !/^(no|none)$/.test(t.sidewalk || '') ? 1 : 0;
        const tekYon = t.oneway === 'yes' || t.oneway === '1' || t.junction === 'roundabout';
        const cizgi = arac && CIZGILI.has(t.highway) && !tekYon && w >= 6 ? 1 : 0;
        for (const parca of cizgiKes(p, kare, true)) y.push([tur, Math.round(w * 10), kaldirim, cizgi, tamsayi(parca)]);
        continue;
      }
      const tur = alanTuru(t);
      if (tur && kapali(g)) {
        const q = temizHalka(g.map(xy));
        const k = q && kirpKare(q, r);
        if (k) a.push([tur, tamsayi(k)]);
      }
    } else if (e.type === 'relation' && t.building && Array.isArray(e.members)) {
      const uyeler = e.members.filter((m) => m.type === 'way' && Array.isArray(m.geometry));
      const dislar = halkalar(uyeler.filter((m) => m.role !== 'inner'), xy);
      const icler = halkalar(uyeler.filter((m) => m.role === 'inner'), xy);
      for (const d of dislar) binaEkle(d, icler.filter((h) => noktaIcinde(h[0][0], h[0][1], d)), t);
    }
  }
  // Yeşilin üstünde su, onların üstünde yaya alanı çizilsin (aynı yükseklikte sıra).
  const sira = { y: 0, k: 1, s: 2, p: 3 };
  a.sort((u, v) => sira[u[0]] - sira[v[0]]);
  return { v: 1, lat, lon, r, b, y, a };
}

/** Panelde gösterilen özet: bina sayısı, yol uzunluğu (km). */
export function ozet(d) {
  if (!d) return null;
  let km = 0;
  for (const [tur, , , , p] of d.y || []) {
    if (tur === 'p') continue;
    for (let i = 2; i + 1 < p.length; i += 2) km += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 10000;
  }
  return { bina: (d.b || []).length, km };
}

// ---------------------------------------------------------------- çizim
// uv / renk: doku koordinatı ve köşe rengi de taşır (v() o anki this.uv ve this.renk'i yazar). Binaların üçgen
// aralıkları (araliklar: [ilk üçgen, bina sırası]) tıklanan binayı bulmak için.
class Yapici {
  constructor({ uv = false, renk = false } = {}) {
    this.P = []; this.N = []; this.I = [];
    this.U = uv ? [] : null; this.C = renk ? [] : null;
    this.uv = [0, 0]; this.renk = [1, 1, 1];
    this.araliklar = [];
  }
  get n() { return this.P.length / 3; }
  v(x, y, z, nx = 0, ny = 0, nz = 1) {
    this.P.push(x, y, z); this.N.push(nx, ny, nz);
    if (this.U) this.U.push(this.uv[0], this.uv[1]);
    if (this.C) this.C.push(this.renk[0], this.renk[1], this.renk[2]);
    return this.n - 1;
  }
  bina(i) { if (this.araliklar.length && this.araliklar[this.araliklar.length - 1][0] === this.I.length / 3) this.araliklar.pop(); this.araliklar.push([this.I.length / 3, i]); }
  geometri() {
    if (!this.I.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    if (this.U) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2));
    if (this.C) g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.I, 1) : new THREE.Uint16BufferAttribute(this.I, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

// Çoklu çizgiye en w şerit (yukarı bakan): sol ve sağ kenar noktaları. Köşelerde gönye, sivri açıda sınırlı.
function seritKose(p, w) {
  const h = w / 2;
  const L = [], R = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[Math.min(p.length - 1, i + 1)];
    let d1x = b[0] - a[0], d1y = b[1] - a[1], d2x = c[0] - b[0], d2y = c[1] - b[1];
    const l1 = Math.hypot(d1x, d1y) || 1, l2 = Math.hypot(d2x, d2y) || 1;
    d1x /= l1; d1y /= l1; d2x /= l2; d2y /= l2;
    if (i === 0) { d1x = d2x; d1y = d2y; }
    if (i === p.length - 1) { d2x = d1x; d2y = d1y; }
    let tx = d1x + d2x, ty = d1y + d2y;
    const lt = Math.hypot(tx, ty);
    if (lt < 1e-6) { tx = d1x; ty = d1y; } else { tx /= lt; ty /= lt; }
    const nx = -ty, ny = tx;
    const k = h / Math.max(0.35, nx * -d1y + ny * d1x);
    L.push([b[0] + nx * k, b[1] + ny * k]);
    R.push([b[0] - nx * k, b[1] - ny * k]);
  }
  return [L, R];
}
function serit(Y, p, w, z) {
  if (p.length < 2) return;
  const [Lk, Rk] = seritKose(p, w);
  const L = Lk.map((v) => Y.v(v[0], v[1], z)), R = Rk.map((v) => Y.v(v[0], v[1], z));
  for (let i = 0; i + 1 < p.length; i++) Y.I.push(R[i], R[i + 1], L[i + 1], R[i], L[i + 1], L[i]);
}

// Kesik çizgi: uçlardan "bos" metre içeride, "dolu"/"ara" metrelik parçalar.
function kesikler(p, dolu, ara, bos) {
  let top = 0;
  const uz = [];
  for (let i = 0; i + 1 < p.length; i++) { const l = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]); uz.push(l); top += l; }
  const out = [];
  const nokta = (s) => {
    let i = 0;
    while (i < uz.length - 1 && s > uz[i]) { s -= uz[i]; i++; }
    const t = uz[i] ? Math.min(1, s / uz[i]) : 0;
    return [p[i][0] + (p[i + 1][0] - p[i][0]) * t, p[i][1] + (p[i + 1][1] - p[i][1]) * t];
  };
  for (let s = bos; s + dolu <= top - bos; s += dolu + ara) out.push([nokta(s), nokta(s + dolu)]);
  return out;
}

function duzAlan(Y, p, z, delikler = []) {
  const kontur = p.map((v) => new THREE.Vector2(v[0], v[1]));
  const hs = delikler.map((h) => h.map((v) => new THREE.Vector2(v[0], v[1])));
  let tri;
  try { tri = THREE.ShapeUtils.triangulateShape(kontur, hs); } catch { return; }
  const tum = [...kontur, ...hs.flat()];
  const bas = Y.n;
  for (const v of tum) Y.v(v.x, v.y, z);
  // Yukarı bakan (saat yönü tersine) üçgenler.
  for (const [i, j, k] of tri) {
    const a = tum[i], b = tum[j], c = tum[k];
    const cr = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (cr >= 0) Y.I.push(bas + i, bas + j, bas + k); else Y.I.push(bas + i, bas + k, bas + j);
  }
}

// Duvarlar. uv: duvar doku koordinatı ({ vAlt, vUst, kenar(uzunluk) -> [u0, u1] }); yoksa Y.uv olduğu gibi.
function duvarYap(Y, h, halkalar, uv) {
  for (const halka of halkalar) {
    for (let i = 0; i < halka.length; i++) {
      const a = halka[i], b = halka[(i + 1) % halka.length];
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
      if (l < 1e-3) continue;
      const nx = dy / l, ny = -dx / l; // dış halka saat yönü tersine: dışa bakan
      const [u0, u1] = uv ? uv.kenar(l) : Y.uv;
      if (uv) Y.uv = [u0, uv.vAlt];
      const s = Y.v(a[0], a[1], 0, nx, ny, 0);
      if (uv) Y.uv = [u1, uv.vAlt];
      const t = Y.v(b[0], b[1], 0, nx, ny, 0);
      if (uv) Y.uv = [u1, uv.vUst];
      const u = Y.v(b[0], b[1], h, nx, ny, 0);
      if (uv) Y.uv = [u0, uv.vUst];
      const w = Y.v(a[0], a[1], h, nx, ny, 0);
      Y.I.push(s, t, u, s, u, w);
    }
  }
}
function binaYap(Y, h, dis, icler) {
  duzAlan(Y, dis, h, icler);
  duvarYap(Y, h, [dis, ...icler]);
}

// ---------------------------------------------------------------- cephe (1.3.3)
// Özcan 10.12 "diğer binalara görsel atamak": Cephe görünümünde her bina kat yüksekliğine göre pencere sıraları olan
// sade bir cephe giyer. Doku bir pencere modülü (BAY m en, KAT m kat); duvar doku koordinatı modül biriminde:
// her kenara tam sayıda modül sığar (pencere köşede kesilmez), kat sayısı yuvarlanır (en üst sıra çatıya oturur).
// Dört cephe tipi (kare pencere, boy pencere + korkuluk, şerit pencere, ikili küçük pencere), sekiz açık renk;
// bina sırasına göre sabit seçilir. Camlar dokunun alfasında (0,5): gündüz koyu cam, gece bir kısmı yanar.
const KAT = 3.2, BAY = 3.0;
const CEPHE_RENK = [[0.94, 0.92, 0.87], [0.96, 0.95, 0.93], [0.89, 0.85, 0.77], [0.86, 0.86, 0.84],
  [0.91, 0.83, 0.71], [0.88, 0.79, 0.73], [0.83, 0.85, 0.81], [0.93, 0.89, 0.80]];
const CATI_RENK = [0.62, 0.61, 0.59];
const dogrusal = (c) => { const k = new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); return [k.r, k.g, k.b]; };
/** Bina sırasından sabit sayı (aynı veri her açılışta aynı görünür). */
function karis(i) { let x = (i + 1) * 2654435761 >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13; return x >>> 0; }
export function cepheTipi(i, h) {
  const x = karis(i);
  if (h >= 30) return x % 10 < 7 ? 2 : 0;
  if (h < 8) return [0, 3, 1][x % 3];
  return [0, 1, 3, 0, 2][x % 5];
}
const PENCERE = [
  [[0.29, 0.71, 0.28, 0.73]],
  [[0.34, 0.66, 0.05, 0.74]],
  [[0, 1, 0.3, 0.75]],
  [[0.15, 0.37, 0.32, 0.72], [0.63, 0.85, 0.32, 0.72]],
];
const dokular = new Map();
function cepheDokusu(tip, aniz) {
  if (dokular.has(tip)) return dokular.get(tip);
  const N = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d');
  const y = (v) => (1 - v) * N;
  const kutu = (u0, u1, v0, v1, renk) => { g.fillStyle = renk; g.fillRect(u0 * N, y(v1), (u1 - u0) * N, (v1 - v0) * N); };
  kutu(0, 1, 0, 1, 'rgb(246,245,242)');
  // İnce sıva dokusu (çok hafif).
  for (let k = 0; k < 900; k++) { const c = 238 + ((k * 37) % 14); g.fillStyle = `rgb(${c},${c},${c - 2})`; g.fillRect((k * 97) % N, (k * 61) % N, 2, 2); }
  kutu(0, 1, 0, 0.035, 'rgb(226,224,220)'); // döşeme bandı
  for (const [u0, u1, v0, v1] of PENCERE[tip]) {
    const tam = u0 === 0 && u1 === 1;
    if (!tam) kutu(u0 - 0.025, u1 + 0.025, v0 - 0.03, v0, 'rgb(222,220,215)'); // denizlik
    kutu(u0, u1, v0, v1, 'rgb(208,208,205)'); // kasa
    const c = 3 / N;
    const [a0, a1] = tam ? [u0, u1] : [u0 + c, u1 - c];
    g.clearRect(a0 * N, y(v1 - c), (a1 - a0) * N, (v1 - v0 - 2 * c) * N);
    const gr = g.createLinearGradient(0, y(v1), 0, y(v0));
    gr.addColorStop(0, 'rgba(128,142,156,0.5)');
    gr.addColorStop(1, 'rgba(60,72,86,0.5)');
    g.fillStyle = gr;
    g.fillRect(a0 * N, y(v1 - c), (a1 - a0) * N, (v1 - v0 - 2 * c) * N);
    if (tam) { kutu(0, 4 / N, v0, v1, 'rgb(208,208,205)'); kutu(0.5 - 2 / N, 0.5 + 2 / N, v0, v1, 'rgb(208,208,205)'); }
    else kutu((u0 + u1) / 2 - 1.5 / N, (u0 + u1) / 2 + 1.5 / N, v0, v1, 'rgb(208,208,205)'); // orta kayıt
  }
  if (tip === 1) { // korkuluk
    kutu(0.3, 0.7, 0.29, 0.31, 'rgb(70,72,76)');
    for (let u = 0.31; u < 0.7; u += 0.035) kutu(u, u + 0.007, 0.05, 0.29, 'rgb(70,72,76)');
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniz;
  dokular.set(tip, t);
  return t;
}
/** Cephe malzemesi: cam (doku alfası) gündüz koyu, gece bir kısmı sıcak ışıkla yanar (pencere başına rastgele). */
function cepheMalzemesi(patchMaterial, tip, aniz) {
  const m = patchMaterial(new THREE.MeshStandardMaterial({ map: cepheDokusu(tip, aniz), vertexColors: true, roughness: 0.86, metalness: 0 }));
  const ana = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    ana(sh, r);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
      float lensCam = smoothstep(0.85, 0.6, diffuseColor.a);
      diffuseColor.a = 1.0;`)
      .replace('#include <opaque_fragment>', `if (uLensGece > 0.001 && lensCam > 0.01) {
        // Köşe rengi aradeğerlemede titrer: tohum tamsayıya yuvarlanır (yoksa pencere içinde çizgi çizgi yanar).
        vec3 lensT = vec3(floor(vMapUv), floor(vColor.r * 255.0 + 0.5) + floor(vColor.b * 255.0 + 0.5) * 0.37);
        float lensH = fract(sin(dot(lensT, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        if (lensH < uLensPencere) outgoingLight += vec3(1.0, 0.72, 0.42) * (0.15 + 0.15 * fract(lensH * 91.7)) * uLensGece * lensCam * lensCam;
      }
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'lens-cevre-cephe-1';
  return m;
}
/** Cephe tipinin duvar doku koordinatı. Alçak yapı (< 2,2 m: garaj, sundurma) penceresiz. */
function cepheUv(tip, h, tohum) {
  const k = Math.max(1, Math.round(h / KAT));
  if (h < 2.2) return { vAlt: 0.6, vUst: 0.6, kenar: () => [0.03, 0.03] };
  let cum = tohum % 61;
  return {
    vAlt: 0, vUst: k,
    kenar(l) {
      if (tip !== 2 && l < 1.6) return [0.03, 0.03];
      const n = tip === 2 ? l / BAY : Math.max(1, Math.round(l / BAY));
      const a = cum;
      cum += Math.ceil(n);
      return [a, a + n];
    },
  };
}
/** Boyanan bina: doku koordinatı metre (malzemenin kendi ölçeği: repeat = 1 / doku boyu), çevre boyunca sürekli. */
function metreUv(h) {
  let cum = 0;
  return { vAlt: 0, vUst: h, kenar(l) { const a = cum; cum += l; return [a, a + l]; } };
}

const RENK = {
  bina: [0.93, 0.925, 0.91], asfalt: [0.2, 0.205, 0.215], kaldirim: [0.66, 0.65, 0.62], yaya: [0.74, 0.71, 0.66],
  cizgi: [0.93, 0.93, 0.9], yesil: [0.38, 0.52, 0.29], su: [0.27, 0.45, 0.56], kum: [0.86, 0.79, 0.62],
};

// malzemeAl(anahtar): boyanan binanın malzemesi ('l:' kütüphane, 'm:' model, 'u:' cephe deseni); yoksa null.
export function createCevre({ scene, patchMaterial, modelKutusu = () => null, kuzey = () => 0, degisti = () => {}, malzemeAl = () => null, aniz = 4 }) {
  const kok = new THREE.Group();
  kok.name = 'lens-cevre';
  scene.add(kok);
  const katmanlar = { bina: true, yol: true, alan: true };
  const malz = {};
  const yap = (ad, ust, r = 0.92) => {
    const [cr, cg, cb] = RENK[ad];
    const m = patchMaterial(new THREE.MeshStandardMaterial({ roughness: r, metalness: 0 }));
    m.color.setRGB(cr, cg, cb, THREE.SRGBColorSpace);
    if (ust) { m.polygonOffset = true; m.polygonOffsetFactor = -ust; m.polygonOffsetUnits = -ust * 2; }
    return (malz[ad] = m);
  };
  yap('bina', 0, 0.9); yap('kaldirim', 2); yap('yaya', 2); yap('asfalt', 3, 0.95); yap('cizgi', 4, 0.7);
  yap('yesil', 1); yap('su', 1, 0.25); yap('kum', 1);
  let cepheMalz = null; // ilk Cephe çiziminde kurulur
  malz.cati = patchMaterial(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }));
  let eksikMalzeme = false;
  let veri = null;
  let kesimAnahtar = '';
  let bekleyen = 0;

  function temizle() {
    for (const c of [...kok.children]) { kok.remove(c); c.geometry?.dispose(); }
  }

  // Modelin kendi alanı (dünya kutusu, xy): orada OSM binası çizilmez, yollar kesilir. Çok büyük kutu (arazili
  // model, coğrafi konum görüntüsü) kesmez.
  function kesim() {
    const k = modelKutusu();
    if (!k || k.isEmpty()) return null;
    const sx = k.max.x - k.min.x, sy = k.max.y - k.min.y;
    if (sx > 400 || sy > 400) return null;
    return [k.min.x - 0.5, k.min.y - 0.5, k.max.x + 0.5, k.max.y + 0.5];
  }
  // Yerel (doğu/kuzey) -> model xy.
  function donusum() {
    const th = (kuzey() || 0) * D, c = Math.cos(th), s = Math.sin(th);
    const ox = veri?.ox || 0, oy = veri?.oy || 0;
    return (v) => [ox + v[0] * c + v[1] * s, oy - v[0] * s + v[1] * c];
  }

  // Verinin çizilecek parçalarını sırayla verir (çizim ve SketchUp'a gönder aynı yoldan): modelin alanındaki
  // binalar atlanır, yollar orada kesilir. Yerel koordinatlar (doğu/kuzey, metre).
  function gez({ bina, serit: s, alan }) {
    const kes = kesim();
    const tr = donusum();
    const icinde = (v) => kes && v[0] >= kes[0] && v[0] <= kes[2] && v[1] >= kes[1] && v[1] <= kes[3];
    let gizli = 0;
    (veri.b || []).forEach(([hdm, dis, ...ic], i) => {
      const d = noktalar(dis);
      if (kes) {
        const m = d.map(tr);
        const kose = [[kes[0], kes[1]], [kes[2], kes[1]], [kes[2], kes[3]], [kes[0], kes[3]]];
        if (m.some(icinde) || kose.some((q) => noktaIcinde(q[0], q[1], m))) { gizli++; return; }
      }
      bina(hdm / 10, d, ic.map(noktalar), i);
    });
    // Önce kaldırımlar (altta), sonra asfalt, en üstte çizgi.
    for (const [tur, wdm, kald, cizgi, p] of veri.y || []) {
      const parcalar = kes ? cizgiKes(noktalar(p), kes, false, tr) : [noktalar(p)];
      const w = wdm / 10;
      for (const q of parcalar) {
        if (tur === 'p') { s('yaya', q, w, 0.05); continue; }
        if (kald) s('kaldirim', q, w + 2 * 1.8, 0.05);
        s('asfalt', q, w, 0.07);
        if (cizgi) for (const k of kesikler(q, 3, 5, 7)) s('cizgi', k, 0.15, 0.09);
      }
    }
    for (const [tur, p] of veri.a || []) alan(tur === 's' ? 'su' : tur === 'k' ? 'kum' : tur === 'p' ? 'yaya' : 'yesil', noktalar(p), tur === 'p' ? 0.04 : 0.03);
    return { kes, gizli };
  }

  function kur() {
    bekleyen = 0;
    temizle();
    if (!veri) { degisti(); return; }
    const Y = { bina: new Yapici(), asfalt: new Yapici(), kaldirim: new Yapici(), yaya: new Yapici(), cizgi: new Yapici(), yesil: new Yapici(), su: new Yapici(), kum: new Yapici() };
    const cephe = veri.gor !== 'kutle';
    const C = cephe ? [0, 1, 2, 3].map(() => new Yapici({ uv: true, renk: true })) : null;
    const cati = new Yapici({ renk: true });
    const boyali = new Map(); // anahtar -> [malzeme, Yapici]
    eksikMalzeme = false;
    if (cephe && !cepheMalz) cepheMalz = [0, 1, 2, 3].map((t) => cepheMalzemesi(patchMaterial, t, aniz));
    const binaCiz = (h, d, ic, i) => {
      const anahtar = boyasi(i);
      const m = anahtar && malzemeAl(anahtar);
      if (anahtar && !m) eksikMalzeme = true;
      const x = karis(i);
      if (m) {
        let b = boyali.get(anahtar);
        if (!b) boyali.set(anahtar, (b = [m, new Yapici({ uv: true })]));
        b[1].bina(i);
        duvarYap(b[1], h, [d, ...ic], metreUv(h));
      } else if (cephe) {
        const tip = cepheTipi(i, h), Yc = C[tip];
        Yc.bina(i);
        Yc.renk = dogrusal(CEPHE_RENK[(x >>> 8) % CEPHE_RENK.length]);
        duvarYap(Yc, h, [d, ...ic], cepheUv(tip, h, x >>> 4));
      } else {
        Y.bina.bina(i);
        binaYap(Y.bina, h, d, ic);
        return;
      }
      if (!cephe) { Y.bina.bina(i); duzAlan(Y.bina, d, h, ic); return; }
      const k = 0.93 + ((x >>> 16) % 13) / 100;
      cati.bina(i);
      cati.renk = dogrusal(CATI_RENK.map((c) => c * k));
      duzAlan(cati, d, h, ic);
    };
    const { kes, gizli } = gez({
      bina: binaCiz,
      serit: (ad, q, w, z) => serit(Y[ad], q, w, z),
      alan: (ad, p, z) => duzAlan(Y[ad], p, z),
    });
    kesimAnahtar = JSON.stringify([kes, kuzey(), veri.ox, veri.oy]);
    const ekle = (ad, katman, golge, y = Y[ad], mt = malz[ad]) => {
      const g = y.geometri();
      if (!g) return;
      const m = new THREE.Mesh(g, mt);
      m.name = `cevre-${ad}`;
      m.userData.katman = katman;
      if (katman === 'bina') m.userData.araliklar = y.araliklar;
      m.castShadow = golge;
      m.receiveShadow = true;
      m.visible = katmanlar[katman];
      m.matrixAutoUpdate = false;
      kok.add(m);
    };
    ekle('yesil', 'alan', false); ekle('kum', 'alan', false); ekle('su', 'alan', false);
    ekle('yaya', 'yol', false); ekle('kaldirim', 'yol', false); ekle('asfalt', 'yol', false); ekle('cizgi', 'yol', false);
    ekle('bina', 'bina', true);
    if (C) C.forEach((y, t) => ekle(`cephe${t}`, 'bina', true, y, cepheMalz[t]));
    ekle('cati', 'bina', true, cati, malz.cati);
    for (const [, [mt, y]] of boyali) ekle('boya', 'bina', true, y, mt);
    yerlestir();
    kok.userData.gizli = gizli;
    degisti();
  }
  function yerlestir() {
    kok.position.set(veri?.ox || 0, veri?.oy || 0, veri?.oz || 0);
    kok.rotation.set(0, 0, -(kuzey() || 0) * D);
    kok.updateMatrixWorld(true);
  }
  const yenile = () => { if (!bekleyen) bekleyen = requestAnimationFrame(kur); };
  /** Binanın boyası: tek tek (bm) ya da hepsi (bh); '' = kendi cephesi. */
  const boyasi = (i) => (veri?.bm && i in veri.bm ? veri.bm[i] : veri?.bh) || null;

  return {
    kok,
    /** SketchUp'tan (ya da indirince) gelen veri; null: çevre yok. */
    veri(d) {
      veri = d && Array.isArray(d.b) ? d : null;
      yenile();
    },
    get mevcut() { return veri; },
    get ozet() { return ozet(veri); },
    get gizli() { return kok.userData.gizli || 0; },
    /** Kuzey değişti: hemen döner; model alanı kesimi kısa beklemeyle yeniden yapılır. */
    kuzeyDegisti() {
      if (!veri) return;
      yerlestir();
      degisti();
      clearTimeout(this._kz);
      this._kz = setTimeout(() => this.kutuDegisti(), 350);
    },
    /** Model kutusu değişti: kesim farklıysa yeniden kurulur. */
    kutuDegisti() {
      if (!veri) return;
      const k = JSON.stringify([kesim(), kuzey(), veri.ox, veri.oy]);
      if (k !== kesimAnahtar) yenile();
    },
    /** İnce ayar (Özcan 09.12): model ekseninde dx, dy, dz metre kaydırır. Kesim kısa beklemeyle yenilenir. */
    kaydir(dx, dy, dz) {
      if (!veri) return;
      const r3 = (v) => Math.round(v * 100) / 100;
      veri.ox = r3((veri.ox || 0) + dx);
      veri.oy = r3((veri.oy || 0) + dy);
      veri.oz = r3((veri.oz || 0) + dz);
      yerlestir();
      degisti();
      clearTimeout(this._kz);
      this._kz = setTimeout(() => this.kutuDegisti(), 350);
    },
    /** Göz: çevrenin tamamını gösterir / gizler (oturumluk, her açılışta görünür). */
    gorunur(v) {
      if (v === undefined) return kok.visible;
      kok.visible = !!v;
      degisti();
      return kok.visible;
    },
    katman(ad, on) {
      if (!(ad in katmanlar)) return;
      katmanlar[ad] = !!on;
      for (const c of kok.children) if (c.userData.katman === ad) c.visible = !!on;
      degisti();
    },
    get katmanlar() { return { ...katmanlar }; },
    /** Model ortasının (kutu merkezi) xy'si: elle girilen konum buraya oturur. */
    modelOrtasi() {
      const k = modelKutusu();
      if (!k || k.isEmpty()) return [0, 0];
      return [+(((k.min.x + k.max.x) / 2).toFixed(2)), +(((k.min.y + k.max.y) / 2).toFixed(2))];
    },
    /** SketchUp'a gönder: görünen katmanların çokgenleri model ekseninde (metre, cm'ye yuvarlı).
     * { bina: [[h, dış, iç...]], yuzey: { ad: { z, parca: [[çokgen...]] } } }; çokgen = [x, y, x, y, ...]. */
    gonderi() {
      if (!veri) return null;
      const tr = donusum();
      const duz = (p) => { const o = []; for (const v of p) { const q = tr(v); o.push(Math.round(q[0] * 100) / 100, Math.round(q[1] * 100) / 100); } return o; };
      const oz = veri.oz || 0;
      const out = { bina: [], bm: [], yuzey: {}, oz };
      const cephe = veri.gor !== 'kutle';
      const srgb = (c) => c.map((v) => Math.round(v * 255));
      // Duvar malzemesi: boyalıysa o malzeme, Cephe görünümünde binanın rengi, Kütle'de yok (beyaz).
      const duvar = (i) => {
        const a = boyasi(i);
        if (a && a[1] === ':') return a[0] === 'l' ? { lib: a.slice(2) } : a[0] === 'm' ? { mat: a.slice(2) } : { uret: { id: a.slice(2) } };
        return cephe ? { renk: srgb(CEPHE_RENK[(karis(i) >>> 8) % CEPHE_RENK.length]) } : null;
      };
      const yuzey = (ad, z) => (out.yuzey[ad] ||= { z: Math.round((z + oz) * 1000) / 1000, parca: [] });
      gez({
        bina: (h, d, ic, i) => { if (katmanlar.bina) { out.bina.push([Math.round(h * 100) / 100, duz(d), ...ic.map(duz)]); out.bm.push(duvar(i)); } },
        serit: (ad, q, w, z) => {
          if (!katmanlar.yol || q.length < 2) return;
          const [L, R] = seritKose(q, w);
          const parca = [];
          for (let i = 0; i + 1 < q.length; i++) parca.push(duz([R[i], R[i + 1], L[i + 1], L[i]]));
          // Kesik çizgiler tek parçada (her biri ayrı grup olmasın).
          if (ad === 'cizgi') { const y = yuzey(ad, z); if (!y.parca.length) y.parca.push([]); y.parca[0].push(...parca); } else yuzey(ad, z).parca.push(parca);
        },
        alan: (ad, p, z) => { if ((ad === 'yaya' ? katmanlar.yol : katmanlar.alan)) yuzey(ad === 'yaya' ? 'yaya_alan' : ad, z).parca.push([duz(p)]); },
      });
      return out;
    },
    /** Görünüm (1.3.3): 'cephe' (varsayılan, pencereli cephe) ya da 'kutle' (sade beyaz kütle). */
    gorunum(v) {
      if (v === undefined) return veri?.gor === 'kutle' ? 'kutle' : 'cephe';
      if (!veri) return 'cephe';
      if (v === 'kutle') veri.gor = 'kutle'; else delete veri.gor;
      yenile();
      return v;
    },
    /** Tıklanan çevre binası: { i, mesafe, nokta } ya da null. isinci: THREE.Raycaster (dünya ekseninde). */
    sec(isinci) {
      if (!veri || !kok.visible || !katmanlar.bina) return null;
      const hedef = kok.children.filter((c) => c.visible && c.userData.araliklar);
      const v = isinci.intersectObjects(hedef, false)[0];
      if (!v) return null;
      const a = v.object.userData.araliklar;
      let lo = 0, hi = a.length - 1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (a[m][0] <= v.faceIndex) lo = m; else hi = m - 1; }
      return a.length ? { i: a[lo][1], mesafe: v.distance, nokta: v.point } : null;
    },
    /** Binayı boyar (anahtar null: boyayı kaldırır). hepsi: bütün çevre binaları. */
    boya(i, anahtar, hepsi = false) {
      if (!veri) return false;
      if (hepsi) {
        if (anahtar) veri.bh = anahtar; else delete veri.bh;
        delete veri.bm;
      } else {
        veri.bm ||= {};
        if (anahtar) veri.bm[i] = anahtar; else if (veri.bh) veri.bm[i] = ''; else delete veri.bm[i];
        if (!Object.keys(veri.bm).length) delete veri.bm;
      }
      yenile();
      return true;
    },
    boyasi,
    get boyali() { return !!(veri && (veri.bh || (veri.bm && Object.values(veri.bm).some(Boolean)))); },
    /** Modelin malzemeleri geldi: boyası bulunamayan bina varsa yeniden çizilir. */
    malzemeGeldi() { if (veri && eksikMalzeme) yenile(); },
    get ucgen() { let n = 0; for (const c of kok.children) n += (c.geometry.index?.count || 0) / 3; return n; },
  };
}
