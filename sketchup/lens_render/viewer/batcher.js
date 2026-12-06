// Lens - hızlı çizim.
//
// Sahne ağacı (world) her parçayı ayrı bir Mesh olarak tutar; büyük modelde bu,
// her karede on binlerce ayrı çizim demek. Hızlı çizim açıkken sahne bir süre
// değişmeyince parçalar malzemeye göre toplanır. Görüntü aynıdır; yalnız çizim
// sayısı düşer. world ağacı yerinde kalır (seçim, sınırlar, güncellemeler onun
// üzerinden yürür); çizerken bir anlığına gizlenir.
//
// İki toplama yolu var:
// - 'birlesik' (0.4.30, varsayılan): opak parçalar dünya konumunda tek bir
//   geometride birleşir; her malzeme, model bölgelere ayrılarak birkaç parça olur.
//   Ekran kartına giden çizim sayısı birkaç yüzdür. Saydam parçalar (cam) uzaklığa
//   göre sıralanabilsin diye BatchedMesh'te kalır.
// - 'toplu' (0.4.27-0.4.29): her malzeme bir BatchedMesh. Windows'ta (ANGLE/D3D11)
//   çoklu çizim taklit edildiği için her kopya yine ayrı bir çizimdir; ağır modelde
//   (40 bin+ kopya) ~20 fps tavanı buradan gelir.
//
// Sahne değişince (tanım, etiket, gölge) topluluk yeniden kurulur: değişiklikler
// IDLE ms dursun (ya da en geç MAX_STALE ms geçsin), o arada eski topluluk
// çizilmeye devam eder; yavaş yola (her parça ayrı çizim) hiç düşülmez.
// Yalnız taşınan kopyaların köşeleri / matrisi yerinde güncellenir.

import * as THREE from 'three';

const IDLE = 400;
const MAX_STALE = 2500;
const CHUNK_V = 1 << 20;     // bir parçada en çok ~1M köşe
const SPLIT_V = 150000;      // bundan büyük malzemeler bölgelere ayrılır
const GRID = [4, 4, 2];      // bölge ızgarası (x, y, z)
// Kurulum karelere bölünür (Testçi: satış ofisinde tek karede ~0,9-1 sn takılma).
const STEP_MS = 6;           // eski topluluk çizilirken kare başına kurulum süresi
const STEP_MS_WAIT = 40;     // ilk kurulumda (çizilecek topluluk yok, görüntü bekler)
// Kurulum içindeki tek adım en çok ~DILIM_MS sürsün (0.4.98, Testçi: satış ofisinde açılışta ~1 sn donma ve
// yarım saniyede bir takılma). Ağaç gezme, matris güncelleme ve büyük parça birleştirme dilimlere bölünür.
const DILIM_MS = 4;
let dilimAt = 0;
const dilimDoldu = () => performance.now() - dilimAt > DILIM_MS;

const _m3 = new THREE.Matrix3();
const _v = new THREE.Vector3();
const _box = new THREE.Box3();

/**
 * Doku koordinatı olmayan parçaya SketchUp'ın varsayılan izdüşümü (v1 Adım 2): yüzey düzleminde, metre
 * cinsinden. Eksenler SketchUp'ın keyfi eksen kuralıyla (Vector3d#axes): dikey yüzeyde u yatay, v yukarı;
 * yatay yüzeyde u = x, v = y. Malzemenin doku boyu (repeat = 1 / boy) ölçeği verir. Konum tanımın kendi
 * ekseninde: grup taşınınca doku da onunla gider (SketchUp gibi).
 */
