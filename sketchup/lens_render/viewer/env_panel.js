// Lens - ortam alanları (temizlik 03.12): eski "Ortam" paneli kalktı. Burada yalnız sağ sütun
// menülerine taşınan alanlar yönetilir: tarih (kol saati), şehir/enlem/boylam (Pusula menüsü),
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
  $('e-city').innerHTML = CITIES.map(([n]) => `<option>${n}</option>`).join('') + '<option value="">Özel konum</option>';
  $('e-month').addEventListener('change', (e) => {
    const month = Number(e.target.value);
    env.set({ month, day: Math.min(env.currentSolar().day, daysInMonth(month)), follow: false });
  });
  $('e-day').addEventListener('change', (e) => env.set({ day: Number(e.target.value) || 1, follow: false }));
  $('e-city').addEventListener('change', (e) => {
    const c = CITIES.find(([n]) => n === e.target.value);
    if (c) env.set({ city: c[0], lat: c[1], lon: c[2], tz: c[3], follow: false });
    else env.set({ city: 'Özel konum', follow: false });
  });
  for (const k of ['lat', 'lon']) {
    $(`e-${k}`).addEventListener('change', (e) => {
      const v = Number(e.target.value);
      if (!Number.isFinite(v)) return;
      const patch = { [k]: v, city: 'Özel konum', follow: false };
      if (k === 'lon') patch.tz = Math.round(v / 15);
      env.set(patch);
    });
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
    const known = CITIES.some(([n]) => n === c.city);
    $('e-city').value = known ? c.city : '';
    $('e-custom').classList.toggle('hidden', known);
    if (document.activeElement !== $('e-lat')) $('e-lat').value = c.lat.toFixed(2);
    if (document.activeElement !== $('e-lon')) $('e-lon').value = c.lon.toFixed(2);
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
