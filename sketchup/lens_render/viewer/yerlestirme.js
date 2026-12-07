// Nesne yerleştirme (v1 Adım 3, KARAR Özcan 05.12; plan kutuphane_plani.md 7b, 7c; çizim kutuphane_nesne_paneli.png).
// Panelde nesneye tıkla (ya da sürükleyip görüntüye bırak): nesne farenin ucunda yarı saydam "hayalet" olur,
// tıklayınca yerleşir, kip açık kalır. R döndürür (Shift+R geri), Esc bitirir.
//   Tek tek      : her tıklama bir nesne.
//   Çizgi boyunca: tıklamalar çizgiyi kurar, nesneler aralıkla dizilir; tekerlek aralığı değiştirir;
//                  sağ tık, Enter ya da çift tık yerleştirir.
//   Alan doldur  : tıklamalar köşeleri kurar, alan sıklıkla dolar; tekerlek sıklığı değiştirir; aynı bitiş.
// Takımlar (turuncu +): Kalabalık, Aile, Kafe masası, Kumsal şemsiyesi tek tıkla küme olarak yerleşir; ardından
// sağ tık +1, Shift+sağ tık -1 (son yerleşen takım). Otopark ve Orman kenarı alan, Ağaçlı yol çizgi kipindedir.
// Sağ tuşla sürükleme gezinmeye kalır: yalnız sürüklemeden sağ tık sayılır. Tekerlek nokta yokken yakınlaştırır.
//
// SketchUp'a: nesne_koy { tanimlar, yerler, grup }. Çizgi, alan ve takım tek grup (Lens · Çınar × 12); tek tek
// yerleşenler kök öğe. Çizgi/alan noktalarının yüksekliği tıklanan noktalardan (doğrusal) gelir.

import * as THREE from 'three';

export const KISILER = ['yuruyen-kadin', 'yuruyen-erkek', 'duran-kadin', 'duran-erkek'];
const P = (ad) => `nesne/lens/${ad}`;
const kimlik = (ad, v = 0) => (v ? `${P(ad)}#${v}` : P(ad));

// Takım kartları (panelde turuncu +). kip: tek | cizgi | alan. kategori panelin sekmesi.
export const TAKIMLAR = [
  { id: 'takim/kalabalik', ad: 'Kalabalık', kategori: 'insan', kip: 'tek', ornek: 'yuruyen-kadin', n0: 5, artir: true },
  { id: 'takim/aile', ad: 'Aile', kategori: 'insan', kip: 'tek', ornek: 'duran-erkek', n0: 2, artir: true },
  { id: 'takim/kafe', ad: 'Kafe masası', kategori: 'park', kip: 'tek', ornek: 'masa', n0: 0, artir: true },
  { id: 'takim/kumsal', ad: 'Kumsal şemsiyesi', kategori: 'park', kip: 'tek', ornek: 'semsiye', n0: 0, artir: true },
  { id: 'takim/otopark', ad: 'Otopark', kategori: 'arac', kip: 'alan', ornek: 'binek', artir: true, sik: 0 },
  { id: 'takim/agacli-yol', ad: 'Ağaçlı yol', kategori: 'bitki', kip: 'cizgi', ornek: 'ihlamur', aralik: 8 },
  { id: 'takim/orman-kenari', ad: 'Orman kenarı', kategori: 'bitki', kip: 'alan', ornek: 'cinar', sik: 7 },
].map((t) => ({ ...t, tur: 'takim', takim: true }));

