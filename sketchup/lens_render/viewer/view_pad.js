// Lens - görünüm paneli (Özcan'ın çizimi): sol altta, sahne kartlarının üstünde.
// 3x3 düğme: köşeler o köşeden izometrik, kenar okları o yandan bakış
// (üst ok arka, alt ok ön, sol ok sol, sağ ok sağ; plan görünümündeki yerleriyle
// aynı), orta kare üstten plan. Başlıkta solda yeşil + (o anki bakışı SketchUp'a
// sahne olarak ekler), ortada "Sahne" yazısı, sağda kapat (×): bölümü kapatır, Sahne düğmesi geri gelir.

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// İzometrik küp simgesi; flip: sola bakan köşeler için aynalanır.
const cube = (flip, back) => `<svg viewBox="0 0 24 24" class="vp-i"${flip ? ' style="transform:scaleX(-1)"' : ''}>`
  + '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>'
  + `<path d="M12 3l8 4.5L12 12 4 7.5z" fill="currentColor" opacity="${back ? '.15' : '.35'}"/>`
  + `<path d="M12 12l8-4.5v9L12 21z" fill="currentColor" opacity="${back ? '.35' : '.6'}"/>`
  + '<path d="M12 12v9M12 12L4 7.5M12 12l8-4.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';
const arrow = (rot) => `<svg viewBox="0 0 24 24" class="vp-i" style="transform:rotate(${rot}deg)"><path d="M12 5l7 13H5z" fill="currentColor"/></svg>`;
const square = '<svg viewBox="0 0 24 24" class="vp-i"><rect x="6" y="6" width="12" height="12" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

// Izgara sırası: soldan sağa, yukarıdan aşağı. corner: views.js'teki izo köşe sırası
// (0 ön-sağ, 1 arka-sağ, 2 arka-sol, 3 ön-sol).
export const PAD = [
  { id: 'izo-as', view: 'izo', corner: 2, tip: 'İzo arka sol', icon: cube(true, true), dot: 'left:5px;top:5px' },
  { id: 'arka', view: 'arka', tip: 'Arka', icon: arrow(0) },
  { id: 'izo-ar', view: 'izo', corner: 1, tip: 'İzo arka sağ', icon: cube(false, true), dot: 'right:5px;top:5px' },
  { id: 'sol', view: 'sol', tip: 'Sol', icon: arrow(-90) },
  { id: 'ust', view: 'ust', tip: 'Üst (plan)', icon: square },
  { id: 'sag', view: 'sag', tip: 'Sağ', icon: arrow(90) },
  { id: 'izo-os', view: 'izo', corner: 3, tip: 'İzo ön sol', icon: cube(true, false), dot: 'left:5px;bottom:5px' },
  { id: 'on', view: 'on', tip: 'Ön', icon: arrow(180) },
  { id: 'izo-or', view: 'izo', corner: 0, tip: 'İzo ön sağ', icon: cube(false, false), dot: 'right:5px;bottom:5px' },
];

const KEY = 'lens.gorunumPaneli'; // 'acik' | 'kapali'

export function initViewPad(root, { setView, onAdd, onLayout, onClose }) {
  let state = 'acik';
  try { if (localStorage.getItem(KEY) === 'kapali') state = 'kapali'; } catch (e) { /* yok say */ }

  root.innerHTML = '<div class="vp-head"><button class="vp-add" type="button" title="Sahne ekle: bu bakışı SketchUp\'a sahne olarak ekler" aria-label="Sahne ekle">'
    + '<svg viewBox="0 0 24 24" class="vp-i"><path d="M6 12h12M12 6v12" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>'
    + '<span class="vp-t">Sahne</span>'
    + '<button class="vp-x" type="button" title="Kapat (Sahne düğmesi geri gelir)" aria-label="Kapat">'
    + '<svg viewBox="0 0 24 24" class="vp-i"><path d="M7 7l10 10M17 7L7 17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div>'
    + `<div class="vp-grid">${PAD.map((p) => `<button type="button" class="vp-b" data-id="${p.id}" title="${esc(p.tip)}" aria-label="${esc(p.tip)}">${p.icon}${p.dot ? `<i class="dot" style="${p.dot}"></i>` : ''}</button>`).join('')}</div>`;

  function apply() {
    root.classList.toggle('hidden', state === 'kapali');
    try { localStorage.setItem(KEY, state); } catch (e) { /* yok say */ }
    onLayout?.();
  }
  function set(s) { state = s === 'kapali' ? 'kapali' : 'acik'; apply(); }

  root.querySelector('.vp-add').addEventListener('click', () => onAdd?.());
  // × bütün sol alt bölümü kapatır (onClose); verilmemişse yalnız bu paneli.
  root.querySelector('.vp-x').addEventListener('click', () => (onClose ? onClose() : set('kapali')));
  root.querySelector('.vp-grid').addEventListener('click', (e) => {
    const b = e.target.closest('.vp-b');
    const p = b && PAD.find((x) => x.id === b.dataset.id);
    if (p) setView(p.view, p.corner);
  });

  apply();
  return {
    get state() { return state; },
    set,
    /** Etkin görünümü işaretle (null: hiçbiri). */
    mark(view, corner) {
      for (const b of root.querySelectorAll('.vp-b')) {
        const p = PAD.find((x) => x.id === b.dataset.id);
        b.classList.toggle('on', !!view && p.view === view && (p.corner ?? -1) === (corner ?? -1));
      }
    },
  };
}
