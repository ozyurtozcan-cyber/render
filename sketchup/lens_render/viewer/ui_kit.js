// Lens - Ada v2 denetimleri: dolgu kaydırıcı, 24 saatlik gün şeridi,
// kuzey kadranı ve sürükle-bırak ile kart sıralama.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * Dolgu kaydırıcı: ad ve değer çubuğun içinde. Sürükle ya da tıkla, çift tık
 * sayı yaz, sağ tık varsayılana dön.
 *   el: <div class="fill" data-key data-min data-max data-step>
 */
export function makeFill(el, { label, get, set, def, fmt, parse, vertical = false }) {
  const min = Number(el.dataset.min);
  const max = Number(el.dataset.max);
  const step = Number(el.dataset.step || 0.01);
  el.innerHTML = `<span></span><b></b>`;
  el.tabIndex = 0;
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-label', label);
  el.title = `${label}: sürükleyin · çift tık: sayı yazın · sağ tık: varsayılan`;
  const lab = el.firstElementChild;
  const out = el.lastElementChild;
  lab.textContent = label;
  let dragging = false;
  let editing = false;

  const snap = (v) => clamp(Math.round(v / step) * step, min, max);
  // Dikey dolguda (vertical) yukarı sürüklemek artırır.
  function fromX(x, y) {
    const r = el.getBoundingClientRect();
    return snap(min + (vertical ? (r.bottom - y) / r.height : (x - r.left) / r.width) * (max - min));
  }
  function render() {
    const v = get();
    el.style.setProperty('--v', `${(((v - min) / (max - min)) * 100).toFixed(2)}%`);
    if (!editing) out.textContent = fmt(v);
    el.setAttribute('aria-valuenow', String(v));
  }
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || editing) return;
    dragging = true;
    el.setPointerCapture(e.pointerId);
    el.classList.add('drag');
    set(fromX(e.clientX, e.clientY));
  });
  el.addEventListener('pointermove', (e) => { if (dragging) set(fromX(e.clientX, e.clientY)); });
  const end = () => { dragging = false; el.classList.remove('drag'); };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); set(def()); });
  el.addEventListener('keydown', (e) => {
    if (editing) return;
    const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? step : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -step : 0;
    if (d) { e.preventDefault(); set(snap(get() + d * (e.shiftKey ? 10 : 1))); }
  });
  el.addEventListener('dblclick', () => {
    editing = true;
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'fill-edit';
    inp.value = fmt(get()).replace(/[^\d,.\-+]/g, '');
    out.textContent = '';
    out.appendChild(inp);
    inp.focus();
    inp.select();
    const done = (ok) => {
      if (!editing) return;
      editing = false;
      if (ok) {
        const n = parse ? parse(inp.value) : Number(inp.value.replace(',', '.'));
        if (Number.isFinite(n)) set(clamp(n, min, max));
      }
      render();
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); e.stopPropagation(); });
    inp.addEventListener('blur', () => done(true));
    inp.addEventListener('pointerdown', (e) => e.stopPropagation());
  });
  render();
  return { render, get dragging() { return dragging; } };
}

/** Güneş yüksekliğine göre gökyüzü rengi (gün şeridi için). */
export function skyColor(el) {
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * clamp(t, 0, 1)));
  const night = [14, 20, 48];
  const dusk = [26, 35, 80];
  const glow = [231, 160, 122];
  const low = [156, 193, 230];
  const high = [110, 159, 214];
  let c;
  if (el < -10) c = night;
  else if (el < -3) c = mix(night, dusk, (el + 10) / 7);
  else if (el < 2) c = mix(dusk, glow, (el + 3) / 5);
  else if (el < 10) c = mix(glow, low, (el - 2) / 8);
  else c = mix(low, high, (el - 10) / 40);
  return `rgb(${c.join(',')})`;
}

/**
 * 24 saatlik gün şeridi: o saatin gök rengi, doğuş/batış işaretli; tıkla ya
 * da sürükle, sağda oynat.
 */
