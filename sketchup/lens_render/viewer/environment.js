// Lens - ortam: güneş, gökyüzü, bulut, sis, yağmur, kar, gece.
//
// Tüm ortam tek bir ayar nesnesinden (settings) hesaplanır. Ayar değişince
// gökyüzü rengi, güneş ışığı, ortam ışığı (PMREM), sis ve parçacıklar
// yeniden kurulur. Ayar nesnesi küçük bir JSON'dur; eklenti onu .skp
// dosyasının içine kaydeder.
//
// Eksen: Z yukarı, +Y SketchUp'ın yeşil ekseni. Güneş yönü "güneşe doğru"
// birim vektördür (SketchUp'ın SunDirection'ı ile aynı anlamda).

import * as THREE from 'three';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';
import { RGBELoader } from './vendor/RGBELoader.js';

const D2R = Math.PI / 180;

// ---------------------------------------------------------------------------
// Ayarlar
// ---------------------------------------------------------------------------

// Tarih varsayılanı bugün (Özcan 02.12 "zaman da default bugün gelsin"); kaydedilmiş tarih varsa o geçerli.
const TODAY = new Date();
export const DEFAULTS = Object.freeze({
  v: 3,
  follow: false,       // SketchUp Gölgeler panelini izle; varsayılan kapalı (Özcan 03.12 14:06)
  hour: 13,            // yerel saat (ondalık)
  month: TODAY.getMonth() + 1,
  day: TODAY.getDate(),
  city: 'İstanbul',
  lat: 41.01,
  lon: 28.98,
  tz: 3,
  north: 0,            // kuzey: yeşil eksenden saat yönünde derece
  northBadge: false,   // modelin yanında kalıcı kuzey rozeti
  sunPower: 1,
  sky: 'fiziksel',     // sketchup (stilin renkleri) | fiziksel | hdri | renk; varsayılan Fiziksel (Özcan 03.12 23:58)
  skyPower: 1,
  color: '#c9d6e3',
  hdriName: '',
  hdriRot: 0,
  hdriPower: 1,
  hdriSun: true,
  cloud: 0.15,
  fog: 0,
  rain: 0,
  snow: 0,
  snowCover: true,
  birikme: 0,          // yüzeylerde kar birikmesi 0-1 (0.4.71)
  wind: 0.3,
  wet: 0,
  autoExp: true,
  exposure: 0,         // EV
  preset: '',          // eski tek hazır ayar (geriye uyum)
  zaman: 'ogle',       // zaman hazır ayarı: sabah | ogle | aksam (varsayılan Öğle, Özcan 03.12)
  pencere: 0.35,       // gece pencere ışıkları: camların bu oranı sıcak ışıkla yanar (Kütüphane > Aydınlatma, v1)
  hava: '',            // hava hazır ayarı: acik | bulutlu | yagmur | kar | sis
});

export const CITIES = [
  ['İstanbul', 41.01, 28.98, 3], ['Ankara', 39.93, 32.86, 3], ['İzmir', 38.42, 27.14, 3],
  ['Antalya', 36.89, 30.71, 3], ['Bursa', 40.19, 29.06, 3], ['Adana', 37.00, 35.32, 3],
  ['Konya', 37.87, 32.48, 3], ['Gaziantep', 37.07, 37.38, 3], ['Kayseri', 38.72, 35.49, 3],
  ['Mersin', 36.81, 34.64, 3], ['Eskişehir', 39.78, 30.52, 3], ['Samsun', 41.29, 36.33, 3],
  ['Trabzon', 41.00, 39.72, 3], ['Erzurum', 39.90, 41.27, 3], ['Diyarbakır', 37.91, 40.24, 3],
  ['Van', 38.50, 43.38, 3], ['Bodrum', 37.03, 27.43, 3] /* Muğla (Bodrum) yerine (Özcan 04.12 05:36) */, ['Denizli', 37.78, 29.09, 3],
  ['Kocaeli', 40.77, 29.94, 3], ['Tekirdağ', 40.98, 27.51, 3], ['Lefkoşa', 35.19, 33.36, 3],
  ['Bakü', 40.41, 49.87, 4], ['Berlin', 52.52, 13.40, 1], ['Londra', 51.51, -0.13, 0],
  ['Dubai', 25.20, 55.27, 4], ['New York', 40.71, -74.01, -5],
];

export const PRESETS = {
  sabah:     { label: 'Sabah',      time: 'sabah', cloud: 0.15, fog: 0.08, rain: 0, snow: 0, wet: 0, wind: 0.2 },
  ogle:      { label: 'Öğle',       time: 'ogle', cloud: 0.1, fog: 0, rain: 0, snow: 0, wet: 0, wind: 0.3 },
  gunbatimi: { label: 'Gün batımı', time: 'gunbatimi', cloud: 0.25, fog: 0.05, rain: 0, snow: 0, wet: 0, wind: 0.2 },
  gece:      { label: 'Gece',       time: 'gece', cloud: 0.1, fog: 0, rain: 0, snow: 0, wet: 0, wind: 0.2 },
  bulutlu:   { label: 'Bulutlu',    cloud: 0.88, fog: 0.12, rain: 0, snow: 0, wet: 0, wind: 0.45 },
  yagmurlu:  { label: 'Yağmurlu',   cloud: 1, fog: 0.25, rain: 0.7, snow: 0, wet: 0.85, wind: 0.5 },
  karli:     { label: 'Karlı',      cloud: 0.85, fog: 0.22, rain: 0, snow: 0.7, wet: 0, wind: 0.25, snowCover: true, birikme: 1 },
  sisli:     { label: 'Sisli',      cloud: 0.6, fog: 0.75, rain: 0, snow: 0, wet: 0.2, wind: 0.1 },
};

// Hazır ayarlar ikiye ayrılır: zaman (saat) ve hava. İkisi bağımsız birleşir.
export const TIME_PRESETS = {
  sabah: { label: 'Sabah' },
  ogle: { label: 'Öğle' },
  aksam: { label: 'Akşam' },
  gece: { label: 'Gece' },
};
export const WEATHER_PRESETS = {
  acik:    { label: 'Güneş',    cloud: 0.1,  fog: 0,    rain: 0,   snow: 0,   wet: 0,    wind: 0.3, birikme: 0 },
  bulutlu: { label: 'Bulutlu', cloud: 0.88, fog: 0.12, rain: 0,   snow: 0,   wet: 0,    wind: 0.45, birikme: 0 },
  yagmur:  { label: 'Yağmur',  cloud: 1,    fog: 0.25, rain: 0.7, snow: 0,   wet: 0.85, wind: 0.5, birikme: 0 },
  kar:     { label: 'Kar',     cloud: 0.85, fog: 0.22, rain: 0,   snow: 0.7, wet: 0,    wind: 0.25, snowCover: true, birikme: 1 },
  sis:     { label: 'Sis',     cloud: 0.6,  fog: 0.75, rain: 0,   snow: 0,   wet: 0.2,  wind: 0.1, birikme: 0 },
};
export const TIME_KEYS = ['hour', 'month', 'day', 'lat', 'lon', 'tz', 'city'];
/** Zaman hazır ayarının saati: o günün doğuş/batışına göre (Lens'in kendi tarih ve konumu). */
export function presetHour(key, s) {
  const { rise, set } = sunTimes(s.lat, s.lon, s.tz, s.month, s.day);
  const r = rise ?? 6;
  const st = set ?? 18;
  return { sabah: r + 1.6, ogle: (r + st) / 2, aksam: st - 0.45, gece: Math.min(23.5, st + 2.5) }[key];
}
export const WEATHER_KEYS = ['cloud', 'fog', 'rain', 'snow', 'wet', 'wind', 'snowCover', 'birikme'];

export const SKY_TYPES = ['sketchup', 'fiziksel', 'hdri', 'renk'];

export function cleanSettings(raw) {
  const s = { ...DEFAULTS };
  if (!raw || typeof raw !== 'object') return s;
  for (const [k, def] of Object.entries(DEFAULTS)) {
    const v = raw[k];
    if (typeof v === typeof def && (typeof v !== 'number' || Number.isFinite(v))) s[k] = v;
  }
  s.hour = clamp(s.hour, 0, 24);
  s.month = Math.round(clamp(s.month, 1, 12));
  s.day = Math.round(clamp(s.day, 1, daysInMonth(s.month)));
  // 0.4.70 ve öncesi: birikme ayrı değil, kar miktarından gelirdi.
  if (typeof raw.birikme !== 'number' && s.snowCover) s.birikme = smoothstep(0.05, 0.6, s.snow);
  for (const k of ['cloud', 'fog', 'rain', 'snow', 'wind', 'wet', 'birikme', 'pencere']) s[k] = clamp(s[k], 0, 1);
  // 0.3.7 ve öncesinde varsayılan fiziksel gökyüzüydü; o kayıtlar SketchUp renkleriyle açılsın.
  if (!(raw.v >= 2) && raw.sky === 'fiziksel' && !s.zaman) s.sky = 'sketchup';
  // v3 (0.4.92): 03.12 öncesi kayıtlarda SketchUp'ı izle açık kalmıştı (eski varsayılan); konum ve saat SketchUp'tan
  // gelmesin, Lens'in kendi ayarı (İstanbul) geçerli olsun (Özcan 04.12 04:21 "SketchUp'tan bir şey geliyor"). Sonra kaydedilen seçim korunur.
  if (!(raw.v >= 3)) s.follow = false;
  s.v = DEFAULTS.v;
  if (!SKY_TYPES.includes(s.sky)) s.sky = DEFAULTS.sky;
  if (!(s.zaman in TIME_PRESETS)) s.zaman = '';
  if (!(s.hava in WEATHER_PRESETS)) s.hava = '';
  return s;
}

function clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
function smoothstep(a, b, x) { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
export function daysInMonth(m) { return [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1] || 31; }
function wrap180(a) { return ((((a + 180) % 360) + 360) % 360) - 180; }

// ---------------------------------------------------------------------------
// Güneş konumu (NOAA yaklaşık formülü; ±0,5° içinde)
// ---------------------------------------------------------------------------

function dayOfYear(month, day) {
  let n = day;
  for (let m = 1; m < month; m++) n += daysInMonth(m);
  return n;
}

/** Yükseklik ve yön (derece). az: kuzeyden saat yönünde. */
export function solarPosition(lat, lon, tz, month, day, hour) {
  const g = (2 * Math.PI / 365) * (dayOfYear(month, day) - 1 + (hour - 12) / 24);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g)
    - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g)
    + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const tst = hour * 60 + eqt + 4 * lon - 60 * tz;
  const ha = (tst / 4 - 180) * D2R;
  const phi = lat * D2R;
  const cosZ = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha);
  const el = 90 - Math.acos(clamp(cosZ, -1, 1)) / D2R;
  const az = (Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) / D2R + 180 + 360) % 360;
  return { el, az };
}

/** Coğrafi yükseklik/yön -> model ekseninde güneşe doğru birim vektör. */
export function sunVector(el, az, north) {
  const a = (az + north) * D2R; // modelde yeşil eksenden saat yönünde
  const c = Math.cos(el * D2R);
  return new THREE.Vector3(Math.sin(a) * c, Math.cos(a) * c, Math.sin(el * D2R));
}

/** Gün doğumu / batımı (yerel saat, ondalık) ya da null. */
export function sunTimes(lat, lon, tz, month, day) {
  let rise = null;
  let set = null;
  let prev = solarPosition(lat, lon, tz, month, day, 0).el;
  for (let h = 0.05; h <= 24.001; h += 0.05) {
    const el = solarPosition(lat, lon, tz, month, day, h).el;
    if (prev < -0.83 && el >= -0.83 && rise === null) rise = h;
    if (prev >= -0.83 && el < -0.83) set = h;
    prev = el;
  }
  return { rise, set };
}

export function fmtHour(h) {
  if (h === null || h === undefined) return '-';
  let m = Math.round(h * 60);
  m = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// Günün saatine göre gökyüzü ve ışık renkleri (güneş yüksekliğine göre)
// ---------------------------------------------------------------------------

// [yükseklik°, tepe, ufuk, güneş rengi, güneş gücü, ortam düzeyi]
const SKY_KEYS = [
  [-90, 0x010309, 0x03060e, 0x000000, 0, 0.025],
  [-16, 0x010309, 0x050a17, 0x000000, 0, 0.025],
  [-9, 0x050b1d, 0x141d36, 0x000000, 0, 0.05],
  [-4, 0x0e1b3a, 0x46395a, 0xff6a3a, 0, 0.13],
  [0, 0x22406c, 0xdc7448, 0xff7438, 0.5, 0.3],
  [5, 0x3460a0, 0xf0ac78, 0xffa45c, 1.5, 0.58],
  [12, 0x3c6fb8, 0xd8d3c8, 0xffcf9c, 2.3, 0.82],
  [30, 0x3972c4, 0xbad2ea, 0xffefda, 2.9, 1.0],
  [90, 0x2c66c6, 0xc2d8ee, 0xfff7ec, 3.1, 1.05],
];
const KEY_COLORS = SKY_KEYS.map((k) => [k[1], k[2], k[3]].map((h) => new THREE.Color(h)));

function skyAt(el) {
  let i = 0;
  while (i < SKY_KEYS.length - 2 && el > SKY_KEYS[i + 1][0]) i++;
  const a = SKY_KEYS[i];
  const b = SKY_KEYS[i + 1];
  const t = smoothstep(a[0], b[0], el);
  const ca = KEY_COLORS[i];
  const cb = KEY_COLORS[i + 1];
  return {
    zenith: ca[0].clone().lerp(cb[0], t),
    horizon: ca[1].clone().lerp(cb[1], t),
    sunColor: ca[2].clone().lerp(cb[2], t),
    sunI: a[4] + (b[4] - a[4]) * t,
    amb: a[5] + (b[5] - a[5]) * t,
  };
}

// three.js ACES tonlama eğrisinin JS karşılığı: sis rengini gökyüzüyle aynı
// görünür renge getirmek için (three sisi tonlamadan sonra karıştırır).
function acesOut(c, exposure) {
  const v = [c.r, c.g, c.b].map((x) => (x * exposure) / 0.6);
  const i = [
    0.59719 * v[0] + 0.35458 * v[1] + 0.04823 * v[2],
    0.07600 * v[0] + 0.90834 * v[1] + 0.01566 * v[2],
    0.02840 * v[0] + 0.13383 * v[1] + 0.83777 * v[2],
  ].map((x) => (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.4329510) + 0.238081));
  const o = [
    1.60475 * i[0] - 0.53108 * i[1] - 0.07367 * i[2],
    -0.10208 * i[0] + 1.10813 * i[1] - 0.00605 * i[2],
    -0.00327 * i[0] - 0.07276 * i[1] + 1.07602 * i[2],
  ].map((x) => clamp(x, 0, 1));
  const enc = (x) => (x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055);
  // three sis rengini doğrusal kabul edip ekrana çıkarken sRGB'ye çevirir.
  return new THREE.Color().setRGB(enc(o[0]), enc(o[1]), enc(o[2]), THREE.SRGBColorSpace);
}

// ---------------------------------------------------------------------------
// Gökyüzü kubbesi (kendi gölgelendiricimiz)
// ---------------------------------------------------------------------------

const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p;
    gl_Position.z = p.w * 0.99999; // her zaman en arkada
  }
`;

const SKY_FRAG = /* glsl */`
  uniform vec3 uSunDir, uMoonDir, uZenith, uHorizon, uGround, uSunColor, uCloudLit, uCloudShade, uFogColor;
  uniform float uSunDisc, uMoonDisc, uCloud, uCloudTime, uStars, uFogMix, uFogSpread, uGain;
  uniform vec2 uWind;
  uniform float uFlat;                         // 1: SketchUp stili (düz renkler, tonlamasız)
  uniform vec3 uFlatTop, uFlatHorizon, uFlatGround; // sRGB
  varying vec3 vDir;

  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float hash3(vec3 p) { p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0; float a = 0.5;
    for (int k = 0; k < 5; k++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
    return v;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.z;
    vec3 col;
    if (h >= 0.0) {
      col = mix(uHorizon, uZenith, pow(h, 0.42)) * uGain;
      float cs = max(dot(d, uSunDir), 0.0);
      col += uSunColor * (pow(cs, 6.0) * 0.18 + pow(cs, 48.0) * 0.45) * (1.0 - uCloud * 0.85) * uGain;

      // Yıldızlar (gece, bulutsuz kısımlar)
      float star = step(0.9975, hash3(floor(d * 420.0)));
      vec3 sky = col + vec3(star * uStars * 1.4 * smoothstep(0.02, 0.25, h));

      // Bulutlar: gökyüzü düzlemine izdüşen gürültü
      vec2 uv = d.xy / (h + 0.09) * 0.55 + uWind * uCloudTime;
      float n = fbm(uv * 1.6);
      float thr = mix(0.92, 0.12, uCloud);
      float c = smoothstep(thr, thr + 0.28, n) * smoothstep(0.0, 0.06, h);
      float n2 = fbm(uv * 1.6 + uSunDir.xy * 0.22);
      float shade = clamp((n2 - n) * 3.0 + 0.25 + uCloud * 0.45, 0.0, 1.0);
      vec3 cl = mix(uCloudLit, uCloudShade, shade);
      cl += uSunColor * pow(cs, 10.0) * 0.5 * (1.0 - c) * (1.0 - uCloud);
      col = mix(sky, cl * uGain, c * mix(0.92, 1.0, uCloud));

      // Güneş ve ay diskleri (bulutun arkasında kalır)
      float sd = smoothstep(0.99955, 0.99975, dot(d, uSunDir));
      col += uSunColor * sd * 18.0 * uSunDisc * (1.0 - c);
      float md = smoothstep(0.99945, 0.99962, dot(d, uMoonDir));
      col += vec3(0.75, 0.8, 0.9) * md * 1.6 * uMoonDisc * (1.0 - c);
    } else {
      // Ufkun altı: SketchUp'taki gibi zemin rengi, ufukta keskin çizgi
      col = mix(uHorizon * uGain, uGround, smoothstep(0.0, -0.0012, h));
    }
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    if (uFlat > 0.5) {
      // SketchUp'taki gibi: gökyüzü ufka doğru açılır, ufkun altı düz zemin rengi.
      float hh = normalize(vDir).z;
      vec3 skyC = mix(uFlatHorizon, uFlatTop, smoothstep(0.0, 0.3, hh));
      gl_FragColor.rgb = hh >= 0.0 ? skyC : uFlatGround;
    }
    // Pus / sis: zeminle aynı renge, ufuk çevresinde
    float fm = uFogMix * (1.0 - smoothstep(0.0, uFogSpread, max(h, 0.0)));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogColor, fm);
  }
`;

function skyUniforms() {
  return {
    uSunDir: { value: new THREE.Vector3(0, -0.5, 0.8).normalize() },
    uMoonDir: { value: new THREE.Vector3(0, 0.5, 0.8).normalize() },
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uGround: { value: new THREE.Color() },
    uSunColor: { value: new THREE.Color() },
    uCloudLit: { value: new THREE.Color() },
    uCloudShade: { value: new THREE.Color() },
    uFogColor: { value: new THREE.Color() },
    uSunDisc: { value: 1 },
    uMoonDisc: { value: 0 },
    uCloud: { value: 0 },
    uCloudTime: { value: 0 },
    uStars: { value: 0 },
    uFogMix: { value: 0 },
    uFogSpread: { value: 0.1 },
    uGain: { value: 1 },
    uWind: { value: new THREE.Vector2(0.6, 0.25) },
    uFlat: { value: 0 },
    uFlatTop: { value: new THREE.Vector3(0.6, 0.84, 0.94) },
    uFlatHorizon: { value: new THREE.Vector3(0.75, 0.9, 0.96) },
    uFlatGround: { value: new THREE.Vector3(0.75, 0.75, 0.78) },
  };
}

function skyMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
    side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
  });
}

// ---------------------------------------------------------------------------
// Yağmur ve kar parçacıkları (kamera çevresinde, dünyaya sabit)
// ---------------------------------------------------------------------------

const RAIN_MAX = 14000;
const SNOW_MAX = 9000;

function randomCloud(count, perDrop) {
  const pos = new Float32Array(count * perDrop * 3);
  const tip = new Float32Array(count * perDrop);
  for (let i = 0; i < count; i++) {
    const x = Math.random(); const y = Math.random(); const z = Math.random();
    for (let k = 0; k < perDrop; k++) {
      const j = i * perDrop + k;
      pos[j * 3] = x; pos[j * 3 + 1] = y; pos[j * 3 + 2] = z;
      tip[j] = k;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('tip', new THREE.BufferAttribute(tip, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
  return g;
}

const WRAP_GLSL = /* glsl */`
  uniform float uTime, uSpeed;
  uniform vec3 uCam, uBox;
  uniform vec2 uWind;
  vec3 wrapAround(vec3 w) { return mod(w - uCam + uBox * 0.5, uBox) + uCam - uBox * 0.5; }
