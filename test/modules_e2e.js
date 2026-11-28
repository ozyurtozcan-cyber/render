// Üst çubuk ve modüller: sabit çubuk, panel sağ altta, sahneler ve Lens grupları.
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
  const box = (sel) => page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); }, sel);
  const visible = () => page.evaluate(() => [...document.querySelectorAll('section.mod')].filter((s) => !s.classList.contains('hidden')).map((s) => s.id));
  r.cubuk = await box('#bar');
  r.acikBaslangic = await visible();
  // Her modül sağ altta açılır, öbürleri kapanır.
  r.paneller = {};
  for (const m of ['gorunum', 'sahne', 'ortam', 'gruplar', 'bilgi']) {
    await page.click(`#bar button[data-mod="${m}"]`);
    const b = await box(`#mod-${m}`);
    r.paneller[m] = { acik: await visible(), sagAlt: b[2] === 1270 && b[3] === 710 };
  }
  await page.click('#bar button[data-mod="bilgi"]');
  r.ikinciBasinKapanir = (await visible()).length === 0;
  // Sahne: Lens'ten iki sahne ekle, birine geç.
  await page.click('#bar button[data-mod="sahne"]');
  const n0 = await page.evaluate(() => window.lens.scenes.list.length);
  await page.fill('#sc-name', 'Giriş');
  await page.click('#sc-add');
  await page.click('#sc-add');
  await page.waitForFunction(() => (n) => window.lens.scenes.list.length === n + 2, n0, { timeout: 5000 });
  r.sahneler = await page.evaluate((n) => ({ list: window.lens.scenes.list.slice(n).map((s) => s.name), secili: window.lens.scenes.selected }), n0);
  await page.click(`#sc-list button.scene[data-i="${n0}"]`);
  await page.waitForFunction(() => window.lens.scenes.selected === 'Giriş', null, { timeout: 5000 });
  r.sahneGecis = await page.evaluate(() => window.lens.scenes.selected);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}_sahne.png` });
  // Gruplar: Zemin kapat, sonra Yardımcılar grubunu topluca aç.
  await page.click('#bar button[data-mod="gruplar"]');
  await page.click('#gr-list input[data-g="0"][data-i="0"]');
  r.zeminKapali = await page.evaluate(() => !window.lens.ground.visible && !document.getElementById('c-ground').checked);
  await page.click('#gr-list .grp-head input[data-g="0"]');
  r.yardimcilarAcik = await page.evaluate(() => window.lens.ground.visible && window.lens.env.settings.northBadge && document.getElementById('e-compass').checked);
  await page.evaluate(() => window.lens.env.set({ rain: 0.7 }));
  await page.click('#gr-list input[data-g="1"][data-i="0"]');
  r.yagmurGizli = await page.evaluate(() => !window.lens.env.rain.visible && window.lens.env.settings.rain === 0.7);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}_gruplar.png` });
  const p = r.paneller;
  const ok = errs.length === 0 && r.cubuk[1] === 0 && r.cubuk[2] === 1280 && r.acikBaslangic.length === 0 &&
    Object.entries(p).every(([m, v]) => v.sagAlt && v.acik.length === 1 && v.acik[0] === `mod-${m}`) && r.ikinciBasinKapanir &&
    r.sahneler.list.join('|') === 'Giriş|Lens sahne 1' && r.sahneler.secili === 'Lens sahne 1' && r.sahneGecis === 'Giriş' &&
    r.zeminKapali && r.yardimcilarAcik && r.yagmurGizli;
  console.log(JSON.stringify({ ...r, hatalar: errs, ok }, null, 1));
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
