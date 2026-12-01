// Ortam (gökyüzü/hava) uçtan uca testi ve ekran görüntüleri.
// Önce: ruby test/demo_server.rb ; sonra: node test/env_e2e.js [klasör]
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const out = process.argv[2] || 'env-ekran';
fs.mkdirSync(out, { recursive: true });
const port = process.env.LENS_PORT || 8765;

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5 && window.lens.env.su, null, { timeout: 20000 });

  // Göz hizasından, hafif yukarı bakan SketchUp kamerası (16:9 SketchUp penceresi).
  const result = {};
  const cam = (pitchDeg, extra = {}) => page.evaluate(([p, ex]) => {
    const d = 30;
    const t = [0, 0, 1.6 + d * Math.tan(p * Math.PI / 180)];
    window.lens.handle({ t: 'cam', eye: [0, -d, 1.6], target: t, up: [0, 0, 1], fov: 35, persp: true, fovh: true, aspect: 1280 / 720, ...ex });
  }, [pitchDeg, extra]);

  // --- Ufuk testi: zemin ile arka plan sınırı beklenen satırda mı? ---
  async function horizonRow(setup) {
    return page.evaluate((setup) => {
      const L = window.lens;
      L.env.set(setup, { silent: true });
      L.env.update(0, L.camera, 720);
      L.env.rebuildEnvMap();
      L.renderer.render(L.scene, L.camera);
      const gl = L.renderer.getContext();
      const w = gl.drawingBufferWidth; const h = gl.drawingBufferHeight;
      const px = new Uint8Array(4 * h);
      // Ekranın sol kenarına yakın sütun (modelden uzak)
      const col = new Uint8Array(4);
      const lum = [];
      for (let y = 0; y < h; y++) { gl.readPixels(20, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, col); lum.push(col[0] + col[2] - 2 * col[1]); }
      let best = 0; let row = -1;
      for (let y = 1; y < h; y++) { const dd = Math.abs(lum[y] - lum[y - 1]); if (dd > best) { best = dd; row = y; } }
      return { row: h - row, h, jump: best };
    }, setup);
  }
  await page.evaluate(() => { document.getElementById('c-follow').checked = true; });
  for (const pitch of [0, 6, -4]) {
    await cam(pitch);
    const r = await horizonRow({ sky: 'renk', color: '#ff00ff', fog: 0, rain: 0, snow: 0, cloud: 0 });
    const f = (r.h / 2) / Math.tan(17.5 * Math.PI / 180);
    const expected = r.h / 2 + f * Math.tan(pitch * Math.PI / 180);
    result[`ufuk_${pitch}`] = { olculen: r.row, beklenen: +expected.toFixed(1), fark: +(r.row - expected).toFixed(1) };
  }
  // Fiziksel gökyüzü, zemin kapalı: kubbenin ufku da aynı satırda olmalı.
  await page.evaluate(() => { window.lens.scene.children.find((o) => o.isMesh && o.geometry.type === 'PlaneGeometry').visible = false; });
  await cam(6);
  {
    const r = await horizonRow({ sky: 'fiziksel', fog: 0, cloud: 0 });
    const f = (r.h / 2) / Math.tan(17.5 * Math.PI / 180);
    const expected = r.h / 2 + f * Math.tan(6 * Math.PI / 180);
    result.ufuk_kubbe = { olculen: r.row, beklenen: +expected.toFixed(1), fark: +(r.row - expected).toFixed(1) };
  }
  await page.evaluate(() => { window.lens.scene.children.find((o) => o.isMesh && o.geometry.type === 'PlaneGeometry').visible = true; });

  // Yatay ölçülen görüş açısı (fov_is_height? = false) dikeye çevrilmeli.
  await cam(0, { fovh: false, fov: 60 });
  result.yatay_fov = await page.evaluate(() => +window.lens.camera.fov.toFixed(2));

  // --- HDRI: güneş HDRI'deki parlak noktadan bulunuyor mu, döndürünce dönüyor mu? ---
  const hdr = path.join(os.tmpdir(), 'lens-deneme.hdr');
  execFileSync('python3', [path.join(__dirname, 'make_hdr.py'), hdr]);
  await page.setInputFiles('#e-hdri', hdr);
  await page.waitForFunction(() => window.lens.env.hdri, null, { timeout: 10000 });
  for (const rot of [0, 90]) {
    result[`hdri_${rot}`] = await page.evaluate((rot) => {
      const L = window.lens;
      L.env.set({ hdriRot: rot, hdriSun: true }, { silent: true });
      const d = L.env.hdri.sunDir;
      const cam = L.camera;
      cam.position.set(0, 0, 1.6);
      cam.up.set(0, 0, 1);
      cam.lookAt(cam.position.clone().add(d));
      cam.updateMatrixWorld();
      L.renderer.render(L.scene, cam);
      const gl = L.renderer.getContext();
      const px = new Uint8Array(4);
      gl.readPixels(gl.drawingBufferWidth >> 1, gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const off = new Uint8Array(4);
      gl.readPixels((gl.drawingBufferWidth >> 1) + 200, gl.drawingBufferHeight >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, off);
      const keyDir = L.env.lightDir;
      return {
        yukseklik: +(Math.asin(d.z) * 180 / Math.PI).toFixed(1),
        yon: +(Math.atan2(d.x, d.y) * 180 / Math.PI).toFixed(1),
        merkezPiksel: [px[0], px[1], px[2]],
        yanPiksel: [off[0], off[1], off[2]],
        isikAyni: keyDir.angleTo(d) < 1e-3,
      };
    }, rot);
  }
  await page.evaluate(() => window.lens.env.set({ sky: 'fiziksel' }, { silent: true }));

  // --- Güneş hesabı ve SketchUp kuzey/saat doğrulaması ---
  result.gunes = await page.evaluate(async () => {
    const m = await import('./environment.js');
    const L = window.lens;
    const kis = m.solarPosition(41.01, 28.98, 3, 12, 21, 12.1);
    const yaz = m.solarPosition(41.01, 28.98, 3, 6, 21, 13.1);
    // SketchUp: İstanbul, 21 Haziran 15:00, bina 20° döndürülmüş (kuzey açısı).
    const p = m.solarPosition(41.01, 28.98, 3, 6, 21, 15);
    const dir = m.sunVector(p.el, p.az, 20).toArray();
    const base = { t: 'sun', dir, lat: 41.01, lon: 28.98, tz: 3, north: 20, city: 'İstanbul', shadows: true };
    L.env.setSketchUpSun({ ...base, date: [2026, 6, 21, 15, 0] });
    const a = { saat: L.env.currentSolar().hour, kuzey: +L.env.suNorth.toFixed(2), dogrulandi: L.env.suCalibrated };
    // Saat UTC olarak gelirse (12:00) üç saatlik fark bulunmalı.
    L.env.setSketchUpSun({ ...base, date: [2026, 6, 21, 12, 0] });
    const b = { saat: L.env.currentSolar().hour, kuzey: +L.env.suNorth.toFixed(2), dogrulandi: L.env.suCalibrated };
    // İzleme bırakılınca elle ayara aynı güneşle devam etmeli.
    L.env.set({ follow: true }, { silent: true });
    L.env.set({ follow: false });
    const d2 = L.env.sunDirection();
    const sapma = +(d2.angleTo(new (d2.constructor)(...dir)) * 180 / Math.PI).toFixed(2);
    return { kisOglen: +kis.el.toFixed(1), yazOglen: +yaz.el.toFixed(1), yerelSaat: a, utcSaat: b, izlemeBirakinca_sapma_derece: sapma };
  });

  // --- Kuzeyi elle yerleştir: zeminde (0,0) sonra (2,2) tıklanınca kuzey 45° olmalı ---
  await page.evaluate(() => {
    window.lens.handle({ t: 'cam', eye: [0.5, -12, 14], target: [0, 0, 0], up: [0, 0, 1], fov: 40, persp: true, fovh: true, aspect: 1280 / 720 });
  });
  await page.evaluate(() => window.lens.openModule('ortam'));
  await page.click('#e-place-north');
  const toScreen = (x, y) => page.evaluate(([x, y]) => {
    const L = window.lens;
    const v = new (L.camera.position.constructor)(x, y, L.env.groundZ).project(L.camera);
    const r = document.getElementById('view').getBoundingClientRect();
    return [r.left + (v.x + 1) / 2 * r.width, r.top + (1 - v.y) / 2 * r.height];
  }, [x, y]);
  const a1 = await toScreen(0, 0);
  const a2 = await toScreen(2, 2);
  await page.mouse.click(a1[0], a1[1]);
  await page.mouse.move(a2[0], a2[1]);
  const pusulaGorunur = await page.evaluate(() => window.lens.north.compass.visible);
  await page.mouse.click(a2[0], a2[1]);
  result.kuzey_elle = await page.evaluate(() => ({
    kuzey: window.lens.env.settings.north,
    sketchupIzleme: window.lens.env.settings.follow,
    aracKapandi: !window.lens.north.placing,
    surukleme: window.lens.controls.enabled,
    rozet: window.lens.env.settings.northBadge && window.lens.north.badge.visible,
    rozetAcisi: +(-window.lens.north.badge.rotation.z * 180 / Math.PI).toFixed(1),
    rozetKutusu: document.getElementById('e-northBadge').classList.contains('on'),
  }));
  result.kuzey_elle.pusulaGorunur = pusulaGorunur;
  if (process.env.SHOT_NORTH) {
    await page.waitForTimeout(3000); // pusula kaybolsun, yalnız rozet kalsın
    await page.screenshot({ path: path.join(out, 'kuzey-rozet.png') });
  }

  // --- Varsayılana dön: tek tuşla her şey ilk hâline ---
  await page.evaluate(() => window.lens.env.set({ cloud: 0.9, rain: 0.8, sky: 'renk', exposure: 2, follow: false }));
  await page.evaluate(() => { const f = document.getElementById('c-ground'); if (f.checked) f.click(); });
  await page.click('#env-reset');
  result.varsayilan = await page.evaluate(() => {
    const s = window.lens.env.settings;
    return {
      bulut: s.cloud, yagmur: s.rain, gok: s.sky, pozlama: s.exposure, sketchupGunes: s.follow,
      kameraIzle: document.getElementById('c-follow').checked, zemin: document.getElementById('c-ground').checked,
    };
  });

  if (process.env.ONLY_HORIZON) { console.log(JSON.stringify({ result, errs }, null, 1)); await browser.close(); return; }
  // --- Hazır ayarların ekran görüntüleri ---
  await page.evaluate(() => window.lens.env.set({ sky: 'fiziksel' }));
  await page.evaluate(() => {
    window.lens.handle({ t: 'cam', eye: [-7.5, -9.5, 1.7], target: [1.5, 2.5, 2.6], up: [0, 0, 1], fov: 40, persp: true, fovh: true, aspect: 1280 / 720 });
  });
  const shots = [];
  for (const key of ['ogle', 'sabah', 'aksam', 'gece', 'bulutlu', 'yagmur', 'kar', 'sis']) {
    const zaman = ['ogle', 'sabah', 'aksam', 'gece'].includes(key);
    if (!zaman) await page.evaluate(() => window.lens.env.applyTime('ogle')); // Zaman Ortam'dan kalktı (kol saati)
    else await page.evaluate(() => window.lens.env.applyWeather('acik')); // Hava Ortam'dan kalktı (sağ kenar)
    if (zaman) await page.evaluate((k) => window.lens.env.applyTime(k), key); else await page.evaluate((k) => window.lens.env.applyWeather(k), key);
    await page.waitForTimeout(1600);
    const file = path.join(out, `${key}.png`);
    await page.screenshot({ path: file });
    shots.push(file);
  }
  result.presetSaved = await page.evaluate(() => document.getElementById('e-saved').textContent);
  result.info = await page.evaluate(() => { const i = window.lens.env.info(); return { saat: i.hour, el: Math.round(i.el), sehir: i.city }; });
  console.log(JSON.stringify({ result, errs }, null, 1));
  await browser.close();
})();
