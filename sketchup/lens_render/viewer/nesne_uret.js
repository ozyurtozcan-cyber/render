// Lens — prosedürel low-poly nesne kütüphanesi.
// Kurallar: Z yukarı, birim metre, nesnenin önü +Y, orijin = taban merkezi (z=0 zemin).
// İstisnalar (orijin): asılı ışıklar (spot/nokta/serit-led/panel) orijin = tavan düzlemi, geometri z<0;
// dis-aplik orijin = duvar düzlemi (y=0), +Y yönünde çıkar; tekne/yelkenli/samandira orijin = su hattı
// (karina z<0); iskele-modulu orijin = güverte üst yüzü (z=0), kazıklar z=-1.0'a iner;
// oturan orijin = oturak ön kenarının altındaki zemin noktası (kalça ~0.45 m oturağa oturur);
// uzanan orijin = sezlong ile aynı (sezlong taban merkezi), sırt minderde z≈0.35.
// Her parça tek malzeme; aynı 'ad' her modelde aynı renk. Köşeler birleştirilmiş (1e-5), dejenere üçgen yok.
import * as THREE from 'three';

const { Matrix4, Vector3, Vector2, Quaternion } = THREE;
const D = Math.PI / 180;

// ---------- Malzemeler (sRGB) ----------
const RENK = {
  'govde': [92, 72, 56], 'palmiye-govde': [138, 112, 82],
  'yaprak': [92, 138, 60], 'ihlamur-yaprak': [120, 152, 66], 'akasya-yaprak': [138, 164, 82],
  'erguvan-cicek': [204, 92, 160], 'igne': [50, 86, 58], 'zeytin-yaprak': [134, 150, 114],
  'palmiye-yaprak': [86, 136, 58], 'cit-yaprak': [60, 108, 50], 'cali-yaprak': [78, 120, 56],
  'saksi-yaprak': [66, 128, 64], 'lavanta': [142, 112, 192], 'lavanta-yaprak': [128, 148, 118],
  'saksi': [184, 98, 64], 'toprak': [88, 66, 48],
  'ten-1': [240, 205, 180], 'ten-2': [205, 155, 115], 'ten-3': [128, 88, 62],
  'sac-siyah': [36, 31, 29], 'sac-kahve': [102, 66, 40], 'sac-sari': [214, 178, 108],
  'kumas-beyaz': [232, 230, 224], 'kumas-siyah': [46, 46, 52], 'kumas-lacivert': [42, 56, 96],
  'kumas-kirmizi': [184, 52, 52], 'kumas-yesil': [72, 122, 82], 'kumas-sari': [226, 186, 72],
  'kumas-gri': [130, 132, 138], 'kumas-bej': [202, 182, 150], 'kumas-mavi': [82, 132, 192],
  'kumas-turuncu': [222, 122, 52], 'kumas-bordo': [120, 36, 52], 'kumas-pembe': [228, 152, 172],
  'kumas-haki': [122, 122, 82], 'kumas-mor': [112, 78, 140], 'kot': [62, 82, 122], 'ayakkabi': [42, 37, 35],
  'kaporta-beyaz': [236, 236, 233], 'kaporta-kirmizi': [182, 32, 36], 'kaporta-gri': [128, 132, 136],
  'kaporta-lacivert': [32, 46, 92], 'kaporta-sari': [242, 190, 32], 'kaporta-mavi': [40, 102, 172],
  'kaporta-yesil': [62, 102, 72],
  'arac-cam': [40, 50, 60], 'lastik': [30, 30, 32], 'jant': [176, 178, 182], 'far': [246, 246, 230],
  'stop': [200, 30, 30],
  'metal-gri': [140, 142, 146], 'metal-koyu': [56, 58, 62], 'paslanmaz': [190, 192, 196],
  'ahsap': [172, 126, 80], 'ahsap-koyu': [110, 76, 50], 'beton': [182, 180, 174], 'tas': [166, 160, 150],
  'boya-beyaz': [240, 240, 236], 'boya-kirmizi': [192, 40, 40], 'yelken': [246, 243, 234],
  'kumas-semsiye-krem': [236, 226, 200],
  'isik': [255, 244, 214], 'cam': [200, 225, 235], 'su': [82, 142, 172],
};
const BAYRAK = {
  'yaprak': { mevsim: true }, 'ihlamur-yaprak': { mevsim: true }, 'akasya-yaprak': { mevsim: true },
  'erguvan-cicek': { mevsim: true }, 'isik': { isik: true }, 'cam': { saydam: 0.35 },
};

// ---------- Yardımcılar ----------
function rng(s) { // mulberry32
  return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function hashStr(str) { let h = 2166136261; for (let k = 0; k < str.length; k++) h = Math.imul(h ^ str.charCodeAt(k), 16777619); return h >>> 0; }
function gurultu(x, y, z, s) { // konuma bağlı deterministik gürültü [0,1)
  return rng(Math.imul(Math.round(x * 1e3), 73856093) ^ Math.imul(Math.round(y * 1e3), 19349663) ^ Math.imul(Math.round(z * 1e3), 83492791) ^ s)();
}
const T = (x, y, z) => new Matrix4().makeTranslation(x, y, z);
const RX = a => new Matrix4().makeRotationX(a * D);
const RY = a => new Matrix4().makeRotationY(a * D);
const RZ = a => new Matrix4().makeRotationZ(a * D);
const SC = (x, y = x, z = x) => new Matrix4().makeScale(x, y, z);
const mul = (...m) => m.reduce((a, b) => a.multiply(b), new Matrix4());
const YZ = RX(90); // three (Y yukarı) -> Z yukarı
const add = (a, d, k = 1) => [a[0] + d[0] * k, a[1] + d[1] * k, a[2] + d[2] * k];
const lerp = (a, b, t) => a + (b - a) * t;

// geometriyi konuma bağlı gürültüyle boz (aynı konumdaki köşeler aynı yer değiştirir)
function boz(g, amp, s) {
  const p = g.attributes.position.array;
  for (let k = 0; k < p.length; k += 3) {
    const x = p[k], y = p[k + 1], z = p[k + 2];
    p[k] += (gurultu(x, y, z, s) - 0.5) * 2 * amp;
    p[k + 1] += (gurultu(x, y, z, s + 7) - 0.5) * 2 * amp;
    p[k + 2] += (gurultu(x, y, z, s + 13) - 0.5) * 2 * amp;
  }
  return g;
}

// Köşe birleştirme + dejenere / iç (zıt yönlü çakışık) üçgen temizliği
function birlestir(parcalar) {
  const P = [], grid = new Map(), q = 1e5, E2 = 1e-10;
  const id = (x, y, z) => {
    const gx = Math.round(x * q), gy = Math.round(y * q), gz = Math.round(z * q);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
      const l = grid.get((gx + a) + ',' + (gy + b) + ',' + (gz + c));
      if (l) for (const j of l) {
        const dx = P[3 * j] - x, dy = P[3 * j + 1] - y, dz = P[3 * j + 2] - z;
        if (dx * dx + dy * dy + dz * dz <= E2) return j;
      }
    }
    const j = P.length / 3, key = gx + ',' + gy + ',' + gz; P.push(x, y, z);
    const l = grid.get(key); if (l) l.push(j); else grid.set(key, [j]);
    return j;
  };
  const tris = new Map();
  for (const t of parcalar) for (let k = 0; k < t.length; k += 9) {
    const a = id(t[k], t[k + 1], t[k + 2]), b = id(t[k + 3], t[k + 4], t[k + 5]), c = id(t[k + 6], t[k + 7], t[k + 8]);
    if (a === b || b === c || a === c) continue;
    const ux = P[3 * b] - P[3 * a], uy = P[3 * b + 1] - P[3 * a + 1], uz = P[3 * b + 2] - P[3 * a + 2];
    const vx = P[3 * c] - P[3 * a], vy = P[3 * c + 1] - P[3 * a + 1], vz = P[3 * c + 2] - P[3 * a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * nx + ny * ny + nz * nz < 1e-14) continue;
    const r = a < b ? (a < c ? [a, b, c] : [c, a, b]) : (b < c ? [b, c, a] : [c, a, b]);
    const s = r[1] < r[2] ? 1 : -1, lo = Math.min(r[1], r[2]), hi = Math.max(r[1], r[2]);
    const key = r[0] + ',' + lo + ',' + hi, e = tris.get(key);
    if (e) e.n += s; else tris.set(key, { a: r[0], lo, hi, n: s });
  }
  const yeni = new Int32Array(P.length / 3).fill(-1), Q = [], I = [];
  const al = j => { if (yeni[j] < 0) { yeni[j] = Q.length / 3; Q.push(P[3 * j], P[3 * j + 1], P[3 * j + 2]); } return yeni[j]; };
  for (const e of tris.values()) {
    if (e.n > 0) I.push(al(e.a), al(e.lo), al(e.hi));
    else if (e.n < 0) I.push(al(e.a), al(e.hi), al(e.lo));
  }
  return { p: new Float32Array(Q), i: new Uint32Array(I) };
}