`;

function particleUniforms(box, speed) {
  return {
    uTime: { value: 0 }, uSpeed: { value: speed }, uCam: { value: new THREE.Vector3() },
    uBox: { value: new THREE.Vector3(...box) }, uWind: { value: new THREE.Vector2() },
    uColor: { value: new THREE.Color(0.75, 0.78, 0.82) }, uAlpha: { value: 0.4 }, uPx: { value: 500 },
  };
}

function makeRain() {
  const uniforms = particleUniforms([44, 44, 26], 9.5);
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, fog: false, toneMapped: false,
    vertexShader: WRAP_GLSL + /* glsl */`
      attribute float tip;
      varying float vTip;
      void main() {
        vec3 vel = vec3(uWind * 0.45, -1.0) * uSpeed;
        vec3 w = wrapAround(position * uBox + vel * uTime);
        w -= normalize(vel) * 0.55 * tip;
        vTip = tip;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uAlpha; varying float vTip;
      void main() { gl_FragColor = vec4(uColor, uAlpha * (1.0 - vTip * 0.85)); }`,
  });
  const lines = new THREE.LineSegments(randomCloud(RAIN_MAX, 2), mat);
  lines.frustumCulled = false;
  lines.renderOrder = 10;
  return lines;
}

function makeSnow() {
  const uniforms = particleUniforms([40, 40, 22], 1.1);
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, fog: false, toneMapped: false,
    vertexShader: WRAP_GLSL + /* glsl */`
      uniform float uPx;
      void main() {
        vec3 vel = vec3(uWind * 0.8, -1.0) * uSpeed;
        vec3 sway = vec3(sin(uTime * 1.3 + position.x * 40.0), cos(uTime * 1.1 + position.y * 40.0), 0.0) * 0.35;
        vec3 w = wrapAround(position * uBox + vel * uTime) + sway;
        vec4 mv = viewMatrix * vec4(w, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(0.05 * uPx / max(-mv.z, 0.1), 1.0, 14.0);
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uAlpha;
      void main() {
        float r = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(uColor, uAlpha * smoothstep(0.5, 0.15, r));
      }`,
  });
  const pts = new THREE.Points(randomCloud(SNOW_MAX, 1), mat);
  pts.frustumCulled = false;
  pts.renderOrder = 10;
  return pts;
}

// ---------------------------------------------------------------------------
// Malzemelere ıslaklık ve kar birikmesi (yukarı bakan yüzeylere)
// ---------------------------------------------------------------------------

export const surfaceUniforms = {
  uLensWet: { value: 0 }, uLensSnow: { value: 0 }, uLensSpec: { value: 1 },
  // Gece (v1 Aydınlatma): gece payı (0 gündüz, 1 gece; SketchUp tonunda 0) ve yanan pencere oranı.
  uLensGece: { value: 0 }, uLensPencere: { value: 0.35 },
  // 'SketchUp gibi' gölgelendirme (applySketchUpShading): açık/kapalı, Koyu, Açık, güneş şiddeti.
  uLensSU: { value: 0 }, uLensSUDark: { value: 0.45 }, uLensSULight: { value: 0.8 }, uLensSUKey: { value: 1 }, uLensSUSide: { value: 1.0 },
  // Dikey yüz çarpanı (doğrusal): yatay yüzle köşe her güneş açısında ayrılsın (Özcan 01.12).
  uLensSUVert: { value: 0.793 },
  // Ters yüzler de güneşe göre tonlansın mı (1) yoksa SketchUp gibi düz mü (0).
  uLensSUBack: { value: 1 },
  // Güneş tonları (0.4.41-0.4.45 Özcan kararları) açık = 1; kapalı = SketchUp formülü birebir.
  uLensSUGraded: { value: 1 },
  // Güneş tonları açıkken sRGB'de bu değerden sonra yumuşak tavan (beyaz 255'e yapışmasın).
  uLensSUKnee: { value: 0.7 },
  // Gölgede yön tonu (Özcan 01.12): yeşil eksene bakan duvar kırmızıya bakandan bu oranda koyu,
  // güneşin tam arkasındaki duvar da yarısı kadar; yalnız gölge payında (Güneş tonları açıkken).
  uLensSUAxis: { value: 0.1 },
  // Eğime göre gölge sapması (gölge derinliği biriminde, 1 doku pikseli x tan(açı)).
  // Gölge kamerası derinliği 2,2r, genişliği 2r/4096: 1 piksel = 2/4096/2,2 = 2,2e-4.
  uLensSlopeBias: { value: 2.2e-4 },
  // Uzak gölge haritasının eğim sapması (keskin gölgelerde ikinci harita, 0.4.51).
  uLensSlopeBiasFar: { value: 4.4e-4 },
  uLensSlopeBiasMid: { value: 1e-4 },
  // Güneş yönü (dünya, yüzeyden güneşe): gölge normal kaydırması ışık tarafına yapılsın.
  uLensSunDir: { value: new THREE.Vector3(0, 0, 1) },
  // Mesafe tonu (Özcan 01.12, 'uzak koyu, belirgin'): bakılan noktadan (yörünge merkezi) uzaktaki
  // yüz koyulaşır; uzaklık uLensDToneNear'dan başlar, uLensDToneLen sonra tam ton (uLensDTone).
  // Yüzey gölgelendiricisinde: ara görüntü, ek geçiş, bellek yok; Lens zemini hariç (LENS_NO_DTONE).
  uLensDTone: { value: 0 }, uLensDToneNear: { value: 10 }, uLensDToneLen: { value: 3 },
  // 1: ton yalnız dikey yüzlerde (duvar, pencere kenarı); döşeme, tavan, kiriş altı değişmez.
  uLensDToneVert: { value: 1 },
};

// Alçak güneşte yüzeylerdeki ince çapraz çizgiler (gölge çizgilenmesi, Özcan 01.12):
// sabit sapma eğik gelen ışıkta yetmiyor. Sapma, ışığın yüzeye geliş açısının tanjantıyla büyür.
const lensShadowPars = THREE.ShaderChunk.shadowmap_pars_fragment
  .replace('shadowCoord.z += shadowBias;', 'shadowCoord.z += shadowBias - lensSlopeB * lensSlope;');

// Keskin gölgeler, üç katman (0.4.77): 0. harita kameranın önündeki ~30 m'yi keskin kapsar (yakın),
// 2. harita ~100 m'yi (orta), 1. harita (ışığı 0 olan uzak güneş) tüm modeli. Nokta hangi haritanın
// içindeyse en keskini kullanılır; harita kenarının %8'lik bandında bir sonrakiyle yumuşakça karışır.
// İnce parçalar (tel, dikme) doku pikseline göre fazla inceyse o haritaya katılmaz (batcher.js
// skipShadow): kaba haritada noktalı leke ya da buğu yerine hiç gölge yok, yakın harita çizer.
// Eski 0.4.76 bulanık uzak örnekleme (buğu, Özcan 02.12) kalktı: her harita düz PCF.
const lensPcOf = (k) => `vDirectionalShadowCoord[ ${k} ].xyz / vDirectionalShadowCoord[ ${k} ].w`;
const lensShadowArgs = (k) => `directionalShadowMap[ ${k} ], directionalLightShadows[ ${k} ].shadowMapSize, directionalLightShadows[ ${k} ].shadowIntensity, directionalLightShadows[ ${k} ].shadowBias, directionalLightShadows[ ${k} ].shadowRadius, vDirectionalShadowCoord[ ${k} ]`;
const lensWeightFn = `
float lensMapWeight( vec3 pc ) {
  if ( pc.z > 1.0 ) return 0.0;
  float d = min( min( pc.x, 1.0 - pc.x ), min( pc.y, 1.0 - pc.y ) );
  return smoothstep( 0.004, 0.08, d );
}
`;
// SLOPE(k): yüzey gölgelendiricisinde haritanın eğim sapması; zeminde boş.
const lensCascadeBody = (slope) => `
  float wN = lensMapWeight( ${lensPcOf(0)} );
  float s = 1.0;
  if ( wN > 0.0 ) { ${slope('uLensSlopeBias')} s = getShadow( ${lensShadowArgs(0)} ); }
  if ( wN < 1.0 ) {
    float sF;
  #if NUM_DIR_LIGHT_SHADOWS > 2
    float wM = lensMapWeight( ${lensPcOf(2)} );
    float sM = 1.0;
    if ( wM > 0.0 ) { ${slope('uLensSlopeBiasMid')} sM = getShadow( ${lensShadowArgs(2)} ); }
    if ( wM < 1.0 ) { ${slope('uLensSlopeBiasFar')} sM = mix( getShadow( ${lensShadowArgs(1)} ), sM, wM ); }
    sF = sM;
  #else
    ${slope('uLensSlopeBiasFar')} sF = getShadow( ${lensShadowArgs(1)} );
  #endif
    s = mix( sF, s, wN );
  }
  return s;
`;
const lensCascadeFn = `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
${lensWeightFn}
float lensCascadeShadow() {
${lensCascadeBody((u) => `lensSlopeB = ${u};`)}
}
#endif
`;
const DIR_SHADOW_LINE = 'directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';
if (!THREE.ShaderChunk.lights_fragment_begin.includes(DIR_SHADOW_LINE)) console.warn('Lens: gölge satırı bulunamadı (three sürümü?)');
const lensLightsBegin = THREE.ShaderChunk.lights_fragment_begin.replace(DIR_SHADOW_LINE, `
    #if NUM_DIR_LIGHT_SHADOWS > 1 && ( UNROLLED_LOOP_INDEX == 1 || UNROLLED_LOOP_INDEX == 2 )
    #elif NUM_DIR_LIGHT_SHADOWS > 1 && UNROLLED_LOOP_INDEX == 0
    directLight.color *= ( directLight.visible && receiveShadow ) ? lensCascadeShadow() : 1.0;
    #else
    lensSlopeB = uLensSlopeBias;
    ${DIR_SHADOW_LINE}
    #endif`);
// Zemin gölge katmanı (ShadowMaterial) da iki haritayı çarpmasın, aynı seçimi yapsın.
const lensShadowMask = `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
${lensWeightFn}
float lensCascadeMask() {
${lensCascadeBody(() => '')}
}
#endif
float getShadowMask() {
  float shadow = 1.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
  shadow = lensCascadeMask();
  #elif defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  shadow = getShadow( ${lensShadowArgs(0)} );
  #endif
  return shadow;
}`;

function patchShader(shader) {
  shader.uniforms.uLensWet = surfaceUniforms.uLensWet;
  shader.uniforms.uLensSnow = surfaceUniforms.uLensSnow;
  shader.uniforms.uLensSpec = surfaceUniforms.uLensSpec;
  shader.uniforms.uLensGece = surfaceUniforms.uLensGece;
  shader.uniforms.uLensPencere = surfaceUniforms.uLensPencere;
  for (const k of ['uLensSU', 'uLensSUDark', 'uLensSULight', 'uLensSUKey', 'uLensSUSide', 'uLensSlopeBias', 'uLensSlopeBiasFar', 'uLensSlopeBiasMid', 'uLensSUVert', 'uLensSUBack', 'uLensSunDir', 'uLensSUGraded', 'uLensSUKnee', 'uLensSUAxis', 'uLensDTone', 'uLensDToneNear', 'uLensDToneLen', 'uLensDToneVert']) shader.uniforms[k] = surfaceUniforms[k];
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vLensN;\nvarying vec3 vLensW;\nuniform vec3 uLensSunDir;')
    // Gölge normal kaydırması yüzün ön normali yönündeydi. Güneş yüzün arkasından gelince
    // (ör. ters dönmüş yüzler) nokta ışıktan uzağa kayıp yüz kendi gölgesinde kalıyordu:
    // Hürriyet'teki ters yüzler hep koyu ve düz (Testçi 0.4.43). Kaydırma artık güneş tarafına.
    .replace('#include <shadowmap_vertex>', THREE.ShaderChunk.shadowmap_vertex.replace(
      'shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * directionalLightShadows[ i ].shadowNormalBias, 0 );',
      'shadowWorldPosition = worldPosition + vec4( shadowWorldNormal * (dot(shadowWorldNormal, uLensSunDir) < 0.0 ? -1.0 : 1.0) * directionalLightShadows[ i ].shadowNormalBias, 0 );'))
    .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
#ifdef USE_BATCHING
vLensN = normalize(mat3(modelMatrix) * mat3(batchingMatrix) * objectNormal);
vLensW = (modelMatrix * batchingMatrix * vec4(position, 1.0)).xyz;
#elif defined(USE_INSTANCING)
vLensN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
vLensW = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
#else
vLensN = normalize(mat3(modelMatrix) * objectNormal);
vLensW = (modelMatrix * vec4(position, 1.0)).xyz;
#endif`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vLensN;\nvarying vec3 vLensW;\nuniform float uLensGece, uLensPencere;\nuniform float uLensWet, uLensSnow, uLensSpec, uLensSU, uLensSUDark, uLensSULight, uLensSUKey, uLensSUSide, uLensSlopeBias, uLensSlopeBiasFar, uLensSlopeBiasMid, uLensSUVert, uLensSUBack, uLensSUGraded, uLensSUKnee, uLensSUAxis, uLensDTone, uLensDToneNear, uLensDToneLen, uLensDToneVert;\nuniform vec3 uLensSunDir;\nfloat lensSlope = 0.0;\nfloat lensSlopeB = 0.0;\nvec3 lensToSRGB(vec3 c) { c = max(c, 0.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }\nvec3 lensToLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }')
    .replace('#include <shadowmap_pars_fragment>', lensShadowPars + lensCascadeFn)
    .replace('#include <lights_fragment_begin>', `#if NUM_DIR_LIGHTS > 0
      {
        float lensNL = clamp(dot(normal, directionalLights[0].direction), 0.0, 1.0);
        lensSlope = min(sqrt(max(0.0, 1.0 - lensNL * lensNL)) / max(lensNL, 0.2), 5.0);
      }
      #endif
      ${lensLightsBegin}`)
    // 'SketchUp gibi' renklerde parlama yok (SketchUp da göstermez); ıslak yüzey yine parlar.
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      {
        float lensSpec = max(uLensSpec, uLensWet);
        reflectedLight.directSpecular *= lensSpec;
        reflectedLight.indirectSpecular *= lensSpec;
        // Güneş payı (N·L x gölge), güneşten gelen yayılan ışığın malzeme rengine oranından çıkar.
        if (uLensSU > 0.5) {
          float m = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
          float dd = diffuseColor.r == m ? reflectedLight.directDiffuse.r : (diffuseColor.g == m ? reflectedLight.directDiffuse.g : reflectedLight.directDiffuse.b);
          float x = m > 1e-5 ? clamp(dd / (m * RECIPROCAL_PI * uLensSUKey), 0.0, 1.0) : 0.0;
          // SketchUp'ın ölçülen formülü (Testçi 01.12, açı panelleri, Simple Style 80/45):
          // sRGB renk x f, f = 1,431 x Koyu + 1,016 x Açık x güneş payı, kanal kanal 255'te kesilir.
          // Ön ve ters yüze aynı f (ters yüz de güneşe göre tonlanır). f 1'i geçer: güneşli gri
          // ve renkli yüzler taban renginden parlaktır (gri 162 -> 224); beyaz hemen 255'e yapışır.
          float fd = 1.431 * uLensSUDark;
          float f;
          if (uLensSUGraded > 0.5) {
            // Güneş tonları (Özcan 01.12): duvarlar gök payında %10 koyu (0.4.42-0.4.43),
            // güneşe sırtını dönen yüz %15 koyu (0.4.41); değerler doğrusal, sRGB'ye çevrilir.
            vec3 lensWN = normalize(vLensN) * (gl_FrontFacing ? 1.0 : -1.0);
            float lensSky = mix(uLensSUVert, 1.0, abs(lensWN.z));
            // Gölgede yön tonu (0.4.52): duvarlar baktığı yöne göre ayrışsın, köşe gölgede de belli olsun.
            vec2 lensH = lensWN.xy / max(length(lensWN.xy), 1e-4);
            vec2 lensSH = uLensSunDir.xy / max(length(uLensSunDir.xy), 1e-4);
            float lensDir = (1.0 - uLensSUAxis * lensH.y * lensH.y) * (1.0 - 0.5 * uLensSUAxis * max(0.0, -dot(lensH, lensSH)));
            // Oran ekranda (sRGB) görünen fark: %10 seçildi = görünen ton %10 koyu.
            f = fd * pow(lensSky, 0.4545) * mix(1.0, lensDir, (1.0 - abs(lensWN.z)) * (1.0 - x)) + 1.016 * uLensSULight * x;
            #if NUM_DIR_LIGHTS > 0
            if (dot(normal, directionalLights[0].direction) <= 0.0) f *= pow(uLensSUSide, 0.4545);
            #endif
          } else {
            f = fd + 1.016 * uLensSULight * x;
          }
          vec3 lensV = lensToSRGB(diffuseColor.rgb) * f;
          if (uLensSUGraded > 0.5) {
            // Beyaz ve çok açık renkler 255'e yapışmasın (köşe kaybolmasın): eşikten sonra yumuşak tavan.
            float k = uLensSUKnee;
            vec3 over = max(lensV - k, 0.0);
            lensV = min(lensV, vec3(k)) + (1.0 - k) * (1.0 - exp(-over / (1.0 - k)));
          }
          reflectedLight.directDiffuse = lensToLin(min(lensV, vec3(1.0)));
          reflectedLight.indirectDiffuse = vec3(0.0);
        }
      }`)
    // Gece pencere ışıkları (v1 Aydınlatma, fikir 10): saydam yüzeyler (cam) gece hücre hücre (1,5 m × 3 m kat)
    // rastgele sıcak ışıkla yanar; oran Aydınlatma panelindeki çubuk. Gündüz ve SketchUp tonunda yok.
    .replace('#include <opaque_fragment>', `if (uLensGece > 0.001 && uLensPencere > 0.001 && diffuseColor.a < 0.95) {
        vec3 lensC = floor(vec3(vLensW.xy / 1.5, vLensW.z / 3.0));
        float lensH = fract(sin(dot(lensC, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
        if (lensH < uLensPencere) outgoingLight += vec3(1.0, 0.72, 0.42) * (0.6 + 0.6 * fract(lensH * 91.7)) * uLensGece;
      }
      #include <opaque_fragment>`)
    // Mesafe tonu: ekrana giden sRGB renkte (0.4.54'teki ara görüntü çarpımıyla aynı sonuç).
    .replace('#include <colorspace_fragment>', `#include <colorspace_fragment>
#ifndef LENS_NO_DTONE
      if (uLensDTone != 0.0) {
        float lensVert = mix(1.0, smoothstep(0.85, 0.5, abs(normalize(vLensN).z)), uLensDToneVert);
        gl_FragColor.rgb *= 1.0 + uLensDTone * lensVert * smoothstep(0.0, 1.0, (vViewPosition.z - uLensDToneNear) / uLensDToneLen);
      }
#endif`)
    .replace('#include <roughnessmap_fragment>', /* glsl */`#include <roughnessmap_fragment>
      {
        float lensUp = (gl_FrontFacing ? 1.0 : -1.0) * normalize(vLensN).z;
        float upw = clamp(lensUp, 0.0, 1.0);
        float wet = uLensWet * (0.35 + 0.65 * upw);
        diffuseColor.rgb *= 1.0 - 0.32 * wet;
        roughnessFactor = mix(roughnessFactor, 0.07, wet);
        float snowMask = smoothstep(0.45, 0.8, lensUp) * uLensSnow * step(0.6, diffuseColor.a);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.98), snowMask);
        roughnessFactor = mix(roughnessFactor, 0.72, snowMask);
      }`);
}

/** Bir MeshStandardMaterial'ı ıslaklık/kar için hazırlar. */
export function patchMaterial(m) {
  m.onBeforeCompile = patchShader;
  m.customProgramCacheKey = () => 'lens-yuzey-17';
  return m;
}

// ---------------------------------------------------------------------------
// Ortam denetleyicisi
// ---------------------------------------------------------------------------

export class Environment {
  constructor({ renderer, scene, sun, hemi, ground }) {
    this.renderer = renderer;
    this.scene = scene;
    this.sun = sun;
    this.hemi = hemi;
    this.ground = ground;
    // SketchUp stilinin renkleri (Stiller > Arka plan): gökyüzü, zemin, arka plan.
    this.style = { sky: [154, 214, 239], ground: [191, 191, 198], bg: [255, 255, 255], draw_sky: true, draw_ground: true };
    this.styleKnown = false;
    // "SketchUp" gökyüzünde zemin düz renk (ışıktan etkilenmez), gölgeler üstüne ayrı katman.
    this.groundStd = ground.material;
    this.groundFlat = new THREE.MeshBasicMaterial({ toneMapped: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 });
    this.groundShadow = new THREE.Mesh(ground.geometry, new THREE.ShadowMaterial({
      opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2,
    }));
    this.groundShadow.receiveShadow = true;
    this.groundShadow.material.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <shadowmask_pars_fragment>', lensShadowMask); };
    this.groundShadow.material.customProgramCacheKey = () => 'lens-zemin-golge-4';
    // Keskin gölgelerin uzak haritası: ışığı yok, yalnız gölge haritası. Güneş ya da model
    // değişince (en çok saniyede bir) yenilenir; her karede çizilen yalnız yakın harita.
    this.sunFar = new THREE.DirectionalLight(0xffffff, 0);
    this.sunFar.castShadow = false;
    this.sunFar.shadow.mapSize.set(2048, 2048);
    this.sunFar.shadow.autoUpdate = false;
    this.farAt = 0;
    scene.add(this.sunFar);
    scene.add(this.sunFar.target);
    // Orta harita (0.4.77): yakın haritanın ötesinde ~100 m'ye kadar keskin. Kamera hareket edince
    // ya da model/güneş değişince yenilenir; kamera dururken her karede çizilmez. Sahnede uzak
    // güneşten sonra eklenir: gölgelendiricide 2. sıradadır.
    this.sunMid = new THREE.DirectionalLight(0xffffff, 0);
    this.sunMid.castShadow = false;
    this.sunMid.shadow.mapSize.set(4096, 4096);
    this.sunMid.shadow.autoUpdate = false;
    this.midKey = '';
    scene.add(this.sunMid);
    scene.add(this.sunMid.target);
    this.groundShadow.visible = false;
    this.groundShadow.renderOrder = 1;
    ground.add(this.groundShadow);
    this.settings = { ...DEFAULTS };
    this.su = null;          // SketchUp'tan gelen güneş bilgisi
    this.suTimeShift = 0;    // SketchUp saatinin yorum düzeltmesi (saat)
    this.shadowsOn = false; // gölge varsayılan kapalı (Özcan 03.12 14:06)
    this.center = new THREE.Vector3();
    this.radius = 10;
    this.groundZ = 0;
    this.listeners = [];
    this.hidden = { rain: false, snow: false }; // Lens gruplarından gizlenen efektler
    this.look = null;
    this.hdri = null;        // { texture, envRT, sunDir }
    this.time = 0;
    this.cloudTime = 0;
    this.envDirty = true;
    this.envAt = 0;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;
    this.roomEnv = this.pmrem.fromScene(new RoomEnvironment(), 0.04);

    this.uniforms = skyUniforms();
    this.skyMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), skyMaterial(this.uniforms));
    this.skyMesh.scale.setScalar(100);
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -1000;
    scene.add(this.skyMesh);

    // Ortam ışığı için ayrı gökyüzü: güneş diski ve sis olmadan.
    this.envUniforms = { ...this.uniforms, uSunDisc: { value: 0 }, uMoonDisc: { value: 0 }, uStars: { value: 0 }, uFogMix: { value: 0 }, uCloud: { value: 0 } }; // bulut ayrı: Güneş'teki görsel bulut ışığa girmez
    this.envScene = new THREE.Scene();
    const envSky = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), skyMaterial(this.envUniforms));
    envSky.scale.setScalar(10);
    this.envScene.add(envSky);

    this.fog = new THREE.FogExp2(0xffffff, 0);
    scene.fog = this.fog;

    this.rain = makeRain();
    this.snow = makeSnow();
    scene.add(this.rain, this.snow);

    this.apply();
  }

  onChange(cb) { this.listeners.push(cb); }

  /** Ayarları değiştirir. silent: kaydetme/yayınlama yapma (ör. eklentiden geldiyse). */
  set(patch, { silent = false } = {}) {
    // SketchUp izleme yalnız SU düğmesiyle açılıp kapanır (Özcan 03.12): tarih/saat/konum değişince izleme
    // kapanmaz; izleme kapanınca Lens'in kendi değerleri SketchUp'ınkilerle ezilmez.
    // Elle değişen saat zaman hazır ayarını bozar; tarih ya da konum değişince hazır ayarın saati yeniden hesaplanır.
    if (!('zaman' in patch) && 'hour' in patch && patch.hour !== this.settings.hour) patch = { ...patch, zaman: '' };
    else if (!('hour' in patch) && TIME_PRESETS[patch.zaman ?? this.settings.zaman] && TIME_KEYS.some((k) => k !== 'hour' && k in patch && patch[k] !== this.settings[k])) {
      patch = { ...patch, hour: presetHour(patch.zaman ?? this.settings.zaman, { ...this.settings, ...patch }) };
    }
    if (!('hava' in patch) && WEATHER_KEYS.some((k) => k in patch && patch[k] !== this.settings[k])) patch = { ...patch, hava: '' };
    this.settings = cleanSettings({ ...this.settings, ...patch });
    this.apply();
    if (!silent) for (const cb of this.listeners) cb(this.settings);
  }

  replace(settings) {
    this.settings = cleanSettings(settings);
    this.apply();
  }

  /** Zaman hazır ayarı: saati o günün doğuş/batışına göre ayarlar. */
  applyTime(key) {
    if (!TIME_PRESETS[key]) return;
    const patch = { zaman: key, hour: presetHour(key, this.settings), preset: '' };
    if (this.settings.sky !== 'fiziksel') patch.sky = 'fiziksel';
    this.set(patch);
  }

  /** Hava hazır ayarı: bulut, sis, yağmur, kar, ıslaklık, rüzgar. */
  applyWeather(key) {
    const p = WEATHER_PRESETS[key];
    if (!p) return;
    const patch = { hava: key, preset: '' };
    if (p.snowCover) patch.snowCover = true;
    // Bulut, yağmur, kar ve sis fiziksel gökyüzünde görünür.
    if (key !== 'acik' && this.settings.sky === 'sketchup') patch.sky = 'fiziksel';
    // Islak ve Rüzgar kendi göstergeleriyle ayarlanır; hava seçimi onları değiştirmez (Testçi 02.12).
    for (const k of WEATHER_KEYS) if (k in p && k !== 'wet' && k !== 'wind') patch[k] = p[k];
    this.set(patch);
  }

  /** Seçili havaya yeniden basınca hava kapanır: bulut, yağmur, kar, sis, birikme sıfır (Özcan 02.12 "gölge gibi"). */
  clearWeather() {
    this.set({ hava: '', preset: '', cloud: 0, fog: 0, rain: 0, snow: 0, birikme: 0, snowCover: false, sunPower: 1 }); // seçimsiz = etkisiz varsayılan, güneş gücü %100 (Özcan 03.12 14:28)
  }

  applyPreset(key) {
    const p = PRESETS[key];
    if (!p) return;
    const patch = { preset: key };
    for (const k of ['cloud', 'fog', 'rain', 'snow', 'wet', 'wind', 'snowCover', 'birikme']) if (k in p) patch[k] = p[k];
    if (p.time) {
      const s = this.currentSolar();
      const { rise, set } = sunTimes(s.lat, s.lon, s.tz, s.month, s.day);
      const r = rise ?? 6;
      const st = set ?? 18;
      patch.hour = { sabah: r + 1.6, ogle: (r + st) / 2, gunbatimi: st - 0.45, gece: Math.min(23.5, st + 2.5) }[p.time];
      patch.follow = false;
    }
    if (this.settings.sky !== 'fiziksel' && p.time) patch.sky = 'fiziksel';
    this.set(patch);
  }

  // --- SketchUp güneşi -----------------------------------------------------

  /** SketchUp stilindeki gökyüzü/zemin renkleri değişti. */
  setSketchUpStyle(msg) {
    const ok = (c) => Array.isArray(c) && c.length === 3 && c.every((v) => Number.isFinite(v));
    for (const k of ['sky', 'ground', 'bg']) if (ok(msg[k])) this.style[k] = msg[k].map((v) => clamp(v, 0, 255));
    if (typeof msg.draw_sky === 'boolean') this.style.draw_sky = msg.draw_sky;
    if (typeof msg.draw_ground === 'boolean') this.style.draw_ground = msg.draw_ground;
    this.styleKnown = true;
    this.apply();
    for (const cb of this.listeners) cb(this.settings, { fromSketchUp: true });
  }

  setSketchUpSun(msg) {
    this.su = msg;
    if (Number.isFinite(msg.light)) this.suLight = clamp(msg.light / 100, 0, 1);
    if (Number.isFinite(msg.dark)) this.suDark = clamp(msg.dark / 100, 0, 1);
    this.suTimeShift = 0;
    this.suNorth = msg.north || 0;
    this.suCalibrated = false;
    if (msg.dir && msg.date) {
      // SketchUp'ın saatini ve kuzeyini, kendi yönüyle (SunDirection) doğrula.
      const d = new THREE.Vector3().fromArray(msg.dir).normalize();
      const elSU = Math.asin(clamp(d.z, -1, 1)) / D2R;
      const azSU = Math.atan2(d.x, d.y) / D2R;
      const [, mo, da, hh, mi] = msg.date;
      const tz = Number.isFinite(msg.tz) ? msg.tz : Math.round(msg.lon / 15);
      for (const shift of [0, tz, -tz]) {
        const p = solarPosition(msg.lat, msg.lon, tz, mo, da, hh + mi / 60 + shift);
        if (Math.abs(p.el - elSU) < 1.5 && Math.abs(d.z) < 0.999) {
          this.suTimeShift = shift;
          this.suNorth = wrap180(azSU - p.az);
          this.suCalibrated = true;
          break;
        }
      }
    }
    if (this.settings.follow || this.suShade) this.apply();
    for (const cb of this.listeners) cb(this.settings, { fromSketchUp: true });
  }

  /** SketchUp izlenirken geçerli saat/konum; değilse ayarlar. */
  currentSolar() {
    const s = this.settings;
    if (s.follow && this.su && this.su.date) {
      const [, mo, da, hh, mi] = this.su.date;
      const tz = Number.isFinite(this.su.tz) ? this.su.tz : Math.round(this.su.lon / 15);
      // Modelde coğrafi konum yoksa (SketchUp varsayılanı Boulder) Lens'in konumu, varsayılan İstanbul (Özcan 02.12).
      if (this.su.geo === false) {
        return { lat: s.lat, lon: s.lon, tz: s.tz, month: mo, day: da, hour: (hh + mi / 60 + this.suTimeShift + 24) % 24,
          north: this.suNorth, city: s.city, fromSU: true };
      }
      return {
        lat: this.su.lat, lon: this.su.lon, tz, month: mo, day: da,
        hour: (hh + mi / 60 + this.suTimeShift + 24) % 24, north: this.suNorth,
        city: this.su.city || 'SketchUp konumu', fromSU: true,
      };
    }
    return { lat: s.lat, lon: s.lon, tz: s.tz, month: s.month, day: s.day, hour: s.hour, north: s.north, city: s.city, fromSU: false };
  }

  adoptSketchUpSun() {
    if (!this.su || !this.su.date) return;
    const c = this.currentSolar();
    Object.assign(this.settings, {
      lat: c.lat, lon: c.lon, tz: c.tz, month: c.month, day: c.day, hour: c.hour,
      north: Math.round(c.north * 10) / 10, city: c.city,
    });
  }

  sunDirection() {
    const s = this.settings;
    if (s.sky === 'hdri' && s.hdriSun && this.hdri?.sunDir) return this.hdri.sunDir.clone();
    if (s.follow && this.su?.dir && this.su.geo !== false) return new THREE.Vector3().fromArray(this.su.dir).normalize();
    const c = this.currentSolar();
    const p = solarPosition(c.lat, c.lon, c.tz, c.month, c.day, c.hour);
    return sunVector(p.el, p.az, c.north);
  }

  // --- Sahne sınırları (gölge kamerası ve zemin) ---------------------------

  setBounds(center, radius, minZ, box = null, casterBox = null) {
    this.box = box ? box.clone() : null;
    // Gölge düşürenlerin kutusu (çizgiler ve yerdeki düz yüzler hariç): keskin gölgelerde
    // harita bu kutunun ışık uzayındaki izinden büyük olmaz (dışında gölge zaten yok).
    this.casterBox = casterBox && !casterBox.isEmpty() ? casterBox.clone() : null;
    this.center.copy(center);
    this.radius = radius;
    this.groundZ = minZ;
    this.ground.position.z = minZ - 0.001;
    this.placeLight();
  }

  placeLight() {
    const r = this.radius;
    this.sun.target.position.copy(this.center);
    this.sun.position.copy(this.center).addScaledVector(this.lightDir || new THREE.Vector3(0.5, -0.4, 0.75).normalize(), r * 3);
    surfaceUniforms.uLensSunDir.value.copy(this.sun.position).sub(this.sun.target.position).normalize();
    this.shadowKey = '';
    this.setShadowRect(-r, r, -r, r);
    const f = this.sunFar;
    f.target.position.copy(this.sun.target.position);
    f.position.copy(this.sun.position);
    const fc = f.shadow.camera;
    fc.left = -r; fc.right = r; fc.bottom = -r; fc.top = r; fc.near = r * 1.9; fc.far = r * 4.1;
    fc.updateProjectionMatrix();
    const ft = (2 * r) / f.shadow.mapSize.x;
    f.shadow.normalBias = ft * 1.2;
    f.shadow.bias = -0.00005;
    surfaceUniforms.uLensSlopeBiasFar.value = ft / (2.2 * r);
    fc.userData.lensTexel = ft; // ince parçalar bu doku pikseline göre elenir (batcher skipShadow)
    f.shadow.needsUpdate = true;
    const m = this.sunMid;
    m.target.position.copy(this.sun.target.position);
    m.position.copy(this.sun.position);
    this.midKey = '';
    this.setShadowRect(-r, r, -r, r, m);
  }

  /**
   * Gölge haritasının ışık uzayındaki dikdörtgeni. Derinlik aralığı hep tüm model (2r-4r):
   * dikdörtgenin dışındaki gölge düşürenler de içeri gölge verir. Normal kaydırması ve eğim
   * sapması doku pikseline göre ölçeklenir.
   */
  setShadowRect(left, right, bottom, top, light = this.sun) {
    const cam = light.shadow.camera;
    const r = this.radius;
    cam.left = left; cam.right = right; cam.bottom = bottom; cam.top = top;
    // Model, ışıktan 2r-4r uzaklıkta: derinlik aralığı dar tutulursa gölge sapması
    // (kayık sınırlar) küçülür. Yüzey çizgilenmesine karşı normal yönünde ~1 doku pikseli kaydırma.
    cam.near = r * 1.9; cam.far = r * 4.1;
    cam.updateProjectionMatrix();
    const half = Math.max(right - left, top - bottom) / 2;
    const texel = (2 * half) / light.shadow.mapSize.x;
    light.shadow.normalBias = texel * 1.2;
    light.shadow.bias = -0.00005;
    // Eğim sapması derinlik biriminde: 1 doku pikseli / derinlik aralığı (2,2r).
    if (light === this.sun) surfaceUniforms.uLensSlopeBias.value = texel / (2.2 * r);
    else {
      surfaceUniforms.uLensSlopeBiasMid.value = texel / (2.2 * r);
      cam.userData.lensTexel = texel;
      light.shadow.needsUpdate = true;
    }
  }

  /**
   * Keskin gölgeler (Özcan 01.12, saçak altı şeritler): gölge haritası tüm araziyi değil,
   * kameranın gördüğü model bölümünü kapsar; yakından bakınca gölge kenarları keskinleşir.
   * Görüş piramidinden ışınlar model kutusuyla kesilir, noktalar ışık uzayına çevrilir.
   * Boyut çeyrek oktav adımlarla, merkez doku pikseline oturtulur (kamera dönerken gölge kenarı
   * kıpırdamasın). camera null ya da ayar kapalıysa tüm model.
   */
  fitShadow(camera) {
    const box = this.box;
    const r = this.radius;
    const far = this.sunFar;
    // İkinci (uzak) harita yalnız keskin gölgeler açıkken.
    // Model kutusu henüz yokken de açık (0.4.99): ilk parça gelince gölge ışığı sayısı değişip tüm
    // gölgelendiriciler yeniden derlenmesin (ilk yüklemede tam bir derleme turu, Testçi 0.4.98).
    const cascade = this.sun.castShadow && this.shadowFit !== false && !!camera;
    if (far.castShadow !== cascade) { far.castShadow = cascade; far.shadow.needsUpdate = true; }
    if (this.sunMid.castShadow !== cascade) { this.sunMid.castShadow = cascade; this.sunMid.shadow.needsUpdate = true; }
    if (!this.sun.castShadow || !box || !(r > 0)) return;
    if (!cascade) {
      if (this.shadowKey !== 'tum') { this.shadowKey = 'tum'; this.setShadowRect(-r, r, -r, r); }
      return;
    }
    // Model düzenlenirken uzak harita da güncel kalsın (saniyede bir, yakın harita küçükken).
    const now = performance.now();
    if (this.nearSmall && now - this.farAt > 1000) { far.shadow.needsUpdate = true; this.sunMid.shadow.needsUpdate = true; this.farAt = now; }
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    const key = `${e.map((v) => v.toFixed(3)).join(',')}|${camera.projectionMatrix.elements[0].toFixed(4)},${camera.projectionMatrix.elements[5].toFixed(4)}|${this.sun.position.x.toFixed(3)},${this.sun.position.y.toFixed(3)},${this.sun.position.z.toFixed(3)}|${r}`;
    if (key === this.shadowKey) return;
    this.shadowKey = key;
    const lc = this._fitCam || (this._fitCam = new THREE.OrthographicCamera());
    lc.position.copy(this.sun.position);
    lc.lookAt(this.sun.target.position);
    lc.updateMatrixWorld();
    const inv = lc.matrixWorldInverse;
    const p = new THREE.Vector3();
    const ndc = new THREE.Vector3();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, hits = 0;
    const add = (v) => { p.copy(v).applyMatrix4(inv); minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); hits++; };
    // Görüş piramidinden 9x9 ışın: model kutusuna giriş (t0) ve çıkış (t1) uzaklıkları.
    const N = 8;
    const big = box.clone().expandByScalar(r * 0.02);
    const rays = [];
    let tNear = Infinity;
    const hit = new THREE.Vector3();
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const ray = new THREE.Ray();
      ndc.set((i / N) * 2 - 1, (j / N) * 2 - 1, -1).unproject(camera);
      if (camera.isOrthographicCamera) {
        ray.origin.copy(ndc);
        ray.direction.set(0, 0, -1).transformDirection(camera.matrixWorld);
      } else {
        ray.origin.copy(camera.position);
        ray.direction.copy(ndc).sub(camera.position).normalize();
      }
      const inside = big.containsPoint(ray.origin);
      if (!inside && !ray.intersectBox(big, hit)) continue;
      const t0 = inside ? 0 : hit.distanceTo(ray.origin);
      const back = new THREE.Ray(ray.at(r * 8 + t0, new THREE.Vector3()), ray.direction.clone().negate());
      const t1 = back.intersectBox(big, hit) ? hit.distanceTo(ray.origin) : t0;
      rays.push([ray, t0, t1]);
      tNear = Math.min(tNear, t0);
    }
    if (!rays.length) { this.nearSmall = false; this.setShadowRect(-r, r, -r, r); return; }
    // Yakın bölge: en yakın model noktasından sonra 30 m ya da o uzaklığın %80'i kadar (0.4.77; önce
    // 12 m idi, terasta önümüzdeki gölge yarı yolda buğulanıyordu, Özcan 02.12). Orta bölge 100 m
    // ya da 3 katı. Ötesi uzak haritadan gelir. Dik (ortografik) görünümde bölünme yok.
    const ortho = camera.isOrthographicCamera;
    const fit = (split) => {
      minX = Infinity; maxX = -Infinity; minY = Infinity; maxY = -Infinity; hits = 0;
      for (const [ray, t0, t1] of rays) {
        if (t0 > split) continue;
        add(ray.at(t0, new THREE.Vector3()));
        add(ray.at(Math.min(t1, split), new THREE.Vector3()));
      }
      // Görüş içindeki (ve bölgedeki) kutu köşeleri.
      for (let k = 0; k < 8; k++) {
        const c = new THREE.Vector3(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z);
        ndc.copy(c).project(camera);
        if (Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1 && ndc.z >= -1 && ndc.z <= 1 && c.distanceTo(camera.position) <= split) add(c);
      }
      if (!hits) return null;
      // Gölge düşürenlerin ışık uzayındaki izi: bunun dışına gölge düşmez (harita dışı = aydınlık).
      if (this.casterBox) {
        const cb = this.casterBox;
        let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
        for (let k = 0; k < 8; k++) {
          p.set(k & 1 ? cb.max.x : cb.min.x, k & 2 ? cb.max.y : cb.min.y, k & 4 ? cb.max.z : cb.min.z).applyMatrix4(inv);
          a0 = Math.min(a0, p.x); a1 = Math.max(a1, p.x); b0 = Math.min(b0, p.y); b1 = Math.max(b1, p.y);
        }
        minX = Math.max(minX, a0); maxX = Math.min(maxX, a1); minY = Math.max(minY, b0); maxY = Math.min(maxY, b1);
        // Görünen bölgede gölge düşüren yok: küçük bir harita yeter.
        if (minX > maxX || minY > maxY) { minX = maxX = (a0 + a1) / 2; minY = maxY = (b0 + b1) / 2; }
      }
      // Kenar payı %12 (harita kenarındaki %8'lik karışma bandı görünen bölgenin dışında kalsın);
      // en az 1,5 m, en çok tüm model; boyut çeyrek oktav adımlarla, merkez doku pikseline oturur.
      let half = Math.max(maxX - minX, maxY - minY) / 2 * 1.12;
      half = Math.min(r, Math.max(1.5, half));
      half = Math.min(r, r * Math.pow(2, Math.ceil(Math.log2(half / r) * 4) / 4));
      const texel = (2 * half) / 4096;
      let cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
      cx = Math.round(cx / texel) * texel; cy = Math.round(cy / texel) * texel;
      cx = Math.max(-r + half, Math.min(r - half, cx)); cy = Math.max(-r + half, Math.min(r - half, cy));
      return [cx, cy, half];
    };
    const near = fit(ortho ? Infinity : tNear + Math.max(30, tNear * 0.8));
    if (!near) { this.nearSmall = false; this.setShadowRect(-r, r, -r, r); return; }
    const mid = (ortho ? null : fit(tNear + Math.max(100, tNear * 3))) || near;
    const wasSmall = this.nearSmall;
    this.nearSmall = near[2] < r * 0.99;
    if (this.nearSmall && !wasSmall) { far.shadow.needsUpdate = true; this.farAt = now; }
    this.setShadowRect(near[0] - near[2], near[0] + near[2], near[1] - near[2], near[1] + near[2]);
    const mk = mid.map((v) => v.toFixed(3)).join(',');
    if (mk !== this.midKey) { this.midKey = mk; this.setShadowRect(mid[0] - mid[2], mid[0] + mid[2], mid[1] - mid[2], mid[1] + mid[2], this.sunMid); }
  }

  setShadows(on) {
    this.shadowsOn = on;
    this.sun.castShadow = on && (this.look?.keyI ?? 1) > 0.02;
  }

  // --- HDRI ---------------------------------------------------------------

  /** file: seçilen dosya ya da { url, name } (Lens kütüphanesinden, Özcan 02.12). */
  loadHdri(file) {
    return new Promise((resolve, reject) => {
      const own = !file.url;
      const url = own ? URL.createObjectURL(file) : file.url;
      new RGBELoader().setDataType(THREE.FloatType).load(url, (tex) => {
        if (own) URL.revokeObjectURL(url);
        tex.mapping = THREE.EquirectangularReflectionMapping;
        if (this.hdri) { this.hdri.texture.dispose(); this.hdri.envRT?.dispose(); }
        this.hdri = { texture: tex, envRT: this.pmrem.fromEquirectangular(tex), texSun: findBrightest(tex) };
        this.set({ sky: 'hdri', hdriName: file.name });
        resolve();
      }, undefined, (err) => { if (own) URL.revokeObjectURL(url); reject(err); });
    });
  }

  // --- Hesap ----------------------------------------------------------------

  apply() {
    const s = this.settings;
    const dir = this.sunDirection();
    const el = Math.asin(clamp(dir.z, -1, 1)) / D2R;
    const k = skyAt(el);
    const cloud = Math.max(s.cloud, s.rain * 0.95, s.snow * 0.8);
    const over = Math.pow(cloud, 1.3) * 0.88;

    // Kapalı hava: gökyüzü griye, ışık yumuşar.
    const lumH = k.horizon.r * 0.3 + k.horizon.g * 0.59 + k.horizon.b * 0.11;
    const grey = new THREE.Color(0.62, 0.65, 0.69).multiplyScalar(Math.min(1, lumH * 1.25) * (1 - 0.25 * s.rain));
    const zenith = k.zenith.clone().lerp(grey.clone().multiplyScalar(0.85), over);
    const horizon = k.horizon.clone().lerp(grey, over);

    const fogAmt = clamp(s.fog + s.rain * 0.25 + s.snow * 0.3, 0, 1);
    const sunEff = k.sunI * (1 - 0.9 * Math.pow(cloud, 1.4)) * (1 - 0.65 * fogAmt) * s.sunPower;
    const night = 1 - smoothstep(-10, -3, el);
    const moonDir = new THREE.Vector3(-dir.x, -dir.y, Math.max(0.45, -dir.z)).normalize();
    const moonEff = 0.22 * night * (1 - 0.85 * cloud) * s.sunPower;
    const useMoon = moonEff > sunEff;
    let keyDir = useMoon ? moonDir : dir;
    let keyColor = useMoon ? new THREE.Color(0xa9bdf5) : k.sunColor.clone().lerp(new THREE.Color(0xffffff), over * 0.5);
    let keyI = useMoon ? moonEff : sunEff;

    // Pozlama: göz/kamera gibi, karanlıkta açılır.
    const light = k.amb * (1 - 0.35 * over);
    let exp = Math.pow(2, s.exposure);
    if (s.autoExp) exp *= clamp(Math.pow(Math.max(light, 0.02), -0.5), 1, 4.2);

    const st = this.style;
    const groundRGB = st.draw_ground ? st.ground : st.bg;
    const groundCol = new THREE.Color().setRGB(groundRGB[0] / 255, groundRGB[1] / 255, groundRGB[2] / 255, THREE.SRGBColorSpace);
    const groundBase = groundCol.clone().multiplyScalar(0.25 * light + 0.06 * keyI * Math.max(dir.z, 0));

    const u = this.uniforms;
    u.uSunDir.value.copy(dir);
    u.uMoonDir.value.copy(moonDir);
    u.uZenith.value.copy(zenith);
    u.uHorizon.value.copy(horizon);
    u.uGround.value.copy(groundBase);
    u.uSunColor.value.copy(k.sunColor).multiplyScalar(smoothstep(-3, 1, el));
    const cloudLit = new THREE.Color(1, 1, 1).multiplyScalar(0.95 * light + 0.02)
      .add(k.sunColor.clone().multiplyScalar(0.12 * k.sunI * (1 - over)));
    cloudLit.lerp(grey, over * 0.6);
    u.uCloudLit.value.copy(cloudLit);
    u.uCloudShade.value.copy(cloudLit).multiplyScalar(0.5).lerp(zenith, 0.25);
    u.uSunDisc.value = el > -1 ? 1 : 0;
    u.uMoonDisc.value = night;
    // Güneş seçiliyken gökyüzünde hafif bulut: yalnız kubbede görünür; ışık, gölge ve güneş hesabı yukarıdaki `cloud` ile aynı kalır (Özcan 03.12 14:29).
    this.envUniforms.uCloud.value = cloud; // ortam ışığı haritası görsel bulutu almaz
    u.uCloud.value = s.hava === 'acik' ? Math.max(cloud, 0.52) : cloud;
    u.uStars.value = night * (1 - cloud);
    u.uGain.value = s.skyPower;
    u.uWind.value.set(0.6, 0.25).multiplyScalar(0.25 + s.wind);

    // Sis / pus: zemin uzakta ufuk rengine karışır, gökyüzü de ufukta aynı renge.
    const density = 0.00012 + fogAmt * fogAmt * 0.03 + s.rain * 0.003;
    // Ufkun hemen üstündeki gökyüzü rengi (kubbedeki pow(h, 0.42) eğrisiyle h≈0,03).
    const fogLin = horizon.clone().lerp(zenith, 0.23).lerp(grey, 0.4 * fogAmt).multiplyScalar(s.skyPower);
    this.fog.density = density;
    this.fog.color.copy(acesOut(fogLin, exp));
    // Kubbe sisi tonlamadan sonra karıştırır: ekrandaki (sRGB) değer gider.
    const fc = {};
    this.fog.color.getRGB(fc, THREE.SRGBColorSpace);
    u.uFogColor.value.setRGB(fc.r, fc.g, fc.b, THREE.LinearSRGBColorSpace);
    u.uFogMix.value = clamp(density * 2200, 0, 1);
    u.uFogSpread.value = 0.05 + fogAmt * 0.9;

    // Gökyüzü türü
    const scene = this.scene;
    const flat = s.sky === 'sketchup';
    this.skyMesh.visible = s.sky === 'fiziksel' || flat;
    u.uFlat.value = flat ? 1 : 0;
    const v3 = (c) => new THREE.Vector3(c[0] / 255, c[1] / 255, c[2] / 255);
    const top = v3(st.draw_sky ? st.sky : st.bg);
    u.uFlatTop.value.copy(top);
    u.uFlatHorizon.value.copy(st.draw_sky ? top.clone().lerp(new THREE.Vector3(1, 1, 1), 0.35) : top);
    u.uFlatGround.value.copy(v3(groundRGB));
    // Zemin: SketchUp stilinde düz renk + gölge katmanı, diğerlerinde ışıkla.
    this.groundStd.color.copy(groundCol);
    this.groundFlat.color.copy(groundCol);
    this.ground.material = flat ? this.groundFlat : this.groundStd;
    this.groundShadow.visible = flat;
    scene.backgroundRotation.set(0, 0, 0);
    scene.environmentRotation.set(0, 0, 0);
    if (s.sky === 'hdri' && this.hdri) {
      const rot = s.hdriRot * D2R;
      scene.background = this.hdri.texture;
      scene.backgroundIntensity = s.hdriPower;
      scene.backgroundRotation.set(Math.PI / 2, 0, rot);
      scene.environmentRotation.set(Math.PI / 2, 0, rot);
      this.hdri.sunDir = this.hdri.texSun ? texToWorld(this.hdri.texSun, rot) : null;
      if (s.hdriSun && this.hdri.sunDir) {
        keyDir = this.hdri.sunDir;
        keyColor = new THREE.Color(0xfff1e0);
        keyI = (this.hdri.sunDir.z > 0 ? 2.4 : 0) * s.sunPower * s.hdriPower;
      }
      exp = Math.pow(2, s.exposure);
    } else if (s.sky === 'renk' || (s.sky === 'hdri' && !this.hdri)) {
      scene.background = new THREE.Color(s.color);
      scene.backgroundIntensity = 1;
      this.skyMesh.visible = false;
    } else {
      scene.background = null;
    }
    if (s.sky !== 'fiziksel') {
      this.fog.density = s.fog > 0 || s.rain > 0 || s.snow > 0 ? density : 0;
      if (flat) {
        const h = u.uFlatHorizon.value;
        this.fog.color.setRGB(h.x, h.y, h.z, THREE.SRGBColorSpace);
        const fc2 = {};
        this.fog.color.getRGB(fc2, THREE.SRGBColorSpace);
        u.uFogColor.value.setRGB(fc2.r, fc2.g, fc2.b, THREE.LinearSRGBColorSpace);
        u.uFogMix.value = clamp(this.fog.density * 2200, 0, 1); // açık havada renkler birebir kalsın
      } else {
        this.fog.color.copy(scene.background?.isColor ? scene.background : this.fog.color);
      }
    }

    // Işıklar
    this.lightDir = keyDir.clone();
    // SketchUp gökyüzünde ışık SketchUp'taki gibi beyaza yakın: beyaz duvar krem görünmesin.
    if (s.sky === 'sketchup' && !useMoon) keyColor.lerp(new THREE.Color(0xffffff), 0.75);
    this.sun.color.copy(keyColor);
    this.sun.intensity = keyI;
    this.sun.castShadow = this.shadowsOn && keyI > 0.02;
    this.hemi.color.copy(zenith).lerp(new THREE.Color(1, 1, 1), 0.3);
    this.hemi.groundColor.copy(groundBase).multiplyScalar(2);
    this.hemi.intensity = (s.sky === 'fiziksel' ? 0.3 * light : 0.25) * s.skyPower;
    this.renderer.toneMappingExposure = exp;
    surfaceUniforms.uLensSpec.value = 1;
    surfaceUniforms.uLensSU.value = 0;
    surfaceUniforms.uLensGece.value = this.suShade ? 0 : night;
    surfaceUniforms.uLensPencere.value = s.pencere;
    this.gece = this.suShade ? 0 : night;
    if (this.suShade) this.applySketchUpShading();
    this.placeLight();

    // Islaklık / kar
    surfaceUniforms.uLensWet.value = s.wet;
    surfaceUniforms.uLensSnow.value = s.birikme; // hava menüsündeki Kar birikmesi göstergesi

    // Parçacıklar
    const pLight = clamp(0.35 + light * 0.6, 0.2, 1);
    this.rain.visible = s.rain > 0.01 && !this.hidden.rain;
    this.rain.geometry.setDrawRange(0, Math.round(RAIN_MAX * s.rain) * 2);
    this.rain.material.uniforms.uColor.value.setRGB(0.72 * pLight, 0.76 * pLight, 0.82 * pLight);
    this.rain.material.uniforms.uAlpha.value = 0.28 + 0.2 * s.rain;
    this.snow.visible = s.snow > 0.01 && !this.hidden.snow;
    this.snow.geometry.setDrawRange(0, Math.round(SNOW_MAX * s.snow));
    this.snow.material.uniforms.uColor.value.setRGB(0.95 * pLight, 0.96 * pLight, 1.0 * pLight);
    this.snow.material.uniforms.uAlpha.value = 0.85;
    for (const p of [this.rain, this.snow]) p.material.uniforms.uWind.value.set(1, 0.4).multiplyScalar(s.wind * 2.2);

    this.look = { el, dir, keyI, light, cloud, fogAmt, useMoon, exp };
    this.envDirty = true;
  }

  /**
   * 'SketchUp gibi' renkler: SketchUp'ın kendi gölgelendirmesi (yüzey kalıbı yamasında).
   * Yüzün doğrusal ışığı = Koyu + Açık x max(0, N·L), en çok 1; gölgede kalan yer
   * yalnız Koyu. Koyu/Açık SketchUp Gölgeler panelinden (varsayılan 45 / 80).
   * Gök yansıması ve parlama yok, ton eşleme kapalı (viewer.js).
   */
  applySketchUpShading() {
    this.sun.color.setRGB(1, 1, 1);
    this.sun.intensity = Math.PI;
    this.hemi.intensity = 0;
    this.scene.environmentIntensity = 0;
    this.renderer.toneMappingExposure = 1;
    const u = surfaceUniforms;
    u.uLensSpec.value = 0;
    u.uLensSU.value = 1;
    u.uLensSUDark.value = this.suDark ?? 0.45;
    u.uLensSULight.value = this.suLight ?? 0.8;
    u.uLensSUKey.value = this.sun.intensity;
  }

  rebuildEnvMap() {
    const s = this.settings;
    let target = null;
    if (s.sky === 'fiziksel') {
      const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 100);
      this.envRT?.dispose();
      this.envRT = rt;
      target = rt.texture;
      this.scene.environmentIntensity = 0.75 * s.skyPower;
    } else if (s.sky === 'hdri' && this.hdri) {
      target = this.hdri.envRT.texture;
      this.scene.environmentIntensity = s.hdriPower * s.skyPower;
    } else {
      target = this.roomEnv.texture;
      this.scene.environmentIntensity = 0.55 * s.skyPower;
    }
    this.scene.environment = target;
    if (this.suShade) this.scene.environmentIntensity = 0;
  }

  /** Her karede: bulut ve parçacık animasyonu, zemin kamerayı izler. */
  update(dt, camera, viewportHeight) {
    this.time += dt;
    this.cloudTime += dt * 0.006;
    this.uniforms.uCloudTime.value = this.cloudTime;
    const now = performance.now();
    if (this.envDirty && now - this.envAt > 150) {
      this.envDirty = false;
      this.envAt = now;
      this.rebuildEnvMap();
    }
    const cp = camera.position;
    this.skyMesh.position.copy(cp);
    // Zemin "sonsuz": kameranın altında durur, ufuk çizgisi gerçek ufukta kalır.
    this.ground.position.x = Math.round(cp.x);
    this.ground.position.y = Math.round(cp.y);
    const fovPx = camera.isPerspectiveCamera ? viewportHeight / (2 * Math.tan((camera.fov * D2R) / 2)) : viewportHeight / 10;
    for (const p of [this.rain, this.snow]) {
      if (!p.visible) continue;
      const pu = p.material.uniforms;
      pu.uTime.value = this.time;
      pu.uCam.value.copy(cp);
      pu.uPx.value = fovPx;
    }
  }

  /** Arayüz için okunur özet. */
  info() {
    const c = this.currentSolar();
    const p = solarPosition(c.lat, c.lon, c.tz, c.month, c.day, c.hour);
    const t = sunTimes(c.lat, c.lon, c.tz, c.month, c.day);
    const dir = this.sunDirection();
    // Yön, gerçekten kullanılan güneş vektöründen (SketchUp/HDRI olabilir).
    const az = (Math.atan2(dir.x, dir.y) / D2R - c.north + 720) % 360;
    return {
      ...c, el: Math.asin(clamp(dir.z, -1, 1)) / D2R, az: Number.isFinite(az) ? az : p.az,
      rise: t.rise, set: t.set, calibrated: this.suCalibrated,
    };
  }
}