function rastgele(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const tohum = (str) => [...String(str)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const rad = Math.PI / 180;
const yuzAci = (tx, ty) => Math.atan2(tx, -ty) / rad; // +Y önü (tx, ty) yönüne çeviren dönme (derece)

// Takım üyeleri (merkeze göre, metre). n: takıma eklenen sayısı (sağ tık). Sıra sabit: +1 öncekileri oynatmaz.
function takimUyeleri(t, n, seed) {
  const r = rastgele(seed);
  const uye = [];
  if (t.id === 'takim/kalabalik') {
    for (let k = 0; k < n; k++) {
      const R = 0.6 + 0.55 * Math.sqrt(k + 1);
      let x = 0, y = 0;
      for (let d = 0; d < 40; d++) {
        const a = r() * Math.PI * 2, rr = R * Math.sqrt(r());
        x = Math.cos(a) * rr; y = Math.sin(a) * rr;
        if (uye.every((u) => Math.hypot(u.x - x, u.y - y) > 0.75)) break;
      }
      uye.push({ id: kimlik(KISILER[Math.floor(r() * 4)], Math.floor(r() * 4)), x, y, a: r() * 360 });
    }
  } else if (t.id === 'takim/aile') {
    uye.push({ id: kimlik('duran-erkek', 1), x: -0.45, y: 0, a: yuzAci(1, 0) });
    uye.push({ id: kimlik('duran-kadin', 2), x: 0.45, y: 0, a: yuzAci(-1, 0) });
    for (let k = 0; k < n; k++) {
      if (k === 1) { uye.push({ id: P('bebek-puset'), x: 0.2, y: 0.85, a: yuzAci(0, -1) }); continue; }
      const a = (200 + k * 70) * rad;
      uye.push({ id: P('cocuk'), x: Math.cos(a) * 0.8, y: Math.sin(a) * 0.8, a: yuzAci(-Math.cos(a), -Math.sin(a)) });
    }
  } else if (t.id === 'takim/kafe') {
    uye.push({ id: P('masa'), x: 0, y: 0, a: 0 });
    for (let k = 0; k < 4; k++) {
      const a = (45 + k * 90) * rad, x = Math.cos(a) * 0.62, y = Math.sin(a) * 0.62, aci = yuzAci(-Math.cos(a), -Math.sin(a));
      uye.push({ id: P('sandalye'), x, y, a: aci });
      // Oturan kişinin başlangıcı oturağın ön kenarı: sandalyenin önüne 0,21 m (nesne_uret.js notu).
      if (k < n) uye.push({ id: P('oturan'), x: x - Math.sin(aci * rad) * 0.21, y: y + Math.cos(aci * rad) * 0.21, a: aci });
    }
  } else if (t.id === 'takim/kumsal') {
    uye.push({ id: P('semsiye'), x: 0, y: 0, a: 0 });
    for (let k = 0; k < 2; k++) {
      const x = k ? 0.75 : -0.75;
      uye.push({ id: P('sezlong'), x, y: -0.2, a: 0 });
      if (k < n) uye.push({ id: P('uzanan'), x, y: -0.2, a: 0 });
    }
  }
  return uye;
}
const TAKIM_SINIR = { 'takim/kalabalik': 60, 'takim/aile': 6, 'takim/kafe': 4, 'takim/kumsal': 2 };

// ---------------------------------------------------------------- geometri yardımcıları
function cokgendeMi(x, y, k) {
  let ic = false;
  for (let i = 0, j = k.length - 1; i < k.length; j = i++) {
    const a = k[i], b = k[j];
    if ((a.y > y) !== (b.y > y) && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) ic = !ic;
  }
  return ic;
}
function kenaraUzaklik(x, y, k) {
  let d = Infinity;
  for (let i = 0; i < k.length; i++) {
    const a = k[i], b = k[(i + 1) % k.length];
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2));
    d = Math.min(d, Math.hypot(x - a.x - t * dx, y - a.y - t * dy));
  }
  return d;
}
// Üç noktadan düzlem: z = ax + by + c (alanın yüksekliği); az noktada ortalama.
function duzlem(k) {
  const z0 = k.reduce((s, p) => s + p.z, 0) / k.length;
  if (k.length < 3) return () => z0;
  const [p, q, r] = k;
  const ux = q.x - p.x, uy = q.y - p.y, uz = q.z - p.z, vx = r.x - p.x, vy = r.y - p.y, vz = r.z - p.z;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (Math.abs(nz) < 1e-6) return () => z0;
  return (x, y) => p.z - (nx * (x - p.x) + ny * (y - p.y)) / nz;
}

