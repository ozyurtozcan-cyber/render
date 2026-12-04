// Kadraj testi: görüntü her pencere boyutunda tüm pencereyi doldurmalı (boş
// şerit yok) ve SketchUp'ın gördüğü alan pencerenin ortasına tam sığmalı.
// Önce: ruby test/demo_server.rb
const { chromium } = require('playwright');
const SU_FOV = 35;      // SketchUp dikey görüş açısı
const SU_ASPECT = 16 / 9;
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/');
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
  const sizes = [[1280, 720], [900, 900], [700, 1000], [1600, 500], [1000, 760]];
  const out = {};
  let ok = errs.length === 0;
  for (const [w, h] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(350);
    const r = await page.evaluate(({ fov, aspect }) => {
      const L = window.lens;
      L.handle({ t: 'cam', eye: [8, -10, 6], target: [0, 0, 0.5], up: [0, 0, 1], fov, persp: true, fovh: true, aspect });
      const c = document.getElementById('view');
      const rect = c.getBoundingClientRect();
      const cam = L.camera;
      const tv = Math.tan((cam.fov * Math.PI) / 360);
      return { css: [rect.left, rect.top, rect.width, rect.height], win: [innerWidth, innerHeight],
        tanV: tv, tanH: tv * cam.aspect };
    }, { fov: SU_FOV, aspect: SU_ASPECT });
    const suV = Math.tan((SU_FOV * Math.PI) / 360);
    const suH = suV * SU_ASPECT;
    const fills = r.css[0] === 0 && r.css[1] === 0 && r.css[2] === r.win[0] && r.css[3] === r.win[1];
    // SketchUp kadrajı içeride: Lens'in görüş alanı her iki yönde de en az SketchUp'ınki kadar,
    // ve bir yönde tam eşit (gereksiz büyütme yok).
    const eps = 1e-4;
    const contains = r.tanV >= suV - eps && r.tanH >= suH - eps;
    const tight = Math.abs(r.tanV - suV) < eps || Math.abs(r.tanH - suH) < eps;
    out[`${w}x${h}`] = { dolu: fills, sketchupKadrajiIcinde: contains, tamSigiyor: tight };
    ok = ok && fills && contains && tight;
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}_${w}x${h}.png` });
  }
  console.log(JSON.stringify({ ...out, hatalar: errs, ok }, null, 1));
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