export function makeDayStrip(root, { getHour, setHour, getSun, onPlay, isPlaying, fmtHour }) {
  root.innerHTML = `<div class="strip"><i class="mk"></i><em></em><span class="moon" aria-hidden="true">☾</span>
    <button class="pl" type="button" title="Günü oynat">▶</button></div>
    <div class="ticks"><span>00</span><span class="rise"></span><span>12</span><span class="set"></span><span>24</span></div>`;
  const strip = root.querySelector('.strip');
  const mk = root.querySelector('.mk');
  const em = root.querySelector('em');
  const pl = root.querySelector('.pl');
  let lastKey = '';
  let dragging = false;

  function hourAt(x) {
    const r = strip.getBoundingClientRect();
    return clamp(((x - r.left) / r.width) * 24, 0, 23.99);
  }
  strip.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target === pl) return;
    dragging = true;
    strip.setPointerCapture(e.pointerId);
    setHour(Math.round(hourAt(e.clientX) * 12) / 12);
  });
  strip.addEventListener('pointermove', (e) => { if (dragging) setHour(Math.round(hourAt(e.clientX) * 12) / 12); });
  const end = () => { dragging = false; };
  strip.addEventListener('pointerup', end);
  strip.addEventListener('pointercancel', end);
  pl.addEventListener('click', (e) => { e.stopPropagation(); onPlay(); });

  function render() {
    const h = getHour();
    const sun = getSun(); // { elAt(h), rise, set, key }
    if (sun.key !== lastKey) {
      lastKey = sun.key;
      const stops = [];
      for (let i = 0; i <= 48; i++) stops.push(`${skyColor(sun.elAt(i / 2))} ${((i / 48) * 100).toFixed(1)}%`);
      strip.style.background = `linear-gradient(90deg, ${stops.join(',')})`;
      const rise = root.querySelector('.rise');
      const set = root.querySelector('.set');
      rise.textContent = sun.rise != null ? `${fmtHour(sun.rise)} doğuş` : '';
      set.textContent = sun.set != null ? `${fmtHour(sun.set)} batış` : '';
    }
    const p = (h / 24) * 100;
    mk.style.left = `${p}%`;
    em.textContent = fmtHour(h);
    // Saat yazısı işaretin sağında; sağ kenara yaklaşınca soluna geçer.
    em.style.left = p < 70 ? `calc(${p}% + 9px)` : '';
    em.style.right = p < 70 ? '' : `calc(${100 - p}% + 9px)`;
    pl.textContent = isPlaying() ? '❚❚' : '▶';
  }
  return { render };
}

/** Kuzey kadranı: döndür, ortadaki sayıya tıklayıp yaz. Açı yeşil eksenden saat yönünde. */
export function makeDial(root, { get, set, onTurn }) {
  root.innerHTML = `<div class="dial" title="Döndürmek için sürükleyin"><svg viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="44" class="ring"/>
      <path d="M50 4v7M96 50h-7M50 96v-7M4 50h7" class="tk"/>
      <g class="ndl"><path d="M50 8 L56 22 L50 19 L44 22 Z" class="nh"/><path d="M50 19 V30" class="nl"/></g>
    </svg><button class="dv" type="button" title="Sayı yazmak için tıklayın"></button></div>`;
  const dial = root.querySelector('.dial');
  const ndl = root.querySelector('.ndl');
  const dv = root.querySelector('.dv');
  let dragging = false;
  let editing = false;
  function angleAt(e) {
    const r = dial.getBoundingClientRect();
    const a = (Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * 180) / Math.PI;
    return Math.round(a);
  }
  dial.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target === dv || editing) return;
    dragging = true;
    dial.setPointerCapture(e.pointerId);
    set(angleAt(e));
    onTurn?.();
  });
  dial.addEventListener('pointermove', (e) => { if (dragging) { set(angleAt(e)); onTurn?.(); } });
  const end = () => { dragging = false; };
  dial.addEventListener('pointerup', end);
  dial.addEventListener('pointercancel', end);
  dv.addEventListener('click', () => {
    if (editing) return;
    editing = true;
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.className = 'dial-edit';
    inp.value = String(Math.round(get()));
    dv.textContent = '';
    dv.appendChild(inp);
    inp.focus();
    inp.select();
    const done = (ok) => {
      if (!editing) return;
      editing = false;
      const n = Number(inp.value.replace(',', '.').replace('°', ''));
      if (ok && Number.isFinite(n)) { set(((((n + 180) % 360) + 360) % 360) - 180); onTurn?.(); }
      render();
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); e.stopPropagation(); });
    inp.addEventListener('blur', () => done(true));
  });
  function render() {
    const a = get();
    ndl.setAttribute('transform', `rotate(${a} 50 50)`);
    if (!editing) dv.textContent = `${Math.round(a)}°`;
  }
  render();
  return { render };
}

