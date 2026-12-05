// Kütüphane (v1.0, Özcan 03.12 kararı; plan lens/kutuphane/kutuphane_plani.md, çizim lens/kutuphane_sol_ust.png).
// Sol üstte tek düğme (tema düğmesinin aynası). Basınca altına dikey şerit açılır: Malzeme, Nesne, Aydınlatma,
// Cephe kaplama. Şeritteki düğmeye basınca paneli şeridin sağında açılır. Tekrar basınca ya da Esc ile kapanır.
// Panellerin içi sonraki adımlarda dolacak (Adım 2 Malzeme, 3 Nesne, 4 Aydınlatma, 5 Cephe); şimdilik başlık ve
// kütüphanede yüklü öğe sayısı. Öğe listesi SketchUp tarafından katalog.json'dan gelir (lib_list mesajı).

export const BOLUMLER = [
  { k: 'malzeme', ad: 'Malzeme', ikon: 'i-k-malzeme', turler: ['malzeme'], birim: 'hazır malzeme' },
  { k: 'nesne', ad: 'Nesne', ikon: 'i-k-nesne', turler: ['nesne'], birim: 'nesne' },
  { k: 'aydinlatma', ad: 'Aydınlatma', ikon: 'i-k-aydinlatma', turler: ['isik', 'aydinlatma'], birim: 'armatür' },
  { k: 'cephe', ad: 'Cephe kaplama', ikon: 'i-k-cephe', turler: ['cephe'], birim: 'kaplama' },
];

export function initKutuphane({ $, send, digerleriniKapat = () => {} }) {
  const dugme = $('b-kutup');
  const serit = $('kutup-serit');
  const panel = $('kutup-panel');
  const katalog = { ogeler: [], geldi: false };
  let acik = false;
  let bolum = null;

  dugme.innerHTML = '<svg class="i"><use href="#i-k-kutuphane"/></svg>';
  const btn = {};
  for (const b of BOLUMLER) {
    const e = document.createElement('button');
    e.className = 'rb';
    e.dataset.k = b.k;
    e.setAttribute('aria-label', b.ad);
    e.setAttribute('aria-pressed', 'false');
    e.innerHTML = `<svg class="i"><use href="#${b.ikon}"/></svg>`;
    e.addEventListener('click', () => bolumAc(bolum === b.k ? null : b.k));
    serit.appendChild(e);
    btn[b.k] = e;
  }

  function sayi(b) {
    return katalog.ogeler.filter((o) => b.turler.includes(o.tur)).length;
  }

  function paneliDoldur() {
    const b = BOLUMLER.find((x) => x.k === bolum);
    if (!b) return;
    const n = sayi(b);
    const alt = !katalog.geldi ? 'Kütüphane okunuyor…' : n ? `${n} ${b.birim} yüklü` : 'Kütüphanede henüz yok';
    panel.innerHTML = `<div class="kp-bas"><svg class="i"><use href="#${b.ikon}"/></svg><div><b>${b.ad}</b><small>${alt}</small></div></div><div class="kp-yakinda">Yakında</div>`;
    panel.dataset.k = b.k;
  }

  function hizala() {
    if (!bolum) return;
    const s = serit.getBoundingClientRect();
    const r = btn[bolum].getBoundingClientRect();
    const ara = parseFloat(getComputedStyle(serit).rowGap) || 4;
    panel.style.left = `${s.right + ara}px`;
    // Panelin üst kenarı açan düğmenin kabıyla hizalı; aşağı taşarsa yukarı kayar.
    const cs = getComputedStyle(serit);
    const ust = r.top - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.borderTopWidth) || 0);
    const h = panel.offsetHeight;
    panel.style.top = `${Math.max(16, Math.min(ust, innerHeight - 16 - h))}px`;
  }

  function bolumAc(k) {
    bolum = k;
    for (const b of BOLUMLER) {
      const on = b.k === k;
      btn[b.k].classList.toggle('on', on);
      btn[b.k].setAttribute('aria-pressed', String(on));
    }
    panel.classList.toggle('hidden', !k);
    if (k) { paneliDoldur(); hizala(); }
  }

  function ac(v) {
    if (v && !acik) digerleriniKapat(); // sağdaki menüler kapanır
    acik = !!v;
    dugme.classList.toggle('on', acik);
    dugme.setAttribute('aria-pressed', String(acik));
    serit.classList.toggle('hidden', !acik);
    if (!acik) bolumAc(null);
    // Katalog açılışta gelmediyse (eski sunucu, okuma hatası) bir kez daha istenir.
    if (acik && !katalog.geldi) send({ t: 'lib_yenile' });
  }

  dugme.addEventListener('click', () => ac(!acik));
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !acik) return;
    if (bolum) bolumAc(null); else ac(false);
  });
  window.addEventListener('resize', hizala);

  return {
    /** SketchUp'tan: katalog.json'daki öğeler. */
    katalog(msg) {
      katalog.ogeler = Array.isArray(msg.ogeler) ? msg.ogeler : [];
      katalog.kok = msg.kok || '/kutuphane/';
      katalog.hata = msg.hata || null;
      katalog.geldi = true;
      if (bolum) paneliDoldur();
    },
    get ogeler() { return katalog.ogeler; },
    /** Modelde kütüphaneden bir şey kullanıldıysa düğme kapalıyken de renkli (Özcan 05.12 23:10). Malzeme adımında bağlanır. */
    kullanildi(v) { dugme.classList.toggle('degisti', !!v); },
    get acik() { return acik; },
    get bolum() { return bolum; },
    ac,
    bolumAc,
  };
}
