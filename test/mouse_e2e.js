// Orta tuşla kaydırma (pan) testi. Önce: ruby test/demo_server.rb
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/');
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
  const state = () => page.evaluate(() => {
    const L = window.lens;
    const off = L.camera.position.clone().sub(L.controls.target);
    return { t: L.controls.target.toArray().map((v) => +v.toFixed(3)), off: off.toArray().map((v) => +v.toFixed(3)) };
  });
  const before = await state();
  await page.mouse.move(500, 400);
  await page.mouse.down({ button: 'middle' });
  for (let i = 1; i <= 10; i++) await page.mouse.move(500 + i * 15, 400 + i * 5);
  await page.mouse.up({ button: 'middle' });
  await page.waitForTimeout(600);
  const after = await state();
  const moved = after.t.some((v, i) => Math.abs(v - before.t[i]) > 0.05);
  const sameOffset = after.off.every((v, i) => Math.abs(v - before.off[i]) < 0.02);
  const follow = await page.evaluate(() => document.getElementById('c-follow').checked);
  console.log(JSON.stringify({ before, after, kaydi: moved, aciAyni: sameOffset, sketchupIzleme: follow, errs }));
  await browser.close();
  process.exit(moved && sameOffset && errs.length === 0 ? 0 : 1);
})();
