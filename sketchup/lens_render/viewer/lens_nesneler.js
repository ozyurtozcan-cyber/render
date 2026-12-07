// Yalnız Lens'teki nesneler (1.2.3, Özcan 07.12): Kütüphane > Nesne / Aydınlatma ile konan nesneler varsayılan
// olarak SketchUp modeline eklenmez; SketchUp yerlerini .skp içinde gizli not olarak tutar (lens_nesneler),
// görüntüleyici onları kendisi çizer. Aynı nesnenin bütün kopyaları parça başına tek InstancedMesh (hızlı).
// Armatürler gece ışık verir (isiklar havuzu), mevsim yaprak rengini değiştirir. Silgi bir yerleştirmeyi
// (satırı) seçer: sec(ışın) -> anahtar.
//
// Tablo: { anahtar => { ad, takim?, ogeler: [{ id, p:[x,y,z], a, s?, isik? }] } }

import * as THREE from 'three';

const SONBAHAR = [[214, 142, 48], [196, 98, 38], [226, 178, 64]];
const KIS = [148, 136, 118];
const rad = Math.PI / 180;

export function createLensNesneler({ scene, modelAl, patchMaterial, isiklar, isikBilgisi = () => null, degisti = () => {} }) {
  const kok = new THREE.Group();
  kok.name = 'lens-nesneler';
  scene.add(kok);
  const tablo = new Map();
  const malzemeler = new Map();
  const isikDugumleri = [];
  let mevsim = 'yaz';
  let raf = 0;

  function renkUygula(m) {
    const y = m.userData.renkYaz;
    const r = !m.userData.mevsim ? y : mevsim === 'sonbahar' ? SONBAHAR[(y[0] + y[1] + y[2]) % SONBAHAR.length] : mevsim === 'kis' ? KIS : y;
    m.color.setRGB(r[0] / 255, r[1] / 255, r[2] / 255, THREE.SRGBColorSpace);
  }

  // Parça malzemesi: aynı ad ve renk aynı malzeme (SketchUp'taki "Lens yaprak" gibi).
  function malzeme(p) {
    const k = `${p.ad}|${p.renk}|${p.isik ? 1 : 0}|${p.saydam ?? 1}`;
    let m = malzemeler.get(k);
    if (m) return m;
    const a = typeof p.saydam === 'number' && p.saydam < 1 ? p.saydam : 1;
    m = patchMaterial(new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide, transparent: a < 1, opacity: a, depthWrite: a >= 1 }));
    m.userData.renkYaz = p.renk || [200, 200, 200];
    m.userData.mevsim = !!p.mevsim;
    renkUygula(m);
    isiklar.malzeme(m, !!p.isik);
    malzemeler.set(k, m);
    return m;
  }

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), z = new THREE.Vector3(0, 0, 1), v = new THREE.Vector3(), s3 = new THREE.Vector3();
  function matris(o, hedef = m4) {
    const s = o.s || 1;
    q.setFromAxisAngle(z, (o.a || 0) * rad);
    return hedef.compose(v.set(o.p[0], o.p[1], o.p[2]), q, s3.set(s, s, s));
  }

  function kur() {
    raf = 0;
    for (const c of [...kok.children]) { kok.remove(c); if (c.isInstancedMesh) c.dispose(); }
    for (const n of isikDugumleri) isiklar.sil(n);
    isikDugumleri.length = 0;
    const gruplar = new Map();
    for (const [anahtar, kayit] of tablo) {
      for (const o of kayit?.ogeler || []) {
        if (!Array.isArray(o.p) || o.p.length < 3) continue;
        if (!gruplar.has(o.id)) gruplar.set(o.id, []);
        gruplar.get(o.id).push([anahtar, o]);
      }
    }
    for (const [id, liste] of gruplar) {
      const g = modelAl(id);
      if (!g) continue;
      const anahtarlar = liste.map((x) => x[0]);
      g.parcalar.forEach((p, i) => {
        const im = new THREE.InstancedMesh(p.geometry, malzeme(g.model.parcalar[i]), liste.length);
        liste.forEach(([, o], k) => im.setMatrixAt(k, matris(o)));
        im.instanceMatrix.needsUpdate = true;
        im.castShadow = true;
        im.receiveShadow = true;
        im.computeBoundingSphere();
        im.userData.anahtarlar = anahtarlar;
        kok.add(im);
      });
      const taban = isikBilgisi(id) || g.model.isik;
      if (taban) {
        for (const [, o] of liste) {
          const n = new THREE.Object3D();
          n.matrixAutoUpdate = false;
          matris(o, n.matrix);
          n.userData.isik = { ...taban, ...(o.isik || {}) };
          kok.add(n);
          isikDugumleri.push(n);
          isiklar.ekle(n);
        }
      }
    }
    degisti();
  }
  const yenile = () => { if (!raf) raf = requestAnimationFrame(kur); };

  return {
    kok,
    /** Bütün tablo (bağlanınca, geri al sonrası, gönderdikten sonra boş). */
    tablo(t) {
      tablo.clear();
      for (const [k, kayit] of Object.entries(t || {})) if (kayit) tablo.set(k, kayit);
      yenile();
    },
    /** Tek satır değişti (kayit null: silindi). */
    satir(anahtar, kayit) {
      if (kayit) tablo.set(anahtar, kayit); else tablo.delete(anahtar);
      yenile();
    },
    mevsim(v2) {
      if (!v2 || v2 === mevsim) return;
      mevsim = v2;
      for (const m of malzemeler.values()) if (m.userData.mevsim) renkUygula(m);
      degisti();
    },
    /** Işının çarptığı Lens nesnesinin satırı (Silgi). */
    sec(isinci) {
      const h = isinci.intersectObjects(kok.children.filter((c) => c.isInstancedMesh), false)[0];
      return h && h.object.userData.anahtarlar?.[h.instanceId] || null;
    },
    get sayi() { let n = 0; for (const k of tablo.values()) n += k.ogeler?.length || 0; return n; },
    /** SketchUp'a gönderirken gerekli nesne kimlikleri. */
    kimlikler() { const s = new Set(); for (const k of tablo.values()) for (const o of k.ogeler || []) s.add(o.id); return [...s]; },
  };
}
