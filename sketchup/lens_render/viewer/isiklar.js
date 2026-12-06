// Lens armatür ışıkları (v1 Adım 4, Aydınlatma). SketchUp'taki Lens armatürü (bileşen, "isik" özniteliği
// {tip, k, guc, aci}) görüntüde gece yanar: kameraya en yakın HAVUZ kadar armatür gerçek ışık olur, öbürleri
// yalnız parlar (ışık veren yüzleri, malzemede isik). Işık sayısı sabit tutulur: sayı değişince three.js bütün
// gölgelendiricileri yeniden derler (takılma). Havuz yalnız modelde armatür varken ve gece sahneye girer.
// Gündüz ve "SketchUp" tonunda ışık yok (o ton güneşi kendi formülüyle çizer).

import * as THREE from 'three';

export const HAVUZ = 8;
// Güç 1 = ~800 lm'lik ev armatürü. Lens'in ışık ölçeği güneşe göre ayarlandı (gece görüntüsünde göz kararı).
const LUMEN_1 = 800;
const OLCEK = 0.35;

/** Kelvin -> doğrusal RGB (Tanner Helland yaklaşımı, sRGB'den çevrilir). */
export function kelvinRenk(k, hedef = new THREE.Color()) {
  const t = Math.min(40000, Math.max(1000, k)) / 100;
  let r, g, b;
  if (t <= 66) { r = 255; g = 99.4708025861 * Math.log(t) - 161.1195681661; }
  else { r = 329.698727446 * Math.pow(t - 60, -0.1332047592); g = 288.1221695283 * Math.pow(t - 60, -0.0755148492); }
  if (t >= 66) b = 255; else if (t <= 19) b = 0; else b = 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  const c = (v) => Math.min(255, Math.max(0, v)) / 255;
  return hedef.setRGB(c(r), c(g), c(b), THREE.SRGBColorSpace);
}

export function createIsiklar({ scene }) {
  const kayitlar = new Set(); // dünya düğümleri (userData.isik)
  const parlayanlar = new Set(); // ışık veren yüz malzemeleri
  const havuz = [];
  let sahnede = false;
  let sonGuncelleme = 0;
  let surum = 0, sonSurum = -1;
  const v = new THREE.Vector3(), yon = new THREE.Vector3(), kam = new THREE.Vector3();
  const renk = new THREE.Color();

  function havuzKur() {
    for (let i = 0; i < HAVUZ; i++) {
      const l = new THREE.SpotLight(0xffffff, 0, 30, Math.PI / 2, 0.5, 2);
      l.castShadow = false;
      l.visible = true; // görünmez ışık da sayıya girer; sayı sabit kalsın diye hep görünür, şiddet 0
      l.userData.lensIsik = true;
      havuz.push(l);
    }
  }

  function sahneyeAl(v2) {
    if (v2 === sahnede) return;
    if (!havuz.length) havuzKur();
    sahnede = v2;
    for (const l of havuz) {
      if (v2) scene.add(l, l.target);
      else scene.remove(l, l.target);
    }
  }

  return {
    ekle(node) { kayitlar.add(node); surum++; },
    sil(node) { if (kayitlar.delete(node)) surum++; },
    malzeme(m, isik) { if (isik) parlayanlar.add(m); else parlayanlar.delete(m); },
    get sayi() { return kayitlar.size; },
    get havuz() { return havuz; },
    get sahnede() { return sahnede; },
    /** Her karede: gece payı ve kamera. Seçim saniyede en çok 4 kez (ya da armatür listesi değişince). */
    guncelle(camera, gece, simdi = performance.now()) {
      const yanik = gece > 0.02;
      for (const m of parlayanlar) {
        const e = yanik ? gece * 3 : 0;
        if (m.emissiveIntensity !== e) { m.emissive.setRGB(1, 0.86, 0.68); m.emissiveIntensity = e; }
      }
      const gerekli = yanik && kayitlar.size > 0;
      if (!gerekli) { if (sahnede) for (const l of havuz) l.intensity = 0; sahneyeAl(sahnede && kayitlar.size > 0); return; }
      sahneyeAl(true);
      if (simdi - sonGuncelleme < 250 && sonSurum === surum) {
        for (const l of havuz) if (l.userData.taban) l.intensity = l.userData.taban * gece;
        return;
      }
      sonGuncelleme = simdi; sonSurum = surum;
      camera.getWorldPosition(kam);
      const adaylar = [];
      for (const n of kayitlar) {
        if (!n.parent || !n.visible) continue;
        n.updateWorldMatrix(true, false);
        v.setFromMatrixPosition(n.matrixWorld);
        adaylar.push([v.distanceToSquared(kam), n, v.clone()]);
      }
      adaylar.sort((a, b) => a[0] - b[0]);
      havuz.forEach((l, i) => {
        const a = adaylar[i];
        if (!a) { l.intensity = 0; l.userData.taban = 0; return; }
        const [, n, p] = a;
        const is = n.userData.isik || {};
        const tip = is.tip || 'nokta';
        yon.set(0, 0, -1).transformDirection(n.matrixWorld);
        l.position.copy(p).addScaledVector(yon, 0.03);
        l.target.position.copy(p).addScaledVector(yon, 1);
        l.target.updateMatrixWorld();
        const aci = tip === 'spot' ? (is.aci || 40) : 170;
        l.angle = Math.min(Math.PI / 2, (aci / 2) * Math.PI / 180);
        l.penumbra = tip === 'spot' ? 0.35 : 0.8;
        l.distance = tip === 'serit' ? 6 : 18;
        kelvinRenk(is.k || 3000, renk);
        l.color.copy(renk);
        // Işık şiddeti (kandela) = lümen / koninin katı açısı.
        const kati = 2 * Math.PI * (1 - Math.cos(l.angle));
        l.userData.taban = (LUMEN_1 * (is.guc ?? 1) / kati) * OLCEK;
        l.intensity = l.userData.taban * gece;
      });
    },
  };
}
