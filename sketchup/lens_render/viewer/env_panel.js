// Lens - ortam alanları (temizlik 03.12): eski "Ortam" paneli kalktı. Burada yalnız sağ sütun
// menülerine taşınan alanlar yönetilir: tarih ve şehir (Güneş şeridi),
// HDRI dosyası ve düz renk (Arka Plan menüsü), Pusula açma/kapama ve Bilgi kartındaki güneş yazısı.

import { CITIES, daysInMonth, fmtHour } from './environment.js';

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const DIRS = ['K', 'KD', 'D', 'GD', 'G', 'GB', 'B', 'KB'];
const $ = (id) => document.getElementById(id);

export function initEnvPanel(env, north) {
  // --- Pusula (büyük pusula ekranda kalır) ---
  const compassListeners = [];
  function setCompass(v) {
    north?.setPinned(v);
    compassListeners.forEach((cb) => cb(v));
  }

  // --- Tarih ve konum ---
  $('e-month').innerHTML = MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
  // Konum yalnız şehirden (şehir merkezi); elle enlem/boylam yok (Özcan 03.12 12:56). Son seçenek yalnız
  // SketchUp'tan gelen konumu göstermek için (SU izle), listede görünmez.
  $('e-city').innerHTML = CITIES.map(([n]) => `<option>${n}</option>`).join('') + '<option value="" hidden disabled></option>';
  $('e-month').addEventListener('change', (e) => {
    const month = Number(e.target.value);
    env.set({ month, day: Math.min(env.currentSolar().day, daysInMonth(month)) });
  });
  $('e-day').addEventListener('change', (e) => env.set({ day: Number(e.target.value) || 1 }));
  $('e-city').addEventListener('change', (e) => {
    const c = CITIES.find(([n]) => n === e.target.value);
    if (c) env.set({ city: c[0], lat: c[1], lon: c[2], tz: c[3] });
  });
  // Eski kayıtta "Özel konum" kaldıysa en yakın şehre otur.
  if (!env.settings.follow && !CITIES.some(([n]) => n === env.settings.city)) {
    const { lat, lon } = env.settings;
    const c = CITIES.reduce((a, b) => ((b[1] - lat) ** 2 + (b[2] - lon) ** 2 < (a[1] - lat) ** 2 + (a[2] - lon) ** 2 ? b : a));
    env.set({ city: c[0], lat: c[1], lon: c[2], tz: c[3] });
  }

  // --- HDRI dosyası ve düz renk ---
  $('e-hdri').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    $('v-hdri').textContent = 'Yükleniyor…';
    try {
      await env.loadHdri(f);
    } catch (err) {
      console.error(err);
      $('v-hdri').textContent = 'Dosya okunamadı. .hdr (Radiance) dosyası seçin.';
      return;
    }
    refresh();
  });
  $('e-color').addEventListener('input', (e) => env.set({ color: e.target.value }));

  function refresh() {
    const s = env.settings;
    const c = env.info(); // izlenen ya da elle seçilen saat/konum
    if (document.activeElement !== $('e-month')) $('e-month').value = String(c.month);
    if (document.activeElement !== $('e-day')) $('e-day').value = String(c.day);
    // SketchUp'ın konumu listedeki bir şehre ~50 km yakınsa o şehir seçili görünür ("Istanbul" → İstanbul);
    // varsayılan İstanbul (Özcan 03.12 15:14 "default İstanbul seçili olsun").
    let ad = c.city;
    if (!CITIES.some(([n]) => n === ad) && Number.isFinite(c.lat) && Number.isFinite(c.lon)) {
      const y = CITIES.reduce((a, b) => ((b[1] - c.lat) ** 2 + (b[2] - c.lon) ** 2 < (a[1] - c.lat) ** 2 + (a[2] - c.lon) ** 2 ? b : a));
      if ((y[1] - c.lat) ** 2 + (y[2] - c.lon) ** 2 < 0.45 ** 2) ad = y[0];
    }
    const known = CITIES.some(([n]) => n === ad);
    if (!known) $('e-city').lastElementChild.textContent = ad || 'SketchUp konumu';
    $('e-city').value = known ? ad : '';
    $('e-color').value = s.color;
    if (env.hdri && s.hdriName) $('v-hdri').textContent = `${s.hdriName} (değiştir…)`;
    else if (s.hdriName) $('v-hdri').textContent = `${s.hdriName}: dosyayı yeniden seçin…`;
    // Bilgi kartı: güneşin yönü saatin solunda (Özcan 01.12 23:36).
    const dirName = DIRS[Math.round(((c.az % 360) + 360) % 360 / 45) % 8];
    const az = Math.round(((c.az % 360) + 360) % 360);
    const ss = $('s-sun');
    if (ss) ss.textContent = `${dirName} ${az}° · ${fmtHour(c.hour)} · ${Math.round(c.el)}°`;
  }

  env.onChange(() => refresh());
  refresh();
  return {
    refresh,
    get compass() { return !!north?.pinned; },
    setCompass,
    onCompass: (cb) => compassListeners.push(cb),
  };
}
