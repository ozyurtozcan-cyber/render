// Kütüphane v1 Adım 3-5 (Nesne, Aydınlatma, Cephe kaplama): paneller, hayalet, yerleştirme kipleri, takım +1,
// armatür ve gece, cephe kaplaması. Demo sunucu (sahte SketchUp) gerekir: LENS_PORT (varsayılan 8765).
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const hatalar = [];
  page.on('pageerror', (e) => hatalar.push(e.message));
  await page.goto('http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/');
  await page.waitForFunction(() => window.lens && window.lens.batch.builds > 0, null, { timeout: 30000 });
  await page.waitForTimeout(1500); // dosya değişince demo sunucu bir kez yeniler
  await page.waitForFunction(() => window.lens && window.lens.batch.builds > 0, null, { timeout: 30000 });
  const r = {};
  const bekle = (ms) => page.waitForTimeout(ms);
  const kartlar = () => page.evaluate(() => [...document.querySelectorAll('#kutup-panel .kp-kart')].map((k) => k.dataset.a));
  const view = await page.evaluate(() => { const b = document.getElementById('view').getBoundingClientRect(); return { x: b.left + b.width * 0.62, y: b.top + b.height * 0.72 }; });
  const sonuclar = [];
  await page.exposeFunction('__sonuc', (m) => sonuclar.push(m));
  await page.evaluate(() => {
    const k = window.lens.kutuphane, eski = k.sonuc;
    k.sonuc = (m) => { window.__sonuc(m); return eski(m); };
  });
  // Modelin döşemesinde, panelin altında kalmayan bir nokta (1.2.3: Lens nesneleri SketchUp'ta ışın almaz).
  const zeminNoktasi = () => page.evaluate(() => {
    const b = document.getElementById('view').getBoundingClientRect();
    for (const [x, y] of [[-3, -2], [-2, -2.5], [0, -2.5], [2, -2.7], [3, -2], [3.5, 0]]) {
      const v = new (window.lens.camera.position.constructor)(x, y, 0).project(window.lens.camera);
      const sx = b.left + (v.x + 1) / 2 * b.width, sy = b.top + (1 - v.y) / 2 * b.height;
      const k = window.lens.pickAt(sx, sy);
      if (document.elementFromPoint(sx, sy)?.id === 'view' && k && Math.abs(k.z) < 0.01) return { x: sx, y: sy };
    }
    return null;
  });
  const sonucBekle = async (t, n = 1) => { for (let i = 0; i < 60 && sonuclar.filter((m) => m.t === t).length < n; i++) await bekle(100); return sonuclar.filter((m) => m.t === t).slice(-1)[0]; };

  await page.click('#b-kutup');
  await page.click('#kutup-serit .rb[data-k="nesne"]');
  r.nesneKat = await page.evaluate(() => [...document.querySelectorAll('#kutup-panel .kp-ust .kp-kat')].map((b) => b.dataset.k).join());
  const bitki = await kartlar();
  r.bitkiSayi = bitki.length;
  r.takimArti = await page.evaluate(() => document.querySelectorAll('#kutup-panel .kp-arti').length);
  for (let i = 0; i < 50 && (await page.evaluate(() => document.querySelectorAll('#kutup-panel .kp-kart img').length)) < 10; i++) await bekle(100);
  r.resimler = await page.evaluate(() => document.querySelectorAll('#kutup-panel .kp-kart img').length);
  r.genislik = await page.evaluate(() => Math.round(document.getElementById('kutup-panel').getBoundingClientRect().width));

  // Tek tek: çınar.
  const defs0 = await page.evaluate(() => window.lens.defs.size);
  await page.click('#kutup-panel .kp-kart[data-a="n:nesne/lens/cinar"]');
  await page.mouse.move(view.x, view.y, { steps: 3 });
  await bekle(150);
  r.hayalet = await page.evaluate(() => window.lens.yer.liste.length);
  r.imlec = await page.evaluate(() => document.body.classList.contains('kp-yer'));
  await page.mouse.click(view.x, view.y);
  r.tek = (await sonucBekle('nesne_sonuc'))?.ok;
  await bekle(800);
  // 1.2.3: varsayılan yalnız Lens'te (SketchUp tanımı eklenmez, Lens kendisi çizer).
  r.tanimGeldi = (await page.evaluate(() => window.lens.lensNesne.sayi)) >= 1 && (await page.evaluate(() => window.lens.defs.size)) === defs0;
  // R döndürür.
  await page.keyboard.press('r');
  r.donus = await page.evaluate(() => window.lens.yer.durum.aci);

  // Çizgi boyunca: iki nokta, tekerlek aralığı değiştirir, sağ tık yerleştirir.
  await page.click('#kutup-panel .kp-alt .kp-kat[data-tip="Çizgi boyunca"]');
  await page.mouse.click(view.x - 200, view.y);
  await page.mouse.move(view.x + 150, view.y - 20, { steps: 4 });
  await bekle(150);
  const n1 = await page.evaluate(() => window.lens.yer.liste.length);
  for (let i = 0; i < 8; i++) await page.mouse.wheel(0, 120);
  await bekle(150);
  const n2 = await page.evaluate(() => window.lens.yer.liste.length);
  r.cizgiOnizleme = [n1, n2];
  r.etiket = await page.evaluate(() => document.getElementById('yer-etiket').textContent);
  await page.mouse.click(view.x + 150, view.y - 20);
  await page.mouse.click(view.x + 150, view.y - 20, { button: 'right' });
  r.cizgi = (await sonucBekle('nesne_sonuc', 2))?.ok;

  // Alan doldur.
  await page.click('#kutup-panel .kp-alt .kp-kat[data-tip="Alan doldur"]');
  for (const [dx, dy] of [[-250, 40], [100, 40], [120, 120], [-260, 120]]) await page.mouse.click(view.x + dx, view.y + dy);
  await page.mouse.move(view.x - 255, view.y + 118);
  for (let i = 0; i < 20 && (await page.evaluate(() => window.lens.yer.liste.length)) < 4; i++) await page.mouse.wheel(0, 120);
  await bekle(150);
  r.alanOnizleme = await page.evaluate(() => window.lens.yer.liste.length);
  await page.keyboard.press('Enter');
  r.alan = (await sonucBekle('nesne_sonuc', 3))?.ok;
  await page.keyboard.press('Escape');
  r.escBirakir = await page.evaluate(() => !window.lens.yer.aktif);

  // Kalabalık: tek tıkla 5 kişi, sağ tık +1, Shift+sağ tık −1.
  await page.click('#kutup-panel .kp-ust .kp-kat[data-k="insan"]');
  await page.click('#kutup-panel .kp-kart[data-a="n:takim/kalabalik"]');
  await page.mouse.move(view.x - 100, view.y + 60, { steps: 3 });
  await bekle(150);
  r.kalabalikOnizleme = await page.evaluate(() => window.lens.yer.liste.length);
  await page.mouse.click(view.x - 100, view.y + 60);
  await sonucBekle('nesne_sonuc', 4);
  await page.mouse.click(view.x + 200, view.y - 100, { button: 'right' });
  await sonucBekle('nesne_sonuc', 5);
  const artti = await page.evaluate(() => window.lens.yer.durum.takim?.n);
  await page.keyboard.down('Shift');
  await page.mouse.click(view.x + 200, view.y - 100, { button: 'right' });
  await page.keyboard.up('Shift');
  await sonucBekle('nesne_sonuc', 6);
  r.kalabalik = [artti, await page.evaluate(() => window.lens.yer.durum.takim?.n)];
  // Mevsim tek tuş.
  await page.click('#kutup-panel .kp-mevsim');
  await bekle(400);
  r.mevsim = await page.evaluate(() => document.querySelector('#kutup-panel .kp-mevsim span').textContent);
  await page.click('#kutup-panel .kp-mevsim');
  await page.click('#kutup-panel .kp-mevsim');
  await page.keyboard.press('Escape');

  // Aydınlatma: 5 tür, Kelvin şeridi, Güç/Işın/Gece pencere; spot tavana.
  await page.click('#kutup-serit .rb[data-k="aydinlatma"]');
  r.isikKat = await page.evaluate(() => [...document.querySelectorAll('#kutup-panel .kp-ust .kp-kat')].map((b) => b.dataset.k).join());
  r.kelvin = await page.evaluate(() => [...document.querySelectorAll('#kutup-panel .kp-kelvin button')].map((b) => b.textContent).join('|'));
  r.isikCubuk = await page.evaluate(() => [...document.querySelectorAll('#kutup-panel .fill span')].map((s) => s.textContent).join());
  await page.click('#kutup-panel .kp-kelvin button:nth-child(2)');
  await page.click('#kutup-panel .kp-kart[data-a="n:isik/lens/spot"]');
  const zs = await zeminNoktasi();
  await page.mouse.move(zs.x, zs.y, { steps: 2 });
  await page.mouse.click(zs.x, zs.y);
  r.spot = (await sonucBekle('nesne_sonuc', 7))?.ok;
  await bekle(800);
  r.armatur = await page.evaluate(() => window.lens.isiklar.sayi);
  await page.keyboard.press('Escape');

  // Cephe: dört katman; kompozit zemine.
  await page.click('#kutup-serit .rb[data-k="cephe"]');
  r.katman = await page.evaluate(() => [...document.querySelectorAll('#kutup-panel .kp-ust .kp-kat')].map((b) => b.dataset.k).join());
  const ck = await kartlar();
  r.kaplamaKart = ck.filter((a) => a.startsWith('u:')).length;
  await page.click('#kutup-panel .kp-kart[data-a="u:cephe/lens/kompozit-antrasit"]');
  const zk = await zeminNoktasi();
  await page.mouse.move(zk.x, zk.y, { steps: 2 });
  await page.mouse.click(zk.x, zk.y);
  r.kaplama = (await sonucBekle('mat_sonuc'))?.ok;
  await bekle(600);
  r.kaplamaDerz = await page.evaluate(() => !document.querySelector('#kutup-panel .kp-alt .fill:nth-of-type(1)')?.classList.contains('kapali'));
  await page.click('#kutup-panel .kp-ust .kp-kat[data-k="bolme"]');
  r.bolmeNot = await page.evaluate(() => !!document.querySelector('#kutup-panel .kp-not'));

  r.hatalar = hatalar;
  r.ok = r.nesneKat === 'bitki,insan,arac,sokak,deniz,park' && r.bitkiSayi >= 12 && r.takimArti >= 2 && r.resimler >= 10 && r.genislik >= 400
    && r.hayalet === 1 && r.imlec && r.tek && r.tanimGeldi && r.donus === 45
    && r.cizgiOnizleme[0] >= 1 && r.cizgiOnizleme[1] > r.cizgiOnizleme[0] && /×/.test(r.etiket) && r.cizgi
    && r.alanOnizleme >= 3 && r.alan && r.escBirakir
    && r.kalabalikOnizleme === 5 && r.kalabalik[0] === 6 && r.kalabalik[1] === 5 && r.mevsim === 'Sonbahar'
    && r.isikKat === 'spot,nokta,serit,panel,dis' && r.kelvin.split('|').length === 7 && r.spot && r.armatur >= 1
    && r.katman === 'mantolama,siva,bolme,kaplama' && r.kaplamaKart >= 8 && r.kaplama && r.kaplamaDerz && r.bolmeNot && !hatalar.length;
  console.log(JSON.stringify(r, null, 1));
  await browser.close();
  process.exit(r.ok ? 0 : 1);
})();
