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
  // Plan (tam tepeden) görünümünde orta tuşla döndürme kilitlenmemeli.
  const dirNow = () => page.evaluate(() => { const L = window.lens; return L.camera.getWorldDirection(new (L.camera.position.constructor)()).toArray(); });
  await page.evaluate(() => window.lens.setView('ust'));
  await page.waitForTimeout(300);
  await page.mouse.move(640, 360);
  await page.mouse.down({ button: 'middle' });
  for (let i = 1; i <= 10; i++) await page.mouse.move(640, 360 + i * 12);
  await page.mouse.up({ button: 'middle' });
  await page.waitForTimeout(400);
  const dPlan = await dirNow();
  r.planDondur = { egim: +(Math.asin(dPlan[2]) * 180 / Math.PI).toFixed(1) };
  r.planDondur.kilitYok = r.planDondur.egim > -70;
  // Tekerlekle yüzeye yaklaşınca takılmadan yaklaşmalı (her adım uzaklıkla orantılı).
  await page.evaluate(() => window.lens.fitView());
  await page.waitForTimeout(300);
  const dist = () => page.evaluate(() => { const L = window.lens; const p = L.pickAt(640, 400); return p ? L.camera.position.distanceTo(p) : null; });
  const d0 = await dist();
  for (let i = 0; i < 25; i++) { await page.mouse.move(640, 400); await page.mouse.wheel(0, -120); await page.waitForTimeout(20); }
  const d1 = await dist();
  r.yaklas = { once: +d0.toFixed(2), sonra: d1 && +d1.toFixed(3), takilmadi: d1 !== null && d1 < d0 * 0.1 };
  // Yakındayken sağ tuşla kaydırma: imlecin altındaki nokta imleçle gider.
  const p0 = await page.evaluate(() => window.lens.pickAt(640, 400)?.toArray());
  await page.mouse.move(640, 400);
  await page.mouse.down({ button: 'right' });
  for (let i = 1; i <= 8; i++) await page.mouse.move(640 + i * 10, 400);
  await page.mouse.up({ button: 'right' });
  await page.waitForTimeout(700);
  r.yakinKaydir = await page.evaluate((p) => { const L = window.lens; if (!p) return null; const v = new (L.camera.position.constructor)(...p).project(L.camera); return Math.round((v.x + 1) / 2 * innerWidth); }, p0);
  r.yakinKaydirOk = r.yakinKaydir !== null && Math.abs(r.yakinKaydir - 720) < 25;
  // Boşluğa (yüzey yokken) orta tuş basınca hedef uzaklığı korunmalı, kameraya yapışmamalı.
  await page.evaluate(() => window.lens.fitView());
  await page.waitForTimeout(300);
  const tdist = () => page.evaluate(() => window.lens.camera.position.distanceTo(window.lens.controls.target));
  const t0 = await tdist();
  await page.mouse.move(60, 120);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(62, 121);
  await page.mouse.up({ button: 'middle' });
  await page.waitForTimeout(300);
  const t1 = await tdist();
  r.bosOrta = { once: +t0.toFixed(2), sonra: +t1.toFixed(2), korundu: t1 > 1 }; // eski hata: 0,05 m'ye yapışıyordu
  // Hazır görünümler: her biri doğru yönden bakar.
  r.gorunumler = {};
  for (const k of ['ust', 'on', 'sag', 'arka', 'sol', 'izo']) {
    await page.evaluate((k) => window.lens.setView(k), k);
    r.gorunumler[k] = (await dirNow()).map((v) => +v.toFixed(2));
  }
  // Görünüm paneli düğmeleri kalktı (Özcan 01.12); köşe izometrikleri setView ile denenir.
  r.izo = [];
  for (const c of [0, 1, 2, 3, 0]) { await page.evaluate((c) => window.lens.setView('izo', c), c); r.izo.push((await dirNow()).map((v) => Math.sign(Math.round(v * 10)))); }
  r.izoOk = new Set(r.izo.slice(0, 4).map((d) => d.join())).size === 4 && r.izo[4].join() === r.izo[0].join();
  await page.evaluate(() => window.lens.fitView());
  // Ayarlar çarkı > Fare: sol tuşa Orbit, sağ tuşu boşalt (Pan yan tuşa geçer) ; yeniden yüklenince hatırlanır.
  await page.click('#rail-alt .rb.ayar');
  await page.click('#ayar-pop .fare');
  // 1.0.1 (Özcan 05.12): atanmış işlev listede görünmez, tuşlar arasında sürüklenerek taşınır (takas).
  // Orbit tekerlekten sol tuşa (tekerlek boşalır), sonra Pan sağ tuştan tekerleğe (sağ tuş boşalır).
  const tasi = async (k, h) => {
    const a = await page.locator(`#fare-pop .fi[data-btn="${k}"] .fb`).boundingBox();
    const b = await page.locator(`#fare-pop .fi[data-btn="${h}"] > button:not(.fb)`).boundingBox();
    const y = a.y + a.height / 2, x0 = a.x + a.width / 2, x1 = b.x + b.width / 2;
    await page.mouse.move(x0, y); await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(x0 + (x1 - x0) * i / 6, y);
    await page.mouse.up();
  };
  await tasi('orta', 'sol');
  await tasi('sag', 'orta');
  await page.click('#rail-alt .rb.ayar');
  await page.reload();
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
  await page.waitForTimeout(400);
  r.atama = { hafiza: await page.evaluate(() => window.lens.nav.mouse), solDondur: await drag('left', false), sagYok: await drag('right', false) };
  // Fareye sağ tık varsayılana döndürür.
  await page.click('#rail-alt .rb.ayar');
  await page.click('#ayar-pop .fare');
  await page.click('#fare-pop .fi[data-btn="sol"] > button', { button: 'right' });
  r.atama.sifir = await page.evaluate(() => window.lens.nav.mouse);
  await page.click('#rail-alt .rb.ayar');
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}_fare.png` });
  const g = r.gorunumler;
  const ok = r.izoOk && r.bosOrta.korundu && r.planDondur.kilitYok && r.yaklas.takilmadi && r.yakinKaydirOk && g.ust[2] === -1 && g.on[1] === 1 && g.sag[0] === -1 && g.arka[1] === -1 && g.sol[0] === 1 &&
    r.sag.kaydi && !r.sag.dondu && !r.sol.kaydi && !r.sol.dondu &&
    r.atama.solDondur.dondu && !r.atama.sagYok.kaydi && !r.atama.sagYok.dondu && r.atama.hafiza.sol === 'dondur' && r.atama.sifir.sag === 'kaydir' && r.shiftOrta.kaydi && !r.shiftOrta.dondu && r.orta.dondu && r.orta.pivotSabit &&
    r.ciftTik && r.ciftTik.ortada && r.shiftZ && errs.length === 0;
  console.log(JSON.stringify({ ...r, errs, ok }));
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
