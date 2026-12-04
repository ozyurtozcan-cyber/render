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
const SIN_MAX = Math.sin(MAX_PITCH);
const NEAR_MAX = 0.05;  // kameranın en büyük yakın kırpma uzaklığı (m)
const NEAR_MIN = 0.002;
const BTN = ['LEFT', 'MIDDLE', 'RIGHT'];
// 0.4.75 Fare menüsü (Özcan 02.12, tasarım B): dört tuş (sol, tekerlek, sağ, yan) ve yedi işlev.
// Tekerleği çevirmek hep yakınlaştırır; "Zoom" atanan tuş basılı sürüklenince yakınlaştırır.
export const MOUSE_ACTIONS = { dondur: 'Orbit', kaydir: 'Pan', zoom: 'Zoom', bak: 'Etrafa bak', gunes: 'Güneş', sahne: 'Sahne', yok: 'Boş' };
export const MOUSE_DEFAULTS = Object.freeze({ sol: 'yok', orta: 'dondur', sag: 'kaydir', yan: 'sahne' });
const KEYS = ['sol', 'orta', 'sag', 'yan', 'yan']; // ev.button 3 (geri) ve 4 (ileri) yan tuşlar
const STORE = 'lens.fare';

export function loadMouse() {
  let m = {};
  try { m = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) { /* yok say */ }
  const out = { ...MOUSE_DEFAULTS };
  for (const k of KEYS) if (m[k] in MOUSE_ACTIONS) out[k] = m[k];
  return out;
}