// ---------- Kurucu: malzemeye göre primitif toplar ----------
class Kurucu {
  constructor(seed) { this.s = seed; this.r = rng(seed); this.p = {}; this.m = new Matrix4(); this.n = 0; }
  ile(m, f) { const o = this.m; this.m = o.clone().multiply(m); f(); this.m = o; }
  // düz üçgen dizisi ekle; işaretli hacme göre dışa bakacak şekilde yönlendirir (kapalı primitifler)
  ekle(ad, t) {
    const e = this.m.elements, n = t.length, o = new Array(n);
    let cx = 0, cy = 0, cz = 0;
    for (let k = 0; k < n; k += 3) {
      const x = t[k], y = t[k + 1], z = t[k + 2];
      cx += o[k] = e[0] * x + e[4] * y + e[8] * z + e[12];
      cy += o[k + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      cz += o[k + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    cx /= n / 3; cy /= n / 3; cz /= n / 3;
    let v = 0;
    for (let k = 0; k < n; k += 9) {
      const ax = o[k] - cx, ay = o[k + 1] - cy, az = o[k + 2] - cz, bx = o[k + 3] - cx, by = o[k + 4] - cy, bz = o[k + 5] - cz,
        qx = o[k + 6] - cx, qy = o[k + 7] - cy, qz = o[k + 8] - cz;
      v += ax * (by * qz - bz * qy) - ay * (bx * qz - bz * qx) + az * (bx * qy - by * qx);
    }
    if (v < 0) for (let k = 0; k < n; k += 9) for (let j = 0; j < 3; j++) { const a = o[k + 3 + j]; o[k + 3 + j] = o[k + 6 + j]; o[k + 6 + j] = a; }
    (this.p[ad] ||= []).push(o);
  }
  geo(ad, g, m) {
    const P = g.attributes.position.array, I = g.index ? g.index.array : null, n = I ? I.length : P.length / 3;
    const v = new Vector3(), t = [];
    for (let k = 0; k < n; k++) { v.fromArray(P, (I ? I[k] : k) * 3); if (m) v.applyMatrix4(m); t.push(v.x, v.y, v.z); }
    g.dispose(); this.ekle(ad, t);
  }
  // merkez + boyut kutusu (m: ek dönüşüm, kutu merkezine göre önce uygulanır)
  kutu(ad, cx, cy, cz, sx, sy, sz, m) { this.geo(ad, new THREE.BoxGeometry(sx, sy, sz), m ? mul(T(cx, cy, cz), m) : T(cx, cy, cz)); }
  kutuZ(ad, x0, y0, z0, x1, y1, z1) { this.kutu(ad, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0); }
  // a'dan b'ye silindir/koni (r2=0 -> koni)
  cubuk(ad, a, b, r1, r2 = r1, n = 6) {
    const d = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length();
    if (L < 1e-6) return;
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.normalize());
    const m = new Matrix4().compose(new Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), q, new Vector3(1, 1, 1));
    this.geo(ad, new THREE.CylinderGeometry(r2, r1, L, n), m);
  }
  // torna: profil [[r,z],...] eksen üstünde başlar/biter; m Z-yukarı sonrası ek dönüşüm
  torna(ad, prof, n = 8, m) {
    const g = new THREE.LatheGeometry(prof.map(p => new Vector2(p[0], p[1])), n);
    this.geo(ad, g, m ? mul(m, YZ) : YZ);
  }
  kure(ad, c, rx, ry = rx, rz = rx, det = 1, amp = 0) {
    const g = new THREE.IcosahedronGeometry(1, det);
    if (amp) boz(g, amp, this.s + 31 * ++this.n);
    this.geo(ad, g, mul(T(c[0], c[1], c[2]), SC(rx, ry, rz), RZ(this.r() * 360)));
  }
  // YZ düzleminde profil ([y,z]) X boyunca x0..x1 ekstrüzyon
  profil(ad, pts, x0, x1, delikler) {
    const g = new THREE.ExtrudeGeometry(sekil(pts, delikler), { depth: x1 - x0, bevelEnabled: false, curveSegments: 4 });
    this.geo(ad, g, new Matrix4().set(0, 0, 1, x0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1));
  }
  // XY düzleminde şekil, Z boyunca z0..z1
  duz(ad, pts, z0, z1, delikler) {
    this.geo(ad, new THREE.ExtrudeGeometry(sekil(pts, delikler), { depth: z1 - z0, bevelEnabled: false, curveSegments: 4 }), T(0, 0, z0));
  }
  // halkalar arası örgü (her halka aynı sayıda nokta), uçlar yelpazeyle kapatılır
  loft(ad, R) {
    const t = [], n = R[0].length, P = (...a) => a.forEach(p => t.push(p[0], p[1], p[2]));
    for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < n; j++) {
      const a = R[i][j], b = R[i][(j + 1) % n], c = R[i + 1][(j + 1) % n], d = R[i + 1][j];
      P(a, b, c, a, c, d);
    }
    for (const r of [R[0], R[R.length - 1]]) {
      const c = [0, 1, 2].map(k => r.reduce((s, p) => s + p[k], 0) / n);
      for (let j = 0; j < n; j++) P(c, r[j], r[(j + 1) % n]);
    }
    this.ekle(ad, t);
  }
  sonuc(oturt, kes) {
    let mz = Infinity;
    if (kes) for (const a in this.p) for (const t of this.p[a]) for (let k = 2; k < t.length; k += 3) if (t[k] < 0 && t[k] > -0.2) t[k] = 0;
    if (oturt) { for (const a in this.p) for (const t of this.p[a]) for (let k = 2; k < t.length; k += 3) mz = Math.min(mz, t[k]);
      for (const a in this.p) for (const t of this.p[a]) for (let k = 2; k < t.length; k += 3) t[k] -= mz; }
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity], parcalar = [];
    for (const ad of Object.keys(this.p).sort()) {
      const { p, i } = birlestir(this.p[ad]);
      if (!i.length) continue;
      for (let k = 0; k < p.length; k++) { mn[k % 3] = Math.min(mn[k % 3], p[k]); mx[k % 3] = Math.max(mx[k % 3], p[k]); }
      parcalar.push({ ad, renk: RENK[ad].slice(), p, i, ...(BAYRAK[ad] || {}) });
    }
    return { parcalar, boy: mx[2] - mn[2], en: mx[0] - mn[0], derin: mx[1] - mn[1] };
  }
}
function sekil(pts, delikler) {
  const s = new THREE.Shape(pts.map(p => new Vector2(p[0], p[1])));
  for (const h of delikler || []) s.holes.push(new THREE.Path(h.map(p => new Vector2(p[0], p[1]))));
  return s;
}
const daire = (cx, cy, r, n) => Array.from({ length: n }, (_, k) => [cx + r * Math.cos(k / n * 2 * Math.PI), cy + r * Math.sin(k / n * 2 * Math.PI)]);

// ---------- Bitki yardımcıları ----------
function dal(b, pts, r0, r1, ad = 'govde', n = 6) {
  for (let k = 0; k < pts.length - 1; k++)
    b.cubuk(ad, pts[k], pts[k + 1], lerp(r0, r1, k / (pts.length - 1)), lerp(r0, r1, (k + 1) / (pts.length - 1)), n);
}
// taç: merkez etrafında elipsoid üzerine dağılmış bozulmuş ikosahedronlar
function tac(b, ad, c, yay, r0, r1, adet, o = {}) {
  const { det = 1, yass = 1, amp = 0.16, tepe = true } = o;
  for (let k = 0; k < adet; k++) {
    const h = 1 - 2 * (k + 0.5) / adet * 0.85, a = k * 2.4 + b.r() * 0.7, rad = Math.sqrt(1 - h * h);
    const R = lerp(r0, r1, b.r());
    b.kure(ad, [c[0] + Math.cos(a) * rad * yay[0], c[1] + Math.sin(a) * rad * yay[1], c[2] + h * yay[2]], R, R * (0.9 + 0.2 * b.r()), R * yass, det, amp);
  }
  if (tepe) { const R = (r0 + r1) / 2; b.kure(ad, [c[0], c[1], c[2] + yay[2] * 0.6], R, R, R * yass, det, amp); }
}
// palmiye yaprağı: kavisli yassı eşkenar dörtgen kesitli şerit
function yaprakSerit(b, ad, o, aci, L, w, egim = 0.5, sark = 1.4, n = 5) {
  const ca = Math.cos(aci), sa = Math.sin(aci), R = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n, P = [o[0] + ca * L * t, o[1] + sa * L * t, o[2] + L * (egim * t - sark * t * t)];
    const ww = w * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.05)) + 0.004, th = 0.02 + 0.02 * (1 - t);
    R.push([[P[0] + sa * ww, P[1] - ca * ww, P[2] - ww * 0.25], [P[0], P[1], P[2] + th], [P[0] - sa * ww, P[1] + ca * ww, P[2] - ww * 0.25], [P[0], P[1], P[2] - th]]);
  }
  b.loft(ad, R);
}