/**
 * Sürükle-bırak ile sıralama. Kart, etkileşimli olmayan bir yerinden tutulup
 * 6 px oynatılınca kalkar; bırakılacağı yer çizgiyle gösterilir. Sıra
 * localStorage'da kullanıcı başına saklanır.
 */
export function makeSortable(box, { item = ':scope > [data-id]', key, horizontal = false, onChange } = {}) {
  const NO_DRAG = 'input, select, textarea, .fill, .strip, .dial, .seg, label, a, button:not(.pc)';
  const items = () => [...box.querySelectorAll(item)];
  const defaultOrder = items().map((el) => el.dataset.id);
  const storeKey = `lens.sira.${key}`;

  function apply(order) {
    const map = new Map(items().map((el) => [el.dataset.id, el]));
    const seen = new Set();
    for (const id of order) { const el = map.get(id); if (el) { box.appendChild(el); seen.add(id); } }
    for (const [id, el] of map) if (!seen.has(id)) box.appendChild(el);
  }
  try { const saved = JSON.parse(localStorage.getItem(storeKey) || 'null'); if (Array.isArray(saved)) apply(saved); } catch (e) { /* yok say */ }

  let drag = null; // { el, x0, y0, started, line, target, before }
  box.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    // closest() içinde :scope hedefin kendisidir; kutunun doğrudan çocuğunu elle bul.
    let el = e.target;
    while (el && el.parentElement !== box) el = el.parentElement;
    if (!el || !items().includes(el)) return;
    if (e.target.closest(NO_DRAG) && !e.target.closest('.pc')) return;
    drag = { el, x0: e.clientX, y0: e.clientY, started: false, id: e.pointerId };
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.started) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) return;
      drag.started = true;
      drag.el.classList.add('lifted');
      drag.line = document.createElement('div');
      drag.line.className = horizontal ? 'drop-line v' : 'drop-line';
      box.classList.add('sorting');
      try { box.setPointerCapture?.(e.pointerId); } catch (err) { /* yok say */ }
    }
    e.preventDefault();
    const others = items().filter((x) => x !== drag.el);
    let target = null;
    let before = true;
    let best = Infinity;
    for (const o of others) {
      const r = o.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const d = Math.hypot(e.clientX - cx, e.clientY - cy);
      if (d < best) { best = d; target = o; before = horizontal ? e.clientX < cx : e.clientY < cy; }
    }
    if (drag.target && drag.target !== target) drag.target.classList.remove('drop-l', 'drop-r');
    drag.target = target;
    drag.before = before;
    if (target) {
      target.parentElement.insertBefore(drag.line, before ? target : target.nextSibling);
      // Izgarada (kart sırası) çizgi hedef kartın kenarında görünür.
      if (horizontal) { target.classList.toggle('drop-l', before); target.classList.toggle('drop-r', !before); }
    }
  });
  function finish(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const d = drag;
    drag = null;
    if (!d.started) return;
    d.el.classList.remove('lifted');
    d.target?.classList.remove('drop-l', 'drop-r');
    box.classList.remove('sorting');
    if (d.line && d.line.parentElement) {
      d.line.replaceWith(d.el);
      save();
      onChange?.();
    }
    // Sürükleme bitince arkadan gelen tıklama hazır ayarı uygulamasın.
    const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    d.el.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => d.el.removeEventListener('click', stop, { capture: true }), 50);
  }
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);

  function save() {
    try { localStorage.setItem(storeKey, JSON.stringify(items().map((el) => el.dataset.id))); } catch (e) { /* yok say */ }
  }
  return {
    reset() { apply(defaultOrder); try { localStorage.removeItem(storeKey); } catch (e) { /* yok say */ } },
    order: () => items().map((el) => el.dataset.id),
  };
}
