// Lens - hızlı çizim (deneme).
//
// Sahne ağacı (world) her parçayı ayrı bir Mesh olarak tutar; büyük modelde bu,
// her karede on binlerce ayrı çizim demek. Hızlı çizim açıkken sahne bir süre
// değişmeyince aynı malzemeli bütün parçalar tek bir BatchedMesh'te toplanır:
// tekrar eden tanımın geometrisi bir kez saklanır, her kopya yalnız bir matris.
// Görüntü aynıdır; yalnız çizim sayısı düşer. world ağacı yerinde kalır (seçim,
// sınırlar, güncellemeler onun üzerinden yürür); çizerken bir anlığına gizlenir.
//
// Sahne değişince (tanım, etiket, gölge) topluluk düşer ve eski yoldan çizilir;
// IDLE ms değişiklik olmazsa yeniden kurulur. Yalnız taşınan kopyaların
// matrisi yerinde güncellenir, yeniden kurmaya gerek kalmaz.

import * as THREE from 'three';

const IDLE = 700;

export function createBatcher({ scene, world }) {
  let enabled = false;
  let dirty = true;
  let lastChange = 0;
  let group = null;
  let buildMs = 0;
  let culling = true; // kopya başına görüş alanı ayıklaması (CPU) — kapalıysa GPU hepsini çizer
  const slot = new Map(); // Mesh -> [BatchedMesh, instanceId]

  function clear() {
    if (group) {
      scene.remove(group);
      for (const b of group.children) b.dispose();
      group = null;
    }
    slot.clear();
  }

  function build() {
    const t0 = performance.now();
    clear();
    world.updateMatrixWorld(true);
    const byMat = new Map();
    world.traverseVisible((o) => {
      if (!o.isMesh || !o.userData.isPart) return;
      let list = byMat.get(o.material);
      if (!list) byMat.set(o.material, (list = []));
      list.push(o);
    });
    group = new THREE.Group();
    group.name = 'lens-hizli-cizim';
    group.matrixAutoUpdate = false;
    for (const [mat, list] of byMat) {
      const geos = new Map();
      let vc = 0;
      let ic = 0;
      for (const m of list) {
        if (geos.has(m.geometry)) continue;
        geos.set(m.geometry, -1);
        vc += m.geometry.attributes.position.count;
        ic += m.geometry.index ? m.geometry.index.count : 0;
      }
      const bm = new THREE.BatchedMesh(list.length, vc, ic, mat);
      bm.castShadow = list[0].castShadow;
      bm.receiveShadow = true;
      bm.sortObjects = !!mat.transparent;
      bm.matrixAutoUpdate = false;
      bm.perObjectFrustumCulled = culling;
      for (const g of geos.keys()) geos.set(g, bm.addGeometry(g));
      for (const m of list) {
        const id = bm.addInstance(geos.get(m.geometry));
        bm.setMatrixAt(id, m.matrixWorld);
        slot.set(m, [bm, id]);
      }
      bm.computeBoundingSphere();
      bm.computeBoundingBox();
      group.add(bm);
    }
    scene.add(group);
    dirty = false;
    buildMs = Math.round(performance.now() - t0);
  }

  return {
    /** Sahne yapısı değişti: topluluk düşer, sakinleşince yeniden kurulur. */
    invalidate() {
      dirty = true;
      lastChange = performance.now();
      if (group) group.visible = false;
    },
    /** Kopyalar taşındı: yalnız matrisleri güncelle. */
    moved(nodes) {
      if (!enabled || dirty || !group) return;
      let touched = false;
      for (const node of nodes) {
        node.updateWorldMatrix(true, true);
        node.traverse((o) => {
          if (!o.isMesh || !o.userData.isPart) return;
          const s = slot.get(o);
          if (!s) { touched = null; return; }
          s[0].setMatrixAt(s[1], o.matrixWorld);
          if (touched !== null) touched = true;
        });
      }
      if (touched === null) { this.invalidate(); return; }
      if (touched) for (const b of group.children) { b.computeBoundingSphere(); b.computeBoundingBox(); }
    },
    setEnabled(v) {
      enabled = !!v;
      clear();
      dirty = true;
      lastChange = 0;
    },
    setCulling(v) {
      culling = !!v;
      if (group) for (const b of group.children) b.perObjectFrustumCulled = culling;
    },
    get enabled() { return enabled; },
    get active() { return enabled && !dirty && !!group; },
    get buildMs() { return buildMs; },
    /** Çizimden hemen önce: true dönerse world gizlenmiştir, after() ile geri açılır. */
    before() {
      if (!enabled) return false;
      if (dirty && performance.now() - lastChange > IDLE) build();
      if (dirty || !group) return false;
      group.visible = true;
      world.visible = false;
      return true;
    },
    after(hid) {
      if (hid) world.visible = true;
    },
  };
}
