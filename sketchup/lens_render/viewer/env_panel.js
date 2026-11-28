// Lens - "Ortam" paneli: ayar denetimlerini Environment'a bağlar.

import { CITIES, PRESETS, DEFAULTS, daysInMonth, fmtHour } from './environment.js';

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const DIRS = ['K', 'KD', 'D', 'GD', 'G', 'GB', 'B', 'KB'];

// Hazır ayar düğmelerindeki küçük gökyüzü önizlemesi.
const SWATCH = {
  sabah: 'linear-gradient(#C9B9C9,#F1D2B0)',
  ogle: 'linear-gradient(#5F86B8,#BFD3E6)',
  gunbatimi: 'linear-gradient(#B98AA6,#F2B27E)',
  gece: 'radial-gradient(circle at 30% 40%,#fff 1px,transparent 1.5px) 0 0/9px 9px,linear-gradient(#070B1F,#1A2140)',
  bulutlu: 'linear-gradient(#A9AFB8,#D3D6DA)',
  yagmurlu: 'repeating-linear-gradient(105deg,transparent 0 5px,rgba(255,255,255,.35) 5px 6px),linear-gradient(#7D8692,#B5BCC4)',
  karli: 'radial-gradient(circle,#fff 1.2px,transparent 1.6px) 0 0/8px 8px,linear-gradient(#C3CAD3,#EEF1F4)',
  sisli: 'linear-gradient(#C8CCD2,#DDE0E3 60%,#B9BEC5)',
};

const $ = (id) => document.getElementById(id);
const pct = (v) => `%${Math.round(v * 100)}`;
const times = (v) => `${v.toFixed(2)}×`;

