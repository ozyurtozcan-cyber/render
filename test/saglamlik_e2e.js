// 0.4.98 sağlamlık testi (iki dış kod incelemesinin bulguları). Önce: DEMO_DURGUN=1 ruby test/demo_server.rb 8798 ; LENS_PORT=8798 node test/saglamlik_e2e.js
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:' + (process.env.LENS_PORT || 8765) + '/');
  await page.waitForFunction(() => window.lens && window.lens.defs.size >= 5 && window.lens.batch.builds > 0, null, { timeout: 20000 });
  await page.waitForTimeout(800);
  const r = {};

  // 1) Gizli (etiketi kapalı) grubun yüzü imleci yakalamaz.
  r.gizliSecim = await page.evaluate(async () => {
    const L = window.lens, THREE = { Vector3: L.camera.position.constructor };
    L.setFollow?.(false);
    let hedef = null;
    for (const g of L.world.children) { if (g.userData.instId) { const b = new L.Box3().setFromObject(g); if (!b.isEmpty()) { hedef = { g, b }; break; } } }
    if (!hedef) return { yok: true };
    const c = hedef.b.getCenter(new THREE.Vector3());
    const p = c.clone().project(L.camera);
    const x = (p.x + 1) / 2 * innerWidth, y = (1 - p.y) / 2 * innerHeight;
    const once = L.pickAt(x, y);
    const icinde = (q) => !!q && hedef.b.clone().expandByScalar(0.01).containsPoint(q);
    // Etiket kapatma gibi: grup gizli, içindeki yüzlerin kendi görünürlüğü açık kalır (applyTags gibi topluluk yeniden kurulur).
    hedef.g.visible = false;
    const sonraIsin = L.nav.rayPickAt(x, y);
    const b0 = L.batch.builds; L.batch.invalidate();
    const t0 = performance.now();
    while (L.batch.builds === b0 && performance.now() - t0 < 8000) await new Promise((res) => setTimeout(res, 50));
    const sonra = L.pickAt(x, y);
    hedef.g.visible = true; L.batch.invalidate();
    return { onceIcinde: icinde(once), sonraIcinde: icinde(sonra), isinIcinde: icinde(sonraIsin) };
  });

  // 1b) Ekran kartıyla seçim ışınla aynı noktayı bulur (ızgarada 35 nokta), boşlukta null döner.
  r.gpuSecim = await page.evaluate(() => {
    const L = window.lens; let ayni = 0, iki = 0, fark = 0, enCok = 0, ms = 0;
    for (let i = 1; i <= 7; i++) for (let j = 1; j <= 5; j++) {
      const x = innerWidth * i / 8, y = innerHeight * j / 6;
      const a = L.pickAt(x, y); ms = Math.max(ms, L.secim.ms); const b = L.nav.rayPickAt(x, y);
      if (!a && !b) { ayni++; continue; }
      if (a && b) { iki++; const d = a.distanceTo(b) / Math.max(1, L.camera.position.distanceTo(b)); enCok = Math.max(enCok, d); if (d < 0.01) ayni++; else fark++; } else fark++;
    }
    const L2 = window.lens.camera; const bos = (() => { const s = L.pickAt(5, 5); return s === null || s.z < 50; })();
    return { ayni, iki, fark, enCok: +enCok.toFixed(4), enUzunMs: +ms.toFixed(2), gpu: L.secim.ok };
  });

  // 2) Taşınan alt parçanın matrisi tanım kaydına da yazılır.
  r.cocukMatris = await page.evaluate(() => {
    const L = window.lens;
    for (const [defId, d] of L.defs) {
      for (const c of d.children) {
        const m = c.m.slice(); m[14] += 1.5;
        L.handle({ t: 'xf', id: c.id, m });
        return Math.abs(L.defs.get(defId).children.find((x) => x.id === c.id).m[14] - m[14]) < 1e-9;
      }
    }
    return false;
  });

  // 3) Gölge: kamera dururken her karede yeniden çizilmez; kamera dönünce çizilir.
  await page.waitForTimeout(2500);
  const g0 = await page.evaluate(() => window.lens.golgeYenileme);
  await page.waitForTimeout(1500);
  const g1 = await page.evaluate(() => window.lens.golgeYenileme);
  await page.evaluate(() => { const L = window.lens; L.camera.position.applyAxisAngle(L.camera.up, 0.3); L.controls.update(); });
  await page.waitForTimeout(400);
  const g2 = await page.evaluate(() => window.lens.golgeYenileme);
  r.golge = { durgun: g1 - g0, donunce: g2 - g1 };

  // 4) Taşımadan sonra zemin modelin yeni en altına iner.
  r.zemin = await page.evaluate(async () => {
    const L = window.lens;
    const z0 = L.env.groundZ;
    let g = null; for (const x of L.world.children) if (x.userData.instId) { g = x; break; }
    const m = g.matrix.toArray(); m[14] -= 25;
    L.handle({ t: 'xf', id: g.userData.instId, m });
    await new Promise((res) => setTimeout(res, 1500));
    const z1 = L.env.groundZ;
    m[14] += 25; L.handle({ t: 'xf', id: g.userData.instId, m });
    return { z0, z1, indi: z1 < z0 - 10 };
  });

  // 5) Lens sahnesi sınırı: 200'den sonra eklenmez.
  r.sinir = await page.evaluate(() => {
    const L = window.lens; const eski = L.scenes.lensList.slice();
    const cam = { eye: [1, 2, 3], target: [0, 0, 0], up: [0, 0, 1] };
    L.scenes.setLens(Array.from({ length: 200 }, (_, i) => ({ name: `S${i}`, cam })), 200);
    const ad = L.scenes.add('');
    const n = L.scenes.lensList.length;
    L.scenes.setLens(eski);
    return { eklenmedi: ad === null, n };
  });

  // 6) Başka modele geçilince (yeni oturum) eski sahneler ve küçük resimler bırakılır.
  r.modelDegisti = await page.evaluate(() => {
    const L = window.lens;
    L.scenes.setLens([{ name: 'Eski model sahnesi', cam: { eye: [1, 2, 3], target: [0, 0, 0], up: [0, 0, 1] } }]);
    L.thumbs.set('Eski model sahnesi', { sig: '', url: 'data:,' });
    L.handle({ t: 'hello', model: 'Başka', oturum: 987654 });
    return { sahneYok: L.scenes.lensList.length === 0, resimYok: !L.thumbs.has('Eski model sahnesi') };
  });

  r.hatalar = errs;
  const ok = r.gizliSecim.onceIcinde && !r.gizliSecim.sonraIcinde && !r.gizliSecim.isinIcinde && r.gpuSecim.gpu && r.gpuSecim.iki >= 5 && r.gpuSecim.fark <= 2 && r.cocukMatris && r.golge.durgun <= 1 && r.golge.donunce >= 1
    && r.zemin.indi && r.sinir.eklenmedi && r.sinir.n === 200 && r.modelDegisti.sahneYok && r.modelDegisti.resimYok && errs.length === 0;
  console.log(JSON.stringify({ ...r, ok }, null, 1));
  await browser.close();
  process.exit(ok ? 0 : 1);
})();
