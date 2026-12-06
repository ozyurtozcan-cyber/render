// 1.2.1 Yalnız Lens'te kaplama: varsayılan boya SketchUp'a dokunmaz (lens: true), Silgi kaldırır,
// "SketchUp'a da uygula" açıkken eskisi gibi SketchUp boyanır. Demo sunucu gerekir: LENS_PORT (varsayılan 8765).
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
  const sonucBekle = async (n) => { for (let i = 0; i < 60 && sonuclar.filter((m) => m.t === 'mat_sonuc').length < n; i++) await bekle(100); return sonuclar.filter((m) => m.t === 'mat_sonuc')[n - 1]; };
  // Zeminin panelin altında kalmayan bir noktası (demo sahnesi zemini z = 0), Kütüphane açıkken seçilir.
  const zeminNoktasi = () => page.evaluate(() => {
    const b = document.getElementById('view').getBoundingClientRect();
    for (const [x, y] of [[3, -2, 0], [3.5, 0, 0], [3, 2, 0], [2, -2.7, 0]]) {
      const v = new (window.lens.camera.position.constructor)(x, y, 0).project(window.lens.camera);
      const sx = b.left + (v.x + 1) / 2 * b.width, sy = b.top + (1 - v.y) / 2 * b.height;
      const k = window.lens.pickAt(sx, sy);
      if (document.elementFromPoint(sx, sy)?.id === 'view' && k && Math.abs(k.z) < 0.01) return { x: sx, y: sy };
    }
    return null;
  });
  const harita = (id) => page.evaluate((id) => { const m = id === '_v' ? window.lens.defaultMaterial : window.lens.materials.get(id); return !!m?.map; }, id);

  r.surumUyarisiYok = await page.evaluate(() => !/güncellendi/.test(document.getElementById('flash').textContent));
  r.renksiz = await page.evaluate(() => !document.getElementById('b-kutup').classList.contains('degisti'));
  await page.click('#b-kutup');
  r.ipuclari = await page.evaluate(() => [...document.querySelectorAll('#kutup-serit .rb')].map((b) => b.dataset.tip).join());
  await page.click('#kutup-serit .rb[data-k="cephe"]');
  const view = await zeminNoktasi();
  r.nokta = !!view;
  r.dugmeler = await page.evaluate(() => [...document.querySelectorAll('#kutup-panel .kp-alt .kp-kat')].map((b) => b.className.split(' ').find((c) => c !== 'kp-kat')).join());
  r.suKapali = await page.evaluate(() => !document.querySelector('#kutup-panel .kp-su').classList.contains('on'));
  // Yalnız Lens: kompozit.
  await page.click('#kutup-panel .kp-kart[data-a="u:cephe/lens/kompozit-antrasit"]');
  await page.mouse.click(view.x, view.y);
  const s1 = await sonucBekle(1);
  r.lens = !!(s1?.ok && s1.lens);
  await bekle(500);
  r.lensId = s1?.id;
  r.lensHarita = await harita(s1?.id);
  r.listede = await page.evaluate((id) => window.lens.malzemeApi.liste().find((m) => m.id === id)?.lib, s1?.id);
  r.derzAcik = await page.evaluate(() => !document.querySelector('#kutup-panel .kp-alt .fill').classList.contains('kapali'));
  // Silgi.
  await page.click('#kutup-panel .kp-silgi');
  await page.mouse.click(view.x, view.y);
  const s2 = await sonucBekle(2);
  await bekle(500);
  r.silindi = !!(s2?.ok && s2.sil) && !(await harita(s1?.id));
  // SketchUp'a da uygula.
  await page.click('#kutup-panel .kp-su');
  r.suAcik = await page.evaluate(() => document.querySelector('#kutup-panel .kp-su').classList.contains('on'));
  await page.click('#kutup-panel .kp-kart[data-a="u:cephe/lens/kompozit-antrasit"]');
  await page.mouse.click(view.x, view.y);
  const s3 = await sonucBekle(3);
  r.sketchup = !!(s3?.ok && !s3.lens && s3.id && s3.id.startsWith('m'));
  // SketchUp'a gönder: yalnız Lens'te kaplanan yüz tek işlemle SketchUp'a geçer.
  await page.click('#kutup-panel .kp-su'); // fırça (kompozit) seçili kalır
  await page.keyboard.down('Shift');
  await page.mouse.click(view.x, view.y);
  await page.keyboard.up('Shift');
  const s4 = await sonucBekle(4);
  r.tekYuz = !!(s4?.ok && s4.lens && /^k\d+$/.test(s4.id));
  await page.click('#kutup-panel .kp-gonder');
  let g = null;
  for (let i = 0; i < 50 && !g; i++) { await bekle(100); g = sonuclar.find((m) => m.t === 'kaplama_gonder_sonuc'); }
  r.gonder = !!(g?.ok && g.n >= 1);
  await page.keyboard.press('Escape');

  r.hatalar = hatalar;
  r.renkli = await page.evaluate(() => document.getElementById('b-kutup').classList.contains('degisti'));
  r.ok = r.surumUyarisiYok && r.renksiz && r.renkli && r.ipuclari === 'Malzeme,Nesne,Aydınlatma,Cephe kaplama' && r.dugmeler.includes('kp-pipet,kp-silgi,kp-su,kp-gonder') && r.suKapali && r.lens && r.lensHarita && r.listede === 'cephe/lens/kompozit-antrasit'
    && r.derzAcik && r.silindi && r.suAcik && r.sketchup && r.tekYuz && r.gonder && !hatalar.length;
  console.log(JSON.stringify(r, null, 1));
  await browser.close();
  process.exit(r.ok ? 0 : 1);
})();
