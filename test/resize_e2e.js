// Pencere boyutlandırma testi: çizim tamponu her olayda değil, boyutlandırma
// bitince bir kez yeniden ayrılmalı. Önce: ruby test/demo_server.rb
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/');
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
  await page.waitForTimeout(500);
  const count = () => page.evaluate(() => window.lens.bufferResizes);
  const r0 = await count();
  // 1) Render penceresini sürükleyerek boyutlandırma: 30 ara boyut
  for (let i = 0; i < 30; i++) await page.setViewportSize({ width: 900 + i * 12, height: 600 + i * 5 });
  const r1 = await count();
  await page.waitForTimeout(500);
  const r2 = await count();
  const size = await page.evaluate(() => {
    const L = window.lens;
    const c = L.renderer.domElement;
    return { buf: [c.width, c.height], css: [c.clientWidth, c.clientHeight], oran: L.pixelRatio, aspect: +L.camera.aspect.toFixed(4) };
  });
  // 2) SketchUp penceresi boyutlandırılırken gelen kamera mesajları (oran değişir)
  await page.evaluate(() => {
    const L = window.lens;
    for (let i = 0; i < 30; i++) L.handle({ t: 'cam', eye: [8, -10, 6], target: [0, 0, 0.5], up: [0, 0, 1], fov: 35, persp: true, fovh: true, aspect: 1.4 + i * 0.01 });
  });
  const r3 = await count();
  await page.waitForTimeout(500);
  const r4 = await count();
  // 3) Kenarından neredeyse sıfıra küçültme (Özcan 03.12 siyah ekran): kamera oranı bozulmaz, geri büyüyünce düzelir.
  await page.setViewportSize({ width: 1280, height: 1 }); await page.waitForTimeout(300);
  const kucuk = await page.evaluate(() => Number.isFinite(window.lens.camera.aspect) && window.lens.camera.aspect < 10);
  await page.setViewportSize({ width: 1280, height: 720 }); await page.waitForTimeout(500);
  const geri = await page.evaluate(() => Math.abs(window.lens.camera.aspect - 1280 / 720) < 0.01);
  // 3b) Ayarlar şeridi ve Fare menüsü açıkken pencere boyutlanınca çarkın yanında kalır (Testçi 03.12, 04.12).
  await page.click('#rail-alt .rb.ayar'); await page.waitForTimeout(200);
  await page.click('#ayar-pop > button.fare'); await page.waitForTimeout(200);
  const menuFark = () => page.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const g = r('#rail-alt .rb.ayar'), s = r('#ayar-pop'), f = r('#fare-pop');
    return [Math.round(g.left - s.right), Math.round((g.top + g.bottom) / 2 - (s.top + s.bottom) / 2), Math.round(s.right - f.right), Math.round(s.top - f.bottom)]; });
  const m0 = await menuFark();
  await page.setViewportSize({ width: 1000, height: 600 }); await page.waitForTimeout(300);
  const m1 = await menuFark();
  await page.setViewportSize({ width: 1280, height: 720 }); await page.waitForTimeout(300);
  const menuOk = JSON.stringify(m0) === JSON.stringify(m1);
  await page.mouse.click(400, 300); await page.waitForTimeout(200);
  // 4) Ekran kartı bağlamı kaybolunca pencere kendini yeniler ve model yeniden gelir.
  const nav = page.waitForNavigation({ timeout: 8000 }).then(() => true, () => false);
  await page.evaluate(() => window.lens.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());
  const yenilendi = await nav;
  const modelGeldi = yenilendi && await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 }).then(() => true, () => false);
  const out = {
    renderPenceresi: { olayda: r1 - r0, bitince: r2 - r1, boyut: size },
    sketchupPenceresi: { olayda: r3 - r2, bitince: r4 - r3 },
    kucultme: { kucuk, geri }, menu: { m0, m1, menuOk }, baglamKaybi: { yenilendi, modelGeldi },
    errs,
  };
  console.log(JSON.stringify(out));
  await browser.close();
    // Eskiden 30 olayın her biri tamponu yeniden ayırıyordu (30 kez). Yavaş test
  // ortamında olaylar arasında 180 ms'den uzun boşluk olabildiği için birkaç kez sayılabilir.
  const b = size.buf; const c = size.css;
  const tamponDogru = Math.abs(b[0] - Math.floor(c[0] * size.oran)) <= 1 && Math.abs(b[1] - Math.floor(c[1] * size.oran)) <= 1;
  const ok = out.renderPenceresi.olayda + out.renderPenceresi.bitince <= 3 && out.sketchupPenceresi.olayda === 0 && out.sketchupPenceresi.bitince <= 1 && tamponDogru && kucuk && geri && menuOk && yenilendi && modelGeldi && errs.length === 0;
  console.log(JSON.stringify({ tamponDogru }));
  process.exit(ok ? 0 : 1);
})();
