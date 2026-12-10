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
//
// Nesne, Aydınlatma, Cephe kaplama (v1 Adım 3-5; Özcan 06.12 03:36 "kütüphaneyi hazırla"): aynı iskelet.
// Nesne: Bitki, İnsan, Araç, Sokak, Deniz, Park ve kafe; altta Tek tek / Çizgi boyunca / Alan doldur ve Mevsim.
// Nesneleri Lens kendisi üretir (nesne_uret.js, alçak çokgen); yerleştirme yerlestirme.js.
// Aydınlatma: Spot, Nokta, Şerit LED, Panel, Dış mekân; Kelvin şeridi, Güç, Işın; en altta Gece pencere ışıkları.
// Cephe: üstte dört katman (1 Mantolama, 2 Sıva, 3 Bölme, 4 Kaplama); altta pipet, Derz, Ölçek.

import { makeFill } from './ui_kit.js';
import { SIVA_RENK, KAPLAMA_URET, onizleme as cepheOnizleme, uretBilgisi } from './cephe_doku.js';
import { konumCoz, YARICAPLAR } from './cevre.js';

export const BOLUMLER = [
  { k: 'malzeme', ad: 'Malzeme', ikon: 'i-k-malzeme', turler: ['malzeme'], birim: 'hazır malzeme' },
  { k: 'nesne', ad: 'Nesne', ikon: 'i-k-nesne', turler: ['nesne'], birim: 'nesne' },
  { k: 'aydinlatma', ad: 'Aydınlatma', ikon: 'i-k-aydinlatma', turler: ['isik', 'aydinlatma'], birim: 'armatür' },
  { k: 'cephe', ad: 'Cephe kaplama', ikon: 'i-k-cephe', turler: ['cephe'], birim: 'kaplama' },
  { k: 'cevre', ad: 'Çevre', ikon: 'i-k-cevre', turler: [], birim: '' },
];
export const CEVRE_KATMAN = [
  { k: 'bina', ad: 'Binalar', ikon: 'i-kv-bina' },
  { k: 'yol', ad: 'Yollar ve kaldırımlar', ikon: 'i-kv-yol' },
  { k: 'alan', ad: 'Yeşil alan ve su', ikon: 'i-kn-bitki' },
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

export const NESNE_KATEGORI = [
  { k: 'bitki', ad: 'Bitki', ikon: 'i-kn-bitki' },
  { k: 'insan', ad: 'İnsan', ikon: 'i-kn-insan' },
  { k: 'arac', ad: 'Araç', ikon: 'i-kn-arac' },
  { k: 'sokak', ad: 'Sokak', ikon: 'i-kn-sokak' },
  { k: 'deniz', ad: 'Deniz', ikon: 'i-kn-deniz' },
  { k: 'park', ad: 'Park ve kafe', ikon: 'i-kn-park' },
];
export const ISIK_KATEGORI = [
  { k: 'spot', ad: 'Spot', ikon: 'i-ka-spot' },
  { k: 'nokta', ad: 'Nokta', ikon: 'i-ka-nokta' },
  { k: 'serit', ad: 'Şerit LED', ikon: 'i-ka-serit' },
  { k: 'panel', ad: 'Panel', ikon: 'i-ka-panel' },
  { k: 'dis', ad: 'Dış mekân', ikon: 'i-ka-dis' },
];
// Özcan'ın Kelvin ön ayarları (30.11).
export const KELVIN = [[2400, 'Yatak'], [2700, 'Oturma'], [3000, 'Yemek'], [3500, 'Çalışma'], [4000, 'Nötr'], [5000, 'Mağaza'], [6000, 'Sergi']];
export const CEPHE_KATMAN = [
  { k: 'mantolama', ad: 'Mantolama', ikon: 'i-kc-mantolama', no: 1 },
  { k: 'siva', ad: 'Sıva', ikon: 'i-kc-siva', no: 2 },
  { k: 'bolme', ad: 'Bölme', ikon: 'i-kc-bolme', no: 3 },
  { k: 'kaplama', ad: 'Kaplama', ikon: 'i-kc-kaplama', no: 4 },
];
const MEVSIM = [['yaz', 'Yaz'], ['sonbahar', 'Sonbahar'], ['kis', 'Kış']];
// Işık rengi (kart ve Kelvin düğmesi): kelvin -> css.
function kelvinCss(k) {
  const t = k / 100;
  const r = t <= 66 ? 255 : 329.7 * Math.pow(t - 60, -0.1332);
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * Math.pow(t - 60, -0.0755);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  const c = (v) => Math.round(Math.min(255, Math.max(0, v)));
  return `rgb(${c(r)},${c(g)},${c(b)})`;
}

const VARSAYILAN_R = 0.75; // Lens'te malzemenin başlangıç pürüzlülüğü (viewer.js materialFor ile aynı)
const sayiTr = (v, b = 1) => v.toFixed(b).replace(/\.?0+$/, '').replace('.', ',');
const kacis = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function initKutuphane({ $, send, flash = () => {}, malzeme = null, nesne = null, cevre = null, digerleriniKapat = () => {} }) {
  const dugme = $('b-kutup');
  const serit = $('kutup-serit');
  const panel = $('kutup-panel');
  const katalog = { ogeler: [], geldi: false };
  let acik = false;
  let bolum = null;
  // Malzeme paneli durumu: kategori, fırça (kütüphane ya da model malzemesi), pipet, çubukların hedefi.
  const mz = { kat: 'model', firca: null, pipet: false, hedef: null };
  // Nesne / Aydınlatma / Cephe durumu.
  const ns = { kat: 'bitki', sec: null, kip: 'tek', mevsim: 'yaz' };
  const ay = { kat: 'spot', sec: null, k: 3000, guc: 1, aci: 40 };
  const cp = { katman: 'kaplama', firca: null, pipet: false, hedef: null, derzler: {}, bol: null };
  // Yalnız Lens'te kaplama (1.2.1): boya SketchUp yüzeyine dokunmaz; "SketchUp'a da uygula" açıkken eskisi gibi
  // SketchUp'ı da boyar. Tıkla: o SketchUp malzemesinin her yeri, Shift: yalnız bu yüz, Ctrl: bitişikler. Silgi
  // Lens kaplamasını kaldırır. Her açılışta kapalı (yalnız Lens).
  const SILGI = 'x:sil';
  let suDa = false;
  const lensMod = (shift, ctrl) => (ctrl ? 'bitisik' : shift ? 'yuz' : 'malzeme');
  function boyaGonder(ray, kaynak, shift, ctrl) {
    if (kaynak.sil) { send({ t: 'mat_uygula', ray, mod: lensMod(shift, ctrl), lens: true, sil: true }); return; }
    if (suDa) send({ t: 'mat_uygula', ray, mod: ctrl ? 'bitisik' : shift ? 'grup' : 'tek', ...kaynak });
    else send({ t: 'mat_uygula', ray, mod: lensMod(shift, ctrl), lens: true, ...kaynak });
  }
  // Panelin alt sırasındaki Silgi: Malzeme/Cephe'de Lens kaplamasını, Nesne/Aydınlatma'da yalnız Lens'teki
  // nesneyi kaldırır.
  function lensDugmeleri(durum) {
    const nesneIcin = durum === ns;
    const sil = document.createElement('button');
    sil.className = 'kp-kat kp-silgi' + (durum.firca === SILGI ? ' on' : '');
    sil.dataset.tip = nesneIcin ? 'Silgi: tıkladığın Lens nesnesini kaldır (yalnız Lens\'tekiler)' : 'Silgi: Lens kaplamasını kaldır (SketchUp\'taki görünür)';
    sil.setAttribute('aria-label', 'Silgi');
    sil.innerHTML = '<svg class="i"><use href="#i-km-silgi"/></svg>';
    sil.addEventListener('click', () => {
      durum.pipet = false;
      durum.firca = durum.firca === SILGI ? null : SILGI;
      if (nesneIcin && durum.firca) { ns.sec = null; ay.sec = null; nesne?.yer.sec(null); }
      paneliDoldur();
      boyaImleci();
    });
    return [sil];
  }
  // Kütüphane şeridinin altı (1.2.3): bütün paneller için ortak "SketchUp'a da uygula" ve "SketchUp'a gönder".
  const suDugme = document.createElement('button');
  const gonderDugme = document.createElement('button');
  function suGuncelle() {
    suDugme.classList.toggle('on', suDa);
    suDugme.setAttribute('aria-pressed', String(suDa));
    suDugme.dataset.tip = suDa ? 'SketchUp\'a da uygula: açık, yaptıkların SketchUp çizimine de gider' : 'SketchUp\'a da uygula: kapalı, yaptıkların yalnız Lens\'te durur';
  }
  // Lens'teki kaplamaları ve nesneleri SketchUp'a geçir (1.2.2-1.2.3). Cephe desenlerini ve nesnelerin
  // üçgenlerini SketchUp üretemez: buradan gider.
  function kaplamaGonder() {
    const desenler = {}, tanimlar = {};
    for (const id of nesne?.lens?.kimlikler() || []) { const t = nesne.yer.tanim(id); if (t) tanimlar[id] = t; }
    for (const m of malzeme?.kaplamalar?.() || []) {
      const oge = uretilenCephe(m.uret.id);
      if (oge) desenler[m.id] = uretBilgisi(oge, { derz: m.uret.derz ?? oge.derz, olcek: m.uret.olcek });
    }
    send({ t: 'kaplama_gonder', desenler, tanimlar });
  }

  dugme.innerHTML = '<svg class="i"><use href="#i-k-kutuphane"/></svg>';
  const btn = {};
  for (const b of BOLUMLER) {
    const e = document.createElement('button');
    e.className = 'rb';
    e.dataset.k = b.k;
    e.setAttribute('aria-label', b.ad);
    e.dataset.tip = b.ad;
    e.setAttribute('aria-pressed', 'false');
    e.innerHTML = `<svg class="i"><use href="#${b.ikon}"/></svg>`;
    e.addEventListener('click', () => bolumAc(bolum === b.k ? null : b.k));
    // Çevre düğmesine çift tık: çevreyi göster / gizle (iki tık paneli açıp kapattığı için panel durumu aynı kalır).
    if (b.k === 'cevre') e.addEventListener('dblclick', () => cevreGozDegistir());
    serit.appendChild(e);
    btn[b.k] = e;
  }
  {
    const ayr = document.createElement('span');
    ayr.className = 'ks-ayrac';
    suDugme.className = 'rb kp-su';
    suDugme.setAttribute('aria-label', 'SketchUp\'a da uygula');
    suDugme.innerHTML = '<svg class="i"><use href="#i-km-su"/></svg>';
    suDugme.addEventListener('click', () => { suDa = !suDa; suGuncelle(); flash(suDa ? 'Yaptıkların SketchUp çizimine de gider.' : 'Yaptıkların yalnız Lens\'te durur.', 5000); });
    gonderDugme.className = 'rb kp-gonder';
    gonderDugme.setAttribute('aria-label', 'SketchUp\'a gönder');
    gonderDugme.dataset.tip = 'SketchUp\'a gönder: Lens\'teki bütün kaplamalar ve nesneler SketchUp çizimine geçer (Ctrl+Z geri alır)';
    gonderDugme.innerHTML = '<svg class="i"><use href="#i-km-gonder"/></svg>';
    gonderDugme.addEventListener('click', kaplamaGonder);
    suGuncelle();
    serit.append(ayr, suDugme, gonderDugme);
  }

  function sayi(b) {
    return katalog.ogeler.filter((o) => b.turler.includes(o.tur)).length;
  }
  const uretilen = () => (nesne ? nesne.katalog() : []);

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
    alt.append(pipet, ...lensDugmeleri(mz), eParlak, eOlcek);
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
    const b = malzemeAcik(), c = acik && bolum === 'cephe';
    document.body.classList.toggle('kp-boya', (b && !!mz.firca) || (c && (!!cp.firca || cp.katman === 'mantolama' || cp.katman === 'bolme')));
    document.body.classList.toggle('kp-pipet', (b && mz.pipet) || (c && cp.pipet) || nesneSilgi());
    document.body.classList.toggle('kp-yer', !!nesne?.yer.aktif);
  }
  const malzemeAcik = () => acik && bolum === 'malzeme';
  const nesneSilgi = () => acik && (bolum === 'nesne' || bolum === 'aydinlatma') && ns.firca === SILGI;

  // ---------------------------------------------------------------- ortak parçalar (Nesne, Aydınlatma, Cephe)
  function dugmeYap(cls, tip, ikon, on, tik, ek = '') {
    const b = document.createElement('button');
    b.className = cls + (on ? ' on' : '');
    b.dataset.tip = tip;
    b.setAttribute('aria-label', tip);
    b.innerHTML = `<svg class="i"><use href="#${ikon}"/></svg>${ek}`;
    if (tik) b.addEventListener('click', tik);
    return b;
  }
  function ustSira(kategoriler, aktif, sec, yazi) {
    const ust = document.createElement('div');
    ust.className = 'kp-ust';
    for (const k of kategoriler) {
      const ek = k.no ? `<i>${k.no}</i>` : '';
      const b = dugmeYap('kp-kat' + (k.no ? ' kp-katman' : ''), k.no ? `${k.no} · ${k.ad}` : k.ad, k.ikon, k.k === aktif, () => sec(k.k), ek);
      b.dataset.k = k.k;
      ust.appendChild(b);
    }
    const sag = document.createElement('span');
    sag.className = 'kp-sayi';
    sag.textContent = yazi;
    ust.appendChild(sag);
    return ust;
  }
  function notKarti(yazi) {
    const d = document.createElement('div');
    d.className = 'kp-not';
    d.textContent = yazi;
    return d;
  }
  // Üretilen nesnenin kart resmi görüntüleyicide çizilir (sırayla, kare başına bir tane).
  function nesneKarti(o, on) {
    const b = kart({ anahtar: `n:${o.id}`, ad: o.ad, alt: o.boy ? `${sayiTr(o.boy, o.boy < 2 ? 2 : 0)} m` : '', on });
    b.classList.add('kp-uret');
    if (o.takim) b.insertAdjacentHTML('beforeend', '<span class="kp-arti">+</span>');
    const ornek = o.takim ? `nesne/lens/${o.ornek}` : o.id;
    nesne?.resim(ornek).then((url) => {
      if (!url || !b.isConnected) return;
      const img = document.createElement('img');
      img.alt = ''; img.draggable = false; img.src = url;
      b.prepend(img);
    });
    surukleBagla(b, o);
    return b;
  }
  // Sürükle-bırak (Özcan 05.12): kartı tutup görüntüye bırakmak tıklayıp yerleştirmekle aynı.
  function surukleBagla(b, o) {
    b.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      const x0 = e.clientX, y0 = e.clientY;
      let surukluyor = false;
      const hareket = (ev) => {
        if (!surukluyor && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) { surukluyor = true; nesneSec(o, true); }
        if (surukluyor) nesne.yer.hareket(ev.clientX, ev.clientY);
      };
      const bitti = (ev) => {
        window.removeEventListener('pointermove', hareket, true);
        window.removeEventListener('pointerup', bitti, true);
        if (!surukluyor) return;
        const el = document.elementFromPoint(ev.clientX, ev.clientY);
        if (el && el.id === 'view') nesne.yer.tikla(ev.clientX, ev.clientY);
      };
      window.addEventListener('pointermove', hareket, true);
      window.addEventListener('pointerup', bitti, true);
    });
  }
  function nesneSec(o, zorla = false) {
    ns.firca = null; // Silgi kapanır
    const isik = o.tur === 'isik';
    const st = isik ? ay : ns;
    st.sec = !zorla && st.sec === o.id ? null : o.id;
    if (!st.sec) nesne.yer.sec(null);
    else {
      const montaj = isik ? (/dis-aplik/.test(o.id) ? 'duvar' : /bahce/.test(o.id) ? null : 'tavan') : null;
      nesne.yer.sec({ ...o, montaj }, { kip: isik ? 'tek' : ns.kip, isik: isik ? isikAyari(o) : null });
    }
    paneliDoldur();
    boyaImleci();
  }
  function isikAyari(o) {
    const tip = o.isik?.tip || 'nokta';
    return { tip, k: ay.k, guc: ay.guc, ...(tip === 'spot' ? { aci: ay.aci } : {}) };
  }

  // ---------------------------------------------------------------- Nesne paneli
  function nesnePaneli() {
    panel.classList.add('kp-malzeme');
    const kat = NESNE_KATEGORI.find((k) => k.k === ns.kat) || NESNE_KATEGORI[0];
    const ogeler = [...uretilen().filter((o) => o.tur === 'nesne' && o.kategori === kat.k && !o.takim_uyesi), ...nesne.takimlar.filter((t) => t.kategori === kat.k)];
    const ust = ustSira(NESNE_KATEGORI, ns.kat, (k) => { ns.kat = k; paneliDoldur(); }, `${kat.ad} · ${ogeler.length}`);
    const izgara = document.createElement('div');
    izgara.className = 'kp-izgara';
    for (const o of ogeler) izgara.appendChild(nesneKarti(o, ns.sec === o.id));
    izgara.addEventListener('click', (e) => {
      const k = e.target.closest('.kp-kart');
      if (!k) return;
      const o = ogeler.find((x) => `n:${x.id}` === k.dataset.a);
      if (o) nesneSec(o);
    });
    const alt = document.createElement('div');
    alt.className = 'kp-alt';
    const takimSecili = ogeler.find((o) => o.id === ns.sec)?.takim;
    const kipAl = takimSecili ? ogeler.find((o) => o.id === ns.sec).kip : ns.kip;
    for (const [k, ad, ikon] of [['tek', 'Tek tek', 'i-ky-tek'], ['cizgi', 'Çizgi boyunca', 'i-ky-cizgi'], ['alan', 'Alan doldur', 'i-ky-alan']]) {
      const b = dugmeYap('kp-kat', ad, ikon, kipAl === k, () => { if (takimSecili) return; ns.kip = k; nesne.yer.kip = k; paneliDoldur(); });
      if (takimSecili && kipAl !== k) b.style.opacity = '.25';
      alt.appendChild(b);
    }
    const ayr = document.createElement('span');
    ayr.className = 'kp-ayrac';
    alt.appendChild(ayr);
    const mv = MEVSIM.find((m) => m[0] === ns.mevsim) || MEVSIM[0];
    const mb = dugmeYap('kp-kat kp-mevsim', 'Mevsim: bütün ağaçlar', 'i-ky-mevsim', ns.mevsim !== 'yaz', () => {
      const i = MEVSIM.findIndex((m) => m[0] === ns.mevsim);
      ns.mevsim = MEVSIM[(i + 1) % MEVSIM.length][0];
      send({ t: 'mevsim', v: ns.mevsim });
      paneliDoldur();
    }, `<span>${mv[1]}</span>`);
    alt.appendChild(mb);
    alt.append(...lensDugmeleri(ns));
    const ip = document.createElement('span');
    ip.className = 'kp-ipucu';
    const d = nesne.yer.durum;
    ip.innerHTML = !ns.sec ? 'Karta tıkla ya da sürükle' : takimSecili && nesne.yer.oge?.artir ? 'Sağ tık +1 · Shift −1<br>R döndür · Esc bitir' : d.kip === 'tek' ? 'Tıkla yerleştir<br>R döndür · Esc bitir' : 'Tekerlek aralık · R döndür<br>Sağ tık yerleştir · Esc bitir';
    alt.appendChild(ip);
    panel.replaceChildren(ust, izgara, alt);
  }

  // ---------------------------------------------------------------- Aydınlatma paneli
  let fGuc = null, fAci = null, fPencere = null;
  function isikPaneli() {
    panel.classList.add('kp-malzeme');
    const kat = ISIK_KATEGORI.find((k) => k.k === ay.kat) || ISIK_KATEGORI[0];
    const ogeler = uretilen().filter((o) => o.tur === 'isik' && o.kategori === kat.k);
    const ust = ustSira(ISIK_KATEGORI, ay.kat, (k) => { ay.kat = k; paneliDoldur(); }, `${kat.ad} · ${ogeler.length}`);
    const izgara = document.createElement('div');
    izgara.className = 'kp-izgara';
    izgara.style.maxHeight = 'var(--kart)';
    for (const o of ogeler) izgara.appendChild(nesneKarti(o, ay.sec === o.id));
    if (!ogeler.length) izgara.appendChild(notKarti('Bu türde armatür yok.'));
    izgara.addEventListener('click', (e) => {
      const k = e.target.closest('.kp-kart');
      const o = k && ogeler.find((x) => `n:${x.id}` === k.dataset.a);
      if (o) nesneSec(o);
    });
    const kel = document.createElement('div');
    kel.className = 'kp-kelvin';
    for (const [k, ad] of KELVIN) {
      const b = document.createElement('button');
      b.className = ay.k === k ? 'on' : '';
      b.style.background = kelvinCss(k);
      b.dataset.tip = `${k} K · ${ad}`;
      b.innerHTML = `${k}K<small>${ad}</small>`;
      b.addEventListener('click', () => { ay.k = k; isikGuncelle(); paneliDoldur(); });
      kel.appendChild(b);
    }
    const orta = document.createElement('div');
    orta.className = 'kp-alt';
    const eGuc = document.createElement('div');
    eGuc.className = 'fill';
    Object.assign(eGuc.dataset, { min: 0.1, max: 3, step: 0.05 });
    const eAci = document.createElement('div');
    eAci.className = 'fill' + (kat.k === 'spot' ? '' : ' kapali');
    Object.assign(eAci.dataset, { min: 10, max: 120, step: 1 });
    orta.append(eGuc, eAci);
    const alt = document.createElement('div');
    alt.className = 'kp-alt';
    const ay1 = dugmeYap('kp-kat', 'Gece görünümü: saati geceye al', 'i-ka-gece', false, () => nesne?.geceyeAl());
    const ePen = document.createElement('div');
    ePen.className = 'fill';
    Object.assign(ePen.dataset, { min: 0, max: 1, step: 0.01 });
    alt.append(ay1, ...lensDugmeleri(ns), ePen);
    panel.replaceChildren(ust, izgara, kel, orta, alt);
    fGuc = makeFill(eGuc, { label: 'Güç', get: () => ay.guc, set: (v) => { ay.guc = v; isikGuncelle(); fGuc?.render(); }, def: () => 1, fmt: (v) => `%${Math.round(v * 100)}`,
      parse: (t) => Number(String(t).replace(',', '.').replace(/[^\d.]/g, '')) / 100 });
    fAci = makeFill(eAci, { label: 'Işın', get: () => ay.aci, set: (v) => { ay.aci = v; isikGuncelle(); fAci?.render(); }, def: () => 40, fmt: (v) => `${Math.round(v)}°` });
    fPencere = makeFill(ePen, { label: 'Gece pencere ışıkları', get: () => nesne?.pencere ?? 0.35, set: (v) => { if (nesne) nesne.pencere = v; fPencere?.render(); }, def: () => 0.35, fmt: (v) => `%${Math.round(v * 100)}`,
      parse: (t) => Number(String(t).replace(',', '.').replace(/[^\d.]/g, '')) / 100 });
  }
  function isikGuncelle() {
    const o = ay.sec && uretilen().find((x) => x.id === ay.sec);
    if (o) nesne.yer.isik = isikAyari(o);
  }

  // ---------------------------------------------------------------- Cephe kaplama paneli
  const cepheKatalog = () => katalog.ogeler.filter((o) => o.tur === 'malzeme');
  function cepheOgeleri() {
    if (cp.katman === 'siva') return [...SIVA_RENK, ...cepheKatalog().filter((o) => o.kategori === 'siva')];
    if (cp.katman === 'kaplama') return [...cepheKatalog().filter((o) => o.kategori === 'tas' || o.kategori === 'seramik'), ...KAPLAMA_URET];
    return [];
  }
  const uretilenCephe = (id) => [...SIVA_RENK, ...KAPLAMA_URET].find((o) => o.id === id);
  let fDerz = null, fCOlcek = null;
  function cepheHedef() {
    const m = cp.hedef && modelMalz(cp.hedef);
    if (!m) return null;
    return { m, u: m.lib && uretilenCephe(m.lib), l: m.lib && libOge(m.lib) };
  }
  function cephePaneli() {
    panel.classList.add('kp-malzeme');
    const kat = CEPHE_KATMAN.find((k) => k.k === cp.katman);
    const ogeler = cepheOgeleri();
    const ust = ustSira(CEPHE_KATMAN, cp.katman, (k) => { cp.katman = k; cp.firca = null; cp.bol = null; paneliDoldur(); }, `${kat.no} · ${kat.ad}`);
    const izgara = document.createElement('div');
    izgara.className = 'kp-izgara';
    if (cp.katman === 'mantolama') izgara.appendChild(notKarti('Duvara tıkla: yüz 5 cm dışarı kalınlaşır, pencere dönüşleri 1 cm. Shift ile aynı düzlemdeki bütün yüzler. Ctrl+Z geri alır.'));
    else if (cp.katman === 'bolme') izgara.appendChild(notKarti(cp.bol ? 'İkinci noktaya tıkla: yüz bu çizgiyle bölünür.' : 'Yüzde iki noktaya tıkla: sıvayı renklere ayırmak için yüz çizgiyle bölünür. Yataya ya da düşeye yakın çizgi düzeltilir.'));
    for (const o of ogeler) {
      const uret = !!uretilenCephe(o.id);
      const resim = uret ? [cepheOnizleme(o)].filter(Boolean) : libResim(o);
      izgara.appendChild(kart({ anahtar: `${uret ? 'u' : 'l'}:${o.id}`, ad: o.ad, alt: o.panel ? `${Math.round(o.panel[0] * 100)}×${Math.round(o.panel[1] * 100)}` : '', resimler: resim, renk: o.renk, on: cp.firca === `${uret ? 'u' : 'l'}:${o.id}` }));
    }
    izgara.addEventListener('click', (e) => {
      const k = e.target.closest('.kp-kart');
      if (!k) return;
      cp.pipet = false;
      cp.firca = cp.firca === k.dataset.a ? null : k.dataset.a;
      paneliDoldur();
    });
    const alt = document.createElement('div');
    alt.className = 'kp-alt';
    const pip = dugmeYap('kp-kat kp-pipet', 'Pipet: yüzeyden kaplama al', 'i-km-pipet', cp.pipet, () => { cp.pipet = !cp.pipet; if (cp.pipet) cp.firca = null; paneliDoldur(); });
    const eDerz = document.createElement('div');
    const eOl = document.createElement('div');
    const h = cepheHedef();
    eDerz.className = 'fill' + (h?.u && !h.u.duz ? '' : ' kapali');
    Object.assign(eDerz.dataset, { min: 0, max: 30, step: 1 });
    eOl.className = 'fill' + (h && (h.u ? !h.u.duz : h.m.tex) ? '' : ' kapali');
    Object.assign(eOl.dataset, { min: 0.1, max: 5, step: 0.05 });
    alt.append(pip, ...lensDugmeleri(cp), eDerz, eOl);
    panel.replaceChildren(ust, izgara, alt);
    fDerz = makeFill(eDerz, { label: 'Derz', get: () => { const x = cepheHedef(); return x?.u ? (cp.derzler[x.m.id] ?? x.u.derz) : 6; },
      set: (v) => { const x = cepheHedef(); if (!x?.u) return; cp.derzler[x.m.id] = v; desenYaz(x); fDerz?.render(); }, def: () => cepheHedef()?.u?.derz ?? 6, fmt: (v) => (cepheHedef()?.u ? `${Math.round(v)} mm` : '–') });
    fCOlcek = makeFill(eOl, { label: 'Ölçek', get: () => { const x = cepheHedef(); return x ? (x.m.tw || x.u?.panel?.[0] || 1) : 1; },
      set: (v) => { const x = cepheHedef(); if (!x) return; if (x.u) { cp.olcek = v; desenYaz(x, v); malzeme.onizle(x.m.id, { olcek: v }); } else ayarYaz(x.m.id, { olcek: +v.toFixed(2) }); fCOlcek?.render(); },
      def: () => { const x = cepheHedef(); return x?.u?.panel?.[0] || 1; },
      fmt: (v) => { const x = cepheHedef(); if (!x) return '–'; if (x.u?.panel) return `${Math.round(v * 100)}×${Math.round(v * x.u.panel[1] / x.u.panel[0] * 100)}`; return `${sayiTr(v, 2)} m`; },
      parse: (t) => Number(String(t).replace(',', '.').replace(/[^\d.]/g, '')) });
  }
  let desenZaman = 0;
  function desenYaz(x, olcek) {
    clearTimeout(desenZaman);
    desenZaman = setTimeout(() => {
      const ol = olcek ?? x.m.tw ?? x.u.panel[0];
      const b = uretBilgisi(x.u, { derz: cp.derzler[x.m.id] ?? x.u.derz, olcek: ol });
      send({ t: 'cephe_derz', mat: x.m.id, png: b.png, w: b.w, h: b.h, derz: b.derz });
    }, 400);
  }
  // Çevre binası boyandı (1.3.3): Shift bütün çevre binalarına uygular; ilk kez kısa bilgi.
  let cevreBoyaBilgi = false;
  function cevreBoyandi(f, shift) {
    kullanimiGoster();
    if (f === SILGI) flash(shift ? 'Çevre binalarının boyası kaldırıldı.' : 'Çevre binasının boyası kaldırıldı.', 5000);
    else if (shift) flash('Bütün çevre binaları boyandı. Ctrl+Z geri alır.', 5000);
    else if (!cevreBoyaBilgi) { cevreBoyaBilgi = true; flash('Çevre binası boyandı. Shift ile tıklarsan bütün çevre binaları boyanır.', 5000); }
  }
  function cepheTikla(x, y, shift) {
    const ray = malzeme.isin(x, y);
    if (cp.pipet) { send({ t: 'mat_pipet', ray }); return; }
    if (cp.katman === 'mantolama') { send({ t: 'cephe_mantola', ray, mod: shift ? 'grup' : 'tek' }); return; }
    if (cp.katman === 'bolme') {
      if (!cp.bol) { cp.bol = ray; paneliDoldur(); return; }
      send({ t: 'cephe_bol', ray1: cp.bol, ray2: ray });
      cp.bol = null;
      paneliDoldur();
      return;
    }
    if (!cp.firca) return;
    if (cevre?.boyaTikla?.(x, y, cp.firca === SILGI ? null : cp.firca, shift)) { cevreBoyandi(cp.firca, shift); return; }
    if (cp.firca === SILGI) { boyaGonder(ray, { sil: true }, shift, false); return; }
    const [tur, id] = [cp.firca.slice(0, 1), cp.firca.slice(2)];
    boyaGonder(ray, tur === 'l' ? { lib: id } : { uret: uretBilgisi(uretilenCephe(id)) }, shift, false);
  }

  // ---------------------------------------------------------------- Çevre paneli
  // Çevre (1.3.0, Özcan 09.12, OpenStreetMap): konum (SketchUp'ın coğrafi konumu ya da yapıştırılan koordinat /
  // Google Haritalar bağlantısı), alan (250 m, 500 m, 1 km), katmanlar (bina, yol, yeşil/su), İndir, Sil,
  // SketchUp'a gönder. Çevre yalnız Lens'te durur.
  const cv = { metin: null, r: 500, rElle: false, mesgul: false, adim: 1 };
  const CEVRE_ADIM = [0.1, 1, 10];
  const CEVRE_ADIM_AD = ['10 cm', '1 m', '10 m'];
  // [anahtar, ad, ikon, dönüş (derece), [sağ, ileri, yukarı]]
  const CEVRE_OKLAR = [
    ['sol', 'Sola kaydır', 'i-kv-ok', 180, [-1, 0, 0]], ['sag', 'Sağa kaydır', 'i-kv-ok', 0, [1, 0, 0]],
    ['ileri', 'İleri kaydır (ekranın içine)', 'i-kv-ok', -90, [0, 1, 0]], ['geri', 'Geri kaydır', 'i-kv-ok', 90, [0, -1, 0]],
    ['yukari', 'Yukarı taşı', 'i-kv-kat', 0, [0, 0, 1]], ['asagi', 'Aşağı taşı', 'i-kv-kat', 180, [0, 0, -1]],
  ];
  const ayniKonum = (a, b) => a && b && Math.abs(a.lat - b.lat) < 2e-6 && Math.abs(a.lon - b.lon) < 2e-6;
  const konumYazi = (k) => `${k.lat.toFixed(6)}, ${k.lon.toFixed(6)}`;
  const alanAdi = (r) => (r >= 1000 ? `${sayiTr(r / 1000)} km` : `${r} m`);
  function cevreDurumu() {
    if (cv.mesgul) return 'OpenStreetMap\'ten indiriliyor…';
    const o = cevre?.ozet;
    if (!o) return 'Yollar, kaldırımlar, yeşil alanlar ve binalar';
    const g = cevre.gizli;
    const v = cevre.veri;
    const kay = v.oz ? ` · yükseklik ${v.oz > 0 ? '+' : '−'}${sayiTr(Math.abs(v.oz), 2)} m` : '';
    return `${o.bina} bina · ${sayiTr(o.km)} km yol · ${alanAdi(v.r * 2)} alan${g ? ` · modelin yerindeki ${g} bina gizli` : ''}${kay}`;
  }
  function cevrePaneli() {
    panel.classList.add('kp-cevre');
    const v = cevre.veri, su = cevre.suKonum();
    if (cv.metin === null) cv.metin = v ? konumYazi(v) : su ? konumYazi(su) : '';
    if (v && !cv.rElle) cv.r = v.r;
    const bas = document.createElement('div');
    bas.className = 'kp-bas';
    bas.innerHTML = `<svg class="i"><use href="#i-k-cevre"/></svg><div><b>Çevre</b><small class="kp-cdurum"></small></div>`;
    bas.querySelector('small').textContent = cevreDurumu();
    // Göz (Özcan 09.12): çevreyi tek tıkla gösterir / gizler.
    const goz = document.createElement('button');
    const gorunur = cevre.gorunur();
    goz.className = 'kp-kat kp-cgoz' + (v ? '' : ' kapali') + (gorunur ? '' : ' gizli');
    goz.dataset.tip = gorunur ? 'Çevreyi gizle (Çevre düğmesine çift tık da)' : 'Çevreyi göster';
    goz.setAttribute('aria-label', gorunur ? 'Çevreyi gizle' : 'Çevreyi göster');
    goz.setAttribute('aria-pressed', String(!gorunur));
    goz.innerHTML = `<svg class="i"><use href="#${gorunur ? 'i-kv-goz' : 'i-kv-goz-kapali'}"/></svg>`;
    goz.addEventListener('click', () => cevreGozDegistir());
    bas.appendChild(goz);

    const konum = document.createElement('div');
    konum.className = 'kp-konum';
    const inp = document.createElement('input');
    inp.type = 'text';
    inp.spellcheck = false;
    inp.placeholder = 'Konum: 41.0422, 29.0083 ya da harita bağlantısı';
    inp.setAttribute('aria-label', 'Konum');
    inp.value = cv.metin;
    const not = document.createElement('small');
    const notYaz = () => {
      const k = konumCoz(inp.value);
      not.classList.toggle('hata', !!inp.value.trim() && !k);
      not.textContent = !inp.value.trim() ? (su ? '' : 'Google Haritalar\'da arsaya sağ tıkla, koordinatı kopyala, buraya yapıştır.')
        : !k ? 'Konum okunamadı. Örnek: 41.0422, 29.0083'
          : ayniKonum(k, su) ? 'SketchUp\'taki coğrafi konum: model orijini bu noktada.' : 'Modelin ortası bu noktaya oturur.';
    };
    inp.addEventListener('input', () => { cv.metin = inp.value; notYaz(); });
    inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') cevreIndir(); if (e.key === 'Escape') inp.blur(); });
    notYaz();
    konum.append(inp, not);

    const alan = document.createElement('div');
    alan.className = 'kp-ust kp-csec';
    for (const r of YARICAPLAR) {
      const b = document.createElement('button');
      // Varsayılan (1 km) seçiliyken renksiz, başka alan seçilince turuncu (genel kural).
      b.className = 'kp-sec' + (cv.r === r ? (r === 500 ? ' secili' : ' on') : '');
      b.dataset.r = r;
      b.textContent = alanAdi(r * 2);
      b.dataset.tip = `${alanAdi(r * 2)} × ${alanAdi(r * 2)} çevre`;
      b.addEventListener('click', () => { cv.r = r; cv.rElle = true; paneliDoldur(); });
      alan.appendChild(b);
    }
    const ayr = document.createElement('span');
    ayr.className = 'kp-ayrac';
    alan.appendChild(ayr);
    const kat = cevre.katmanlar;
    for (const k of CEVRE_KATMAN) {
      const b = document.createElement('button');
      b.className = 'kp-kat kp-ckat' + (kat[k.k] ? ' acik' : ' gizli');
      b.dataset.k = k.k;
      b.dataset.tip = `${k.ad}: ${kat[k.k] ? 'görünür' : 'gizli'}`;
      b.setAttribute('aria-label', k.ad);
      b.setAttribute('aria-pressed', String(!!kat[k.k]));
      b.innerHTML = `<svg class="i"><use href="#${k.ikon}"/></svg>`;
      b.addEventListener('click', () => { cevre.katman(k.k, !cevre.katmanlar[k.k]); paneliDoldur(); });
      alan.appendChild(b);
    }

    // Kaydırma (Özcan 09.12 "dört yönde ve düşeyde hareket"): oklar ekrana göre, ayrı tuşlar yukarı/aşağı.
    const kay = document.createElement('div');
    kay.className = 'kp-ust kp-ckaydir' + (v ? '' : ' kapali');
    const adim = document.createElement('button');
    adim.className = 'kp-sec kp-cadim';
    adim.textContent = CEVRE_ADIM_AD[cv.adim];
    adim.dataset.tip = 'Kaydırma adımı (tıkla: 10 cm / 1 m / 10 m)';
    adim.addEventListener('click', () => { cv.adim = (cv.adim + 1) % CEVRE_ADIM.length; paneliDoldur(); });
    kay.appendChild(adim);
    for (const [k, ad, ikon, don, yon] of CEVRE_OKLAR) {
      const b = document.createElement('button');
      b.className = 'kp-kat kp-cok';
      b.dataset.k = k;
      b.dataset.tip = `${ad} (klavye: ${k === 'yukari' ? 'Page Up' : k === 'asagi' ? 'Page Down' : 'ok tuşları'})`;
      b.setAttribute('aria-label', ad);
      b.innerHTML = `<svg class="i" style="transform: rotate(${don}deg)"><use href="#${ikon}"/></svg>`;
      b.addEventListener('click', () => cevreKaydir(...yon));
      if (k === 'ileri' || k === 'yukari') { const a = document.createElement('span'); a.className = 'kp-ayrac'; kay.appendChild(a); }
      kay.appendChild(b);
    }

    // Bina görünümü (1.3.3, Özcan 10.12 "diğer binalara görsel"): Cephe (varsayılan, pencereli) ya da Kütle (beyaz).
    // Boya: Malzeme panelinde fırça seç, çevre binasına tıkla (Shift: bütün çevre binaları).
    const gor = document.createElement('div');
    gor.className = 'kp-ust kp-cgor' + (v ? '' : ' kapali');
    const simdi = cevre.gorunum();
    for (const [k, ad, tip] of [['cephe', 'Cephe', 'Pencereli cephe: kat yüksekliğine göre pencere sıraları, açık renkler'], ['kutle', 'Kütle', 'Sade beyaz kütle']]) {
      const b = document.createElement('button');
      b.className = 'kp-sec' + (simdi === k ? (k === 'cephe' ? ' secili' : ' on') : '');
      b.dataset.g = k;
      b.textContent = ad;
      b.dataset.tip = tip;
      b.addEventListener('click', () => { if (cevre.veri) { cevre.gorunum(k); paneliDoldur(); } });
      gor.appendChild(b);
    }
    const gay = document.createElement('span');
    gay.className = 'kp-ayrac';
    const boya = document.createElement('button');
    boya.className = 'kp-kat kp-cboya' + (cevre.boyali ? ' on' : '');
    boya.dataset.tip = 'Binayı boya: Malzeme panelinde fırça seç, çevre binasına tıkla (Shift: hepsi, Silgi: boyayı kaldırır)';
    boya.setAttribute('aria-label', 'Çevre binasını boya');
    boya.innerHTML = '<svg class="i"><use href="#i-k-malzeme"/></svg>';
    boya.addEventListener('click', () => bolumAc('malzeme'));
    gor.append(gay, boya);

    const alt = document.createElement('div');
    alt.className = 'kp-alt';
    const indir = document.createElement('button');
    indir.className = 'kp-sec kp-indir' + (cv.mesgul ? ' mesgul' : '');
    indir.innerHTML = `<svg class="i"><use href="#i-kv-indir"/></svg><span>${cv.mesgul ? 'İndiriliyor…' : v ? 'Yeniden indir' : 'İndir'}</span>`;
    indir.dataset.tip = 'OpenStreetMap\'ten bu konumun çevresini indir';
    indir.addEventListener('click', cevreIndir);
    const sil = document.createElement('button');
    sil.className = 'kp-kat kp-csil' + (v ? '' : ' kapali');
    sil.dataset.tip = 'Çevreyi kaldır (Ctrl+Z geri getirir)';
    sil.setAttribute('aria-label', 'Çevreyi kaldır');
    sil.innerHTML = '<svg class="i"><use href="#i-kv-sil"/></svg>';
    sil.addEventListener('click', () => { if (cevre.veri) cevre.sil(); });
    const gonder = document.createElement('button');
    gonder.className = 'kp-kat kp-cgonder' + (v ? '' : ' kapali');
    gonder.dataset.tip = 'SketchUp\'a gönder: görünen çevre katmanları SketchUp çizimine grup olarak geçer (Ctrl+Z geri alır)';
    gonder.setAttribute('aria-label', 'Çevreyi SketchUp\'a gönder');
    gonder.innerHTML = '<svg class="i"><use href="#i-km-gonder"/></svg>';
    gonder.addEventListener('click', () => { if (cevre.veri && !cevre.gonder()) flash('Gönderilecek görünür katman yok.', 5000); });
    alt.append(indir, sil, gonder);

    const kaynak = document.createElement('small');
    kaynak.className = 'kp-kaynak';
    kaynak.textContent = '© OpenStreetMap katkıda bulunanlar (ODbL)';
    panel.replaceChildren(bas, konum, alan, gor, kay, alt, kaynak);
  }

  function cevreKaydir(sag, ileri, yukari) {
    if (!cevre?.veri) return;
    const a = CEVRE_ADIM[cv.adim];
    cevre.kaydir(sag * a, ileri * a, yukari * a);
  }
  function cevreGozDegistir() {
    if (!cevre?.veri) return;
    const v = cevre.gorunur(!cevre.gorunur());
    btn.cevre?.classList.toggle('soluk', !v);
    flash(v ? 'Çevre görünür.' : 'Çevre gizlendi. Göstermek için Çevre düğmesine çift tıkla.', 5000);
    if (bolum === 'cevre') paneliDoldur();
  }

  async function cevreIndir() {
    if (cv.mesgul || !cevre) return;
    const k = konumCoz(cv.metin);
    if (!k) { flash('Önce konumu yaz ya da yapıştır (örnek: 41.0422, 29.0083).', 5000); return; }
    cv.mesgul = true;
    if (bolum === 'cevre') paneliDoldur();
    try {
      const d = await cevre.indir(k, cv.r, ayniKonum(k, cevre.suKonum()) ? 'su' : 'elle');
      cv.metin = konumYazi(k);
      cv.rElle = false;
      if (!d.b.length && !d.y.length) flash('Bu alanda OpenStreetMap\'te bina ya da yol yok.', 5000);
    } catch (e) {
      flash(`Çevre indirilemedi (${e?.message || 'bağlantı'}). İnternet bağlantısını kontrol edip yeniden dene.`, 6000);
    } finally {
      cv.mesgul = false;
      if (bolum === 'cevre') paneliDoldur();
      kullanimiGoster();
    }
  }

  // ---------------------------------------------------------------- panel iskeleti
  function paneliDoldur() {
    const b = BOLUMLER.find((x) => x.k === bolum);
    if (!b) return;
    panel.dataset.k = b.k;
    panel.classList.remove('kp-cevre');
    if (b.k === 'cevre' && cevre) { panel.classList.remove('kp-malzeme'); cevrePaneli(); hizala(); return; }
    if (b.k === 'malzeme' && malzeme) { malzemePaneli(); hizala(); return; }
    if (b.k === 'nesne' && nesne) { nesnePaneli(); hizala(); return; }
    if (b.k === 'aydinlatma' && nesne) { isikPaneli(); hizala(); return; }
    if (b.k === 'cephe' && malzeme) { cephePaneli(); hizala(); return; }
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
    if (k !== 'cephe') { cp.firca = null; cp.pipet = false; cp.bol = null; }
    if (k !== 'nesne') ns.sec = null;
    if (k !== 'nesne' && k !== 'aydinlatma') ns.firca = null;
    if (k !== 'aydinlatma') ay.sec = null;
    if (nesne && !((k === 'nesne' && ns.sec) || (k === 'aydinlatma' && ay.sec))) nesne.yer.sec(null);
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
  // Çevre paneli açıkken oklar ve Page Up / Page Down çevreyi kaydırır (yazı kutusundayken değil).
  window.addEventListener('keydown', (e) => {
    if (!acik || bolum !== 'cevre' || !cevre?.veri || e.altKey || e.ctrlKey || e.metaKey) return;
    if (/INPUT|SELECT|TEXTAREA/.test(e.target?.tagName || '')) return;
    const yon = { ArrowLeft: [-1, 0, 0], ArrowRight: [1, 0, 0], ArrowUp: [0, 1, 0], ArrowDown: [0, -1, 0], PageUp: [0, 0, 1], PageDown: [0, 0, -1] }[e.key];
    if (!yon) return;
    e.preventDefault();
    const k = e.shiftKey ? 10 : 1; // Shift: 10 kat
    cevreKaydir(yon[0] * k, yon[1] * k, yon[2] * k);
  });
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !acik) return;
    if (malzemeAcik() && (mz.firca || mz.pipet)) { mz.firca = null; mz.pipet = false; paneliDoldur(); return; }
    if (nesneSilgi()) { ns.firca = null; paneliDoldur(); boyaImleci(); return; }
    if (nesne?.yer.aktif) {
      if (nesne.yer.tus(e)) return; // önce çizgi/alan noktaları temizlenir
      ns.sec = null; ay.sec = null; nesne.yer.sec(null); paneliDoldur(); boyaImleci(); return;
    }
    if (bolum === 'cephe' && (cp.firca || cp.pipet || cp.bol)) { cp.firca = null; cp.pipet = false; cp.bol = null; paneliDoldur(); return; }
    if (bolum) bolumAc(null); else ac(false);
  });
  window.addEventListener('resize', hizala);

  let nesneKullanildi = false;
  function kullanimiGoster(nesneVar) {
    if (nesneVar) nesneKullanildi = true;
    if (!malzeme) return;
    // Yalnız geometride gerçekten kullanılan kütüphane malzemesi ya da Lens kaplaması sayılır (Özcan 06.12 18:19
    // "ilk açılışta renkli geliyor": modelde duran ama kullanılmayan eski kütüphane malzemeleri renklendiriyordu).
    const kul = malzeme.kullanilan?.() || null;
    dugme.classList.toggle('degisti', (nesne?.lens?.sayi || 0) > 0 || !!cevre?.veri || malzeme.liste().some((m) => m.kaplama || (m.lib && (!kul || kul.has(m.id)))));
  }

  let yenileRaf = 0, kullanimRaf = 0;
  const degisenler = new Set();
  return {
    /** SketchUp'tan: katalog.json'daki öğeler. */
    katalog(msg) {
      katalog.ogeler = Array.isArray(msg.ogeler) ? msg.ogeler : [];
      katalog.kok = msg.kok || '/kutuphane/';
      katalog.hata = msg.hata || null;
      katalog.geldi = true;
      if (msg.mevsim) ns.mevsim = msg.mevsim;
      if (bolum) paneliDoldur();
    },
    get ogeler() { return katalog.ogeler; },
    /** Modelde kütüphaneden bir şey kullanıldıysa düğme kapalıyken de renkli (Özcan 05.12 23:10). */
    kullanildi(v) { dugme.classList.toggle('degisti', !!v); },
    /** Geometri ya da Lens nesneleri değişti: yalnız düğmenin rengi (panel yenilenmez, düğmeler tıklanabilir kalır). */
    kullanimDegisti() {
      if (!kullanimRaf) kullanimRaf = requestAnimationFrame(() => { kullanimRaf = 0; kullanimiGoster(); });
    },
    /** Modelin malzemeleri değişti: açıksa panel (kare başına bir kez) yenilenir; çubuk sürüklenirken bekler. */
    // id: değişen malzeme. Seçili hedef değilse panel yenilenmez (SketchUp'ta başka bir malzeme değişince
    // düğmeler elden kaçmasın); yalnız Modeldeki listesi her değişiklikte yenilenir.
    malzemelerDegisti(id) {
      if (id !== undefined) degisenler.add(id); else degisenler.add('*');
      if (yenileRaf) return;
      yenileRaf = requestAnimationFrame(() => {
        yenileRaf = 0;
        const d = new Set(degisenler);
        degisenler.clear();
        const ilgili = (h) => !!h && (d.has('*') || d.has(h));
        kullanimiGoster();
        if (panel.querySelector('.fill-edit')) return;
        if (acik && bolum === 'cephe') { if (ilgili(cp.hedef) && !fDerz?.dragging && !fCOlcek?.dragging) paneliDoldur(); return; }
        if (!malzemeAcik() || fParlak?.dragging || fOlcek?.dragging) return;
        if (mz.kat === 'model' || ilgili(mz.hedef)) paneliDoldur();
      });
    },
    /** Boyama ya da pipet kipi açık mı (görüntüdeki tıklama buraya gelir). */
    get boyaKipi() {
      if (nesne?.yer.aktif) return 'yer';
      if (nesneSilgi()) return 'nsil';
      if (acik && bolum === 'cephe' && (cp.pipet || cp.firca || cp.katman === 'mantolama' || cp.katman === 'bolme')) return 'cephe';
      return malzemeAcik() && (mz.pipet ? 'pipet' : mz.firca ? 'boya' : null);
    },
    tikla(x, y, { shift = false, ctrl = false } = {}) {
      if (nesne?.yer.aktif) { nesne.yer.tikla(x, y); if (bolum === 'nesne') paneliDoldur(); return; }
      if (nesneSilgi()) {
        const k = nesne?.sec?.(x, y);
        if (k) send({ t: 'lens_nesne_sil', anahtar: k });
        else flash('Orada yalnız Lens\'te duran nesne yok. SketchUp\'taki nesneyi SketchUp\'ta sil.', 5000);
        return;
      }
      if (malzeme && acik && bolum === 'cephe') { cepheTikla(x, y, shift); return; }
      if (!malzeme || !malzemeAcik()) return;
      const ray = malzeme.isin(x, y);
      if (mz.pipet) { send({ t: 'mat_pipet', ray }); return; }
      if (!mz.firca) return;
      const f = mz.firca;
      if (cevre?.boyaTikla?.(x, y, f === SILGI ? null : f, shift)) { cevreBoyandi(f, shift); return; }
      boyaGonder(ray, f === SILGI ? { sil: true } : f.startsWith('l:') ? { lib: f.slice(2) } : { mat: f.slice(2) }, shift, ctrl);
    },
    /** SketchUp'ın cevabı: mat_sonuc (boyandı) ya da pipet. */
    sonuc(msg) {
      if (msg.t === 'cevre_sonuc') {
        if (msg.is === 'gonder') flash(msg.ok ? (msg.n ? 'Çevre SketchUp\'a geçti ("Lens · Çevre" grubu). Ctrl+Z geri alır.' : 'Gönderilecek çevre yok.') : 'Çevre SketchUp\'a gönderilemedi.', 5000);
        else if (msg.is === 'sil') flash(msg.ok ? 'Çevre kaldırıldı. Ctrl+Z geri getirir.' : 'Çevre kaldırılamadı.', 5000);
        else if (!msg.ok) flash(msg.neden === 'buyuk' ? 'Çevre çok büyük, modele kaydedilemedi; daha küçük alan seç.' : 'Çevre modele kaydedilemedi; yalnız bu oturumda görünür.', 6000);
        return;
      }
      if (msg.t === 'nesne_sonuc') { nesne?.yer.sonuc(msg); if (msg.ok) kullanimiGoster(true); if (bolum === 'nesne') paneliDoldur(); return; }
      if (msg.t === 'lens_nesne_silindi') { if (!msg.ok) flash('Nesne silinemedi.', 5000); return; }
      if (msg.t === 'kaplama_gonder_sonuc') {
        flash(!msg.ok ? 'SketchUp\'a gönderilemedi.' : msg.n ? 'Lens kaplamaları SketchUp\'a geçti. Ctrl+Z geri alır.' : 'Lens\'te gönderilecek kaplama yok.', 5000);
        return;
      }
      if (msg.t === 'cephe_sonuc') {
        if (!msg.ok) flash({ bos: 'Orada yüzey yok.', kisa: 'Çizgi çok kısa.' }[msg.neden] || 'Cephe işlemi yapılamadı.', 5000);
        return;
      }
      if (acik && bolum === 'cephe') {
        if (msg.t === 'pipet') {
          cp.pipet = false;
          const m = msg.id && modelMalz(msg.id);
          if (m?.lib) { cp.hedef = msg.id; cp.firca = `${uretilenCephe(m.lib) ? 'u' : 'l'}:${m.lib}`; }
          else flash(msg.ok ? 'Bu yüzey kütüphaneden boyanmamış.' : 'Orada yüzey yok.', 5000);
          paneliDoldur();
          return;
        }
        if (msg.ok) { cp.hedef = msg.id; if (!msg.sessiz) paneliDoldur(); return; }
      }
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
    /** SketchUp'tan: geçerli mevsim (lib_list ya da mevsim mesajı). */
    mevsim(v) { if (v && v !== ns.mevsim) { ns.mevsim = v; if (bolum === 'nesne') paneliDoldur(); } },
    /** Çevre verisi geldi ya da değişti (indirme, geri al, başka pencere). */
    cevreDegisti() {
      kullanimiGoster();
      if (acik && bolum === 'cevre' && !cv.mesgul && !panel.contains(document.activeElement)) { cv.metin = null; paneliDoldur(); }
    },
    /** Çevre yeniden çizildi: yalnız durum yazısı ve düğme rengi. */
    cevreCizildi() {
      kullanimiGoster();
      const d = acik && bolum === 'cevre' && panel.querySelector('.kp-cdurum');
      if (d) d.textContent = cevreDurumu();
    },
    /** Yerleştirme kipi bittiğinde panel güncellensin. */
    yenile() { if (bolum) paneliDoldur(); boyaImleci(); },
    get acik() { return acik; },
    get suDa() { return suDa; },
    get bolum() { return bolum; },
    ac,
    bolumAc,
  };
}
