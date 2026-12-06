// Kütüphane (v1.0, Özcan 03.12 kararı; plan lens/kutuphane/kutuphane_plani.md, çizim lens/kutuphane_sol_ust.png).
// Sol üstte tek düğme (tema düğmesinin aynası). Basınca altına dikey şerit açılır: Malzeme, Nesne, Aydınlatma,
// Cephe kaplama. Şeritteki düğmeye basınca paneli şeridin sağında açılır. Tekrar basınca ya da Esc ile kapanır.
// Öğe listesi SketchUp tarafından Belgeler\Lens\Kütüphane\katalog.json'dan gelir (lib_list mesajı).
//
// Malzeme paneli (v1 Adım 2, Özcan 06.12 02:42 "tasarım da tmm"; lens/kutuphane_diger_paneller.png):
// üstte kategori ikonları (Bu modelde, Sıva, Taş, Seramik, Ahşap, Zemin, Metal) ve sağda soluk "Taş · 10";
// ortada 5 sütun resim kart (yazı yok, ad üstüne gelince alttan çıkar, seçili kart turuncu çerçeve);
// altta pipet, Parlaklık, Ölçek. Karta tıkla, görüntüde yüzeye tıkla: SketchUp'ın boya kovası gibi o yüz
// boyanır; Shift ile aynı gruptaki aynı malzemeli yüzler, Ctrl ile bitişik olanlar. Kip açık kalır, Esc bırakır.
// Diğer paneller (Nesne, Aydınlatma, Cephe) sonraki adımlarda dolacak.

import { makeFill } from './ui_kit.js';

export const BOLUMLER = [
  { k: 'malzeme', ad: 'Malzeme', ikon: 'i-k-malzeme', turler: ['malzeme'], birim: 'hazır malzeme' },
  { k: 'nesne', ad: 'Nesne', ikon: 'i-k-nesne', turler: ['nesne'], birim: 'nesne' },
  { k: 'aydinlatma', ad: 'Aydınlatma', ikon: 'i-k-aydinlatma', turler: ['isik', 'aydinlatma'], birim: 'armatür' },
  { k: 'cephe', ad: 'Cephe kaplama', ikon: 'i-k-cephe', turler: ['cephe'], birim: 'kaplama' },
];

export const MALZEME_KATEGORI = [
  { k: 'model', ad: 'Bu modelde', ikon: 'i-km-model' },
  { k: 'siva', ad: 'Sıva', ikon: 'i-km-siva' },
  { k: 'tas', ad: 'Taş', ikon: 'i-km-tas' },
  { k: 'seramik', ad: 'Seramik', ikon: 'i-km-seramik' },
  { k: 'ahsap', ad: 'Ahşap', ikon: 'i-km-ahsap' },
  { k: 'zemin', ad: 'Zemin', ikon: 'i-km-zemin' },
  { k: 'metal', ad: 'Metal', ikon: 'i-km-metal' },
];

