// Lens - dolgu kaydırıcı (menülerdeki göstergeler). Gün şeridi, kuzey kadranı ve kart sıralama
// eski Ortam paneliyle birlikte kalktı (temizlik 03.12).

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
