// Açılış ve Güneş şeridi listeleri (Özcan 04.12 05:14): her açılış varsayılan görüntüyle başlar, önceki
// oturumun/modelin ayarı gelmez; Ay ve İl listeleri Sahne listesi gibi açılır, tekerlekle seçilir.
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  const ac = async () => {
    await page.goto('http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/');
    await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
    await page.waitForTimeout(1500); // ilk ortam mesajı
  };
  await ac();
  const r = {};
  // Ayarları değiştir, SketchUp'a gitsin (800 ms), sonra yeniden aç.
  await page.evaluate(() => { const e = window.lens.env; e.applyTime('aksam'); e.applyWeather('yagmur'); e.set({ exposure: 1, skyPower: 1.6, north: 25 }); localStorage.setItem('lens.kenar', 'yok'); });
  await page.waitForTimeout(1500);
  await ac();
  r.acilis = await page.evaluate(() => { const s = window.lens.env.settings; return { zaman: s.zaman, hava: s.hava, exposure: s.exposure, sky: s.sky, skyPower: s.skyPower, north: s.north, city: s.city,
    turuncu: [...document.querySelectorAll('#rail .rb.degisti, #rail-alt .rb.degisti')].map((b) => b.className) }; });
  r.varsayilan = await page.evaluate(() => ({ golge: document.getElementById('c-shadows').checked, gorSecimYok: !document.querySelector('#goruntu-pop .pi.on'),
    gorTuruncuDegil: !document.querySelector('#rail .rb.goruntu').classList.contains('degisti'), kip: window.lens.pixelRatio }));
  r.varsayilanOk = r.varsayilan.golge && r.varsayilan.gorSecimYok && r.varsayilan.gorTuruncuDegil;
  r.acilisOk = r.acilis.zaman === 'ogle' && r.acilis.hava === '' && r.acilis.exposure === 0 && r.acilis.sky === 'fiziksel' && r.acilis.skyPower === 1 && r.acilis.city === 'İstanbul'
    && Math.round(r.acilis.north) === 25 /* modelin kuzeyi kalır */ && r.acilis.turuncu.length === 0 /* açılışta hiçbir düğme turuncu değil (Özcan 04.12 06:01) */;
  await page.evaluate(() => localStorage.removeItem('lens.kenar'));
  await page.evaluate(() => window.lens.env.set({ north: 0 }));
  // Ay ve İl listeleri
  await page.click('#rail .rb.saat'); await page.waitForTimeout(200);
  const ay0 = await page.evaluate(() => window.lens.env.settings.month);
  await page.hover('#e-month'); await page.mouse.wheel(0, ay0 === 12 ? -100 : 100); await page.waitForTimeout(150);
  const ay1 = await page.evaluate(() => window.lens.env.settings.month);
  r.tekerlek = Math.abs(ay1 - ay0) === 1;
  await page.click('#e-city'); await page.waitForTimeout(200);
  r.liste = await page.evaluate(() => { const l = [...document.querySelectorAll('.ac-liste')].find((x) => !x.classList.contains('hidden')); if (!l) return null;
    const q = l.getBoundingClientRect(), s = document.getElementById('e-city').getBoundingClientRect(), row = l.querySelector('.sn').getBoundingClientRect();
    const st = getComputedStyle(document.documentElement).getPropertyValue('--k3');
    return { n: l.children.length, w: Math.round(q.width), satir: Math.round(row.height), altta: q.top >= s.bottom, secili: l.querySelector('.sn.a')?.textContent }; });
  r.listeOk = !!r.liste && r.liste.n === 26 && r.liste.satir >= 16 && r.liste.satir <= 30 && r.liste.secili === 'İstanbul';
  const yer = await page.evaluate(() => { const l = [...document.querySelectorAll('.ac-liste')].find((x) => !x.classList.contains('hidden')); const q = l.children[1].getBoundingClientRect(); return [q.x + 30, q.y + q.height / 2]; });
  await page.mouse.click(yer[0], yer[1]); await page.waitForTimeout(150);
  r.secim = await page.evaluate(() => [window.lens.env.settings.city, [...document.querySelectorAll('.ac-liste')].every((x) => x.classList.contains('hidden'))]);
  r.secimOk = r.secim[0] === 'Ankara' && r.secim[1];
  await page.evaluate((m) => { const e = window.lens.env; e.set({ month: m, city: 'İstanbul', lat: 41.01, lon: 28.98, tz: 3 }); }, ay0);
  r.errs = errs;
  r.ok = errs.length === 0 && r.varsayilanOk && r.acilisOk && r.tekerlek && r.listeOk && r.secimOk;
  console.log(JSON.stringify(r, null, 1));
  await browser.close();
  process.exit(r.ok ? 0 : 1);
})();
