// Ortam (temizlik 03.12): eski Ortam paneli kalktı; bu test menülere taşınan ortam alanlarını
// (tarih, şehir/enlem/boylam, düz renk) ve SketchUp stil renklerini dener.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/');
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
  const r = {};
  r.panelYok = await page.evaluate(() => !document.getElementById('mod-ortam') && !document.querySelector('section.mod'));
  // Tarih kol saatinde: gün ve ay değişince ortam güncellenir.
  await page.click('#rail .rb.saat');
  r.tarihSaatte = await page.evaluate(() => !!document.querySelector('#saat-pop #e-day') && !!document.querySelector('#saat-pop #e-month'));
  await page.fill('#e-day', '12'); await page.press('#e-day', 'Enter');
  await page.selectOption('#e-month', '3');
  r.tarih = await page.evaluate(() => [window.lens.env.settings.day, window.lens.env.settings.month]);
  await page.click('#rail .rb.saat');
  // Konum Pusula menüsünde: şehir seçilince enlem/boylam gelir; özel konumda kutular görünür.
  await page.click('#rail .rb[aria-label="Pusula"]');
  await page.selectOption('#e-city', { label: 'Ankara' });
  r.sehir = await page.evaluate(() => { const s = window.lens.env.settings; return [s.city, Math.round(s.lat), document.getElementById('e-custom').classList.contains('hidden')]; });
  await page.selectOption('#e-city', '');
  r.ozel = await page.evaluate(() => [window.lens.env.settings.city, !document.getElementById('e-custom').classList.contains('hidden')]);
  await page.click('#rail .rb[aria-label="Pusula"]');
  // Düz renk: Arka Plan menüsündeki renk kutusu ortamı değiştirir.
  r.renk = await page.evaluate(() => { const c = document.getElementById('e-color'); c.value = '#123456'; c.dispatchEvent(new Event('input')); return window.lens.env.settings.color; });
  // Renk seçici: Gökyüzü > Renk > palet ikonu; Lens temasında panel paletin solunda, alt kenarı hizalı açılır, kod yazılınca ortam değişir.
  await page.click('#rail .rb.gok'); await page.click('#gok-pop .pi[data-v="renk"] > button'); await page.click('#gok-pop .renk-ac');
  await page.fill('#renk-pop .hex', '#336699');
  r.secici = await page.evaluate(() => { const p = document.getElementById('renk-pop').getBoundingClientRect(), b = document.querySelector('#gok-pop .renk-ac').getBoundingClientRect();
    return [window.lens.env.settings.color, Math.abs(p.bottom - b.bottom) <= 1, Math.round(b.left - p.right) === 8, document.querySelectorAll('#gok-pop .renk-ac svg use[href="#i-palet"]').length]; });
  await page.mouse.click(300, 400);
  r.seciciKapandi = await page.evaluate(() => document.getElementById('renk-pop').classList.contains('hidden'));
  // Bilgi kartında güneşin yönü yazılı.
  r.gunesYazisi = await page.evaluate(() => /^(K|KD|D|GD|G|GB|B|KB) \d+° · \d/.test(document.getElementById('s-sun').textContent));
  // SketchUp stil renkleri: zemin stilin rengini alır.
  r.stil = await page.evaluate(() => {
    const L = window.lens;
    L.handle({ t: 'style', sky: [10, 120, 200], ground: [120, 130, 90], bg: [255, 255, 255], draw_sky: true, draw_ground: true });
    const c = {}; L.ground.material.color.getRGB(c, 'srgb');
    return [c.r, c.g, c.b].map((v) => Math.round(v * 255)).join();
  });
  r.eskiKayit = await page.evaluate(async () => (await import('./environment.js')).cleanSettings({ v: 1, sky: 'fiziksel' }).sky);
  const ok = r.panelYok && r.tarihSaatte && r.tarih.join() === '12,3' && r.sehir[0] === 'Ankara' && r.sehir[1] === 40 && r.sehir[2]
    && r.ozel[0] === 'Özel konum' && r.ozel[1] && r.renk === '#123456' && r.secici.join() === '#336699,true,true,1' && r.seciciKapandi && r.gunesYazisi && r.stil === '120,130,90' && errs.length === 0;
  console.log(JSON.stringify({ ...r, errs, ok }));
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
