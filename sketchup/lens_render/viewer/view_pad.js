// Lens - görünüm paneli (Özcan'ın çizimi): sol altta, sahne kartlarının üstünde.
// 3x3 düğme: köşeler o köşeden izometrik, kenar okları o yandan bakış
// (üst düğme arka, alt ön, sol sol, sağ sağ; oklar bakış yönünü, yani küpe doğru içeri gösterir; plan görünümündeki yerleriyle
// aynı), orta kare üstten plan. Alt satırda solda Sahne düğmesi (bölümü kapatır, alttaki Sahne düğmesi geri gelir),
// ortada Lens logosu (Yenile), sağda yeşil + (o anki bakışı SketchUp'a sahne olarak ekler).

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// İzometrik simge (Özcan): tel kafes küp, üst yüz şeffaf; bakılan üst köşenin 3 kenarı yeşil;
// arkada kalan 3 kenar çizilmez.
// Üst köşeler: A arka-sol, B arka-sağ, C ön-sağ, D ön-sol; alttakiler küçük harf (b gizli köşe).
const P = { A: [2, 4.3], B: [14, 2], C: [22, 6.3], D: [9, 8.7], a: [2.3, 15.9], b: [14, 13.4], c: [21.6, 18.3], d: [9.2, 21.4] };
const EDGES = ['AB', 'BC', 'CD', 'DA', 'ab', 'bc', 'cd', 'da', 'Aa', 'Bb', 'Cc', 'Dd'];
const seg = (e, attrs) => `<line x1="${P[e[0]][0]}" y1="${P[e[0]][1]}" x2="${P[e[1]][0]}" y2="${P[e[1]][1]}" ${attrs} vector-effect="non-scaling-stroke"/>`;
// ayna: sağ sütundaki izolar soldakilerin yatay aynası (Özcan 02.12 "soldaki izoların aynası olsun").
const cube = (k, ayna = false) => {
  const st = (e) => (e.includes(k) ? 'stroke="#2ECC71" stroke-width="2"' : 'stroke="currentColor" stroke-width="2"'); // ikon standardı: çizgi 2 px, yeşil #2ECC71
  // Arkada kalan 3 kenar (gizli köşe b'ye bağlananlar) çizilmez (Özcan, 0.4.18); üst yüz şeffaf.
  const front = EDGES.filter((e) => !e.includes('b')).map((e) => seg(e, st(e))).join('');
  const body = ayna ? `<g transform="translate(24 0) scale(-1 1)">${front}</g>` : front;
  return `<svg viewBox="0 0 24 24" class="vp-i" fill="none" stroke-linecap="round">${body}</svg>`;
};
const arrow = (rot) => `<svg viewBox="0 0 24 24" class="vp-i" style="transform:rotate(${rot}deg)"><path d="M12 5l7 13H5z" fill="currentColor"/></svg>`;
const square = '<svg viewBox="0 0 24 24" class="vp-i"><rect x="6" y="6" width="12" height="12" rx="1.5" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>';

// Izgara sırası: soldan sağa, yukarıdan aşağı. corner: views.js'teki izo köşe sırası
// (0 ön-sağ, 1 arka-sağ, 2 arka-sol, 3 ön-sol).
export const PAD = [
  { id: 'izo-as', view: 'izo', corner: 2, tip: 'İzo arka sol', icon: cube('A') },
  { id: 'arka', view: 'arka', tip: 'Arka', icon: arrow(180) },
  { id: 'izo-ar', view: 'izo', corner: 1, tip: 'İzo arka sağ', icon: cube('A', true) },
  { id: 'sol', view: 'sol', tip: 'Sol', icon: arrow(90) },
  { id: 'ust', view: 'ust', tip: 'Üst (plan)', icon: square },
  { id: 'sag', view: 'sag', tip: 'Sağ', icon: arrow(-90) },
  { id: 'izo-os', view: 'izo', corner: 3, tip: 'İzo ön sol', icon: cube('D') },
  { id: 'on', view: 'on', tip: 'Ön', icon: arrow(0) },
  { id: 'izo-or', view: 'izo', corner: 0, tip: 'İzo ön sağ', icon: cube('D', true) },
];

