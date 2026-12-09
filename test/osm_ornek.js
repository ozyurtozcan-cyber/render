// Deneme için yapay Overpass (OpenStreetMap) yanıtı: bulut ortamı Overpass'a çıkamıyor, testler bunu kullanır.
// Izgara sokaklar (biri ana cadde, biri tek yön, biri tünel), bloklarda kat sayılı binalar, avlulu bir bina
// (çok parçalı ilişki), park, havuz, yaya yolu. Merkez (lat, lon) çevresinde metre ölçüsünde kurulur.
function osmOrnek(lat = 41.0422, lon = 29.0083, r = 250) {
  const D = Math.PI / 180, R = 6378137;
  const g = (x, y) => ({ lat: +(lat + y / (R * D)).toFixed(7), lon: +(lon + x / (R * D * Math.cos(lat * D))).toFixed(7) });
  const el = [];
  let id = 1;
  const yol = (pts, tags) => el.push({ type: 'way', id: id++, tags, geometry: pts.map(([x, y]) => g(x, y)) });
  const halka = (pts) => [...pts, pts[0]].map(([x, y]) => g(x, y));
  const L = r + 120; // kare dışına taşan yollar kesilmeli
  for (let k = -2; k <= 2; k++) {
    const c = k * 90;
    yol([[-L, c], [0, c + 3], [L, c]], { highway: k === 0 ? 'primary' : 'residential', name: `Sokak ${k}`, ...(k === 1 ? { oneway: 'yes' } : {}) });
    yol([[c, -L], [c, L]], { highway: k === 0 ? 'secondary' : 'residential', ...(k === -1 ? { lanes: '2' } : {}) });
  }
  yol([[-L, 200], [L, 200]], { highway: 'primary', tunnel: 'yes' }); // çizilmemeli
  yol([[-30, -30], [30, 30]], { highway: 'footway' });
  yol([[-60, 60], [-40, 60]], { highway: 'construction' }); // çizilmemeli
  // Bloklarda binalar: 90 m ızgaranın her bloğuna 4 bina (12×16 m), kat 2-8.
  let n = 0;
  for (let i = -2; i < 2; i++) {
    for (let j = -2; j < 2; j++) {
      const x0 = i * 90 + 12, y0 = j * 90 + 12;
      for (const [dx, dy] of [[0, 0], [40, 0], [0, 44], [40, 44]]) {
        if (i === 0 && j === 0 && dx === 0 && dy === 0) continue; // park köşesi
        const x = x0 + dx, y = y0 + dy;
        const tags = { building: n % 7 === 0 ? 'house' : 'apartments' };
        if (n % 3 === 0) tags['building:levels'] = String(2 + (n % 7));
        else if (n % 5 === 0) tags.height = `${10 + n % 9} m`;
        el.push({ type: 'way', id: id++, tags, geometry: halka(n % 2 ? [[x, y], [x + 12, y], [x + 12, y + 16], [x, y + 16]] : [[x, y], [x, y + 16], [x + 12, y + 16], [x + 12, y]]) });
        n++;
      }
    }
  }
  // Avlulu bina (ilişki: dış iki parçadan, iç halka).
  const ox = -170, oy = 100;
  el.push({ type: 'relation', id: id++, tags: { type: 'multipolygon', building: 'yes', 'building:levels': '4' }, members: [
    { type: 'way', ref: 1, role: 'outer', geometry: [[ox, oy], [ox + 40, oy], [ox + 40, oy + 40]].map(([x, y]) => g(x, y)) },
    { type: 'way', ref: 2, role: 'outer', geometry: [[ox + 40, oy + 40], [ox, oy + 40], [ox, oy]].map(([x, y]) => g(x, y)) },
    { type: 'way', ref: 3, role: 'inner', geometry: halka([[ox + 12, oy + 12], [ox + 28, oy + 12], [ox + 28, oy + 28], [ox + 12, oy + 28]]) },
  ] });
  el.push({ type: 'way', id: id++, tags: { leisure: 'park' }, geometry: halka([[5, 5], [45, 5], [45, 45], [5, 45]]) });
  el.push({ type: 'way', id: id++, tags: { natural: 'water' }, geometry: halka([[15, 15], [30, 15], [30, 28], [15, 28]]) });
  el.push({ type: 'way', id: id++, tags: { landuse: 'forest' }, geometry: halka([[r - 40, -r - 60], [r + 80, -r - 60], [r + 80, -r + 50], [r - 40, -r + 50]]) }); // kenardan kesilir
  return { version: 0.6, generator: 'Lens deneme', elements: el };
}
if (typeof module !== 'undefined') module.exports = { osmOrnek };
if (typeof window !== 'undefined') window.osmOrnek = osmOrnek;
