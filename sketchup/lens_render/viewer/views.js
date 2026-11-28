// Lens - hazır görünümler (SketchUp'taki gibi) ve SketchUp eksenleri.

import * as THREE from 'three';

// Bakış: kamera merkezden bu yöne konur; up: kameranın yukarı yönü.
export const VIEWS = {
  ust: { label: 'Üst', tip: 'Üst (plan) görünüm', dir: [0, 0, 1], up: [0, 1, 0] },
  on: { label: 'Ön', tip: 'Ön görünüm', dir: [0, -1, 0], up: [0, 0, 1] },
  sag: { label: 'Sağ', tip: 'Sağ görünüm', dir: [1, 0, 0], up: [0, 0, 1] },
  arka: { label: 'Arka', tip: 'Arka görünüm', dir: [0, 1, 0], up: [0, 0, 1] },
  sol: { label: 'Sol', tip: 'Sol görünüm', dir: [-1, 0, 0], up: [0, 0, 1] },
  // İzo: her tıkta bir köşe (ön-sağ, arka-sağ, arka-sol, ön-sol), sonra başa döner.
  izo: { label: 'İzo', tip: 'İzometrik: her tıkta bir köşe', dir: [1, -1, 0.82], up: [0, 0, 1],
    corners: [[1, -1, 0.82], [1, 1, 0.82], [-1, 1, 0.82], [-1, -1, 0.82]] },
};

/**
 * Kamerayı hazır görünüme alır; model ekrana sığar.
 * box: modelin sınır kutusu, aspect: pencere en/boy oranı.
 */
export function placeView(key, { camera, target, box, aspect, corner = 0 }) {
  const v = VIEWS[key];
  if (!v || box.isEmpty()) return false;
  const vdir = v.corners ? v.corners[((corner % v.corners.length) + v.corners.length) % v.corners.length] : v.dir;
  const center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.5);
  const dir = new THREE.Vector3(...vdir).normalize();
  const vfov = THREE.MathUtils.degToRad(camera.fov || 35);
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * (aspect || 1));
  const dist = (radius / Math.sin(Math.min(vfov, hfov) / 2)) * 1.02;
  camera.up.fromArray(v.up);
  camera.position.copy(center).addScaledVector(dir, dist);
  target.copy(center);
  camera.lookAt(center);
  return true;
}

/**
 * SketchUp eksenleri: kırmızı (X), yeşil (Y), mavi (Z). Artı yönde düz,
 * eksi yönde noktalı çizgi; orijinden çıkar.
 */
export function makeAxes(length = 1000) {
  const g = new THREE.Group();
  g.name = 'eksenler';
  const axes = [[1, 0, 0, 0xff0000], [0, 1, 0, 0x00a000], [0, 0, 1, 0x0000ff]];
  for (const [x, y, z, color] of axes) {
    const pos = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(x, y, z).multiplyScalar(length)]);
    const neg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(-x, -y, -z).multiplyScalar(length)]);
    const solid = new THREE.Line(pos, new THREE.LineBasicMaterial({ color, fog: false, toneMapped: false }));
    const dashed = new THREE.Line(neg, new THREE.LineDashedMaterial({ color, dashSize: 0.25, gapSize: 0.25, fog: false, toneMapped: false }));
    dashed.computeLineDistances();
    for (const l of [solid, dashed]) { l.frustumCulled = false; l.renderOrder = 2; g.add(l); }
  }
  // Çizgiler seçilemesin / gölge almasın.
  g.traverse((o) => { o.raycast = () => {}; });
  return g;
}

/** Noktalı çizgi aralığını uzaklığa göre ayarla (SketchUp gibi ekranda hep benzer görünsün). */
export function scaleDashes(axes, distance) {
  const d = THREE.MathUtils.clamp(distance * 0.012, 0.02, 50);
  axes.traverse((o) => {
    if (o.material?.isLineDashedMaterial && Math.abs(o.material.dashSize - d) / d > 0.25) {
      o.material.dashSize = d;
      o.material.gapSize = d;
    }
  });
}
