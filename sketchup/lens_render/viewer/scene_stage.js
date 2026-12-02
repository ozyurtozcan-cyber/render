// Lens - sahne bölümü (sol alt, görünüm panelinin altında).
// Lens'e taşı simgesi: indirme gibi aşağı ok, altında tepsi.
const INDIR = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="M12 3.5v11M7.5 10.5 12 15l4.5-4.5M4.5 15.5v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3"/></svg>';
// SketchUp'a taşı simgesi: yükleme gibi yukarı ok, altında tepsi.
const YUKLE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5M4.5 15.5v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3"/></svg>';
// Silme onayı: yeşil tik (evet) ve altlıksız kırmızı çarpı (hayır) (Özcan 02.12).
const TIK = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 12.5 9.5 17.5 19.5 6.5"/></svg>';
const CARPI = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
// Lens sahnesini silme simgesi: çöp kutusu (Özcan 02.12 "çöp kutusu olsun").
const COP = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">'
  + '<path d="M4 7h16M9.5 7V4.8h5V7M6.5 7l1 12.2a1.5 1.5 0 0 0 1.5 1.3h6a1.5 1.5 0 0 0 1.5-1.3L17.5 7M10 11v6M14 11v6"/></svg>';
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
  let lastHtml = null;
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
    const html = items.length
      ? items.map((s, i) => {
        const n = esc(s.name);
        const lz = s.kind === 'lens';
        // SketchUp sahneleri üstte; Lens sahneleri altta, turuncu halka noktalı, araya ince çizgi.
        // Yeni Lens sahnesi en alta eklenir (Özcan 02.12 "lenste açılanlar en alta açılsın").
        // (Lens logosu kutunun altındaki +/logo/× satırında.)
        // Lens sahneleri kendi başlığı altında, SketchUp sahnelerinden ayrı (Özcan 02.12 20:25).
        const sep = lz && (i === 0 || items[i - 1].kind !== 'lens') ? '<div class="sep lz-h">Lens sahneleri</div>' : '';
        // Eski "Lens sahne N" SketchUp sahnesi: indirme oku (Lens'e taşı; Özcan 02.12 "aşağı ok indirme gibi").
        const mv = s.old_lens ? `<b class="mv" title="Lens'e taşı" aria-label="Lens'e taşı">${INDIR}</b>`
          // Lens sahnesi: yükleme oku (SketchUp'a taşı; Özcan 02.12 "yukarı ok up load gibi").
          : lz ? `<b class="mv up" title="SketchUp'a taşı" aria-label="SketchUp'a taşı">${YUKLE}</b>` : '';
        const cls = lz ? ' lz' : '';
        return sep + (s.name === sel
          ? `<div class="sn a${cls}" data-name="${n}">${imgHtml(s.name)}${lz ? `<b class="xr" title="Sil" aria-label="Lens sahnesini sil">${COP}</b>` : ''}<div class="nm"><i></i><span>${n}</span>${mv}<em>${i + 1}</em></div></div>`
          : `<div class="sn${cls}${s.name === hovered ? ' hov' : ''}" data-name="${n}"><i></i><span>${n}</span>${mv}<em>${i + 1}</em></div>`);
      }).join('')
      : '<div class="sn a none"><i class="ph"></i><div class="nm"><i></i><span>Etkin sahne yok</span></div></div>';
    // 0.4.73 (Testçi 02.12): liste aynıysa yeniden yazılmaz; yoksa seçimden hemen sonra gelen
    // güncelleme düğmeyi tıklama sırasında değiştiriyor, yukarı ok bir kez çalışmıyordu.
    if (html !== lastHtml) { list.innerHTML = html; lastHtml = html; }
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
    // Çöp kutusu önce sorar (Özcan 02.12 kartı "Önce sorsun"): kartın ortasında "✓ Sil ✗" ("sadece Sil olsun ortada olsun").
    if (el && e.target.closest('.ask .ev')) { scenes.remove(el.dataset.name); return; }
    if (el && e.target.closest('.ask')) { el.querySelector('.ask')?.remove(); return; }
    if (el && e.target.closest('.xr')) {
      if (!el.querySelector('.ask')) el.insertAdjacentHTML('beforeend', `<div class="ask"><b class="ev" title="Evet, sil" aria-label="Evet">${TIK}</b><span>Sil</span><b class="hy" title="Hayır" aria-label="Hayır">${CARPI}</b></div>`);
      return;
    }
    if (el && e.target.closest('.mv.up')) { scenes.up(el.dataset.name); return; }
    if (el && e.target.closest('.mv')) { scenes.move(el.dataset.name); return; }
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