export function initNavigation({ canvas, controls, getCamera, pickables, gpuPick, onFit, onSun, onScene }) {
  let map = loadMouse();
  controls.mouseButtons = { LEFT: null, MIDDLE: null, RIGHT: null };
  controls.zoomToCursor = true; // dik görünümde (OrbitControls yakınlaştırması)
  controls.screenSpacePanning = true;

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let orbit = null;      // { id, x, y, pivot, mode: dondur | zoom | bak | gunes }
  let lastMiddle = null; // { t, x, y } çift tık için
  let lastPivot = null;

  function pick(ev) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    // Önce ekran kartıyla (0.4.98): imlecin altındaki tek pikselin derinliği okunur; ağır modelde tüm parçaları
    // tek tek taramaktan (satış ofisi ~34 ms/tık) çok hızlı. Kullanılamıyorsa (ilk kurulum sürerken) ışınla aranır.
    if (gpuPick) { const p = gpuPick(ev.clientX, ev.clientY, r); if (p !== undefined) return p; }
    return rayPick();
  }
  function rayPick() {
    raycaster.setFromCamera(ndc, getCamera());
    // Yalnız gerçekten görünen yüzler (0.4.98, Codex incelemesi): etiketi kapalı grubun altındaki yüzün kendi
    // görünürlüğü açık kalır; three.js ışın sorgusu üst düğümlere bakmadığı için gizli yüz imleci yakalıyordu.
    // Gizli alt ağaçlar hiç gezilmez (ağır modelde sorgu da kısalır).
    const adaylar = [];
    for (const kok of pickables()) {
      if (kok.visible) kok.traverseVisible((o) => { if (o.isMesh && !o.isLine && !o.isPoints) adaylar.push(o); });
    }
    const hit = raycaster.intersectObjects(adaylar, false)[0];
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

  const fwdOf = (cam) => cam.getWorldDirection(new THREE.Vector3());

  // Kameranın sağ ekseni (yatay). Tam tepeden bakışta da tanımlı: kameranın
  // kendi X ekseninden alınır (bakış ile Z'nin çarpımı orada sıfırdır).
  function rightOf(cam) {
    const r = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
    r.z = 0;
    if (r.lengthSq() < 1e-8) r.set(1, 0, 0);
    return r.normalize();
  }

  // Hedefi, görüntüyü değiştirmeden bakış ışını üzerinde verilen derinliğe al.
  // Kaydırma hızı ve OrbitControls'un yörünge yarıçapı bu derinliğe göre olur;
  // yaklaşınca hedef kameraya yapışıp hareketler donmasın diye.
  function setDepth(depth) {
    const cam = getCamera();
    if (!cam.isPerspectiveCamera) return;
    const d = Math.max(depth, 0.05);
    controls.target.copy(cam.position).addScaledVector(fwdOf(cam), d);
  }

  // Yakın kırpma düzlemi yüzeye uzaklıkla küçülür; çok yaklaşınca model kesilmesin.
  function fitNear(dist) {
    const cam = getCamera();
    if (!cam.isPerspectiveCamera || !Number.isFinite(dist)) return;
    const n = THREE.MathUtils.clamp(dist * 0.05, NEAR_MIN, NEAR_MAX);
    if (Math.abs(n - cam.near) / cam.near > 0.2) { cam.near = n; cam.updateProjectionMatrix(); }
  }

  // İmlecin altındaki nokta; boşluksa bakış ışını üzerinde hedef derinliğinde bir nokta.
  function pivotAt(ev) {
    const hit = pick(ev);
    if (hit) return hit;
    const cam = getCamera();
    const depth = Math.max(cam.position.distanceTo(controls.target), 1);
    raycaster.setFromCamera(ndc, cam); // ekran kartı seçimi ışını kurmaz
    return raycaster.ray.at(depth, new THREE.Vector3());
  }

  // Tam tepeden (ya da tam alttan) bakarken döndürmeye başlamadan önce kamerayı
  // en fazla 89°'ye eğ; yoksa Z yukarıyken yön belirsiz kalır ve döndürme kilitlenir.
  function unlockVertical(pivot) {
    const cam = getCamera();
    const fwd = fwdOf(cam);
    if (Math.abs(fwd.z) <= SIN_MAX) return;
    const pitch = Math.asin(THREE.MathUtils.clamp(fwd.z, -1, 1));
    const target = Math.sign(pitch) * MAX_PITCH;
    rotateAbout(pivot, rightOf(cam), target - pitch);
  }

  // Yan tuş yedekleri (Özcan 03.12 "yan tuşa sahne atadım tepki yok"): bazı fare yazılımları ve pencereler geri/ileri
  // tuşunu pointerdown olarak vermez; yalnız mouseup/auxclick ya da tarayıcı geri/ileri tuşu (BrowserBack, Alt+←/→) gelir.
  // Hepsi aynı işi yapar; aynı basış iki kez sayılmaz.
  let yanBasildi = false, sonYan = 0;
  function yanTus(dir) {
    const now = performance.now();
    if (now - sonYan < 250) return;
    sonYan = now;
    if (map.yan === 'sahne') onScene?.(dir);
  }
  function onDown(ev) {
    if (ev.button > 4 || !controls.enabled) return;
    const action = map[KEYS[ev.button]];
    const now = performance.now();
    // Sahne: tıklayınca sıradaki sahne (yan tuşlarda geri tuşu öncekine döner).
    if (action === 'sahne' || ev.button > 2) {
      if (ev.button <= 2) controls.mouseButtons[BTN[ev.button]] = null;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (ev.button > 2) yanBasildi = true;
      if (action === 'sahne') { if (ev.button > 2) yanTus(ev.button === 3 ? -1 : 1); else onScene?.(1); }
      else if (action !== 'yok') startDrag(ev, action);
      return;
    }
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
    if (pan) {
      // İmlecin altındaki nokta imleçle birlikte kaysın (SketchUp gibi).
      const hit = pick(ev);
      if (hit) {
        stopInertia();
        const cam = getCamera();
        const depth = hit.clone().sub(cam.position).dot(fwdOf(cam));
        setDepth(depth);
        fitNear(cam.position.distanceTo(hit));
      }
      controls.mouseButtons[name] = ev.shiftKey ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
      return;
    }
    controls.mouseButtons[name] = null;
    if (action === 'zoom' || action === 'bak' || action === 'gunes') {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      startDrag(ev, action);
      return;
    }
    if (action !== 'dondur') return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    orbit = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, pivot: pivotAt(ev), mode: 'dondur' };
    lastPivot = orbit.pivot.clone();
    stopInertia();
    const cam = getCamera();
    // Hedef dönme noktasının derinliğinde; kamera yukarı yönü Z (tepeden bakışta önce eğilir).
    setDepth(orbit.pivot.clone().sub(cam.position).dot(fwdOf(cam)));
    unlockVertical(orbit.pivot);
    cam.up.copy(Z);
    fitNear(cam.position.distanceTo(orbit.pivot));
    controls.update();
    canvas.setPointerCapture(ev.pointerId);
    controls.dispatchEvent({ type: 'start' });
  }

  // Zoom / Etrafa bak / Güneş sürüklemesi (yan tuşta da: kayıtlı işlev hangisiyse).
  function startDrag(ev, mode) {
    if (mode === 'kaydir' || mode === 'dondur') return; // yan tuşa Orbit/Pan: tarayıcı yan tuşu sürüklemeyi desteklemez, yok say
    stopInertia();
    orbit = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, mode, pivot: mode === 'zoom' ? pivotAt(ev) : null };
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) { /* yok say */ }
    if (mode !== 'gunes') controls.dispatchEvent({ type: 'start' });
  }

  function onMove(ev) {
    if (!orbit || ev.pointerId !== orbit.id) return;
    const dx = ev.clientX - orbit.x;
    const dy = ev.clientY - orbit.y;
    orbit.x = ev.clientX;
    orbit.y = ev.clientY;
    const h = canvas.clientHeight || 1;
    const cam = getCamera();
    if (orbit.mode === 'gunes') { onSun?.(dx / (canvas.clientWidth || 1), dy / h); return; }
    if (orbit.mode === 'zoom') {
      // Aşağı sürükle: yaklaş, yukarı: uzaklaş (tıklanan noktaya doğru).
      if (!cam.isPerspectiveCamera || !dy) return;
      const p = orbit.pivot, dist = cam.position.distanceTo(p);
      let k = Math.exp(-dy * 0.006);
      if (dist * k < 0.02) k = Math.min(1, 0.02 / Math.max(dist, 1e-6));
      cam.position.sub(p).multiplyScalar(k).add(p);
      setDepth(p.clone().sub(cam.position).dot(fwdOf(cam)));
      fitNear(dist * k);
      controls.update();
      return;
    }
    if (orbit.mode === 'bak') {
      // Etrafa bak: kamera yerinde döner (SketchUp Etrafa Bak gibi); sağa sürükle sağa bakar.
      cam.up.copy(Z);
      const eye = cam.position.clone();
      rotateAbout(eye, Z, (-Math.PI * dx) / h);
      const fwd = fwdOf(cam);
      const pitch = Math.asin(THREE.MathUtils.clamp(fwd.z, -1, 1));
      let d = (-Math.PI * dy) / h;
      d = THREE.MathUtils.clamp(pitch + d, -MAX_PITCH, MAX_PITCH) - pitch;
      if (Math.abs(d) > 1e-6) rotateAbout(eye, rightOf(cam), d);
      controls.update();
      return;
    }
    cam.up.copy(Z);
    // Yatay: dünya Z ekseni etrafında. Dikey: kameranın sağ ekseni etrafında, tepeye/alta takılmadan.
    rotateAbout(orbit.pivot, Z, (-2 * Math.PI * dx) / h);
    const fwd = new THREE.Vector3();
    cam.getWorldDirection(fwd);
    const pitch = Math.asin(THREE.MathUtils.clamp(fwd.z, -1, 1));
    // Fare yukarı: kamera yükselir, daha çok tepeden bakar (SketchUp gibi).
    // Sağ eksen etrafında +d dönüş bakış eğimini tam d kadar artırır; sınır aynı işaretle.
    let d = (2 * Math.PI * dy) / h;
    d = THREE.MathUtils.clamp(pitch + d, -MAX_PITCH, MAX_PITCH) - pitch;
    if (Math.abs(d) > 1e-6) rotateAbout(orbit.pivot, rightOf(cam), d);
    controls.update();
  }

  function onUp(ev) {
    if (!orbit || ev.pointerId !== orbit.id) return;
    try { canvas.releasePointerCapture(ev.pointerId); } catch (e) { /* yok say */ }
    const mode = orbit.mode;
    orbit = null;
    if (mode !== 'gunes') controls.dispatchEvent({ type: 'end' });
  }

  // Tekerlek: imlecin altındaki noktaya doğru, o noktaya uzaklıkla orantılı adım
  // (SketchUp gibi). Hedefe yaklaştıkça yavaşlayıp takılan OrbitControls
  // yakınlaştırması yerine; dik (paralel) görünümde OrbitControls'unki kalır.
  function onWheel(ev) {
    const cam = getCamera();
    controls.enableZoom = !cam.isPerspectiveCamera;
    if (!cam.isPerspectiveCamera || !controls.enabled) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    const dy = ev.deltaMode === 1 ? ev.deltaY * 33 : ev.deltaMode === 2 ? ev.deltaY * 400 : ev.deltaY;
    // Sıfır adımlı tekerlek olayı (yatay kaydırma, dokunmatik yüzey artığı) kamerayı
    // oynatmaz; 'start' gönderip SketchUp izlemeyi kapatmasın (Testçi 01.12: izleme kendiliğinden kapandı).
    if (!dy) return;
    const k = Math.exp(THREE.MathUtils.clamp(dy, -300, 300) * 0.0018); // <1 yaklaş, >1 uzaklaş
    const p = pivotAt(ev);
    stopInertia();
    controls.dispatchEvent({ type: 'start' });
    const dist = cam.position.distanceTo(p);
    // Yüzeyin içine girmesin: en az 2 cm kalsın.
    const kk = dist * k < 0.02 ? Math.min(1, 0.02 / Math.max(dist, 1e-6)) : k;
    cam.position.sub(p).multiplyScalar(kk).add(p);
    setDepth(p.clone().sub(cam.position).dot(fwdOf(cam)));
    fitNear(dist * kk);
    controls.update();
    controls.dispatchEvent({ type: 'end' });
  }

  // Yakalama aşamasında: OrbitControls'tan önce çalışsın.
  canvas.addEventListener('pointerdown', onDown, { capture: true });
  canvas.addEventListener('wheel', onWheel, { capture: true, passive: false });
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // Yan tuşlar (geri/ileri) sayfayı geri/ileri götürmesin.
  canvas.addEventListener('auxclick', (e) => { if (e.button > 2) e.preventDefault(); });
  window.addEventListener('mouseup', (e) => {
    if (e.button <= 2) return;
    e.preventDefault();
    if (!yanBasildi && e.target === canvas) yanTus(e.button === 3 ? -1 : 1); // pointerdown gelmediyse
    yanBasildi = false;
  });
  window.addEventListener('keydown', (e) => {
    const geri = e.key === 'BrowserBack' || (e.altKey && e.key === 'ArrowLeft'), ileri = e.key === 'BrowserForward' || (e.altKey && e.key === 'ArrowRight');
    if (!geri && !ileri) return;
    e.preventDefault();
    yanTus(geri ? -1 : 1);
  });
  window.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    if (/INPUT|SELECT|TEXTAREA/.test(tag)) return;
    if (e.shiftKey && (e.key === 'Z' || e.key === 'z')) { e.preventDefault(); onFit(); }
  });
  return {
    get orbiting() { return !!orbit; },
    stopInertia,
    get lastPivot() { return lastPivot; },
    /** Fare tuş atamaları: { sol, orta, sag, yan } -> MOUSE_ACTIONS anahtarları */
    get mouse() { return { ...map }; },
    setMouse(m) {
      map = { ...MOUSE_DEFAULTS, ...m };
      try { localStorage.setItem(STORE, JSON.stringify(map)); } catch (e) { /* yok say */ }
    },
    /** Test ve araçlar için: ekrandaki noktanın altındaki dünya noktası. */
    pickAt: (x, y) => pick({ clientX: x, clientY: y }),
    rayPickAt: (x, y) => { const r = canvas.getBoundingClientRect(); ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1); return rayPick(); },
  };
}