// HDRI'deki en parlak nokta = güneş. Doku uzayında (Y yukarı) yön döner.
function findBrightest(tex) {
  const { data, width, height } = tex.image;
  if (!data || !width) return null;
  let best = -1;
  let bi = 0;
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 250000)));
  const ch = data.length / (width * height);
  for (let y = 0; y < height / 2; y += step) { // yalnızca üst yarı (gökyüzü)
    for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * ch;
      const l = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
      if (l > best) { best = l; bi = y * width + x; }
    }
  }
  if (best < 2) return null; // belirgin güneş yok
  const x = bi % width;
  const y = Math.floor(bi / width);
  const u = (x + 0.5) / width;
  const v = 1 - (y + 0.5) / height; // flipY
  const phi = (u - 0.5) * 2 * Math.PI;
  const lat = (v - 0.5) * Math.PI;
  return new THREE.Vector3(Math.cos(phi) * Math.cos(lat), Math.sin(lat), Math.sin(phi) * Math.cos(lat));
}

// Doku yönünü (Y yukarı), sahnedeki döndürmeyle Z-yukarı dünya yönüne çevirir.
// three.js arka planı dünya yönünü R(-açılar) ile dokuya çevirir; burada tersi.
function texToWorld(t, rot) {
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-Math.PI / 2, 0, -rot, 'XYZ'));
  return t.clone().applyMatrix4(m.invert()).normalize();
}
