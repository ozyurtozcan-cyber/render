// Açılış ve Güneş şeridi listeleri: 1.3.2 (Özcan 09.12) yeniden açılış son görüntüyle başlar (eski kural 04.12: her
// açılış varsayılan); Ay ve İl listeleri Sahne listesi gibi açılır, tekerlekle seçilir.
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
  // 1.3.2 (Özcan 09.12 21:51 "kaydedilenle başlasın"): yeniden açılınca son görüntüyle başlar (fabrika görüntüsü yalnız
  // kaydedilmemiş yeni modelde); değişen menüler turuncu.
  r.acilisOk = r.acilis.zaman === 'aksam' && r.acilis.hava === 'yagmur' && r.acilis.exposure === 1 && r.acilis.skyPower === 1.6 && r.acilis.city === 'İstanbul'
    && Math.round(r.acilis.north) === 25 && ['saat', 'hava', 'ayar'].every((k) => r.acilis.turuncu.includes(`rb ${k} degisti`));
  // Sonraki denemeler fabrika görüntüsünden başlasın.
  await page.evaluate(() => { const e = window.lens.env; e.applyTime('ogle'); e.applyWeather(''); e.set({ exposure: 0, skyPower: 1 }); });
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
  // Düğme dengesi (Özcan 04.12 07:10-07:32): FPS ipucu üstte yalnız "Kare sınırı N"; FPS üstüne gelince vurgu kutusu;
  // düğme kuralı: silik / üstüne gelince kalın çizgi; %175 ölçekte kenarlık tam piksel, düğme kabında dört yan eşit.
  await page.mouse.move(600, 300); await page.hover('#s-fps'); await page.waitForTimeout(400);
  r.fps = await page.evaluate(() => { const t = document.getElementById('rail-tip'), f = document.getElementById('s-fps'), c = document.getElementById('corner');
    return { yazi: t.textContent, ust: t.getBoundingClientRect().bottom <= c.getBoundingClientRect().top, kutu: getComputedStyle(f).backgroundColor !== 'rgba(0, 0, 0, 0)' }; });
  r.fpsOk = /^Kare S[ıI]n[ıI]r[ıI]$/i.test(r.fps.yazi) && r.fps.ust && r.fps.kutu;
  await page.mouse.move(600, 300); await page.hover('#b-info'); await page.waitForTimeout(250);
  r.kural = await page.evaluate(() => { const w = (s) => getComputedStyle(document.querySelector(s + ' svg')).strokeWidth; return { ustunde: w('#b-info'), silik: w('#b-test'), renk: getComputedStyle(document.getElementById('b-test')).color === getComputedStyle(document.documentElement).getPropertyValue('--mut').trim().replace(/^#(..)(..)(..)$/, (m, a, b, c) => `rgb(${parseInt(a, 16)}, ${parseInt(b, 16)}, ${parseInt(c, 16)})`) }; });
  r.kuralOk = r.kural.ustunde === '2.75px' && r.kural.silik === '2px' && r.kural.renk;
  const p2 = await browser.newPage({ viewport: { width: 1463, height: 843 }, deviceScaleFactor: 1.75 });
  await p2.goto('http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/');
  await p2.waitForFunction(() => window.lens && window.lens.defs.size >= 5, null, { timeout: 20000 });
  r.piksel = await p2.evaluate(() => { const d = devicePixelRatio, K = document.getElementById('rail-alt').getBoundingClientRect(), B = document.querySelector('#rail-alt .rb').getBoundingClientRect();
    return { kenar: parseFloat(getComputedStyle(document.getElementById('rail-alt')).borderTopWidth) * d, yanlar: [B.left - K.left, K.right - B.right, B.top - K.top, K.bottom - B.bottom].map((v) => +(v * d).toFixed(2)) }; });
  await p2.close();
  r.pikselOk = Number.isInteger(r.piksel.kenar) && new Set(r.piksel.yanlar).size === 1;
  r.errs = errs;
  r.ok = errs.length === 0 && r.varsayilanOk && r.acilisOk && r.tekerlek && r.listeOk && r.secimOk && r.fpsOk && r.kuralOk && r.pikselOk;
  console.log(JSON.stringify(r, null, 1));
  await browser.close();
  process.exit(r.ok ? 0 : 1);
})();
