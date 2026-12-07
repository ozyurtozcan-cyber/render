// 1.2.3 Nesneler varsayılan olarak yalnız Lens'te: SketchUp'a bileşen eklenmez, Lens çizer; Silgi kaldırır;
// şeritteki "SketchUp'a gönder" hepsini SketchUp'a geçirir. Demo sunucu gerekir: LENS_PORT (varsayılan 8765).
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const hatalar = [];
  page.on('pageerror', (e) => hatalar.push(e.message));
  await page.goto('http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/');
  await page.waitForFunction(() => window.lens && window.lens.batch.builds > 0, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.waitForFunction(() => window.lens && window.lens.batch.builds > 0, null, { timeout: 30000 });
  const r = {};
  const bekle = (ms) => page.waitForTimeout(ms);
  const sonuclar = [];
  await page.exposeFunction('__sonuc', (m) => sonuclar.push(m));
  await page.evaluate(() => {
    const k = window.lens.kutuphane, eski = k.sonuc;
    k.sonuc = (m) => { window.__sonuc(m); return eski(m); };
  });
  const bekleT = async (t, n = 1) => { for (let i = 0; i < 60 && sonuclar.filter((m) => m.t === t).length < n; i++) await bekle(100); return sonuclar.filter((m) => m.t === t)[n - 1]; };
  const ekran = (x, y, z) => page.evaluate(([x, y, z]) => {
    const b = document.getElementById('view').getBoundingClientRect();
    const v = new (window.lens.camera.position.constructor)(x, y, z).project(window.lens.camera);
    return { x: b.left + (v.x + 1) / 2 * b.width, y: b.top + (1 - v.y) / 2 * b.height };
  }, [x, y, z]);

  await page.click('#b-kutup');
  await page.click('#kutup-serit .rb[data-k="nesne"]');
  r.seritte = await page.evaluate(() => !!document.querySelector('#kutup-serit .kp-su') && !!document.querySelector('#kutup-serit .kp-gonder'));
  const defs0 = await page.evaluate(() => window.lens.defs.size);
  // Panelin altında kalmayan zemin noktası.
  let nokta = null;
  for (const [x, y] of [[3, -2], [3.5, 0], [3, 2], [2, -2.7]]) {
    const p = await ekran(x, y, 0);
    if (await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.id === 'view', p)) { nokta = { p, w: [x, y] }; break; }
  }
  r.nokta = !!nokta;
  await page.click('#kutup-panel .kp-kart[data-a="n:nesne/lens/cinar"]');
  await page.mouse.move(nokta.p.x, nokta.p.y, { steps: 3 });
  await bekle(150);
  await page.mouse.click(nokta.p.x, nokta.p.y);
  const s1 = await bekleT('nesne_sonuc');
  await bekle(600);
  r.lens = !!(s1?.ok && s1.lens);
  r.lensSayi = await page.evaluate(() => window.lens.lensNesne.sayi);
  r.sketchupDegil = (await page.evaluate(() => window.lens.defs.size)) === defs0;
  r.cizildi = await page.evaluate(() => window.lens.lensNesne.kok.children.some((c) => c.isInstancedMesh));
  r.renkli = await page.evaluate(() => document.getElementById('b-kutup').classList.contains('degisti'));
  await page.keyboard.press('Escape');
  // Silgi: ağacın gövdesine tıkla.
  await page.click('#kutup-panel .kp-silgi');
  const g = await ekran(nokta.w[0], nokta.w[1], 1.2);
  await page.mouse.click(g.x, g.y);
  const sil = await bekleT('lens_nesne_silindi');
  await bekle(400);
  r.silindi = !!sil?.ok && (await page.evaluate(() => window.lens.lensNesne.sayi)) === 0;
  // Yeniden koy, sonra SketchUp'a gönder.
  await page.click('#kutup-panel .kp-kart[data-a="n:nesne/lens/cinar"]');
  await page.mouse.move(nokta.p.x, nokta.p.y, { steps: 3 });
  await bekle(150);
  await page.mouse.click(nokta.p.x, nokta.p.y);
  await bekleT('nesne_sonuc', 2);
  await page.keyboard.press('Escape');
  await page.click('#kutup-serit .kp-gonder');
  const gs = await bekleT('kaplama_gonder_sonuc');
  await bekle(1000);
  r.gonderildi = !!(gs?.ok && gs.n >= 1);
  r.sonra = [await page.evaluate(() => window.lens.lensNesne.sayi), (await page.evaluate(() => window.lens.defs.size)) > defs0];

  r.hatalar = hatalar;
  r.ok = r.seritte && r.nokta && r.lens && r.lensSayi === 1 && r.sketchupDegil && r.cizildi && r.renkli && r.silindi && r.gonderildi && r.sonra[0] === 0 && r.sonra[1] && !hatalar.length;
  console.log(JSON.stringify(r, null, 1));
  await browser.close();
  process.exit(r.ok ? 0 : 1);
})();
