// Lens - kuzey pusulası ve "kuzeyi elle yerleştir" aracı.
//
// Zeminde modelin çevresinde bir pusula gösterir. Yerleştirme kipinde
// kullanıcı zeminde iki nokta tıklar: birinci nokta başlangıç, ikinci nokta
// kuzeyin olduğu yön. Açı yeşil eksenden (+Y) saat yönünde ölçülür; SketchUp'ın
// kuzey açısıyla aynı anlamdadır.

import * as THREE from 'three';

const D2R = Math.PI / 180;

const SNAP_DEG = 3; // eksene bu kadar yaklaşınca yapışır

function compassTexture() {
  const s = 1024;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  const m = s / 2;
  g.translate(m, m);
  g.strokeStyle = 'rgba(255,255,255,0.9)';
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.lineWidth = 6;
  g.beginPath(); g.arc(0, 0, m * 0.86, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 3;
  g.beginPath(); g.arc(0, 0, m * 0.80, 0, Math.PI * 2); g.stroke();
  for (let a = 0; a < 360; a += 15) {
    const major = a % 90 === 0;
    const r1 = m * (major ? 0.70 : 0.75);
    g.lineWidth = major ? 6 : 3;
    g.beginPath();
    g.moveTo(Math.sin(a * D2R) * r1, -Math.cos(a * D2R) * r1);
    g.lineTo(Math.sin(a * D2R) * m * 0.80, -Math.cos(a * D2R) * m * 0.80);
    g.stroke();
  }
  // Kuzey oku (kırmızı) ve güney yarısı (beyaz)
  g.fillStyle = '#e8483c';
  g.beginPath(); g.moveTo(0, -m * 0.66); g.lineTo(m * 0.08, 0); g.lineTo(-m * 0.08, 0); g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.beginPath(); g.moveTo(0, m * 0.66); g.lineTo(m * 0.08, 0); g.lineTo(-m * 0.08, 0); g.closePath(); g.fill();
  g.font = `bold ${Math.round(m * 0.15)}px "Segoe UI", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const labels = [['K', 0, '#e8483c'], ['D', 90, '#fff'], ['G', 180, '#fff'], ['B', 270, '#fff']];
  for (const [t, a, col] of labels) {
    g.fillStyle = col;
    g.fillText(t, Math.sin(a * D2R) * m * 0.93, -Math.cos(a * D2R) * m * 0.93);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// Kalıcı kuzey rozeti: Lens logosunun renkleriyle (lacivert zemin, turuncu ok).
function badgeTexture() {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const g = c.getContext('2d');
  const m = s / 2;
  g.translate(m, m);
  // "Zeminsiz 1" (Özcan 01.12): saydam iç, turuncu halka, kırmızı/mavi ibre, K harfi yok.
  // Gölge çimende de okunsun diye.
  g.shadowColor = 'rgba(0,0,0,.45)';
  g.shadowBlur = m * 0.04;
  const grad = g.createLinearGradient(0, -m, 0, m);
  grad.addColorStop(0, '#FFC857');
  grad.addColorStop(1, '#FF5E3A');
  g.strokeStyle = grad;
  g.lineWidth = m * 0.07;
  g.beginPath(); g.arc(0, 0, m * 0.86, 0, Math.PI * 2); g.stroke();
  g.fillStyle = '#E5484D';
  g.beginPath(); g.moveTo(0, -m * 0.62); g.lineTo(m * 0.15, 0); g.lineTo(-m * 0.15, 0); g.closePath(); g.fill();
  g.fillStyle = '#2F7BEF';
  g.beginPath(); g.moveTo(0, m * 0.62); g.lineTo(m * 0.15, 0); g.lineTo(-m * 0.15, 0); g.closePath(); g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath(); g.arc(0, 0, m * 0.045, 0, Math.PI * 2); g.fill();
  g.shadowBlur = 0;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export class NorthTool {
  constructor({ scene, canvas, env, controls, getCamera, flash }) {
    this.env = env;
    this.canvas = canvas;
    this.controls = controls;
    this.getCamera = getCamera;
    this.flash = flash;
    this.pinned = false;     // "Pusulayı göster"
    this.placing = false;
    this.first = null;
    this.hideAt = 0;
    this.listeners = [];

    this.compass = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.MeshBasicMaterial({ map: compassTexture(), transparent: true, depthWrite: false, toneMapped: false, fog: false })
    );
    this.compass.renderOrder = 5;
    this.compass.visible = false;
    scene.add(this.compass);

    this.badge = new THREE.Mesh(
      new THREE.CircleGeometry(1, 64),
      new THREE.MeshBasicMaterial({ map: badgeTexture(), transparent: true, depthWrite: false, toneMapped: false, fog: false })
    );
    this.badge.renderOrder = 5;
    this.badge.visible = false;
    scene.add(this.badge);

    // Yerleştirirken iki nokta arasındaki çizgi
    const lg = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
    this.line = new THREE.Line(lg, new THREE.LineBasicMaterial({ color: 0xe8483c, depthTest: false, toneMapped: false }));
    this.line.renderOrder = 6;
    this.line.visible = false;
    scene.add(this.line);

    this.raycaster = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    this.onDown = this.onDown.bind(this);
    this.onMove = this.onMove.bind(this);
    this.onKey = this.onKey.bind(this);

    // Pusula görünürken çarkından tutup sürükleyerek kuzeyi döndürme (Özcan 01.12).
    // Pencere düzeyinde, yakalama evresinde dinlenir: tutulunca kamera gezinmesi o sürükleme boyunca çalışmaz.
    this.drag = null;
    this.onGrabDown = this.onGrabDown.bind(this);
    this.onGrabMove = this.onGrabMove.bind(this);
    this.onGrabUp = this.onGrabUp.bind(this);
    window.addEventListener('pointerdown', this.onGrabDown, true);
    window.addEventListener('pointermove', this.onGrabMove, true);
    window.addEventListener('pointerup', this.onGrabUp, true);
    window.addEventListener('pointercancel', this.onGrabUp, true);
  }

  /** İmlecin altında tutulabilir rozet/pusula varsa merkezi ve tutulan açı (+Y'den saat yönünde, derece). */
  grabAt(ev) {
    if (this.placing || ev.target !== this.canvas) return null;
    const p = this.groundPoint(ev);
    if (!p) return null;
    const hit = (c, rIn, rOut) => {
      const dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy);
      return d >= rIn && d <= rOut ? { c: c.clone(), a: Math.atan2(dx, dy) / D2R } : null;
    };
    // Yalnız pusulanın K/D/G/B harflerinden tutulur (Özcan 01.12 22:53: "el sadece harflerin üstünde").
    // Harfler 0,93r yarıçapta; K kuzey açısında, diğerleri 90° aralıkla.
    if (!this.compass.visible) return null;
    const r = this.compass.scale.x, c = this.compass.position, n = this.env.currentSolar().north;
    for (let k = 0; k < 4; k++) {
      const a = (n + k * 90) * D2R;
      if (Math.hypot(p.x - (c.x + Math.sin(a) * r * 0.93), p.y - (c.y + Math.cos(a) * r * 0.93)) <= r * 0.12) return hit(c, 0, Infinity);
    }
    return null;
  }

  onGrabDown(ev) {
    if (ev.button !== 0) return;
    const h = this.grabAt(ev);
    if (!h) return;
    ev.stopPropagation(); ev.preventDefault();
    this.drag = { ...h, north: this.env.currentSolar().north, id: ev.pointerId, was: this.controls.enabled };
    this.controls.enabled = false;
    try { this.canvas.setPointerCapture(ev.pointerId); } catch (e) { /* yok say */ }
    this.canvas.style.cursor = 'grabbing';
    const n0 = this.drag.north;
    this.showDeg(ev, Math.round(n0 * 10) / 10, n0 % 90 === 0);
    this.peek();
  }

  onGrabMove(ev) {
    if (!this.drag) {
      // Üzerine gelince el imleci: tutulabileceği belli olsun.
      if (!this.placing && ev.target === this.canvas && ev.buttons === 0 && this.compass.visible) {
        const over = !!this.grabAt(ev);
        if (over !== !!this.over) { this.over = over; this.canvas.style.cursor = over ? 'grab' : ''; }
      }
      return;
    }
    if (ev.pointerId !== this.drag.id) return;
    ev.stopPropagation(); ev.preventDefault();
    const p = this.groundPoint(ev);
    if (!p) return;
    const dx = p.x - this.drag.c.x, dy = p.y - this.drag.c.y;
    if (Math.hypot(dx, dy) < 1e-3) return;
    let north = this.drag.north + (Math.atan2(dx, dy) / D2R - this.drag.a);
    north = ((north % 360) + 360) % 360;
    north = ev.shiftKey ? Math.round(north / 15) * 15 % 360 : Math.round(north * 10) / 10; // Shift: 15° adım
    // Eksenlere paralel (0/90/180/270°) yakınında yapışır: derece etiketi turuncu olur ve kısa bir "tık" verir.
    const axis = Math.round(north / 90) * 90;
    const snapped = Math.abs(north - axis) <= SNAP_DEG;
    if (snapped) north = axis % 360;
    if (north !== this.env.settings.north) this.env.set({ north, preset: '' });
    this.showDeg(ev, north, snapped);
    this.peek();
  }

  /** Sürüklerken imlecin yanında derece etiketi. */
  showDeg(ev, north, snapped) {
    let el = this.degEl;
    if (!el) {
      el = this.degEl = document.createElement('div');
      el.style.cssText = 'position:fixed;z-index:30;pointer-events:none;padding:4px 10px;border-radius:999px;'
        + 'font:600 13px/1.2 Inter,"Segoe UI",sans-serif;color:#fff;background:rgba(20,26,43,.82);'
        + 'box-shadow:0 2px 10px rgba(0,0,0,.3);transform-origin:left bottom;transition:background .12s,transform .12s;white-space:nowrap';
      document.body.appendChild(el);
    }
    const txt = Number.isInteger(north) ? `${north}°` : `${north.toFixed(1).replace('.', ',')}°`;
    el.textContent = txt;
    el.style.display = 'block';
    el.style.background = snapped ? '#FF6A3D' : 'rgba(20,26,43,.82)';
    // Pencereden taşmasın (Testçi 01.12: üst kenara yakın sürüklerken etiket kayboluyordu).
    const w = el.offsetWidth || 50, h = el.offsetHeight || 24;
    // Sağ düğme sütununun üstüne binmesin (Testçi 0.4.69): sağ sınır sütunun solu.
    const rail = document.getElementById('rail'), maxR = rail && rail.getClientRects().length ? rail.getBoundingClientRect().left - 8 : innerWidth - 8;
    el.style.left = `${Math.max(8, Math.min(ev.clientX + 16, maxR - w))}px`;
    el.style.top = `${Math.max(8, Math.min(ev.clientY - h - 12, innerHeight - h - 8))}px`;
    // Eksene oturunca pusula da turuncuya döner (çizimde de görünsün).
    this.compass.material.color.set(snapped ? 0xFF9A6A : 0xffffff);
    if (snapped && !this.wasSnapped) {
      // Eksene oturduğu an kısa bir büyüme: "tık".
      el.style.transform = 'scale(1.18)';
      clearTimeout(this.snapTimer);
      this.snapTimer = setTimeout(() => { el.style.transform = 'none'; }, 140);
    }
    this.wasSnapped = snapped;
  }

  hideDeg() {
    if (this.degEl) this.degEl.style.display = 'none';
    this.compass.material.color.set(0xffffff);
    this.wasSnapped = false;
  }

  onGrabUp(ev) {
    if (!this.drag || ev.pointerId !== this.drag.id) return;
    ev.stopPropagation();
    this.controls.enabled = this.drag.was;
    try { this.canvas.releasePointerCapture(ev.pointerId); } catch (e) { /* yok say */ }
    this.drag = null;
    this.over = false;
    this.canvas.style.cursor = '';
    this.hideDeg();
    this.flash(`Kuzey: yeşil eksenden ${Math.round(this.env.currentSolar().north)}°`, 1800);
  }

  onChange(cb) { this.listeners.push(cb); }
  emit() { for (const cb of this.listeners) cb(); }

  setPinned(v) { this.pinned = v; }

  /** Kaydırıcı oynatılınca pusula birkaç saniye görünür. */
  peek() { this.hideAt = performance.now() + 2500; }

  groundPoint(ev) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.getCamera());
    this.plane.constant = -this.env.groundZ;
    const p = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.plane, p) ? p : null;
  }

  start() {
    if (this.placing) { this.cancel(); return; }
    this.placing = true;
    this.first = null;
    this.controls.enabled = false;
    this.canvas.style.cursor = 'crosshair';
    this.canvas.addEventListener('pointerdown', this.onDown);
    this.canvas.addEventListener('pointermove', this.onMove);
    window.addEventListener('keydown', this.onKey);
    this.flash('Zeminde bir nokta tıklayın, sonra kuzeyin olduğu yönü tıklayın. Vazgeçmek için Esc.', 6000);
    this.emit();
  }

  cancel() {
    this.finish();
    this.flash('Kuzey yerleştirme iptal edildi.');
  }

  finish() {
    this.placing = false;
    this.first = null;
    this.line.visible = false;
    this.controls.enabled = true;
    this.canvas.style.cursor = '';
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('keydown', this.onKey);
    this.peek();
    this.emit();
  }

  onKey(ev) { if (ev.key === 'Escape') this.cancel(); }

  angleTo(p) {
    const dx = p.x - this.first.x;
    const dy = p.y - this.first.y;
    if (Math.hypot(dx, dy) < 1e-3) return null;
    return Math.atan2(dx, dy) / D2R; // +Y'den saat yönünde
  }

  onDown(ev) {
    if (ev.button !== 0) return;
    const p = this.groundPoint(ev);
    if (!p) return;
    if (!this.first) {
      this.first = p;
      this.flash('Şimdi kuzeyin olduğu yönü tıklayın.', 6000);
      return;
    }
    const a = this.angleTo(p);
    if (a === null) return;
    const north = Math.round(a * 10) / 10;
    this.finish();
    this.env.set({ north, northBadge: true, preset: '' });
    this.flash(`Kuzey yerleştirildi: yeşil eksenden ${Math.round(north)}°. Güneş yeniden hesaplandı, modelin yanına kuzey rozeti kondu.`, 3500);
  }

  onMove(ev) {
    if (!this.first) return;
    const p = this.groundPoint(ev);
    if (!p) return;
    const pos = this.line.geometry.attributes.position;
    pos.setXYZ(0, this.first.x, this.first.y, this.first.z + 0.03);
    pos.setXYZ(1, p.x, p.y, p.z + 0.03);
    pos.needsUpdate = true;
    this.line.geometry.computeBoundingSphere();
    this.line.visible = true;
    const a = this.angleTo(p);
    if (a !== null) this.previewNorth = a;
  }

  /** Her karede: pusulanın yeri, boyu ve yönü. */
  update() {
    this.updateBadge();
    const show = this.pinned || this.placing || performance.now() < this.hideAt;
    this.compass.visible = show;
    if (!show) return;
    const env = this.env;
    const r = Math.max(env.radius * 1.15, 2);
    this.compass.position.set(env.center.x, env.center.y, env.groundZ + 0.02);
    this.compass.scale.set(r, r, 1);
    const north = this.placing && this.first && this.previewNorth !== undefined ? this.previewNorth : env.currentSolar().north;
    this.compass.rotation.z = -north * D2R;
  }

  /** Rozet: modelin sağ ön köşesinin biraz dışında, zeminde, kuzeye döner. */
  updateBadge() {
    const env = this.env;
    const show = !!env.settings.northBadge && !!env.box && !env.box.isEmpty();
    this.badge.visible = show;
    if (!show) return;
    const b = env.box;
    const size = Math.min(Math.max(env.radius * 0.14, 0.8), 10);
    this.badge.position.set(b.max.x + size * 1.4, b.min.y - size * 1.4, env.groundZ + 0.025);
    this.badge.scale.set(size, size, 1);
    this.badge.rotation.z = -env.currentSolar().north * D2R;
  }
}
