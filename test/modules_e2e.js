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
  // Ada: ikonların altında yazı yok, ad fare üstüne gelince ipucu olarak çıkar.
  r.ikonlar = await page.evaluate(() => [...document.querySelectorAll('#bar .tb')].map((b) => ({ yazi: b.textContent.trim(), ipucu: b.dataset.tip })));
  await page.hover('#bar button[data-mod="sahne"]');
  r.ipucuGorunur = await page.evaluate(() => getComputedStyle(document.querySelector('#bar button[data-mod="sahne"]'), '::after').content);
  // Tema: varsayılan koyu, açığa geçince renkler değişir ve hatırlanır.
  r.temaVarsayilan = await page.evaluate(() => document.documentElement.dataset.t);
  r.acikBaslangic = await visible();
  // Her modül sağ altta açılır, öbürleri kapanır.
  r.paneller = {};
  for (const m of ['ortam', 'sahne', 'gruplar', 'ayarlar']) {
    await page.click(`#bar button[data-mod="${m}"]`);
    const b = await box(`#mod-${m}`);
    r.paneller[m] = { acik: await visible(), sagAlt: b[2] === 1264 && b[3] === 704 };
  }
  await page.click('#bar button[data-mod="ayarlar"]');
  r.ikinciBasinKapanir = (await visible()).length === 0;
  // Sahne: Lens'ten iki sahne ekle, birine geç.
  await page.click('#bar button[data-mod="sahne"]');
  const n0 = await page.evaluate(() => window.lens.scenes.list.length);
  const NAME = `Giriş ${Date.now() % 100000}`;
  await page.fill('#sc-name', NAME);
  await page.click('#sc-add');
  await page.click('#sc-add');
  await page.waitForFunction(() => (n) => window.lens.scenes.list.length === n + 2, n0, { timeout: 5000 });
  r.sahneler = await page.evaluate((n) => ({ list: window.lens.scenes.list.slice(n).map((s) => s.name), secili: window.lens.scenes.selected }), n0);
  await page.click(`#sc-list button.scene[data-i="${n0}"]`);
  await page.waitForFunction(() => (n) => window.lens.scenes.selected === n, NAME, { timeout: 5000 });
  r.sahneGecis = await page.evaluate(() => window.lens.scenes.selected);
  // Uzun sahne listesi: satırlar basılmaz (yazı kesilmez), liste kaydırılır.
  r.uzunListe = await page.evaluate(() => {
    const L = window.lens; const keep = { list: L.scenes.list, selected: L.scenes.selected };
    const names = ['İnce 1', 'İnce 2', 'İnce 4', 'Hürriyet', 'Hürriyet Altlıkları', 'Temel Süzgeç', 'Arka Cephe', '-2 Bodrum', '-1 Bodrum', 'Zemin kat', '1.Kat', '2-3.Kat', '4-5-6.Kat', '7.Kat', '8. Kat', '9.Kat', 'Dubleks Üst', 'Kule'];
    L.scenes.update({ list: names.map((name) => ({ name })), selected: 'İnce 4' });
    const btns = [...document.querySelectorAll('#sc-list button.scene')];
    const box = document.getElementById('sc-list');
    const res = { satirYuksekligi: Math.min(...btns.map((b) => b.getBoundingClientRect().height)), yaziKesilmiyor: btns.every((b) => b.scrollHeight <= b.clientHeight + 1), kayar: box.scrollHeight > box.clientHeight };
    window.__keepScenes = keep;
    return res;
  });
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}_sahne.png` });
  await page.evaluate(() => window.lens.scenes.update(window.__keepScenes));
  // Sahne yelpazesi (sol alt): yığına tıkla, kartlar açılır, küçük resimler çizilir, karta tıklayınca sahneye geçer.
  await page.evaluate(() => window.lens.openModule(''));
  await page.click('#fan .pile');
  await page.waitForFunction(() => window.lens.scenes.list.filter((s) => s.cam).every((s) => window.lens.thumbs.has(s.name)), null, { timeout: 15000 });
  r.yelpaze = await page.evaluate(() => ({
    acik: window.lens.fan.open,
    kart: document.querySelectorAll('#fan .fan-cards button.th[data-name]').length,
    sahne: window.lens.scenes.list.length,
    resim: document.querySelectorAll('#fan .fan-cards button.th img').length,
  }));
  if (process.env.SHOT) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOT}_yelpaze.png` }); }
  const ilk = await page.evaluate(() => window.lens.scenes.list[0].name);
  await page.click(`#fan .fan-cards button.th[data-name="${ilk.replace(/"/g, '\\"')}"]`);
  await page.waitForTimeout(300);
  r.yelpazeSecim = await page.evaluate((n) => window.lens.scenes.selected === n && !window.lens.fan.open, ilk);
  // Gruplar: Zemin kapat, sonra Yardımcılar grubunu topluca aç.
  await page.click('#bar button[data-mod="gruplar"]');
  await page.click('#gr-list input[data-g="0"][data-i="0"]');
  r.zeminKapali = await page.evaluate(() => !window.lens.ground.visible && !document.getElementById('c-ground').checked);
  await page.click('#gr-list .grp-head input[data-g="0"]');
  r.yardimcilarAcik = await page.evaluate(() => window.lens.ground.visible && window.lens.env.settings.northBadge && document.getElementById('e-compass').classList.contains('on') && window.lens.north.pinned);
  await page.evaluate(() => window.lens.env.set({ rain: 0.7 }));
  await page.click('#gr-list input[data-g="1"][data-i="0"]');
  r.yagmurGizli = await page.evaluate(() => !window.lens.env.rain.visible && window.lens.env.settings.rain === 0.7);
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}_gruplar.png` });
  await page.click('#bar button[data-mod="ayarlar"]');
  await page.click('#theme button[data-v="acik"]');
  r.temaAcik = await page.evaluate(() => ({ t: document.documentElement.dataset.t, bg: getComputedStyle(document.getElementById('bar')).backgroundColor }));
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}_acik.png` });
  await page.reload();
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
  r.temaHatirlandi = await page.evaluate(() => document.documentElement.dataset.t);
  await page.evaluate(() => { localStorage.removeItem('lens.tema'); });
  const p = r.paneller;
  const ok = errs.length === 0 && r.cubuk[1] === 14 && r.acikBaslangic.length === 0 && r.ikonlar.every((i) => i.yazi === '' && i.ipucu) &&
    r.ipucuGorunur === '"Sahne"' && r.temaVarsayilan === 'koyu' && r.temaAcik.t === 'acik' && /251, 249, 246/.test(r.temaAcik.bg) && r.temaHatirlandi === 'acik' &&
    Object.entries(p).every(([m, v]) => v.sagAlt && v.acik.length === 1 && v.acik[0] === `mod-${m}`) && r.ikinciBasinKapanir &&
    r.sahneler.list[0] === NAME && /^Lens sahne \d+$/.test(r.sahneler.list[1]) && r.sahneler.secili === r.sahneler.list[1] && r.sahneGecis === NAME &&
    r.zeminKapali && r.yardimcilarAcik && r.yagmurGizli && r.uzunListe.satirYuksekligi >= 28 && r.uzunListe.yaziKesilmiyor && r.uzunListe.kayar;
  console.log(JSON.stringify({ ...r, hatalar: errs, ok }, null, 1));
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
