// 1.3.3 Çevre binalarına görünüm (Özcan 10.12 "diğer binalara görsel atamak"): Cephe (varsayılan) pencereli cephe
// ve çatı çizer, Kütle sade beyaz; seçim modele yazılır. Boya kovası çevre binasına uygulanır (tek bina, Shift:
// hepsi, Silgi kaldırır); SketchUp'a gönderide duvar malzemesi gider. Overpass yapay veriyle (osm_ornek.js).
// Demo sunucu gerekir: LENS_PORT (varsayılan 8765). CEPHE_EKRAN=klasör: gündüz / gece / boyalı / kütle görüntüleri.
const { chromium } = require('playwright');
const { osmOrnek } = require('./osm_ornek.js');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const hatalar = [];
  page.on('pageerror', (e) => hatalar.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && /GL|shader|program/i.test(m.text())) hatalar.push(m.text()); });
  await page.route(/overpass/, async (route) => {
    const q = decodeURIComponent((route.request().postData() || '').replace(/^data=/, '').replace(/\+/g, ' '));
    const m = /\((-?[\d.]+),(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)\)/.exec(q);
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(osmOrnek((+m[1] + +m[3]) / 2, (+m[2] + +m[4]) / 2, 250)) });
  });
  const url = 'http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/';
  const bekle = (ms) => page.waitForTimeout(ms);
  const hazir = async () => { await page.waitForFunction(() => window.lens && window.lens.batch.builds > 0, null, { timeout: 30000 }); await bekle(800); };
  await page.goto(url);
  await hazir();
  const r = {};
  if (await page.evaluate(() => !!window.lens.cevre.mevcut)) { await page.evaluate(() => window.lens.cevreApi.sil()); await bekle(500); }
  await page.click('#b-kutup');
  await page.click('#kutup-serit .rb[data-k="cevre"]');
  await page.fill('#kutup-panel .kp-konum input', '41.0422, 29.0083');
  await page.click('#kutup-panel .kp-sec[data-r="250"]');
  await page.click('#kutup-panel .kp-indir');
  await page.waitForFunction(() => window.lens.cevre.kok.children.length > 0, null, { timeout: 10000 });
  await bekle(500);
  const adlar = () => page.evaluate(() => window.lens.cevre.kok.children.map((c) => c.name));
  r.cepheAdlar = await adlar();
  r.cepheVar = r.cepheAdlar.some((a) => a.startsWith('cevre-cephe')) && r.cepheAdlar.includes('cevre-cati') && !r.cepheAdlar.includes('cevre-bina');
  r.cepheDugme = await page.evaluate(() => { const b = document.querySelector('#kutup-panel .kp-cgor .kp-sec[data-g="cephe"]'); return b.classList.contains('secili') && !b.classList.contains('on'); });
  r.ucgenCephe = await page.evaluate(() => window.lens.cevre.ucgen);
  r.uv = await page.evaluate(() => { const m = window.lens.cevre.kok.children.find((c) => c.name.startsWith('cevre-cephe')); return !!(m.geometry.attributes.uv && m.geometry.attributes.color); });
  // Kurulum süresi (hız): aynı veriyle yeniden çizim.
  r.kurulum_ms = await page.evaluate(async () => {
    const c = window.lens.cevre, d = c.mevcut;
    const t0 = performance.now();
    c.veri(d);
    await new Promise((ok) => requestAnimationFrame(() => ok()));
    return +(performance.now() - t0).toFixed(1);
  });
  const kamera = () => page.evaluate(() => {
    const L = window.lens, cam = L.camera;
    cam.position.set(-75, -150, 45); L.controls.target.set(-20, -40, 8); cam.up.set(0, 0, 1); cam.lookAt(-20, -40, 8);
    L.controls.update?.();
  });
  const ekran = process.env.CEPHE_EKRAN;
  if (ekran) {
    await page.click('#b-kutup');
    await kamera();
    await bekle(1500);
    await page.screenshot({ path: `${ekran}/cephe_gunduz.png` });
    await page.evaluate(() => { document.querySelector('[aria-label="Ton: Sinematik"]').click(); window.lens.env.applyTime('gece'); });
    await bekle(2500);
    await page.screenshot({ path: `${ekran}/cephe_gece.png` });
    await page.evaluate(() => { document.querySelector('[aria-label="Ton: SketchUp Gibi"]').click(); window.lens.env.applyTime('ogle'); });
    await page.click('#b-kutup');
    await page.click('#kutup-serit .rb[data-k="cevre"]');
  }
  // Kütle: beyaz tek çizim, seçim turuncu, modele yazılır (yenileyince kalır).
  await page.click('#kutup-panel .kp-cgor .kp-sec[data-g="kutle"]');
  await bekle(300);
  r.kutleAdlar = await adlar();
  r.kutle = r.kutleAdlar.includes('cevre-bina') && !r.kutleAdlar.some((a) => a.startsWith('cevre-cephe'));
  r.kutleDugme = await page.evaluate(() => document.querySelector('#kutup-panel .kp-cgor .kp-sec[data-g="kutle"]').classList.contains('on'));
  r.ucgenKutle = await page.evaluate(() => window.lens.cevre.ucgen);
  if (ekran) {
    await page.click('#b-kutup'); await kamera(); await bekle(1200);
    await page.screenshot({ path: `${ekran}/kutle.png` });
    await page.click('#b-kutup'); await page.click('#kutup-serit .rb[data-k="cevre"]');
  }
  await page.reload();
  await hazir();
  await page.waitForFunction(() => !!window.lens.cevre.mevcut, null, { timeout: 10000 });
  r.kutleKaldi = await page.evaluate(() => window.lens.cevreApi.gorunum() === 'kutle');
  await page.evaluate(() => window.lens.cevreApi.gorunum('cephe'));
  await bekle(300);

  // Boya: Çevre panelindeki boya düğmesi Malzeme panelini açar; model malzemesi kartı; binaya tıkla.
  await page.click('#b-kutup');
  await page.click('#kutup-serit .rb[data-k="cevre"]');
  await page.click('#kutup-panel .kp-cboya');
  r.malzemeAcildi = await page.evaluate(() => window.lens.kutuphane.bolum === 'malzeme');
  const kart = await page.evaluate(() => {
    const L = window.lens;
    const k = [...document.querySelectorAll('#kutup-panel .kp-kart[data-a^="m:"]')].map((e) => e.dataset.a);
    return k.find((a) => { const m = L.materials.get(a.slice(2)); return m && !m.transparent && !m.map; }) || k[0] || null;
  });
  r.kart = kart;
  await page.click(`#kutup-panel .kp-kart[data-a="${kart}"]`);
  await kamera();
  await bekle(600);
  const nokta = await page.evaluate(() => {
    const A = window.lens.cevreApi;
    const cv = document.querySelector('canvas');
    for (let y = 250; y < 650; y += 20) for (let x = 1150; x > 300; x -= 20) {
      if (document.elementFromPoint(x, y) !== cv || document.elementFromPoint(x - 6, y - 6) !== cv) continue;
      const i = A.binaAt(x, y);
      if (i >= 0 && A.binaAt(x + 4, y + 4) === i && A.binaAt(x - 4, y - 4) === i) return { x, y, i };
    }
    return null;
  });
  r.nokta = nokta;
  const kayitSayisi = () => page.evaluate(() => window.__cevreKayit || 0);
  await page.evaluate(() => { const ws = WebSocket.prototype.send; WebSocket.prototype.send = function (d) { if (String(d).includes('"cevre_kaydet"')) window.__cevreKayit = (window.__cevreKayit || 0) + 1; return ws.call(this, d); }; });
  await page.mouse.click(nokta.x, nokta.y);
  await bekle(400);
  r.tekBoya = await page.evaluate(([i, k]) => { const v = window.lens.cevre.mevcut; return v.bm && v.bm[i] === k && !v.bh; }, [nokta.i, kart]);
  r.boyaCizim = (await adlar()).includes('cevre-boya');
  r.kaydedildi = (await kayitSayisi()) >= 1;
  r.boyaDugmeRenkli = await page.evaluate(() => { document.querySelector('#kutup-serit .rb[data-k="cevre"]').click(); return document.querySelector('#kutup-panel .kp-cboya').classList.contains('on'); });
  await page.click('#kutup-panel .kp-cboya');
  await page.click(`#kutup-panel .kp-kart[data-a="${kart}"]`);
  if (ekran) {
    await page.keyboard.down('Shift'); await page.mouse.click(nokta.x, nokta.y); await page.keyboard.up('Shift');
    await bekle(300);
    await page.click('#b-kutup'); await kamera(); await bekle(1200);
    await page.screenshot({ path: `${ekran}/boyali.png` });
    await page.click('#b-kutup'); await page.click('#kutup-serit .rb[data-k="malzeme"]');
    await page.click(`#kutup-panel .kp-kart[data-a="${kart}"]`);
  }
  await page.keyboard.down('Shift');
  await page.mouse.click(nokta.x, nokta.y);
  await page.keyboard.up('Shift');
  await bekle(300);
  r.hepsiBoya = await page.evaluate((k) => { const v = window.lens.cevre.mevcut; return v.bh === k && !v.bm; }, kart);
  // SketchUp'a gönderide duvar malzemesi (boyalı: mat).
  r.gonderi = await page.evaluate((k) => { const g = window.lens.cevre.gonderi(); return g.bm.length === g.bina.length && g.bm.every((d) => d && d.mat === k.slice(2)); }, kart);
  // Silgi + Shift: hepsi kalkar; gönderide Cephe rengi.
  await page.click('#kutup-panel .kp-silgi');
  await page.keyboard.down('Shift');
  await page.mouse.click(nokta.x, nokta.y);
  await page.keyboard.up('Shift');
  await bekle(300);
  r.silindi = await page.evaluate(() => { const v = window.lens.cevre.mevcut; return !v.bh && !v.bm; });
  r.gonderiRenk = await page.evaluate(() => window.lens.cevre.gonderi().bm.every((d) => Array.isArray(d?.renk)));
  // Modeldeki yüzeye tıklama SketchUp'a gider (çevre boyanmaz).
  r.hatalar = hatalar;
  r.ok = r.cepheVar && r.cepheDugme && r.uv && r.kutle && r.kutleDugme && r.kutleKaldi && r.malzemeAcildi && !!kart && !!nokta
    && r.tekBoya && r.boyaCizim && r.kaydedildi && r.boyaDugmeRenkli && r.hepsiBoya && r.gonderi && r.silindi && r.gonderiRenk && !hatalar.length;
  console.log(JSON.stringify(r, null, 1));
  await page.evaluate(() => window.lens.cevreApi.sil());
  await bekle(300);
  await browser.close();
  process.exit(r.ok ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
