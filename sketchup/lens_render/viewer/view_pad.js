// Lens - görünüm paneli (Özcan'ın çizimi): sol altta, sahne kartlarının üstünde.
// 3x3 düğme: köşeler o köşeden izometrik, kenar okları o yandan bakış
// (üst düğme arka, alt ön, sol sol, sağ sağ; oklar bakış yönünü, yani küpe doğru içeri gösterir; plan görünümündeki yerleriyle
// aynı), orta kare üstten plan. Başlıkta solda yeşil + (o anki bakışı SketchUp'a
// sahne olarak ekler), ortada "Sahne" yazısı, sağda kapat (×): bölümü kapatır, Sahne düğmesi geri gelir.

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// İzometrik simge (Özcan): tel kafes küp, üst yüz şeffaf; bakılan üst köşenin 3 kenarı yeşil;
// arkada kalan 3 kenar çizilmez.
// Üst köşeler: A arka-sol, B arka-sağ, C ön-sağ, D ön-sol; alttakiler küçük harf (b gizli köşe).
const P = { A: [2, 4.3], B: [14, 2], C: [22, 6.3], D: [9, 8.7], a: [2.3, 15.9], b: [14, 13.4], c: [21.6, 18.3], d: [9.2, 21.4] };
const EDGES = ['AB', 'BC', 'CD', 'DA', 'ab', 'bc', 'cd', 'da', 'Aa', 'Bb', 'Cc', 'Dd'];
const seg = (e, attrs) => `<line x1="${P[e[0]][0]}" y1="${P[e[0]][1]}" x2="${P[e[1]][0]}" y2="${P[e[1]][1]}" ${attrs}/>`;
const cube = (k) => {
  const st = (e) => (e.includes(k) ? 'stroke="#3ECF8E" stroke-width="1.75"' : 'stroke="currentColor" stroke-width="1.3"');
  // Arkada kalan 3 kenar (gizli köşe b'ye bağlananlar) çizilmez (Özcan, 0.4.18); üst yüz şeffaf.
  const front = EDGES.filter((e) => !e.includes('b')).map((e) => seg(e, st(e))).join('');
  return `<svg viewBox="0 0 24 24" class="vp-i" fill="none" stroke-linecap="round">${front}</svg>`;
};
const arrow = (rot) => `<svg viewBox="0 0 24 24" class="vp-i" style="transform:rotate(${rot}deg)"><path d="M12 5l7 13H5z" fill="currentColor"/></svg>`;
const square = '<svg viewBox="0 0 24 24" class="vp-i"><rect x="6" y="6" width="12" height="12" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/></svg>';

// Izgara sırası: soldan sağa, yukarıdan aşağı. corner: views.js'teki izo köşe sırası
// (0 ön-sağ, 1 arka-sağ, 2 arka-sol, 3 ön-sol).
export const PAD = [
  { id: 'izo-as', view: 'izo', corner: 2, tip: 'İzo arka sol', icon: cube('A') },
  { id: 'arka', view: 'arka', tip: 'Arka', icon: arrow(180) },
  { id: 'izo-ar', view: 'izo', corner: 1, tip: 'İzo arka sağ', icon: cube('B') },
  { id: 'sol', view: 'sol', tip: 'Sol', icon: arrow(90) },
  { id: 'ust', view: 'ust', tip: 'Üst (plan)', icon: square },
  { id: 'sag', view: 'sag', tip: 'Sağ', icon: arrow(-90) },
  { id: 'izo-os', view: 'izo', corner: 3, tip: 'İzo ön sol', icon: cube('D') },
  { id: 'on', view: 'on', tip: 'Ön', icon: arrow(0) },
  { id: 'izo-or', view: 'izo', corner: 0, tip: 'İzo ön sağ', icon: cube('C') },
];

const KEY = 'lens.gorunumPaneli'; // 'acik' | 'kapali'
// Özcan (01.12): "görünüm paneli gereksiz". 3x3 görünüm düğmeleri gizli; başlık (+ Sahne ×) kalır,
// sahne ekleme ve bölümü kapatma onunla. Düğmeleri geri getirmek için true yap
// (viewer.js RAIL'deki 'Görünüm paneli' satırını da geri aç).
export const IZGARA = false;

export function initViewPad(root, { setView, onAdd, onLayout, onClose }) {
  let state = 'acik';
  try { if (IZGARA && localStorage.getItem(KEY) === 'kapali') state = 'kapali'; } catch (e) { /* yok say */ }

  root.innerHTML = '<div class="vp-head"><button class="vp-add" type="button" aria-label="Sahne ekle">'
    + '<svg viewBox="0 0 24 24" class="vp-i"><path d="M6 12h12M12 6v12" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>'
    + '<span class="vp-t">Sahne</span>'
    + '<button class="vp-x" type="button" aria-label="Kapat">'
    + '<svg viewBox="0 0 24 24" class="vp-i"><path d="M7 7l10 10M17 7L7 17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div>'
    + `<div class="vp-grid">${PAD.map((p) => `<button type="button" class="vp-b" data-id="${p.id}" aria-label="${esc(p.tip)}">${p.icon}</button>`).join('')}</div>`;

  if (!IZGARA) root.querySelector('.vp-grid').style.display = 'none';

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