// ayar adı -> gösterim biçimi
const SLIDERS = {
  hour: null, north: (v) => `${Math.round(v)}°`, sunPower: times, skyPower: times,
  hdriRot: (v) => `${Math.round(v)}°`, hdriPower: times,
  cloud: pct, fog: pct, rain: pct, snow: pct, wet: pct, wind: pct,
  exposure: (v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`,
};
const CHECKS = ['follow', 'hdriSun', 'snowCover', 'autoExp', 'northBadge'];

/** Kaydırıcının dolu kısmı (Ada tasarımı: turuncu gradyan). */
export function paintRange(el) {
  const min = Number(el.min || 0);
  const max = Number(el.max || 100);
  const v = max > min ? ((Number(el.value) - min) / (max - min)) * 100 : 0;
  el.style.setProperty('--v', `${Math.max(0, Math.min(100, v)).toFixed(1)}%`);
}

export function initEnvPanel(env, north) {
  // Hazır ayar düğmeleri
  const pbox = $('presets');
  for (const [key, p] of Object.entries(PRESETS)) {
    const b = document.createElement('button');
    b.className = 'pr';
    const sw = document.createElement('i');
    sw.style.background = SWATCH[key] || '#888';
    b.append(sw, p.label);
    b.dataset.preset = key;
    b.addEventListener('click', () => { stopPlay(); env.applyPreset(key); });
    pbox.appendChild(b);
  }
  $('e-month').innerHTML = MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
  $('e-city').innerHTML = CITIES.map(([n]) => `<option>${n}</option>`).join('') + '<option value="">Özel konum</option>';

  for (const key of Object.keys(SLIDERS)) {
    $(`e-${key}`).addEventListener('input', (e) => {
      if (key === 'hour') stopPlay();
      if (key === 'north') north?.peek();
      env.set({ [key]: Number(e.target.value), preset: '' });
    });
  }
  for (const key of CHECKS) {
    $(`e-${key}`).addEventListener('change', (e) => env.set({ [key]: e.target.checked }));
  }
  $('e-month').addEventListener('change', (e) => {
    const month = Number(e.target.value);
    env.set({ month, day: Math.min(env.currentSolar().day, daysInMonth(month)) });
  });
  $('e-day').addEventListener('change', (e) => env.set({ day: Number(e.target.value) || 1 }));
  $('e-city').addEventListener('change', (e) => {
    const c = CITIES.find(([n]) => n === e.target.value);
    if (c) env.set({ city: c[0], lat: c[1], lon: c[2], tz: c[3] });
    else env.set({ city: 'Özel konum' });
  });
  for (const k of ['lat', 'lon']) {
    $(`e-${k}`).addEventListener('change', (e) => {
      const v = Number(e.target.value);
      if (!Number.isFinite(v)) return;
      const patch = { [k]: v, city: 'Özel konum' };
      if (k === 'lon') patch.tz = Math.round(v / 15);
      env.set(patch);
    });
  }
  for (const b of $('e-sky').querySelectorAll('button')) {
    b.addEventListener('click', () => {
      if (b.dataset.v === 'hdri' && !env.hdri) $('e-hdri').click();
      env.set({ sky: b.dataset.v });
    });
  }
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
  if (north) {
    $('e-place-north').addEventListener('click', () => {
      // Yerleştirirken kamerayı SketchUp izlemesin, kullanıcı tıklarken görüntü kaymasın.
      document.getElementById('c-follow').checked && document.getElementById('c-follow').click();
      north.start();
    });
    $('e-compass').addEventListener('change', (e) => north.setPinned(e.target.checked));
    north.onChange(() => {
      $('e-place-north').classList.toggle('on', north.placing);
      $('e-place-north').textContent = north.placing ? 'İptal (Esc)' : 'Kuzeyi elle yerleştir';
    });
  }
  // Tek tuşla her şeyi ilk hâline getir: ortam ayarları + görünüm seçenekleri.
  $('env-reset').addEventListener('click', () => {
    stopPlay();
    if (north?.placing) north.finish();
    north?.setPinned(false);
    $('e-compass').checked = false;
    for (const id of ['c-follow', 'c-frame', 'c-shadows', 'c-ground']) {
      const el = document.getElementById(id);
      if (!el.checked) el.click(); // kendi olayları da çalışsın (kamera SketchUp'a döner)
    }
    env.set({ ...DEFAULTS });
    const f = document.getElementById('flash');
    if (f) { f.textContent = 'Varsayılan ayarlara dönüldü.'; f.classList.add('on'); setTimeout(() => f.classList.remove('on'), 1800); }
  });
  $('e-color').addEventListener('input', (e) => env.set({ color: e.target.value }));

  // Günü oynat: saniyede bir saat ilerler.
  let playing = false;
  let last = 0;
  function tickPlay(t) {
    if (!playing) return;
    const dt = last ? Math.min(0.1, (t - last) / 1000) : 0;
    last = t;
    const h = (env.currentSolar().hour + dt) % 24;
    env.set({ hour: h, preset: '' });
    requestAnimationFrame(tickPlay);
  }
  function stopPlay() {
    playing = false;
    $('e-play').textContent = '▶';
  }
  $('e-play').addEventListener('click', () => {
    if (playing) { stopPlay(); return; }
    playing = true;
    last = 0;
    $('e-play').textContent = '❚❚';
    requestAnimationFrame(tickPlay);
  });

  function refresh() {
    const s = env.settings;
    const info = env.info();
    const c = info; // izlenen ya da elle seçilen saat/konum
    const vals = { ...s, hour: c.hour, north: c.north };
    for (const [key, f] of Object.entries(SLIDERS)) {
      const el = $(`e-${key}`);
      if (document.activeElement !== el) el.value = vals[key];
      paintRange(el);
      const out = $(`v-${key}`);
      if (out) out.textContent = f ? f(vals[key]) : fmtHour(vals[key]);
    }
    for (const key of CHECKS) $(`e-${key}`).checked = !!s[key];
    if (document.activeElement !== $('e-month')) $('e-month').value = String(c.month);
    if (document.activeElement !== $('e-day')) $('e-day').value = String(c.day);
    const known = CITIES.some(([n]) => n === c.city);
    $('e-city').value = known ? c.city : '';
    $('e-custom').classList.toggle('hidden', known);
    if (document.activeElement !== $('e-lat')) $('e-lat').value = c.lat.toFixed(2);
    if (document.activeElement !== $('e-lon')) $('e-lon').value = c.lon.toFixed(2);
    $('e-color').value = s.color;

    for (const b of pbox.children) b.classList.toggle('on', b.dataset.preset === s.preset);
    for (const b of $('e-sky').children) b.classList.toggle('on', b.dataset.v === s.sky);
    $('hdri-box').classList.toggle('hidden', s.sky !== 'hdri');
    $('color-box').classList.toggle('hidden', s.sky !== 'renk');
    if (env.hdri && s.hdriName) $('v-hdri').textContent = `${s.hdriName} (değiştir…)`;
    else if (s.hdriName) $('v-hdri').textContent = `${s.hdriName}: dosyayı yeniden seçin…`;

    // SketchUp durumu
    const su = env.su;
    let suText = 'SketchUp gölge bilgisi bekleniyor…';
    if (su && su.date) {
      const [, mo, da] = su.date;
      suText = `SketchUp: ${su.city || 'konum'}, ${da} ${MONTHS[mo - 1]} ${fmtHour(su.date[3] + su.date[4] / 60 + env.suTimeShift)}`;
      if (!s.follow) suText += ' (izlenmiyor)';
    }
    $('e-su').textContent = suText;

    const dirName = DIRS[Math.round(((info.az % 360) + 360) % 360 / 45) % 8];
    const el = Math.round(info.el);
    const sunTxt = el > 0
      ? `Güneş ${el}° yüksekte, ${dirName} yönünde`
      : el > -6 ? 'Alacakaranlık' : 'Gece: ay ışığı';
    $('e-suninfo').textContent = `${sunTxt} · doğuş ${fmtHour(info.rise)}, batış ${fmtHour(info.set)}`;
    $('s-sun').textContent = `${fmtHour(info.hour)} · ${el}°`;
  }

  env.onChange(() => refresh());
  refresh();
  return { refresh, stopPlay };
}