// ---------- İnsan ----------
// o: {s ölçek, hb baş ölçeği, kadin, ten, sac, sacTip, ust, alt, etek, sort, kisaKol, poz}
function insan(b, o) {
  const s = o.s || 1, hb = o.hb || 1, p = o.poz, ten = o.ten;
  const pz = p.pz ?? 0.96 * s, py = p.py || 0;
  [-1, 1].forEach((sd, k) => { // bacaklar
    const a = p.kalca[k] * D, sa = a - p.diz[k] * D;
    const H = [sd * 0.085 * s, py, pz];
    const Kn = [H[0], H[1] + 0.45 * s * Math.sin(a), H[2] - 0.45 * s * Math.cos(a)];
    const A = [H[0], Kn[1] + 0.43 * s * Math.sin(sa), Kn[2] - 0.43 * s * Math.cos(sa)];
    b.cubuk(o.alt, H, Kn, 0.08 * s, 0.06 * s, 5);
    b.cubuk(o.sort || o.etek ? ten : o.alt, Kn, A, 0.057 * s, 0.043 * s, 5);
    b.ile(mul(T(...A), RX(p.ayak ? p.ayak[k] : 0)), () => b.kutu('ayakkabi', 0, 0.06 * s, -0.04 * s, 0.095 * s, 0.25 * s, 0.08 * s));
  });
  b.ile(mul(T(0, py, pz), RX(-(p.egim || 0))), () => { // gövde çerçevesi
    const sc = pts => pts.map(q => [q[0] * s, q[1] * s]), dy = SC(1, 0.62, 1);
    b.torna(o.alt, sc(o.kadin ? [[0, -0.09], [0.16, -0.07], [0.172, 0.03], [0.145, 0.13], [0, 0.13]] : [[0, -0.09], [0.15, -0.07], [0.158, 0.04], [0.15, 0.13], [0, 0.13]]), 6, dy);
    b.torna(o.ust, sc(o.kadin ? [[0, 0.11], [0.14, 0.11], [0.13, 0.23], [0.158, 0.44], [0.15, 0.51], [0.06, 0.56], [0, 0.57]]
      : [[0, 0.11], [0.15, 0.11], [0.165, 0.28], [0.19, 0.46], [0.17, 0.52], [0.065, 0.565], [0, 0.575]]), 8, dy);
    if (o.etek) b.torna(o.alt, sc([[0, 0.15], [0.155, 0.15], [0.25, -0.38], [0, -0.38]]), 6, SC(1, 0.75, 1));
    b.cubuk(ten, [0, 0, 0.52 * s], [0, 0.01 * s, 0.63 * s], 0.05 * s, 0.047 * s, 4);
    const h = s * hb, c = [0, 0.008 * s, 0.57 * s + 0.125 * h];
    b.kure(ten, c, 0.09 * h, 0.1 * h, 0.12 * h, 1);
    b.kure(o.sac, add(c, [0, -0.016, 0.024], h), 0.098 * h, 0.106 * h, 0.106 * h, 1);
    if (o.sacTip === 'uzun') b.kure(o.sac, add(c, [0, -0.055, -0.085], h), 0.1 * h, 0.065 * h, 0.16 * h, 0);
    if (o.sacTip === 'topuz') b.kure(o.sac, add(c, [0, -0.1, 0.06], h), 0.05 * h, 0.05 * h, 0.05 * h, 0);
    [-1, 1].forEach((sd, k) => { // kollar
      const ab = (p.acik ?? 8) * D, a = p.omuz[k] * D, e = a + p.dirsek[k] * D;
      const S = [sd * 0.19 * s, 0, 0.495 * s];
      const E = add(S, [sd * Math.sin(ab), Math.sin(a) * Math.cos(ab), -Math.cos(a) * Math.cos(ab)], 0.29 * s);
      const d2 = [sd * Math.sin(ab) * 0.4, Math.sin(e), -Math.cos(e)], W = add(E, d2, 0.25 * s);
      b.cubuk(o.ust, S, E, 0.052 * s, 0.043 * s, 5);
      b.cubuk(o.kisaKol ? ten : o.ust, E, W, 0.04 * s, 0.032 * s, 4);
      b.cubuk(ten, add(W, d2, -0.01 * s), add(W, d2, 0.09 * s), 0.036 * s, 0.03 * s, 4);
      if (o.canta && k === 1) b.kutu(o.canta, W[0] + 0.03 * s, W[1], W[2] - 0.12 * s, 0.08 * s, 0.26 * s, 0.2 * s);
    });
  });
}
const POZ = {
  duran: { kalca: [1, -1], diz: [0, 0], omuz: [4, -3], dirsek: [10, 8], acik: 7 },
  yuruyen: { kalca: [24, -16], diz: [5, 26], ayak: [8, -22], omuz: [-22, 26], dirsek: [12, 30], egim: 3 },
  oturan: { py: -0.40, pz: 0.51, kalca: [90, 90], diz: [90, 90], omuz: [18, 18], dirsek: [58, 58], egim: -6, acik: 12 },
  uzanan: { py: -0.30, pz: 0.43, kalca: [90, 90], diz: [0, 0], ayak: [80, 80], omuz: [0, 0], dirsek: [6, 6], egim: -60, acik: 5 },
};
// varyant giysileri: [üst, alt, saç, ten, etek?]
const GIYSI = {
  'yuruyen-kadin': [['kumas-kirmizi', 'kot', 'sac-kahve', 'ten-1'], ['kumas-beyaz', 'kumas-lacivert', 'sac-sari', 'ten-1', 1], ['kumas-sari', 'kumas-siyah', 'sac-siyah', 'ten-2'], ['kumas-yesil', 'kumas-bej', 'sac-siyah', 'ten-3', 1]],
  'yuruyen-erkek': [['kumas-mavi', 'kot', 'sac-kahve', 'ten-1'], ['kumas-gri', 'kumas-siyah', 'sac-siyah', 'ten-2'], ['kumas-beyaz', 'kumas-haki', 'sac-sari', 'ten-1'], ['kumas-bordo', 'kot', 'sac-siyah', 'ten-3']],
  'duran-kadin': [['kumas-pembe', 'kumas-gri', 'sac-siyah', 'ten-2', 1], ['kumas-mor', 'kot', 'sac-kahve', 'ten-1'], ['kumas-turuncu', 'kumas-beyaz', 'sac-sari', 'ten-1', 1], ['kumas-lacivert', 'kumas-bej', 'sac-siyah', 'ten-3']],
  'duran-erkek': [['kumas-lacivert', 'kumas-lacivert', 'sac-siyah', 'ten-2'], ['kumas-yesil', 'kumas-bej', 'sac-kahve', 'ten-1'], ['kumas-siyah', 'kot', 'sac-sari', 'ten-1'], ['kumas-turuncu', 'kumas-gri', 'sac-siyah', 'ten-3']],
};
function kisi(id, poz, kadin) {
  return (b, v) => {
    const g = GIYSI[id][v % 4];
    insan(b, { kadin, ust: g[0], alt: g[1], sac: g[2], ten: g[3], etek: !!g[4], s: kadin ? 0.95 : 1,
      sacTip: kadin ? (v % 2 ? 'topuz' : 'uzun') : 'kisa', kisaKol: v % 2 === 1, poz: POZ[poz],
      canta: id === 'duran-kadin' ? 'ahsap-koyu' : null });
    return true; // zemine oturt
  };
}

// ---------- Araç yardımcıları ----------
function teker(b, x, y, r, w, n = 10) {
  const s = Math.sign(x);
  b.cubuk('lastik', [x - w / 2, y, r], [x + w / 2, y, r], r, r, n);
  b.cubuk('jant', [x + s * (w / 2 - 0.01), y, r], [x + s * (w / 2 + 0.008), y, r], r * 0.6, r * 0.6, 8);
}
// gövde yan profili: alt kenar önden arkaya (teker kemerleriyle), sonra üst noktalar (arkadan öne)
function kemerli(yOn, yArka, z0, tekY, r, ust) {
  const R = r + 0.05, pts = [[yOn, z0]];
  for (const ty of [...tekY].sort((a, c) => c - a)) {
    let a0 = Math.asin(Math.max(-1, Math.min(1, (z0 - r) / R)));
    if (a0 < 0) { pts.push([ty + R, z0]); a0 = 0; }
    for (let k = 0; k <= 6; k++) { const a = lerp(a0, Math.PI - a0, k / 6); pts.push([ty + R * Math.cos(a), r + R * Math.sin(a)]); }
    if (z0 < r) pts.push([ty - R, z0]);
  }
  pts.push([yArka, z0]);
  return pts.concat(ust);
}
// tekerler + kemer içi koyu dolgu
function tekerler(b, tx, tekY, r, w, z0) {
  for (const y of tekY) {
    teker(b, tx, y, r, w); teker(b, -tx, y, r, w);
    b.kutu('metal-koyu', 0, y, (z0 + r + r + 0.05) / 2, 2 * (tx - w / 2 - 0.005), 2 * r + 0.1, r + 0.05 - z0 + r);
  }
}
const ayna = (b, ad, pts, x0, x1) => { b.profil(ad, pts, x0, x1); b.profil(ad, pts, -x1, -x0); };

