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
  // Güneş şeridi (Özcan 03.12): gün, ay, şehir aynı şeritte; SU izle kapalıyken elle değişir, izleme kapanmaz/açılmaz.
  await page.evaluate(() => window.lens.env.set({ follow: false }));
  await page.click('#rail .rb.saat');
  r.tarihSaatte = await page.evaluate(() => !!document.querySelector('#saat-pop #e-day') && !!document.querySelector('#saat-pop #e-month'));
  await page.fill('#e-day', '12'); await page.press('#e-day', 'Enter');
  await page.selectOption('#e-month', '3');
  r.tarih = await page.evaluate(() => [window.lens.env.settings.day, window.lens.env.settings.month]);
  // Şehir seçilince enlem/boylam gelir; özel konumda kutular görünür.
  await page.selectOption('#e-city', { label: 'Ankara' });
  r.sehir = await page.evaluate(() => { const s = window.lens.env.settings; return [s.city, Math.round(s.lat), document.getElementById('e-custom').classList.contains('hidden')]; });
  await page.selectOption('#e-city', '');
  r.ozel = await page.evaluate(() => [window.lens.env.settings.city, !document.getElementById('e-custom').classList.contains('hidden')]);
  // SU izle açıkken şerit soluk ve dokunulmaz; izleme kapanınca Lens'in kendi değerleri (Ankara/özel, 12 Mart) korunur.
  await page.evaluate(() => window.lens.env.set({ follow: true })); await page.waitForTimeout(100);
  const once = await page.evaluate(() => { const s = window.lens.env.settings; return [s.day, s.month, s.lat]; });
  r.suIzle = await page.evaluate(() => document.getElementById('saat-pop').classList.contains('su-izle') && getComputedStyle(document.getElementById('e-day')).pointerEvents === 'none');
  await page.evaluate(() => window.lens.env.set({ follow: false }));
  r.suIzle = r.suIzle && await page.evaluate((o) => { const s = window.lens.env.settings; return s.day === o[0] && s.month === o[1] && s.lat === o[2] && !document.getElementById('saat-pop').classList.contains('su-izle'); }, once);
  await page.click('#rail .rb.saat');
  // Düz renk: Arka Plan menüsündeki renk kutusu ortamı değiştirir.
  r.renk = await page.evaluate(() => { const c = document.getElementById('e-color'); c.value = '#123456'; c.dispatchEvent(new Event('input')); return window.lens.env.settings.color; });
  // Renk paleti: Gökyüzü > Renk düğmesi (içi seçili renkle dolu) paleti açar; sağ kenarı şeridin sağ kenarıyla hizalı, şeritten bir ara (4) yukarıda, 50'de 234 × 305.
  // Kod yazılınca, açık/koyu ton kutusuna basınca ve pipetle (EyeDropper yoksa Lens görüntüsünden) ortam rengi değişir.
  await page.click('#rail .rb.gok');
  if (await page.evaluate(() => document.querySelector('#gok-pop .pi[data-v="renk"]').classList.contains('on'))) await page.click('#gok-pop .pi[data-v="hdri"] > button');
  await page.click('#gok-pop .pi[data-v="renk"] > button'); await page.waitForTimeout(100);
  await page.fill('#renk-pop .alan.hex input', '#336699');
  r.secici = await page.evaluate(() => { const p = document.getElementById('renk-pop').getBoundingClientRect(), e = document.querySelector('#gok-pop .pi[data-v="renk"] > button'), b0 = e.getBoundingClientRect(), s = document.getElementById('gok-pop').getBoundingClientRect();
    return [window.lens.env.settings.color, Math.round(p.right - s.right) + '|' + Math.round(p.width) + 'x' + Math.round(p.height), Math.round(s.top - p.bottom), document.querySelectorAll('#renk-pop .pal-k use[href="#i-palet"]').length,
      [...document.querySelectorAll('#renk-pop .alan input')].map((i) => i.value).join('/'), getComputedStyle(e).backgroundColor]; });
  await page.fill('#renk-pop .alan.g input', '200');
  r.rgbYaz = await page.evaluate(() => window.lens.env.settings.color);
  const acik1 = await page.evaluate(() => document.querySelector('#renk-pop .acik > .tk').dataset.c);
  await page.click('#renk-pop .acik > .tk');
  r.ton = await page.evaluate((a) => { const s = document.querySelector('#renk-pop .tk.secili'); return [document.querySelectorAll('#renk-pop .tk').length, s.classList.contains('on'), window.lens.env.settings.color === a, s.dataset.c === a, document.querySelector('#renk-pop .acik > .tk').dataset.c !== a]; }, acik1);
  // Ok tuşları: SV'ye tıklanınca tutamak turuncu halkalı, → doygunluğu %2 artırır; Esc bırakır, panel açık kalır.
  const svK = await (await page.$('#renk-pop .sv')).boundingBox();
  await page.mouse.click(svK.x + svK.width * 0.5, svK.y + svK.height * 0.5);
  const okOnce = await page.evaluate(() => window.lens.env.settings.color);
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('Shift+ArrowUp');
  r.oklar = await page.evaluate((o) => [document.querySelector('#renk-pop .sv > i').classList.contains('etkin'), window.lens.env.settings.color !== o, document.querySelector('#renk-pop .alan.hex input').value === window.lens.env.settings.color.toUpperCase()], okOnce);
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
    && r.ozel[0] === 'Özel konum' && r.ozel[1] && r.suIzle && r.renk === '#123456' && r.secici.join() === '#336699,0|234x305,4,1,51/102/153/#336699,rgb(51, 102, 153)' && r.rgbYaz === '#33c899' && r.ton.join() === '8,true,true,true,true' && r.pipet.join() === 'true,true,false' && r.oklar.join() === 'true,true,true' && r.okBirak.join() === 'true,true' && r.seciciKapandi && r.gunesYazisi && r.stil === '120,130,90' && errs.length === 0;
  console.log(JSON.stringify({ ...r, errs, ok }));
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
