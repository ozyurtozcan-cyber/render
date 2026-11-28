// Fare testi (SketchUp ile aynı): orta tuş tıklanan noktanın çevresinde
// döndürür, Shift + orta kaydırır, çift orta tık ortalar, Shift+Z tümünü
// gösterir; ek olarak sağ tuş kaydırır, sol tuş boştadır. Ayarlar > Fare ile
// atamalar değişir ve hatırlanır. Önce: ruby test/demo_server.rb
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/');
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
  await page.evaluate(() => { try { localStorage.removeItem('lens.fare'); } catch (e) {} });
  await page.reload();
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
  await page.waitForTimeout(400);
  const state = () => page.evaluate(() => {
    const L = window.lens;
    const off = L.camera.position.clone().sub(L.controls.target).normalize();
    return { t: L.controls.target.toArray(), dir: off.toArray() };
  });
  const project = (p) => page.evaluate((p) => {
    const L = window.lens;
    const v = new (L.camera.position.constructor)(...p).project(L.camera);
    return [(v.x + 1) / 2 * innerWidth, (1 - v.y) / 2 * innerHeight];
  }, p);
  async function drag(button, shift, x = 640, y = 400) {
    const before = await state();
    await page.mouse.move(x, y);
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.down({ button });
    for (let i = 1; i <= 10; i++) await page.mouse.move(x + i * 15, y + i * 5);
    await page.mouse.up({ button });
    if (shift) await page.keyboard.up('Shift');
    await page.waitForTimeout(600);
    const after = await state();
    return {
      kaydi: after.t.some((v, i) => Math.abs(v - before.t[i]) > 0.05),
      dondu: after.dir.some((v, i) => Math.abs(v - before.dir[i]) > 0.02),
    };
  }
  const r = {};
  r.varsayilan = await page.evaluate(() => window.lens.nav.mouse);
  r.sol = await drag('left', false); // önce: önceki kaydırmanın süzülmesi karışmasın
  r.sag = await drag('right', false);
  r.shiftOrta = await drag('middle', true);
  // Orta tuş: modelin üstündeki noktanın çevresinde döner, nokta ekranda yerinde kalır.
  r.orta = await drag('middle', false);
  const pivot = await page.evaluate(() => { const p = window.lens.nav.lastPivot; return p ? p.toArray() : null; });
  if (pivot) {
    const s = await project(pivot);
    r.orta.pivotEkranda = s.map((v) => Math.round(v));
    r.orta.pivotSabit = Math.hypot(s[0] - 640, s[1] - 400) < 2;
  }
  // Çift orta tık: tıklanan nokta ortaya gelir.
  const p2 = await page.evaluate(() => { const p = window.lens.pickAt(760, 470); return p ? p.toArray() : null; });
  await page.mouse.move(760, 470);
  await page.mouse.click(760, 470, { button: 'middle' });
  await page.mouse.click(760, 470, { button: 'middle' });
  await page.waitForTimeout(400);
  if (p2) {
    const s = await project(p2);
    r.ciftTik = { ekran: s.map((v) => Math.round(v)), ortada: Math.hypot(s[0] - 640, s[1] - 360) < 3 };
  }
  // Shift + Z: tümünü göster (model ekrana sığar).
  await page.mouse.move(640, 360);
  await page.keyboard.press('Shift+Z');
  await page.waitForTimeout(300);
  r.shiftZ = await page.evaluate(() => {
    const L = window.lens; const b = new (L.world.position.constructor)();
    const box = new (window.lens.Box3)().setFromObject(L.world); const c = box.getCenter(b).project(L.camera);
    return Math.abs(c.x) < 0.2 && Math.abs(c.y) < 0.2;
  });
  r.sketchupIzleme = await page.evaluate(() => document.getElementById('c-follow').checked);
  // Ayarlar > Fare: sol tuşa Döndür, sağ tuşa Yok ata; yeniden yüklenince hatırlanır.
  await page.evaluate(() => window.lens.openModule('ayarlar'));
  await page.click('#mouse-sec .seg[data-btn="sol"] button[data-v="dondur"]');
  await page.click('#mouse-sec .seg[data-btn="sag"] button[data-v="yok"]');
  await page.evaluate(() => window.lens.openModule(''));
  await page.reload();
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
  await page.waitForTimeout(400);
  r.atama = { hafiza: await page.evaluate(() => window.lens.nav.mouse), solDondur: await drag('left', false), sagYok: await drag('right', false) };
  await page.evaluate(() => window.lens.openModule('ayarlar'));
  await page.click('#mouse-reset');
  r.atama.sifir = await page.evaluate(() => ({ ...window.lens.nav.mouse, secili: [...document.querySelectorAll('#mouse-sec .seg button.on')].map((b) => b.dataset.v) }));
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}_fare.png` });
  const ok = r.sag.kaydi && !r.sag.dondu && !r.sol.kaydi && !r.sol.dondu &&
    r.atama.solDondur.dondu && !r.atama.sagYok.kaydi && !r.atama.sagYok.dondu && r.atama.hafiza.sol === 'dondur' && r.atama.sifir.sag === 'kaydir' && r.shiftOrta.kaydi && !r.shiftOrta.dondu && r.orta.dondu && r.orta.pivotSabit &&
    r.ciftTik && r.ciftTik.ortada && r.shiftZ && errs.length === 0;
  console.log(JSON.stringify({ ...r, errs, ok }));
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