function sedan(b, k, taksi) {
  const ty = [1.38, -1.38];
  b.profil(k, kemerli(2.25, -2.25, 0.3, ty, 0.32, [[-2.28, 0.6], [-2.2, 0.92], [-1.6, 0.96], [0.95, 0.93], [2.15, 0.78], [2.28, 0.55]]), -0.9, 0.9);
  b.profil('arac-cam', [[0.98, 0.9], [0.2, 1.37], [-1.0, 1.39], [-1.72, 0.93]], -0.78, 0.78);
  b.profil(k, [[0.26, 1.34], [-1.08, 1.35], [-1.0, 1.45], [0.16, 1.44]], -0.8, 0.8);
  for (const pl of [[[0.98, 0.9], [0.86, 0.9], [0.12, 1.37], [0.24, 1.37]], [[-0.33, 0.92], [-0.43, 0.92], [-0.43, 1.39], [-0.33, 1.39]], [[-1.72, 0.93], [-1.52, 0.93], [-0.93, 1.39], [-1.06, 1.39]]])
    ayna(b, k, pl, 0.765, 0.8);
  tekerler(b, 0.78, ty, 0.32, 0.22, 0.3);
  for (const s of [-1, 1]) {
    b.kutu('far', s * 0.6, 2.21, 0.66, 0.32, 0.08, 0.09);
    b.kutu('stop', s * 0.62, -2.24, 0.78, 0.3, 0.06, 0.1);
    b.kutu(k, s * 0.93, 0.78, 0.98, 0.1, 0.06, 0.08);
  }
  b.kutu('metal-koyu', 0, 2.25, 0.45, 1.0, 0.06, 0.12);
  if (taksi) { b.kutu('metal-koyu', 0, -0.45, 1.465, 0.5, 0.16, 0.04); b.kutu('far', 0, -0.45, 1.54, 0.44, 0.13, 0.11); }
}

// ---------- Model tanımları ----------
// f(b, varyant) -> true ise model zemine oturtulur (min z = 0)
const M = {};
const URETILEN = [];
function def(id, tur, ad, kategori, boy, yerlesim, f, ek = {}) {
  const tam = (tur === 'isik' ? 'isik/lens/' : 'nesne/lens/') + id;
  URETILEN.push({ id: tam, tur, ad, kategori, boy, yerlesim, mevsimli: !!ek.mevsimli, ...(ek.isik ? { isik: ek.isik } : {}), ...(ek.varyant ? { varyant_sayisi: ek.varyant } : {}) });
  M[tam] = f;
}
const N = (id, ...a) => def(id, 'nesne', ...a);
const AGAC = 'tek|cizgi|alan';

// --- Bitki ---
N('cinar', 'Çınar', 'bitki', 14, AGAC, b => {
  dal(b, [[0, 0, 0], [0.1, 0, 2.4], [0.2, 0.1, 4.2]], 0.42, 0.28, 'govde', 7);
  for (let k = 0; k < 5; k++) { const a = k * 72 * D + 0.3; dal(b, [[0.2, 0.1, 4.0], [0.2 + Math.cos(a) * 1.4, 0.1 + Math.sin(a) * 1.4, 5.8], [Math.cos(a) * 2.6, Math.sin(a) * 2.6, 7.6]], 0.2, 0.08); }
  tac(b, 'yaprak', [0, 0, 9], [3.3, 3.3, 2.0], 2.4, 3.1, 8, { amp: 0.14 });
}, { mevsimli: true });
N('fistik-cami', 'Fıstık Çamı', 'bitki', 12, AGAC, b => {
  dal(b, [[0, 0, 0], [0.2, 0, 3], [0.5, 0.1, 6], [0.6, 0.1, 8.2]], 0.32, 0.18, 'govde', 7);
  for (let k = 0; k < 4; k++) { const a = k * 90 * D + 0.5; dal(b, [[0.6, 0.1, 8], [0.6 + Math.cos(a) * 2.6, 0.1 + Math.sin(a) * 2.6, 9.6]], 0.14, 0.06); }
  tac(b, 'igne', [0.6, 0.1, 10.4], [3.3, 3.3, 0.4], 2.3, 2.8, 7, { yass: 0.42, amp: 0.12 });
});
N('servi', 'Servi', 'bitki', 10, AGAC, b => {
  dal(b, [[0, 0, 0], [0, 0, 0.8]], 0.16, 0.12);
  const g = boz(new THREE.LatheGeometry([[0, 0.4], [0.62, 0.9], [0.86, 2.2], [0.84, 4.2], [0.66, 6.6], [0.38, 8.6], [0.12, 9.7], [0, 10]].map(p => new Vector2(p[0], p[1])), 9), 0.09, 77);
  b.geo('igne', g, YZ);
  b.kure('igne', [0.35, 0.2, 3.2], 0.55, 0.5, 1.4, 1, 0.12); b.kure('igne', [-0.3, -0.25, 5.4], 0.5, 0.5, 1.3, 1, 0.12);
});
N('zeytin', 'Zeytin', 'bitki', 5, AGAC, b => {
  dal(b, [[0, 0, 0], [0.05, 0, 0.35], [0.25, 0.1, 0.7], [0.05, 0.2, 1.4], [-0.4, 0, 2.2], [-0.8, -0.1, 2.8]], 0.3, 0.12, 'govde', 6);
  dal(b, [[0.15, 0.15, 1.0], [0.6, -0.3, 1.8], [1.1, -0.2, 2.6]], 0.16, 0.08);
  dal(b, [[0.05, 0.2, 1.4], [0.3, 0.8, 2.3]], 0.12, 0.06);
  tac(b, 'zeytin-yaprak', [0, 0, 3.4], [1.8, 1.7, 0.6], 1.0, 1.4, 7, { yass: 0.7, amp: 0.2 });
});
N('palmiye', 'Palmiye', 'bitki', 8, AGAC, b => {
  const top = [0.5, 0, 7.4];
  for (let k = 0; k < 15; k++) {
    const t0 = k / 15, t1 = (k + 1) / 15, P = t => [0.5 * t * t, 0, 7.4 * t], r = lerp(0.24, 0.17, t0);
    b.cubuk('palmiye-govde', P(t0), P(t1), r * 1.08, r * 0.86, 6);
  }
  b.kure('palmiye-govde', top, 0.26, 0.26, 0.32, 0);
  for (let k = 0; k < 12; k++) yaprakSerit(b, 'palmiye-yaprak', [top[0], top[1], top[2] + 0.12], k * 30 * D + (k % 2) * 0.2, 2.6 + (k % 3) * 0.35, 0.5, k % 2 ? 0.9 : 0.4, k % 2 ? 1.6 : 1.3, 4);
});
N('ihlamur', 'Ihlamur', 'bitki', 12, AGAC, b => {
  dal(b, [[0, 0, 0], [0, 0.1, 2.0], [0.1, 0, 3.2]], 0.34, 0.24, 'govde', 7);
  for (let k = 0; k < 3; k++) { const a = k * 120 * D; dal(b, [[0.1, 0, 3.0], [Math.cos(a) * 1.5, Math.sin(a) * 1.5, 5.0]], 0.16, 0.08); }
  b.kure('ihlamur-yaprak', [0, 0, 7.4], 3.9, 3.9, 4.5, 2, 0.06);
  tac(b, 'ihlamur-yaprak', [0, 0, 6.2], [3.0, 3.0, 0.6], 1.6, 2.0, 5, { tepe: false });
}, { mevsimli: true });
N('erguvan', 'Erguvan', 'bitki', 6, AGAC, b => {
  for (let k = 0; k < 3; k++) { const a = k * 120 * D + 0.4; dal(b, [[0, 0, 0], [Math.cos(a) * 0.3, Math.sin(a) * 0.3, 1.2], [Math.cos(a) * 1.1, Math.sin(a) * 1.0, 2.8]], 0.12, 0.06); }
  tac(b, 'erguvan-cicek', [0, 0, 4.0], [1.9, 1.9, 0.8], 1.2, 1.5, 7, { amp: 0.18 });
}, { mevsimli: true });
N('akasya', 'Akasya', 'bitki', 9, AGAC, b => {
  dal(b, [[0, 0, 0], [0.1, 0, 2.2], [0, 0.1, 3.4]], 0.26, 0.18, 'govde', 7);
  const uc = [[2.4, 0.6, 5.6], [-2.2, 1.2, 6.0], [0.4, -2.3, 6.4], [-0.6, 1.0, 7.6], [1.2, -0.4, 8.0]];
  for (const u of uc) dal(b, [[0, 0.1, 3.3], [u[0] * 0.5, u[1] * 0.5, (u[2] + 3.3) / 2], u], 0.12, 0.05);
  uc.forEach((u, k) => b.kure('akasya-yaprak', u, 1.7 - k * 0.12, 1.6, 0.6, 1, 0.16));
  b.kure('akasya-yaprak', [0.2, 0.2, 8.4], 1.3, 1.3, 0.5, 1, 0.16);
}, { mevsimli: true });
N('simsir-cit', 'Şimşir Çit', 'bitki', 0.9, 'cizgi', b => {
  const g = new THREE.BoxGeometry(1, 0.6, 0.9, 4, 2, 3), p = g.attributes.position.array;
  for (let k = 0; k < p.length; k += 3) {
    const x = p[k], y = p[k + 1], z = p[k + 2];
    if (Math.abs(x) < 0.499) { p[k + 1] += (gurultu(x, y, z, 5) - 0.5) * 0.06; if (z > -0.44) p[k + 2] += (gurultu(x, y, z, 9) - 0.5) * 0.06; }
  }
  b.geo('cit-yaprak', g, T(0, 0, 0.45));
});
N('lavanta', 'Lavanta', 'bitki', 0.5, AGAC, b => {
  b.kure('lavanta-yaprak', [0, 0, 0.15], 0.3, 0.3, 0.15, 1, 0.12);
  for (let k = 0; k < 16; k++) {
    const a = k * 2.4, r = 0.22 * Math.sqrt((k + 0.5) / 16), x = Math.cos(a) * r, y = Math.sin(a) * r, z0 = 0.15 + 0.12 * (1 - r / 0.25);
    const tip = [x * 1.5, y * 1.5, 0.44 + b.r() * 0.06], mid = add([x, y, z0], [tip[0] - x, tip[1] - y, tip[2] - z0], 0.55);
    b.cubuk('lavanta-yaprak', [x, y, z0 - 0.02], mid, 0.008, 0.008, 3);
    b.cubuk('lavanta', mid, tip, 0.024, 0.008, 4);
  }
});
N('cali', 'Çalı', 'bitki', 1.2, AGAC, b => {
  tac(b, 'cali-yaprak', [0, 0, 0.56], [0.42, 0.42, 0.18], 0.42, 0.52, 4, { amp: 0.16 });
});
N('saksi-bitki', 'Saksı Bitki', 'bitki', 0.9, 'tek|cizgi', b => {
  b.torna('saksi', [[0, 0], [0.15, 0], [0.2, 0.36], [0.225, 0.37], [0.225, 0.41], [0, 0.41]], 10);
  b.cubuk('toprak', [0, 0, 0.4], [0, 0, 0.415], 0.2, 0.2, 10);
  dal(b, [[0, 0, 0.4], [0.02, 0, 0.72]], 0.025, 0.02);
  b.kure('saksi-yaprak', [0, 0, 0.72], 0.15, 0.15, 0.13, 1, 0.12);
  for (let k = 0; k < 8; k++) yaprakSerit(b, 'saksi-yaprak', [0, 0, 0.66 + (k % 2) * 0.06], k * 46 * D, 0.42, 0.09, 1.9 - (k % 2) * 0.7, 1.7, 4);
});

