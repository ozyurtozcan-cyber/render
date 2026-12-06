// 1.0.1 (Özcan 05.12 23:08): tema Ayarlar şeridinde, fare işlev düğmeleri birbirine girmez, listede atanmış işlev yok,
// işlev sürüklenerek başka tuşa geçer (takas), çift tık varsayılana döndürür, bildirim 5 sn ve alt hapın üstünde,
// varsayılanda kapalı düğmeler renksiz.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 760 }, deviceScaleFactor: 1.75 });
  const hatalar = []; page.on('pageerror', (e) => hatalar.push(e.message));
  await page.goto('http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/');
  await page.waitForFunction(() => window.lens && window.lens.batch.builds > 0, null, { timeout: 30000 });
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload();
  await page.waitForFunction(() => window.lens && window.lens.batch.builds > 0, null, { timeout: 30000 });
  await page.waitForTimeout(500);
  const r = {};
  r.temaSagUstteYok = await page.evaluate(() => !document.getElementById('b-tema'));
  await page.click('.rb.ayar');
  r.temaSeritte = await page.evaluate(() => !!document.querySelector('#ayar-pop > button.tema'));
  r.temaRenksiz = await page.evaluate(() => !document.querySelector('#ayar-pop > button.tema').classList.contains('on'));
  await page.click('#ayar-pop > button.tema');
  r.temaDegisti = await page.evaluate(() => document.documentElement.dataset.t === 'acik' && document.querySelector('#ayar-pop > button.tema').classList.contains('on'));
  await page.click('#ayar-pop .fare');
  r.binmiyor = await page.evaluate(() => { const b = [...document.querySelectorAll('#fare-pop .fb')].map((e) => e.getBoundingClientRect()); return b.every((q, i) => i === 0 || q.left >= b[i - 1].right - 0.5); });
  r.hizali = await page.evaluate(() => [...document.querySelectorAll('#fare-pop .fi')].every((c) => { const a = c.querySelector('button').getBoundingClientRect(), f = c.querySelector('.fb').getBoundingClientRect(); return Math.abs(a.left - f.left) < 1 && Math.abs(a.width - f.width) < 1; }));
  // Liste: atanmış işlevler yok.
  await page.click('#fare-pop .fi[data-btn="sol"] > button:not(.fb)');
  r.liste = await page.evaluate(() => { const m = window.lens.nav.mouse, at = new Set(Object.values(m)); return [...document.querySelectorAll('#fare-pop .fl > button')].filter((b) => !b.hidden).every((b) => !at.has(b.dataset.v)); });
  await page.click('#fare-pop .fi[data-btn="sol"] > button:not(.fb)');
  // Sürükle: tekerlek işlevini sağ tuşa.
  const once = await page.evaluate(() => ({ ...window.lens.nav.mouse }));
  const a = await page.locator('#fare-pop .fi[data-btn="orta"] .fb').boundingBox();
  const h = await page.locator('#fare-pop .fi[data-btn="sag"] > button:not(.fb)').boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + a.width / 2 + ((h.x + h.width / 2) - (a.x + a.width / 2)) * i / 8, a.y + a.height / 2);
  await page.evaluate(() => { window.__fl = []; new MutationObserver(() => window.__fl.push([performance.now(), document.getElementById('flash').classList.contains('on')])).observe(document.getElementById('flash'), { attributes: true, attributeFilter: ['class'] }); });
  await page.mouse.up();
  const sonra = await page.evaluate(() => ({ ...window.lens.nav.mouse }));
  r.takas = sonra.orta === once.sag && sonra.sag === once.orta;
  r.listeAcilmadi = await page.evaluate(() => document.querySelector('#fare-pop .fl').classList.contains('hidden'));
  const fl = await page.evaluate(() => { const f = document.getElementById('flash').getBoundingClientRect(), c = document.getElementById('corner').getBoundingClientRect(); return { ust: f.bottom <= c.top, acik: document.getElementById('flash').classList.contains('on') }; });
  r.bildirimUstte = fl.ust && fl.acik;
  await page.waitForTimeout(5600);
  // Bildirimin ekranda kaldığı süre sayfanın kendi saatiyle; yazılım çiziminde zamanlayıcı birkaç yüz ms gecikebilir.
  r.bildirimSure = await page.evaluate(() => { const a = window.__fl.find((x) => x[1]), b = a && window.__fl.find((x) => !x[1] && x[0] > a[0]); return a && b ? Math.round(b[0] - a[0]) : -1; });
  r.bildirim5sn = r.bildirimSure >= 4950 && r.bildirimSure < 6500; // en az 5 sn (Özcan 06.12)
  // Tema yeniden Koyu: Ayarlar'da yalnız fare farklı kalır.
  for (let i = 0; i < 4; i++) await page.evaluate(() => document.querySelector('#ayar-pop > button.tema').click());
  await page.waitForTimeout(100);
  r.degistiOnce = await page.evaluate(() => document.documentElement.dataset.t === 'koyu' && document.querySelector('.rb.ayar').classList.contains('degisti'));
  // Fare düğmesine çift tık: varsayılan.
  await page.dblclick('#ayar-pop .fare');
  r.fareVarsayilan = await page.evaluate(() => JSON.stringify(window.lens.nav.mouse) === JSON.stringify(window.lens.MOUSE_DEFAULTS || window.lens.nav.mouse) );
  r.fareGeriDondu = await page.evaluate((o) => JSON.stringify(window.lens.nav.mouse) === JSON.stringify(o), once);
  // Şerit açıkken çift tıkla dönünce Ayarlar düğmesinin "değişti" işareti de hemen kalkar (Testçi 05.12).
  await page.waitForTimeout(100);
  r.degistiHemen = await page.evaluate(() => !document.querySelector('.rb.ayar').classList.contains('degisti'));
  // Boy döngüsü 50 → 60 → 40 → 50: 50'ye dönünce Ayarlar çarkı renksiz (Özcan 06.12 00:39).
  const cark = () => page.evaluate(() => document.querySelector('.rb.ayar').classList.contains('degisti'));
  await page.click('#ayar-pop .boyut'); await page.waitForTimeout(100); r.boy60Renkli = await cark();
  await page.click('#ayar-pop .boyut'); await page.click('#ayar-pop .boyut'); await page.waitForTimeout(100);
  r.boy50Renksiz = !(await cark()) && await page.evaluate(() => document.querySelector('#ayar-pop .boyut').textContent === '50');
  // Çarka sağ tık: tema da varsayılan (Özcan 06.12 01:34; önce çift tıktı).
  await page.evaluate(() => document.querySelector('#ayar-pop > button.tema').click());
  r.temaFarkli = await page.evaluate(() => document.documentElement.dataset.t !== 'koyu');
  await page.click('.rb.ayar', { button: 'right' });
  r.ayarVarsayilan = await page.evaluate(() => document.documentElement.dataset.t === 'koyu');
  await page.mouse.click(600, 400); await page.waitForTimeout(200);
  r.kapaliRenksiz = await page.evaluate(() => [...document.querySelectorAll('#rail .rb, #rail-alt .rb, #b-kutup')].every((b) => !b.classList.contains('on') && !b.classList.contains('degisti')));
  // Kütüphane açılınca sağdaki menüler kapanır.
  await page.click('.rb.ayar'); await page.click('#b-kutup');
  r.kutuphaneKapatir = await page.evaluate(() => document.getElementById('ayar-pop').classList.contains('hidden'));
  // Toplama (Özcan 06.12 01:32): çarka çift tık dört düğmeyi şeride, temanın soluna toplar; her biri tıklanınca yerine döner.
  await page.mouse.click(600, 400); await page.waitForTimeout(200);
  const gorunen = () => page.evaluate(() => ['b-kutup', 'dock', 'rail', 'b-gorsel'].filter((id) => { const e = document.getElementById(id); return e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden'; }));
  await page.dblclick('.rb.ayar'); await page.waitForTimeout(500);
  r.toplandi = (await gorunen()).length === 0;
  r.toplaSira = await page.evaluate(() => [...document.querySelectorAll('#ayar-pop > button')].filter((b) => !b.hidden).map((b) => b.getAttribute('aria-label')).slice(0, 5).join()) === 'Kütüphane,Sahne,Zaman,Görsel / Video,Koyu';
  await page.waitForFunction(() => !document.querySelector('.topla-hayalet'), null, { timeout: 5000 }); // kayma biter, hayalet silinir
  r.seritAcik = await page.evaluate(() => !document.getElementById('ayar-pop').classList.contains('hidden'));
  await page.click('#ayar-pop .topla.zaman'); await page.waitForTimeout(500);
  r.zamanDondu = (await gorunen()).join() === 'rail' && await page.evaluate(() => document.querySelector('#ayar-pop .topla.zaman').hidden);
  for (const k of ['kutup', 'sahne', 'gorsel']) { await page.click(`#ayar-pop .topla.${k}`); await page.waitForTimeout(400); }
  await page.waitForFunction(() => !document.querySelector('.topla-hayalet'), null, { timeout: 5000 });
  r.hepsiDondu = (await gorunen()).length === 4 && await page.evaluate(() => [...document.querySelectorAll('#ayar-pop .topla')].every((b) => b.hidden) && !document.querySelector('.topla-hayalet'));
  // Sağ tık (varsayılan) toplananları da yerine döndürür (Testçi 06.12).
  await page.mouse.click(600, 400); await page.waitForTimeout(200);
  await page.dblclick('.rb.ayar'); await page.waitForFunction(() => !document.querySelector('.topla-hayalet'), null, { timeout: 5000 });
  await page.click('.rb.ayar', { button: 'right' }); await page.waitForTimeout(400);
  await page.waitForFunction(() => !document.querySelector('.topla-hayalet'), null, { timeout: 5000 });
  r.sagTikDondurur = (await gorunen()).length === 4;
  await page.mouse.click(600, 400); await page.waitForTimeout(200);
  r.donunceRenksiz = await page.evaluate(() => !document.querySelector('.rb.ayar').classList.contains('degisti'));
  r.hatalar = hatalar;
  r.ok = Object.entries(r).every(([k, v]) => k === 'hatalar' ? !v.length : k === 'fareVarsayilan' || k === 'bildirimSure' || v === true);
  console.log(JSON.stringify(r, null, 1));
  await browser.close();
  process.exit(r.ok ? 0 : 1);
})();
