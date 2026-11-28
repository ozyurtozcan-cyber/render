// Kesit düzlemleri ve sahne kartları: SketchUp'taki etkin kesit ana görüntüyü
// keser; her kart kendi sahnesinin kesiti ve gizli etiket/nesneleriyle çizilir;
// kesiti bilinmeyen sahne varken yelpaze açılınca SketchUp'tan tarama istenir.
// Önce: ruby test/demo_server.rb
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  const sent = [];
  const recv = [];
  page.on('websocket', (ws) => {
    ws.on('framesent', (f) => { try { sent.push(JSON.parse(f.payload).t); } catch (e) { /* ikili */ } });
    ws.on('framereceived', (f) => { try { recv.push(JSON.parse(f.payload).t); } catch (e) { /* ikili */ } });
  });
  await page.goto('http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/');
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
  await page.waitForTimeout(500);
  const r = {};
  r.ilkKesit = await page.evaluate(() => window.lens.section);

  // Ana görüntü: 0,01 m üstünü kesen plan kesiti.
  const shot = async () => (await page.screenshot({ clip: { x: 340, y: 160, width: 600, height: 400 } })).toString('base64');
  await page.evaluate(() => { window.lens.env.set({ follow: false }); });
  const pickTop = () => page.evaluate(() => {
    const L = window.lens;
    let best = null;
    for (let x = 200; x < 1080; x += 40) for (let y = 120; y < 600; y += 40) {
      const p = L.pickAt(x, y);
      if (p && (!best || p.z > best.z)) best = { x, y, z: p.z };
    }
    return best;
  });
  const once = await pickTop();
  const a = await shot();
  await page.evaluate(() => window.lens.handle({ t: 'section', planes: [[0, 0, -1, 0.01]] }));
  await page.waitForTimeout(200);
  const b = await shot();
  const twice = await pickTop();
  r.anaGorunum = {
    duzlem: await page.evaluate(() => window.lens.sectionPlanes.length),
    ortakListe: await page.evaluate(() => { let ok = true; window.lens.world.traverse((o) => { if (o.isMesh && o.material.clippingPlanes !== window.lens.sectionPlanes) ok = false; }); return ok; }),
    zeminKesilmez: await page.evaluate(() => !window.lens.ground.material.clippingPlanes || window.lens.ground.material.clippingPlanes.length === 0),
    goruntuDegisti: a !== b,
    enYuksekOnce: once && +once.z.toFixed(2),
    enYuksekSonra: twice && +twice.z.toFixed(2),
  };
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}_kesit.png` });
  await page.evaluate(() => window.lens.handle({ t: 'section', planes: [] }));

  // Kartlar: aynı bakış, farklı kesit / gizli nesne -> farklı küçük resim.
  const res = await page.evaluate(async () => {
    const L = window.lens;
    const cam = { eye: [6, -7, 5], target: [0, 0, 0.5], up: [0, 0, 1], fov: 35, persp: true, fovh: true };
    const inst = [...L.instNodes.keys()];
    L.handle({ t: 'scenes', selected: 'Tümü', list: [
      { name: 'Tümü', cam, cut: [] },
      { name: 'Kesitli', cam, cut: [[0, 0, -1, 0.3]] },
      { name: 'Gizli', cam, cut: [], objs: inst },
      { name: 'Canlı', cam, cut: 'live' },
    ] });
    L.thumbs.clear();
    L.fan.setOpen(true);
    const t0 = performance.now();
    while (['Tümü', 'Kesitli', 'Gizli', 'Canlı'].some((n) => !L.thumbs.has(n)) && performance.now() - t0 < 10000) await new Promise((r) => setTimeout(r, 100));
    const u = (n) => L.thumbs.get(n)?.url;
    let gorunur = 0;
    L.world.traverse((o) => { if (o.userData.instId && o.visible) gorunur++; });
    return { kesitFarkli: u('Tümü') !== u('Kesitli'), gizliFarkli: u('Tümü') !== u('Gizli'),
      gorunurlukGeriGeldi: gorunur > 0, anaKesitGeriGeldi: L.sectionPlanes.length === 0 };
  });
  r.kartlar = res;
  if (process.env.SHOT) { await page.waitForTimeout(500); await page.screenshot({ path: `${process.env.SHOT}_kartlar.png` }); }

  // Canlı kesit değişince "live" kartı yenilenir.
  r.canliYenilenir = await page.evaluate(async () => {
    const L = window.lens;
    const before = L.thumbs.get('Canlı').url;
    L.handle({ t: 'section', planes: [[0, 0, -1, 0.3]] });
    const t0 = performance.now();
    while (L.thumbs.get('Canlı').url === before && performance.now() - t0 < 5000) await new Promise((r) => setTimeout(r, 100));
    const ok = L.thumbs.get('Canlı').url !== before;
    L.handle({ t: 'section', planes: [] });
    return ok;
  });

  // Kesiti bilinmeyen sahne: yelpaze açılınca bir kez tarama istenir.
  await page.evaluate(() => {
    const L = window.lens;
    L.fan.setOpen(false);
    L.handle({ t: 'scenes', selected: 'A', list: [{ name: 'A', cam: { eye: [6, -7, 5], target: [0, 0, 0.5], up: [0, 0, 1], fov: 35, persp: true }, cut: 'unknown' }] });
    L.fan.setOpen(true);
    L.fan.setOpen(false);
    L.fan.setOpen(true);
  });
  await page.waitForTimeout(1500);
  r.tarama = { istek: sent.filter((t) => t === 'scenes_scan').length, cevap: recv.includes('scenes_scanned') };

  const k = r.kartlar;
  const g = r.anaGorunum;
  const ok = errs.length === 0 && Array.isArray(r.ilkKesit) && g.duzlem === 1 && g.ortakListe && g.zeminKesilmez && g.goruntuDegisti &&
    g.enYuksekSonra <= 0.02 && g.enYuksekOnce > 0.3 &&
    k.kesitFarkli && k.gizliFarkli && k.gorunurlukGeriGeldi && k.anaKesitGeriGeldi && r.canliYenilenir &&
    r.tarama.istek === 1 && r.tarama.cevap;
  console.log(JSON.stringify({ ...r, hatalar: errs, ok }, null, 1));
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