// --- İnsan ---
const ISN = 'tek|alan';
N('yuruyen-kadin', 'Yürüyen Kadın', 'insan', 1.69, ISN, kisi('yuruyen-kadin', 'yuruyen', true), { varyant: 4 });
N('yuruyen-erkek', 'Yürüyen Erkek', 'insan', 1.78, ISN, kisi('yuruyen-erkek', 'yuruyen', false), { varyant: 4 });
N('duran-kadin', 'Duran Kadın', 'insan', 1.69, ISN, kisi('duran-kadin', 'duran', true), { varyant: 4 });
N('duran-erkek', 'Duran Erkek', 'insan', 1.78, ISN, kisi('duran-erkek', 'duran', false), { varyant: 4 });
N('oturan', 'Oturan', 'insan', 1.3, 'tek', b => {
  insan(b, { ust: 'kumas-turuncu', alt: 'kot', sac: 'sac-siyah', ten: 'ten-2', sacTip: 'kisa', poz: POZ.oturan });
});
N('uzanan', 'Uzanan', 'insan', 0.55, 'tek', b => {
  insan(b, { kadin: true, s: 0.95, ust: 'kumas-mavi', alt: 'kumas-mavi', sac: 'sac-sari', ten: 'ten-1', sacTip: 'topuz', sort: true, kisaKol: true, poz: POZ.uzanan });
});
N('cocuk', 'Çocuk', 'insan', 1.2, ISN, b => {
  insan(b, { s: 0.64, hb: 1.35, ust: 'kumas-sari', alt: 'kumas-mavi', sac: 'sac-kahve', ten: 'ten-1', sacTip: 'kisa', sort: true, kisaKol: true,
    poz: { kalca: [14, -8], diz: [2, 14], ayak: [4, -12], omuz: [-14, 30], dirsek: [10, 40], acik: 10 } });
  return true;
});
N('bebek-puset', 'Bebek Puseti', 'insan', 1.05, 'tek', b => {
  for (const x of [-0.25, 0.25]) for (const y of [-0.3, 0.32]) b.cubuk('lastik', [x - 0.02, y, 0.13], [x + 0.02, y, 0.13], 0.13, 0.13, 10);
  for (const s of [-1, 1]) {
    b.cubuk('metal-gri', [s * 0.24, 0.32, 0.13], [s * 0.22, -0.1, 0.45], 0.012, 0.012, 4);
    b.cubuk('metal-gri', [s * 0.24, -0.3, 0.13], [s * 0.22, -0.58, 1.0], 0.012, 0.012, 4);
  }
  b.cubuk('metal-koyu', [-0.25, -0.58, 1.0], [0.25, -0.58, 1.0], 0.018, 0.018, 6);
  b.cubuk('metal-gri', [-0.25, -0.3, 0.13], [0.25, -0.3, 0.13], 0.01, 0.01, 4);
  b.profil('kumas-lacivert', [[0.33, 0.4], [-0.36, 0.4], [-0.4, 0.72], [0.36, 0.66]], -0.21, 0.21);
  const kap = []; for (let k = 0; k <= 6; k++) { const a = lerp(70, 180, k / 6) * D; kap.push([-0.18 + 0.3 * Math.cos(a), 0.68 + 0.3 * Math.sin(a)]); }
  for (let k = 6; k >= 0; k--) { const a = lerp(70, 180, k / 6) * D; kap.push([-0.18 + 0.27 * Math.cos(a), 0.68 + 0.27 * Math.sin(a)]); }
  b.profil('kumas-lacivert', kap, -0.215, 0.215);
  b.kure('ten-1', [0, -0.18, 0.74], 0.07, 0.075, 0.065, 1);
  b.kure('kumas-beyaz', [0, -0.2, 0.775], 0.072, 0.07, 0.05, 1);
  b.kutu('kumas-pembe', 0, 0.06, 0.69, 0.34, 0.36, 0.07);
});

