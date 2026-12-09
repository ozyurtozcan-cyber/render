// 1.3.0 Çevre (OpenStreetMap): Kütüphane > Çevre panelinde konum yazılır, İndir'e basılır; yollar, kaldırımlar,
// yeşil alanlar ve binalar Lens'te çizilir, .skp notuna (lens_cevre) yazılır, sayfa yenilenince geri gelir; modelin
// alanındaki binalar gizlenir; katman düğmesi gizler; Sil kaldırır, Ctrl+Z yerine yok (Ruby testinde); SketchUp'a
// gönder grup yapar. Overpass bulutta kapalı: istek yapay veriyle (osm_ornek.js) karşılanır.
// Demo sunucu gerekir: LENS_PORT (varsayılan 8765). CEVRE_EKRAN=yol: ekran görüntüsü.
const { chromium } = require('playwright');
const { osmOrnek } = require('./osm_ornek.js');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const hatalar = [];
  page.on('pageerror', (e) => hatalar.push(e.message));
  let istek = 0;
  await page.route(/overpass/, async (route) => {
    istek++;
    const body = route.request().postData() || '';
    const q = decodeURIComponent(body.replace(/^data=/, '').replace(/\+/g, ' '));
    const m = /\((-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)\)/.exec(q);
    const lat = (+m[1] + +m[3]) / 2, lon = (+m[2] + +m[4]) / 2;
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(osmOrnek(lat, lon, 250)) });
  });
  const url = 'http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/';
  const hazir = async () => {
    await page.waitForFunction(() => window.lens && window.lens.batch.builds > 0, null, { timeout: 30000 });
    await page.waitForTimeout(800);
  };
  await page.goto(url);
  await hazir();
  const r = {};
  const bekle = (ms) => page.waitForTimeout(ms);
  // Önceki çalıştırmadan kalan çevre varsa kaldır.
  if (await page.evaluate(() => !!window.lens.cevre.mevcut)) { await page.evaluate(() => window.lens.cevreApi.sil()); await bekle(500); }

  await page.click('#b-kutup');
  await page.click('#kutup-serit .rb[data-k="cevre"]');
  r.panel = await page.evaluate(() => !!document.querySelector('#kutup-panel.kp-cevre input'));
  await page.fill('#kutup-panel .kp-konum input', 'https://www.google.com/maps/place/x/@41.04,29.00,17z/data=!3d41.0422!4d29.0083');
  r.not = await page.textContent('#kutup-panel .kp-konum small');
  await page.click('#kutup-panel .kp-sec[data-r="250"]');
  const t0 = Date.now();
  await page.click('#kutup-panel .kp-indir');
  await page.waitForFunction(() => window.lens.cevre.kok.children.length > 0, null, { timeout: 10000 });
  r.sure_ms = Date.now() - t0;
  await bekle(400);
  r.istek = istek;
  r.ozet = await page.evaluate(() => window.lens.cevre.ozet);
  r.ucgen = await page.evaluate(() => window.lens.cevre.ucgen);
  r.gizli = await page.evaluate(() => window.lens.cevre.gizli);
  r.katmanlar = await page.evaluate(() => window.lens.cevre.kok.children.map((c) => c.name));
  r.durum = await page.textContent('#kutup-panel .kp-cdurum');
  r.renkli = await page.evaluate(() => document.getElementById('b-kutup').classList.contains('degisti'));
  r.konumYazi = await page.inputValue('#kutup-panel .kp-konum input');
  if (process.env.CEVRE_EKRAN) {
    await page.click('#b-kutup'); // panel kapansın
    await page.evaluate(() => {
      const L = window.lens, cam = L.camera;
      L.controls.enabled = true;
      cam.position.set(-160, -210, 140); L.controls.target.set(0, 0, 0); cam.up.set(0, 0, 1); cam.lookAt(0, 0, 0);
      L.controls.update?.();
    });
    await bekle(1500);
    await page.screenshot({ path: process.env.CEVRE_EKRAN });
    await page.click('#b-kutup');
  }
  // Sayfa yenilenince SketchUp'taki nottan geri gelir.
  await page.reload();
  await hazir();
  await page.waitForFunction(() => window.lens.cevre.kok.children.length > 0, null, { timeout: 10000 }).catch(() => {});
  r.yenidenGeldi = await page.evaluate(() => window.lens.cevre.ozet?.bina || 0);
  // Katman: binaları gizle.
  await page.click('#b-kutup');
  await page.click('#kutup-serit .rb[data-k="cevre"]');
  await page.click('#kutup-panel .kp-ckat[data-k="bina"]');
  r.binaGizli = await page.evaluate(() => window.lens.cevre.kok.children.find((c) => c.name === 'cevre-bina')?.visible === false);
  await page.click('#kutup-panel .kp-ckat[data-k="bina"]');
  // SketchUp'a gönder: SketchUp'ta "Lens · Çevre" grubu, Lens'teki not silinir.
  const say = () => page.evaluate(() => { let n = 0; window.lens.world.traverse((o) => { if (o.isMesh || o.isBatchedMesh) n++; }); return [window.lens.defs.size, n]; });
  const defs0 = await say();
  await page.click('#kutup-panel .kp-cgonder');
  await page.waitForFunction(() => !window.lens.cevre.mevcut, null, { timeout: 15000 }).catch(() => {});
  await bekle(2500);
  r.gonderildi = await page.evaluate(() => !window.lens.cevre.mevcut);
  const defs1 = await say();
  r.sketchupTanim = [defs0, defs1]; // sahte SketchUp yeni grupların tanımını göndermiyor; grup Ruby testinde (sync_test) sınanır
  r.flash = await page.evaluate(() => document.getElementById('flash')?.textContent || '');
  r.hatalar = hatalar;
  console.log(JSON.stringify(r, null, 1));
  const ok = r.panel && r.istek >= 1 && r.ozet?.bina > 40 && r.yenidenGeldi === r.ozet.bina && r.binaGizli && r.gonderildi && /gönderilemedi/i.test(r.flash) === false && /geçti/i.test(r.flash) && !hatalar.length;
  console.log(ok ? 'GEÇTİ' : 'KALDI');
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
