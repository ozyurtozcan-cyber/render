// Üst çubuk ve modüller: sabit çubuk, panel sağ altta; sol altta Sahne düğmesi,
// görünüm paneli (yeşil + sahne ekler), etkin sahne kartı ve ad listesi; sağ kenar düğmeleri.
// Önce: ruby test/demo_server.rb
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/');
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} });
  const r = {};
  // Tema düğmesi Ayarlar şeridinde (1.0.1): şerit kapalıysa önce açılır.
  const temaBas = async () => { if (await page.evaluate(() => document.getElementById('ayar-pop').classList.contains('hidden'))) await page.click('#rail-alt .rb.ayar'); await page.click('#ayar-pop > button.tema'); };
  const box = (sel) => page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); }, sel);
  const visible = () => page.evaluate(() => [...document.querySelectorAll('section.mod')].filter((s) => !s.classList.contains('hidden')).map((s) => s.id));
  r.cubuk = await box('#bar');
  // Ada: ikonların altında yazı yok, ad fare üstüne gelince ipucu olarak çıkar.
  r.ikonlar = await page.evaluate(() => [...document.querySelectorAll('#bar .tb')].map((b) => ({ yazi: b.textContent.trim(), ipucu: b.dataset.tip })));
  // Ortam düğmesi kalktı (Özcan 02.12); ipucu denetimi Görsel düğmesiyle (v1.0: Malzeme Kütüphane'ye taşındı).
  r.ortamYok = await page.evaluate(() => !document.querySelector('#bar button[data-mod="ortam"]') && !document.querySelector('#info-card #env-reset'));
  await page.hover('#b-gorsel');
  r.ipucuGorunur = await page.evaluate(() => getComputedStyle(document.querySelector('#b-gorsel'), '::after').content);
  // Tema: varsayılan koyu, açığa geçince renkler değişir ve hatırlanır.
  r.temaVarsayilan = await page.evaluate(() => document.documentElement.dataset.t);
  r.acikBaslangic = await visible();
  // Her modül sağ altta açılır, öbürleri kapanır.
  r.paneller = {};
  // Paneller sağ kenar düğme sütununun soluna açılır (0.4.59).
  for (const m of []) {
    await page.click(`button[data-mod="${m}"]`);
    const b = await box(`#mod-${m}`);
    const k = await box('#corner');
    const s = await box('#rail');
    r.paneller[m] = { acik: await visible(), sagAlt: b[2] <= s[0] - 8 && b[3] === 704 && Math.abs((k[0] + k[2]) / 2 - 640) <= 1 && k[3] === 704 };
  }
  // Sağ kenar: Lens grupları düğmesi yok; en üstte tema tuşu + 12 yalnız ikonlu açma/kapama, FPS hapının üstünde.
  // Açılışta il İstanbul, modelde başka il kayıtlı olsa da (Özcan 04.12 04:20).
  r.ilIstanbul = await page.evaluate(() => window.lens.env.settings.city === 'İstanbul' && document.getElementById('e-city').value === 'İstanbul');
  r.sagKenar = await page.evaluate(() => {
    const rail = document.getElementById('rail').getBoundingClientRect(), k = document.getElementById('corner').getBoundingClientRect();
    const bs = [...document.querySelectorAll('#rail .rb:not(.pm):not(.saat):not(.hava)')], pm = [...document.querySelectorAll('#rail .rb.pm')].map((b) => b.dataset.mod);
    return { grupDugmesiYok: !document.querySelector('[data-mod="gruplar"]'), ayarDisliYok: !document.querySelector('[data-mod="ayarlar"]'), panelDugmeleri: pm.join() === '', oniki: bs.length === 2, temaSagUstte: !document.getElementById('b-tema') && ['Koyu', 'Açık', 'Cam', 'Pafta', 'Kâğıt'].includes(document.querySelector('#ayar-pop > button.tema').getAttribute('aria-label')) /* 1.0.1: tema Ayarlar şeridinde */, kameraBolumuYok: getComputedStyle(document.getElementById('controls')).display === 'none', yaziYok: bs.every((b) => b.textContent.trim() === ''),
      sagda: Math.round(rail.right) === 1264, hapOrtada: Math.abs((k.left + k.right) / 2 - 640) <= 1 && Math.abs((rail.top + rail.bottom) / 2 - 360) <= 1 /* sütun sağ kenarda ortada, Ayarlar ayrı kapta altta (Özcan 03.12 14:22-14:23) */ && (() => { const a = document.getElementById('rail-alt').getBoundingClientRect(); return Math.round(a.bottom) === 704 && Math.round(a.right) === 1264 && a.top - rail.bottom >= 4 && document.querySelectorAll('#rail-alt .rb').length === 1; })(), adlar: bs.every((b) => b.getAttribute('aria-label')) };
  });
  r.ikinciBasinKapanir = (await visible()).length === 0;
  // Görüntü: Hızlı/Dengeli/Keskin + Renkler; çözünürlük yalnız kipten gelir (Hızlı %75), ayrı çözünürlük ayarı yok (Özcan 03.12).
  await page.click('#rail .rb.goruntu');
  r.goruntu = await page.evaluate(() => [...document.querySelectorAll('#goruntu-pop button')].map((b) => b.getAttribute('aria-label')).join() === 'Varsayılan,Yükle,Kaydet,Ton,Ton: SketchUp Gibi,Ton: Sinematik,Keskin,Dengeli,Hızlı' /* sıra Özcan 04.12 11:47 */);
  await page.click('#goruntu-pop .pi[data-v="hizli"] > button');
  r.goruntu = r.goruntu && await page.evaluate(() => Math.abs(window.lens.pixelRatio - Math.min(window.devicePixelRatio || 1, 2) * 0.75) < 1e-6);
  await page.click('#goruntu-pop .pi[data-v="dengeli"] > button');
  await page.click('#rail .rb.goruntu');
  r.goruntu = r.goruntu && await page.evaluate(() => Math.abs(window.lens.pixelRatio - Math.min(window.devicePixelRatio || 1, 2)) < 1e-6 && !document.getElementById('s-res') && !document.getElementById('coz-pop'));
  // FPS yazısına basınca kare sınırı 30/60/120/240 döner, varsayılan 60 (Özcan 03.12 22:04).
  r.kareSinir = [];
  for (let i = 0; i < 4; i++) { await page.click('#s-fps'); r.kareSinir.push(await page.evaluate(() => (document.getElementById('s-fps').textContent.match(/\/(\d+)/) || [])[1] + ':' + localStorage.getItem('lens.kareSinir'))); }
  r.kareSinirOk = r.kareSinir.join() === '120:120,240:240,30:30,60:60';
  // Arka Plan: varsayılanda (Fiziksel %100) sütun düğmesi renksiz, değişince turuncu (Özcan 03.12 23:58, 04.12 00:13).
  r.gokVarsayilan = await page.evaluate(async () => { const e = window.lens.env, g = document.querySelector('#rail .rb.gok'), bg = () => getComputedStyle(g).backgroundColor;
    e.set({ sky: 'fiziksel', skyPower: 1 }); await new Promise((r) => setTimeout(r, 50)); const a = !g.classList.contains('degisti') && bg();
    e.set({ skyPower: 1.5 }); await new Promise((r) => setTimeout(r, 50)); const b = g.classList.contains('degisti') && bg();
    e.set({ skyPower: 1 }); return !!a && !!b && a !== b && /255, 106, 61/.test(b); });
  // Değişti işareti tüm sütun düğmelerinde (Özcan 04.12 00:32): menüde ayar varsa kapalıyken de turuncu.
  r.degisti = await page.evaluate(async () => { const e = window.lens.env, bek = () => new Promise((r) => setTimeout(r, 60)), d = (k) => document.querySelector(`#rail .rb.${k}, #rail-alt .rb.${k}`).classList.contains('degisti');
    const h0 = { exposure: e.settings.exposure, north: e.settings.north, wet: e.settings.wet, wind: e.settings.wind };
    e.clearWeather(); e.set({ exposure: 0, wet: 0, wind: 0.3 }); await bek(); const a = !d('hava');
    e.set({ exposure: 1 }); await bek(); const b = d('hava');
    e.set({ exposure: 0, north: 30 }); await bek(); const c = d('saat');
    e.set(h0); await bek();
    document.documentElement.dataset.kenar = 'yok'; e.set({ exposure: h0.exposure }); await bek(); const f = d('ayar');
    delete document.documentElement.dataset.kenar; e.set({ exposure: h0.exposure }); await bek(); const g = !d('ayar');
    return { a, b, c, f, g }; });
  r.degistiOk = Object.values(r.degisti).every(Boolean);
  const ipucu = async (sel) => { await page.hover(sel); await page.waitForTimeout(80); return page.evaluate((sel) => { const t = document.getElementById('rail-tip'), q = t.getBoundingClientRect(), b = document.querySelector(sel).getBoundingClientRect();
    const biner = [...document.querySelectorAll('button, .rb')].filter((x) => x !== document.querySelector(sel) && x.offsetParent).some((x) => { const r = x.getBoundingClientRect(); return r.width && r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top; });
    return { goster: getComputedStyle(t).display === 'block', yon: ['sag', 'ust', 'alt'].find((k) => t.classList.contains(k)) || 'sol', dy: Math.round((q.top + q.height / 2) - (b.top + b.height / 2)), biner, ekranda: q.left >= 0 && q.right <= innerWidth, yazi: t.textContent }; }, sel); };
  r.ipucuRay = await ipucu('#rail .rb.hava');
  r.ipucuBar = await ipucu('#b-gorsel');
  await page.mouse.move(600, 400);
  r.ipucuOk = r.ipucuRay.goster && Math.abs(r.ipucuRay.dy) <= 1 && !r.ipucuRay.biner && r.ipucuRay.ekranda
    && r.ipucuBar.goster && !r.ipucuBar.biner && r.ipucuBar.ekranda && r.ipucuBar.yazi === 'Görsel / Video (Yakında)';
  r.fpsTiklamaKartAcmaz = await page.evaluate(() => document.getElementById('test-card').classList.contains('hidden'));
  await page.click('#b-test');
  r.fpsKarti = await page.evaluate(() => { const t = document.getElementById('test-card'); return !t.classList.contains('hidden') && !t.querySelector('#c-res-auto') && !!t.querySelector('#perf-run'); });
  await page.click('#b-test');
  // Fare (tasarım A, yalnız ikon): dört fare, altında işlev ikonu; tıklayınca işlev listesi, sağ tık varsayılan.
  // Ayarlar çarkı (Özcan 03.12): solunda bir arayla şerit, sağdan sola Fare, Zemin, Çizgi; Fare menüsü şeridin üstünde.
  await page.click('#rail-alt .rb.ayar');
  r.ayarSerit = await page.evaluate(() => {
    const g = document.querySelector('#rail-alt .rb.ayar'), s = document.getElementById('ayar-pop'), q = s.getBoundingClientRect(), k = document.getElementById('rail').getBoundingClientRect();
    return !s.classList.contains('hidden') && g.classList.contains('on') && g === document.querySelector('#rail-alt .rb') && !document.querySelector('#rail .rb.ayar')
      && [...s.children].filter((b) => !b.hidden).map((b) => b.getAttribute('aria-label')).join() === 'Koyu,Kenar,Çizgiler,Zemin,Fare,Arayüz Boyu' /* toplanan düğmeler yalnız toplanınca görünür (06.12) */ && Math.round(q.height) === 50 && Math.round(k.left - q.right) === 4
      && !document.querySelector('#rail .rb[aria-label="Zemin"], #rail .rb[aria-label="Çizgiler"], #rail .rb.fare');
  });
  // Kenarlık düğmesi (Özcan 03.12 12:58): bastıkça kap kenarı var/yok, kalınlık değişmez, tercih saklanır.
  const kenar = () => page.evaluate(() => { const b = getComputedStyle(document.getElementById('rail')); return [b.borderTopColor, b.borderTopWidth, document.querySelector('#ayar-pop .kenar').getAttribute('aria-pressed') === 'true' && !document.querySelector('#ayar-pop .kenar').classList.contains('on') /* varsayılan açık: renksiz */, localStorage.getItem('lens.kenar')].join('/'); });
  const k0 = await kenar(); await page.click('#ayar-pop .kenar'); const k1 = await kenar(); await page.click('#ayar-pop .kenar'); const k2 = await kenar();
  r.kenarlik = k0.endsWith('/true/') && k1.startsWith('rgba(0, 0, 0, 0)/') && k1.split('/')[1] === k0.split('/')[1] && k1.endsWith('/false/yok') && k2.endsWith('/true/var') && k2.split('/')[0] === k0.split('/')[0];
  if (!r.kenarlik) console.error('kenar', k0, k1, k2);
  // Boyut düğmesi (Özcan 03.12): 50 temel, 50 → 40 → 60 → 50; tüm kademeler birlikte değişir, şerit çarkın yanında kalır.
  r.boyut = [];
  for (let i = 0; i < 3; i++) {
    await page.click('#ayar-pop .boyut');
    r.boyut.push(await page.evaluate(() => { const k = document.getElementById('rail').getBoundingClientRect(), s = document.getElementById('ayar-pop').getBoundingClientRect(), g = document.querySelector('#rail-alt .rb.ayar').getBoundingClientRect();
      return [document.querySelector('#ayar-pop .boyut').textContent, Math.round(k.width), Math.round(g.height), Math.round(s.height), Math.round(k.left - s.right), Math.round((s.top + s.bottom) / 2 - (g.top + g.bottom) / 2), document.documentElement.dataset.boy || '-'].join('/'); }));
  }
  r.boyutOk = r.boyut.join() === '60/60/50/60/5/0/60,40/40/34/40/3/0/40,50/50/42/50/4/0/-'; // 40 → 50 → 60, 50 varsayılan (Özcan 03.12 10:26)
  await page.click('#ayar-pop .fare');
  r.ayarSerit = r.ayarSerit && await page.evaluate(() => {
    const s = document.getElementById('ayar-pop').getBoundingClientRect(), p = document.getElementById('fare-pop'), q = p.getBoundingClientRect();
    const fbAlt = Math.max(...[...p.querySelectorAll('.fb')].map((x) => x.getBoundingClientRect().bottom)), fare = Math.min(...[...p.querySelectorAll('.fi > button:not(.fb)')].map((x) => x.getBoundingClientRect().top));
    // Fareler altta, işlevleri üstte (Özcan 03.12 13:02): işlev düğmeleri kabın bir ara üstünde.
    return !p.classList.contains('hidden') && !document.getElementById('ayar-pop').classList.contains('hidden') && Math.round(s.top - q.bottom) === 4 && Math.round(q.top - fbAlt) === 4 && fbAlt < fare && Math.round(q.right) === Math.round(s.right)
      && document.querySelector('#ayar-pop .fare').classList.contains('on');
  });
  r.fare = await page.evaluate(() => { const p = document.getElementById('fare-pop'); return !p.classList.contains('hidden') && [...p.querySelectorAll('.fi > button:not(.fb)')].map((x) => x.dataset.v).join() === 'sahne,yok,dondur,kaydir' && [...p.querySelectorAll('.fi > .fb')].map((x) => x.dataset.tip || x.title).join() === 'Sahne,Boş,Orbit,Pan' && !p.querySelector('.fi span'); });
  // Liste fareye basınca üstte açılır; Boş öğesi yok, seçili işleve yeniden basınca tuş boşalır (Özcan 02.12).
  await page.evaluate(() => document.querySelector('#fare-pop .fi[data-btn="sol"] > button').click());
  r.fare = r.fare && await page.evaluate(() => { const l = document.querySelector('#fare-pop .fl'); return !l.classList.contains('hidden') && l.classList.contains('yukari') && [...l.querySelectorAll('button')].map((x) => x.dataset.tip || x.title).join() === 'Orbit,Pan,Zoom,Etrafa Bak,Güneş,Sahne' && !l.querySelector('button.on'); });
  await page.evaluate(() => document.querySelector('#fare-pop .fl button[data-v="zoom"]').click());
  r.fare = r.fare && await page.evaluate(() => document.querySelector('#fare-pop .fi[data-btn="sol"] > button').dataset.v === 'zoom' && document.querySelector('#fare-pop .fi[data-btn="sol"] > .fb').classList.contains('on') && document.querySelector('#fare-pop .fl').classList.contains('hidden'));
  await page.evaluate(() => document.querySelector('#fare-pop .fi[data-btn="sol"] > .fb').click());
  await page.evaluate(() => document.querySelector('#fare-pop .fl button[data-v="zoom"]').click());
  r.fare = r.fare && await page.evaluate(() => document.querySelector('#fare-pop .fi[data-btn="sol"] > button').dataset.v === 'yok');
  await page.evaluate(() => document.querySelector('#fare-pop .fi[data-btn="sol"] > button').click());
  await page.evaluate(() => document.querySelector('#fare-pop .fl button[data-v="zoom"]').click());
  // Bir işlev tek tuşta (Özcan 03.12 13:02): sol tuşa Pan verilince Pan'lı sağ tuş boşalır.
  await page.evaluate(() => document.querySelector('#fare-pop .fi[data-btn="sol"] > button').click());
  await page.evaluate(() => document.querySelector('#fare-pop .fl button[data-v="kaydir"]').click());
  r.tekTus = await page.evaluate(() => { const v = (k) => document.querySelector(`#fare-pop .fi[data-btn="${k}"] > button`).dataset.v; return [v('sol'), v('sag'), v('orta'), v('yan')].join(); });
  await page.click('#fare-pop .fi[data-btn="sol"] > button', { button: 'right' });
  r.fare = r.fare && await page.evaluate(() => document.querySelector('#fare-pop .fi[data-btn="sol"] > button').dataset.v === 'yok');
  await page.click('#rail-alt .rb.ayar');
  r.fare = r.fare && await page.evaluate(() => document.getElementById('fare-pop').classList.contains('hidden') && document.getElementById('ayar-pop').classList.contains('hidden') && !document.querySelector('#rail-alt .rb.ayar').classList.contains('on'));
  // Sol alt: Sahne düğmesi çubukta değil; sağda panel açılmaz. Üstten aşağı görünüm paneli,
  // etkin sahne kartı, ad listesi, Sahne düğmesi. Alttaki "Sahne ekle" yok; yerine panelde yeşil +.
  // Sahne paneli her açılışta kapalı (Özcan 04.12 06:01); kapalı geldiğini denetle, sonra aç.
  r.sahneKapaliGelir = await page.evaluate(() => document.getElementById('dock-body').classList.contains('hidden') && getComputedStyle(document.getElementById('b-sahne')).display !== 'none');
  await page.click('#b-sahne'); await page.waitForTimeout(200);
  r.solAlt = await page.evaluate(() => {
    const y = (sel) => document.querySelector(sel).getBoundingClientRect().top;
    const d = document.getElementById('dock').getBoundingClientRect();
    return { cubuktaYok: !document.querySelector('#bar [data-mod="sahne"]'), solAltta: d.left < 40 && d.bottom > window.innerHeight - 30,
      sira: y('#vpad') < y('#stage .stage-list:not(:empty)'), sahneEkleYok: !document.querySelector('.sadd'),
      baslikYok: document.querySelector('#stage .vp-t').textContent.trim() === '',
      acikkenDugmeYok: getComputedStyle(document.getElementById('b-sahne')).display === 'none', ucgenYok: !document.querySelector('#b-sahne .chev'),
      gorunumDugmeleriVar: getComputedStyle(document.querySelector('#vpad .vp-grid')).display !== 'none',
      raydaGorunumYok: ![...document.querySelectorAll('#rail button')].some((b) => b.getAttribute('aria-label') === 'Görünüm Paneli'),
      yesilArti: getComputedStyle(document.querySelector('#stage .vp-add')).color === 'rgb(46, 204, 113)',
      // Satır: Sahne (solda, artının eski yeri), logo, yeşil + (sağda); × yok (Özcan 05.12 23:51).
      satirSirasi: [...document.querySelectorAll('#stage .vp-head button')].map((b) => b.className.split(' ')[0]).join() === 'vp-sahne,vp-logo-b,vp-add' && !document.querySelector('#stage .vp-x'),
      artiEnAltta: y('#stage .vp-head') > y('#vpad .vp-grid') && y('#stage .vp-head') > y('#stage .stage-list') };
  });
  r.sahnePaneliYok = (await visible()).length === 0;
  // Sahne ekle: iki sahne eklenir, sayaç güncellenir, etkin sahne üstteki kartta.
  const n0 = await page.evaluate(() => window.lens.scenes.lensList.length);
  const NAME = `Giriş ${Date.now() % 100000}`;
  await page.evaluate((n) => window.lens.scenes.add(n), NAME);
  await page.click('#stage .vp-add');
  await page.waitForFunction((n) => window.lens.scenes.lensList.length === n + 2, n0, { timeout: 5000 });
  await page.waitForTimeout(300);
  r.sahneler = await page.evaluate((n) => ({ list: window.lens.scenes.lensList.slice(n).map((s) => s.name), secili: window.lens.scenes.selected,
    lensAltta: window.lens.scenes.list[window.lens.scenes.list.length - 1].kind === 'lens' && window.lens.scenes.list[window.lens.scenes.list.length - 1].name === window.lens.scenes.selected, logo: !!document.querySelector('#stage .vp-head .vp-logo') }), n0);
  await page.waitForFunction(() => window.lens.scenes.list.filter((s) => s.cam).every((s) => window.lens.thumbs.has(s.name)), null, { timeout: 15000 });
  // Tek liste SketchUp sırasıyla (Özcan 01.12): etkin sahne kendi satırında resimli kart, sağda sıra numaraları.
  r.kart = await page.evaluate(() => {
    const c = document.querySelector('#stage .sn.a');
    const rows = [...document.querySelectorAll('#stage .sn')];
    const names = rows.map((e) => e.dataset.name);
    const L = window.lens.scenes;
    return { etkin: c.dataset.name === L.selected, resim: !!c.querySelector('img'), tekKart: document.querySelectorAll('#stage .sn.a').length === 1,
      sira: names.join('|') === L.list.map((s) => s.name).join('|'), yerinde: names.indexOf(L.selected) === L.list.findIndex((s) => s.name === L.selected),
      numara: rows.every((e, i) => e.querySelector('em')?.textContent === String(i + 1)), resimsiz: rows.filter((e) => e.querySelector('img')).length === 1 };
  });
  // Ada gelince satır vurgulanır, sağında küçük resmi açılır; tıklayınca o sahne üstteki karta çıkar.
  const row = await page.evaluate((n) => { const e = [...document.querySelectorAll('#stage .sn:not(.a)')].find((x) => x.dataset.name === n); e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(); return [b.left + 40, b.top + b.height / 2]; }, NAME);
  await page.mouse.move(row[0], row[1]);
  await page.waitForTimeout(300);
  r.uzerinde = await page.evaluate((n) => ({ hov: document.querySelector('#stage .sn.hov')?.dataset.name === n, onizleme: !!document.querySelector('#stage .stage-pv.show img'),
    stageHover: window.lens.stage.hovered === n, sagda: document.querySelector('#stage .stage-pv').getBoundingClientRect().left > document.querySelector('#stage .stage-list').getBoundingClientRect().right }), NAME);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}_sahne.png` });
  await page.mouse.click(row[0], row[1]);
  await page.waitForTimeout(300);
  r.seritSecim = await page.evaluate((n) => window.lens.scenes.selected === n && document.querySelector('#stage .sn.a').dataset.name === n, NAME);
  await page.mouse.move(700, 400);
  await page.waitForTimeout(400);
  r.ayrilinca = await page.evaluate(() => !document.querySelector('#stage .sn.hov') && !document.querySelector('#stage .stage-pv.show') && window.lens.stage.hovered === null);
  // Uzun liste kayar, satırlar kesilmez.
  r.uzunListe = await page.evaluate(() => {
    const L = window.lens; const keep = { list: L.scenes.list, selected: L.scenes.selected };
    const names = ['İnce 1', 'İnce 2', 'İnce 4', 'Hürriyet', 'Hürriyet Altlıkları', 'Temel Süzgeç', 'Arka Cephe', '-2 Bodrum', '-1 Bodrum', 'Zemin kat', '1.Kat', '2-3.Kat', '4-5-6.Kat', '7.Kat', '8. Kat', '9.Kat', 'Dubleks Üst', 'Kule', 'Çatı', 'Teras', 'Bahçe', 'Otopark', 'Giriş', 'Lobi', 'Havuz', 'Spor', 'Kafe', 'Ofis'];
    L.scenes.update({ list: names.map((name) => ({ name })), selected: 'İnce 4' });
    const rows = [...document.querySelectorAll('#stage .sn')];
    const box = document.querySelector('#stage .stage-list');
    const card = box.querySelector('.sn.a'); const cr = card.getBoundingClientRect(), br = box.getBoundingClientRect();
    const res = { satirYuksekligi: Math.min(...rows.map((b) => b.getBoundingClientRect().height)), kartGorunur: cr.top >= br.top - 1 && cr.bottom <= br.bottom + 1, kayar: box.scrollHeight > box.clientHeight,
      ustCubuguAsmaz: (() => { const v = document.getElementById('vpad').getBoundingClientRect(), b = document.getElementById('bar').getBoundingClientRect();
        return v.top >= 0 && (v.right < b.left || v.top > b.bottom); })(),
      tamSatir: (() => { const rh = parseFloat(box.style.getPropertyValue('--row-h')); const h = box.clientHeight - 140; return Math.abs(h / rh - Math.round(h / rh)) < 0.01; })() };
    L.scenes.update(keep);
    return res;
  });
  // Hepsi tek düzlemde: yalnız kapsayıcı döndürülür.
  r.duzlem = await page.evaluate(() => getComputedStyle(document.getElementById('dock')).transform !== 'none' &&
    ['#dock-body', '#vpad', '#stage .stage-list', '#b-sahne'].every((q) => getComputedStyle(document.querySelector(q)).transform === 'none'));
  // Satırdaki Sahne düğmesi bütün bölümü kapatır, alttaki Sahne düğmesi gelir; o yeniden açar ve kaybolur.
  await page.click('#stage .vp-sahne');
  const bolumKapali = await page.evaluate(() => document.getElementById('dock-body').classList.contains('hidden') && getComputedStyle(document.getElementById('b-sahne')).display !== 'none');
  // Sahne düğmesi: adı Sahne, boyu Ayarlar kabıyla aynı; ipucu düğmenin dikey ortasından sağa (Özcan 04.12 00:32).
  r.sahneBoy = await page.evaluate(() => { const s = document.getElementById('b-sahne'), a = document.getElementById('rail-alt'); // sahne bloğu eğik (perspektif): CSS boyu karşılaştırılır
    return { w: s.offsetWidth, h: s.offsetHeight, aw: a.offsetWidth, ah: a.offsetHeight, ad: document.getElementById('b-sahne').getAttribute('aria-label') }; });
  r.sahneBoyOk = r.sahneBoy.w === r.sahneBoy.aw && r.sahneBoy.h === r.sahneBoy.ah && r.sahneBoy.ad === 'Sahne';
  r.ipucuSahne = await ipucu('#b-sahne');
  await page.mouse.move(600, 400);
  await page.click('#b-sahne');
  r.dugme = { bolumKapali, geriAcik: await page.evaluate(() => !document.getElementById('dock-body').classList.contains('hidden') && window.lens.viewPad.state === 'acik'
    && getComputedStyle(document.getElementById('b-sahne')).display === 'none') };
  // Lens'te kamera serbest kalınca SketchUp görünümü değişirse izleme kendiliğinden geri gelir.
  r.izlemeDoner = await page.evaluate(() => {
    const L = window.lens;
    const f = () => document.getElementById('c-follow').checked;
    const cam = { t: 'cam', eye: [9, -9, 6], target: [0, 0, 0.5], up: [0, 0, 1], fov: 35, persp: true };
    L.handle(cam);
    L.handle({ t: 'cam', ...cam });
    document.getElementById('c-follow').click(); // izlemeyi kapat
    const kapali = !f();
    L.handle({ ...cam }); // aynı kamera: değişim yok, serbest kalır
    const ayniKalir = !f();
    L.handle({ ...cam, eye: [12, -4, 7] }); // SketchUp'ta gezinildi
    return { kapali, ayniKalir, dondu: f(), konum: L.camera.position.toArray().map((v) => Math.round(v)) };
  });
  // Sağ kenar düğmeleri: Zemin kapanır (soluk), Kuzey rozeti ve Pusula açılır (turuncu), yağmur gizlenir.
  const rb = (n) => `#rail .rb[aria-label="${n}"]`;
  await page.click('#rail-alt .rb.ayar');
  await page.click('#ayar-pop button[aria-label="Zemin"]');
  r.zeminKapali = await page.evaluate(() => !window.lens.ground.visible && !document.getElementById('c-ground').checked && !document.querySelector('#ayar-pop button[aria-label="Zemin"]').classList.contains('on'));
  await page.click('#ayar-pop button[aria-label="Zemin"]');
  r.zeminKapali = r.zeminKapali && await page.evaluate(() => window.lens.ground.visible && document.querySelector('#ayar-pop button[aria-label="Zemin"]').getAttribute('aria-pressed') === 'true' && !document.querySelector('#ayar-pop button[aria-label="Zemin"]').classList.contains('on'));
  await page.click('#rail-alt .rb.ayar');
  // Pusula sağ sütundan kalktı; Güneş şeridinde kuzey listesi: Pusula, Rozet, Eksen (Özcan 03.12 gunes_seridi_v4).
  r.pusulaRaydaYok = await page.evaluate(() => !document.querySelector('#rail .rb[aria-label="Pusula"]'));
  await page.click('#rail .rb.saat');
  await page.evaluate(() => window.lens.env.set({ follow: false }));
  await page.click('#saat-pop .gs.kuzey > .ld');
  // Basınca ipucu kaybolur, şerit açıkken düğmenin üstüne gelince de çıkmaz (Özcan 03.12 "butona basınca kaybolmuyor").
  await page.mouse.move(600, 400); await page.hover('#rail .rb.saat');
  r.ipucuKaybolur = await page.evaluate(() => getComputedStyle(document.getElementById('rail-tip')).display === 'none');
  r.kuzeyListe = await page.evaluate(() => [...document.querySelectorAll('#saat-pop .gs.kuzey .gl button')].map((b) => b.dataset.tip || b.title).join() === 'Pusula,Rozet,Eksen');
  await page.click('#saat-pop .gs.kuzey .gl button[data-tip="Pusula"]');
  r.kuzeyKapanir = await page.evaluate(() => !document.querySelector('#saat-pop .gs.kuzey').classList.contains('acik')); // seçince liste kapanır (Özcan 03.12 13:18)
  await page.evaluate(() => { const b = document.querySelector('#saat-pop .gs.kuzey .gl button[data-tip="Rozet"]'); if (!b.classList.contains('on')) b.click(); });
  r.yardimcilarAcik = await page.evaluate(() => window.lens.ground.visible && window.lens.env.settings.northBadge && window.lens.north.pinned
    && document.querySelector('#saat-pop .gs.kuzey .gl button[data-tip="Pusula"]').classList.contains('on') && !document.querySelector('#saat-pop .gs.kuzey .aci') && !!document.querySelector('#saat-pop .gs.kuzey .ig[transform]')); // düğmede yalnız ok, derece yok (Özcan 03.12 14:12)
  await page.evaluate(() => document.querySelector('#saat-pop .gs.kuzey .gl button[data-tip="Pusula"]').click());
  r.yardimcilarAcik = r.yardimcilarAcik && await page.evaluate(() => !window.lens.north.pinned);
  await page.click('#rail .rb.saat');
  await page.evaluate(() => window.lens.env.set({ rain: 0.7 }));
  // Yağmur/Kar açma-kapama sağ sütundan kalktı; yağış hava menüsünden gelir, hep görünür.
  r.yagmurGizli = await page.evaluate(() => window.lens.env.rain.visible && ![...document.querySelectorAll('#rail button')].some((b) => /Yağmur damlaları|Kar taneleri/.test(b.getAttribute('aria-label'))));
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}_sagkenar.png` });
  // Güneş şeridi (gunes_seridi_v4): gün, ay, şehir, Gölge, kuzey, saat; saat listesi Sabah/Öğle/Akşam, seçince liste kapanır.
  await page.click('#rail .rb.saat');
  await page.evaluate(() => window.lens.env.applyTime('ogle')); // sunucuda önceki koşudan Akşam kalmış olabilir
  await page.click('#saat-pop .gs.saat > .ld');
  await page.click('#saat-pop .gs.saat .gl button[data-v="aksam"]');
  const secinceKapandi = await page.evaluate(() => !document.querySelector('#saat-pop .gs.saat').classList.contains('acik') && !document.getElementById('saat-pop').classList.contains('hidden'));
  r.kolSaati = await page.evaluate(() => { const p = document.getElementById('saat-pop'), q = p.getBoundingClientRect(), k = document.getElementById('rail').getBoundingClientRect();
    const sira = [...p.querySelectorAll('.sk, .gs')].filter((x) => !x.parentElement.classList.contains('sk')).map((x) => x.querySelector('#e-day') ? 'gun' : x.querySelector('#e-month') ? 'ay' : x.querySelector('#e-city') ? 'sehir' : x.classList.contains('gs') ? x.classList[1] : x.querySelector('.gs')?.classList[1]);
    return { ustte: document.querySelector('#rail .rb').classList.contains('saat'), sira: sira.join() === 'gun,ay,sehir,golge,kuzey,saat',
      uc: ['Sabah', 'Öğle', 'Akşam', 'Gece'].every((a) => p.querySelector(`.gs.saat .gl button[aria-label="${a}"]`)) && p.querySelectorAll('.gs.saat .gl button').length === 4,
      golge: [...p.querySelectorAll('.gs.golge .gl button')].map((b) => b.dataset.tip || b.title).join() === 'SketchUp Gölgesini İzle,Keskin Gölge,Güneş Tonları,Mesafe Tonu',
      solda: q.right <= k.left, aksam: window.lens.env.settings.zaman === 'aksam' && p.querySelector('.gs.saat button[data-v="aksam"]').hidden && (p.querySelector('.gs.saat > .ld').dataset.tip || p.querySelector('.gs.saat > .ld').title) === 'Akşam' }; });
  // Dikey seçici (Özcan 03.12 14:10): Akşam seçiliyken Sabah, Öğle üstte; Gece altta.
  await page.click('#saat-pop .gs.saat > .ld');
  r.kolSaati.secici = await page.evaluate(() => { const g = document.querySelector('#saat-pop .gs.saat'), v = (l) => [...l.children].filter((y) => !y.hidden).map((y) => y.dataset.v).join(); const u = g.querySelector('.gl.yukari'), a = g.querySelector('.gl:not(.yukari)'); return v(u) === 'sabah,ogle' && v(a) === 'gece' && u.getBoundingClientRect().bottom <= g.getBoundingClientRect().top && a.getBoundingClientRect().top >= g.getBoundingClientRect().bottom; });
  await page.click('#saat-pop .gs.saat > .ld');
  // SU izle: şerit soluklaşır, yalnız Gölge listesi dokunulur; kapatınca Lens değerleri kalır.
  // Varsayılanda gölge açık (04.12): Gölge düğmesine basmak kapatır; liste doğrudan açılır.
  await page.evaluate(() => { const g = document.querySelector('#saat-pop .gs.golge'); if (!g.classList.contains('acik')) g.ac(true); });
  await page.click('#saat-pop .gs.golge .gl button.su');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('#saat-pop .sk')).opacity < 0.5, null, { timeout: 5000 }).catch(() => {});
  r.kolSaati.suIzle = await page.evaluate(() => { const p = document.getElementById('saat-pop'); return window.lens.env.settings.follow === true && p.classList.contains('su-izle') && getComputedStyle(p.querySelector('.sk')).opacity < 0.5 && getComputedStyle(p.querySelector('.gs.golge')).opacity === '1'; });
  await page.click('#saat-pop .gs.golge .gl button.su');
  r.kolSaati.suKapali = await page.evaluate(() => window.lens.env.settings.follow === false && window.lens.env.settings.zaman === 'aksam' && !document.getElementById('saat-pop').classList.contains('su-izle'));
  // Şeritteki Gölge düğmesi gölgeyi açıp kapatır (Özcan 03.12 12:52, listede ikinci Gölge yok).
  const golge = () => page.evaluate(() => { const g = document.querySelector('#saat-pop .gs.golge'); return [window.lens.ground && document.getElementById('c-shadows').checked, g.classList.contains('acik'), g.firstChild.getAttribute('aria-pressed') === 'true' && !g.firstChild.classList.contains('on')].join(); });
  const g0 = await golge();
  await page.click('#saat-pop .gs.golge > .ld');
  const g1 = await golge();
  await page.click('#saat-pop .gs.golge > .ld');
  const g2 = await golge();
  // Liste aşağı açılır (Özcan 03.12 15:14).
  r.kolSaati.golgeAsagi = await page.evaluate(() => { const g = document.querySelector('#saat-pop .gs.golge'), b = g.firstChild.getBoundingClientRect(), l = g.querySelector('.gl').getBoundingClientRect(); return g.classList.contains('acik') && l.top >= b.bottom - 1; });
  r.kolSaati.golgeDugmesi = g0 === 'true,true,true' && g1 === 'false,false,false' && g2 === 'true,true,true';
  if (!r.kolSaati.golgeDugmesi) console.error('golge', g0, g1, g2);
  await page.click('#rail .rb.saat');
  r.kolSaati.kapanir = await page.evaluate(() => document.getElementById('saat-pop').classList.contains('hidden'));
  r.kolSaati.secinceKapandi = secinceKapandi;
  // Hava: kol saatinin altında; seçenekler sola açılır, Ortam panelinde hava kartları yok.
  await page.click('#rail .rb.hava');
  await page.click('#hava-pop .pi[data-v="yagmur"] > button');
  await page.mouse.move(5, 5); await page.waitForTimeout(400); // üstüne gelme büyütmesi ve açılış hareketi bitsin
  r.hava = await page.evaluate(() => { const p = document.getElementById('hava-pop'), q = p.getBoundingClientRect(), k = document.getElementById('rail').getBoundingClientRect(), rb = [...document.querySelectorAll('#rail .rb')];
    return { saatAltinda: rb[1].classList.contains('hava'), bes: [...p.querySelectorAll('.pi > button')].map((b) => b.getAttribute('aria-label')).join() === 'Pozlama,Güneş,Bulutlu,Yağmur,Kar,Kar Birikmesi,Sis,Islak,Rüzgar' && p.querySelector('.pi > button').offsetWidth === 42 && new Set([...p.querySelectorAll(':scope > .pi > button')].map((b) => b.offsetWidth).filter(Boolean)).size === 1 && [...p.querySelectorAll('.pi:is(.ust, .alt) > button')].every((b) => !b.offsetWidth || b.offsetWidth === 50), solda: q.right <= k.left,
      saatKapandi: document.getElementById('saat-pop').classList.contains('hidden'), yagmur: window.lens.env.settings.hava === 'yagmur' && p.querySelector('.pi.on[data-v]')?.dataset.v === 'yagmur',
      ortamdaYok: !document.getElementById('mod-ortam') }; }); // eski Ortam paneli kalktı (temizlik 03.12)
  { const g = await page.evaluate(() => { const q = document.querySelector('#hava-pop .pi.on .gauge').getBoundingClientRect(); return [q.left + q.width / 2, q.top + q.height * 0.2]; });
    await page.mouse.click(g[0], g[1]); }
  r.hava.gosterge = await page.evaluate(() => { const g = [...document.querySelectorAll('#hava-pop .gw')].filter((x) => getComputedStyle(x).display !== 'none');
    const s = window.lens.env.settings, row = document.querySelector('#hava-pop .pi button').getBoundingClientRect(), b = document.querySelector('#rail .rb.hava').getBoundingClientRect();
    return g.length === 1 && g[0].closest('.pi').dataset.v === 'yagmur' && Math.abs(s.rain - 0.8) < 0.015 && s.hava === 'yagmur' && /^%(79|80|81)$/.test(g[0].closest('.pi').querySelector(':scope > button > .pct').textContent) && g[0].querySelectorAll('.an i:not([style*="none"])').length === 32
      && (Math.abs((row.top + row.bottom) / 2 - (b.top + b.bottom) / 2) <= 1 || Math.abs(g[0].getBoundingClientRect().bottom - (innerHeight - 8)) <= 1) // taşarsa şerit taşan kadar yukarı kayar (03.12)
      && (() => { const bt = g[0].closest('.pi').querySelector(':scope > button'), p = bt.querySelector('.pct').getBoundingClientRect(), q = bt.getBoundingClientRect(), gg = g[0].querySelector('.gauge').getBoundingClientRect();
        return !g[0].querySelector('.pct') && p.top >= q.top && p.bottom <= q.bottom && Math.abs((p.left + p.right) / 2 - (q.left + q.right) / 2) <= 0.5 && Math.abs(gg.width - q.width) <= 0.5; })(); }); // yazı düğmenin üstünde, ortada; gösterge düğme genişliğinde (Özcan 03.12 14:19-14:20)
  // Güneş: Açık'ın yerinde; altında güneş gücü (%0-%200, %100 normal), 150 çizgisine yakın tık 1,5'e oturur.
  await page.click('#hava-pop .pi[data-v="acik"] > button');
  { const g = await page.evaluate(() => { const q = document.querySelector('#hava-pop .pi[data-v="acik"] .gauge').getBoundingClientRect(); return [q.left + q.width / 2, q.top + q.height * 0.27]; });
    await page.mouse.click(g[0], g[1]); }
  r.hava.gunes = await page.evaluate(() => window.lens.env.settings.sunPower === 1.5 && window.lens.env.settings.hava === 'acik'
    && document.querySelector('#hava-pop .pi[data-v="acik"] .pct').textContent === '%150');
  await page.evaluate(() => window.lens.env.set({ sunPower: 1.5 }));
  // İkinci tık seçimi kaldırır, Güneş dahil; seçimsiz = etkisiz varsayılan (Özcan 03.12 14:28).
  await page.click('#hava-pop .pi[data-v="acik"] > button');
  r.hava.secimsiz = await page.evaluate(() => { const s = window.lens.env.settings; return s.hava === '' && s.cloud === 0 && s.rain === 0 && s.sunPower === 1 && !document.querySelector('#hava-pop .pi.on:not([data-v="poz"]):not([data-v="nem"]):not([data-v="ruzgar"])'); });
  await page.click('#hava-pop .pi[data-v="acik"] > button');
  r.hava.secimsiz = r.hava.secimsiz && await page.evaluate(() => window.lens.env.settings.hava === 'acik' && window.lens.env.uniforms.uCloud.value >= 0.52 && window.lens.env.envUniforms.uCloud.value < 0.2); // Güneş: gökte hafif bulut, ışıkta yok
  await page.click('#hava-pop .pi[data-v="yagmur"] > button');
  // Nem: hava seçimini değiştirmeden kendi kaydırıcısı açılır; 50 çizgisine yakın tık 50'ye oturur.
  await page.click('#hava-pop .pi[data-v="nem"] > button');
  { const g = await page.evaluate(() => { const q = document.querySelector('#hava-pop .pi[data-v="nem"] .gauge').getBoundingClientRect(); return [q.left + q.width / 2, q.top + q.height * 0.52]; });
    await page.mouse.click(g[0], g[1]); }
  r.hava.nem = await page.evaluate(() => { const s = window.lens.env.settings, v = [...document.querySelectorAll('#hava-pop .gw')].filter((x) => getComputedStyle(x).display !== 'none').map((x) => x.closest('.pi').dataset.v);
    return v.join() === 'yagmur,nem' && s.wet === 0.5 && s.hava === 'yagmur'; });
  await page.click('#hava-pop .pi[data-v="nem"] > button');
  r.hava.nemKapanir = await page.evaluate(() => getComputedStyle(document.querySelector('#hava-pop .pi[data-v="nem"] .gw')).display === 'none');
  // Kar birikmesi: Kar düğmesinin üstünde (çubuğun dışında), kendi göstergesi var.
  // Kar birikmesi yalnız Kar seçiliyken görünür (Özcan 02.12).
  r.hava.birikmeGizli = await page.evaluate(() => document.querySelector('#hava-pop .pi[data-v="kar"]').classList.contains('on') || document.querySelector('#hava-pop .pi[data-v="birikme"] > button').getBoundingClientRect().width === 0);
  // Sunucudaki ortam önceki koşudan Kar açık kalmış olabilir: yalnız kapalıysa aç.
  if (!(await page.evaluate(() => document.querySelector('#hava-pop .pi[data-v="kar"]').classList.contains('on')))) await page.click('#hava-pop .pi[data-v="kar"] > button');
  r.hava.birikme = await page.evaluate(() => { const k = document.querySelector('#hava-pop .pi[data-v="kar"] > button').getBoundingClientRect(), b = document.querySelector('#hava-pop .pi[data-v="birikme"] > button').getBoundingClientRect(), p = document.getElementById('hava-pop').getBoundingClientRect(); return Math.abs((b.left + b.right) / 2 - (k.left + k.right) / 2) < 3 && b.bottom <= p.top && b.top >= 0; }); // Kar'ın ortasında
  await page.click('#rail .rb.hava');
  r.hava.kapanir = await page.evaluate(() => document.getElementById('hava-pop').classList.contains('hidden'));
  // Rozet ve eksen sağ sütunda ayrı düğme değil; şehir Güneş şeridinde, elle enlem/boylam yok.
  r.konum = await page.evaluate(() => !document.querySelector('#rail .rb[aria-label="Eksenler"]') && !document.querySelector('#rail .rb[aria-label="Kuzey rozeti"]') && !document.getElementById('konum-pop')
    && !!document.querySelector('#saat-pop #e-city') && !document.getElementById('e-lat'));
  await page.click('#b-info');
  r.bilgiKarti = await page.evaluate(() => { const c = document.getElementById('info-card');
    return { acik: !c.classList.contains('hidden'), varsayilan: !c.querySelector('#env-reset'), yenidenAlYok: getComputedStyle(document.getElementById('b-resync')).display === 'none' && document.querySelector('#stage .vp-logo-b')?.dataset.tip === 'Yenile', panelBilgiYok: !document.querySelector('section.mod'), // eski gizli paneller kalktı
       gunesYonu: /^(K|KD|D|GD|G|GB|B|KB) \d+° · \d/.test(document.getElementById('s-sun').textContent) }; });
  r.bilgiDugmesi = await page.evaluate(() => { const i = document.getElementById('b-info'), d = document.querySelector('#status i');
    return !!i.closest('#corner') && i.getBoundingClientRect().right <= d.getBoundingClientRect().left; });
  r.bilgiSagda = await page.evaluate(() => { const q = document.getElementById('info-card').getBoundingClientRect(), h = document.getElementById('corner').getBoundingClientRect();
    return !document.getElementById('info-card').classList.contains('hidden') && q.right <= h.left && q.right > h.left - 20 && Math.round(q.bottom) === Math.round(h.bottom)
      && !document.querySelector('#info-card .ph'); });
  // Test bulguları: hapın sağındaki ışık / fps ile sağa açılır, hız testi orada.
  await page.click('#b-test'); // test kartını yalnız hız göstergesi düğmesi açar (Özcan 02.12)
  await page.waitForTimeout(700);
  r.testKarti = await page.evaluate(() => { const q = document.getElementById('test-card').getBoundingClientRect(), h = document.getElementById('corner').getBoundingClientRect();
    return { acik: !document.getElementById('test-card').classList.contains('hidden'), sagda: q.left >= h.right && q.left < h.right + 20 && (() => { const b = document.getElementById('perf-run').getBoundingClientRect(), kn = parseFloat(getComputedStyle(document.getElementById('test-card')).borderBottomWidth); return Math.abs(q.bottom - h.bottom) <= 1 && Math.abs(b.bottom - (q.bottom - kn)) <= 1; })(), // altlar hapla eşit (Özcan 06.12)
      dolu: document.getElementById('t-tris').textContent !== '-', hizTesti: !!document.querySelector('#test-card #perf-run') && !document.querySelector('#mod-goruntu #perf-run') }; });
  await page.click('#b-test'); // test kartını yalnız hız göstergesi düğmesi açar (Özcan 02.12)
  r.testKapanir = await page.evaluate(() => document.getElementById('test-card').classList.contains('hidden'));
  await page.click('#b-info');
  r.bilgiKapanir = await page.evaluate(() => document.getElementById('info-card').classList.contains('hidden')) && r.bilgiDugmesi && r.bilgiSagda && Object.values(r.hava).every(Boolean) && r.konum && r.kuzeyListe && r.kuzeyKapanir && r.pusulaRaydaYok && r.fare && r.goruntu && r.fpsKarti && r.fpsTiklamaKartAcmaz && Object.values(r.testKarti).every(Boolean) && r.testKapanir;
  await temaBas();
  r.temaAcik = await page.evaluate(() => ({ t: document.documentElement.dataset.t, bg: getComputedStyle(document.getElementById('bar')).backgroundColor }));
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}_acik.png` });
  // Bastıkça sıradaki tema (Özcan 03.12): Koyu → Açık → Cam → Pafta → Kâğıt → Koyu; son seçilen açılışta gelir.
  r.temaSirasi = [];
  for (let i = 0; i < 3; i++) { await temaBas(); r.temaSirasi.push(await page.evaluate(() => [document.documentElement.dataset.t, document.querySelector('#ayar-pop > button.tema').getAttribute('aria-label'), getComputedStyle(document.getElementById('bar')).backgroundImage !== 'none' || getComputedStyle(document.getElementById('bar')).backgroundColor].join('/'))); if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}_tema${i}.png` }); }
  r.temaSirasiOk = r.temaSirasi.join() === 'cam/Cam/true,pafta/Pafta/rgba(20, 26, 43, 0.88),kagit/Kâğıt/rgb(244, 239, 230)' && await page.evaluate(() => getComputedStyle(document.getElementById('bar')).backdropFilter === 'none');
  await page.reload();
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
  r.temaKagitHatirlandi = await page.evaluate(() => document.documentElement.dataset.t === 'kagit' && document.querySelector('#ayar-pop > button.tema').getAttribute('aria-label') === 'Kâğıt');
  await temaBas();
  r.temaBasaDoner = await page.evaluate(() => document.documentElement.dataset.t === 'koyu');
  await page.evaluate(() => localStorage.setItem('lens.tema', 'acik'));
  await page.reload();
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
  r.temaHatirlandi = await page.evaluate(() => document.documentElement.dataset.t);
  await page.evaluate(() => { localStorage.removeItem('lens.tema'); localStorage.removeItem('lens.kenar'); });
  const p = r.paneller;
  const ok = errs.length === 0 && r.ilIstanbul && r.sahneKapaliGelir && r.kareSinirOk && r.gokVarsayilan && r.ayarSerit && r.kenarlik && r.tekTus === 'kaydir,yok,dondur,sahne' && r.boyutOk && r.fare && r.ipucuKaybolur && r.cubuk[1] === 16 && r.acikBaslangic.length === 0 && r.ikonlar.every((i) => i.yazi === '' && i.ipucu) &&
    r.ortamYok && r.ipucuOk && r.degistiOk && r.sahneBoyOk && r.ipucuSahne.goster && r.ipucuSahne.yon === 'sag' && Math.abs(r.ipucuSahne.dy) <= 1 && !r.ipucuSahne.biner && r.temaVarsayilan === 'koyu' && r.temaAcik.t === 'acik' && /251, 249, 246/.test(r.temaAcik.bg) && r.temaHatirlandi === 'acik' && r.temaSirasiOk && r.temaKagitHatirlandi && r.temaBasaDoner &&
    Object.entries(p).every(([m, v]) => v.sagAlt && v.acik.length === 1 && v.acik[0] === `mod-${m}`) && r.ikinciBasinKapanir && Object.values(r.sagKenar).every(Boolean) &&
    Object.values(r.solAlt).every(Boolean) && r.sahnePaneliYok && r.duzlem &&
    r.sahneler.list[0] === NAME && /^Lens sahne \d+$/.test(r.sahneler.list[1]) && r.sahneler.secili === r.sahneler.list[1] && r.sahneler.lensAltta && r.sahneler.logo &&
    Object.values(r.kart).every(Boolean) && Object.values(r.uzerinde).every(Boolean) && r.seritSecim && r.ayrilinca &&
    r.uzunListe.satirYuksekligi >= 20 && r.uzunListe.satirYuksekligi <= 26 && /* satır boyu listeyi tam satıra oturtmak için 24-25 px arası esner */ r.uzunListe.kayar && r.uzunListe.ustCubuguAsmaz && r.uzunListe.tamSatir &&
    Object.values(r.dugme).every(Boolean) &&
    r.zeminKapali && r.yardimcilarAcik && r.yagmurGizli && Object.values(r.bilgiKarti).every(Boolean) && Object.values(r.kolSaati).every(Boolean) && r.bilgiKapanir &&
    r.izlemeDoner.kapali && r.izlemeDoner.ayniKalir && r.izlemeDoner.dondu && r.izlemeDoner.konum.join() === '12,-4,7';
  console.log(JSON.stringify({ ...r, hatalar: errs, ok }, null, 1));
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