// --- Araç ---
N('binek', 'Binek Otomobil', 'arac', 1.45, 'tek|cizgi', (b, v) => sedan(b, ['kaporta-beyaz', 'kaporta-kirmizi', 'kaporta-gri', 'kaporta-lacivert'][v % 4]), { varyant: 4 });
N('taksi', 'Taksi', 'arac', 1.6, 'tek|cizgi', b => sedan(b, 'kaporta-sari', true));
N('minibus', 'Minibüs', 'arac', 2.6, 'tek|cizgi', b => {
  const k = 'kaporta-beyaz', ty = [1.95, -1.75];
  b.profil(k, kemerli(3.0, -3.0, 0.32, ty, 0.36, [[-3.03, 0.5], [-3.0, 1.25], [2.2, 1.25], [2.95, 0.98], [3.05, 0.55]]), -1.0, 1.0);
  b.profil('arac-cam', [[2.25, 1.2], [1.72, 2.25], [-2.96, 2.25], [-2.96, 1.2]], -0.97, 0.97);
  b.profil(k, [[1.82, 2.16], [-3.0, 2.16], [-3.0, 2.6], [1.5, 2.6]], -1.0, 1.0);
  ayna(b, k, [[2.25, 1.2], [2.12, 1.2], [1.62, 2.2], [1.75, 2.2]], 0.95, 1.0);
  for (const y of [1.15, -0.3, -1.6, -2.92]) for (const s of [-1, 1]) b.kutu(k, s * 0.985, y, 1.7, 0.04, 0.12, 1.0);
  b.kutuZ('kaporta-mavi', -1.005, -3.0, 0.95, 1.005, 2.3, 1.05);
  tekerler(b, 0.86, ty, 0.36, 0.24, 0.32);
  for (const s of [-1, 1]) { b.kutu('far', s * 0.7, 2.98, 0.8, 0.3, 0.1, 0.12); b.kutu('stop', s * 0.85, -3.02, 0.9, 0.14, 0.04, 0.3); b.kutu(k, s * 1.07, 2.2, 1.55, 0.06, 0.05, 0.2); }
});
N('otobus', 'Otobüs', 'arac', 3.2, 'tek|cizgi', b => {
  const k = 'kaporta-beyaz', ty = [3.3, -2.6];
  b.profil(k, kemerli(6, -6, 0.35, ty, 0.5, [[-6.02, 0.5], [-6.0, 1.15], [6.0, 1.15], [6.02, 0.5]]), -1.275, 1.275);
  b.profil('arac-cam', [[6.0, 1.05], [5.96, 2.75], [-5.96, 2.75], [-6.0, 1.1]], -1.255, 1.255);
  b.profil(k, [[5.96, 2.7], [-5.98, 2.7], [-5.9, 3.0], [5.84, 3.0]], -1.275, 1.275);
  for (let y = -5.6; y < 5.7; y += 1.4) for (const s of [-1, 1]) {
    if (s > 0 && (Math.abs(y - 0.6) < 0.7 || y > 4.5)) continue;
    b.kutu(k, s * 1.267, y, 1.95, 0.03, 0.12, 1.6);
  }
  for (const y0 of [0, 4.7]) b.kutuZ('arac-cam', 1.262, y0, 0.4, 1.285, y0 + 1.2, 2.7);
  b.kutuZ('kaporta-mavi', -1.285, -6.02, 0.75, 1.285, 6.02, 0.9);
  b.kutu('metal-gri', 0, 0.5, 3.1, 1.6, 3.0, 0.2);
  b.kutu('far', 0, 6.0, 2.6, 1.6, 0.04, 0.16);
  tekerler(b, 1.0, ty, 0.5, 0.3, 0.35);
  for (const s of [-1, 1]) { b.kutu('far', s * 0.95, 6.01, 0.75, 0.3, 0.04, 0.14); b.kutu('stop', s * 1.1, -6.02, 0.95, 0.14, 0.04, 0.3); }
});
N('kamyonet', 'Kamyonet', 'arac', 1.8, 'tek|cizgi', b => {
  const k = 'kaporta-yesil', ty = [1.75, -1.55];
  b.profil(k, kemerli(2.65, -2.65, 0.4, ty, 0.38, [[-2.68, 0.5], [-2.65, 0.75], [-0.35, 0.75], [-0.35, 1.05], [1.3, 1.08], [2.55, 0.98], [2.7, 0.6]]), -0.925, 0.925);
  for (const s of [-1, 1]) b.kutuZ(k, s > 0 ? 0.865 : -0.925, -2.65, 0.74, s > 0 ? 0.925 : -0.865, -0.35, 1.05);
  b.kutuZ(k, -0.925, -2.65, 0.74, 0.925, -2.59, 1.05);
  b.profil('arac-cam', [[1.3, 1.03], [0.75, 1.7], [-0.25, 1.72], [-0.3, 1.03]], -0.86, 0.86);
  b.profil(k, [[0.8, 1.66], [-0.33, 1.66], [-0.33, 1.8], [0.7, 1.8]], -0.88, 0.88);
  ayna(b, k, [[1.3, 1.03], [1.18, 1.03], [0.67, 1.67], [0.79, 1.67]], 0.84, 0.88);
  ayna(b, k, [[0.3, 1.04], [0.2, 1.04], [0.2, 1.7], [0.3, 1.7]], 0.84, 0.88);
  tekerler(b, 0.8, ty, 0.38, 0.25, 0.4);
  for (const s of [-1, 1]) { b.kutu('far', s * 0.65, 2.66, 0.8, 0.3, 0.06, 0.12); b.kutu('stop', s * 0.8, -2.66, 0.9, 0.12, 0.04, 0.2); b.kutu(k, s * 0.98, 1.05, 1.2, 0.1, 0.06, 0.1); }
  b.kutu('metal-koyu', 0, 2.66, 0.5, 1.6, 0.08, 0.16);
});
N('bisiklet', 'Bisiklet', 'arac', 1.0, 'tek|cizgi', b => {
  const k = 'kaporta-mavi', R = [0, -0.52, 0.35], F = [0, 0.52, 0.35], BB = [0, -0.05, 0.3], ST = [0, -0.2, 0.85], HT = [0, 0.38, 0.85], HB = [0, 0.42, 0.68];
  for (const c of [R, F]) {
    b.geo('lastik', new THREE.TorusGeometry(0.33, 0.02, 4, 14), mul(T(...c), RY(90)));
    for (let a = 0; a < 3; a++) { const t = a * 60 * D; b.cubuk('metal-gri', add(c, [0, Math.cos(t), Math.sin(t)], 0.32), add(c, [0, Math.cos(t), Math.sin(t)], -0.32), 0.004, 0.004, 3); }
    b.cubuk('metal-gri', add(c, [-0.05, 0, 0]), add(c, [0.05, 0, 0]), 0.02, 0.02, 6);
  }
  b.cubuk(k, BB, ST, 0.016); b.cubuk(k, ST, HT, 0.016); b.cubuk(k, BB, HB, 0.018); b.cubuk(k, HB, HT, 0.02);
  for (const s of [-1, 1]) { b.cubuk(k, add(BB, [s * 0.03, 0, 0]), add(R, [s * 0.05, 0, 0]), 0.01); b.cubuk(k, add(ST, [s * 0.02, 0, -0.03]), add(R, [s * 0.05, 0, 0]), 0.01); b.cubuk(k, add(HB, [s * 0.03, 0, 0]), add(F, [s * 0.05, 0, 0]), 0.012); }
  b.cubuk('metal-koyu', HT, [0, 0.36, 0.98], 0.015); b.cubuk('metal-koyu', [-0.25, 0.4, 0.98], [0.25, 0.4, 0.98], 0.012);
  b.cubuk('metal-koyu', ST, [0, -0.22, 0.92], 0.012); b.kutu('kumas-siyah', 0, -0.2, 0.94, 0.12, 0.25, 0.05);
  b.cubuk('metal-koyu', [-0.08, -0.05, 0.3], [0.08, -0.05, 0.3], 0.04, 0.04, 8);
});
N('motosiklet', 'Motosiklet', 'arac', 1.1, 'tek|cizgi', b => {
  const k = 'kaporta-kirmizi';
  for (const y of [-0.72, 0.72]) { b.cubuk('lastik', [-0.065, y, 0.31], [0.065, y, 0.31], 0.31, 0.31, 12); b.cubuk('jant', [-0.07, y, 0.31], [0.07, y, 0.31], 0.17, 0.17, 8); }
  b.kutu('metal-koyu', 0, -0.02, 0.45, 0.3, 0.6, 0.34);
  b.kure(k, [0, 0.18, 0.82], 0.17, 0.3, 0.13, 1);
  b.kutu('kumas-siyah', 0, -0.33, 0.82, 0.27, 0.6, 0.09);
  b.profil(k, [[-0.1, 0.7], [-0.85, 0.75], [-0.9, 0.85], [-0.55, 0.8], [-0.1, 0.8]], -0.11, 0.11);
  for (const s of [-1, 1]) b.cubuk('metal-gri', [s * 0.08, 0.52, 0.98], [s * 0.08, 0.72, 0.31], 0.022);
  b.cubuk('metal-koyu', [-0.36, 0.5, 1.05], [0.36, 0.5, 1.05], 0.014); b.cubuk('metal-koyu', [0, 0.5, 0.85], [0, 0.5, 1.05], 0.02);
  b.cubuk('far', [0, 0.6, 0.93], [0, 0.68, 0.93], 0.085, 0.085, 10);
  b.profil(k, [[0.5, 0.58], [0.88, 0.6], [0.95, 0.5], [0.6, 0.66]], -0.09, 0.09);
  b.cubuk('paslanmaz', [0.13, 0.1, 0.3], [0.13, -0.85, 0.45], 0.04, 0.045, 8);
});

// --- Sokak ---
N('sokak-lambasi', 'Sokak Lambası', 'sokak', 6.1, 'tek|cizgi', b => {
  b.cubuk('metal-koyu', [0, 0, 0], [0, 0, 0.6], 0.13, 0.11, 8);
  b.cubuk('metal-gri', [0, 0, 0.6], [0, 0, 6.0], 0.085, 0.055, 8);
  b.cubuk('metal-gri', [0, 0, 5.75], [0, 0.6, 5.98], 0.04, 0.035, 6); b.cubuk('metal-gri', [0, 0.58, 5.98], [0, 1.2, 6.02], 0.035, 0.03, 6);
  b.profil('metal-koyu', [[1.1, 6.07], [1.1, 5.98], [1.25, 5.92], [1.8, 5.92], [1.85, 5.98], [1.75, 6.08]], -0.15, 0.15);
  b.kutuZ('isik', -0.12, 1.28, 5.905, 0.12, 1.77, 5.93);
});
N('bank', 'Park Bankı', 'sokak', 0.82, 'tek|cizgi', b => {
  for (const x of [-0.75, 0.75]) b.profil('metal-koyu', [[0.24, 0], [0.18, 0], [0.18, 0.38], [-0.2, 0.38], [-0.22, 0], [-0.29, 0], [-0.27, 0.42], [-0.35, 0.82], [-0.3, 0.82], [-0.22, 0.44], [0.24, 0.44]], x - 0.025, x + 0.025);
  for (let k = 0; k < 4; k++) b.kutuZ('ahsap', -0.9, 0.16 - k * 0.12, 0.44, 0.9, 0.26 - k * 0.12, 0.475);
  for (let k = 0; k < 3; k++) b.kutu('ahsap', 0, -0.255 - k * 0.025, 0.55 + k * 0.11, 1.8, 0.03, 0.09, RX(-12));
});
N('cop-kutusu', 'Çöp Kutusu', 'sokak', 1.0, 'tek|cizgi', b => {
  b.torna('metal-koyu', [[0, 0], [0.21, 0], [0.24, 0.84], [0, 0.84]], 12);
  b.torna('paslanmaz', [[0, 0.83], [0.265, 0.83], [0.265, 0.89], [0.2, 0.97], [0, 1.0]], 12);
  b.torna('paslanmaz', [[0, 0.3], [0.235, 0.3], [0.24, 0.36], [0, 0.36]], 12);
});
N('otobus-duragi', 'Otobüs Durağı', 'sokak', 2.6, 'tek|cizgi', b => {
  for (const x of [-1.95, 0, 1.95]) b.kutuZ('metal-gri', x - 0.04, -0.68, 0, x + 0.04, -0.6, 2.5);
  for (const x of [-1.95, 1.95]) b.kutuZ('metal-gri', x - 0.04, 0.4, 0, x + 0.04, 0.48, 2.5);
  b.kutuZ('metal-koyu', -2.1, -0.8, 2.5, 2.1, 0.75, 2.6);
  for (const x of [-1, 1]) b.kutuZ('cam', x * 0.04, -0.655, 0.12, x * 1.91, -0.625, 2.4);
  for (const x of [-1.95, 1.95]) b.kutuZ('cam', x - 0.015, -0.6, 0.12, x + 0.015, 0.4, 2.4);
  b.kutuZ('ahsap', -1.2, -0.58, 0.42, 1.2, -0.2, 0.46);
  for (const x of [-1, 1]) b.kutuZ('metal-koyu', x - 0.03, -0.55, 0, x + 0.03, -0.25, 0.42);
  b.kutuZ('far', 1.2, -0.62, 1.9, 1.85, -0.6, 2.35);
});
N('agac-izgarasi', 'Ağaç Izgarası', 'sokak', 0.03, 'tek|cizgi', b => {
  const del = [daire(0, 0, 0.25, 16)];
  for (let k = 0; k < 12; k++) { const a = k * 30 * D, c = Math.cos(a), s = Math.sin(a), w = 0.024;
    del.push([[0.31, -w], [0.54, -w], [0.54, w], [0.31, w]].map(p => [p[0] * c - p[1] * s, p[0] * s + p[1] * c])); }
  b.duz('metal-koyu', [[-0.6, -0.6], [0.6, -0.6], [0.6, 0.6], [-0.6, 0.6]], 0, 0.03, del);
});
N('baba-direk', 'Baba Direk', 'sokak', 0.9, 'tek|cizgi', b => {
  b.cubuk('metal-koyu', [0, 0, 0], [0, 0, 0.85], 0.1, 0.1, 12);
  b.cubuk('paslanmaz', [0, 0, 0.7], [0, 0, 0.76], 0.103, 0.103, 12);
  b.kure('metal-koyu', [0, 0, 0.85], 0.1, 0.1, 0.05, 1);
});

