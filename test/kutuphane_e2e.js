// Kütüphane iskeleti (v1.0): sol üst düğme, dikey şerit, panel, Esc, üst çubuk. Sunucu APPDATA ile örnek katalog
// verilerek açılırsa (16 malzeme) panel sayıyı gösterir; katalog yoksa "henüz yok".
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 760 } });
  const hatalar = []; page.on('pageerror', (e) => hatalar.push(e.message));
  await page.goto('http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/');
  await page.waitForFunction(() => window.lens && window.lens.batch.builds > 0, null, { timeout: 30000 });
  const q = (s) => page.evaluate((s) => { const e = document.querySelector(s); if (!e || !e.getClientRects().length) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; }, s);
  const r = {};
  r.kapaliSerit = await q('#kutup-serit');
  const d = await q('#b-kutup'), s0 = await q('#rail');
  r.ayna = d.l === 16 && d.t === 16 && Math.abs(d.w - s0.w) < 1; // sol üst köşe, sağ sütunla aynı kap boyu
  await page.click('#b-kutup');
  const s = await q('#kutup-serit');
  r.seritAltinda = !!s && Math.abs(s.l - d.l) < 1 && s.t > d.b && s.w === d.w;
  r.dortDugme = await page.evaluate(() => [...document.querySelectorAll('#kutup-serit .rb[data-k]')].map((b) => b.dataset.k).join());
  await page.click('#kutup-serit .rb[data-k="nesne"]');
  const p = await q('#kutup-panel');
  r.panelSagda = !!p && p.l > s.r && p.t >= s.t - 1;
  // v1 Adım 3'ten beri Nesne paneli kategorilerle açılır (Bitki ilk sekme).
  r.panelYazi = await page.evaluate(() => document.querySelector('#kutup-panel .kp-ust .kp-kat.on')?.dataset.k === 'bitki' ? 'Nesne' : document.querySelector('#kutup-panel b')?.textContent);
  r.renkli = await page.evaluate(() => document.querySelector('#kutup-serit .rb[data-k="nesne"]').classList.contains('on') && !document.querySelector('#kutup-serit .rb[data-k="malzeme"]').classList.contains('on'));
  await page.keyboard.press('Escape');
  r.esc1 = !(await q('#kutup-panel')) && !!(await q('#kutup-serit'));
  await page.keyboard.press('Escape');
  r.esc2 = !(await q('#kutup-serit')) && !(await page.evaluate(() => document.getElementById('b-kutup').classList.contains('on')));
  r.bar = await page.evaluate(() => [...document.querySelectorAll('#bar .tb')].map((b) => b.id || b.getAttribute('aria-label')));
  // Görsel / Video sağ üstte, Kütüphane'nin aynası (Özcan 06.12 00:39).
  r.gorselSagUst = await page.evaluate(() => { const g = document.getElementById('b-gorsel').getBoundingClientRect(), k = document.getElementById('b-kutup').getBoundingClientRect();
    return Math.round(innerWidth - g.right) === 16 && Math.round(g.top) === 16 && Math.round(g.width) === Math.round(k.width) && Math.round(g.height) === Math.round(k.height); });
  // Sahne açılınca Kütüphane, Kütüphane açılınca Sahne kapanır (Özcan 06.12 01:08).
  const sahneAcik = () => page.evaluate(() => !document.getElementById('dock-body').classList.contains('hidden'));
  await page.click('#b-kutup'); await page.evaluate(() => document.getElementById('b-sahne').click()); await page.waitForTimeout(100);
  r.sahneKutupKapatir = (await sahneAcik()) && !(await q('#kutup-serit'));
  await page.click('#b-kutup'); await page.waitForTimeout(100);
  r.kutupSahneKapatir = !(await sahneAcik()) && !!(await q('#kutup-serit'));
  r.hatalar = hatalar;
  r.ok = r.sahneKutupKapatir && r.kutupSahneKapatir && !r.kapaliSerit && r.ayna && r.seritAltinda && r.dortDugme === 'malzeme,nesne,aydinlatma,cephe' && r.panelSagda && r.panelYazi === 'Nesne'
    && r.renkli && r.esc1 && r.esc2 && r.bar.length === 1 && r.bar[0] === 'b-live' && r.gorselSagUst && !hatalar.length;
  console.log(JSON.stringify(r, null, 1));
  await browser.close();
  process.exit(r.ok ? 0 : 1);
})();
