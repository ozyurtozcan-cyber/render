// Lens - sahne yelpazesi (tasarım A): sol altta küçük resimli sahne yığını.
// Tıklayınca kartlar Mac Dock yığını gibi hafif açılı bir yay hâlinde yukarı
// açılır; karta tıklayınca SketchUp o sahneye geçer, boşluğa tıklayınca kapanır.

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const STEP = 84;       // kartlar arası dikey adım (px)
const BASE = 112;      // ilk açık kartın yığından yüksekliği
const COL_W = 150;     // ikinci sütuna geçince yatay adım

export function initSceneFan(root, { scenes, getThumb, requestThumbs, flash }) {
  let open = false;
  root.innerHTML = '<div class="fan-cards"></div><button class="pile" type="button" title="Sahneler"></button>';
  const cardsBox = root.querySelector('.fan-cards');
  const pile = root.querySelector('.pile');

  const thumbHtml = (name) => {
    const url = getThumb(name);
    return url ? `<img src="${url}" alt="">` : '<i class="ph"></i>';
  };

  function renderPile() {
    const list = scenes.list;
    const top = list.slice(0, 3).reverse();
    const rot = [-6, 4, 0];
    pile.innerHTML = (list.length ? top.map((s, i) => `<span class="th" style="transform:rotate(${rot[i + 3 - top.length]}deg)">${thumbHtml(s.name)}</span>`).join('')
      : '<span class="th add">+</span>') + `<b class="badge">${list.length}</b>`;
    pile.title = list.length ? `Sahneler (${list.length})` : 'Sahne ekle';
    pile.classList.toggle('open', open);
  }

  function layout() {
    const list = scenes.list;
    const n = list.length + 1; // + "Sahne ekle"
    const avail = Math.max(STEP, window.innerHeight - BASE - 18 - 96);
    const per = Math.max(1, Math.floor(avail / STEP));
    const cols = Math.ceil(n / per);
    const k = cols === 1 ? 4.2 : 0.9; // yay eğriliği
    return { per, cols, k };
  }

  function build() {
    const list = scenes.list;
    const sel = scenes.selected;
    const items = list.map((sc) => ({ name: sc.name })).concat([{ add: true }]);
    cardsBox.innerHTML = items.map((it) => {
      if (it.add) return '<button class="th add" type="button" data-add>+ Sahne ekle</button>';
      return `<button class="th${it.name === sel ? ' on' : ''}" type="button" data-name="${esc(it.name)}" title="${esc(it.name)}: SketchUp'ta bu sahneye geç">${thumbHtml(it.name)}<span>${esc(it.name)}</span></button>`;
    }).join('');
  }

  // Kartları yaya diz (açık) ya da yığına topla (kapalı); CSS geçişiyle kayarlar.
  function place(isOpen) {
    const { per, k } = layout();
    [...cardsBox.children].forEach((el, i) => {
      const c = Math.floor(i / per);
      const r = i % per;
      if (isOpen) {
        el.style.left = `${c * COL_W + 8 + k * r * r}px`;
        el.style.bottom = `${BASE + r * STEP}px`;
        el.style.transform = `rotate(${(2.2 * r).toFixed(1)}deg)`;
        el.style.transitionDelay = `${i * 18}ms`;
      } else {
        el.style.left = '4px';
        el.style.bottom = '6px';
        el.style.transform = 'rotate(0deg) scale(.6)';
        el.style.transitionDelay = '0ms';
      }
    });
    cardsBox.classList.toggle('open', isOpen);
  }

  function render() { renderPile(); build(); place(open); }

  function setOpen(v) {
    if (open === v) return;
    open = v;
    renderPile();
    if (open) {
      requestThumbs(true);
      build();
      place(false);
      void cardsBox.offsetWidth; // kapalı konumdan başlasın
      place(true);
    } else {
      place(false);
    }
  }

  pile.addEventListener('click', () => setOpen(!open));
  cardsBox.addEventListener('click', (e) => {
    const b = e.target.closest('button.th');
    if (!b || !open) return;
    if (b.hasAttribute('data-add')) {
      scenes.add('');
      return;
    }
    scenes.go(b.dataset.name);
    setOpen(false);
  });
  document.addEventListener('pointerdown', (e) => { if (open && !root.contains(e.target)) setOpen(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  window.addEventListener('resize', () => { if (open) place(true); });
  scenes.onChange(() => { requestThumbs(false); render(); });

  render();
  return {
    get open() { return open; },
    setOpen,
    /** Küçük resim hazır olunca kartlardaki resmi yerinde değiştir. */
    refreshThumbs: () => {
      renderPile();
      for (const el of cardsBox.querySelectorAll('button.th[data-name]')) {
        const url = getThumb(el.dataset.name);
        const img = el.firstElementChild;
        if (url && (!img || img.tagName !== 'IMG' || img.getAttribute('src') !== url)) img.outerHTML = `<img src="${url}" alt="">`;
      }
    },
  };
}