export function uvProjeksiyon(g) {
  if (g.attributes.uv) return g.attributes.uv;
  const p = g.attributes.position, n = g.attributes.normal, c = p.count;
  const uv = new Float32Array(c * 2);
  for (let i = 0; i < c; i++) {
    let nx = n ? n.getX(i) : 0, ny = n ? n.getY(i) : 0, nz = n ? n.getZ(i) : 1;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    // ax = (|nx|,|ny| < 1/64) ? Y × N : Z × N ; ay = N × ax
    let ax, ay, az;
    if (Math.abs(nx) < 1 / 64 && Math.abs(ny) < 1 / 64) { ax = nz; ay = 0; az = -nx; } else { ax = -ny; ay = nx; az = 0; }
    const la = Math.hypot(ax, ay, az) || 1; ax /= la; ay /= la; az /= la;
    const bx = ny * az - nz * ay, by = nz * ax - nx * az, bz = nx * ay - ny * ax;
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    uv[i * 2] = x * ax + y * ay + z * az;
    uv[i * 2 + 1] = x * bx + y * by + z * bz;
  }
  const a = new THREE.BufferAttribute(uv, 2);
  g.setAttribute('uv', a);
  return a;
}

/** Bir parçanın köşelerini dünya konumunda hedef dizilere yazar; kapsayan kutuyu büyütür. */
function writeVerts(m, P, N, v0, center, box) {
  const g = m.geometry;
  const pa = g.attributes.position;
  const na = g.attributes.normal;
  const e = m.matrixWorld.elements;
  const n = _m3.getNormalMatrix(m.matrixWorld).elements;
  const cx = center.x, cy = center.y, cz = center.z;
  const cnt = pa.count;
  const fast = !pa.isInterleavedBufferAttribute && pa.itemSize === 3;
  const src = fast ? pa.array : null;
  let o = v0 * 3;
  for (let i = 0; i < cnt; i++) {
    let x, y, z;
    if (fast) { const k = i * 3; x = src[k]; y = src[k + 1]; z = src[k + 2]; } else { x = pa.getX(i); y = pa.getY(i); z = pa.getZ(i); }
    const wx = e[0] * x + e[4] * y + e[8] * z + e[12];
    const wy = e[1] * x + e[5] * y + e[9] * z + e[13];
    const wz = e[2] * x + e[6] * y + e[10] * z + e[14];
    P[o] = wx - cx; P[o + 1] = wy - cy; P[o + 2] = wz - cz;
    if (box) {
      if (wx < box.min.x) box.min.x = wx; if (wx > box.max.x) box.max.x = wx;
      if (wy < box.min.y) box.min.y = wy; if (wy > box.max.y) box.max.y = wy;
      if (wz < box.min.z) box.min.z = wz; if (wz > box.max.z) box.max.z = wz;
    }
    if (na) {
      const nx = na.getX(i), ny = na.getY(i), nz = na.getZ(i);
      let ax = n[0] * nx + n[3] * ny + n[6] * nz;
      let ay = n[1] * nx + n[4] * ny + n[7] * nz;
      let az = n[2] * nx + n[5] * ny + n[8] * nz;
      const l = Math.hypot(ax, ay, az) || 1;
      ax /= l; ay /= l; az /= l;
      N[o] = Math.round(ax * 127); N[o + 1] = Math.round(ay * 127); N[o + 2] = Math.round(az * 127);
    }
    o += 3;
  }
}