const KEY = 'lens.gorunumPaneli'; // 'acik' | 'kapali'
// 3x3 görünüm düğmeleri (Özcan 01.12 23:00: "soldaki dursun"; gereksiz olan sağ sütundaki
// açma/kapama düğmesiydi, o kalktı). Gizlemek için false yap.
export const IZGARA = true;

export function initViewPad(root, { setView, onAdd, onLayout, onClose, headHost, onRefresh }) {
  let state = 'acik';
  // Sağ sütunda açma/kapama düğmesi olmadığı için eski 'kapali' kaydı okunmaz; panel hep açık gelir.

  // Satır (Özcan 05.12 23:51): solda Sahne düğmesi (eski artının yeri, bölümü kapatır), ortada Lens logosu "Yenile",
  // sağda yeşil + (o anki bakışı sahne olarak ekler). Kırmızı × kalktı: kapatmayı Sahne düğmesi yapıyor.
  root.innerHTML = '<div class="vp-head"><button class="vp-sahne on" type="button" title="Sahne" aria-label="Sahne">'
    + '<svg class="i vp-i"><use href="#i-klaket"/></svg></button>'
    // Lens logosu "Yenile": sahneyi SketchUp'tan yeniden alır (Özcan 02.12; Bilgi kartındaki düğme kalktı).
    + '<span class="vp-t"><button class="vp-logo-b" type="button" title="Yenile" aria-label="Yenile"><svg class="vp-logo" viewBox="0 0 100 100" aria-hidden="true"></svg></button></span>'
    + '<button class="vp-add" type="button" aria-label="Lens sahnesi ekle">'
    + '<svg viewBox="0 0 24 24" class="vp-i"><path d="M12 5.5v13M5.5 12h13" stroke="currentColor" stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg></button></div>'
    + `<div class="vp-grid">${PAD.map((p) => `<button type="button" class="vp-b" data-id="${p.id}" aria-label="${esc(p.tip)}">${p.icon}</button>`).join('')}</div>`;

  if (!IZGARA) root.querySelector('.vp-grid').style.display = 'none';
  // Özcan 02.12: +, Lens logosu, × satırı sahne kutusunun en altında ("sahne yazısını sil ... en alta al").
  const head = root.querySelector('.vp-head');
  if (headHost) { const l = headHost.querySelector('.stage-list'); if (l) l.after(head); else headHost.append(head); }

  function apply() {
    root.classList.toggle('hidden', state === 'kapali');
    try { localStorage.setItem(KEY, state); } catch (e) { /* yok say */ }
    onLayout?.();
  }
  function set(s) { state = s === 'kapali' ? 'kapali' : 'acik'; apply(); }

  head.querySelector('.vp-add').addEventListener('click', () => onAdd?.());
  head.querySelector('.vp-logo-b').addEventListener('click', () => onRefresh?.());
  // Yenile logosu üstteki Live logosunun aynısı, durağan (Özcan 03.12 13:10 "üstteki sadece parıldasın");
  // üstüne gelince kanatlarda ışık sırayla döner (Live hareketi B "Kanat", Özcan 13:10).
  { const src = document.querySelector('#b-live .k.on svg'), dst = head.querySelector('.vp-logo');
    if (src && dst) { dst.innerHTML = src.innerHTML; dst.querySelectorAll('defs').forEach((e) => e.remove()); /* degradeler üstteki logodan gelir */ } }
  // Sahne düğmesi bütün sol alt bölümü kapatır (onClose); verilmemişse yalnız bu paneli.
  head.querySelector('.vp-sahne').addEventListener('click', () => (onClose ? onClose() : set('kapali')));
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
