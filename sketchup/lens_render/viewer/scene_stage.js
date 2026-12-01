// Lens - sahne bölümü (sol alt, görünüm panelinin altında).
// Tek liste, SketchUp sahne sırasıyla (Özcan 01.12, tasarım "etkin sahne kendi sırasında"):
// etkin sahne yukarı çıkmaz, kendi satırında resimli karta açılır; sağda küçük sıra numaraları.
// Fare bir adın üstüne gelince satır vurgulanır ve sağında o sahnenin küçük resmi açılır;
// tıklayınca SketchUp o sahneye geçer. Sahne ekleme görünüm panelindeki yeşil + ile.

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const CARD_H = 140;  // etkin kart: 96 resim + 32 ad + 2x2 çerçeve + 2x4 boşluk (px)
const LEAVE_MS = 140; // fare kısa süre dışarı kayarsa önizleme titremesin

export function initSceneStage(root, { scenes, getThumb, requestThumbs, reserve = () => 0 }) {
  root.innerHTML = '<div class="stage-list"></div><div class="stage-pv"></div>';
  const list = root.querySelector('.stage-list');
  const pv = root.querySelector('.stage-pv');
  const TOP_GAP = 92; // üst çubuğun altında bırakılan boşluk
  let hovered = null;
  let leaveTimer = 0;
  let shownSel; // listeyi etkin karta kaydırmak için son gösterilen etkin sahne

  const imgHtml = (name) => {
    const url = name && getThumb(name);
    return url ? `<img src="${url}" alt="">` : '<i class="ph"></i>';
  };
  const activeEl = () => list.querySelector('.sn.a');

  // Fare üstündeki adın sağında o sahnenin küçük resmi (etkin kartın kendi resmi var).
  function renderPreview() {
    const el = hovered && [...list.querySelectorAll('.sn:not(.a)')].find((x) => x.dataset.name === hovered);
    pv.classList.toggle('show', !!el);
    if (!el) return;
    pv.innerHTML = imgHtml(hovered);
    // Yerel (döndürülmemiş) konum: önizleme sütunla aynı düzlemde, satırın hizasında.
    pv.style.top = `${list.offsetTop + list.clientTop + el.offsetTop - list.scrollTop + el.offsetHeight / 2}px`;
  }

  // Etkin kart görünür kalsın: seçim değişince liste karta kaydırılır.
  function scrollToActive() {
    const el = activeEl();
    if (!el) return;
    const top = el.offsetTop - 4, bottom = el.offsetTop + el.offsetHeight + 4;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }

  function render() {
    const items = scenes.list;
    const sel = scenes.selected;
    const known = sel && items.some((s) => s.name === sel);
    if (hovered && (hovered === sel || !items.some((s) => s.name === hovered))) hovered = null;
    root.classList.toggle('empty', !items.length);
    list.innerHTML = items.length
      ? items.map((s, i) => {
        const n = esc(s.name);
        return s.name === sel
          ? `<div class="sn a" data-name="${n}">${imgHtml(s.name)}<div class="nm"><i></i><span>${n}</span><em>${i + 1}</em></div></div>`
          : `<div class="sn${s.name === hovered ? ' hov' : ''}" data-name="${n}"><i></i><span>${n}</span><em>${i + 1}</em></div>`;
      }).join('')
      : '<div class="sn a none"><i class="ph"></i><div class="nm"><i></i><span>Etkin sahne yok</span></div></div>';
    fit();
    if ((known ? sel : null) !== shownSel) { shownSel = known ? sel : null; scrollToActive(); }
    renderPreview();
  }

  // Ad listesi (Özcan, 0.4.16): tam ekranda 20 satır; pencere küçüldükçe satır sayısı orantılı azalır.
  // Liste yüksekliği tam satır sayısı (+ etkin kart), fazlası tekerlekle satır satır kayar.
  const MAX_ROWS = 20, ROW_H = 28, ROW_MIN = 22, EDGE = 8; // EDGE: üst+alt 4px kenarlık
  function fit() {
    // Üst çubuk sütunun üstüne binmiyorsa (geniş pencere) yukarıda az boşluk yeter.
    const bar = document.getElementById('bar')?.getBoundingClientRect();
    const top = bar && bar.left > root.getBoundingClientRect().right + 40 ? 16 : TOP_GAP;
    const card = activeEl() ? CARD_H : 0;
    const space = window.innerHeight - top - 18 - reserve() - card - EDGE;
    // Hedef satır: pencere boyu / ekran boyu oranında (tam ekran = 20).
    const full = Math.max(400, (window.screen?.availHeight || window.innerHeight) - 60); // ekranı kaplayan pencere (başlık çubuğu payı)
    const want = Math.max(3, Math.min(MAX_ROWS, Math.round(MAX_ROWS * Math.min(1, window.innerHeight / full))));
    const rowH = Math.max(ROW_MIN, Math.min(ROW_H, Math.floor(space / want)));
    const rows = Math.max(3, Math.min(want, Math.floor(space / rowH)));
    list.style.setProperty('--row-h', `${rowH}px`);
    list.style.maxHeight = `${rows * rowH + card + EDGE}px`;
  }

  function setHover(name) {
    clearTimeout(leaveTimer);
    if (hovered === name) return;
    hovered = name;
    for (const el of list.querySelectorAll('.sn')) el.classList.toggle('hov', el.dataset.name === name);
    renderPreview();
    if (name && !getThumb(name)) requestThumbs(false);
  }

  list.addEventListener('mouseover', (e) => {
    const el = e.target.closest('.sn');
    if (el) setHover(el.classList.contains('a') ? null : el.dataset.name);
  });
  list.addEventListener('mouseleave', () => {
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => setHover(null), LEAVE_MS);
  });
  list.addEventListener('click', (e) => {
    const el = e.target.closest('.sn');
    if (el && !el.classList.contains('none')) { hovered = null; scenes.go(el.dataset.name); }
  });
  list.addEventListener('scroll', () => setHover(null));
  window.addEventListener('resize', () => { fit(); scrollToActive(); });
  scenes.onChange(() => { requestThumbs(false); render(); });

  render();
  return {
    fit,
    get hovered() { return hovered; },
    hover: setHover,
    /** Küçük resim hazır olunca kart ve önizlemedeki resmi yerinde değiştir. */
    refreshThumbs: () => {
      const a = activeEl();
      for (const [box, name] of [[a, a && a.dataset.name], [pv, hovered]]) {
        const url = box && name && getThumb(name);
        const img = box && box.firstElementChild;
        if (url && img && (img.tagName !== 'IMG' || img.getAttribute('src') !== url)) img.outerHTML = `<img src="${url}" alt="">`;
      }
    },
  };
}