export function createBatcher({ scene, world }) {
  let enabled = false;
  let mode = 'birlesik';
  let dirty = true;
  let lastChange = 0;
  let firstDirty = 0;
  let group = null;
  let buildMs = 0;
  let builds = 0;
  let culling = true; // kopya başına görüş alanı ayıklaması (yalnız BatchedMesh)
  let showTransparent = true;
  // Hız testi için: BatchedMesh'lerin kare başına JS süresi (ms) ve kopya sayısı.
  // kurulumAdimMs: son kurulumun en uzun tek adımı (bir karede takılma sınırı).
  const stats = { topluMs: 0, saydamKopya: 0, kurulumAdimMs: 0, inceParca: 0 };
  let lastBefore = 0;
  let detachedAt = -1;
  // Mesh -> { b: BatchedMesh, id } ya da { c: parça Mesh, v0, vc, det }
  let slot = new Map();
  // Sürmekte olan kurulum: yeni topluluk (bg) ve yuvaları (bs) hazırlanırken
  // eski topluluk çizilmeye devam eder; bitince yer değiştirir.
  let building = null; // { it, work, again, againAt }
  let bg = null;
  let bs = null;
  let waiting = false;

  function clear() {
    if (group) {
      scene.remove(group);
      for (const b of group.children) { if (b.isBatchedMesh) b.dispose(); else b.geometry.dispose(); }
      group = null;
    }
    slot.clear();
  }

  function addBatched(mat, list) {
    // BatchedMesh'te bütün geometrilerin öznitelikleri aynı olmalı: biri doku koordinatlıysa hepsi olur.
    if (mat.map || list.some((m) => m.geometry.attributes.uv)) for (const m of list) uvProjeksiyon(m.geometry);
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
    bm.visible = showTransparent || !mat.transparent;
    const obr = bm.onBeforeRender;
    bm.onBeforeRender = function (...a) {
      const t = performance.now();
      obr.apply(this, a);
      stats.topluMs += performance.now() - t;
    };
    if (mat.transparent) stats.saydamKopya += list.length;
    for (const g of geos.keys()) geos.set(g, bm.addGeometry(g));
    for (const m of list) {
      const id = bm.addInstance(geos.get(m.geometry));
      bm.setMatrixAt(id, m.matrixWorld);
      bs.set(m, { b: bm, id });
    }
    bm.computeBoundingSphere();
    bm.computeBoundingBox();
    bg.add(bm);
  }

  function* addChunk(mat, items) {
    let vc = 0;
    let ic = 0;
    const box = new THREE.Box3();
    for (const m of items) {
      const g = m.geometry;
      vc += g.attributes.position.count;
      ic += g.index ? g.index.count : g.attributes.position.count;
      if (!g.boundingBox) g.computeBoundingBox();
      box.union(_box.copy(g.boundingBox).applyMatrix4(m.matrixWorld));
      if (dilimDoldu()) { yield; dilimAt = performance.now(); }
    }
    // Konumlar parçanın ortasına göre: uzak koordinatlarda da hassasiyet kalsın.
    const center = box.getCenter(new THREE.Vector3());
    const P = new Float32Array(vc * 3);
    const N = new Int8Array(vc * 3);
    const I = vc > 65535 ? new Uint32Array(ic) : new Uint16Array(ic);
    // Dokulu malzeme: doku koordinatları da taşınır (tanım ekseninde kalır, kopya taşınınca değişmez).
    const U = mat.map ? new Float32Array(vc * 2) : null;
    const geo = new THREE.BufferGeometry();
    const mesh = new THREE.Mesh(geo, mat);
    let v0 = 0;
    let i0 = 0;
    for (const m of items) {
      const g = m.geometry;
      const cnt = g.attributes.position.count;
      writeVerts(m, P, N, v0, center, null);
      if (U) U.set(uvProjeksiyon(g).array.subarray(0, cnt * 2), v0 * 2);
      // Aynalanmış kopyada üçgen yönü ters döner; yüz yönü ışıkla uyuşsun diye çevir.
      const det = m.matrixWorld.determinant();
      const idx = g.index ? g.index.array : null;
      const n = idx ? idx.length : cnt;
      if (det < 0) {
        for (let k = 0; k < n; k += 3) {
          const a = idx ? idx[k] : k, b = idx ? idx[k + 1] : k + 1, c = idx ? idx[k + 2] : k + 2;
          I[i0 + k] = v0 + a; I[i0 + k + 1] = v0 + c; I[i0 + k + 2] = v0 + b;
        }
      } else if (idx) {
        for (let k = 0; k < n; k++) I[i0 + k] = v0 + idx[k];
      } else {
        for (let k = 0; k < n; k++) I[i0 + k] = v0 + k;
      }
      bs.set(m, { c: mesh, v0, vc: cnt, det: det < 0 });
      v0 += cnt;
      i0 += n;
      if (dilimDoldu()) { yield; dilimAt = performance.now(); }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(N, 3, true));
    if (U) geo.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    geo.setIndex(new THREE.BufferAttribute(I, 1));
    geo.boundingBox = box.clone().translate(center.clone().negate());
    geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere());
    mesh.position.copy(center);
    mesh.updateMatrix();
    mesh.updateMatrixWorld(true);
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = items[0].castShadow;
    mesh.receiveShadow = true;
    mesh.userData.lensChunk = true;
    bg.add(mesh);
  }

  function* addMerged(mat, list) {
    let total = 0;
    for (const m of list) total += m.geometry.attributes.position.count;
    let cells = [list];
    if (total > SPLIT_V) {
      // Bölgelere ayır: içerideyken görüş dışındaki bölgeler hiç çizilmez.
      const bounds = new THREE.Box3();
      const cs = [];
      for (const m of list) {
        const g = m.geometry;
        if (!g.boundingSphere) g.computeBoundingSphere();
        const c = _v.copy(g.boundingSphere.center).applyMatrix4(m.matrixWorld).clone();
        bounds.expandByPoint(c);
        cs.push(c);
        if (dilimDoldu()) { yield; dilimAt = performance.now(); }
      }
      const size = bounds.getSize(new THREE.Vector3());
      const map = new Map();
      list.forEach((m, i) => {
        const c = cs[i];
        const gx = Math.min(GRID[0] - 1, Math.floor(((c.x - bounds.min.x) / (size.x || 1)) * GRID[0]));
        const gy = Math.min(GRID[1] - 1, Math.floor(((c.y - bounds.min.y) / (size.y || 1)) * GRID[1]));
        const gz = Math.min(GRID[2] - 1, Math.floor(((c.z - bounds.min.z) / (size.z || 1)) * GRID[2]));
        const k = gx + GRID[0] * (gy + GRID[1] * gz);
        let l = map.get(k);
        if (!l) map.set(k, (l = []));
        l.push(m);
      });
      cells = [...map.values()];
    }
    for (const cell of cells) {
      let items = [];
      let vc = 0;
      for (const m of cell) {
        const c = m.geometry.attributes.position.count;
        if (items.length && vc + c > CHUNK_V) { yield* addChunk(mat, items); items = []; vc = 0; yield; dilimAt = performance.now(); }
        items.push(m);
        vc += c;
      }
      if (items.length) { yield* addChunk(mat, items); yield; dilimAt = performance.now(); }
    }
  }

  // Kenarlar: hepsi dünya konumunda tek LineSegments (tek çizim). Çizgiler açıkken tüm kenarlar
  // gelir (yüz binlerce); kopyalama parça parça yapılır, kare takılmasın.
  function* addLines(list) {
    let vc = 0;
    const box = new THREE.Box3();
    for (const l of list) {
      const g = l.geometry;
      vc += g.attributes.position.count;
      if (!g.boundingBox) g.computeBoundingBox();
      box.union(_box.copy(g.boundingBox).applyMatrix4(l.matrixWorld));
    }
    stats.cizgiNokta = vc;
    const center = box.getCenter(new THREE.Vector3());
    const P = new Float32Array(vc * 3);
    let v0 = 0;
    let since = 0;
    for (const l of list) {
      const c = l.geometry.attributes.position.count;
      writeVerts(l, P, null, v0, center, null);
      bs.set(l, { line: true });
      v0 += c;
      since += c;
      if (since > 200000) { since = 0; yield; }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
    geo.boundingBox = box.clone().translate(center.clone().negate());
    geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere());
    const seg = new THREE.LineSegments(geo, list[0].material);
    seg.position.copy(center);
    seg.updateMatrix();
    seg.updateMatrixWorld(true);
    seg.matrixAutoUpdate = false;
    bg.add(seg);
  }

  // İnce parça: korkuluk teli, dikme, küpeşte gibi. Doku pikseli kalınlığının 1,5 katından büyük olan
  // gölge haritası onları seçemez, noktalı leke yapar (Özcan 02.12): o haritaya katılmazlar, yakın
  // harita keskin çizer. Kalınlık: çizgi gibiyse ikinci küçük ölçü; ince ve seyrekse (tel takımı:
  // yüzey alanı kutusunun %30'undan az) en küçük ölçü. İnce dolu levha (saçak, sundurma) normal kalır.
  // Sınıflar: 0 normal, 1 <= 3 cm (tel), 2 <= 10 cm (dikme, küpeşte).
  const THICK = [0, 0.03, 0.1];
  function geoArea(g) {
    if (g.userData.lensArea !== undefined) return g.userData.lensArea;
    const p = g.attributes.position.array;
    const idx = g.index ? g.index.array : null;
    const n = idx ? idx.length : p.length / 3;
    let a = 0;
    for (let k = 0; k + 2 < n; k += 3) {
      const i = (idx ? idx[k] : k) * 3, j = (idx ? idx[k + 1] : k + 1) * 3, l = (idx ? idx[k + 2] : k + 2) * 3;
      const ux = p[j] - p[i], uy = p[j + 1] - p[i + 1], uz = p[j + 2] - p[i + 2];
      const vx = p[l] - p[i], vy = p[l + 1] - p[i + 1], vz = p[l + 2] - p[i + 2];
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
      a += Math.sqrt(cx * cx + cy * cy + cz * cz) / 2;
    }
    g.userData.lensArea = a;
    return a;
  }
  function thickClass(o) {
    if (!o.castShadow) return 0;
    const g = o.geometry;
    if (!g.boundingBox) g.computeBoundingBox();
    const s = _box.copy(g.boundingBox).applyMatrix4(o.matrixWorld).getSize(_v);
    const e = [s.x, s.y, s.z].sort((x, y) => x - y);
    let t = Infinity;
    if (e[1] <= THICK[2]) t = e[1];
    else if (e[0] <= THICK[2]) {
      const k = Math.cbrt(Math.abs(o.matrixWorld.determinant()));
      if (geoArea(g) * k * k < 0.3 * 2 * e[1] * e[2]) t = e[0];
    }
    return t <= THICK[1] ? 1 : t <= THICK[2] ? 2 : 0;
  }
  // Gölge geçişinde: haritanın doku pikseli (gölge kamerasında lensTexel) parçaya göre kabaysa çizme.
  function skipShadow(obj, shadowCamera) {
    const tx = shadowCamera.userData.lensTexel;
    return tx !== undefined && obj.userData.lensThick <= 1.5 * tx;
  }
  function markThin(obj, cls) {
    obj.userData.lensThick = THICK[cls];
    if (obj.isBatchedMesh) {
      const ob = obj.onBeforeShadow;
      let saved = -1;
      obj.onBeforeShadow = function (renderer, o, camera, shadowCamera, ...rest) {
        ob.call(this, renderer, o, camera, shadowCamera, ...rest);
        saved = -1;
        if (skipShadow(this, shadowCamera)) { saved = this._multiDrawCount; this._multiDrawCount = 0; }
      };
      obj.onAfterShadow = function () { if (saved >= 0) { this._multiDrawCount = saved; saved = -1; } };
    } else {
      obj.onBeforeShadow = function (renderer, o, camera, shadowCamera) { if (skipShadow(this, shadowCamera)) this.geometry.drawRange.count = 0; };
      obj.onAfterShadow = function () { this.geometry.drawRange.count = Infinity; };
    }
  }

  function* buildSteps() {
    dilimAt = performance.now();
    // Matrisler üst düzey kopya başına güncellenir, arada kare çizilebilir (tek adımda tüm ağaç ~65 ms'ydi).
    world.updateWorldMatrix(true, false);
    for (const c of world.children) {
      c.updateMatrixWorld(true);
      if (dilimDoldu()) { yield; dilimAt = performance.now(); }
    }
    yield;
    dilimAt = performance.now();
    const byMat = new Map(); // [malzeme, ince mi] => parçalar
    const lines = [];
    // Görünür ağaç dilim dilim gezilir (traverseVisible ile aynı sıra).
    const yigin = [world];
    while (yigin.length) {
      const o = yigin.pop();
      if (!o.visible) continue;
      if (o.userData.isLine) lines.push(o);
      else if (o.isMesh && o.userData.isPart) {
        let m = byMat.get(o.material);
        if (!m) byMat.set(o.material, (m = [[], [], []]));
        m[thickClass(o)].push(o);
      }
      const ch = o.children;
      for (let i = ch.length - 1; i >= 0; i--) yigin.push(ch[i]);
      if (dilimDoldu()) { yield; dilimAt = performance.now(); }
    }
    yield;
    dilimAt = performance.now();
    stats.saydamKopya = 0;
    stats.inceParca = 0;
    for (const [mat, pair] of byMat) {
      for (let t = 0; t < 3; t++) {
        const list = pair[t];
        if (!list.length) continue;
        const n0 = bg.children.length;
        if (mode === 'birlesik' && !mat.transparent) yield* addMerged(mat, list);
        else { addBatched(mat, list); yield; dilimAt = performance.now(); }
        if (t) { stats.inceParca += list.length; for (let k = n0; k < bg.children.length; k++) markThin(bg.children[k], t); }
      }
    }
    stats.cizgiNokta = 0;
    if (lines.length) yield* addLines(lines);
  }

  function disposeGroup(g) {
    for (const b of g.children) { if (b.isBatchedMesh) b.dispose(); else b.geometry.dispose(); }
  }

  function startBuild() {
    bg = new THREE.Group();
    bg.name = 'lens-hizli-cizim';
    bg.matrixAutoUpdate = false;
    bs = new Map();
    building = { it: buildSteps(), work: 0, again: false, againAt: 0, maxStep: 0 };
  }

  function abortBuild() {
    if (!building) return;
    disposeGroup(bg);
    bg = null;
    bs = null;
    building = null;
  }

  function finishBuild() {
    const b = building;
    clear();
    group = bg;
    slot = bs;
    bg = null;
    bs = null;
    building = null;
    scene.add(group);
    // Kurulum sürerken sahne yine değiştiyse topluluk eski kalır: sakinleşince yeniden kur.
    dirty = b.again;
    firstDirty = b.again ? b.againAt : 0;
    builds++;
    buildMs = Math.round(b.work);
    stats.kurulumAdimMs = Math.round(b.maxStep);
  }

  function stepBuild(budget) {
    const t0 = performance.now();
    const end = t0 + budget;
    let done = false;
    let a = t0;
    do {
      done = building.it.next().done;
      const n = performance.now();
      if (n - a > building.maxStep) building.maxStep = n - a;
      a = n;
    } while (!done && a < end);
    building.work += performance.now() - t0;
    if (done) finishBuild();
  }

  return {
    /** Sahne yapısı değişti: sakinleşince yeniden kurulur; o arada eski topluluk çizilir. */
    invalidate() {
      const now = performance.now();
      if (building && !building.again) { building.again = true; building.againAt = now; }
      if (!dirty || !firstDirty) firstDirty = now;
      dirty = true;
      lastChange = now;
    },
    /** Kopyalar taşındı: yalnız köşeleri / matrisleri güncelle. */
    moved(nodes) {
      if (building && !building.again) { building.again = true; building.againAt = performance.now(); }
      if (!enabled || dirty || !group) return;
      const touched = new Set();
      let missing = false;
      for (const node of nodes) {
        node.updateWorldMatrix(true, true);
        node.traverse((o) => {
          if (o.userData.isLine && slot.has(o)) { missing = true; return; } // çizgiler: yeniden kur
          if (missing || !o.isMesh || !o.userData.isPart) return;
          const s = slot.get(o);
          if (!s) { missing = true; return; }
          if (s.b) { s.b.setMatrixAt(s.id, o.matrixWorld); touched.add(s.b); return; }
          // Aynalama değiştiyse üçgen yönleri de değişir: yeniden kur.
          if ((o.matrixWorld.determinant() < 0) !== s.det) { missing = true; return; }
          const geo = s.c.geometry;
          const box = geo.boundingBox.clone().translate(s.c.position);
          writeVerts(o, geo.attributes.position.array, geo.attributes.normal.array, s.v0, s.c.position, box);
          geo.boundingBox.copy(box.translate(_v.copy(s.c.position).negate()));
          geo.boundingBox.getBoundingSphere(geo.boundingSphere);
          for (const a of [geo.attributes.position, geo.attributes.normal]) {
            a.addUpdateRange(s.v0 * 3, s.vc * 3);
            a.needsUpdate = true;
          }
        });
      }
      if (missing) { this.invalidate(); return; }
      for (const b of touched) { b.computeBoundingSphere(); b.computeBoundingBox(); }
    },
    setEnabled(v) {
      enabled = !!v;
      abortBuild();
      clear();
      dirty = true;
      firstDirty = 0;
      lastChange = 0;
    },
    /** 'birlesik' ya da 'toplu' (karşılaştırma için). */
    setMode(v) {
      if (v === mode) return;
      mode = v;
      abortBuild();
      clear();
      dirty = true;
      firstDirty = 0;
      lastChange = 0;
    },
    setCulling(v) {
      culling = !!v;
      if (group) for (const b of group.children) if (b.isBatchedMesh) b.perObjectFrustumCulled = culling;
    },
    get enabled() { return enabled; },
    get mode() { return mode; },
    get active() { return enabled && !dirty && !!group; },
    /** Yeniden kurulum bekliyor (bu arada eski topluluk ya da ağaç çiziliyor). */
    get pending() { return enabled && dirty; },
    get buildMs() { return buildMs; },
    /** İlk kurulum sürüyor, çizilecek topluluk yok: bu kare çizilmez (görüntü bir an bekler). */
    get waiting() { return waiting; },
    get builds() { return builds; },
    /** Çizilen topluluk (varsa; yeniden kurulurken eskisi): ekran kartıyla nokta seçimi bunu çizer. */
    get group() { return group; },
    get drawables() { return group ? group.children.length : 0; },
    /** Çizimden hemen önce: true dönerse world gizlenmiştir, after() ile geri açılır. */
    before() {
      waiting = false;
      if (!enabled) return false;
      if (dirty && !building) {
        const now = performance.now();
        if (now - lastChange > IDLE || (group && firstDirty && now - firstDirty > MAX_STALE)) startBuild();
      }
      // Kare başına kurulum payı: kare uzunsa (yavaş ekran kartı) biraz daha fazla.
      const nowB = performance.now();
      const frameMs = lastBefore ? nowB - lastBefore : 16;
      lastBefore = nowB;
      if (building) stepBuild(group ? Math.min(30, Math.max(STEP_MS, frameMs * 0.5)) : STEP_MS_WAIT);
      if (!group) {
        // İlk kurulum karelere bölünerek sürüyor: yavaş yoldan (her parça ayrı) çizmek
        // tek kareyi saniyelerce uzatırdı; görüntü kurulum bitene kadar bekler.
        waiting = !!building;
        return false; // kurulum başlamadı: eski yoldan çiz
      }
      group.visible = true;
      // Gizli ağacı çizim süresince sahneden çıkar: three.js görünmez düğümlerin de
      // matrislerini her karede gezer (satış ofisinde ~65 ms). Topluluk güncelken
      // ağaçta değişen bir şey yok; taşınan kopyalar moved() içinde güncellenir.
      // Kurulum bekliyorsa ağaç sahnede kalır, yeni düğümlerin matrisleri hesaplansın;
      // kurulum sürerken çıkarılır (kurulum matrisleri kendisi günceller, her karede
      // 65 ms ağaç gezmek kurulumu karelere bölmenin yararını yok ederdi).
      if (!dirty || building) {
        const i = scene.children.indexOf(world);
        if (i >= 0) { scene.children.splice(i, 1); detachedAt = i; }
      }
      world.visible = false;
      return true;
    },
    after(hid) {
      if (!hid) return;
      world.visible = true;
      if (detachedAt >= 0) { scene.children.splice(detachedAt, 0, world); detachedAt = -1; }
    },
    /** Hız testi: saydam (cam) toplulukları gizle/göster. */
    setTransparentVisible(v) {
      showTransparent = !!v;
      if (group) for (const b of group.children) if (b.isBatchedMesh && b.material.transparent) b.visible = showTransparent;
    },
    stats,
  };
}
