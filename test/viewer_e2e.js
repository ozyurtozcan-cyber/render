// Uçtan uca görüntüleyici testi. Önce: ruby test/demo_server.rb ; sonra: node test/viewer_e2e.js [ekran.png]
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 2 });
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/');
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 15000 });
  const info = await page.evaluate(() => {
    const L = window.lens;
    let inst = 0; for (const s of L.instNodes.values()) inst += s.size;
    return { defs: L.defs.size, inst };
  });
  // Küp matrisinin zamanla değiştiğini ölç
  const xs = [];
  for (let k = 0; k < 6; k++) {
    xs.push(await page.evaluate(() => {
      for (const [id, s] of window.lens.instNodes) {
        for (const g of s) if (g.parent === window.lens.world && g.userData.defId && window.lens.defs.get(g.userData.defId)?.meshes[0]?.geometry.attributes.position.count === 24) return +g.matrix.elements[12].toFixed(3);
      }
      return null;
    }));
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(500);
  const status = await page.textContent('#status-text');
  const lat = await page.textContent('#s-latency');
  const stats = await page.evaluate(() => [document.getElementById('s-objects').textContent, document.getElementById('s-tris').textContent, document.getElementById('s-fps').textContent]);
  await page.screenshot({ path: process.argv[2] || 'lens-deneme.png' });
  console.log(JSON.stringify({ info, xs, status, lat, stats, errs }, null, 1));
  await browser.close();
})();
