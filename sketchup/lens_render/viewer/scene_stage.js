// Lens - sahne bölümü (sol alt, görünüm panelinin altında; tasarım F).
// En üstte yalnız etkin sahne resimli kart olarak durur; altında öbür sahneler
// tek kartta sade ad listesi (sahne ekleme görünüm panelindeki yeşil + ile). Fare bir adın üstüne
// gelince satır vurgulanır ve sağında o sahnenin küçük resmi açılır; tıklayınca
// SketchUp o sahneye geçer ve o sahne üstteki karta çıkar. Hepsi aynı açıdadır.

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const CARD_H = 130;  // üstteki kartın yüksekliği (px)
const LEAVE_MS = 140; // fare kısa süre dışarı kayarsa önizleme titremesin

export function initSceneStage(root, { scenes, getThumb, requestThumbs, reserve = () => 0 }) {
  root.innerHTML = '<div class="stage-card"></div><div class="stage-list"></div><div class="stage-pv"></div>';
  const card = root.querySelector('.stage-card');
  const list = root.querySelector('.stage-list');
  const pv = root.querySelector('.stage-pv');
  const TOP_GAP = 92; // üst çubuğun altında bırakılan boşluk
  let hovered = null;
  let leaveTimer = 0;

  const imgHtml = (name) => {
    const url = name && getThumb(name);
    return url ? `<img src="${url}" alt="">` : '<i class="ph"></i>';
  };

  // Üstteki kart: etkin sahne.
  function renderCard() {
    const sel = scenes.selected;
    const known = sel && scenes.list.some((s) => s.name === sel);
    card.classList.toggle('none', !known);
    card.dataset.name = known ? sel : '';
    card.title = known ? `${sel} (etkin sahne)` : '';
    card.innerHTML = known
      ? `${imgHtml(sel)}<div class="nm"><i></i><span>${esc(sel)}</span><small>etkin</small></div>`
      : '<i class="ph"></i><div class="nm"><i></i><span>Etkin sahne yok</span></div>';
  }

  // Fare üstündeki adın sağında o sahnenin küçük resmi.
  function renderPreview() {
    const el = hovered && [...list.querySelectorAll('.sn')].find((x) => x.dataset.name === hovered);
    pv.classList.toggle('show', !!el);
    if (!el) return;
    pv.innerHTML = `${imgHtml(hovered)}<span>Tıkla: bu sahneye geç</span>`;
    // Yerel (döndürülmemiş) konum: önizleme sütunla aynı düzlemde, satırın hizasında.
    pv.style.top = `${list.offsetTop + list.clientTop + el.offsetTop - list.scrollTop + el.offsetHeight / 2}px`;
  }

  function render() {
    const items = scenes.list;
    const sel = scenes.selected;
    if (hovered && !items.some((s) => s.name === hovered)) hovered = null;
    root.classList.toggle('empty', !items.length);
    list.innerHTML = items.filter((s) => s.name !== sel).map((s) => `<div class="sn${s.name === hovered ? ' hov' : ''}" data-name="${esc(s.name)}" title="${esc(s.name)}: SketchUp'ta bu sahneye geç"><i></i><span>${esc(s.name)}</span></div>`).join('');
    renderCard();
    fit();
    renderPreview();
  }

  // Ad listesi (Özcan, 0.4.16): tam ekranda 20 satır; pencere küçüldükçe satır sayısı orantılı azalır.
  // Liste yüksekliği her zaman tam satır sayısıdır, fazlası tekerlekle satır satır kayar.
  const MAX_ROWS = 20, ROW_H = 28, ROW_MIN = 22, EDGE = 8; // EDGE: üst+alt 4px kenarlık
  function fit() {
    // Üst çubuk sütunun üstüne binmiyorsa (geniş pencere) yukarıda az boşluk yeter.
    const bar = document.getElementById('bar')?.getBoundingClientRect();
    const top = bar && bar.left > root.getBoundingClientRect().right + 40 ? 16 : TOP_GAP;
    const space = window.innerHeight - top - 18 - reserve() - CARD_H - 16 - EDGE;
    // Hedef satır: pencere boyu / ekran boyu oranında (tam ekran = 20).
    const full = Math.max(400, (window.screen?.availHeight || window.innerHeight) - 60); // ekranı kaplayan pencere (başlık çubuğu payı)
    const want = Math.max(3, Math.min(MAX_ROWS, Math.round(MAX_ROWS * Math.min(1, window.innerHeight / full))));
    const rowH = Math.max(ROW_MIN, Math.min(ROW_H, Math.floor(space / want)));
    const rows = Math.max(3, Math.min(want, Math.floor(space / rowH)));
    list.style.setProperty('--row-h', `${rowH}px`);
    list.style.maxHeight = `${rows * rowH + EDGE}px`;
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
    if (el) setHover(el.dataset.name);
  });
  list.addEventListener('mouseleave', () => {
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => setHover(null), LEAVE_MS);
  });
  list.addEventListener('click', (e) => {
    const el = e.target.closest('.sn');
    if (el) { hovered = null; scenes.go(el.dataset.name); }
  });
  list.addEventListener('scroll', () => setHover(null));
  window.addEventListener('resize', fit);
  scenes.onChange(() => { requestThumbs(false); render(); });

  render();
  return {
    fit,
    get hovered() { return hovered; },
    hover: setHover,
    /** Küçük resim hazır olunca kart ve önizlemedeki resmi yerinde değiştir. */
    refreshThumbs: () => {
      for (const [box, name] of [[card, card.dataset.name], [pv, hovered]]) {
        const url = name && getThumb(name);
        const img = box.firstElementChild;
        if (url && img && (img.tagName !== 'IMG' || img.getAttribute('src') !== url)) img.outerHTML = `<img src="${url}" alt="">`;
      }
    },
  };
}
