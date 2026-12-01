// Lens - "Ortam" paneli (Ada v2): zaman ve hava kartları, ikonlu sekmeler,
// gün şeridi, kuzey kadranı, dolgu kaydırıcılar, sürükle-bırak kart sırası.

import { CITIES, DEFAULTS, TIME_PRESETS, WEATHER_PRESETS, daysInMonth, fmtHour, solarPosition } from './environment.js';
import { makeFill, makeDayStrip, makeDial, makeSortable } from './ui_kit.js';

const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
const DIRS = ['K', 'KD', 'D', 'GD', 'G', 'GB', 'B', 'KB'];
const TAB_KEY = 'lens.ortam.sekme';

// Kartlardaki küçük gökyüzü önizlemesi.
const STARS = 'radial-gradient(circle at 30% 40%,#fff 1px,transparent 1.5px) 0 0/9px 9px,linear-gradient(#070B1F,#1A2140)';
const TIME_SWATCH = {
  sabah: 'linear-gradient(#C9B9C9,#F1D2B0)',
  ogle: 'linear-gradient(#5F86B8,#BFD3E6)',
  aksam: 'linear-gradient(#B98AA6,#F2B27E)',
  gece: STARS,
};
const WEATHER_SWATCH = {
  acik: 'linear-gradient(#5F86B8,#BFD3E6)',
  bulutlu: 'linear-gradient(#A9AFB8,#D3D6DA)',
  yagmur: 'repeating-linear-gradient(105deg,transparent 0 5px,rgba(255,255,255,.35) 5px 6px),linear-gradient(#7D8692,#B5BCC4)',
  kar: 'radial-gradient(circle,#fff 1.2px,transparent 1.6px) 0 0/8px 8px,linear-gradient(#C3CAD3,#EEF1F4)',
  sis: 'linear-gradient(#C8CCD2,#DDE0E3 60%,#B9BEC5)',
};

const $ = (id) => document.getElementById(id);
const pct = (v) => `%${Math.round(v * 100)}`;
const times = (v) => `${v.toFixed(2).replace('.', ',')}×`;
const deg = (v) => `${Math.round(v)}°`;
const num = (s) => Number(String(s).replace(',', '.').replace(/[^\d.\-+]/g, ''));

// ayar adı -> [etiket, gösterim]
const FILLS = {
  sunPower: ['Güneş gücü', times],
  hdriRot: ['Döndür', deg],
  hdriPower: ['Parlaklık', times],
  skyPower: ['Gökyüzü ışığı', times],
  cloud: ['Bulut', pct],
  fog: ['Sis', pct],
  rain: ['Yağmur', pct],
  snow: ['Kar', pct],
  wet: ['Islaklık', pct],
  wind: ['Rüzgar', pct],
  exposure: ['Pozlama', (v) => `${v > 0 ? '+' : ''}${v.toFixed(1).replace('.', ',')} EV`],
};
const PARSE = { cloud: (s) => num(s) / 100, fog: (s) => num(s) / 100, rain: (s) => num(s) / 100, snow: (s) => num(s) / 100, wet: (s) => num(s) / 100, wind: (s) => num(s) / 100 };
const CHECKS = ['follow', 'hdriSun', 'snowCover', 'autoExp'];

function cards(box, presets, swatch, attr, onPick) {
  box.innerHTML = '';
  for (const [key, p] of Object.entries(presets)) {
    const b = document.createElement('button');
    b.className = 'pc';
    b.type = 'button';
    b.dataset.id = key;
    b.dataset[attr] = key;
    const sw = document.createElement('i');
    sw.style.background = swatch[key] || '#888';
    b.append(sw, p.label);
    b.addEventListener('click', () => onPick(key));
    box.appendChild(b);
  }
}

