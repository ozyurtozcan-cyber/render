// Ada v2 Ortam paneli: zaman/hava kartları, sekmeler, dolgu kaydırıcı, gün şeridi,
// kuzey kadranı, rozet/pusula, sürükle-bırak sıra, sağ tık mini ayar.
// Önce: ruby test/demo_server.rb
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  const url = 'http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/';
  await page.goto(url);
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
  await page.evaluate(() => { try { localStorage.clear(); } catch (e) {} window.lens.env.set({ follow: false }); window.lens.openModule('ortam'); });
  const r = {};
  const S = () => page.evaluate(() => ({ ...window.lens.env.settings }));
  const center = (sel) => page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2, b.left, b.width]; }, sel);

  // Panel kaydırma çubuğu olmadan sığar.
  r.kaydirmaYok = await page.evaluate(() => { const b = document.getElementById('env-body'); return b.scrollHeight <= b.clientHeight + 1; });

  // Kartlar: zaman ve hava bağımsız birleşir.
  await page.evaluate(() => window.lens.env.applyTime('aksam')); // Zaman Ortam'dan kalktı (kol saati)
  await page.click('#p-hava button[data-hava="kar"]');
  let s = await S();
  r.kartlar = { zaman: s.zaman, hava: s.hava, kar: s.snow, birikme: s.snowCover, saatAksam: s.hour > 16 && s.hour < 21,
    secili: await page.evaluate(() => [...document.querySelectorAll('.pc.on')].map((b) => b.dataset.zaman || b.dataset.hava)) };
  await page.evaluate(() => window.lens.env.applyTime('ogle')); // Zaman Ortam'dan kalktı (kol saati)
  s = await S();
  r.zamanDegisinceHavaKalir = s.hava === 'kar' && s.zaman === 'ogle';

  // Sekmeler: bir anda bir bölme.
  await page.click('#env-tabs button[data-tab="hava"]');
  r.sekme = await page.evaluate(() => [...document.querySelectorAll('#mod-ortam .pane')].filter((p) => !p.classList.contains('hidden')).map((p) => p.dataset.pane));
  r.kaydirmaYokHava = await page.evaluate(() => { const b = document.getElementById('env-body'); return b.scrollHeight <= b.clientHeight + 1; });

  // Dolgu kaydırıcı: tıkla, çift tık yaz, sağ tık varsayılan; elle değişince hava kartı sönür.
  const [, cy, left, w] = await center('.fill[data-key="cloud"]');
  await page.mouse.click(left + w * 0.4, cy);
  r.bulutTik = +(await S()).cloud.toFixed(2);
  r.havaKartiSondu = (await S()).hava === '';
  await page.dblclick('.fill[data-key="fog"]');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('35');
  await page.keyboard.press('Enter');
  r.sisYazildi = (await S()).fog;
  await page.click('.fill[data-key="fog"]', { button: 'right' });
  r.sisVarsayilan = (await S()).fog;
  r.dolguYazisi = await page.evaluate(() => document.querySelector('.fill[data-key="cloud"]').textContent);

  // Gün şeridi: 18:00 noktasına tıkla.
  await page.click('#env-tabs button[data-tab="gunes"]');
  const st = await page.evaluate(() => { const b = document.querySelector('#e-strip .strip').getBoundingClientRect(); return [b.left, b.width, b.top + b.height / 2]; });
  await page.mouse.click(st[0] + st[1] * 0.75, st[2]);
  r.seritSaat = +(await S()).hour.toFixed(2);
  r.seritYazi = await page.evaluate(() => document.querySelector('#e-strip em').textContent);

  // Kuzey kadranı: sağa sürükle = 90°, ortadaki sayıya tıklayıp yaz.
  const d = await center('#e-dial .dial');
  await page.mouse.move(d[0] + 30, d[1] + 1);
  await page.mouse.down();
  await page.mouse.move(d[0] + 34, d[1]);
  await page.mouse.up();
  r.kadranSurukle = (await S()).north;
  await page.click('#e-dial .dv');
  await page.keyboard.press('Control+A');
  await page.keyboard.type('-30');
  await page.keyboard.press('Enter');
  r.kadranYaz = (await S()).north;

  // Rozet ve Pusula hap düğmeleri.
  await page.click('#e-northBadge');
  await page.click('#e-compass');
  r.haplar = await page.evaluate(() => ({ rozet: window.lens.env.settings.northBadge, rozetOn: document.getElementById('e-northBadge').classList.contains('on'),
    pusula: window.lens.north.pinned, pusulaOn: document.getElementById('e-compass').classList.contains('on') }));

  // Sürükle-bırak: Gece kartını en başa taşı; kuzey kartını gün kartının üstüne al.
  const drag = async (from, to, dx = 0, dy = 0) => {
    const a = await center(from);
    const b = await center(to);
    await page.mouse.move(a[0], a[1]);
    await page.mouse.down();
    await page.mouse.move(a[0] + 10, a[1] + 4, { steps: 2 });
    await page.mouse.move(b[0] + dx, b[1] + dy, { steps: 8 });
    r.cizgi = r.cizgi || (await page.evaluate(() => !!document.querySelector('.drop-line')));
    if (process.env.SHOT && !r.surukleGoruntu) { r.surukleGoruntu = true; await page.screenshot({ path: `${process.env.SHOT}_surukle.png` }); }
    await page.mouse.up();
  };
  await drag('#pane-gunes .card[data-id="kuzey"] .nb .t', '#pane-gunes .card[data-id="gun"]', 0, -40);
  const order = () => page.evaluate(() => ({ zaman: [...document.querySelectorAll('#p-zaman .pc')].map((b) => b.dataset.id), gunes: [...document.querySelectorAll('#pane-gunes > .card')].map((c) => c.dataset.id) }));
  r.siraSonra = await order();
  r.surukleKartiSecmedi = (await S()).zaman !== 'gece';
  await page.reload();
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
  r.siraYenidenYukle = await order();

  // Sağ tık: Ortam düğmesinde mini ayar.
  await page.evaluate(() => window.lens.openModule(''));
  await page.click('#bar button[data-mod="ortam"]', { button: 'right' });
  r.miniAcik = await page.evaluate(() => !document.getElementById('mini').classList.contains('hidden') && document.getElementById('mod-ortam').classList.contains('hidden'));
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}_mini.png` });
  await page.evaluate(() => window.lens.env.applyTime('gece')); // Zaman Ortam'dan kalktı (kol saati)
  r.miniGece = (await S()).zaman;
  await page.keyboard.press('Escape');
  r.miniKapandi = await page.evaluate(() => document.getElementById('mini').classList.contains('hidden'));

  // Varsayılan: ayarlar, pusula ve sıra sıfırlanır.
  await page.evaluate(() => window.lens.openModule('ortam'));
  await page.click('#env-reset');
  r.varsayilan = { ...(await order()), pusula: await page.evaluate(() => window.lens.north.pinned), zaman: (await S()).zaman, bulut: (await S()).cloud };
  // SketchUp stil renkleri: gökyüzü varsayılan "SketchUp", zemin stilin rengi, canlı değişir.
  r.stil = await page.evaluate(() => {
    const L = window.lens;
    const before = L.env.settings.sky;
    L.handle({ t: 'style', sky: [10, 120, 200], ground: [120, 130, 90], bg: [255, 255, 255], draw_sky: true, draw_ground: true });
    const c = {}; L.ground.material.color.getRGB(c, 'srgb');
    return { varsayilanGok: before, zemin: [c.r, c.g, c.b].map((v) => Math.round(v * 255)), duzZemin: L.ground.material.isMeshBasicMaterial,
      tepe: L.env.uniforms.uFlatTop.value.toArray().map((v) => Math.round(v * 255)) };
  });
  r.eskiKayit = await page.evaluate(async () => (await import('./environment.js')).cleanSettings({ v: 1, sky: 'fiziksel' }).sky);
  r.siraHafizasi = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lens.sira.')));
  if (process.env.SHOT) {
    await page.evaluate(() => window.lens.env.applyTime('ogle')); // Zaman Ortam'dan kalktı (kol saati)
    await page.click('#p-hava button[data-hava="acik"]');
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${process.env.SHOT}_koyu.png` });
    await page.evaluate(() => { document.documentElement.dataset.t = 'acik'; });
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${process.env.SHOT}_acik.png` });
  }
  console.log(JSON.stringify({ r, errs }, null, 1));
  await browser.close();
})();