// --- Deniz ---
N('baba', 'Liman Babası', 'deniz', 0.6, 'tek|cizgi', b => {
  b.torna('metal-koyu', [[0, 0], [0.3, 0], [0.3, 0.05], [0.17, 0.08], [0.15, 0.35], [0.17, 0.44], [0.26, 0.49], [0.26, 0.55], [0.18, 0.59], [0, 0.6]], 12);
});
N('samandira', 'Şamandıra', 'deniz', 1.6, 'tek|alan', b => {
  b.torna('boya-kirmizi', [[0, -0.3], [0.4, -0.3], [0.55, -0.05], [0.55, 0.15], [0.45, 0.3], [0, 0.3]], 12);
  b.torna('boya-beyaz', [[0, 0.29], [0.3, 0.29], [0.22, 0.75], [0, 0.75]], 10);
  b.torna('boya-kirmizi', [[0, 0.74], [0.22, 0.74], [0.13, 1.2], [0, 1.2]], 10);
  b.cubuk('isik', [0, 0, 1.2], [0, 0, 1.3], 0.045, 0.045, 8);
});
N('deniz-feneri', 'Deniz Feneri', 'deniz', 8, 'tek', b => {
  b.torna('beton', [[0, 0], [1.6, 0], [1.6, 0.5], [0, 0.5]], 12);
  for (let k = 0; k < 4; k++) { const z0 = 0.5 + k * 1.375, z1 = z0 + 1.375, r = z => 1.0 - 0.3 * (z - 0.5) / 5.5;
    b.torna(k % 2 ? 'boya-kirmizi' : 'boya-beyaz', [[0, z0], [r(z0), z0], [r(z1), z1], [0, z1]], 12); }
  b.cubuk('metal-koyu', [0, 0, 6.0], [0, 0, 6.12], 1.0, 1.0, 12);
  b.geo('metal-koyu', new THREE.TorusGeometry(0.95, 0.025, 3, 16), T(0, 0, 6.6));
  for (let k = 0; k < 8; k++) { const a = k * 45 * D; b.cubuk('metal-koyu', [Math.cos(a) * 0.95, Math.sin(a) * 0.95, 6.12], [Math.cos(a) * 0.95, Math.sin(a) * 0.95, 6.6], 0.02, 0.02, 3); }
  b.cubuk('isik', [0, 0, 6.12], [0, 0, 7.0], 0.5, 0.5, 12);
  for (let k = 0; k < 6; k++) { const a = k * 60 * D; b.cubuk('metal-koyu', [Math.cos(a) * 0.51, Math.sin(a) * 0.51, 6.12], [Math.cos(a) * 0.51, Math.sin(a) * 0.51, 7.0], 0.025, 0.025, 3); }
  b.cubuk('boya-kirmizi', [0, 0, 7.0], [0, 0, 7.6], 0.65, 0, 12);
  b.cubuk('metal-koyu', [0, 0, 7.5], [0, 0, 7.92], 0.03, 0.03, 4); b.kure('metal-koyu', [0, 0, 7.92], 0.07, 0.07, 0.07, 0);
  b.kutuZ('metal-koyu', -0.3, 0.9, 0.5, 0.3, 1.02, 2.4);
});
// tekne karinası: kesitler kıçtan (t=0) başa (t=1)
function karina(b, L, B, d, fb) {
  const R = [];
  for (let k = 0; k <= 9; k++) {
    const t = k / 9, y = -L / 2 + t * L;
    const w = B / 2 * (t < 0.55 ? 0.86 + 0.14 * Math.sin(t / 0.55 * Math.PI / 2) : Math.pow(Math.cos((t - 0.55) / 0.45 * Math.PI / 2), 0.7));
    const zk = -d * (t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4 * 1.2), zd = fb + (t > 0.6 ? 0.5 * fb * Math.pow((t - 0.6) / 0.4, 2) : 0);
    R.push([[-w, y, zd], [-w * 0.9, y, zk * 0.35], [0, y, zk], [w * 0.9, y, zk * 0.35], [w, y, zd]]);
  }
  b.loft('boya-beyaz', R);
}
N('tekne', 'Motorbot', 'deniz', 1.8, 'tek|alan', b => {
  karina(b, 5, 2.0, 0.35, 0.55);
  b.duz('ahsap', [[-0.78, -2.35], [0.78, -2.35], [0.8, 0.2], [0.55, 1.2], [-0.55, 1.2], [-0.8, 0.2]], 0.55, 0.57);
  b.kutuZ('boya-beyaz', -0.3, -0.1, 0.55, 0.3, 0.4, 1.1);
  b.kutu('arac-cam', 0, 0.42, 1.22, 0.62, 0.03, 0.26, RX(-25));
  b.kutuZ('kumas-beyaz', -0.7, -2.0, 0.57, 0.7, -1.5, 0.85);
  b.kutuZ('kumas-beyaz', -0.3, -0.75, 0.57, 0.3, -0.35, 0.95);
  b.kutuZ('metal-koyu', -0.2, -2.75, 0.4, 0.2, -2.45, 0.95);
  b.kutuZ('metal-koyu', -0.06, -2.66, -0.45, 0.06, -2.54, 0.4);
  b.kutuZ('far', -0.04, 2.3, 0.86, 0.04, 2.38, 0.92);
});
N('yelkenli', 'Yelkenli', 'deniz', 14.6, 'tek|alan', b => {
  karina(b, 9, 3.0, 0.5, 0.9);
  b.profil('metal-koyu', [[0.7, -0.4], [-0.7, -0.4], [-0.85, -1.6], [0.2, -1.6]], -0.08, 0.08);
  b.profil('metal-koyu', [[-3.7, -0.2], [-4.1, -0.2], [-4.1, -1.1], [-3.85, -1.1]], -0.04, 0.04);
  b.duz('ahsap', [[-1.2, -4.3], [1.2, -4.3], [1.35, 0], [0.9, 2.4], [-0.9, 2.4], [-1.35, 0]], 0.9, 0.92);
  b.kutuZ('boya-beyaz', -0.95, -1.6, 0.9, 0.95, 1.4, 1.45);
  for (const s of [-1, 1]) b.kutuZ('arac-cam', s * 0.945 - 0.01, -1.2, 1.12, s * 0.945 + 0.01, 1.0, 1.32);
  b.cubuk('metal-gri', [0, 0.9, 1.45], [0, 0.9, 13.0], 0.09, 0.07, 6);
  b.cubuk('metal-gri', [0, 0.85, 2.2], [0, -3.3, 2.3], 0.05, 0.05, 6);
  b.profil('yelken', [[0.82, 2.35], [-3.2, 2.4], [0.82, 12.6]], -0.015, 0.015);
  b.profil('yelken', [[1.05, 1.6], [4.2, 1.3], [1.0, 11.6]], -0.015, 0.015);
  b.cubuk('metal-gri', [0, 0.9, 13.0], [0, 4.4, 1.35], 0.008, 0.008, 3);
  b.cubuk('metal-gri', [0, 0.9, 13.0], [0, -4.45, 0.95], 0.008, 0.008, 3);
});
N('iskele-modulu', 'İskele Modülü', 'deniz', 1.0, 'tek|cizgi', b => {
  for (let k = 0; k < 20; k++) b.kutuZ('ahsap', -1, -2 + k * 0.2 + 0.01, -0.04, 1, -2 + k * 0.2 + 0.19, 0);
  for (const x of [-0.9, 0, 0.9]) b.kutuZ('ahsap-koyu', x - 0.05, -2, -0.2, x + 0.05, 2, -0.04);
  for (const x of [-0.9, 0.9]) for (const y of [-1.75, 0, 1.75]) b.cubuk('ahsap-koyu', [x, y, -1.0], [x, y, -0.04], 0.11, 0.11, 8);
});