export function initEnvPanel(env, north) {
  const sortables = [];
  let playing = false;

  // --- Zaman ve hava kartları (panelde ve sağ tık mini ayarında) ---
  const pickTime = (k) => { stopPlay(); env.applyTime(k); };
  const pickWeather = (k) => env.applyWeather(k);
  cards($('p-zaman'), TIME_PRESETS, TIME_SWATCH, 'zaman', pickTime);
  cards($('p-hava'), WEATHER_PRESETS, WEATHER_SWATCH, 'hava', pickWeather);
  cards($('m-zaman'), TIME_PRESETS, TIME_SWATCH, 'zaman', pickTime);
  sortables.push(makeSortable($('p-zaman'), { key: 'zaman', horizontal: true }));
  sortables.push(makeSortable($('p-hava'), { key: 'hava', horizontal: true }));

  // --- Sekmeler ---
  const tabs = [...$('env-tabs').querySelectorAll('button[data-tab]')];
  function showTab(name) {
    if (!tabs.some((b) => b.dataset.tab === name)) name = 'gunes';
    for (const b of tabs) {
      b.classList.toggle('on', b.dataset.tab === name);
      b.setAttribute('aria-selected', String(b.dataset.tab === name));
    }
    for (const p of document.querySelectorAll('#mod-ortam .pane')) p.classList.toggle('hidden', p.dataset.pane !== name);
    try { localStorage.setItem(TAB_KEY, name); } catch (e) { /* yok say */ }
  }
  for (const b of tabs) b.addEventListener('click', () => showTab(b.dataset.tab));
  let savedTab = 'gunes';
  try { savedTab = localStorage.getItem(TAB_KEY) || 'gunes'; } catch (e) { /* yok say */ }
  if (savedTab === 'hava') savedTab = 'gunes'; // Hava sekmesi kalktı; hava sağ kenardaki menüde (Özcan 01.12 23:26)
  showTab(savedTab);
  for (const p of document.querySelectorAll('#mod-ortam .pane')) {
    sortables.push(makeSortable(p, { key: p.dataset.pane, item: ':scope > .card[data-id]' }));
  }

  // --- Dolgu kaydırıcılar ---
  const fills = [];
  for (const el of document.querySelectorAll('#mod-ortam .fill[data-key]')) {
    const key = el.dataset.key;
    const [label, fmt] = FILLS[key];
    fills.push(makeFill(el, {
      label, fmt, parse: PARSE[key],
      get: () => env.settings[key],
      set: (v) => env.set({ [key]: v, preset: '' }),
      def: () => DEFAULTS[key],
    }));
  }

  // --- Gün şeridi (panelde ve mini ayarda) ---
  function sunFor() {
    const c = env.currentSolar();
    const info = env.info();
    return {
      key: [c.lat, c.lon, c.tz, c.month, c.day].join('|'),
      elAt: (h) => solarPosition(c.lat, c.lon, c.tz, c.month, c.day, h).el,
      rise: info.rise, set: info.set,
    };
  }
  const stripOpts = {
    getHour: () => env.currentSolar().hour,
    setHour: (h) => { stopPlay(); env.set({ hour: h, follow: false, preset: '' }); },
    getSun: sunFor,
    onPlay: () => (playing ? stopPlay() : startPlay()),
    isPlaying: () => playing,
    fmtHour,
  };
  const strips = [makeDayStrip($('e-strip'), stripOpts), makeDayStrip($('m-strip'), stripOpts)];
  // Zaman yalnız sağ kenardaki kol saatinde (0.4.69). Ortam'daki saat şeridini ve
  // Ortam düğmesinin sağ tık mini şeridini geri getirmek için true yap.
  const ZAMAN_ORTAMDA = false;
  if (!ZAMAN_ORTAMDA) $('e-strip').style.display = 'none';

  // Günü oynat: saniyede bir saat ilerler.
  let last = 0;
  function tickPlay(t) {
    if (!playing) return;
    const dt = last ? Math.min(0.1, (t - last) / 1000) : 0;
    last = t;
    env.set({ hour: (env.currentSolar().hour + dt) % 24, follow: false, preset: '' });
    requestAnimationFrame(tickPlay);
  }
  function startPlay() {
    playing = true;
    last = 0;
    requestAnimationFrame(tickPlay);
    renderStrips();
  }
  function stopPlay() {
    if (!playing) return;
    playing = false;
    renderStrips();
  }
  const renderStrips = () => strips.forEach((s) => s.render());

  // --- Kuzey: kadran, zeminde işaretle, rozet ve pusula ---
  const dial = makeDial($('e-dial'), {
    get: () => env.currentSolar().north,
    set: (v) => env.set({ north: v, preset: '' }),
    onTurn: () => north?.peek(),
  });
  if (north) {
    $('e-place-north').addEventListener('click', () => {
      // Yerleştirirken kamera SketchUp'ı izlemesin, tıklarken görüntü kaymasın.
      if ($('c-follow').checked) $('c-follow').click();
      north.start();
    });
    north.onChange(() => {
      $('e-place-north').classList.toggle('on', north.placing);
      $('e-place-north').querySelector('span').textContent = north.placing ? 'İptal (Esc)' : 'Zeminde işaretle';
    });
  }
  $('e-northBadge').addEventListener('click', () => env.set({ northBadge: !env.settings.northBadge }));
  const compassListeners = [];
  function setCompass(v) {
    north?.setPinned(v);
    $('e-compass').classList.toggle('on', v);
    $('e-compass').setAttribute('aria-pressed', String(v));
    compassListeners.forEach((cb) => cb(v));
  }
  $('e-compass').addEventListener('click', () => setCompass(!north?.pinned));

  // --- Anahtarlar ve diğer alanlar ---
  $('e-month').innerHTML = MONTHS.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
  $('e-city').innerHTML = CITIES.map(([n]) => `<option>${n}</option>`).join('') + '<option value="">Özel konum</option>';
  for (const key of CHECKS) $(`e-${key}`).addEventListener('change', (e) => env.set({ [key]: e.target.checked }));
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
  $('e-color').addEventListener('input', (e) => env.set({ color: e.target.value }));

  // --- Varsayılan: ortam ayarları, görünüm seçenekleri ve kart sırası ---
  $('env-reset').addEventListener('click', () => {
    stopPlay();
    if (north?.placing) north.finish();
    setCompass(false);
    for (const id of ['c-follow', 'c-frame', 'c-shadows', 'c-ground']) {
      const el = $(id);
      if (!el.checked) el.click(); // kendi olayları da çalışsın (kamera SketchUp'a döner)
    }
    env.set({ ...DEFAULTS });
    sortables.forEach((s) => s.reset());
    showTab('gunes');
    const f = $('flash');
    if (f) { f.textContent = 'Varsayılan ayarlara dönüldü.'; f.classList.add('on'); setTimeout(() => f.classList.remove('on'), 1800); }
  });

  // --- Sağ tık: Ortam düğmesinde mini ayar; diğer düğmelerde tarayıcı menüsü çıkmasın ---
  const mini = $('mini');
  function closeMini() { mini.classList.add('hidden'); }
  function openMini(btn) {
    mini.classList.remove('hidden');
    const r = btn.getBoundingClientRect();
    const w = mini.offsetWidth;
    mini.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2))}px`;
    mini.style.top = `${r.bottom + 10}px`;
    refresh();
  }
  for (const b of document.querySelectorAll('#bar .tb')) {
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (b.dataset.mod === 'ortam' && ZAMAN_ORTAMDA) {
        if (mini.classList.contains('hidden')) openMini(b); else closeMini();
      } else closeMini();
    });
  }
  document.addEventListener('pointerdown', (e) => {
    if (mini.classList.contains('hidden')) return;
    if (!mini.contains(e.target) && !e.target.closest('#bar .tb[data-mod="ortam"]')) closeMini();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMini(); });
  window.addEventListener('resize', closeMini);

  function refresh() {
    const s = env.settings;
    const info = env.info();
    const c = info; // izlenen ya da elle seçilen saat/konum

    for (const b of document.querySelectorAll('#p-zaman .pc, #m-zaman .pc')) b.classList.toggle('on', b.dataset.zaman === s.zaman);
    for (const b of $('p-hava').querySelectorAll('.pc')) b.classList.toggle('on', b.dataset.hava === s.hava);
    for (const f of fills) f.render();
    renderStrips();
    dial.render();
    $('e-northBadge').classList.toggle('on', !!s.northBadge);
    $('e-northBadge').setAttribute('aria-pressed', String(!!s.northBadge));
    $('e-compass').classList.toggle('on', !!north?.pinned);

    for (const key of CHECKS) $(`e-${key}`).checked = !!s[key];
    if (document.activeElement !== $('e-month')) $('e-month').value = String(c.month);
    if (document.activeElement !== $('e-day')) $('e-day').value = String(c.day);
    const known = CITIES.some(([n]) => n === c.city);
    $('e-city').value = known ? c.city : '';
    $('e-custom').classList.toggle('hidden', known);
    if (document.activeElement !== $('e-lat')) $('e-lat').value = c.lat.toFixed(2);
    if (document.activeElement !== $('e-lon')) $('e-lon').value = c.lon.toFixed(2);
    $('e-color').value = s.color;

    for (const b of $('e-sky').children) b.classList.toggle('on', b.dataset.v === s.sky);
    $('hdri-box').classList.toggle('hidden', s.sky !== 'hdri');
    $('color-box').classList.toggle('hidden', s.sky !== 'renk');
    if (env.hdri && s.hdriName) $('v-hdri').textContent = `${s.hdriName} (değiştir…)`;
    else if (s.hdriName) $('v-hdri').textContent = `${s.hdriName}: dosyayı yeniden seçin…`;

    // SketchUp durumu (anahtarın yanında kısa yazı)
    const su = env.su;
    let suText = 'bekleniyor…';
    let suTitle = 'SketchUp gölge bilgisi bekleniyor';
    if (su && su.date) {
      const [, mo, da] = su.date;
      const hh = fmtHour(su.date[3] + su.date[4] / 60 + env.suTimeShift);
      suText = `${su.city || 'SketchUp'} ${hh}`;
      suTitle = `SketchUp: ${su.city || 'konum'}, ${da} ${MONTHS[mo - 1]} ${hh}${s.follow ? '' : ' (izlenmiyor)'}`;
    }
    $('e-su').textContent = suText;
    $('e-su').title = suTitle;

    const dirName = DIRS[Math.round(((info.az % 360) + 360) % 360 / 45) % 8];
    const el = Math.round(info.el);
    const az = Math.round(((info.az % 360) + 360) % 360);
    $('e-suninfo').textContent = el > 0 ? `Güneş ${el}° · ${dirName} ${az}°` : el > -6 ? 'Alacakaranlık' : 'Gece: ay ışığı';
    $('e-suninfo').title = `Doğuş ${fmtHour(info.rise)}, batış ${fmtHour(info.set)}`;
    const ss = $('s-sun');
    if (ss) ss.textContent = `${dirName} ${az}° · ${fmtHour(info.hour)} · ${el}°`; // yön saatin solunda (Özcan 01.12 23:36)
  }

  env.onChange(() => refresh());
  refresh();
  return {
    refresh, stopPlay, showTab, closeMini,
    get compass() { return !!north?.pinned; },
    setCompass,
    onCompass: (cb) => compassListeners.push(cb),
  };
}