export function initYerlestirme({ scene, nokta, isin, send, flash = () => {}, uret, katalog = () => [], etiket }) {
  const geoOnbellek = new Map(); // id -> { parcalar:[{geometry, renk}], model }
  const hayaletler = new Map(); // id -> [InstancedMesh]
  const kok = new THREE.Group();
  kok.name = 'lens-hayalet';
  kok.renderOrder = 10;
  scene.add(kok);
  const cizgiMat = new THREE.LineDashedMaterial({ color: 0xff7a3d, dashSize: 0.5, gapSize: 0.35, depthTest: false, transparent: true });
  const cizgi = new THREE.Line(new THREE.BufferGeometry(), cizgiMat);
  cizgi.renderOrder = 11;
  cizgi.frustumCulled = false;
  kok.add(cizgi);

  const d = {
    oge: null, kip: 'tek', aci: 0, isik: null, imlec: null, noktalar: [], aralik: 8, sik: 6,
    takim: null, // son yerleşen artırılabilir takım { t, anahtar, merkez, n, slotlar? }
    degisti: true, sayac: 0,
  };

  function modelAl(id) {
    let g = geoOnbellek.get(id);
    if (g !== undefined) return g;
    const [ad, v] = id.split('#');
    const m = uret(ad, Number(v) || 0);
    g = null;
    if (m) {
      const parcalar = m.parcalar.map((p) => {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(p.p, 3));
        geo.setIndex(new THREE.BufferAttribute(p.i, 1));
        const duz = geo.toNonIndexed();
        duz.computeVertexNormals();
        geo.dispose();
        return { geometry: duz, renk: p.renk, ad: p.ad, isik: !!p.isik };
      });
      g = { parcalar, model: m };
    }
    geoOnbellek.set(id, g);
    return g;
  }

  // SketchUp'a gidecek tanım (sayılar 4 basamak).
  function tanim(id) {
    const g = modelAl(id);
    if (!g) return null;
    const ko = katalog().find((o) => o.id === id.split('#')[0]);
    const ad = ko?.ad || id.split('/').pop();
    const r4 = (v) => Math.round(v * 1e4) / 1e4;
    return {
      ad: id.includes('#') ? `${ad} ${Number(id.split('#')[1]) + 1}` : ad,
      isik: ko?.isik || g.model.isik || null,
      parcalar: g.model.parcalar.map((p) => ({ ad: p.ad, renk: p.renk, mevsim: !!p.mevsim, isik: !!p.isik, saydam: p.saydam, p: Array.from(p.p, r4), i: Array.from(p.i) })),
    };
  }

  // ---------------------------------------------------------------- hayalet çizimi
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), ek = new THREE.Vector3(0, 0, 1), ol = new THREE.Vector3(), yer = new THREE.Vector3();
  function hayaletGoster(liste) {
    const say = new Map();
    for (const y of liste) say.set(y.id, (say.get(y.id) || 0) + 1);
    for (const [id, meshler] of hayaletler) if (!say.has(id)) for (const m of meshler) m.count = 0;
    const sira = new Map();
    for (const y of liste) {
      let meshler = hayaletler.get(y.id);
      const gerek = say.get(y.id);
      if (!meshler || meshler[0].instanceMatrix.count < gerek) {
        const g = modelAl(y.id);
        if (!g) continue;
        if (meshler) for (const m of meshler) { kok.remove(m); m.dispose(); }
        const kap = Math.max(16, 1 << Math.ceil(Math.log2(gerek)));
        meshler = g.parcalar.map((p) => {
          const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(p.renk[0] / 255, p.renk[1] / 255, p.renk[2] / 255, THREE.SRGBColorSpace), transparent: true, opacity: 0.55, depthWrite: false, roughness: 0.8, emissive: p.isik ? 0xffe0b0 : 0x000000 });
          const im = new THREE.InstancedMesh(p.geometry, mat, kap);
          im.frustumCulled = false;
          im.renderOrder = 10;
          im.count = 0;
          kok.add(im);
          return im;
        });
        hayaletler.set(y.id, meshler);
      }
      const k = sira.get(y.id) || 0;
      sira.set(y.id, k + 1);
      q.setFromAxisAngle(ek, (y.a || 0) * rad);
      const s = y.s || 1;
      m4.compose(yer.set(y.x, y.y, y.z), q, ol.set(s, s, s));
      for (const m of meshler) { m.setMatrixAt(k, m4); m.count = k + 1; m.instanceMatrix.needsUpdate = true; }
    }
  }

  function cizgiGoster(noktalar, kapali) {
    const pts = noktalar.map((p) => new THREE.Vector3(p.x, p.y, p.z + 0.05));
    if (kapali && pts.length > 2) pts.push(pts[0].clone());
    cizgi.geometry.dispose();
    cizgi.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    cizgi.computeLineDistances();
    cizgi.visible = pts.length > 1;
  }

  // ---------------------------------------------------------------- yerleşim listeleri
  const modelOlcu = (id) => { const g = modelAl(id); return g ? g.model : { en: 1, derin: 1, boy: 1 }; };
  const bitkiMi = (id) => (katalog().find((o) => o.id === id.split('#')[0])?.kategori) === 'bitki';

  function cizgiListesi(noktalar, oge, aralik) {
    const out = [];
    const r = rastgele(tohum(oge.id) + noktalar.length);
    let kalan = 0;
    const takim = oge.id === 'takim/agacli-yol';
    const id = takim ? P(oge.ornek) : oge.id;
    const mo = modelOlcu(id);
    const xBoyu = (mo.en || 1) > (mo.derin || 1) * 1.3; // çit gibi uzun nesneler çizgiye boyuna
    for (let i = 0; i + 1 < noktalar.length; i++) {
      const a = noktalar[i], b = noktalar[i + 1];
      const L = Math.hypot(b.x - a.x, b.y - a.y);
      if (L < 1e-3) continue;
      const yonA = Math.atan2(b.y - a.y, b.x - a.x) / rad;
      for (let t = kalan; t <= L + 1e-6; t += aralik) {
        const f = t / L, x = a.x + (b.x - a.x) * f, y = a.y + (b.y - a.y) * f, z = a.z + (b.z - a.z) * f;
        const aci = xBoyu ? yonA : yonA - 90;
        const bitki = bitkiMi(id) && !xBoyu;
        out.push({ id, x, y, z, a: bitki ? r() * 360 : aci, s: bitki ? 0.9 + r() * 0.2 : 1 });
        if (takim) out.push({ id: P('agac-izgarasi'), x, y, z, a: aci, s: 1 });
        if (out.length >= 1500) return out;
      }
      kalan = (L - kalan) % aralik === 0 ? 0 : aralik - ((L - kalan) % aralik);
      if (kalan >= aralik - 1e-6) kalan = 0;
    }
    return out;
  }

  function alanListesi(k, oge, sik) {
    if (k.length < 3) return [];
    const zf = duzlem(k);
    const r = rastgele(tohum(oge.id) + k.length * 17);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of k) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    const out = [];
    const izgara = (s, kabul, sec) => {
      for (let y = y0 + s / 2; y < y1; y += s) for (let x = x0 + s / 2; x < x1; x += s) {
        const jx = x + (r() - 0.5) * s * 0.7, jy = y + (r() - 0.5) * s * 0.7;
        if (!cokgendeMi(jx, jy, k) || !kabul(jx, jy)) continue;
        const e = sec(jx, jy);
        if (e) out.push({ ...e, x: jx, y: jy, z: zf(jx, jy) });
        if (out.length >= 1500) return;
      }
    };
    if (oge.id === 'takim/otopark') {
      // 2,5 m × 5 m park yerleri; sıralar sırt sırta, %70 dolu. Boş yerler sağ tıkla dolar (d.takim.slotlar).
      const slot = [];
      for (let y = y0 + 2.5, sira = 0; y < y1 - 2.4; y += 5, sira++) for (let x = x0 + 1.25; x < x1 - 1.2; x += 2.5) {
        if (cokgendeMi(x, y, k) && kenaraUzaklik(x, y, k) > 1.2) slot.push({ x, y, z: zf(x, y), a: sira % 2 ? 180 : 0 });
      }
      for (const s of slot) { s.dolu = r() < 0.7; s.id = r() < 0.12 ? P('taksi') : kimlik('binek', Math.floor(r() * 4)); }
      out.slotlar = slot;
      for (const s of slot) if (s.dolu) out.push({ id: s.id, x: s.x, y: s.y, z: s.z, a: s.a, s: 1 });
      return out;
    }
    if (oge.id === 'takim/orman-kenari') {
      const buyuk = ['cinar', 'ihlamur', 'fistik-cami', 'akasya'], kucuk = ['cali', 'erguvan', 'zeytin', 'lavanta', 'cali'];
      izgara(sik, (x, y) => kenaraUzaklik(x, y, k) > 2.5, () => ({ id: P(buyuk[Math.floor(r() * buyuk.length)]), a: r() * 360, s: 0.85 + r() * 0.3 }));
      izgara(Math.max(1.5, sik * 0.4), (x, y) => kenaraUzaklik(x, y, k) < 3.5 && r() < 0.8, () => ({ id: P(kucuk[Math.floor(r() * kucuk.length)]), a: r() * 360, s: 0.8 + r() * 0.4 }));
      return out;
    }
    const bitki = bitkiMi(oge.id);
    const insan = (katalog().find((o) => o.id === oge.id)?.kategori) === 'insan';
    izgara(sik, () => true, () => ({ id: oge.id, a: bitki || insan ? r() * 360 : d.aci, s: bitki ? 0.85 + r() * 0.3 : 1 }));
    return out;
  }

  function onizlemeListesi() {
    const o = d.oge;
    if (!o || !d.imlec) return [];
    const c = d.imlec;
    if (d.kip === 'tek') {
      if (o.takim) return takimUyeleri(o, o.n0 || 0, tohum(o.id + d.sayac)).map((u) => {
        const a = d.aci * rad, x = u.x * Math.cos(a) - u.y * Math.sin(a), y = u.x * Math.sin(a) + u.y * Math.cos(a);
        return { id: u.id, x: c.x + x, y: c.y + y, z: c.z, a: u.a + d.aci, s: 1 };
      });
      return [{ id: o.id, x: c.x, y: c.y, z: c.z, a: d.aci, s: 1 }];
    }
    const pts = [...d.noktalar, c];
    if (d.kip === 'cizgi') return pts.length > 1 ? cizgiListesi(pts, o, d.aralik) : [{ id: o.takim ? P(o.ornek) : o.id, x: c.x, y: c.y, z: c.z, a: d.aci, s: 1 }];
    return pts.length > 2 ? alanListesi(pts, o, d.sik) : [{ id: o.takim ? kimlik(o.ornek) : o.id, x: c.x, y: c.y, z: c.z, a: d.aci, s: 1 }];
  }

  const oAd = () => d.oge?.ad || '';
  function etiketYaz(liste, cx, cy) {
    if (!etiket) return;
    let yazi = '';
    if (d.oge && d.kip === 'cizgi' && d.noktalar.length) yazi = `${oAd()} × ${liste.filter((y) => !y.id.endsWith('agac-izgarasi')).length} · aralık ${sayiTr(d.aralik)} m`;
    else if (d.oge && d.kip === 'alan' && d.noktalar.length) yazi = `${oAd()} × ${liste.length}${d.oge.id === 'takim/otopark' ? '' : ` · sıklık ${sayiTr(d.sik)} m`}`;
    etiket.textContent = yazi;
    etiket.classList.toggle('hidden', !yazi);
    if (yazi) { etiket.style.left = `${cx + 18}px`; etiket.style.top = `${cy + 14}px`; }
  }
  const sayiTr = (v) => (Math.round(v * 10) / 10).toString().replace('.', ',');

  let sonListe = [];
  let sonXY = [0, 0];
  function yenile() {
    sonListe = onizlemeListesi();
    hayaletGoster(sonListe);
    if (d.kip !== 'tek' && d.imlec) cizgiGoster([...d.noktalar, d.imlec], d.kip === 'alan');
    else cizgi.visible = false;
    etiketYaz(sonListe, ...sonXY);
    d.degisti = true;
  }

  function temizle() {
    for (const m of hayaletler.values()) for (const im of m) im.count = 0;
    cizgi.visible = false;
    if (etiket) etiket.classList.add('hidden');
    d.degisti = true;
  }

  const yeniAnahtar = () => `lens_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
  function gonder(yerler, grup = null, ekler = {}) {
    if (!yerler.length && !grup) return;
    const tanimlar = {};
    for (const y of yerler) if (!(y.id in tanimlar)) tanimlar[y.id] = tanim(y.id);
    const r3 = (v) => Math.round(v * 1000) / 1000;
    send({ t: 'nesne_koy', tanimlar, grup, ...ekler, yerler: yerler.map((y) => ({ id: y.id, p: [r3(y.x), r3(y.y), r3(y.z)], a: Math.round((y.a || 0) * 10) / 10, s: y.s && y.s !== 1 ? Math.round(y.s * 1000) / 1000 : undefined, ...(y.ray ? { ray: y.ray, montaj: y.montaj } : {}), ...(y.isik ? { isik: y.isik } : {}) })) });
  }

  function merkezOf(liste) {
    const n = liste.length || 1;
    return [liste.reduce((s, y) => s + y.x, 0) / n, liste.reduce((s, y) => s + y.y, 0) / n, Math.min(...liste.map((y) => y.z))];
  }

  function yerlestir(cx, cy) {
    const o = d.oge;
    const liste = onizlemeListesi();
    if (!liste.length) return;
    if (d.kip === 'tek' && !o.takim) {
      const y = { ...liste[0] };
      if (o.tur === 'isik') {
        const montaj = o.montaj || null;
        if (montaj) { y.ray = isin(cx, cy); y.montaj = montaj; }
        if (d.isik) y.isik = d.isik;
      }
      gonder([y]);
      return;
    }
    if (d.kip === 'tek' && o.takim) {
      const merkez = [d.imlec.x, d.imlec.y, d.imlec.z];
      const t = { t: o, anahtar: yeniAnahtar(), merkez, n: o.n0 || 0, aci: d.aci, seed: tohum(o.id + d.sayac) };
      d.sayac++;
      gonder(liste, { ad: o.ad, takim: o.id.split('/')[1], anahtar: t.anahtar, merkez });
      if (o.artir) d.takim = t;
      return;
    }
  }

  // Çizgi/alan bitişi: grup olarak.
  function bitir() {
    const o = d.oge;
    if (!o || d.kip === 'tek') return false;
    const pts = d.noktalar;
    const yeter = d.kip === 'cizgi' ? pts.length >= 2 : pts.length >= 3;
    if (!yeter) { if (pts.length) flash(d.kip === 'cizgi' ? 'Çizgi için en az iki nokta tıkla.' : 'Alan için en az üç köşe tıkla.', 5000); return true; }
    const liste = d.kip === 'cizgi' ? cizgiListesi(pts, o, d.aralik) : alanListesi(pts, o, d.sik);
    if (!liste.length) { flash('Bu alana sığan yok; sıklığı tekerlekle artır.', 5000); return true; }
    const merkez = merkezOf(liste);
    const anahtar = yeniAnahtar();
    const takimAd = o.takim ? o.id.split('/')[1] : d.kip;
    gonder(liste, { ad: o.takim ? o.ad : `${o.ad} × ${liste.length}`, takim: takimAd, anahtar, merkez });
    if (o.id === 'takim/otopark') d.takim = { t: o, anahtar, merkez, slotlar: liste.slotlar };
    d.noktalar = [];
    yenile();
    return true;
  }

  // Son takıma +1 / -1 (sağ tık / Shift+sağ tık).
  function takimDegistir(fark) {
    const t = d.takim;
    if (!t) return false;
    if (t.slotlar) {
      const s = fark > 0 ? t.slotlar.find((x) => !x.dolu) : [...t.slotlar].reverse().find((x) => x.dolu);
      if (!s) { flash(fark > 0 ? 'Otoparkta boş yer kalmadı.' : 'Otopark boş.', 5000); return true; }
      s.dolu = fark > 0;
      gonder(t.slotlar.filter((x) => x.dolu).map((x) => ({ id: x.id, x: x.x, y: x.y, z: x.z, a: x.a })), { ad: t.t.ad, takim: 'otopark', anahtar: t.anahtar, merkez: t.merkez });
      return true;
    }
    const sinir = TAKIM_SINIR[t.t.id] ?? 20;
    const n = Math.max(0, Math.min(sinir, t.n + fark));
    if (n === t.n) { flash(fark > 0 ? `${t.t.ad}: yer kalmadı.` : `${t.t.ad}: çıkarılacak kimse yok.`, 5000); return true; }
    t.n = n;
    const a = t.aci * rad;
    const liste = takimUyeleri(t.t, n, t.seed).map((u) => ({ id: u.id, x: t.merkez[0] + u.x * Math.cos(a) - u.y * Math.sin(a), y: t.merkez[1] + u.x * Math.sin(a) + u.y * Math.cos(a), z: t.merkez[2], a: u.a + t.aci }));
    gonder(liste, { ad: t.t.ad, takim: t.t.id.split('/')[1], anahtar: t.anahtar, merkez: t.merkez });
    return true;
  }

  return {
    TAKIMLAR,
    /** Panelden seçim: oge (katalog öğesi ya da takım) ya da null (bırak). */
    sec(oge, { kip, isik } = {}) {
      d.oge = oge;
      d.noktalar = [];
      d.isik = isik || null;
      d.takim = null;
      if (oge?.takim) {
        d.kip = oge.kip;
        if (oge.aralik) d.aralik = oge.aralik;
        if (oge.sik) d.sik = oge.sik;
      } else if (oge) {
        d.kip = oge.tur === 'isik' ? 'tek' : kip || d.kip;
        const mo = modelOlcu(oge.id);
        const en = Math.max(mo.en || 1, mo.derin || 1);
        // Varsayılan aralık: büyük nesnede yan yana değecek kadar, küçükte biraz boşluklu; tekerlek değiştirir.
        d.aralik = Math.max(0.5, Math.round((en > 3 ? en * 0.8 : en * 1.4) * 2) / 2);
        if ((mo.en || 1) > (mo.derin || 1) * 1.3) d.aralik = Math.round((mo.en || 1) * 100) / 100; // çit: uç uca
        d.sik = Math.max(0.8, Math.round((en > 3 ? en * 0.9 : en * 1.5) * 2) / 2);
      }
      if (!oge) temizle(); else yenile();
    },
    set kip(k) { if (d.oge && !d.oge.takim && d.oge.tur !== 'isik') { d.kip = k; d.noktalar = []; yenile(); } else d.kip = k; },
    get kip() { return d.kip; },
    set isik(v) { d.isik = v; },
    get aktif() { return !!d.oge; },
    get oge() { return d.oge; },
    get durum() { return { kip: d.kip, aci: d.aci, aralik: d.aralik, sik: d.sik, noktalar: d.noktalar.length, takim: d.takim && { ad: d.takim.t.ad, n: d.takim.n } }; },
    get liste() { return sonListe; },
    hareket(cx, cy) {
      if (!d.oge) return;
      sonXY = [cx, cy];
      const p = nokta(cx, cy);
      if (!p) return;
      d.imlec = p;
      yenile();
    },
    tikla(cx, cy) {
      if (!d.oge) return;
      const p = nokta(cx, cy);
      if (!p) return;
      d.imlec = p;
      if (d.kip === 'tek') yerlestir(cx, cy);
      else { d.noktalar.push(p.clone()); yenile(); }
    },
    ciftTik() { return d.oge && d.kip !== 'tek' ? bitir() : false; },
    /** Sağ tık (sürüklemesiz): çizgi/alanı bitirir; tek kipte son takıma +1 (Shift -1) ya da kipi bırakır. */
    sagTik(shift) {
      if (!d.oge) return false;
      if (d.kip !== 'tek' && d.noktalar.length) return bitir();
      if (d.takim) return takimDegistir(shift ? -1 : 1);
      return false;
    },
    tekerlek(dy) {
      if (!d.oge || d.kip === 'tek' || !d.noktalar.length) return false;
      const k = dy > 0 ? 1 / 1.12 : 1.12;
      if (d.kip === 'cizgi') d.aralik = Math.min(100, Math.max(0.3, d.aralik * k));
      else d.sik = Math.min(60, Math.max(0.6, d.sik * k));
      yenile();
      return true;
    },
    tus(e) {
      if (!d.oge) return false;
      if (e.key === 'r' || e.key === 'R') { d.aci = (d.aci + (e.shiftKey ? -45 : 45) + 360) % 360; yenile(); return true; }
      if (e.key === 'Enter') return bitir();
      if (e.key === 'Backspace' && d.noktalar.length) { d.noktalar.pop(); yenile(); return true; }
      if (e.key === 'Escape') {
        if (d.noktalar.length) { d.noktalar = []; yenile(); return true; }
        return false; // panel kipi bırakır
      }
      return false;
    },
    /** Kare başına: hayalet değiştiyse bir kez yeniden çiz. */
    degisti() { const v = d.degisti; d.degisti = false; return v; },
    sonuc(msg) {
      if (!msg.ok) flash({ bos: 'Yerleştirilecek yer bulunamadı.', model: 'SketchUp modeli açık değil.' }[msg.neden] || 'Nesne yerleştirilemedi.', 5000);
    },
    modelAl,
    tanim,
  };
}
