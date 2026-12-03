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
  // Renk seçici: Gökyüzü > Renk > palet ikonu; Lens temasında panel, palet düğmesi panelin sağ alt hücresinde (2 px: kenar + iç boşluk).
  // Kod yazılınca, açık/koyu ton kutusuna basınca ve pipetle (EyeDropper yoksa Lens görüntüsünden) ortam rengi değişir.
  await page.click('#rail .rb.gok'); await page.click('#gok-pop .pi[data-v="renk"] > button'); await page.click('#gok-pop .renk-ac');
  await page.fill('#renk-pop .alan.hex', '#336699');
  r.secici = await page.evaluate(() => { const p = document.getElementById('renk-pop').getBoundingClientRect(), e = document.querySelector('#gok-pop .renk-ac'), b0 = e.getBoundingClientRect();
    const b = { right: (b0.left + b0.right) / 2 + e.offsetWidth / 2, bottom: (b0.top + b0.bottom) / 2 + e.offsetHeight / 2 }; // üzerine gelince büyümeden bağımsız
    return [window.lens.env.settings.color, Math.round(p.right - b.right), Math.round(p.bottom - b.bottom), document.querySelectorAll('#gok-pop .renk-ac svg use[href="#i-palet"]').length,
      [...document.querySelectorAll('#renk-pop .alan')].map((i) => i.value).join('/')]; });
  await page.fill('#renk-pop .alan.g', '200');
  r.rgbYaz = await page.evaluate(() => window.lens.env.settings.color);
  const acik1 = await page.evaluate(() => document.querySelector('#renk-pop .acik > .tk').dataset.c);
  await page.click('#renk-pop .acik > .tk');
  r.ton = await page.evaluate((a) => { const s = document.querySelector('#renk-pop .tk.secili'); return [document.querySelectorAll('#renk-pop .tk').length, s.classList.contains('on'), window.lens.env.settings.color === a, s.dataset.c === a, document.querySelector('#renk-pop .acik > .tk').dataset.c !== a]; }, acik1);
  // Ok tuşları: SV'ye tıklanınca tutamak turuncu halkalı, → doygunluğu %2 artırır; Esc bırakır, panel açık kalır.
  const svK = await (await page.$('#renk-pop .sv')).boundingBox();
  await page.mouse.click(svK.x + svK.width * 0.5, svK.y + svK.height * 0.5);
  const okOnce = await page.evaluate(() => window.lens.env.settings.color);
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('Shift+ArrowUp');
  r.oklar = await page.evaluate((o) => [document.querySelector('#renk-pop .sv > i').classList.contains('etkin'), window.lens.env.settings.color !== o, document.querySelector('#renk-pop .alan.hex').value === window.lens.env.settings.color.toUpperCase()], okOnce);
  await page.keyboard.press('Escape');
  r.okBirak = await page.evaluate(() => [!document.querySelector('#renk-pop .sv > i').classList.contains('etkin'), !document.getElementById('renk-pop').classList.contains('hidden')]);
  const onceki = await page.evaluate(() => { delete window.EyeDropper; return window.lens.env.settings.color; });
  await page.click('#renk-pop .pipet'); await page.mouse.click(300, 400);
  r.pipet = await page.evaluate((o) => [/^#[0-9a-f]{6}$/.test(window.lens.env.settings.color) && window.lens.env.settings.color !== o, !document.getElementById('renk-pop').classList.contains('hidden'), document.body.classList.contains('pipet-modu')], onceki);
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
    && r.ozel[0] === 'Özel konum' && r.ozel[1] && r.renk === '#123456' && r.secici.join() === '#336699,2,2,1,51/102/153/#336699' && r.rgbYaz === '#33c899' && r.ton.join() === '8,true,true,true,true' && r.pipet.join() === 'true,true,false' && r.oklar.join() === 'true,true,true' && r.okBirak.join() === 'true,true' && r.seciciKapandi && r.gunesYazisi && r.stil === '120,130,90' && errs.length === 0;
  console.log(JSON.stringify({ ...r, errs, ok }));
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