const VARSAYILAN_R = 0.75; // Lens'te malzemenin başlangıç pürüzlülüğü (viewer.js materialFor ile aynı)
const sayiTr = (v, b = 1) => v.toFixed(b).replace(/\.?0+$/, '').replace('.', ',');
const kacis = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function initKutuphane({ $, send, flash = () => {}, malzeme = null, digerleriniKapat = () => {} }) {
  const dugme = $('b-kutup');
  const serit = $('kutup-serit');
  const panel = $('kutup-panel');
  const katalog = { ogeler: [], geldi: false };
  let acik = false;
  let bolum = null;
  // Malzeme paneli durumu: kategori, fırça (kütüphane ya da model malzemesi), pipet, çubukların hedefi.
  const mz = { kat: 'model', firca: null, pipet: false, hedef: null };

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

  // ---------------------------------------------------------------- Malzeme paneli
  const libOgeleri = (kat) => katalog.ogeler.filter((o) => o.tur === 'malzeme' && (o.kategori || 'siva') === kat);
  const modelListesi = () => (malzeme ? malzeme.liste() : []).sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
  function libResim(o) {
    if (!malzeme || !o) return [];
    const kok = malzeme.katalog().kok || katalog.kok || '/kutuphane/';
    const yol = (f) => `${kok}${malzeme.yol(o.klasor)}/${encodeURIComponent(f)}`;
    const renk = (o.haritalar || []).find((f) => /_Color\.(jpe?g|png)$/i.test(f));
    return [o.onizleme ? `${kok}${malzeme.yol(o.onizleme)}` : yol('onizleme.png'), renk && yol(renk)].filter(Boolean);
  }
  const libOge = (id) => katalog.ogeler.find((o) => o.id === id);
  const modelMalz = (id) => (malzeme ? malzeme.liste().find((m) => m.id === id) : null);

  function kart({ anahtar, ad, alt, resimler = [], renk = null, on = false }) {
    const b = document.createElement('button');
    b.className = 'kp-kart' + (on ? ' on' : '');
    b.dataset.a = anahtar;
    b.setAttribute('aria-label', ad);
    if (renk) b.style.background = `rgb(${renk.join(',')})`;
    if (resimler.length) {
      const img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.draggable = false;
      let i = 0;
      img.onerror = () => { i += 1; if (i < resimler.length) img.src = resimler[i]; else img.remove(); };
      img.src = resimler[0];
      b.appendChild(img);
    }
    const s = document.createElement('span');
    s.className = 'kp-ad';
    s.innerHTML = `${kacis(ad)}${alt ? `<small>${kacis(alt)}</small>` : ''}`;
    b.appendChild(s);
    return b;
  }

  let fParlak = null, fOlcek = null, eParlak = null, eOlcek = null;
  function hedefBilgi() {
    const m = mz.hedef && modelMalz(mz.hedef);
    if (!m) return null;
    const r = m.r ?? m.r0 ?? VARSAYILAN_R;
    return { m, r, olcek: m.tex ? m.tw : 0 };
  }
  // Çubuk değişince Lens anında gösterir; SketchUp'a bırakınca (son değişiklikten 0,4 sn sonra) tek işlem gider.
  const yazBekleyen = {};
  let yazZaman = 0;
  function ayarYaz(id, patch) {
    Object.assign(yazBekleyen, patch);
    malzeme?.onizle(id, patch);
    clearTimeout(yazZaman);
    yazZaman = setTimeout(() => {
      const p = { ...yazBekleyen };
      for (const k of Object.keys(yazBekleyen)) delete yazBekleyen[k];
      send({ t: 'mat_ayar', id, ...p });
    }, 400);
  }

  function malzemePaneli() {
    panel.classList.add('kp-malzeme');
    const kat = MALZEME_KATEGORI.find((k) => k.k === mz.kat) || MALZEME_KATEGORI[0];
    const ust = document.createElement('div');
    ust.className = 'kp-ust';
    for (const k of MALZEME_KATEGORI) {
      const b = document.createElement('button');
      b.className = 'kp-kat' + (k.k === mz.kat ? ' on' : '');
      b.dataset.k = k.k;
      b.dataset.tip = k.ad;
      b.setAttribute('aria-label', k.ad);
      b.innerHTML = `<svg class="i"><use href="#${k.ikon}"/></svg>`;
      b.addEventListener('click', () => { mz.kat = k.k; paneliDoldur(); });
      ust.appendChild(b);
    }
    const izgara = document.createElement('div');
    izgara.className = 'kp-izgara';
    let n = 0;
    if (mz.kat === 'model') {
      for (const m of modelListesi()) {
        const oge = m.lib && libOge(m.lib);
        const resimler = oge ? libResim(oge) : m.url ? [m.url] : [];
        izgara.appendChild(kart({ anahtar: `m:${m.id}`, ad: m.ad, alt: m.tex && m.tw ? `${sayiTr(m.tw, 2)} m` : '', resimler, renk: m.renk, on: mz.firca === `m:${m.id}` }));
        n += 1;
      }
    } else {
      for (const o of libOgeleri(mz.kat)) {
        izgara.appendChild(kart({ anahtar: `l:${o.id}`, ad: o.ad || o.id, resimler: libResim(o), on: mz.firca === `l:${o.id}` }));
        n += 1;
      }
    }
    if (!n) {
      const bos = document.createElement('div');
      bos.className = 'kp-bos';
      bos.textContent = !katalog.geldi && mz.kat !== 'model' ? 'Kütüphane okunuyor…' : mz.kat === 'model' ? 'Modelde malzeme yok' : 'Bu kategoride henüz malzeme yok';
      izgara.appendChild(bos);
    }
    izgara.addEventListener('click', (e) => {
      const k = e.target.closest('.kp-kart');
      if (!k) return;
      const a = k.dataset.a;
      mz.pipet = false;
      mz.firca = mz.firca === a ? null : a;
      if (mz.firca?.startsWith('m:')) mz.hedef = mz.firca.slice(2);
      else if (mz.firca) mz.hedef = (malzeme?.liste() || []).find((m) => m.lib === mz.firca.slice(2))?.id || mz.hedef;
      paneliDoldur();
    });
    const sag = document.createElement('span');
    sag.className = 'kp-sayi';
    sag.textContent = `${kat.ad} · ${n}`;
    ust.appendChild(sag);
    const klasor = document.createElement('button');
    klasor.className = 'kp-kat kp-klasor';
    klasor.dataset.tip = 'Kütüphane klasörünü aç';
    klasor.setAttribute('aria-label', 'Kütüphane klasörünü aç');
    klasor.innerHTML = '<svg class="i"><use href="#i-km-klasor"/></svg>';
    klasor.addEventListener('click', () => send({ t: 'kutup_klasor' }));
    ust.appendChild(klasor);

    const alt = document.createElement('div');
    alt.className = 'kp-alt';
    const pipet = document.createElement('button');
    pipet.className = 'kp-kat kp-pipet' + (mz.pipet ? ' on' : '');
    pipet.dataset.tip = 'Pipet: yüzeyden malzeme al';
    pipet.setAttribute('aria-label', 'Pipet');
    pipet.innerHTML = '<svg class="i"><use href="#i-km-pipet"/></svg>';
    pipet.addEventListener('click', () => { mz.pipet = !mz.pipet; if (mz.pipet) mz.firca = null; paneliDoldur(); });
    eParlak = document.createElement('div');
    eParlak.className = 'fill kp-parlak';
    Object.assign(eParlak.dataset, { min: 0, max: 1, step: 0.01 });
    eOlcek = document.createElement('div');
    eOlcek.className = 'fill kp-olcek';
    Object.assign(eOlcek.dataset, { min: 0.1, max: 5, step: 0.05 });
    alt.append(pipet, eParlak, eOlcek);
    panel.replaceChildren(ust, izgara, alt);
    cubuklar();
    boyaImleci();
  }

  function cubuklar() {
    const h = hedefBilgi();
    eParlak.classList.toggle('kapali', !h);
    eOlcek.classList.toggle('kapali', !h || !h.olcek);
    fParlak = makeFill(eParlak, {
      label: 'Parlaklık',
      get: () => { const x = hedefBilgi(); return x ? 1 - x.r : 0.25; },
      set: (v) => { const x = hedefBilgi(); if (!x) return; ayarYaz(x.m.id, { r: +(1 - v).toFixed(3) }); fParlak?.render(); },
      def: () => { const x = hedefBilgi(); const r0 = x?.m.r0 ?? VARSAYILAN_R; return 1 - r0; },
      fmt: (v) => (hedefBilgi() ? `%${Math.round(v * 100)}` : '–'),
    });
    fOlcek = makeFill(eOlcek, {
      label: 'Ölçek',
      get: () => { const x = hedefBilgi(); return x?.olcek || 1; },
      set: (v) => { const x = hedefBilgi(); if (!x?.olcek) return; ayarYaz(x.m.id, { olcek: +v.toFixed(2) }); fOlcek?.render(); },
      def: () => { const x = hedefBilgi(); const o = x?.m.lib && libOge(x.m.lib); return o?.olcek || (/traverten|mermer/i.test(o?.ad || '') ? 1.2 : 1); },
      fmt: (v) => (hedefBilgi()?.olcek ? `${sayiTr(v, 2)} m` : '–'),
      parse: (t) => Number(String(t).replace(',', '.').replace(/[^\d.]/g, '')),
    });
  }

  function boyaImleci() {
    const b = malzemeAcik();
    document.body.classList.toggle('kp-boya', b && !!mz.firca);
    document.body.classList.toggle('kp-pipet', b && mz.pipet);
  }
  const malzemeAcik = () => acik && bolum === 'malzeme';

  // ---------------------------------------------------------------- panel iskeleti
  function paneliDoldur() {
    const b = BOLUMLER.find((x) => x.k === bolum);
    if (!b) return;
    panel.dataset.k = b.k;
    if (b.k === 'malzeme' && malzeme) { malzemePaneli(); hizala(); return; }
    panel.classList.remove('kp-malzeme');
    const n = sayi(b);
    const alt = !katalog.geldi ? 'Kütüphane okunuyor…' : n ? `${n} ${b.birim} yüklü` : 'Kütüphanede henüz yok';
    panel.innerHTML = `<div class="kp-bas"><svg class="i"><use href="#${b.ikon}"/></svg><div><b>${b.ad}</b><small>${alt}</small></div></div><div class="kp-yakinda">Yakında</div>`;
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
    if (k !== 'malzeme') { mz.firca = null; mz.pipet = false; }
    if (k) { paneliDoldur(); hizala(); }
    boyaImleci();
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
    boyaImleci();
  }

  dugme.addEventListener('click', () => ac(!acik));
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !acik) return;
    if (malzemeAcik() && (mz.firca || mz.pipet)) { mz.firca = null; mz.pipet = false; paneliDoldur(); return; }
    if (bolum) bolumAc(null); else ac(false);
  });
  window.addEventListener('resize', hizala);

  function kullanimiGoster() {
    if (!malzeme) return;
    dugme.classList.toggle('degisti', malzeme.liste().some((m) => m.lib));
  }

  let yenileRaf = 0;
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
    /** Modelde kütüphaneden bir şey kullanıldıysa düğme kapalıyken de renkli (Özcan 05.12 23:10). */
    kullanildi(v) { dugme.classList.toggle('degisti', !!v); },
    /** Modelin malzemeleri değişti: açıksa panel (kare başına bir kez) yenilenir; çubuk sürüklenirken bekler. */
    malzemelerDegisti() {
      if (yenileRaf) return;
      yenileRaf = requestAnimationFrame(() => {
        yenileRaf = 0;
        kullanimiGoster();
        if (!malzemeAcik() || fParlak?.dragging || fOlcek?.dragging || panel.querySelector('.fill-edit')) return;
        if (mz.kat === 'model' || mz.hedef) paneliDoldur();
      });
    },
    /** Boyama ya da pipet kipi açık mı (görüntüdeki tıklama buraya gelir). */
    get boyaKipi() { return malzemeAcik() && (mz.pipet ? 'pipet' : mz.firca ? 'boya' : null); },
    tikla(x, y, { shift = false, ctrl = false } = {}) {
      if (!malzeme || !malzemeAcik()) return;
      const ray = malzeme.isin(x, y);
      if (mz.pipet) { send({ t: 'mat_pipet', ray }); return; }
      if (!mz.firca) return;
      const mod = ctrl ? 'bitisik' : shift ? 'grup' : 'tek';
      const f = mz.firca;
      send({ t: 'mat_uygula', ray, mod, ...(f.startsWith('l:') ? { lib: f.slice(2) } : { mat: f.slice(2) }) });
    },
    /** SketchUp'ın cevabı: mat_sonuc (boyandı) ya da pipet. */
    sonuc(msg) {
      if (msg.t === 'pipet') {
        mz.pipet = false;
        if (msg.id) { mz.kat = 'model'; mz.firca = `m:${msg.id}`; mz.hedef = msg.id; }
        else flash(msg.ok ? 'Bu yüzey boyasız.' : 'Orada yüzey yok.', 5000);
        if (malzemeAcik()) paneliDoldur();
        return;
      }
      if (msg.ok) { mz.hedef = msg.id; if (malzemeAcik()) paneliDoldur(); return; }
      const neden = { bos: 'Orada yüzey yok.', dosya: 'Malzeme dosyası kütüphanede bulunamadı.', yok: 'Malzeme modelde bulunamadı.' }[msg.neden];
      flash(neden || 'Malzeme uygulanamadı.', 5000);
    },
    get acik() { return acik; },
    get bolum() { return bolum; },
    ac,
    bolumAc,
  };
}
