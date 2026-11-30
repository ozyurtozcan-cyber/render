// Lens - sahne şeridi (tasarım E, Stage Manager benzeri).
// Sol kenarda sahne kartları perspektifle açılı ve üst üste durur: resim üstte,
// ad şeridi altta; her kart bir öncekinin arkasında ve biraz aşağıda, yalnız ad
// şeritleri görünür. Etkin sahne hep açık durur (turuncu çerçeve). Fare bir kartın
// üstüne gelince o kart öne çıkar ve resmi açılır, altındakiler aşağı itilir;
// tıklayınca SketchUp o sahneye geçer. Yığın ekranın sol altından başlar; en altta
// kartlarla aynı açıda "+ Sahne ekle".

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const CARD_H = 116;   // kart yüksekliği (px)
const OPEN_EXTRA = CARD_H + 18 - 30; // açık kartın şeride göre fazladan kapladığı yer (boşluklar dahil)
const LEAVE_MS = 140; // fare kısa süre dışarı kayarsa kart titremesin

export function initSceneStage(root, { scenes, getThumb, requestThumbs }) {
  root.innerHTML = '<div class="stage-list"></div>';
  const list = root.querySelector('.stage-list');
  const cards = () => [...list.querySelectorAll('.sc')];
  const TOP_GAP = 92; // üst çubuğun altında bırakılan boşluk
  let hovered = null;
  let leaveTimer = 0;

  const imgHtml = (name) => {
    const url = getThumb(name);
    return url ? `<img src="${url}" alt="">` : '<i class="ph"></i>';
  };

  // Üstteki kart öndedir: z sırası aşağı doğru azalır; etkin ve fare üstündeki kart en önde.
  function stackOrder() {
    const els = cards();
    els.forEach((el, i) => {
      el.style.zIndex = el.classList.contains('hov') ? 101 : el.classList.contains('on') ? 100 : els.length - i;
    });
  }

  function render() {
    const items = scenes.list;
    const sel = scenes.selected;
    if (hovered && !items.some((s) => s.name === hovered)) hovered = null;
    root.classList.toggle('empty', !items.length);
    list.innerHTML = items.map((s) => `<div class="sc${s.name === sel ? ' on' : ''}${s.name === hovered ? ' hov' : ''}" data-name="${esc(s.name)}" title="${esc(s.name)}: SketchUp'ta bu sahneye geç">`
      + `${imgHtml(s.name)}<div class="nm"><i></i><span>${esc(s.name)}</span></div></div>`).join('')
      + '<button class="sadd" type="button">+ Sahne ekle</button>';
    stackOrder();
    fit();
    // Liste sığmayıp kayıyorsa etkin sahne görünsün.
    const on = list.querySelector('.sc.on');
    if (on && list.scrollHeight > list.clientHeight + 1) on.scrollIntoView({ block: 'nearest' });
  }

  // Çok sahne varsa şerit aralığı daralır (etkin ve fare üstündeki kart için yer
  // bırakılır); yine sığmazsa liste tekerlekle kayar.
  function fit() {
    const n = scenes.list.length;
    const avail = window.innerHeight - TOP_GAP - 16; // sol alttan üst çubuğun altına kadar
    const step = n > 1 ? Math.max(20, Math.min(30, Math.floor((avail - 44 - CARD_H - 2 * OPEN_EXTRA) / (n - 1)))) : 30;
    root.style.setProperty('--step', `${step}px`);
    list.style.maxHeight = `${Math.max(CARD_H + 12, avail)}px`;
  }

  function setHover(name) {
    clearTimeout(leaveTimer);
    if (hovered === name) return;
    hovered = name;
    for (const el of cards()) el.classList.toggle('hov', el.dataset.name === name);
    stackOrder();
    if (name && !getThumb(name)) requestThumbs(false);
  }

  list.addEventListener('mouseover', (e) => {
    const el = e.target.closest('.sc');
    if (el) setHover(el.dataset.name);
  });
  list.addEventListener('mouseleave', () => {
    clearTimeout(leaveTimer);
    leaveTimer = setTimeout(() => setHover(null), LEAVE_MS);
  });
  list.addEventListener('click', (e) => {
    if (e.target.closest('.sadd')) { scenes.add(''); return; }
    const el = e.target.closest('.sc');
    if (el) scenes.go(el.dataset.name);
  });
  window.addEventListener('resize', fit);
  scenes.onChange(() => { requestThumbs(false); render(); });

  render();
  return {
    get hovered() { return hovered; },
    hover: setHover,
    /** Küçük resim hazır olunca kartlardaki resmi yerinde değiştir. */
    refreshThumbs: () => {
      for (const el of cards()) {
        const url = getThumb(el.dataset.name);
        const img = el.firstElementChild;
        if (url && (img.tagName !== 'IMG' || img.getAttribute('src') !== url)) img.outerHTML = `<img src="${url}" alt="">`;
      }
    },
  };
}
