// Lens - SketchUp ile aynı fare hareketleri, tuş atamaları Ayarlar'dan değişir.
//
// Varsayılan: orta tuş tıklanan noktanın çevresinde döndürür (SketchUp Yörünge),
// Shift + orta kaydırır, sağ tuş basılı sürükleme kaydırır, sol tuş boştadır.
// "Döndür" atanan tuşta Shift basılıysa kaydırır (SketchUp gibi).
// Çift orta tık: tıklanan noktayı ekranın ortasına getirir.
// Tekerlek: imlecin olduğu yere yakınlaştırır (zoomToCursor).
// Shift + Z: tümünü göster.

import * as THREE from 'three';

const Z = new THREE.Vector3(0, 0, 1);
const MAX_PITCH = THREE.MathUtils.degToRad(89);
const BTN = ['LEFT', 'MIDDLE', 'RIGHT'];
export const MOUSE_ACTIONS = { dondur: 'Döndür', kaydir: 'Kaydır', yok: 'Yok' };
export const MOUSE_DEFAULTS = Object.freeze({ sol: 'yok', orta: 'dondur', sag: 'kaydir' });
const KEYS = ['sol', 'orta', 'sag'];
const STORE = 'lens.fare';

export function loadMouse() {
  let m = {};
  try { m = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) { /* yok say */ }
  const out = { ...MOUSE_DEFAULTS };
  for (const k of KEYS) if (m[k] in MOUSE_ACTIONS) out[k] = m[k];
  return out;
}

export function initNavigation({ canvas, controls, getCamera, pickables, onFit }) {
  let map = loadMouse();
  controls.mouseButtons = { LEFT: null, MIDDLE: null, RIGHT: null };
  controls.zoomToCursor = true;
  controls.screenSpacePanning = true;

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let orbit = null;      // { id, x, y, pivot }
  let lastMiddle = null; // { t, x, y } çift tık için
  let lastPivot = null;

  function pick(ev) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, getCamera());
    const hits = raycaster.intersectObjects(pickables().filter((o) => o.visible), true);
    const hit = hits.find((h) => h.object.visible && !h.object.isLine && !h.object.isPoints);
    return hit ? hit.point.clone() : null;
  }

  // Kamerayı, yönünü ve hedefini birlikte bir eksen etrafında döndürür.
  function rotateAbout(pivot, axis, angle) {
    const q = new THREE.Quaternion().setFromAxisAngle(axis, angle);
    const cam = getCamera();
    cam.position.sub(pivot).applyQuaternion(q).add(pivot);
    controls.target.sub(pivot).applyQuaternion(q).add(pivot);
    cam.quaternion.premultiply(q);
  }

  // Önceki kaydırma/döndürmenin süzülme (damping) artığını durdur; yoksa
  // döndürürken görüntü kayar ve tıklanan nokta yerinden oynar.
  function stopInertia() {
    controls._panOffset?.set(0, 0, 0);
    controls._sphericalDelta?.set(0, 0, 0);
  }

  function onDown(ev) {
    if (ev.button > 2 || !controls.enabled) return;
    const action = map[KEYS[ev.button]];
    const now = performance.now();
    // Çift orta tık: noktayı ortala.
    if (ev.button === 1 && lastMiddle && now - lastMiddle.t < 350 && Math.hypot(ev.clientX - lastMiddle.x, ev.clientY - lastMiddle.y) < 6) {
      lastMiddle = null;
      const p = pick(ev);
      if (p) {
        stopInertia();
        controls.dispatchEvent({ type: 'start' });
        const d = p.clone().sub(controls.target);
        getCamera().position.add(d);
        controls.target.copy(p);
        controls.update();
        controls.dispatchEvent({ type: 'end' });
      }
      ev.preventDefault();
      ev.stopImmediatePropagation();
      return;
    }
    if (ev.button === 1) lastMiddle = { t: now, x: ev.clientX, y: ev.clientY };
    const name = BTN[ev.button];
    // OrbitControls Shift basılıyken döndürme ile kaydırmayı yer değiştirir;
    // kaydırma her zaman OrbitControls'un kendi pan'ıyla yapılır.
    const pan = action === 'kaydir' || (action === 'dondur' && ev.shiftKey);
    if (pan) { controls.mouseButtons[name] = ev.shiftKey ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN; return; }
    controls.mouseButtons[name] = null;
    if (action !== 'dondur') return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    orbit = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, pivot: pick(ev) || controls.target.clone() };
    lastPivot = orbit.pivot.clone();
    stopInertia();
    canvas.setPointerCapture(ev.pointerId);
    controls.dispatchEvent({ type: 'start' });
  }

  function onMove(ev) {
    if (!orbit || ev.pointerId !== orbit.id) return;
    const dx = ev.clientX - orbit.x;
    const dy = ev.clientY - orbit.y;
    orbit.x = ev.clientX;
    orbit.y = ev.clientY;
    const h = canvas.clientHeight || 1;
    const cam = getCamera();
    cam.up.copy(Z);
    // Yatay: dünya Z ekseni etrafında. Dikey: kameranın sağ ekseni etrafında, tepeye/alta takılmadan.
    rotateAbout(orbit.pivot, Z, (-2 * Math.PI * dx) / h);
    const fwd = new THREE.Vector3();
    cam.getWorldDirection(fwd);
    const pitch = Math.asin(THREE.MathUtils.clamp(fwd.z, -1, 1));
    let a = (-2 * Math.PI * dy) / h;
    a = THREE.MathUtils.clamp(pitch + a, -MAX_PITCH, MAX_PITCH) - pitch;
    if (Math.abs(a) > 1e-6) {
      const right = new THREE.Vector3().crossVectors(fwd, Z).normalize();
      if (right.lengthSq() > 0.5) rotateAbout(orbit.pivot, right, -a);
    }
    controls.update();
  }

  function onUp(ev) {
    if (!orbit || ev.pointerId !== orbit.id) return;
    try { canvas.releasePointerCapture(ev.pointerId); } catch (e) { /* yok say */ }
    orbit = null;
    controls.dispatchEvent({ type: 'end' });
  }

  // Yakalama aşamasında: OrbitControls'tan önce çalışsın.
  canvas.addEventListener('pointerdown', onDown, { capture: true });
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (/INPUT|SELECT|TEXTAREA/.test(tag)) return;
    if (e.shiftKey && (e.key === 'Z' || e.key === 'z')) { e.preventDefault(); onFit(); }
  });
  return {
    get orbiting() { return !!orbit; },
    get lastPivot() { return lastPivot; },
    /** Fare tuş atamaları: { sol, orta, sag } -> dondur | kaydir | yok */
    get mouse() { return { ...map }; },
    setMouse(m) {
      map = { ...MOUSE_DEFAULTS, ...m };
      try { localStorage.setItem(STORE, JSON.stringify(map)); } catch (e) { /* yok say */ }
    },
    /** Test ve araçlar için: ekrandaki noktanın altındaki dünya noktası. */
    pickAt: (x, y) => pick({ clientX: x, clientY: y }),
  };
}
