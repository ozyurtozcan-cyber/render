// 1.3.2 Kaydedilen görüntü: taze modelde açılış fabrika görüntüsü; Lens'te değişen görüntü (saat, pozlama, tarih)
// SketchUp'a gider ve pencere yeniden açılınca onunla başlar (model kaydedilince .skp'ye yazılır: sync_test).
// Demo sunucu gerekir (taze başlatılmış): LENS_PORT (varsayılan 8765).
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const hatalar = [];
  page.on('pageerror', (e) => hatalar.push(e.message));
  const hazir = async () => {
    await page.waitForFunction(() => window.lens && window.lens.batch.builds > 0, null, { timeout: 30000 });
    await page.waitForTimeout(1200);
  };
  await page.goto('http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/');
  await hazir();
  const r = {};
  const durum = () => page.evaluate(() => { const s = window.lens.env.settings; return { zaman: s.zaman, exposure: s.exposure, month: s.month, day: s.day }; });
  r.ilk = await durum();
  await page.evaluate(() => window.lens.env.set({ zaman: 'aksam', exposure: 1.4, month: 3, day: 21 }));
  await page.waitForTimeout(1500);
  r.degisen = await durum();
  await page.reload();
  await hazir();
  r.yeniden = await durum();
  r.hatalar = hatalar;
  console.log(JSON.stringify(r, null, 1));
  const ok = r.ilk.zaman !== 'aksam' && r.yeniden.zaman === 'aksam' && Math.abs(r.yeniden.exposure - 1.4) < 1e-6 && r.yeniden.month === 3 && r.yeniden.day === 21 && !hatalar.length;
  console.log(ok ? 'GEÇTİ' : 'KALDI');
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