// --- Park ve kafe ---
N('masa', 'Kafe Masası', 'park', 0.75, 'tek|alan', b => {
  b.cubuk('ahsap', [0, 0, 0.72], [0, 0, 0.75], 0.35, 0.35, 16);
  b.cubuk('metal-koyu', [0, 0, 0.03], [0, 0, 0.72], 0.03, 0.03, 8);
  b.cubuk('metal-koyu', [0, 0, 0], [0, 0, 0.035], 0.22, 0.2, 12);
});
N('sandalye', 'Kafe Sandalyesi', 'park', 0.86, 'tek|alan', b => {
  b.kutuZ('ahsap', -0.21, -0.21, 0.42, 0.21, 0.21, 0.45);
  for (const x of [-0.18, 0.18]) {
    b.cubuk('metal-koyu', [x, 0.18, 0], [x, 0.18, 0.42], 0.013, 0.013, 6);
    b.cubuk('metal-koyu', [x, -0.2, 0], [x, -0.19, 0.42], 0.013, 0.013, 6);
    b.cubuk('metal-koyu', [x, -0.19, 0.42], [x, -0.24, 0.86], 0.013, 0.013, 6);
  }
  b.kutu('ahsap', 0, -0.225, 0.72, 0.42, 0.025, 0.22, RX(-6));
});
N('semsiye', 'Şemsiye', 'park', 2.45, 'tek|alan', b => {
  b.cubuk('beton', [0, 0, 0], [0, 0, 0.08], 0.26, 0.24, 10);
  b.cubuk('ahsap', [0, 0, 0.08], [0, 0, 2.45], 0.025, 0.025, 6);
  b.cubuk('kumas-semsiye-krem', [0, 0, 2.0], [0, 0, 2.4], 1.25, 0, 8);
  b.cubuk('kumas-semsiye-krem', [0, 0, 1.92], [0, 0, 2.0], 1.25, 1.25, 8);
});
N('sezlong', 'Şezlong', 'park', 0.7, 'tek|cizgi', b => {
  b.kutuZ('ahsap', -0.33, -0.35, 0.25, 0.33, 1.0, 0.3);
  b.kutuZ('kumas-beyaz', -0.3, -0.35, 0.3, 0.3, 0.98, 0.35);
  for (const x of [-0.29, 0.29]) for (const y of [-0.3, 0.92]) b.kutuZ('ahsap', x - 0.03, y - 0.03, 0, x + 0.03, y + 0.03, 0.25);
  b.ile(mul(T(0, -0.35, 0.3), RX(-30)), () => {
    b.kutuZ('ahsap', -0.33, -0.7, -0.05, 0.33, 0, 0);
    b.kutuZ('kumas-beyaz', -0.3, -0.68, 0, 0.3, 0, 0.05);
  });
  for (const x of [-0.25, 0.25]) b.cubuk('ahsap', [x, -0.5, 0.25], [x, -0.75, 0.0], 0.02, 0.02, 4);
});
N('pergola', 'Pergola', 'park', 2.75, 'tek|cizgi', b => {
  for (const x of [-1.44, 1.44]) for (const y of [-1.44, 1.44]) b.kutuZ('ahsap', x - 0.06, y - 0.06, 0, x + 0.06, y + 0.06, 2.4);
  for (const y of [-1.44, 1.44]) b.kutuZ('ahsap', -1.7, y - 0.04, 2.4, 1.7, y + 0.04, 2.6);
  for (let k = 0; k < 8; k++) { const x = -1.47 + k * 0.42; b.kutuZ('ahsap', x - 0.025, -1.7, 2.6, x + 0.025, 1.7, 2.75); }
});
N('cesme', 'Çeşme', 'park', 1.3, 'tek', b => {
  b.torna('tas', [[0, 0], [1.0, 0], [1.0, 0.45], [0.88, 0.45], [0.88, 0.12], [0, 0.12]], 16);
  b.cubuk('su', [0, 0, 0.12], [0, 0, 0.38], 0.885, 0.885, 16);
  b.torna('tas', [[0, 0.1], [0.14, 0.1], [0.1, 0.5], [0.12, 0.9], [0.36, 0.98], [0.36, 1.05], [0, 1.05]], 12);
  b.cubuk('su', [0, 0, 1.0], [0, 0, 1.06], 0.3, 0.3, 12);
  b.cubuk('su', [0, 0, 1.06], [0, 0, 1.3], 0.05, 0.01, 6);
});
N('salincak', 'Salıncak', 'park', 2.25, 'tek', b => {
  for (const x of [-1.3, 1.3]) for (const y of [-0.9, 0.9]) b.cubuk('boya-kirmizi', [x, y, 0], [x, 0, 2.2], 0.04, 0.04, 6);
  b.cubuk('boya-kirmizi', [-1.4, 0, 2.2], [1.4, 0, 2.2], 0.05, 0.05, 8);
  for (const x of [-0.6, 0.6]) {
    for (const d of [-0.2, 0.2]) b.cubuk('metal-gri', [x + d, 0, 2.17], [x + d, 0, 0.47], 0.008, 0.008, 3);
    b.kutuZ('lastik', x - 0.23, -0.09, 0.43, x + 0.23, 0.09, 0.47);
  }
});

// --- Aydınlatma (tur 'isik') ---
const I = (id, ad, kat, boy, yer, isik, f) => def(id, 'isik', ad, kat, boy, yer, f, { isik });
I('spot', 'Gömme Spot', 'spot', 0.02, 'tek|cizgi|alan', { tip: 'spot', k: 3000, guc: 1, aci: 40 }, b => {
  b.torna('boya-beyaz', [[0, 0], [0.045, 0], [0.045, -0.004], [0.034, -0.01], [0.03, -0.018], [0, -0.018]], 12);
  b.cubuk('isik', [0, 0, -0.02], [0, 0, -0.016], 0.027, 0.027, 12);
});
I('nokta', 'Sarkıt', 'nokta', 0.8, 'tek|cizgi', { tip: 'nokta', k: 2700, guc: 1 }, b => {
  b.cubuk('metal-koyu', [0, 0, -0.025], [0, 0, 0], 0.05, 0.05, 10);
  b.cubuk('metal-koyu', [0, 0, -0.6], [0, 0, -0.02], 0.003, 0.003, 4);
  b.torna('metal-koyu', [[0, -0.58], [0.035, -0.58], [0.16, -0.78], [0.15, -0.78], [0.03, -0.595], [0, -0.595]], 16);
  b.kure('isik', [0, 0, -0.7], 0.05, 0.05, 0.05, 1);
});
I('serit-led', 'Şerit LED', 'serit', 0.008, 'cizgi|tek', { tip: 'serit', k: 3000, guc: 0.5 }, b => {
  b.kutuZ('metal-gri', 0, -0.006, -0.007, 1.0, 0.006, 0);
  b.kutuZ('isik', 0.002, -0.0045, -0.008, 0.998, 0.0045, -0.006);
});
I('panel', 'LED Panel', 'panel', 0.01, 'tek|alan', { tip: 'panel', k: 4000, guc: 1.2 }, b => {
  b.kutuZ('boya-beyaz', -0.3, -0.3, -0.009, 0.3, 0.3, 0);
  b.kutuZ('isik', -0.29, -0.29, -0.01, 0.29, 0.29, -0.004);
});
I('dis-aplik', 'Dış Aplik', 'dis', 0.24, 'tek|cizgi', { tip: 'nokta', k: 3000, guc: 0.8 }, b => {
  b.kutuZ('metal-koyu', -0.06, 0, -0.12, 0.06, 0.02, 0.12);
  b.cubuk('metal-koyu', [0, 0.02, 0.0], [0, 0.12, 0.0], 0.015, 0.015, 6);
  b.kutuZ('metal-koyu', -0.08, 0.1, -0.02, 0.08, 0.25, 0.07);
  b.kutuZ('isik', -0.07, 0.11, -0.03, 0.07, 0.24, -0.015);
});
I('bahce-diregi', 'Bahçe Direği', 'dis', 0.8, 'tek|cizgi', { tip: 'nokta', k: 3000, guc: 0.6 }, b => {
  b.cubuk('metal-koyu', [0, 0, 0], [0, 0, 0.02], 0.09, 0.09, 10);
  b.cubuk('metal-koyu', [0, 0, 0.02], [0, 0, 0.62], 0.055, 0.055, 10);
  b.cubuk('isik', [0, 0, 0.62], [0, 0, 0.72], 0.05, 0.05, 10);
  b.cubuk('metal-koyu', [0, 0, 0.72], [0, 0, 0.8], 0.075, 0.075, 10);
});

const KESME = new Set(['tekne', 'yelkenli', 'samandira', 'iskele-modulu']);
export { URETILEN };
export function uret(id, varyant = 0) {
  const f = M[id];
  if (!f) return null;
  const v = Math.max(0, varyant | 0), b = new Kurucu(hashStr(id + '#' + v));
  const oturt = f(b, v) === true;
  // zemin nesneleri: zemine hafif gömülen eğik gövde/bacak uçlarını z=0'da kes
  return b.sonuc(oturt, id.startsWith('nesne/') && !KESME.has(id.split('/').pop()));
}
