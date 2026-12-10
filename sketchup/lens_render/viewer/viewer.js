// Lens - canlı render görüntüleyicisi (teknik deneme).
//
// SketchUp eklentisinden WebSocket ile gelen mesajları sahneye uygular.
// Protokol: docs/protokol.md. Eksen: Z yukarı, birim: metre.

import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { Environment, patchMaterial, cleanSettings, surfaceUniforms, TIME_PRESETS, WEATHER_PRESETS, DEFAULTS } from './environment.js';
import { initEnvPanel } from './env_panel.js';
import { NorthTool } from './north_tool.js';
import { initScenes, initGroups } from './modules.js';
import { initNavigation, MOUSE_DEFAULTS } from './navigation.js';
import { VIEWS, placeView, makeAxes, scaleDashes } from './views.js';
import { initSceneStage } from './scene_stage.js';
import { initViewPad } from './view_pad.js';
import { makeFill } from './ui_kit.js';
import { createBatcher, uvProjeksiyon } from './batcher.js';
import { Effects } from './effects.js';
import { initKutuphane } from './kutuphane.js';
import { createIsiklar } from './isiklar.js';
import { initYerlestirme, TAKIMLAR } from './yerlestirme.js';
import { URETILEN, uret } from './nesne_uret.js';
import { createLensNesneler } from './lens_nesneler.js';
import { createCevre, indir as cevreWeb, cozumle as cevreCozumle, sorgu as cevreSorgu } from './cevre.js';
import { SIVA_RENK, KAPLAMA_URET, desen as cepheDeseni } from './cephe_doku.js';

// Görüntüleyicinin sürümü: SketchUp'taki Ruby'nin sürümüyle (hello.surum) aynı olmalı. 000_lens_render.rb ile birlikte artar.
const LENS_SURUM = '1.3.3';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

// ---------------------------------------------------------------------------
// Sahne kurulumu
// ---------------------------------------------------------------------------

const canvas = document.getElementById('view');
// Yazım Düzeni (Özcan 04.12 00:01 "tüm yazılar Yazım Düzeni olsun"): ipuçları, düğme adları ve kısa bildirimler
// her kelimenin baş harfi büyük (Türkçe i → İ). Bağlaçlar ve birimler (fps, cm, px) olduğu gibi kalır;
// kullanıcı içeriği (sahne/model adları) değişmez: yalnız title, aria-label, ipucu ve bildirim yazıları.
const YD_KUCUK = new Set(['ve', 'ile', 'veya', 'ya', 'da', 'de', 'ki', 'cm', 'px', 'ms', 'sn', 'mb', 'ev']);
function yazimDuzeni(t) {
  return String(t).split(/(\s+|\/|\(|-)/).map((w, i) => {
    if (!w || /^\s+$/.test(w) || !/^[a-zçğıöşü]/.test(w) || (i > 0 && YD_KUCUK.has(w))) return w;
    return w[0].toLocaleUpperCase('tr') + w.slice(1);
  }).join('');
}
function ydUygula(el) {
  for (const a of ['title', 'aria-label']) { const v = el.getAttribute?.(a); if (v) { const y = yazimDuzeni(v); if (y !== v) el.setAttribute(a, y); } }
  // Tarayıcının kendi ipucu yerine Lens ipucu (düğmenin dikey ortasından sağa): title → data-tip (Özcan 04.12 00:32).
  const t = el.getAttribute?.('title');
  if (t && !(el instanceof SVGElement)) { el.dataset.tip = t; el.removeAttribute('title'); if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', t); }
}
// İpucu yeri: önce düğmenin sağında, dikey ortada; başka bir düğmenin üstüne biniyorsa solda, sonra üstte, sonra altta.
function ipucuGoster(el, metin) {
  const tip = document.getElementById('rail-tip');
  if (!tip || !metin) return;
  tip.textContent = yazimDuzeni(metin); tip.classList.remove('ust', 'sag', 'alt'); tip.style.display = 'block';
  const q = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, ara = 8, my = q.top + q.height / 2;
  // Üst/alt adayları kabın (alt hap, üst çubuk) kenarından ölçülür: yazı kabın içindeki düğmelere binmez.
  const kap = el.closest('#corner, #bar')?.getBoundingClientRect() || q, ust = Math.min(q.top, kap.top), alt = Math.max(q.bottom, kap.bottom);
  const adaylar = [
    ['sag', q.right + ara, my, { l: q.right + ara, t: my - h / 2, r: q.right + ara + w, b: my + h / 2 }],
    ['', q.left - ara, my, { l: q.left - ara - w, t: my - h / 2, r: q.left - ara, b: my + h / 2 }],
    ['ust', q.left + q.width / 2, ust - ara, { l: q.left + q.width / 2 - w / 2, t: ust - ara - h, r: q.left + q.width / 2 + w / 2, b: ust - ara }],
    ['alt', q.left + q.width / 2, alt + ara, { l: q.left + q.width / 2 - w / 2, t: alt + ara, r: q.left + q.width / 2 + w / 2, b: alt + ara + h }],
  ];
  // Alt haptaki açıklamalar üstte çıkar (Özcan 04.12 10:10 "kare sınırı üstte çıksın").
  if (el.closest('#corner')) adaylar.unshift(adaylar.splice(2, 1)[0]);
  // Bilgi açıklaması sola, Test açıklaması sağa açılır (Özcan 04.12 12:20).
  if (el.id === 'b-info') adaylar.unshift(adaylar.splice(adaylar.findIndex((x) => x[0] === ''), 1)[0]);
  if (el.id === 'b-test') adaylar.unshift(adaylar.splice(adaylar.findIndex((x) => x[0] === 'sag'), 1)[0]);
  const ekranda = (k) => k.l >= 4 && k.r <= innerWidth - 4 && k.t >= 4 && k.b <= innerHeight - 4;
  // Yazı hiçbir düğmeye, seçim ve giriş kutusuna binmez (Özcan 04.12 11:38 "gölgenin açıklaması şehrin üstüne geliyor").
  const digerleri = [...document.querySelectorAll('button, .rb, select, input:not([type=hidden]):not([type=file]), [data-tip]')].filter((b) => b !== el && !el.contains(b) && !b.contains(el) && b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden').map((b) => b.getBoundingClientRect());
  // Açık kartlar (Hız Testi, Bilgi) da engel: yazı kartın üstüne binmez (Özcan 06.12 02:27 "üstüne gelince sadece").
  for (const id of ['test-card', 'info-card']) { const c = document.getElementById(id); if (c && !c.classList.contains('hidden') && !c.contains(el)) digerleri.push(c.getBoundingClientRect()); }
  const ortak = (k) => digerleri.reduce((t, r) => t + (r.width ? Math.max(0, Math.min(r.right, k.r) - Math.max(r.left, k.l)) * Math.max(0, Math.min(r.bottom, k.b) - Math.max(r.top, k.t)) : 0), 0);
  const ekrandakiler = adaylar.filter((a) => ekranda(a[3]));
  const sec = ekrandakiler.find((a) => !ortak(a[3])) || ekrandakiler.sort((a, b) => ortak(a[3]) - ortak(b[3]))[0] || adaylar[0];
  if (sec[0]) tip.classList.add(sec[0]);
  tip.style.left = `${sec[1]}px`; tip.style.top = `${sec[2]}px`;
  // Okunacak kadar kalır, sonra kendiliğinden kaybolur (Özcan 06.12 02:29 "1-2 sn"): 2 sn.
  clearTimeout(ipucuSure); ipucuSure = setTimeout(ipucuKapat, 2000);
}
let ipucuSure = 0;
function ipucuKapat() { clearTimeout(ipucuSure); const tip = document.getElementById('rail-tip'); if (tip) { tip.style.display = 'none'; tip.classList.remove('ust', 'sag', 'alt'); } }
document.addEventListener('mouseover', (e) => { const el = e.target.closest?.('[data-tip]'); if (el && !el.contains(e.relatedTarget)) ipucuGoster(el, el.dataset.tip); });
document.addEventListener('mouseout', (e) => { const el = e.target.closest?.('[data-tip]'); if (el && !el.contains(e.relatedTarget)) ipucuKapat(); });
document.addEventListener('pointerdown', () => ipucuKapat(), true);
{
  const yaziKutulari = new Set(['rail-tip', 'flash']);
  const metin = (el) => { for (const n of el.childNodes) if (n.nodeType === 3) { const y = yazimDuzeni(n.nodeValue); if (y !== n.nodeValue) n.nodeValue = y; } };
  document.querySelectorAll('[title], [aria-label]').forEach(ydUygula);
  new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === 'attributes') ydUygula(m.target);
      else for (const n of m.addedNodes) { if (n.nodeType === 1) { ydUygula(n); n.querySelectorAll?.('[title], [aria-label]').forEach(ydUygula); } }
      const k = m.target.nodeType === 3 ? m.target.parentElement : m.target;
      if (k && yaziKutulari.has(k.id)) metin(k);
    }
  }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['title', 'aria-label'] });
}

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
// Çözünürlük çarpanı: ekranın piksel oranı (en çok 2) = %100. Yalnız Görüntü kipinden gelir ve sabit kalır:
// Hızlı %75, Dengeli %100, Keskin %150. Ayrı çözünürlük göstergesi ve FPS'ye göre otomatik azaltma
// kararsızdı, kaldırıldı (Özcan 03.12 "stabil çalışmıyor ... kaldıralım").
const BASE_PIXEL_RATIO = Math.min(window.devicePixelRatio || 1, 2);
const KIP_PCT = { hizli: 75, dengeli: 100, keskin: 150 };
let resPct = 100;
try { resPct = KIP_PCT[localStorage.getItem('lens.kip')] || 100; localStorage.removeItem('lens.cozunurluk.v2'); } catch (e) { /* yok say */ }
// En çok 3 kat: dev tampon ekran kartını boğmasın.
let pixelRatio = Math.min(3, BASE_PIXEL_RATIO * resPct / 100);
// İlk ayırmada da 4K tampon sınırı (0.4.98; bkz. tamponOrani).
renderer.setPixelRatio(Math.min(pixelRatio, Math.sqrt(3840 * 2160 / Math.max(1, window.innerWidth * window.innerHeight))));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
// Ton eşleme Ayarlar > Renkler'e göre kurulur (aşağıda setTone).
renderer.toneMapping = THREE.NoToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// Hız testi için gölge haritası süresi (ms, kare başına toplanır).
const shadowStat = { ms: 0 };
{
  const sm = renderer.shadowMap;
  const orig = sm.render.bind(sm);
  sm.render = (...a) => { const t = performance.now(); orig(...a); shadowStat.ms += performance.now() - t; };
}

const scene = new THREE.Scene();

// Zemin 20 km'ye uzanır ve kamerayı izler: kenarı gerçek ufka çok yakın kalır.
const FAR = 40000;
const perspCamera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.05, FAR);
perspCamera.position.set(8, -10, 6);
const orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, -5000, 5000);
let camera = perspCamera;
let orthoHeight = 10;

// Z yukarı: OrbitControls kurulurken kameranın yukarı yönünü alır.
perspCamera.up.set(0, 0, 1);
orthoCamera.up.set(0, 0, 1);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.target.set(0, 0, 0.5);
// Fare hareketleri SketchUp ile aynı (navigation.js); varsayılan olarak sağ tuş kaydırır, Ayarlar'dan değişir.
// Windows'ta orta tuş tarayıcının otomatik kaydırmasını açmasın.
canvas.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
canvas.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });

const hemi = new THREE.HemisphereLight(0xdfeaff, 0x5b5346, 0.6);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xfff3e0, 2.6);
sun.position.set(30, -20, 40);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
// Yakın gölge haritası yalnız bir şey değişince yeniden çizilir (0.4.98, iki dış inceleme): güneş, gölge alanı
// (kamera), model ya da görünürlük. Kamera dururken her karede 4096² çizim yapılmaz; görüntü aynıdır.
// Güvenlik için en geç 2 sn'de bir yine yenilenir; hız testinde her karede yenilenir (ölçümler karşılaştırılabilir kalsın).
sun.shadow.autoUpdate = false;
let golgeSurum = 0; // model/görünürlük değişince artar
let sonGolgeAnahtari = '', sonGolgeAt = 0, golgeYenileme = 0;
function golgeAnahtari() {
  const c = sun.shadow.camera, p = sun.position, t = sun.target.position;
  return [golgeSurum, batch.builds, sun.castShadow, sun.shadow.mapSize.x, p.x, p.y, p.z, t.x, t.y, t.z, c.left, c.right, c.top, c.bottom, c.near, c.far].join();
}
scene.add(sun);
scene.add(sun.target);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  patchMaterial(new THREE.MeshStandardMaterial({
    color: 0xb9b4ab, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4,
  }))
);
ground.material.defines = { LENS_NO_DTONE: 1 }; // mesafe tonu zemine uygulanmaz (ufukta koyu bant)
ground.receiveShadow = true;
ground.position.z = -0.001;
ground.scale.set(20000, 20000, 1);
scene.add(ground);

const env = new Environment({ renderer, scene, sun, hemi, ground });
// Kenar çizgisi ve girinti gölgesi (0.4.54 denemesi): ikisi kapalıyken sahne doğrudan çizilir.
const effects = new Effects(renderer);
effects.getBox = () => env.box;
effects.getGroundZ = () => env.groundZ;

// SketchUp eksenleri (Lens grupları > Yardımcılar > Eksenler ile aç/kapa).
const axes = makeAxes();
try { axes.visible = localStorage.getItem('lens.eksen') !== '0'; } catch (e) { /* yok say */ }
scene.add(axes);

// Tüm SketchUp içeriği bu düğümün altında; kök tanımın kapsayıcısıdır.
const world = new THREE.Group();
// Lens armatürleri gece yanar (v1 Aydınlatma): kameraya en yakın 8 tanesi gerçek ışık.
const isiklar = createIsiklar({ scene });
world.matrixAutoUpdate = false;
world.userData = { defId: 'root', inheritMat: null };
scene.add(world);
// Hızlı çizim (deneme): aynı malzemeli parçalar tek çizimde (batcher.js).
const batch = createBatcher({ scene, world });
// v2 (0.4.29): varsayılan açık. Özcan'ın modelinde 2 fps -> 15 fps (uzaktan hız testi, 30.11).

// ---------------------------------------------------------------------------
// Durum
// ---------------------------------------------------------------------------

const defs = new Map();      // defId -> { meshes:[{geometry, mat}], children:[...] , tris }
const defNodes = new Map();  // defId -> Set<Object3D>  (içeriği o tanım olan kapsayıcılar)
const instNodes = new Map(); // instId -> Set<Object3D>
// instId -> tanımdaki çocuk kaydı (0.4.98, Codex): taşınan alt parçanın yeni matrisi kayda da yazılır; üst grubun
// sonradan eklenen kopyası parçayı eski yerde kurmaz.
const cocukKaydi = new Map();
const materials = new Map(); // matId -> THREE.Material
const tagVisible = new Map(); // tagId -> bool
const pendingParts = new Map(); // defId -> [parça başlıkları] (son parça gelene kadar)
// Malzemesiz yüzeyler: SketchUp gibi ön yüz stilin ön rengi, arka yüz stilin arka rengi (Özcan: bodrumlar
// SketchUp'ta gri, Lens'te beyazdı; ters dönmüş yüzeyler SketchUp'ta arka yüz rengiyle görünür).
// Tek malzeme, ek çizim yok: renk seçimi parça gölgelendiricide gl_FrontFacing ile.
const defaultBack = { value: new THREE.Color(0xe6e3de) };
const defaultMaterial = patchMaterial(new THREE.MeshStandardMaterial({ color: 0xe6e3de, roughness: 0.8, side: THREE.DoubleSide }));
{
  const base = defaultMaterial.onBeforeCompile;
  defaultMaterial.onBeforeCompile = (shader, r) => {
    base(shader, r);
    shader.uniforms.uLensBack = defaultBack;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uLensBack;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( gl_FrontFacing ? diffuse : uLensBack, opacity );');
  };
  defaultMaterial.customProgramCacheKey = () => 'lens-yuzey-1-arka';
}
// Serbest kenarlar (yüzü olmayan çizgiler, ör. DWG'den gelen araba sembolleri):
// SketchUp stilinin kenar rengiyle ince çizgi. Hızlı çizimde hepsi tek çizgi grubunda.
const lineMaterial = new THREE.LineBasicMaterial({ color: 0x000000, toneMapped: false });
// Özcan 01.12: "çizgiler şimdilik gereksiz". Varsayılan kapalı; Lens grupları > Çizgiler ile
// açılır. Kapalıyken malzeme görünmez, çizim yükü yok; açıp kapatmak yeniden kurulum istemez.
try { lineMaterial.visible = localStorage.getItem('lens.cizgi') === '1'; } catch (e) { lineMaterial.visible = false; }
function setFaceColors(msg) {
  if (msg.edge) lineMaterial.color.setRGB(msg.edge[0] / 255, msg.edge[1] / 255, msg.edge[2] / 255, THREE.SRGBColorSpace);
  const c = (a) => a && new THREE.Color().setRGB(a[0] / 255, a[1] / 255, a[2] / 255, THREE.SRGBColorSpace);
  const f = c(msg.face_front), b = c(msg.face_back);
  if (f) defaultMaterial.color.copy(f);
  if (b) defaultBack.value.copy(b);
}

let modelName = '-';
let cizgiSunucu = null; // SketchUp tarafında tüm kenarlar açık mı (hello/ready'den)
let gorunumuKoru = false; // çizgi değişimiyle gelen yeniden yüklemede kamerayı oynatma
let sonYukleme = null; // son 'ready' bilgisi (hız testine yazılır)
function cizgiIste(on) {
  if (cizgiSunucu === null || cizgiSunucu === on) return;
  gorunumuKoru = true;
  send({ t: 'cizgi', on });
}
let totalExpected = 0;
let follow = true;
let boundsDirty = false;
let xfAt = 0, sinirBekliyor = false; // son taşıma zamanı; taşıma bitince sınırlar yenilenir
let lastBoundsAt = 0;

function registry(map, key) {
  let s = map.get(key);
  if (!s) { s = new Set(); map.set(key, s); }
  return s;
}
registry(defNodes, 'root').add(world);

function materialFor(id) {
  if (!id) return defaultMaterial;
  let m = materials.get(id);
  if (!m) {
    // Malzeme mesajı henüz gelmediyse yer tutucu oluştur; gelince güncellenir.
    m = patchMaterial(new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.75, side: THREE.DoubleSide }));
    m.userData.matId = id;
    materials.set(id, m);
  }
  return m;
}

// Yalnız Lens'te kaplama (1.2.1): SketchUp aynı kimlikle Lens malzemesini gönderir (kaplama: true). '_v' boyasız
// yüzlerin malzemesi (defaultMaterial); varsayilan: true eski hâline döner.
function applyMaterial(msg) {
  const m = msg.id === '_v' ? defaultMaterial : materialFor(msg.id);
  m.color.setRGB(msg.c[0] / 255, msg.c[1] / 255, msg.c[2] / 255, THREE.SRGBColorSpace);
  const a = msg.a ?? 1;
  // Hızlı çizim aynı malzeme nesnesini kullanır: renk kendiliğinden güncellenir,
  // yalnız saydamlık değişince sıralama için yeniden kurulur.
  if (m.transparent !== (a < 0.999)) batch.invalidate();
  m.transparent = a < 0.999;
  m.opacity = a;
  m.depthWrite = a >= 0.999;
  m.name = msg.name || '';
  m.needsUpdate = true;
  golgeSurum++; // saydamlık gölgeyi etkiler
  if (msg.varsayilan) matMesaj.delete(msg.id); else matMesaj.set(msg.id, msg);
  isiklar.malzeme(m, !!msg.isik);
  dokuUygula(m, msg);
  kutuphane.malzemelerDegisti(msg.id);
  cevreRef?.malzemeGeldi();
}

// ---------------------------------------------------------------------------
// Gerçek dokular (v1 Adım 2). Kütüphane malzemesi (lib) haritalarıyla gelir: renk, normal, pürüzlülük, AO
// (Belgeler\Lens\Kütüphane). Öbür SketchUp dokuları SketchUp'tan istenir (geçici kopya, açılışta tik başına bir
// tane). Doku koordinatları metre; repeat = 1 / doku boyu. Koordinatı gelmeyen parçaya SketchUp'ın varsayılan
// izdüşümü (uvProjeksiyon). Doku inene kadar ortalama renk görünür.
// ---------------------------------------------------------------------------
const matMesaj = new Map();   // matId -> son mat mesajı
const kutupKatalog = { ogeler: new Map(), kok: '/kutuphane/' };
const dokuYukleyici = new THREE.TextureLoader();
const dokuKaynaklari = new Map(); // url -> Promise<Texture>
const DOKU_YUVALARI = ['map', 'normalMap', 'roughnessMap', 'aoMap'];
const yolKodla = (y) => String(y || '').split('/').map(encodeURIComponent).join('/');
function dokuKaynak(url, srgb) {
  let p = dokuKaynaklari.get(url);
  if (!p) {
    p = dokuYukleyici.loadAsync(url).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      return t;
    });
    p.catch(() => dokuKaynaklari.delete(url));
    dokuKaynaklari.set(url, p);
  }
  return p;
}
// Haritası yeni gelen malzemenin parçalarına doku koordinatı: tek karede toplu gezilir.
const uvBekleyen = new Set();
let uvRaf = 0;
function dokuluOldu(m) {
  uvBekleyen.add(m);
  if (uvRaf) return;
  uvRaf = requestAnimationFrame(() => {
    uvRaf = 0;
    world.traverse((o) => { if (o.isMesh && uvBekleyen.has(o.material)) uvProjeksiyon(o.geometry); });
    uvBekleyen.clear();
    batch.invalidate();
  });
}
function haritaKoy(m, yuva, url, srgb) {
  const surum = m.userData.dokuSurum;
  dokuKaynak(url, srgb).then((k) => {
    if (m.userData.dokuSurum !== surum) return; // bu arada malzeme değişti
    const t = k.clone();
    t.repeat.set(m.userData.rx || 1, m.userData.ry || 1);
    t.needsUpdate = true;
    m[yuva]?.dispose();
    m[yuva] = t;
    if (yuva === 'map') { m.color.setRGB(1, 1, 1); dokuluOldu(m); }
    m.needsUpdate = true;
    golgeSurum++;
    batch.invalidate();
  }).catch(() => {});
}
function haritalariBirak(m) {
  let vardi = false;
  for (const y of DOKU_YUVALARI) if (m[y]) { m[y].dispose(); m[y] = null; vardi = true; }
  if (vardi) { m.needsUpdate = true; batch.invalidate(); }
}
/** Pürüzlülük: kütüphane malzemesinde haritanın çarpanı (katalog r = 1), öbürlerinde doğrudan. */
function puruzUygula(m) {
  const u = m.userData;
  const r = u.r ?? u.r0 ?? 0.75;
  m.roughness = u.puruzHarita ? Math.min(2, r / (u.r0 || r || 1)) : r;
}
function dokuUygula(m, msg) {
  const u = m.userData;
  u.dokuSurum = (u.dokuSurum || 0) + 1;
  u.lib = msg.lib || null;
  u.tw = msg.tw || 0; u.th = msg.th || 0;
  u.rx = msg.tw ? 1 / msg.tw : 1; u.ry = msg.th ? 1 / msg.th : 1;
  u.r = msg.r ?? null;
  const oge = msg.lib && kutupKatalog.ogeler.get(msg.lib);
  u.r0 = oge?.r ?? null;
  u.puruzHarita = false;
  if (msg.uret) { cepheDokusu(m, msg); puruzUygula(m); return; }
  if (!msg.tex) { haritalariBirak(m); u.dokuImza = null; puruzUygula(m); return; }
  // Aynı harita kalıyorsa yalnız ölçek değişir (Ölçek çubuğu): yeniden yükleme yok.
  for (const y of DOKU_YUVALARI) if (m[y]) m[y].repeat.set(u.rx, u.ry);
  if (m.map) m.color.setRGB(1, 1, 1); // harita rengi taşır (applyMaterial ortalama rengi yazmıştı)
  if (oge) {
    const h = (tur) => (oge.haritalar || []).find((f) => new RegExp(`_${tur}\\.(jpe?g|png)$`, 'i').test(f));
    const url = (f) => `${kutupKatalog.kok}${yolKodla(oge.klasor)}/${encodeURIComponent(f)}`;
    const imza = `lib:${msg.lib}`;
    u.puruzHarita = !!h('Roughness');
    if (u.dokuImza !== imza) {
      haritalariBirak(m);
      u.dokuImza = imza;
      const harita = { map: h('Color'), normalMap: h('NormalGL'), roughnessMap: h('Roughness'), aoMap: h('AmbientOcclusion') };
      for (const [yuva, f] of Object.entries(harita)) if (f) haritaKoy(m, yuva, url(f), yuva === 'map');
    }
  } else {
    // SketchUp dokusu: resim her malzeme değişikliğinde yeniden istenir (SketchUp önbelleği aynıysa yeniden yazmaz).
    if (u.dokuImza && u.dokuImza !== 'su') haritalariBirak(m);
    u.dokuImza = 'su';
    send({ t: 'doku', id: msg.id });
  }
  puruzUygula(m);
}
// Lens'te kaplanan cephe deseni: deseni görüntüleyici kendisi çizer (SketchUp'a ve diske bir şey yazılmaz).
const cepheOge = (id) => [...SIVA_RENK, ...KAPLAMA_URET].find((o) => o.id === id);
function cepheDokusu(m, msg) {
  const u = m.userData, oge = cepheOge(msg.uret.id);
  if (!oge || oge.duz) { haritalariBirak(m); u.dokuImza = null; u.tw = u.th = 0; return; }
  const imza = `uret:${oge.id}:${msg.uret.derz ?? ''}:${msg.uret.olcek ?? ''}`;
  if (u.dokuImza === imza && m.map && u.uretBoy) { [u.tw, u.th] = u.uretBoy; u.rx = 1 / u.tw; u.ry = 1 / u.th; m.color.setRGB(1, 1, 1); return; }
  haritalariBirak(m);
  u.dokuImza = imza;
  const d = cepheDeseni(oge, { derz: msg.uret.derz ?? oge.derz, olcek: msg.uret.olcek });
  const t = new THREE.CanvasTexture(d.canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  u.tw = d.w; u.th = d.h; u.rx = 1 / d.w; u.ry = 1 / d.h; u.uretBoy = [d.w, d.h];
  t.repeat.set(u.rx, u.ry);
  m.map = t;
  m.color.setRGB(1, 1, 1);
  m.needsUpdate = true;
  dokuluOldu(m);
  golgeSurum++;
}
function dokuGeldi(msg) {
  const m = materials.get(msg.id);
  if (!m || !msg.url || m.userData.lib && kutupKatalog.ogeler.has(m.userData.lib)) return;
  m.userData.dokuUrl = msg.url;
  haritaKoy(m, 'map', msg.url, true);
  kutuphane.malzemelerDegisti(msg.id);
}
function kutupKatalogGeldi(msg) {
  kutupKatalog.ogeler = new Map((msg.ogeler || []).map((o) => [o.id, o]));
  kutupKatalog.kok = msg.kok || '/kutuphane/';
  // Katalogdan önce gelen kütüphane malzemeleri şimdi haritalarıyla kurulur.
  for (const [id, mm] of matMesaj) if (mm.lib) { const m = materials.get(id); if (m) { m.userData.dokuImza = null; dokuUygula(m, mm); } }
  for (const [a, m] of cevreMalz) if (a[0] === 'l') { m.userData.dokuImza = null; cevreMalzKur(m, a); }
}

// ---------------------------------------------------------------------------
// Ağaç oluşturma
// ---------------------------------------------------------------------------

// İlk yüklemede çok kopyalı bir tanım gelince tüm kopyaların içi tek iletide kuruluyordu (satış ofisi:
// 50-95 ms'lik takılmalar, Testçi 0.4.98). Kurulum dilimli (0.4.99): süre dolunca kalan kopyalar kuyruğa
// girer, her çizilen karede KURULUM_MS kadar kurulur. kurulumSonu 0 iken sınır yok.
const KURULUM_MS = 6;
const kurulumKuyrugu = [];
let kurulumSonu = 0;
function kurulumDolu() { return kurulumSonu > 0 && performance.now() > kurulumSonu; }
function kuyrugaAl(g, depth) {
  if (g.userData.bekliyor) return;
  g.userData.bekliyor = true;
  g.userData.derinlik = depth;
  kurulumKuyrugu.push(g);
}
function kurulumDilimi() {
  if (!kurulumKuyrugu.length) return;
  kurulumSonu = performance.now() + KURULUM_MS;
  let i = 0;
  while (i < kurulumKuyrugu.length && !kurulumDolu()) {
    const g = kurulumKuyrugu[i++];
    if (g.userData.bekliyor && !g.userData.olu) buildContent(g, g.userData.derinlik || 0);
  }
  kurulumKuyrugu.splice(0, i);
  kurulumSonu = 0;
  boundsDirty = true;
  golgeSurum++;
  batch.invalidate();
}

function buildContent(container, depth = 0) {
  container.userData.bekliyor = false;
  const { defId, inheritMat } = container.userData;
  const def = defs.get(defId);
  if (!def || depth > 64) return;
  for (const part of def.meshes) {
    const mat = materialFor(part.mat || inheritMat);
    if (mat.map) uvProjeksiyon(part.geometry);
    const mesh = new THREE.Mesh(part.geometry, mat);
    mesh.castShadow = shadowsOn;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.userData.isPart = true;
    if (part.tag) { mesh.userData.tag = part.tag; mesh.visible = tagVisible.get(part.tag) !== false; }
    container.add(mesh);
  }
  for (const part of def.lines || []) {
    const ln = new THREE.LineSegments(part.geometry, lineMaterial);
    ln.matrixAutoUpdate = false;
    ln.userData.isLine = true;
    ln.raycast = () => {}; // dönme merkezi / seçim yüzeylerden; çizgi 1 m'den yakalamasın
    if (part.tag) { ln.userData.tag = part.tag; ln.visible = tagVisible.get(part.tag) !== false; }
    container.add(ln);
  }
  for (const c of def.children) {
    const g = new THREE.Group();
    g.matrixAutoUpdate = false;
    g.matrix.fromArray(c.m);
    g.userData = { instId: c.id, defId: c.def, inheritMat: c.mat || inheritMat, tag: c.tag, derinlik: depth + 1 };
    if (c.isik) { g.userData.isik = c.isik; isiklar.ekle(g); }
    if (c.tag) g.visible = tagVisible.get(c.tag) !== false;
    registry(instNodes, c.id).add(g);
    registry(defNodes, c.def).add(g);
    container.add(g);
    if (kurulumDolu()) kuyrugaAl(g, depth + 1);
    else buildContent(g, depth + 1);
  }
}

function unregister(node) {
  node.traverse((o) => {
    if (o === node) return;
    const u = o.userData;
    u.olu = true; // kurulum kuyruğunda bekliyorsa atlanır
    if (u.instId) instNodes.get(u.instId)?.delete(o);
    if (u.defId) defNodes.get(u.defId)?.delete(o);
    if (u.isik) isiklar.sil(o);
  });
}

function clearContent(container) {
  unregister(container);
  while (container.children.length) container.remove(container.children[0]);
}

// İkili çerçevedeki tamponlardan geometri (kopyasız görünümler).
function makeGeometry(part, body) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(body.buffer, body.byteOffset + part.p, part.vc * 3);
  const nrm = new Int8Array(body.buffer, body.byteOffset + part.n, part.vc * 3);
  const idx = part.i32
    ? new Uint32Array(body.buffer, body.byteOffset + part.i, part.ic)
    : new Uint16Array(body.buffer, body.byteOffset + part.i, part.ic);
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3, true));
  // Dokulu yüzlerin doku koordinatları (metre, v1 Adım 2).
  if (part.uv !== undefined) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(body.buffer, body.byteOffset + part.uv, part.vc * 2), 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

function decodeBinary(buf) {
  const view = new DataView(buf);
  const len = view.getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len)));
  const body = new Uint8Array(buf, 4 + len);
  return { header, body };
}

// Büyük tanımlar birden çok parça halinde gelir; son parçada hepsi birden uygulanır.
function receiveDefPart(header, body) {
  let parts = pendingParts.get(header.id);
  if (header.part === 0 || !parts) { parts = []; pendingParts.set(header.id, parts); }
  parts.push({ header, body });
  if (!header.final) return;
  pendingParts.delete(header.id);
  const meshes = [];
  const lines = [];
  const children = [];
  let tris = 0;
  for (const p of parts) {
    for (const l of p.header.lines || []) {
      if (!l.vc) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p.body.buffer, p.body.byteOffset + l.p, l.vc * 3), 3));
      g.computeBoundingSphere();
      lines.push({ geometry: g, tag: l.tag || null });
    }
    for (const m of p.header.meshes) {
      if (!m.vc) continue;
      tris += m.ic / 3;
      meshes.push({ geometry: makeGeometry(m, p.body), mat: m.mat || null, tag: m.tag || null });
    }
    for (const c of p.header.children) children.push(c); // tek çağrıya açmak binlerce çocukta argüman sınırını aşıyordu (0.4.98)
  }
  applyDef({ id: header.id, meshes, lines, children, tris });
}

function applyDef(msg) {
  const old = defs.get(msg.id);
  if (old) for (const c of old.children) if (cocukKaydi.get(c.id) === c) cocukKaydi.delete(c.id);
  for (const c of msg.children) cocukKaydi.set(c.id, c);
  golgeSurum++;
  defs.set(msg.id, { meshes: msg.meshes, lines: msg.lines || [], children: msg.children, tris: msg.tris });
  kutuphane.kullanimDegisti(); // Kütüphane düğmesinin rengi kullanılan malzemelere bakar
  kurulumSonu = performance.now() + KURULUM_MS;
  for (const node of [...(defNodes.get(msg.id) || [])]) {
    clearContent(node);
    if (kurulumDolu()) kuyrugaAl(node, node.userData.derinlik || 0);
    else buildContent(node, node.userData.derinlik || 0);
  }
  kurulumSonu = 0;
  if (old) for (const part of [...old.meshes, ...(old.lines || [])]) part.geometry.dispose();
  boundsDirty = true;
  batch.invalidate();
}

function removeDef(id) {
  const old = defs.get(id);
  if (old) for (const c of old.children) if (cocukKaydi.get(c.id) === c) cocukKaydi.delete(c.id);
  defs.delete(id);
  golgeSurum++;
  for (const node of [...(defNodes.get(id) || [])]) clearContent(node);
  if (old) for (const part of [...old.meshes, ...(old.lines || [])]) part.geometry.dispose();
  batch.invalidate();
}

function applyTags(items) {
  let changed = false;
  for (const [id, v] of Object.entries(items)) {
    if (tagVisible.get(id) !== v) changed = true;
    tagVisible.set(id, v);
  }
  if (!changed) return; // aynı görünürlük: hızlı çizim yeniden kurulmasın
  golgeSurum++;
  world.traverse((o) => {
    const t = o.userData.tag;
    if (t) o.visible = tagVisible.get(t) !== false;
  });
  batch.invalidate();
}

function applyTransform(id, m) {
  const kayit = cocukKaydi.get(id);
  if (kayit) kayit.m = m;
  const nodes = instNodes.get(id);
  if (!nodes) return;
  // Zemin, gölge kutusu ve kırpma aralığı taşıma durulunca bir kez yenilenir (0.4.98; her adımda tüm modeli ölçmek ağır).
  xfAt = performance.now(); sinirBekliyor = true; golgeSurum++;
  for (const g of nodes) {
    g.matrix.fromArray(m);
    g.matrixWorldNeedsUpdate = true;
  }
  batch.moved(nodes);
}

function resetScene() {
  clearContent(world);
  for (const d of defs.values()) for (const part of [...d.meshes, ...(d.lines || [])]) part.geometry.dispose();
  defs.clear();
  instNodes.clear();
  cocukKaydi.clear();
  golgeSurum++;
  defNodes.clear();
  pendingParts.clear();
  kurulumKuyrugu.length = 0;
  registry(defNodes, 'root').add(world);
  totalExpected = 0;
  batch.invalidate();
}

// ---------------------------------------------------------------------------
// Kamera ve sınırlar
// ---------------------------------------------------------------------------

// Görüntü alanı her zaman tüm pencereyi doldurur (altta/üstte boş şerit yok).
// "SketchUp ile aynı kadraj" açıkken SketchUp'ın gördüğü alan pencerenin
// ortasına tam sığar: pencere SketchUp'tan daha genişse yanlarda, daha
// darsa üstte ve altta biraz fazlası görünür. Ufuk ve kadraj SketchUp ile
// aynı yerde kalır.
let suAspect = 0;
let suFov = 0;   // SketchUp'ın dikey görüş açısı (derece)
let lastCamMsg = null;
let suScale2d = 1; // SketchUp 2B yakınlaştırması (iki noktalı perspektifte), yoksa 1
const viewport = { w: window.innerWidth, h: window.innerHeight };

/** SketchUp kadrajını pencereye sığdırmak için görüş alanı büyütme katsayısı. */
function frameScale() {
  const a = viewport.w / viewport.h;
  return suAspect > 0 && a < suAspect ? suAspect / a : 1;
}

function applyFov() {
  if (!suFov) return;
  const t = (Math.tan(THREE.MathUtils.degToRad(suFov / 2)) * frameScale()) / suScale2d;
  perspCamera.fov = 2 * THREE.MathUtils.radToDeg(Math.atan(t));
  perspCamera.updateProjectionMatrix();
}

// Boyutlandırma günlüğü (03.12, "pencere boyutu düzelmedi"): sorun tarayıcıda çıkmıyor, Özcan'ın SketchUp'ında
// ne olduğunu görmek için boyutlanırken kısa özet satırları lens_render/veri/boyut.log'a yazılır (en çok 64 KB).
// Ana iş parçacığı takılırsa (100 ms'lik nabız gecikirse) o da yazılır. Yalnız boyutlanırken ve sonraki 3 sn'de çalışır.
const boyutGunluk = {
  n: 0, ilk: 0, son: 0, min: [1e9, 1e9], max: [0, 0], takilma: 0, nabiz: 0,
  not(tur, veri) { try { send({ t: 'boyut_log', satir: { tur, t: Math.round(performance.now()), dpr: window.devicePixelRatio, ...veri } }); } catch (e) { /* yok say */ } },
  olay(w, h) {
    const now = performance.now();
    if (!this.n) { this.ilk = now; this.min = [w, h]; this.max = [w, h]; this.takilma = 0; this.not('basla', { w, h, oran: renderer.getPixelRatio() }); }
    this.n++; this.son = now;
    this.min = [Math.min(this.min[0], w), Math.min(this.min[1], h)]; this.max = [Math.max(this.max[0], w), Math.max(this.max[1], h)];
    if (!this.nabiz) { let at = performance.now(); this.nabiz = setInterval(() => { const t = performance.now(); const g = t - at - 100; at = t; if (g > this.takilma) this.takilma = g; if (g > 400) this.not('takilma', { ms: Math.round(g) }); if (t - this.son > 3000) this.bitir(); }, 100); }
  },
  bitir() {
    clearInterval(this.nabiz); this.nabiz = 0;
    const gl = renderer.getContext();
    this.not('bitti', { olay: this.n, sure: Math.round(this.son - this.ilk), min: this.min, max: this.max, enUzunTakilma: Math.round(this.takilma), tampon: [renderer.domElement.width, renderer.domElement.height], kayip: gl.isContextLost() });
    this.n = 0;
  },
};
function layoutView() {
  // Pencere kenarından çok küçültülünce ya da simge durumuna inince boy 0 olabiliyor: o an yerleşim
  // ve tampon değişmez (0'a bölünen kamera oranı görüntüyü siyah bırakıyordu, Özcan 03.12).
  const w = window.innerWidth;
  const h = window.innerHeight;
  if (w < 2 || h < 2) return;
  viewport.w = w;
  viewport.h = h;
  // Yerleşim ve kamera oranı hemen güncellenir (ucuz). Çizim tamponunun asıl
  // boyutu ise pencere boyutlandırma bitince bir kez değişir: her boyut
  // olayında GPU tamponunu yeniden ayırmak pencereyi zorlayan şeydi.
  canvas.style.left = '0px';
  canvas.style.top = '0px';
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  perspCamera.aspect = w / h;
  perspCamera.updateProjectionMatrix();
  applyFov();
  setOrthoFrustum();
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(applyBufferSize, bufferSized ? 180 : 0);
  // Pencere boyutlanırken 3B çizim kısa süre bekler: ağır modelde her kare uzun sürünce tarayıcı eski
  // görüntüyü gerdirip gösteriyor, üst çubuk ve panel zıplıyormuş gibi görünüyordu (Özcan).
  if (bufferSized) resizingUntil = performance.now() + 220;
  lastResizeAt = performance.now();
  if (bufferSized) boyutGunluk.olay(w, h); // açılıştaki ilk yerleşim boyutlama sayılmaz (bağlantı da henüz yok)
}
let resizingUntil = 0;
let lastResizeAt = 0;

let resizeTimer = 0;
let bufferSized = false;
let bufferResizes = 0; // test için
// Tampon en çok ~8,3 milyon piksel (4K): büyük pencere + yüksek ölçek + Keskin kipte dev tampon ekran kartını
// boğup görüntüyü karartabiliyor (pencere boyutu sorunu, 03.12). Sınırı aşınca oran o pencere için düşer.
const TAMPON_SINIR = 3840 * 2160;
function tamponOrani() { return Math.min(pixelRatio, Math.sqrt(TAMPON_SINIR / Math.max(1, viewport.w * viewport.h))); }
function applyBufferSize() {
  const cur = renderer.getSize(new THREE.Vector2());
  const oran = tamponOrani();
  if (bufferSized && cur.x === viewport.w && cur.y === viewport.h && renderer.getPixelRatio() === oran) return;
  renderer.setPixelRatio(oran);
  renderer.setSize(viewport.w, viewport.h, false);
  if (bufferSized) boyutGunluk.not('tampon', { w: viewport.w, h: viewport.h, oran: Math.round(oran * 100) / 100 });
  bufferSized = true;
  bufferResizes++;
}

function setOrthoFrustum() {
  const aspect = viewport.w / viewport.h;
  const h = (orthoHeight * frameScale()) / suScale2d;
  orthoCamera.top = h / 2;
  orthoCamera.bottom = -h / 2;
  orthoCamera.left = (-h * aspect) / 2;
  orthoCamera.right = (h * aspect) / 2;
  orthoCamera.updateProjectionMatrix();
}

function useCamera(cam) {
  if (camera === cam) return;
  cam.position.copy(camera.position);
  cam.up.copy(camera.up);
  camera = cam;
  controls.object = cam;
}

function applyCamera(msg) {
  if (!follow) return;
  if (msg.persp === false) {
    orthoHeight = msg.h || orthoHeight;
    setOrthoFrustum();
    useCamera(orthoCamera);
  } else {
    useCamera(perspCamera);
  }
  nav.stopInertia(); // SketchUp kamerasına eski bir Lens hareketi eklenmesin
  camera.position.fromArray(msg.eye);
  controls.target.fromArray(msg.target);
  // Normalde dünya Z'si yukarı; yalnızca tam tepeden bakışta SketchUp'ın
  // kamera yukarı vektörü kullanılır (yoksa yön belirsiz kalır).
  const dir = controls.target.clone().sub(camera.position).normalize();
  if (Math.abs(dir.z) > 0.999) camera.up.fromArray(msg.up);
  else camera.up.set(0, 0, 1);
  // SketchUp'ta kamera en/boy oranı sabitse (gri şeritli kadraj) görüntü o çerçevededir.
  const frameAspect = msg.ar > 0 ? msg.ar : msg.aspect;
  const scale2d = msg.s2d > 0 ? msg.s2d : 1;
  if ((frameAspect && Math.abs(frameAspect - suAspect) > 1e-3) || scale2d !== suScale2d) {
    // Yalnızca kadraj hesabı değişir; pencere ve çizim tamponu aynı kalır.
    if (frameAspect) suAspect = frameAspect;
    suScale2d = scale2d;
    setOrthoFrustum();
    applyFov();
  }
  if (msg.fov && camera.isPerspectiveCamera) {
    // SketchUp görüş açısı yatay ölçülüyorsa dikeye çevir; ufuk aynı yerde kalır.
    let fov = msg.fov;
    if (msg.fovh === false && suAspect > 0) {
      fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) / suAspect));
    }
    suFov = fov;
    applyFov();
  }
  camera.updateProjectionMatrix();
  camera.lookAt(controls.target);
}

function worldBounds() {
  world.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(world);
}

// Gölge düşürenlerin kutusu (keskin gölgeler): çizgiler ve yerdeki düz yüzler (yol, arsa) gölge
// düşürmez; büyük arazili modellerde gölge haritası yalnız binaları kapsar.
function casterBounds(groundZ) {
  const out = new THREE.Box3();
  const b = new THREE.Box3();
  world.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    if (o.isInstancedMesh) { if (!o.boundingBox) o.computeBoundingBox(); b.copy(o.boundingBox); }
    else { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); b.copy(o.geometry.boundingBox); }
    b.applyMatrix4(o.matrixWorld);
    if (b.max.z - b.min.z < 0.05 && b.max.z < groundZ + 0.1) return;
    out.union(b);
  });
  return out;
}

let sonKutu = null; // çevre: modelin alanı (orada OSM binası çizilmez)
function updateBounds() {
  const box = worldBounds();
  if (box.isEmpty()) return;
  sonKutu = box;
  cevreRef?.kutuDegisti();
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(size.length() / 2, 1);

  // Güneş gölgesi sahneyi tam kapsasın; zemin modelin en altında.
  env.setBounds(center, radius, box.min.z, box, casterBounds(box.min.z));
  perspCamera.far = Math.max(FAR, radius * 50);
  perspCamera.updateProjectionMatrix();
  orthoCamera.near = -radius * 50;
  orthoCamera.far = radius * 50;
  orthoCamera.updateProjectionMatrix();
}

function fitView() {
  useCamera(perspCamera);
  const box = worldBounds();
  if (box.isEmpty()) return;
  const center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.5);
  const dist = radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2));
  const dir = new THREE.Vector3(0.6, -0.8, 0.45).normalize();
  camera.up.set(0, 0, 1);
  camera.position.copy(center).addScaledVector(dir, dist);
  controls.target.copy(center);
  camera.updateProjectionMatrix();
}

// ---------------------------------------------------------------------------
// Arayüz
// ---------------------------------------------------------------------------

const $ = (id) => document.getElementById(id);
const statusEl = $('status');
const flashEl = $('flash');
let flashTimer = 0;
let shadowsOn = false; // gölge varsayılan kapalı (Özcan 03.12 14:06)

function setStatus(kind, text) {
  statusEl.className = kind;
  $('status-text').textContent = text;
}

// act: { label, run } verilirse yazının yanında tıklanır bir düğme çıkar (ör. "Geri al").
// ms = Infinity: kendiliğinden kaybolmaz (düğmeyle ya da yeni bildirimle kapanır).
function flash(text, ms = 1600, act = null) {
  flashEl.textContent = text;
  flashEl.classList.toggle('act', !!act);
  if (act) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = act.label;
    b.addEventListener('click', () => { clearTimeout(flashTimer); flashEl.classList.remove('on', 'act'); act.run(); });
    flashEl.append(b);
  }
  flashEl.classList.add('on');
  clearTimeout(flashTimer);
  if (ms !== Infinity) flashTimer = setTimeout(() => flashEl.classList.remove('on', 'act'), Math.max(ms, 5000)); // en az 5 sn (Özcan 06.12 01:06; önce 3 sn)
}

function fmt(n) {
  return Math.round(n).toLocaleString('tr-TR');
}

function updateStats() {
  let tris = 0;
  // Görünen üçgen = her tanımın üçgeni x o tanımın sahnedeki kopya sayısı.
  for (const [id, d] of defs) tris += d.tris * (defNodes.get(id)?.size || 0);
  let instances = 0;
  for (const s of instNodes.values()) instances += s.size;
  $('s-model').textContent = modelName;
  $('s-objects').textContent = `${fmt(defs.size)} / ${fmt(instances)}`;
  $('s-tris').textContent = fmt(tris);
}

function showLatency(ts) {
  if (!ts) return;
  const ms = Math.max(0, Date.now() - ts);
  $('s-latency').textContent = `${ms} ms`;
}

$('c-follow').addEventListener('change', (e) => {
  follow = e.target.checked;
  // İzleme değişirken yarım kalmış dönüş/kaydırma birikimi kamerayı uzağa atmasın.
  nav.stopInertia();
  if (follow) send({ t: 'camera' });
});
$('c-shadows').addEventListener('change', (e) => {
  shadowsOn = e.target.checked;
  env.setShadows(shadowsOn);
  world.traverse((o) => { if (o.isMesh) o.castShadow = shadowsOn; });
  batch.invalidate();
  golgeSurum++;
});
$('c-ground').addEventListener('change', (e) => { ground.visible = e.target.checked; });
$('b-resync').addEventListener('click', () => send({ t: 'resync' }));
// Hızlı çizim hep açık (Özcan 02.12: Görüntü üç kipe indi, düğmesi kalktı).
batch.setEnabled(true);

// Live: çubuktaki Lens logosu SketchUp kamerasını izlemeyi açar/kapatır.
function showLive(v) {
  const b = $('b-live');
  // Her açılışta sıradaki hareket: Işık → Kanat → Parıltı (Özcan 02.12 "her açma kapamada farklı animasyon").
  if (v && !b.classList.contains('is-on')) nextLiveAnim?.();
  b.classList.toggle('is-on', v);
  b.setAttribute('aria-pressed', String(v));
}
$('b-live').addEventListener('click', () => $('c-follow').click());
$('c-follow').addEventListener('change', (e) => showLive(e.target.checked));
// Live açıkken logodaki hareket sırayla değişir (Özcan 02.12): Işık, Kanat dalgası, Parıltı.
// Görüntü kalitesindeki "Live hareketi" seçimi kalktı; sıradaki hareket hatırlanır.
var nextLiveAnim;
{
  const LIVE_KEY = 'lens.live';
  const ANIMS = ['parilti']; // tek hareket parıltı (Özcan 04.12 12:19 "tek hareketi parıltı olsun")
  let v = 'parilti';
  try { v = localStorage.getItem(LIVE_KEY) || v; } catch (e) { /* yok say */ }
  if (!ANIMS.includes(v)) v = 'parilti';
  $('b-live').dataset.v = v;
  nextLiveAnim = () => {
    v = ANIMS[(ANIMS.indexOf(v) + 1) % ANIMS.length];
    $('b-live').dataset.v = v;
    try { localStorage.setItem(LIVE_KEY, v); } catch (e) { /* yok say */ }
  };
  // Pencere Live açık başlar (düğme baştan açık): her açılışta da sıradaki hareket (Testçi 02.12: hep "isik" kalıyordu).
  if ($('b-live').classList.contains('is-on')) nextLiveAnim();
}

// Renkler (Görüntü şeridi): SketchUp gibi (Neutral) ya da Sinematik (ACES).
const renkler = {
  v: 'sketchup',
  set(v) {
    v = v === 'sinema' ? 'sinema' : 'sketchup';
    this.v = v;
    // SketchUp gibi (0.4.35): SketchUp'ın gölgelendirme formülü, ton eşleme yok (environment.js
    // applySketchUpShading). Sinematik: fiziksel ışık + ACES.
    renderer.toneMapping = v === 'sinema' ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    env.suShade = v !== 'sinema';
    env.apply();
    env.envDirty = true; // ortam ışığı şiddeti yeniden kurulumda uygulanır
    try { localStorage.setItem('lens.renk', v); } catch (e) { /* yok say */ }
  },
};
{ let v = 'sketchup'; try { v = localStorage.getItem('lens.renk') || v; } catch (e) { /* yok say */ } renkler.set(v); }

// Koyu / açık tema (varsayılan koyu); tercih tarayıcıda saklanır.
// Tek tuş (Özcan 01.12): pencerenin sağ üst köşesinde; her basışta sıradaki tema.
const THEMES = [['koyu', 'Koyu', 'i-tema'], ['acik', 'Açık', 'i-gunes'], ['cam', 'Cam', 'i-t-cam'], ['pafta', 'Pafta', 'i-t-pafta'], ['kagit', 'Kâğıt', 'i-t-kagit']]; // Özcan 03.12: bastıkça sıradaki
let themeBtn = null;
function setTheme(t) {
  document.documentElement.dataset.t = t;
  try { localStorage.setItem('lens.tema', t); } catch (e) { /* yok say */ }
  if (themeBtn) {
    const th = THEMES.find((x) => x[0] === t) || THEMES[0];
    themeBtn.innerHTML = `<svg class="i"><use href="#${th[2]}"/></svg>`;
    themeBtn.setAttribute('aria-label', th[1]); // ipucunda yalnız "Koyu" / "Açık" (Özcan: "Tema : olmasın")
    themeBtn.classList.toggle('on', t !== 'koyu'); // varsayılan (Koyu) renksiz, değişince renkli (Özcan 05.12 23:09)
  }
}
const nextTheme = () => { const i = THEMES.findIndex((x) => x[0] === document.documentElement.dataset.t); return THEMES[(i + 1) % THEMES.length][0]; };
setTheme(THEMES.some((x) => x[0] === document.documentElement.dataset.t) ? document.documentElement.dataset.t : 'koyu');

// Görüntü kipleri: çözünürlük Hızlı %75, Dengeli %100, Keskin %150; sabit (otomatik azaltma yok, Özcan 03.12).
const KIPS = { hizli: { label: 'Hızlı', pct: KIP_PCT.hizli }, dengeli: { label: 'Dengeli', pct: KIP_PCT.dengeli }, keskin: { label: 'Keskin', pct: KIP_PCT.keskin } };
const KIP_KEY = 'lens.kip';
var goruntuMark = () => {};
// Görüntü ön ayarları (Özcan 02.12; davranış tasarımcının önerisi). Kaydedilen: Görüntü kipi, Renkler,
// ortam (zaman, hava ve şiddetleri, arka plan/gökyüzü, pozlama) ve gölge düğmeleri; konum, tarih, kuzey,
// kamera ve sahneler hariç. Klasör belirlenmeden Yükle ve Kaydet soluk; basınca klasör seçtirir.
// Yükle'ye sağ tık klasörü değiştirir. Lens içinde liste, ad kutusu ve sağ tık menüsü yok (Özcan 02.12 "gerek yok"):
// Kaydet adı sormadan sıradaki adla (Ayar 1, 2...) kaydeder; Yükle Windows dosya penceresini ayar klasöründe açar;
// Varsayılan şimdilik fabrika ayarına döner ("varsayılan yap" menüsü "gerek yok şimdilik").
const OA_SKIP = new Set(['v', 'month', 'day', 'city', 'lat', 'lon', 'tz', 'north', 'northBadge', 'preset']);
// Fabrika görüntüsü (Özcan 04.12 05:37 "varsayılan görüntü ayarlarını sen ayarlayacaksın"): gölgeler açık ve keskin,
// Güneş tonları açık (köşeler belli olur); Mesafe tonu kapalı (lekeli bulunmuştu). Kip Dengeli, renkler SketchUp gibi,
// Arka Plan Fiziksel %100, Öğle, hava yok. Her açılış bununla başlar.
const OA_GRUP = { 'Gölgeler': true, 'Keskin gölgeler': true, 'Güneş tonları': true, 'Mesafe tonu': false };
const onAyar = {
  klasor: null, liste: [], btnYukle: null, btnKaydet: null, btnVars: null,
  yenile() { for (const b of [this.btnYukle, this.btnKaydet]) b?.classList.toggle('pasif', !this.klasor); },
  durum(msg) { this.klasor = msg.klasor || null; this.liste = Array.isArray(msg.liste) ? msg.liste : []; this.yenile(); },
  grupOgesi(label) { for (const g of groups.groups) for (const it of g.items) if (it.label === label) return it; return null; },
  topla() {
    const ortam = {};
    for (const [k, v] of Object.entries(env.settings)) if (!OA_SKIP.has(k)) ortam[k] = v;
    const grup = {};
    for (const l of Object.keys(OA_GRUP)) { const it = this.grupOgesi(l); if (it) grup[l] = !!it.get(); }
    return { lens: 'onayar', surum: 1, kip, renk: renkler.v, ortam, grup };
  },
  uygula(a, ad) {
    if (!a || typeof a !== 'object') return;
    if (a.kip in KIPS) setKip(a.kip);
    if (a.renk && a.renk !== renkler.v) renkler.set(a.renk);
    if (a.ortam && typeof a.ortam === 'object') {
      const o = {};
      for (const [k, v] of Object.entries(a.ortam)) if (!OA_SKIP.has(k)) o[k] = v;
      const eskiHdri = env.settings.hdriName;
      env.set(o);
      if (env.settings.hdriName && (!env.hdri || env.settings.hdriName !== eskiHdri)) hdriFromLibrary(env.settings.hdriName, null, true);
    }
    for (const [l, v] of Object.entries(a.grup || {})) { const it = this.grupOgesi(l); if (it && !!it.get() !== !!v) it.set(!!v); }
    groups.refresh(); railRefresh(); goruntuMark(); panel.refresh();
    if (ad) flash(`${ad} yüklendi`);
  },
  fabrikaAyari() {
    const ortam = {};
    for (const [k, v] of Object.entries(DEFAULTS)) if (!OA_SKIP.has(k)) ortam[k] = v;
    return { kip: 'dengeli', renk: 'sketchup', ortam, grup: { ...OA_GRUP } };
  },
  acilisVarsayilani() { return this.fabrikaAyari(); },
  varsayilan() { this.uygula(this.fabrikaAyari()); flash('Fabrika ayarına dönüldü'); },
  klasorSec() { send({ t: 'oa_klasor' }); },
  yukle() {
    if (!this.klasor) { this.klasorSec(); return; }
    send({ t: 'oa_sec' }); // SketchUp dosya penceresi; seçilen ayar oa_ayar ile gelir
  },
  kaydet() {
    if (!this.klasor) { this.klasorSec(); return; }
    let n = 1; while (this.liste.includes(`Ayar ${n}`)) n++;
    const ad = `Ayar ${n}`;
    this.liste = [...this.liste, ad];
    send({ t: 'oa_kaydet', ad, ayar: this.topla() });
    flash(`${ad} kaydedildi`);
  },
};
let kip = 'dengeli';
try { kip = localStorage.getItem(KIP_KEY) || kip; } catch (e) { /* yok say */ }
if (!(kip in KIPS)) kip = 'dengeli';
function setKip(k) {
  kip = k;
  try { localStorage.setItem(KIP_KEY, k); } catch (e) { /* yok say */ }
  setResolution(KIPS[k].pct);
}
// Sağ sütundan açılan menüler sütunun 8 px soluna oturur (her arayüz boyunda).
// Düz renk seçici: Lens temasında kendi paneli (Özcan 03.12). Renk düğmesi (alt şeritte, içi seçili renkle dolu) paleti
// yukarı açar: palet alt şeridin iç genişliğinde, sol kenarı şeridin ilk düğmesiyle, sağ kenarı renk düğmesiyle hizalı, şeritten 4.
// 4 sütun: ton şeridi; ton/koyuluk alanı (siyah üstte) + 3 koyu ton; 3 açık ton + seçili renk; R/G/B + pipet; HEX + palet.
// Tutamağa tıklanınca ok tuşları onu oynatır. Değer gizli #e-color'a yazılır; sistem renk penceresi hiç açılmaz.
const TON_KOYU = [0.72, 0.5, 0.28], TON_ACIK = [0.78, 0.6, 0.42, 0.22]; // siyah / beyaz karışım oranları
const renkPop = (btn, ci, serit) => {
  const el = document.createElement('div'); el.id = 'renk-pop'; el.className = 'hidden';
  const alan = (k, ml) => `<label class="alan ${k}"><input maxlength="${ml}" spellcheck="false" autocomplete="off" aria-label="${k.toUpperCase()}"></label>`;
  const kutu = (n, cls = '') => '<button class="tk"></button>'.repeat(n).replace(/tk"/g, `tk${cls}"`);
  el.innerHTML = '<div class="hue"><i></i></div>'
    + `<div class="ust"><div class="sv"><i></i></div><div class="koyu">${kutu(3)}</div></div>`
    + `<div class="acik">${kutu(4)}<button class="tk secili on" title="Seçili renk"></button></div>`
    + `<div class="sat rgb"><span class="et">RGB</span>${alan('r', 3)}${alan('g', 3)}${alan('b', 3)}<button class="pipet" title="Pipet: ekrandan renk al" aria-label="Pipet"><svg class="i"><use href="#i-pipet"/></svg></button></div>`
    + `<div class="sat hexs"><span class="et">HEX</span>${alan('hex', 7)}<button class="pal-k" title="Paleti kapat" aria-label="Paleti kapat"><svg class="i"><use href="#i-palet"/></svg></button></div>`;
  document.body.appendChild(el);
  const q = (x) => el.querySelector(x);
  const sv = q('.sv'), svI = sv.firstChild, hue = q('.hue'), hueI = hue.firstChild, pipet = q('.pipet'), koyular = [...el.querySelectorAll('.koyu > .tk')], aciklar = [...el.querySelectorAll('.acik > .tk:not(.secili)')], secili = q('.tk.secili');
  const inp = { r: q('.alan.r input'), g: q('.alan.g input'), b: q('.alan.b input'), hex: q('.alan.hex input') };
  let h = 0, sa = 0, va = 1;
  const rgb = () => { const f = (n) => { const k = (n + h / 60) % 6; return va - va * sa * Math.max(0, Math.min(k, 4 - k, 1)); };
    return [f(5), f(3), f(1)].map((x) => Math.round(x * 255)); };
  const karis = (c, t, a) => hexOf(c.map((v) => Math.round(v + (t - v) * a)));
  const hexOf = (c) => '#' + c.map((x) => x.toString(16).padStart(2, '0')).join('');
  const fromRgb = (r, g, b) => { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
    if (d) h = 60 * (mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4);
    sa = mx ? d / mx : 0; va = mx; };
  const fromHex = (v) => { const m = /^#?([0-9a-f]{6})$/i.exec(String(v).trim()); if (!m) return false;
    const n = parseInt(m[1], 16); fromRgb(n >> 16, (n >> 8) & 255, n & 255); return true; };
  // yazan: o an kullanıcının yazdığı kutu, üzerine yazılmaz.
  const ciz = (yazan) => { const c = rgb(), x = hexOf(c);
    sv.style.background = `linear-gradient(180deg, #000, transparent), linear-gradient(90deg, #fff, hsl(${h} 100% 50%))`;
    svI.style.left = `${sa * 100}%`; svI.style.top = `${va * 100}%`; svI.style.background = x;
    hueI.style.left = `${h / 360 * 100}%`; hueI.style.background = `hsl(${h} 100% 50%)`;
    const boya = (t, tc) => { t.style.background = tc; t.dataset.c = tc; t.title = tc.toUpperCase(); };
    koyular.forEach((t, i) => boya(t, karis(c, 0, TON_KOYU[i])));
    aciklar.forEach((t, i) => boya(t, karis(c, 255, TON_ACIK[i])));
    boya(secili, x); btn.style.setProperty('--renk', x);
    ['r', 'g', 'b'].forEach((k, i) => { if (inp[k] !== yazan) inp[k].value = c[i]; });
    if (inp.hex !== yazan) inp.hex.value = x.toUpperCase();
    return x; };
  const uygula = (yazan) => { const x = ciz(yazan); if (ci.value !== x) { ci.value = x; ci.dispatchEvent(new Event('input')); } };
  const renkYap = (x) => { if (fromHex(x)) uygula(); };
  const surukle = (alanEl, f) => alanEl.addEventListener('pointerdown', (e) => {
    alanEl.setPointerCapture(e.pointerId); const git = (ev) => { const r = alanEl.getBoundingClientRect();
      f(Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height))); uygula(); };
    git(e); alanEl.onpointermove = git; alanEl.onpointerup = () => { alanEl.onpointermove = null; };
  });
  surukle(sv, (x, y) => { sa = x; va = y; });
  surukle(hue, (x) => { h = Math.min(359.9, x * 360); });
  // Ok tuşları: tıklanan tutamak etkinleşir (turuncu halka); SV'de ←→ doygunluk, ↑↓ parlaklık %2, şerit ←→ 2°; Shift ile 5 kat.
  // Etkinken kamera ve diğer kısayollar okları almaz; panel dışına tıklama ya da Esc bırakır.
  let etkin = null;
  const etkinYap = (t) => { etkin = t; svI.classList.toggle('etkin', t === sv); hueI.classList.toggle('etkin', t === hue); };
  sv.addEventListener('pointerdown', () => etkinYap(sv)); hue.addEventListener('pointerdown', () => etkinYap(hue));
  window.addEventListener('keydown', (e) => {
    if (!etkin || el.classList.contains('hidden')) return;
    if (e.key === 'Escape') { etkinYap(null); e.stopImmediatePropagation(); return; }
    const dx = { ArrowLeft: -1, ArrowRight: 1 }[e.key] || 0, dy = { ArrowUp: 1, ArrowDown: -1 }[e.key] || 0;
    if (!dx && !dy) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const k = e.shiftKey ? 5 : 1, cl = (v) => Math.min(1, Math.max(0, v));
    if (etkin === sv) { sa = cl(sa + dx * 0.02 * k); va = cl(va + dy * 0.02 * k); } else if (dx) h = Math.min(359.9, Math.max(0, h + dx * 2 * k));
    uygula();
  }, true);
  for (const t of el.querySelectorAll('.tk')) t.addEventListener('click', () => renkYap(t.dataset.c));
  for (const k of ['r', 'g', 'b']) inp[k].addEventListener('input', () => {
    const v = ['r', 'g', 'b'].map((j) => Math.min(255, Math.max(0, parseInt(inp[j].value, 10) || 0)));
    if (/^\d{1,3}$/.test(inp[k].value)) { fromRgb(...v); uygula(inp[k]); } });
  inp.hex.addEventListener('input', () => { if (fromHex(inp.hex.value)) uygula(inp.hex); });
  for (const i of Object.values(inp)) {
    i.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') kapat(); e.stopPropagation(); });
    i.addEventListener('blur', () => ciz());
  }
  let tuval = false;
  const tuvalBitir = () => { tuval = false; pipet.classList.remove('on'); document.body.classList.remove('pipet-modu'); };
  canvas.addEventListener('pointerdown', (e) => {
    if (!tuval) return; e.stopImmediatePropagation(); e.preventDefault();
    effects.render(scene, camera);
    const gl = renderer.getContext(), dpr = canvas.width / canvas.clientWidth, px = new Uint8Array(4), r = canvas.getBoundingClientRect();
    gl.readPixels(Math.round((e.clientX - r.left) * dpr), Math.round(canvas.height - (e.clientY - r.top) * dpr), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    fromRgb(px[0], px[1], px[2]); uygula(); tuvalBitir();
  }, true);
  // Pipet: ekranın her yerinden (EyeDropper). CEF'te ekran seçicisi olmayabilir: Lens görüntüsünden alma da aynı anda hazır bekler.
  pipet.addEventListener('click', async () => {
    if (tuval) { tuvalBitir(); return; }
    tuval = true; pipet.classList.add('on'); document.body.classList.add('pipet-modu');
    if (!('EyeDropper' in window)) return;
    // Ekran seçicisi olmayan tarayıcı "iptal" döner; pipet açık kalır, Lens görüntüsüne tıklanınca oradan alır
    // (pipete yeniden basmak, Esc ya da paneli kapatmak bırakır).
    try { const r = await new EyeDropper().open(); if (tuval) { renkYap(r.sRGBHex); tuvalBitir(); } } catch (e) { /* görüntüden alma açık */ }
  });
  const kapat = () => { el.classList.add('hidden'); btn.classList.remove('acik'); tuvalBitir(); etkinYap(null); };
  const ac = () => { fromHex(ci.value || '#ffffff'); ciz();
    el.classList.remove('hidden'); btn.classList.add('acik');
    // Sağ kenarı alt şeridin sağ kenarıyla hizalı, alt kenarı şeridin bir ara üstünde (Özcan 03.12 10:26).
    const s0 = serit.getBoundingClientRect();
    el.style.right = `${innerWidth - s0.right}px`; el.style.bottom = `${innerHeight - s0.top + ara()}px`; };
  // Renk düğmesi: ilk basış Renk'i seçer ve paleti açar, seçiliyken basış paleti açıp kapar.
  const pi = btn.closest('.pi'); let seciliydi = false;
  btn.addEventListener('pointerdown', () => { seciliydi = pi.classList.contains('on'); }, true);
  btn.addEventListener('click', () => setTimeout(() => {
    if (!pi.classList.contains('on')) { kapat(); return; }
    if (seciliydi && !el.classList.contains('hidden')) kapat(); else ac();
  }));
  q('.pal-k').addEventListener('click', kapat);
  btn.style.setProperty('--renk', ci.value || '#ffffff');
  document.addEventListener('pointerdown', (e) => {
    if (!el.contains(e.target)) etkinYap(null);
    if (el.classList.contains('hidden') || tuval || el.contains(e.target) || btn.contains(e.target)) return;
    if (e.target === canvas || !e.target.closest?.('#gok-pop')) kapat();
  }, true);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !el.classList.contains('hidden')) kapat(); });
  // Gökyüzü başka seçeneğe geçince palet kapanır; dışarıdan gelen renk düğmeyi boyar.
  const izle = () => { if (!pi.classList.contains('on')) kapat(); btn.style.setProperty('--renk', ci.value || '#ffffff'); };
  return { kapat, izle };
};
// Ara = kenarlık (40/50/60 kiplerinde 3/4/5); sütunun düğme arası okunur (Özcan 03.12 10:26).
const ara = () => parseFloat(getComputedStyle($('rail')).rowGap) || 4;
const sutunSolu = () => `${innerWidth - $('rail-alt').getBoundingClientRect().left + ara()}px`; // alt şerit sütundan bir ara (sütun toplanınca da çark yerinde)
const popShows = []; // açılır menüler (kol saati, hava, konum): biri açılınca öbürleri kapanır
// Bilgi kartı: alt ortadaki hapta, durum ışığının solundaki "i". Kart hapın soluna, alt kenarı
// hapla aynı hizada açılır (Özcan 01.12 21:50 "butonun sol tarafına").
function placeInfo() { $('info-card').style.right = `${Math.round(innerWidth - $('corner').getBoundingClientRect().left + 8)}px`; }
function showInfo(v) {
  $('info-card').classList.toggle('hidden', !v);
  $('b-info').setAttribute('aria-pressed', String(v));
  if (v) placeInfo();
}
// Test bulguları: hapın sağındaki ışık / fps; kart hapın sağına açılır, açıkken yarım saniyede bir yenilenir.
let testTimer = 0;
function placeTest() {
  const c = $('test-card'), k = $('corner').getBoundingClientRect();
  // Sağdaki çark sütununa binmez: aradaki boşluk bir ara (Özcan 06.12 02:25 "60 olunca ... kart biraz sola kaysın").
  const sag = $('rail-alt').getBoundingClientRect().left - ara() - c.offsetWidth;
  c.style.left = `${Math.round(Math.min(k.right + 8, sag))}px`;
  // Kartın altı hapın altıyla aynı hizada (CSS bottom 16; Özcan 06.12 00:54). Hız Testi düğmesi kartın altına oturur.
}
function fillTest() {
  const info = renderer.info.render, tr = (n) => n.toLocaleString('tr-TR');
  $('t-fps').textContent = lastFps == null ? '-' : String(Math.round(lastFps));
  $('t-ms').textContent = lastFps ? `${(1000 / lastFps).toFixed(1)} ms` : '-';
  $('t-calls').textContent = tr(info.calls);
  $('t-tris').textContent = tr(info.triangles);
  $('t-mem').textContent = performance.memory ? `${Math.round(performance.memory.usedJSHeapSize / 1048576)} MB` : '-';
  $('t-hitch').textContent = String(hitch.count);
  placeTest();
}
function showTest(v) {
  $('test-card').classList.toggle('hidden', !v);
  $('b-test').setAttribute('aria-pressed', String(v));
  clearInterval(testTimer);
  if (v) { placeTest(); fillTest(); testTimer = setInterval(fillTest, 500); }
}
// FPS dairesine tıklamak test kartını açmaz; kartı yanındaki hız göstergesi düğmesi açar (Özcan 02.12 "buna gerek yok bizim butonumuz yanında").
$('b-test').addEventListener('click', () => showTest($('test-card').classList.contains('hidden')));
window.addEventListener('resize', () => {
  if (!$('info-card').classList.contains('hidden')) placeInfo();
  if (!$('test-card').classList.contains('hidden')) placeTest();
});
$('b-info').addEventListener('click', () => showInfo($('info-card').classList.contains('hidden')));
// Son açık panel artık hatırlanmaz (denetim 03.12): panel düğmeleri kalktı, eski kayıt gizli bir paneli açabiliyordu.
try { localStorage.removeItem('lens.modul'); } catch (e) { /* yok say */ }
// Bilgi kartındaki "Varsayılan" kalktı (Özcan 03.12): sıfırlama yalnız Görüntü'deki ev düğmesinden; konum ve kuzey korunur.

// SketchUp kamerasının son hâli (mm / 0,01° yuvarlanmış): yalnız gerçek değişim sayılır.
let lastSuCam = null;
const camSig = (m) => [...(m.eye || []), ...(m.target || []), ...(m.up || [])].map((v) => Math.round(v * 1000)).join(',')
  + `|${Math.round((m.fov || 0) * 100)}|${m.persp}|${Math.round((m.h || 0) * 1000)}`;

function setFollow(v) {
  follow = v;
  $('c-follow').checked = v;
  showLive(v);
}

// Kullanıcı görüntüleyicide kamerayı kendisi oynatırsa izlemeyi bırak.
// Ekran kartıyla nokta seçimi (0.4.98, Testçi: satış ofisinde tekerlek tıkı başına ~34 ms ışın araması).
// İmlecin altındaki tek piksel, kameranın o piksellik bölümüyle 1×1'lik kayan noktalı hedefe derinlik olarak
// çizilir ve okunur. Yalnız model topluluğu ve zemin çizilir (gök, ışıklar, eksenler, yardımcılar kapalı);
// görünmeyen etiket/malzeme zaten çizilmez. Topluluk henüz yoksa undefined döner (ışınla aranır).
const secim = { rt: null, mat: null, buf: new Float32Array(4), ok: null, ms: 0 };
function gpuPick(cx, cy, rect) {
  const grp = batch.group;
  if (!grp || !batch.enabled) return undefined;
  if (secim.ok === null) secim.ok = renderer.capabilities.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float');
  if (!secim.ok) return undefined;
  const t0 = performance.now();
  if (!secim.rt) {
    secim.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.FloatType, depthBuffer: true, samples: 0 });
    secim.mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking, side: THREE.DoubleSide });
  }
  const w = rect.width, h = rect.height, x = cx - rect.left, y = cy - rect.top;
  const cam = camera.clone();
  cam.setViewOffset(w, h, x - 0.5, y - 0.5, 1, 1);
  const izinli = new Set([grp, ground]);
  const gorunur = scene.children.map((c) => c.visible);
  const wi = scene.children.indexOf(world);
  if (wi >= 0) scene.children.splice(wi, 1); // ağır ağaç bu çizimde gezilmesin (topluluk aynı geometriyi taşır)
  for (const c of scene.children) c.visible = c.visible && izinli.has(c);
  const bg = scene.background, ov = scene.overrideMaterial, hedef = renderer.getRenderTarget();
  const cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha();
  try {
    scene.background = null; scene.overrideMaterial = secim.mat;
    renderer.setRenderTarget(secim.rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, cam);
    renderer.readRenderTargetPixels(secim.rt, 0, 0, 1, 1, secim.buf);
  } finally {
    scene.background = bg; scene.overrideMaterial = ov;
    renderer.setRenderTarget(hedef);
    renderer.setClearColor(cc, ca);
    scene.children.forEach((c, i) => { c.visible = gorunur[wi >= 0 && i >= wi ? i + 1 : i]; });
    if (wi >= 0) scene.children.splice(wi, 0, world);
  }
  secim.ms = performance.now() - t0;
  if (!(secim.buf[3] > 0.5)) return null; // boşluk
  const z = 1 - secim.buf[0]; // BasicDepthPacking: 1 - derinlik
  return new THREE.Vector3((x / w) * 2 - 1, -(y / h) * 2 + 1, z * 2 - 1).unproject(camera);
}
const nav = initNavigation({ canvas, controls, getCamera: () => camera, pickables: () => [world, ground], gpuPick, onFit: () => { setFollow(false); fitView(); },
  // Fare "Güneş" (0.4.75): yatay sürükleme saati (pencere genişliği = 12 saat), dikey günü değiştirir
  // (yukarı ileri, aşağı geri; pencere yüksekliği = 6 ay). SketchUp gölgelerini izleme kapanır.
  // Sürükleme olayları birikir, karede bir kez uygulanır (gökyüzü/gölge yenilemesi ağır).
  onSun: (() => {
    let acc = 0, fxs = 0, fys = 0, raf = 0;
    const apply = () => {
      raf = 0;
      // SketchUp izlenirken güneş SketchUp'tan gelir; fare izlemeyi kapatmaz (Özcan 03.12: yalnız SU düğmesi).
      if (env.settings.follow) { fxs = 0; fys = 0; flash("Güneş SketchUp'tan geliyor. Kendi güneşin için SU düğmesini kapat."); return; }
      const st = env.settings;
      const hour = THREE.MathUtils.clamp(st.hour + fxs * 12, 0, 23.99);
      acc += -fys * 182; fxs = 0; fys = 0;
      const g = Math.trunc(acc); acc -= g;
      const patch = { hour };
      if (g) {
        const y0 = new Date(2026, 0, 1), doy = Math.round((new Date(2026, st.month - 1, st.day) - y0) / 864e5);
        const nd = new Date(2026, 0, 1 + (((doy + g) % 365) + 365) % 365);
        patch.month = nd.getMonth() + 1; patch.day = nd.getDate();
      }
      env.set(patch);
    };
    return (fx, fy) => { fxs += fx; fys += fy; if (!raf) raf = requestAnimationFrame(apply); };
  })(),
  // Fare "Sahne": sıradaki / önceki sahne (liste sırasıyla, sonda başa döner).
  onScene: (dir) => {
    const l = scenes.list; if (!l.length) { flash('Bu modelde sahne yok'); return; }
    const i = l.findIndex((x) => x.name === scenes.selected);
    scenes.go(l[(i < 0 ? (dir > 0 ? 0 : l.length - 1) : (i + dir + l.length) % l.length)].name);
  } });

// Fare tuş atamaları sağ sütundaki Fare menüsünde (Ayarlar çarkı); tarayıcıda hatırlanır.
let fareRender = null;
function renderMouse() { fareRender?.(); }

controls.addEventListener('start', () => { camera.up.set(0, 0, 1); if (follow) { setFollow(false); flash('Kamera serbest. SketchUp\'ta görünüm değişince Lens yeniden izler; hemen dönmek için göz düğmesine basın.'); } });

window.addEventListener('resize', layoutView);
layoutView();
// Ekran kartı bağlamı kaybolursa (boyutlarken sürücü sıfırlanması) görüntü siyah kalıyor, düğmeler bir şey
// çizemiyordu; SketchUp'ı yeniden başlatmak gerekiyordu (Özcan 03.12). Bağlam geri gelince ya da 3 sn içinde
// gelmezse pencere kendini yeniler: model ve ayarlar SketchUp'tan yeniden gelir.
{
  let yenile = 0;
  const yeniden = () => { clearTimeout(yenile); location.reload(); };
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    boyutGunluk.not('baglamKaybi', { w: viewport.w, h: viewport.h, tampon: [canvas.width, canvas.height] });
    try { flash('Görüntü yeniden kuruluyor…', 3000); } catch (er) { /* yok say */ }
    clearTimeout(yenile); yenile = setTimeout(yeniden, 3000);
  });
  canvas.addEventListener('webglcontextrestored', yeniden);
}

// Ortam paneli. Kullanıcının değiştirdiği ayar 0,8 sn sonra eklentiye gider,
// eklenti onu .skp dosyasına yazar.
const north = new NorthTool({ scene, canvas, env, controls, getCamera: () => camera, flash });
const panel = initEnvPanel(env, north);

const scenes = initScenes({
  send: (o) => send(o),
  isFollowing: () => follow,
  setFollow: (v) => { if (follow !== v) $('c-follow').click(); },
  currentView: () => ({ eye: camera.position.toArray(), target: controls.target.toArray(), up: [0, 0, 1] }),
  flash: (t, ms, act) => flash(t, ms, act),
});

// Sahne şeridi (sol kenar): sahne kartlarının küçük resimleri o sahnenin
// kamerasıyla, ana görüntüyle aynı karede ve aynı tuvalde çizilir.
const thumbs = new Map(); // ad -> { sig, url }
const thumbQueue = [];
const thumbCamP = new THREE.PerspectiveCamera(35, 1.6, 0.05, FAR);
const thumbCamO = new THREE.OrthographicCamera(-1, 1, 1, -1, -5000, 5000);
const thumbCanvas = document.createElement('canvas');
thumbCanvas.width = 236;
thumbCanvas.height = 140;
function requestThumbs(all) {
  // Silinen ya da adı değişen sahnenin resmi bırakılır (0.4.98, bellek).
  const adlar = new Set(scenes.list.map((s) => s.name));
  for (const ad of thumbs.keys()) if (!adlar.has(ad)) thumbs.delete(ad);
  for (const s of scenes.list) {
    if (!s.cam) continue;
    const sig = JSON.stringify(s.cam);
    const c = thumbs.get(s.name);
    if (!all && c && c.sig === sig) continue;
    if (!thumbQueue.some((q) => q.name === s.name)) thumbQueue.push({ name: s.name, cam: s.cam, sig });
  }
}
function renderThumb(job) {
  const c = job.cam;
  const w = renderer.domElement.width;
  const h = renderer.domElement.height;
  const aspect = w / Math.max(1, h);
  let cam;
  if (c.persp === false && c.h) {
    cam = thumbCamO;
    const hh = c.h / 2;
    cam.top = hh; cam.bottom = -hh; cam.left = -hh * aspect; cam.right = hh * aspect;
  } else {
    cam = thumbCamP;
    cam.aspect = aspect;
    let fov = c.fov || 35;
    if (c.fovh === false) fov = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) / 1.6));
    // Kart 1,6 oranında kırpılır: dikey açı kart oranına göre korunur.
    cam.fov = aspect >= 1.6 ? fov : 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * 1.6 / aspect));
  }
  cam.position.fromArray(c.eye);
  cam.up.fromArray(c.up);
  cam.lookAt(new THREE.Vector3().fromArray(c.target));
  cam.updateProjectionMatrix();
  const skyPos = env.skyMesh.position.clone();
  const gx = ground.position.x;
  const gy = ground.position.y;
  env.skyMesh.position.copy(cam.position);
  ground.position.x = Math.round(cam.position.x);
  ground.position.y = Math.round(cam.position.y);
  env.fitShadow(cam);
  const hid = batch.before();
  const dt = surfaceUniforms.uLensDTone.value; surfaceUniforms.uLensDTone.value = 0; // küçük resimde mesafe tonu yok
  renderer.render(scene, cam);
  surfaceUniforms.uLensDTone.value = dt;
  batch.after(hid);
  // Ortadan 1,6 oranında kırp.
  let sw = w;
  let sh = w / 1.6;
  if (sh > h) { sh = h; sw = h * 1.6; }
  const ctx = thumbCanvas.getContext('2d');
  ctx.drawImage(renderer.domElement, (w - sw) / 2, (h - sh) / 2, sw, sh, 0, 0, thumbCanvas.width, thumbCanvas.height);
  thumbs.set(job.name, { sig: job.sig, url: thumbCanvas.toDataURL('image/jpeg', 0.82) });
  env.skyMesh.position.copy(skyPos);
  ground.position.x = gx;
  ground.position.y = gy;
}
const stage = initSceneStage($('stage'), { scenes, getThumb: (n) => thumbs.get(n)?.url, requestThumbs,
  reserve: () => { const v = $('vpad'); const b = $('b-sahne'); const h = $('stage').querySelector('.vp-head'); return (v.classList.contains('hidden') ? 0 : v.offsetHeight + 12) + (h ? h.offsetHeight : 0) + (b.classList.contains('hidden') ? 0 : b.offsetHeight + 12); } });

// Sol alttaki Sahne düğmesi: üstünde görünüm paneli, sahne kartları ve "Sahne ekle" açılır/kapanır.
const DOCK_KEY = 'lens.sahneSol';
let kutupRef = null; // Kütüphane aşağıda kurulur; Sahne açılınca kapanır (Özcan 06.12 01:08)
let cevreRef = null; // çevre aşağıda kurulur; model kutusu değişince kesimi yenilenir
function setDock(on) {
  if (on && kutupRef?.acik) kutupRef.ac(false);
  $('dock-body').classList.toggle('hidden', !on);
  $('b-sahne').classList.toggle('on', on);
  try { localStorage.setItem(DOCK_KEY, on ? '1' : '0'); } catch (e) { /* yok say */ }
  syncDockButton();
}
// Bölüm açıkken alttaki Sahne düğmesi görünmez (Özcan); kapatma satırın solundaki Sahne düğmesiyle (Özcan 05.12 23:51).
// O satır sahne listesinin içinde, görünüm paneli gizlense de görünür.
let padRef = null; // görünüm paneli aşağıda kurulur
function syncDockButton() {
  const open = !$('dock-body').classList.contains('hidden');
  $('b-sahne').classList.toggle('hidden', open);
  stage.fit();
}
$('b-sahne').addEventListener('click', () => {
  const open = $('dock-body').classList.contains('hidden');
  setDock(open);
  if (open && viewPad.state === 'kapali') viewPad.set('acik'); // kapatılan görünüm paneli de geri gelir
});
setDock(false); // Sahne paneli her açılışta kapalı (Özcan 04.12 06:01 "sahne default kapalı gelsin")

// Sütunun açısı (Özcan): 0.4.11'deki gibi sağa doğru daralan pano; üst kenar aşağı, alt kenar
// yukarı, ikisi de aynı derecede (--dock-aci, CSS). Perspektif uzaklığı sütunun boyuna göre
// hesaplanır ki sahne sayısı değişince açı değişmesin. Kenar eğimi = (boy/2)·tan(dönüş)/uzaklık.
const DOCK_TURN = 21; // derece, sağa doğru dönüş
function tiltDock() {
  const d = $('dock');
  const aci = parseFloat(getComputedStyle(d).getPropertyValue('--dock-aci')) || 8;
  const rad = (g) => (g * Math.PI) / 180;
  // Kapalıyken yalnız Sahne düğmesi kalır; o kısa boyda aynı açı düğmeyi ezer, düz yakın bırak.
  const closed = $('dock-body').classList.contains('hidden');
  const p = closed ? 1000 : Math.max(150, ((d.offsetHeight / 2) * Math.tan(rad(DOCK_TURN))) / Math.tan(rad(aci)));
  d.style.transform = `perspective(${p.toFixed(1)}px) rotateY(${DOCK_TURN}deg)`;
}
new ResizeObserver(tiltDock).observe($('dock'));
tiltDock();

// Lens grupları: Lens'in sahneye kattığı öğeler, türlerine göre.
const groups = initGroups();
const checkbox = (id) => ({ get: () => $(id).checked, set: (v) => { if ($(id).checked !== v) $(id).click(); } });
groups.group('yardimci', 'Yardımcılar');
groups.group('hava', 'Hava efektleri');
groups.group('isik', 'Aydınlatma', 'Aydınlatma modülü gelince eklediğiniz ışıklar burada gruplanır.');
groups.group('kutuphane', 'Kütüphane', 'Kütüphaneden eklenen ağaç, insan ve araçlar burada gruplanır.');
groups.register('yardimci', { label: 'Zemin', ...checkbox('c-ground') });
groups.register('yardimci', { label: 'Kuzey rozeti', get: () => !!env.settings.northBadge, set: (v) => env.set({ northBadge: v }) });
groups.register('yardimci', { label: 'Pusula', get: () => panel.compass, set: (v) => panel.setCompass(v) });
groups.register('yardimci', { label: 'Gölgeler', ...checkbox('c-shadows') });
// Keskin gölgeler (0.4.50): gölge haritası kameranın gördüğü bölgeye sıkışır. Kapalı = eski (tüm model).
// Varsayılan kapalı (Özcan 03.12 14:06 "onlarda seçimsiz geldi"); eski kayıt (lens.keskin) bilerek okunmaz.
try { env.shadowFit = localStorage.getItem('lens.keskin2') === '1'; } catch (e) { env.shadowFit = false; }
groups.register('yardimci', { label: 'Keskin gölgeler', get: () => env.shadowFit !== false, set: (v) => { env.shadowFit = v; try { localStorage.setItem('lens.keskin2', v ? '1' : '0'); } catch (e) { /* yok say */ } } });
// Renkler SketchUp formülüyle birebir (Özcan 01.12, 'tam SketchUp gibi'). Güneş tonları düğmesi
// ek: duvar/gölge tarafı farkı ve beyazlarda yumuşak tavan. Özcan 01.12 'köşeler yine belli olmuyor':
// varsayılan açık; kapatınca tam SketchUp.
{
  let on = false; // varsayılan kapalı (Özcan 03.12 14:06); eski kayıt (lens.tonlar3) bilerek okunmaz
  try { on = localStorage.getItem('lens.tonlar4') === '1'; } catch (e) { /* yok say */ }
  surfaceUniforms.uLensSUGraded.value = on ? 1 : 0;
  groups.register('yardimci', { label: 'Güneş tonları', get: () => surfaceUniforms.uLensSUGraded.value > 0.5, set: (v) => { surfaceUniforms.uLensSUGraded.value = v ? 1 : 0; try { localStorage.setItem('lens.tonlar4', v ? '1' : '0'); } catch (e) { /* yok say */ } } });
}
// Mesafe tonu (Özcan 01.12): aynı yöne bakan iki yüzey üst üste görününce arkadaki %5-10 koyu
// olsun istendi. Ekran uzayında tam bu kural (0.4.55-0.4.56) leke yaptı; bunun yerine bakılan
// noktadan uzaktaki dikey yüzler (duvarlar) en çok %8 koyulaşır (environment.js). Döşeme, tavan,
// Lens zemini, gökyüzü değişmez. Varsayılan MESAFE_VARSAYILAN; Lens grupları > Mesafe tonu.
const DEPTH_TONE = -0.08;
const MESAFE_VARSAYILAN = false;
{
  let on = MESAFE_VARSAYILAN;
  try { const v = localStorage.getItem('lens.mesafe2'); if (v !== null) on = v === '1'; } catch (e) { /* yok say */ }
  surfaceUniforms.uLensDTone.value = on ? DEPTH_TONE : 0;
  groups.register('yardimci', { label: 'Mesafe tonu', get: () => surfaceUniforms.uLensDTone.value !== 0, set: (v) => { surfaceUniforms.uLensDTone.value = v ? DEPTH_TONE : 0; try { localStorage.setItem('lens.mesafe2', v ? '1' : '0'); } catch (e) { /* yok say */ } } });
}
const _dtV = new THREE.Vector3(), _dtF = new THREE.Vector3();
/** Mesafe tonunun başladığı uzaklık: bakılan nokta (yörünge merkezi) kamera ekseninde. */
function updateDepthTone() {
  if (surfaceUniforms.uLensDTone.value === 0) return;
  camera.getWorldDirection(_dtF);
  let z = _dtV.copy(controls.target).sub(camera.position).dot(_dtF);
  if (!(z > 0.3) && env.box && !env.box.isEmpty()) z = env.box.getCenter(_dtV).sub(camera.position).dot(_dtF);
  z = Math.max(z, 0.3);
  surfaceUniforms.uLensDToneNear.value = z;
  // Bakılan uzaklığın %30'u kadar geride tam ton (8 m'de ~2,4 m), 0.4.54'teki gibi.
  surfaceUniforms.uLensDToneLen.value = Math.max(z * 0.3, 0.3);
}
// Çizgiler: açılınca SketchUp tüm kenarları (tanım başına bir kez) yeniden gönderir, tek toplu çizgi
// olarak çizilir; kapalıyken yalnız serbest kenarlar gelir (Özcan 02.12 "ok"). Kamera yerinde kalır.
groups.register('yardimci', { label: 'Çizgiler', get: () => lineMaterial.visible, set: (v) => { lineMaterial.visible = v; try { localStorage.setItem('lens.cizgi', v ? '1' : '0'); } catch (e) { /* yok say */ } cizgiIste(v); } });
groups.register('yardimci', { label: 'Eksenler', get: () => axes.visible, set: (v) => { axes.visible = v; try { localStorage.setItem('lens.eksen', v ? '1' : '0'); } catch (e) { /* yok say */ } } });

// Hazır görünümler (sol alttaki görünüm paneli): Üst (plan), Ön, Sağ, Arka, Sol,
// dört köşeden izometrik. corner verilmeden 'izo' her çağrıda sıradaki köşeye geçer.
let izoCorner = -1;
function setView(key, corner) {
  if (follow) $('c-follow').click(); // SketchUp kamerasını izlemeyi bırak
  if (key === 'izo') izoCorner = Number.isInteger(corner) ? corner : (izoCorner + 1) % 4;
  else izoCorner = -1;
  useCamera(perspCamera);
  nav.stopInertia();
  if (!placeView(key, { camera, target: controls.target, box: worldBounds(), aspect: viewport.w / Math.max(1, viewport.h), corner: Math.max(0, izoCorner) })) return;
  camera.updateProjectionMatrix();
  controls.update();
  viewPad.mark(key, key === 'izo' ? izoCorner : undefined);
}
const viewPad = initViewPad($('vpad'), { setView: (k, c) => setView(k, c), onAdd: () => scenes.add(''), onLayout: () => { syncDockButton(); groups.refresh(); }, onClose: () => setDock(false), headHost: $('stage'), onRefresh: () => $('b-resync').click() });
padRef = viewPad;
syncDockButton();
controls.addEventListener('start', () => viewPad.mark(null));
groups.register('yardimci', { label: 'Görünüm paneli', get: () => viewPad.state !== 'kapali', set: (v) => viewPad.set(v ? 'acik' : 'kapali') });
groups.register('hava', { label: 'Yağmur damlaları', get: () => !env.hidden.rain, set: (v) => { env.hidden.rain = !v; env.set({}, { silent: true }); } });
groups.register('hava', { label: 'Kar taneleri', get: () => !env.hidden.snow, set: (v) => { env.hidden.snow = !v; env.set({}, { silent: true }); } });
env.onChange(() => groups.refresh());
for (const id of ['c-ground', 'c-shadows']) $(id).addEventListener('change', () => groups.refresh());
panel.onCompass(() => groups.refresh());

// Sağ kenar düğmeleri (Özcan 01.12, 0.4.59): Lens grupları menüsü şimdilik kalktı; açma/kapamalar
// sağda yalnız ikon. Kaynak yine groups (get/set aynı); ad ipucu olarak sola açılır.
// Eksen, yön (kuzey rozeti) ve pusula en üstte; Zemin en altta (Özcan 01.12 19:01, 19:03).
// Ayarlar dağıldı (Özcan 01.12 23:37): Görüntü kalitesi Pusula'nın altında, Fare en altta; ikisi panel açar.
// En üstte kol saati: Sabah / Öğle / Akşam / Gece seçimlerini açar (Özcan 23:47).
// Kol saatinin altında hava: Açık / Bulutlu / Yağmur / Kar / Sis (Özcan 01.12 21:59; Hava Ortam'dan kalktı).
// Görüntü kalitesi Hava grubunun altında (Özcan 02.12 "butonunu havanın altına al").
// Güneş (Özcan 03.12 11:52, gunes_seridi_v4): en üstte güneş saati; şeridinde gün, ay, şehir, Gölge, kuzey, saat.
// Pusula düğmesi sütundan kalktı: Pusula / Rozet / Eksen Güneş şeridindeki kuzey düğmesinden açılır.
// Ay ve İl açılır listesi (Özcan 04.12 05:14): tarayıcının kendi listesi yerine Sahne listesi boyunda ve görünümünde
// liste; tekerlekle kayar, satır başına oturur. Kapalı alanın üstünde tekerlek bir önceki/sonraki seçeneğe geçer.
// Asıl <select> yerinde kalır (değer ve 'change' olayı ondan), yalnız kendi listesi açılmaz.
const acikListeler = [];
function acilirListe(sel) {
  const l = document.createElement('div'); l.className = 'ac-liste hidden'; l.setAttribute('role', 'listbox');
  document.body.appendChild(l);
  const secenekler = () => [...sel.options].filter((o) => !o.hidden && !o.disabled);
  const sec = (v) => { if (sel.value === v) return; sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })); };
  const kapat = () => { l.classList.add('hidden'); sel.classList.remove('acik'); };
  const ac = () => {
    for (const k of acikListeler) if (k !== kapat) k();
    ipucuKapat();
    l.innerHTML = '';
    for (const o of secenekler()) {
      const r = document.createElement('div'); r.className = 'sn' + (o.value === sel.value ? ' a' : ''); r.dataset.v = o.value;
      r.textContent = o.textContent; // nokta yok (Özcan 04.12 05:35)
      r.addEventListener('click', () => { sec(o.value); kapat(); });
      l.appendChild(r);
    }
    l.classList.remove('hidden'); sel.classList.add('acik');
    const satir = l.firstChild?.offsetHeight || 21, n = l.children.length;
    const q = sel.getBoundingClientRect(), ara = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ga')) || 4;
    const alt = innerHeight - q.bottom - ara - 8, ust = q.top - ara - 8;
    const sigan = Math.max(3, Math.floor((Math.max(alt, ust) - 8) / satir));
    const goster = Math.min(n, 12, sigan);
    l.style.height = `${goster * satir + 8}px`;
    // Kutu yazı sığacak kadar dar (Özcan 04.12 05:35); kaydırma çubuğu görünmez, yer kaplamaz.
    const gen = l.offsetWidth;
    l.style.left = `${Math.max(8, Math.min(q.left, innerWidth - 8 - gen))}px`;
    const asagi = alt >= goster * satir + 8 || alt >= ust;
    l.style.top = asagi ? `${q.bottom + ara}px` : `${q.top - ara - (goster * satir + 8)}px`;
    const a = l.querySelector('.sn.a');
    if (a) l.scrollTop = Math.max(0, a.offsetTop - Math.floor((goster - 1) / 2) * satir);
  };
  acikListeler.push(kapat);
  sel.addEventListener('mousedown', (e) => { e.preventDefault(); if (l.classList.contains('hidden')) ac(); else kapat(); });
  sel.addEventListener('keydown', (e) => { if (e.key === 'Escape') kapat(); });
  // Kapalı alanın üstünde tekerlek: aşağı = sonraki, yukarı = önceki seçenek.
  sel.addEventListener('wheel', (e) => {
    if (!l.classList.contains('hidden')) return;
    e.preventDefault();
    const os = secenekler(), i = os.findIndex((o) => o.value === sel.value);
    const j = Math.max(0, Math.min(os.length - 1, (i < 0 ? 0 : i) + (e.deltaY > 0 ? 1 : -1)));
    if (os[j]) sec(os[j].value);
  }, { passive: false });
  document.addEventListener('pointerdown', (e) => { if (!l.contains(e.target) && e.target !== sel) kapat(); }, true);
  window.addEventListener('resize', kapat);
  return kapat;
}
const RAIL = [['Zaman', 'r-gunes', 'saat'] /* ad: Özcan 06.12 01:10 "güneşin ismi zaman olsun" */, ['Hava', 'r-hava', 'hava'], ['Arka Plan', 'r-gok', 'gok'] /* ad: Özcan 02.12 "Arka Plan ok" */, ['Görüntü', 'ekran', 'goruntu'] /* ad: Özcan 02.12 */, null,
  ['Ayarlar', 'ayar', 'ayarlar']]; // en altta tek çark: Çizgi, Zemin, Fare buradan açılır (Özcan 03.12)
const railBtns = [];
// Varsayılanı açık olan aç/kapa düğmeleri açıkken de renksiz görünür; yalnız varsayılandan farklı seçim renklenir
// (Özcan 04.12 06:01 "eğer seçimler default ise seçili buton kalmasın"). Durum aria-pressed'de kalır.
const VARS_ACIK = new Set(['gölge', 'gölgeler', 'keskin gölge', 'keskin gölgeler', 'güneş tonları', 'eksen', 'zemin', 'kenar']);
const renkliMi = (el, on) => on && !VARS_ACIK.has((el.getAttribute('aria-label') || '').toLocaleLowerCase('tr'));
// Arayüz boyu (Özcan 03.12): Ayarlar şeridindeki düğme 40 → 50 → 60 → 40 döner; index.html :root[data-boy] yalnız
// k/r/i kademelerini değiştirir. Seçim genel.json'da (Lens kütüphanesi) saklanır; açılışta önce tarayıcı kopyası, sonra Ruby'deki değer.
const BOYUTLAR = ['40', '50', '60']; // 30 kalktı (Özcan 03.12 "30 seçeneğine gerek yok")
const arayuzBoyu = {
  v: '50', degisti: null,
  ayarla(v, kaydet) {
    v = String(v); if (!BOYUTLAR.includes(v)) return;
    const fark = v !== this.v; this.v = v;
    if (v === '50') delete document.documentElement.dataset.boy; else document.documentElement.dataset.boy = v; // 50 temel (Özcan 03.12)
    try { localStorage.setItem('lens.boyut2', v); } catch (e) { /* yok say */ }
    if (kaydet) send({ t: 'boyut', v });
    pikselOturt();
    if (fark) { this.degisti?.(); window.dispatchEvent(new Event('resize')); }
  },
};
// Ölçüleri ekran pikseline oturt (Özcan 04.12 07:12 "tüm butonları bu manada kontrol edelim"): Windows %175 ölçekte
// 5 px kenarlık 8,75 piksel, 50 px kap 87,5 piksel ediyordu; tarayıcı yuvarlayınca bir yan 8 bir yan 9 piksel kalıyor,
// düğme kabında eş merkezli durmuyordu. Kap, kenarlık ve ikon boyları tam piksele yuvarlanır; ikonun iki yanı eşit kalır.
function pikselOturt() {
  const kok = document.documentElement, st = kok.style, d = window.devicePixelRatio || 1;
  for (const k of ['--kb', '--kn', '--i1', '--i2']) st.removeProperty(k);
  const cs = getComputedStyle(kok), oku = (k) => parseFloat(cs.getPropertyValue(k)) || 0;
  // Kenarlık kalınlığını tarayıcı tam css pikseline indiriyor (5,14 → 5), o yüzden kenarlık tam sayı kalır: kademenin
  // değerine en yakın, ekranda da tam piksel eden sayı seçilir (%175'te 4 px = 7 piksel; %100, %200'de değişmez).
  const kn0 = Math.round(oku('--kn')), hata = (v) => Math.abs(v * d - Math.round(v * d));
  const kn = [kn0, kn0 - 1, kn0 + 1].filter((v) => v >= 1).reduce((a, v) => (hata(v) < hata(a) - 1e-6 ? v : a));
  const kb = Math.round(oku('--kb') * d), k2 = kb - 2 * Math.round(kn * d);
  const ikon = (k) => k - 2 * Math.round((k * (1 - 0.68)) / 2); // iki yanda eşit boşluk (tam piksel)
  const px = (v) => `${v / d}px`;
  if (kb > 0 && k2 > 0) { st.setProperty('--kb', px(kb)); st.setProperty('--kn', `${kn}px`); st.setProperty('--i1', px(ikon(kb))); st.setProperty('--i2', px(ikon(k2))); }
  // Pencere başka ekrana geçerse (ölçek değişir) yeniden oturt.
  try { matchMedia(`(resolution: ${d}dppx)`).addEventListener('change', pikselOturt, { once: true }); } catch (e) { /* yok say */ }
}
// Eski 60 temelli seçim (lens.boyut) yeni standarda taşınmaz: herkes 50'den başlar.
try { localStorage.removeItem('lens.boyut'); arayuzBoyu.ayarla(localStorage.getItem('lens.boyut2') || '50'); } catch (e) { /* yok say */ }
pikselOturt();
// Gökyüzü Hava'nın altında (Özcan 02.12): SketchUp, Fiziksel, HDRI, Renk; seçilinin altında gökyüzü ışığı.
const SKY_PRESETS = { sketchup: { label: 'SketchUp stili', skyPower: 1 }, fiziksel: { label: 'Fiziksel gökyüzü', skyPower: 1 }, hdri: { label: 'HDRI', skyPower: 1 }, renk: { label: 'Düz renk', skyPower: 1 } };
const GOK_VARSAYILAN = 'fiziksel'; // Arka Plan varsayılanı (Özcan 03.12 23:58)
const POPS = {
  // Etkin hava seçeneğinin altında şiddet göstergesi ve aşağı/yukarı düğmeleri (Özcan 01.12 22:01).
  // Seçili havaya yeniden basınca kapanır (Özcan 02.12 "tekrar basınca deaktif olsun, gölge gibi").
  hava: { presets: WEATHER_PRESETS, key: 'hava', apply: (k) => (env.settings.hava === k ? env.clearWeather() : env.applyWeather(k)), /* ilk tık o hava, ikinci tık seçimsiz varsayılan; Güneş dahil (Özcan 03.12 14:28) */ level: { acik: 'sunPower', bulutlu: 'cloud', yagmur: 'rain', kar: 'snow', sis: 'fog' },
    icons: true,
    // Kar birikmesi Kar'ın hemen yanında (Özcan 01.12 23:24); Islak ve Rüzgar ayraçtan sonra.
    extras: { poz: { label: 'Pozlama', key: 'exposure', first: true }, birikme: { label: 'Kar birikmesi', key: 'birikme', above: 'kar' }, nem: { label: 'Islak', key: 'wet' }, ruzgar: { label: 'Rüzgar', key: 'wind' } } },
  gok: { presets: SKY_PRESETS, key: 'sky', icons: true, level: { sketchup: 'skyPower', fiziksel: 'skyPower', hdri: 'skyPower', renk: 'skyPower' },
    // Varsayılan (Fiziksel %100) iken hiçbir düğme renkli değil, gösterge kapalı; değişen seçenek renklenir.
    // İlk tık seçer (varsayılan seçenekte göstergeyi açar), ikinci tık varsayılana döner (Özcan 03.12 23:58, Hava gibi).
    varsayilanMi: () => env.settings.sky === GOK_VARSAYILAN && Math.abs((env.settings.skyPower ?? 1) - 1) < 0.005,
    apply(k, acik) {
      if (env.settings.sky === k && acik) { this.elle = null; env.set({ sky: GOK_VARSAYILAN, skyPower: 1 }); return; }
      if (env.settings.sky === k) { this.elle = k; return; }
      this.elle = null;
      if (k === 'hdri' && !env.hdri && !hdriPick()) $('e-hdri').click();
      env.set({ sky: k });
    } },
};
{
  let box = $('rail'); const tip = $('rail-tip');
  const item = (label) => { for (const g of groups.groups) for (const it of g.items) if (it.label === label) return it; return null; };
  const showTip = (b) => ipucuGoster(b, b.getAttribute('aria-label'));
  // Tema tuşu Ayarlar şeridinde (Özcan 05.12 23:08 "temayı ayarlar içine koy"); bastıkça sıradaki tema.
  themeBtn = document.createElement('button');
  themeBtn.className = 'tema';
  themeBtn.addEventListener('click', () => { setTheme(nextTheme()); showTip(themeBtn); });
  setTheme(document.documentElement.dataset.t);
  // Güneş şeridi (Özcan 03.12 11:52, gunes_seridi_v4): gün, ay, şehir, Gölge, kuzey, saat tek sırada.
  // Gölge, kuzey ve saat düğmelerinin listesi altında dik açılır. SU izle açıkken tarih, şehir, kuzey ve saat
  // soluk ve dokunulmaz (üstüne gelince "SketchUp'tan geliyor"); izleme yalnız SU düğmesiyle açılıp kapanır.
  function gunesSeridi(r) {
    const b = document.createElement('button');
    b.className = 'rb saat'; b.setAttribute('aria-label', r[0]);
    b.innerHTML = `<svg class="i"><use href="#i-${r[1]}"/></svg>`;
    const pop = $('saat-pop');
    const SK = "SketchUp'tan geliyor";
    const ustTip = (el, t) => ipucuGoster(el, t);
    const tipKapat = ipucuKapat;
    const sk = (...els) => {
      const w = document.createElement('div'); w.className = 'sk'; w.append(...els); pop.appendChild(w);
      w.addEventListener('mouseenter', () => { if (env.settings.follow) ustTip(w, SK); });
      w.addEventListener('mouseleave', tipKapat);
      return w;
    };
    // Açılır liste: düğme + altında dik kap. Aynı anda tek liste açık.
    const listeler = [];
    const liste = (cls, ad, icerik, tikla = null, ust = false, sabit = false) => {
      const g = document.createElement('div'); g.className = `gs ${cls}`;
      const x = document.createElement('button'); x.className = 'ld'; x.title = ad; x.setAttribute('aria-label', ad); x.innerHTML = icerik;
      const l = document.createElement('div'); l.className = 'gl'; l.setAttribute('role', 'menu');
      g.append(x, l);
      // tikla verilen düğmede 'on' listenin değil kendi işinin durumudur (Gölge: gölge açık).
      const ac = (on) => { for (const o of listeler) if (o !== g) { o.classList.remove('acik'); if (!o.ozel) o.firstChild.classList.remove('on'); } g.classList.toggle('acik', on); if (!tikla) x.classList.toggle('on', on);
        // Gölge listesi yukarı (Özcan 03.12 13:16 "keskinlik üste açılsın"), saat ve kuzey aşağı ("alta üç buton gelsin",
        // 14:10) açılır; o yanda yer yoksa öbür yana, ikisine de sığmazsa yeri çok olana (Testçi 03.12: taşıyordu).
        if (on && !sabit) {
          const ac2 = (yuk) => { l.classList.toggle('yukari', yuk); return l.getBoundingClientRect(); };
          const a = ac2(ust), sigmaz = (q) => q.top < 8 || q.bottom > innerHeight - 8;
          if (sigmaz(a)) { const b = ac2(!ust); if (sigmaz(b)) { const yerA = ust ? a.bottom - 8 : innerHeight - 8 - a.top, yerB = ust ? innerHeight - 8 - b.top : b.bottom - 8; if (yerA > yerB) ac2(ust); } }
        }
        if (on) g.acildi?.(); };
      x.addEventListener('click', () => (tikla ? tikla() : ac(!g.classList.contains('acik'))));
      g.ac = ac; g.ozel = !!tikla; listeler.push(g);
      return [g, l];
    };
    const ogeEkle = (l, ad, icon, get, set, cls = '') => {
      const y = document.createElement('button'); y.className = cls; y.title = ad; y.setAttribute('aria-label', ad);
      y.innerHTML = `<svg class="i"><use href="#${icon}"/></svg>`;
      y.addEventListener('click', () => { set(!get()); groups.refresh(); isaretle(); });
      l.appendChild(y); ogeler.push([y, get]);
      return y;
    };
    const ogeler = [];
    // 1-3: gün, ay, şehir (konum şehir merkezinden)
    sk($('e-day'));
    sk($('e-month'));
    sk($('e-city'));
    acilirListe($('e-month')); acilirListe($('e-city'));
    // Ay ve İl alanı en uzun ad sığacak kadar dar (Özcan 04.12 05:36); boy değişince yeniden ölçülür.
    const genislikAyarla = () => {
      const olc = document.createElement('span'); olc.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;';
      for (const sel of [$('e-month'), $('e-city')]) {
        const cs = getComputedStyle(sel); olc.style.font = cs.font; olc.style.fontWeight = cs.fontWeight; document.body.appendChild(olc);
        let en = 0; for (const o of sel.options) if (!o.hidden && !o.disabled) { olc.textContent = o.textContent; en = Math.max(en, olc.offsetWidth); }
        olc.remove();
        if (en) sel.style.width = `${Math.ceil(en + 28)}px`;
      }
    };
    // 4: Gölge listesi: SU izle, Gölge, Keskin gölge, Güneş tonları, Mesafe tonu (Hava şeridinden geldi)
    const [gG, gL] = liste('golge', 'Gölge', '<svg class="i"><use href="#i-r-golge"/></svg><i class="nokta"></i>', () => {
      const on = !golgeIt.get(); golgeIt.set(on); gG.ac(on);
      groups.refresh(); isaretle();
    }, false); // liste aşağı açılır (Özcan 03.12 15:14 "gölge aşağı açılsın"); altta yer yoksa yukarı
    pop.appendChild(gG);
    ogeEkle(gL, 'SketchUp gölgesini izle', 'i-h-sugolge', () => !!env.settings.follow, (v) => env.set({ follow: v }), 'su');
    const it = (l) => item(l) || { get: () => false, set: () => {} };
    const golgeIt = it('Gölgeler');
    // Listede ikinci Gölge yok (Özcan 03.12 12:52). Gölge düğmesi düz aç/kapa (Özcan 14:06): varsayılan kapalı;
    // basınca gölge açılır ve SU, Keskin, Güneş tonları, Mesafe tonu seçilebilir olur; yeniden basınca gölge
    // kapanır, liste de kapanır.
    ogeler.push([gG.firstChild, golgeIt.get]);
    const keskin = ogeEkle(gL, 'Keskin gölge', 'i-r-keskin', it('Keskin gölgeler').get, it('Keskin gölgeler').set);
    ogeEkle(gL, 'Güneş tonları', 'i-r-gton', it('Güneş tonları').get, it('Güneş tonları').set);
    ogeEkle(gL, 'Mesafe tonu', 'i-r-mesafe', it('Mesafe tonu').get, it('Mesafe tonu').set);
    // 5: kuzey: düğmede yalnız ok; listesi Pusula (büyük pusula), Rozet, Eksen
    const [kG, kL] = liste('kuzey', 'Kuzey', '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path class="ig" d="M12 5.4l2.6 7h-5.2z" style="fill:#FF6A3D;stroke:none"/></svg>'); // yalnız kuzey oku, derece büyük Pusula'da (Özcan 03.12 14:12)
    sk(kG);
    const pusulaIt = it('Pusula');
    ogeEkle(kL, 'Pusula', 'i-r-pusula2', pusulaIt.get, pusulaIt.set);
    ogeEkle(kL, 'Rozet', 'i-r-kuzey', it('Kuzey rozeti').get, it('Kuzey rozeti').set);
    ogeEkle(kL, 'Eksen', 'i-r-eksen', it('Eksenler').get, it('Eksenler').set);
    // Seçince liste kapanır, kart gibi açık kalmaz (Özcan 03.12 13:18); seçim düğmede ve ekranda görünür.
    for (const y of kL.children) y.addEventListener('click', () => kG.ac(false));
    // 6: saat: seçili zamanın ikonu; listesi Sabah / Öğle / Akşam / Gece, seçince kapanır (varsayılan Öğle)
    const ZAMAN = [['sabah', 'Sabah'], ['ogle', 'Öğle'], ['aksam', 'Akşam'], ['gece', 'Gece']]; // Gece geri geldi (Özcan 03.12 14:09)
    // Saat bir dikey seçici gibi (Özcan 03.12 14:10): seçili zaman yerinde kalır, öncekiler üstünde, sonrakiler altında
    // açılır (Sabah seçiliyse Öğle, Akşam, Gece altta; Gece seçiliyse hepsi üstte). Üstte yer yoksa hepsi altta.
    const [sG, sL] = liste('saat', 'Saat', '<svg class="i"><use href="#i-h-ogle"/></svg>', null, false, true);
    sk(sG);
    const sLu = document.createElement('div'); sLu.className = 'gl yukari'; sLu.setAttribute('role', 'menu'); sG.appendChild(sLu);
    const zamanBtn = {};
    for (const [k, ad] of ZAMAN) {
      const y = document.createElement('button'); y.dataset.v = k; y.title = ad; y.setAttribute('aria-label', ad);
      y.innerHTML = `<svg class="i"><use href="#i-h-${k}"/></svg>`;
      y.addEventListener('click', () => { env.applyTime(k); sG.ac(false); isaretle(); });
      sL.appendChild(y); zamanBtn[k] = y;
    }
    const zamanDiz = () => {
      const z = zamanNe(), i = ZAMAN.findIndex((x) => x[0] === z);
      ZAMAN.forEach(([k], j) => { const y = zamanBtn[k]; y.hidden = j === i; y.classList.remove('on'); (j < i ? sLu : sL).appendChild(y); });
      for (const l of [sLu, sL]) l.classList.toggle('bos', ![...l.children].some((y) => !y.hidden));
    };
    sG.acildi = () => {
      zamanDiz();
      if (!sLu.classList.contains('bos') && sLu.getBoundingClientRect().top < 8) { // üstte yer yok: hepsi altta, sırayla
        for (const [k] of ZAMAN) sL.appendChild(zamanBtn[k]);
        sLu.classList.add('bos'); sL.classList.remove('bos');
      }
    };
    // Elle ayarlanan saat en yakın hazır zamanla gösterilir.
    const zamanNe = () => {
      const s = env.settings;
      if (s.zaman && TIME_PRESETS[s.zaman]) return s.zaman;
      const c = env.info(), o = (c.rise != null && c.set != null) ? (c.rise + c.set) / 2 : 12.5;
      if (c.rise != null && c.set != null && (c.hour > c.set + 1 || c.hour < c.rise - 1)) return 'gece';
      return c.hour < o - 2 ? 'sabah' : c.hour > o + 2 ? 'aksam' : 'ogle';
    };
    const isaretle = () => {
      const su = !!env.settings.follow;
      pop.classList.toggle('su-izle', su);
      for (const [y, get] of ogeler) { const on = !!get(); y.classList.toggle('on', renkliMi(y, on)); y.setAttribute('aria-pressed', String(on)); }
      keskin.classList.toggle('pasif', !golgeIt.get());
      const z = zamanNe();
      sG.firstChild.querySelector('use').setAttribute('href', `#i-h-${z}`);
      sG.firstChild.title = ZAMAN.find((x) => x[0] === z)[1]; // ipucunda yalnız zamanın adı (Özcan 04.12 22:38: "Saat :" yazıyordu)
      if (!sG.classList.contains('acik')) zamanDiz(); // listede yalnız öbür zamanlar (Özcan 03.12 14:10)
      const n = Math.round(((env.info().north % 360) + 540) % 360 - 180);
      kG.querySelector('.ig').setAttribute('transform', `rotate(${n} 12 12)`);
      kG.firstChild.title = `Kuzey ${n}°`;
      // İzleme açılınca tarih/kuzey/saat listeleri kapanır (soluk ve dokunulmaz).
      if (su) for (const o of [kG, sG]) if (o.classList.contains('acik')) o.ac(false);
    };
    const show = (on) => {
      if (on) for (const f of popShows) if (f !== show) f(false);
      pop.classList.toggle('hidden', !on); b.classList.toggle('on', on);
      if (!on) { for (const o of listeler) o.ac(false); for (const k of acikListeler) k(); if (pusulaIt.get()) { pusulaIt.set(false); groups.refresh(); } tipKapat(); return; }
      isaretle(); tip.style.display = 'none'; genislikAyarla(); yerlestir();
    };
    const yerlestir = () => {
      const q = b.getBoundingClientRect();
      pop.style.right = sutunSolu();
      pop.style.top = `${q.top + q.height / 2 - pop.offsetHeight / 2}px`;
    };
    popShows.push(show);
    b.addEventListener('click', () => show(pop.classList.contains('hidden')));
    b.addEventListener('mouseenter', () => { if (pop.classList.contains('hidden')) showTip(b); });
    b.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
    // Büyük pusula harflerinden çevrilirken şerit açık kalır; yoksa görüntüye tıklamak kapatır.
    canvas.addEventListener('pointerdown', () => { if (!pusulaIt.get()) show(false); });
    env.onChange(() => { if (!pop.classList.contains('hidden')) isaretle(); });
    const r0 = groups.refresh; groups.refresh = () => { r0(); if (!pop.classList.contains('hidden')) isaretle(); };
    window.addEventListener('resize', () => { if (!pop.classList.contains('hidden')) yerlestir(); }); // arayüz boyu değişince yeniden yerleşir
    box.appendChild(b);
  }
  for (const r of RAIL) {
    // Ayraçtan sonrası (Ayarlar) sütundan ayrı, sağ alt köşede tek düğmelik kap (Özcan 03.12 14:22 "ayarlar altta tek buton kalsın").
    if (!r) { box = $('rail-alt'); continue; }
    if (r[2] === 'saat') { gunesSeridi(r); continue; }
    const popDef = POPS[r[2]];
    if (popDef) { // kol saati ve hava: yanında seçim düğmeleri açılır
      const b = document.createElement('button');
      b.className = `rb ${r[2]}`; b.setAttribute('aria-label', r[0]);
      b.innerHTML = `<svg class="i"><use href="#i-${r[1]}"/></svg>`;
      const pop = $(`${r[2]}-pop`);
      const lv = popDef.level || {};
      const extras = popDef.extras || {};
      const open = new Set(); // açık ek göstergeler (Nem, Rüzgar)
      const mark = () => {
        for (const x of pop.querySelectorAll('[data-v]')) {
          const k = x.dataset.v; if (!k) continue;
          const on = k in extras ? open.has(k) : k === env.settings[popDef.key] && (!popDef.varsayilanMi || !popDef.varsayilanMi() || popDef.elle === k);
          x.classList.toggle('on', on);
          x.querySelector('button')?.classList.toggle('on', on);
          if (on) fills[k]?.render();
        }
        // Kar birikmesi göstergesi yukarı açılır (Özcan 02.12); pencerede üstte yer yoksa eskisi gibi aşağı.
        for (const u of pop.querySelectorAll('.pi.ust.on')) {
          u.classList.remove('dn');
          const gw = u.querySelector(':scope > .gw');
          if (gw && gw.getBoundingClientRect().top < 6) u.classList.add('dn');
        }
      };
      const fills = {};
      // Ortam'daki eski dolgu kaydırıcı, dikey: sürükle/tıkla, çift tık yaz, sağ tık varsayılan.
      // 25 / 50 / 75 ölçeği; çizgiye 4 puan yaklaşınca oturur (Özcan 01.12 22:13-22:14). Seçili hava adı korunur.
      // Dar, sabit kapsül; düğmenin altında ayrı sarkar, yüzde altında, içinde o havanın hareketi (Özcan 01.12 23:08).
      // Güneş gücü 0-2 arası (%0-%200, %100 normal); öbürleri 0-1 (Özcan 01.12 23:23: Ortam'daki güç göstergesi Güneş'in altına).
      const RANGE = { sunPower: 2, exposure: 3, skyPower: 3 };
      const MIN = { exposure: -3 }; // Pozlama -3..+3 EV (Özcan 02.12: Pozlama hava menüsünde Güneş'in yanında)
      const ANIM = { sunPower: 'gunes', birikme: 'kar', cloud: 'bulut', rain: 'yagmur', snow: 'kar', fog: 'sis', wet: 'islak', wind: 'ruzgar' };
      const gauge = (col, k, key, label, hava, def) => {
        const w = document.createElement('div'); w.className = 'gw';
        const g = document.createElement('div');
        const R = RANGE[key] || 1, M0 = MIN[key] || 0;
        // Dolgu rengi havanın kendi açık tonu (Özcan 02.12 02:57).
        g.className = `fill gauge v k-${key}`; g.dataset.min = String(M0); g.dataset.max = String(R); g.dataset.step = '0.01';
        w.appendChild(g);
        // Değer yazısı göstergeyi açan düğmenin üstünde (Özcan 03.12 14:19); düğme yoksa göstergenin yanında.
        const pct = document.createElement('span'); pct.className = 'pct'; (col.querySelector(':scope > button') || w).appendChild(pct);
        col.appendChild(w);
        // Kar birikmesi santim: 0-1 = 0-10 cm (Özcan 02.12 "0'dan 10 cm'ye kadar kar birikebilsin").
        const cm = key === 'birikme';
        const cmTxt = (v) => String(Math.round(v * 10) / 10).replace('.', ',');
        const ev = key === 'exposure';
        const evTxt = (v) => `${v > 0.04 ? '+' : ''}${cmTxt(Math.abs(v) < 0.05 ? 0 : v)}`;
        const f = makeFill(g, { label, fmt: ev ? (n) => `${evTxt(n)} EV` : cm ? (n) => `${cmTxt(n * 10)} cm` : (n) => `%${Math.round(n * 100)}`,
          parse: ev ? (t) => Number(String(t).replace(/ev/i, '').replace(',', '.')) : cm ? (t) => Number(String(t).replace(/cm/i, '').replace(',', '.')) / 10 : (t) => Number(String(t).replace(',', '.')) / 100,
          get: () => env.settings[key] || 0, def, vertical: true,
          set: (n) => { for (const t of [0.25, 0.5, 0.75]) { const tv = M0 + t * (R - M0); if (Math.abs(n - tv) <= 0.04 * (R - M0)) n = tv; } env.set(ev ? { [key]: n } : { [key]: n, [popDef.key]: hava() }); } });
        for (const t of [25, 50, 75]) { const m = document.createElement('i'); m.className = 'tick'; m.style.bottom = `${t}%`; m.textContent = ev ? evTxt(M0 + t / 100 * (R - M0)) : cm ? cmTxt(t / 10) : t * R; g.appendChild(m); }
        const an = document.createElement('div'); an.className = `an ${ANIM[key]}`; g.appendChild(an);
        const parts = [];
        // Şiddet arttıkça daha çoğu görünür; yağmurda damla sayısı belirgin artar (Özcan 02.12 03:17).
        const N = ev || key === 'skyPower' ? 0 : { rain: 40, snow: 24, birikme: 24, wet: 18 }[key] || 14;
        for (let i = 0; i < N; i++) {
          const e = document.createElement('i'), r = (n) => ((Math.sin((i + 1) * n) + 1) / 2);
          const dur = { sunPower: 14, birikme: 4.5 + r(2.3) * 2.5, cloud: 9 + r(2.3) * 6, rain: 0.55 + r(2.3) * 0.35, snow: 3.2 + r(2.3) * 2.2, fog: 3.5 + r(2.3) * 2.5, wet: 4 + r(2.3) * 3, wind: 1.1 + r(2.3) * 0.8 }[key];
          // Düşenler üstten, akanlar soldan başlar; yer ve süreleri sabit karışık.
          const fall = key === 'rain' || key === 'snow' || key === 'birikme', flow = key === 'cloud' || key === 'wind';
          e.style.left = flow ? '0' : `${Math.round(r(12.9) * 82)}%`;
          e.style.top = fall ? '0' : `${Math.round((key === 'fog' ? (i % 4) * 0.25 + 0.06 : key === 'cloud' ? (i % 4) * 0.24 + 0.06 : r(7.3)) * 90)}%`;
          e.style.animationDuration = `${dur.toFixed(2)}s`; e.style.animationDelay = `${(-r(3.1) * dur).toFixed(2)}s`;
          if (key === 'snow' || key === 'birikme') {
            // Her üç taneden biri gerçek altı kollu kar kristali, dönerek düşer (Özcan 02.12 03:11).
            if (i % 3 === 1) e.classList.add('tane');
            e.style.setProperty('--s', `${(i % 3 === 1 ? 7 + r(5.7) * 4 : 2.5 + r(5.7) * 3).toFixed(1)}px`);
          }
          if (key === 'wet') { if (i % 2 === 0) e.classList.add('damla'); e.style.setProperty('--s', `${(4.5 + r(5.7) * 5).toFixed(1)}px`); }
          if (key === 'cloud') { const cw = Math.round(28 + r(4.1) * 16); e.style.width = `${cw}px`; e.style.height = `${Math.round(cw * 0.56)}px`; }
          if (key === 'wind') e.style.width = `${Math.round(12 + r(4.1) * 14)}px`;
          an.appendChild(e); parts.push(e);
        }
        fills[k] = { render() {
          f.render();
          const v = env.settings[key] || 0;
          g.style.setProperty('--k', String(Math.min(1, (v - M0) / (R - M0)))); // arttıkça renk yoğunlaşır (Özcan 02.12 03:15)
          // Birim küçük ve bitişik: "-1,5 EV" 40 boyda da düğmeye sığar.
          pct.innerHTML = ev ? `${evTxt(v)}<small>EV</small>` : cm ? `${cmTxt(v * 10)}<small>cm</small>` : `%${Math.round(v * 100)}`;
          const n = key === 'sunPower' ? 1 : key === 'cloud' || key === 'fog' ? 4 : Math.ceil(v * N);
          parts.forEach((e, i) => { e.style.display = i < n ? '' : 'none'; });
          an.style.opacity = key === 'sunPower' ? String(0.3 + Math.min(1, v / R) * 0.7) : key === 'cloud' || key === 'fog' ? String(0.25 + v * 0.75) : '1';
          if (key === 'sunPower') parts[0].style.setProperty('--g', String(0.6 + Math.min(1, v / R) * 0.8));
        } };
      };
      const label = (x, k, v) => { if (popDef.icons) { x.innerHTML = `<svg class="i"><use href="#i-h-${k}"/></svg>`; x.title = v.label; x.setAttribute('aria-label', v.label); } else x.textContent = v.label; };
      for (const [k, v] of Object.entries(popDef.presets)) {
        const x = document.createElement('button'); label(x, k, v);
        x.addEventListener('click', () => { popDef.apply(k, x.parentElement?.classList.contains('on')); mark(); if (popDef.closeOnPick) show(false); });
        if (!popDef.level) { x.dataset.v = k; pop.appendChild(x); continue; }
        const col = document.createElement('div'); col.className = 'pi'; col.dataset.v = k; col.appendChild(x);
        if (lv[k]) gauge(col, k, lv[k], v.label, () => k, () => v[lv[k]] ?? (lv[k] === 'sunPower' ? 1 : 0));
        pop.appendChild(col);
      }
      // Ek göstergeler (Nem, Rüzgar): hava seçimini değiştirmez; basınca kendi kaydırıcısı açılır/kapanır (Özcan 01.12 22:19).
      if (Object.keys(extras).length) { const sp = document.createElement('div'); sp.className = 'psep'; pop.appendChild(sp); }
      for (const [k, v] of Object.entries(extras)) {
        const x = document.createElement('button'); label(x, k === 'nem' ? 'islak' : k, v);
        x.addEventListener('click', () => { if (open.has(k)) open.delete(k); else open.add(k); mark(); });
        const col = document.createElement('div'); col.className = 'pi'; col.dataset.v = k; col.appendChild(x);
        gauge(col, k, v.key, v.label, () => env.settings.hava, () => WEATHER_PRESETS[env.settings.hava]?.[v.key] ?? 0);
        // Kar birikmesi Kar düğmesinin üstünde, çubuğun dışında küçük düğme (Özcan 02.12 02:52 "birikme butonu burda olsun").
        const ref = v.above && pop.querySelector(`.pi[data-v="${v.above}"]`);
        if (ref) { col.classList.add('ust'); ref.appendChild(col); } else if (v.first) { const sp = document.createElement('div'); sp.className = 'psep'; pop.prepend(col, sp); } else pop.appendChild(col);
      }
      // SU izle, Gölge, Keskin, Güneş tonları ve Mesafe tonu Güneş şeridindeki Gölge listesine taşındı (Özcan 03.12).
      let renkSecici = null;
      // Gökyüzü: HDRI'nin altında dosya seç, Renk'in altında renk kutusu (Ortam'daki alanlar buraya taşınır).
      if (popDef.key === 'sky') {
        const ek = (k, el) => { const gw = pop.querySelector(`.pi[data-v="${k}"] > .gw`); if (!gw || !el) return; const d = document.createElement('label'); d.className = 'gk-ek'; d.appendChild(el); gw.appendChild(d); };
        // HDRI'nin üstünde "Dosya aç" (klasör) düğmesi (Özcan 02.12); seçilen dosya Lens kütüphanesine kopyalanır.
        const hp = pop.querySelector('.pi[data-v="hdri"]'), f = $('e-hdri-l');
        if (hp && f) {
          f.classList.remove('file'); f.className = 'pi ust hdri-ac'; f.title = 'Dosya aç'; f.setAttribute('aria-label', 'Dosya aç');
          f.insertAdjacentHTML('afterbegin', '<svg class="i"><use href="#i-klasor"/></svg>');
          f.addEventListener('click', (e) => { if (hdriPick()) e.preventDefault(); });
          hp.appendChild(f);
        }
        // Düz renk: Renk düğmesi seçili renkle dolu, basınca palet yukarı açılır (Özcan 03.12).
        const rp = pop.querySelector('.pi[data-v="renk"]'), ci = $('e-color');
        if (rp && ci) { renkSecici = renkPop(rp.querySelector('button'), ci, pop); env.onChange(() => renkSecici.izle()); }
      }
      const show = (on) => {
        if (on) for (const f of popShows) if (f !== show) f(false);
        // Hava menüsü/kol saati açılınca sağ alttaki panel kapanır (göstergeler Ortam başlığına binmesin).
        pop.classList.toggle('hidden', !on); b.classList.toggle('on', on);
        if (!on) { renkSecici?.kapat(); return; }
        mark(); tip.style.display = 'none';
        yer();
      };
      // Seçenek satırı düğmeyle aynı hizada; gösterge altına uzar. Gösterge pencereden taşarsa şerit taşan kadar
      // yukarı kayar (Testçi 03.12: Arka Plan gök ışığı göstergesi 32-51 px taşıyordu).
      const yer = () => {
        const q = b.getBoundingClientRect(), row = pop.querySelector('button').getBoundingClientRect(), p0 = pop.getBoundingClientRect();
        pop.style.right = sutunSolu();
        let top = q.top + q.height / 2 - (row.top - p0.top) - row.height / 2;
        pop.style.top = `${top}px`;
        const p1 = pop.getBoundingClientRect();
        const alt = Math.max(p1.bottom, ...[...pop.querySelectorAll('.gw')].filter((x) => getComputedStyle(x).display !== 'none').map((x) => x.getBoundingClientRect().bottom));
        const tas = alt - (innerHeight - 8);
        if (tas > 0) { top = Math.max(8, top - tas); pop.style.top = `${top}px`; }
      };
      window.addEventListener('resize', () => { if (!pop.classList.contains('hidden')) yer(); }); // menü düğmesinden kopmasın (Testçi 03.12)
      pop.addEventListener('click', () => requestAnimationFrame(() => { if (!pop.classList.contains('hidden')) yer(); })); // gösterge açılınca yeniden sığdır
      popShows.push(show);
      b.addEventListener('click', () => show(pop.classList.contains('hidden')));
      b.addEventListener('mouseenter', () => { if (pop.classList.contains('hidden')) showTip(b); });
      b.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
      canvas.addEventListener('pointerdown', () => show(false));
      env.onChange(() => { if (!pop.classList.contains('hidden')) mark(); });
      // Sütundaki düğme de değişiklik varsa renkli, varsayılanda renksiz (Arka Plan, Özcan 03.12 23:58).
      if (popDef.varsayilanMi) { const d = () => b.classList.toggle('degisti', !popDef.varsayilanMi()); env.onChange(d); d(); }
      box.appendChild(b);
      continue;
    }
    if (r[2] === 'goruntu') { // Görüntü: üç kip + Renkler, hava menüsü dilinde (Özcan 02.12 "şimdilik üç kip").
      const b = document.createElement('button');
      b.className = 'rb goruntu'; b.setAttribute('aria-label', r[0]);
      b.innerHTML = `<svg class="i"><use href="#i-${r[1]}"/></svg>`;
      const pop = $('goruntu-pop');
      const item2 = (k, label, icon, onClick) => {
        const c = document.createElement('div'); c.className = 'pi'; c.dataset.v = k;
        c.innerHTML = `<button title="${label}" aria-label="${label}"><svg class="i"><use href="#${icon}"/></svg></button>`;
        c.querySelector('button').addEventListener('click', onClick); pop.appendChild(c); return c;
      };
      // Sıra (Özcan 04.12 11:47): en solda Varsayılan (üstünde Yükle, altında Kaydet), sonra tek Renk düğmesi (altında
      // SketchUp ve Sinematik), sonra Keskin, Dengeli, Hızlı (Hızlı en sağda).
      const oa = item2('oa-varsayilan', 'Varsayılan', 'i-oa-ev', (e) => { e.stopPropagation(); onAyar.varsayilan(); });
      delete oa.dataset.v; // seçim işareti almaz
      onAyar.btnVars = oa;
      const sub = (ust, cls, label, icon, fn) => {
        const c = document.createElement('div'); c.className = `pi ${cls}`;
        c.innerHTML = `<button title="${label}" aria-label="${label}"><svg class="i"><use href="#${icon}"/></svg></button>`;
        c.querySelector('button').addEventListener('click', (ev) => { ev.stopPropagation(); fn(); });
        ust.appendChild(c); return c;
      };
      onAyar.btnYukle = sub(oa, 'ust oa-yukle', 'Yükle', 'i-oa-yukle', () => onAyar.yukle());
      onAyar.btnYukle.querySelector('button').addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); onAyar.klasorSec(); });
      onAyar.btnKaydet = sub(oa, 'alt oa-kaydet', 'Kaydet', 'i-oa-kaydet', () => onAyar.kaydet());
      pop.appendChild(Object.assign(document.createElement('div'), { className: 'psep' }));
      // Ton (Özcan 04.12 12:13, Arka Plan > Renk ile karışmasın): tek düğme; basınca SketchUp ↔ Sinematik, altındaki iki düğme doğrudan seçer.
      const renk = item2('renk', 'Ton', 'i-ton', () => { renkler.set(renkler.v === 'sketchup' ? 'sinema' : 'sketchup'); goruntuMark(); });
      delete renk.dataset.v; renk.classList.add('renk');
      const renkSec = [['sketchup', 'alt', 'Ton: SketchUp gibi', 'i-h-sketchup'], ['sinema', 'alt alt2', 'Ton: Sinematik', 'i-klaket']]
        .map(([k, cls, label, icon]) => [k, sub(renk, `${cls} r-${k}`, label, icon, () => { renkler.set(k); goruntuMark(); })]);
      pop.appendChild(Object.assign(document.createElement('div'), { className: 'psep' }));
      for (const k of ['keskin', 'dengeli', 'hizli']) if (KIPS[k]) item2(k, KIPS[k].label, `i-k-${k}`, () => { setKip(k); goruntuMark(); });
      onAyar.yenile();
      goruntuMark = () => {
        const tone = renkler.v;
        const isaret = (c, on) => { c.classList.toggle('on', on); c.querySelector('button').classList.toggle('on', on); };
        for (const c of pop.children) {
          if (!c.dataset.v) continue;
          // Varsayılan (Dengeli, SketchUp gibi) seçili görünmez; yalnız değişen renkli (Özcan 04.12 05:38 "görüntü seçilmeyecek").
          isaret(c, c.dataset.v === kip && kip !== 'dengeli');
        }
        isaret(renk, tone !== 'sketchup');
        for (const [k, c] of renkSec) isaret(c, k === tone && tone !== 'sketchup');
      };
      goruntuMark();
      const show = (on) => {
        if (on) for (const f of popShows) if (f !== show) f(false);
        pop.classList.toggle('hidden', !on); b.classList.toggle('on', on);
        if (!on) return;
        tip.style.display = 'none';
        yer();
      };
      const yer = () => { const q = b.getBoundingClientRect(), p0 = pop.getBoundingClientRect();
        pop.style.right = sutunSolu(); pop.style.top = `${q.top + q.height / 2 - p0.height / 2}px`; };
      window.addEventListener('resize', () => { if (!pop.classList.contains('hidden')) yer(); }); // menü düğmesinden kopmasın (Testçi 03.12)
      popShows.push(show);
      b.addEventListener('click', () => show(pop.classList.contains('hidden')));
      b.addEventListener('mouseenter', () => { if (pop.classList.contains('hidden')) showTip(b); });
      b.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
      canvas.addEventListener('pointerdown', () => show(false));
      box.appendChild(b);
      continue;
    }
    let kenarIsaretle = () => {};
    if (r[2] === 'ayarlar') { // Ayarlar çarkı (Özcan 03.12 "Çizgi Zemin Fare burdan açılsın"): solunda şerit, sağdan sola Fare, Zemin, Çizgi.
      const g = document.createElement('button');
      g.className = 'rb ayar'; g.setAttribute('aria-label', r[0]);
      g.innerHTML = `<svg class="i"><use href="#i-${r[1]}"/></svg>`;
      const serit = $('ayar-pop');
      // Toplama (Özcan 06.12 01:32): çarka çift tık Kütüphane, Sahne, Zaman grubu (sağ sütunun dört düğmesi tek düğme)
      // ve Görsel / Video'yu şeride, temanın soluna toplar (temadan sola: Video, Zaman, Sahne, Kütüphane); ekran açılır.
      // Şeritte her birine tıklayınca o tek başına kendi yerine döner. Açılışta hepsi yerinde (toplama saklanmaz).
      const TOPLA = [
        { k: 'kutup', ad: 'Kütüphane', ikon: 'i-k-kutuphane', el: () => $('b-kutup'), kapat: () => { if (kutupRef?.acik) kutupRef.ac(false); } },
        { k: 'sahne', ad: 'Sahne', ikon: 'i-klaket', el: () => $('dock'), kapat: () => { if (!$('dock-body').classList.contains('hidden')) setDock(false); } },
        { k: 'zaman', ad: 'Zaman', ikon: 'i-r-gunes', el: () => $('rail'), kapat: () => { for (const f of popShows) if (f !== seritShow) f(false); } },
        { k: 'gorsel', ad: 'Görsel / Video', ikon: 'i-foto', el: () => $('b-gorsel'), kapat: () => {} },
      ];
      const seritYeri = () => { if (serit.classList.contains('hidden')) return; const q = g.getBoundingClientRect(); serit.style.right = sutunSolu(); serit.style.top = `${q.top + q.height / 2 - serit.offsetHeight / 2}px`; };
      // Kayarak gidiş/dönüş (Özcan 06.12 01:34 "evet"; 02:25 "biraz daha yavaş" 260 → 420 ms): düğmenin kabı gibi hafif bir hayalet yerinden hedefe kayar;
      // yalnız transform ve opaklık (çizime yük yok), bitince silinir.
      const ucus = (a, b, ikon, bitti) => {
        if (!a.width || !b.width || !document.body.animate) { bitti(); return; }
        const gh = document.createElement('div'); gh.className = 'topla-hayalet';
        gh.style.cssText = `left:${a.left}px;top:${a.top}px;width:${a.width}px;height:${a.height}px`;
        gh.innerHTML = `<svg class="i"><use href="#${ikon}"/></svg>`;
        document.body.appendChild(gh);
        const an = gh.animate([{ transform: 'none' }, { transform: `translate(${b.left - a.left}px, ${b.top - a.top}px) scale(${b.width / a.width}, ${b.height / a.height})` }], { duration: 420, easing: 'cubic-bezier(.25,.6,.25,1)' });
        const son = () => { gh.remove(); bitti(); }; an.onfinish = son; an.oncancel = son;
      };
      const kaynakEl = (t) => (t.k === 'sahne' ? $('b-sahne') : t.el()); // Sahne kapalıyken yalnız düğmesi görünür
      for (const t of TOPLA) {
        const x = document.createElement('button'); x.className = `topla ${t.k}`; x.hidden = true; x.title = t.ad; x.setAttribute('aria-label', t.ad);
        x.innerHTML = `<svg class="i"><use href="#${t.ikon}"/></svg>`;
        x.addEventListener('click', () => {
          const a = x.getBoundingClientRect();
          t.el().classList.remove('toplandi');
          const e = kaynakEl(t); e.style.visibility = 'hidden';
          x.hidden = true; tip.style.display = 'none'; seritYeri();
          ucus(a, e.getBoundingClientRect(), t.ikon, () => { e.style.visibility = ''; });
        });
        t.btn = x; serit.appendChild(x);
      }
      const topla = () => {
        const yeni = TOPLA.filter((t) => !t.el().classList.contains('toplandi'));
        if (!yeni.length) return;
        for (const t of yeni) t.kapat();
        const kaynak = yeni.map((t) => kaynakEl(t).getBoundingClientRect());
        for (const t of yeni) { t.el().classList.add('toplandi'); t.btn.hidden = false; t.btn.style.visibility = 'hidden'; }
        seritShow(true); // şerit açılır, düğmeler yerine kayarak iner
        yeni.forEach((t, i) => ucus(kaynak[i], t.btn.getBoundingClientRect(), t.ikon, () => { t.btn.style.visibility = ''; }));
      };
      serit.appendChild(themeBtn);
      // Kenarlık (Özcan 03.12 12:58): kapların kenar çizgisi var/yok; bastıkça değişir, tercih saklanır. Varsayılan: var.
      { const x = document.createElement('button'); x.className = 'kenar'; x.title = 'Kenar'; x.setAttribute('aria-label', 'Kenar'); // ad "Kenar" (Özcan 05.12 23:55)
        x.innerHTML = '<svg class="i"><use href="#i-r-kenar"/></svg>';
        const isaret = () => { const on = document.documentElement.dataset.kenar !== 'yok'; x.classList.toggle('on', renkliMi(x, on)); x.setAttribute('aria-pressed', String(on)); };
        kenarIsaretle = isaret;
        x.addEventListener('click', () => {
          const yok = document.documentElement.dataset.kenar !== 'yok';
          if (yok) document.documentElement.dataset.kenar = 'yok'; else delete document.documentElement.dataset.kenar;
          try { localStorage.setItem('lens.kenar', yok ? 'yok' : 'var'); } catch (e) { /* yok say */ }
          isaret();
        });
        isaret(); serit.appendChild(x); }
      for (const [l, ic] of [['Çizgiler', 'cizgi'], ['Zemin', 'zemin']]) {
        const it = item(l); if (!it) continue;
        const x = document.createElement('button'); x.title = l; x.setAttribute('aria-label', l);
        x.innerHTML = `<svg class="i"><use href="#i-r-${ic}"/></svg>`;
        x.addEventListener('click', () => { it.set(!it.get()); groups.refresh(); });
        serit.appendChild(x); railBtns.push([x, it]);
      }
      // Fare: hava menüsü dilinde fare ikonları (Özcan 02.12 öneriyi onayladı).
      const b = document.createElement('button');
      b.className = 'fare'; b.title = 'Fare'; b.setAttribute('aria-label', 'Fare');
      b.innerHTML = '<svg class="i"><use href="#i-fare"/></svg>';
      serit.appendChild(b);
      // Boyut düğmesi Fare'nin sağında, çarka en yakın; içinde düzenin sayısı (Özcan 03.12).
      const boyutB = document.createElement('button');
      boyutB.className = 'boyut'; boyutB.title = 'Arayüz boyu'; boyutB.setAttribute('aria-label', 'Arayüz boyu');
      serit.appendChild(boyutB);
      const pop = $('fare-pop');
      // Özcan 02.12, tasarım A (yalnız ikon): dört fare (yan tuş, sol, tekerlek, sağ); atanan işlev ipucunda ve listede.
      // Fareye tıklayınca altında işlev listesi açılır; sağ tık varsayılana döner. Tekerleği çevirmek hep yakınlaştırır.
      // Boş öğesi listede yok (Özcan 02.12 "bu çizgi olmasın"): seçili işleve yeniden basınca tuş boşalır.
      const ISLEV = [['dondur', 'Orbit'], ['kaydir', 'Pan'], ['zoom', 'Zoom'], ['bak', 'Etrafa bak'], ['gunes', 'Güneş'], ['sahne', 'Sahne']];
      const ADI = { ...Object.fromEntries(ISLEV), yok: 'Boş' };
      const TUS = [['yan', 'Yan tuş'], ['sol', 'Sol tuş'], ['orta', 'Tekerlek'], ['sag', 'Sağ tuş']]; // yan tuş en solda (Özcan 02.12)
      const VARS = 'Fare ayarı varsayılana döndü: tekerlek Orbit, sağ tuş Pan, yan tuş Sahne.';
      const list = document.createElement('div'); list.className = 'fl hidden'; list.setAttribute('role', 'menu');
      let secili = null;
      const listeyiKapat = () => { secili = null; list.classList.add('hidden'); for (const c of pop.querySelectorAll('.fi')) c.classList.remove('secili'); };
      for (const [k, l] of TUS) {
        const c = document.createElement('div'); c.className = 'fi'; c.dataset.btn = k;
        c.innerHTML = `<button title="${l}" aria-label="${l}"><svg class="i"><use href="#i-fare-${k}"/></svg></button><button class="fb" aria-label="${l} işlevi"><svg class="i"><use href=""/></svg></button>`;
        // Farenin içindeki küçük ikon yerine altında ayrı işlev düğmesi (Özcan 02.12 "altlarda işlev gösterim butonları olsun").
        const ac = () => {
          if (secili === k) { listeyiKapat(); return; }
          listeyiKapat(); secili = k; c.classList.add('secili'); fareRender();
          list.classList.remove('hidden'); list.classList.add('yukari'); // fareye basınca liste üstte açılır (Özcan 02.12)
          list.style.left = `${c.offsetLeft + (c.offsetWidth - list.offsetWidth) / 2}px`;
        };
        c.querySelector('button').addEventListener('click', ac);
        c.querySelector('.fb').addEventListener('click', () => { if (!c.querySelector('.fb').dataset.surukledi) ac(); });
        c.querySelector('button').addEventListener('contextmenu', (e) => { e.preventDefault(); listeyiKapat(); nav.setMouse(MOUSE_DEFAULTS); renderMouse(); flash(VARS); });
        c.querySelector('button').addEventListener('dblclick', () => { listeyiKapat(); nav.setMouse(MOUSE_DEFAULTS); renderMouse(); flash(VARS); });
        // Atanmış işlevi basılı tutup sağa/sola sürükleyince bırakılan fare tuşuna geçer; o tuşun işlevi buraya gelir
        // (takas; Özcan 05.12 23:08 "basılı tutulunca sağa sola verilebilsin"). Kısa tık eskisi gibi listeyi açar.
        { const fb = c.querySelector('.fb'); let surukle = null;
          fb.addEventListener('pointerdown', (e) => {
            if (e.button !== 0 || nav.mouse[k] === 'yok') return;
            surukle = { x: e.clientX, id: e.pointerId, oldu: false, hedef: null };
          });
          fb.addEventListener('pointermove', (e) => {
            if (!surukle || e.pointerId !== surukle.id) return;
            const dx = e.clientX - surukle.x;
            if (!surukle.oldu && Math.abs(dx) < 6) return;
            if (!surukle.oldu) { surukle.oldu = true; fb.setPointerCapture(e.pointerId); fb.classList.add('tasiniyor'); listeyiKapat(); }
            fb.style.transform = `translateX(${dx}px)`;
            surukle.hedef = null;
            for (const d of pop.querySelectorAll('.fi')) {
              const q = d.getBoundingClientRect(), ust = d !== c && e.clientX >= q.left && e.clientX <= q.right;
              d.classList.toggle('hedef', ust);
              if (ust) surukle.hedef = d.dataset.btn;
            }
          });
          const bitir = (e) => {
            if (!surukle || e.pointerId !== surukle.id) return;
            const { oldu, hedef } = surukle; surukle = null;
            fb.classList.remove('tasiniyor'); fb.style.transform = '';
            for (const d of pop.querySelectorAll('.fi')) d.classList.remove('hedef');
            if (!oldu) return;
            fb.dataset.surukledi = '1'; setTimeout(() => { delete fb.dataset.surukledi; }, 0); // ardından gelen tık listeyi açmasın
            if (!hedef || e.type === 'pointercancel') return;
            const m = { ...nav.mouse }; [m[k], m[hedef]] = [m[hedef], m[k]];
            nav.setMouse(m); renderMouse();
            const ad = (x) => TUS.find((t) => t[0] === x)[1];
            flash(m[k] === 'yok' ? `${ADI[m[hedef]]} → ${ad(hedef)}` : `${ADI[m[hedef]]} → ${ad(hedef)}, ${ADI[m[k]]} → ${ad(k)}`);
          };
          fb.addEventListener('pointerup', bitir);
          fb.addEventListener('pointercancel', bitir); }
        pop.appendChild(c);
      }
      for (const [v, l] of ISLEV) {
        const it = document.createElement('button'); it.dataset.v = v; it.setAttribute('role', 'menuitem');
        it.innerHTML = `<svg class="i"><use href="#i-f-${v}"/></svg>`; it.title = l; it.setAttribute('aria-label', l);
        // Bir işlev tek tuşta (Özcan 03.12 13:02): başka tuşa verilince eski tuş boşalır.
        it.addEventListener('click', () => {
          if (!secili) return;
          const m = { ...nav.mouse };
          if (m[secili] === v) m[secili] = 'yok';
          else {
            const eski = Object.keys(m).filter((k) => k !== secili && m[k] === v);
            for (const k of eski) m[k] = 'yok';
            m[secili] = v;
            if (eski.length) flash(`${l} → ${TUS.find((x) => x[0] === secili)[1]}. ${eski.map((k) => TUS.find((x) => x[0] === k)[1]).join(', ')} boşaldı.`);
          }
          nav.setMouse(m); listeyiKapat(); renderMouse();
        });
        list.appendChild(it);
      }
      pop.appendChild(list);
      fareRender = () => {
        const m = nav.mouse;
        for (const c of pop.querySelectorAll('.fi')) {
          const v = m[c.dataset.btn], l = TUS.find((x) => x[0] === c.dataset.btn)[1];
          const bt = c.querySelector('button'); bt.title = `${l}: ${ADI[v]}`; bt.dataset.v = v;
          const fb = c.querySelector('.fb'); fb.title = ADI[v]; fb.classList.toggle('bos', v === 'yok'); fb.classList.toggle('on', v !== 'yok'); fb.querySelector('use').setAttribute('href', v === 'yok' ? '' : `#i-f-${v}`);
        }
        // Liste yalnız boşta kalan işlevleri gösterir (Özcan 05.12 23:08 "seçilmiş işlev açılır listede olmasın");
        // atanmış işlev tuşlar arasında sürüklenerek taşınır. Düğmenin kendi sütununda yukarı açılır (Özcan 03.12 13:03).
        const atanmis = new Set(Object.values(m));
        for (const it of list.children) { it.classList.remove('on'); it.hidden = atanmis.has(it.dataset.v); }
        list.classList.toggle('bos', ![...list.children].some((it) => !it.hidden));
      };
      fareRender();
      // Fare menüsü şeridin üstünde, bir arayla, sağ kenarları hizalı; şerit açık kalır (Özcan 03.12).
      const show = (on) => {
        pop.classList.toggle('hidden', !on); b.classList.toggle('on', on);
        if (!on) { listeyiKapat(); return; }
        const s = serit.getBoundingClientRect();
        pop.style.right = `${innerWidth - s.right}px`;
        pop.style.top = '0px';
        const p = pop.getBoundingClientRect(), alt = Math.max(p.bottom, ...[...pop.querySelectorAll('.fb')].map((x) => x.getBoundingClientRect().bottom));
        pop.style.top = `${s.top - ara() - (alt - p.bottom) - p.height / 2}px`; // pop translateY(-50%) ile ortalanır
      };
      b.addEventListener('click', () => show(pop.classList.contains('hidden')));
      // Çift tık: fare atamaları varsayılana döner (Özcan 05.12 23:08).
      const fareVarsayilan = () => { listeyiKapat(); nav.setMouse(MOUSE_DEFAULTS); renderMouse(); flash(VARS); };
      b.addEventListener('dblclick', fareVarsayilan);
      // Şerit açıkken çark seçili; dışarı tıklayınca ya da çarka yeniden basınca şerit ve fare menüsü birlikte kapanır.
      const seritShow = (on) => {
        if (on) for (const f of popShows) if (f !== seritShow) f(false);
        serit.classList.toggle('hidden', !on); g.classList.toggle('on', on);
        if (!on) { show(false); return; }
        tip.style.display = 'none';
        const q = g.getBoundingClientRect();
        serit.style.right = sutunSolu(); serit.style.top = `${q.top + q.height / 2 - serit.offsetHeight / 2}px`;
      };
      popShows.push(seritShow);
      // Pencere boyutlanınca şerit ve fare menüsü çarkın yanında kalır (Testçi 03.12).
      window.addEventListener('resize', () => {
        if (serit.classList.contains('hidden')) return;
        const q = g.getBoundingClientRect();
        serit.style.right = sutunSolu(); serit.style.top = `${q.top + q.height / 2 - serit.offsetHeight / 2}px`;
        if (!pop.classList.contains('hidden')) show(true);
      });
      g.addEventListener('click', () => seritShow(serit.classList.contains('hidden')));
      // Çift tık: ekranı açmak için düğmeler şeride toplanır (Özcan 06.12 01:32).
      g.addEventListener('dblclick', topla);
      // Sağ tık: Ayarlar varsayılana döner: tema Koyu, kenar var, boy 50, çizgiler kapalı, zemin açık, fare varsayılan
      // (Özcan 05.12 23:08 çift tıktı; 06.12 01:34 "evet çarka sağ tık").
      g.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        for (const t of TOPLA) if (!t.btn.hidden) t.btn.click(); // varsayılan = hepsi yerinde (Testçi 06.12)
        setTheme('koyu');
        delete document.documentElement.dataset.kenar; try { localStorage.setItem('lens.kenar', 'var'); } catch (e) { /* yok say */ }
        if (arayuzBoyu.v !== '50') arayuzBoyu.ayarla('50', true);
        const cz = item('Çizgiler'), zm = item('Zemin');
        if (cz && cz.get()) cz.set(false);
        if (zm && !zm.get()) zm.set(true);
        listeyiKapat(); nav.setMouse(MOUSE_DEFAULTS); renderMouse();
        groups.refresh(); kenarIsaretle();
        flash('Ayarlar varsayılana döndü.');
      });
      g.addEventListener('mouseenter', () => { if (serit.classList.contains('hidden')) showTip(g); });
      g.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
      canvas.addEventListener('pointerdown', () => seritShow(false));
      boyutB.innerHTML = '<svg class="i"><use href="#i-r-cerceve"/></svg><span></span>';
      boyutB.lastChild.textContent = arayuzBoyu.v;
      boyutB.addEventListener('click', () => arayuzBoyu.ayarla(BOYUTLAR[(BOYUTLAR.indexOf(arayuzBoyu.v) + 1) % BOYUTLAR.length], true));
      // Yeni ölçüde açık menülerin yeri yeniden hesaplanır.
      arayuzBoyu.degisti = () => {
        boyutB.lastChild.textContent = arayuzBoyu.v;
        if (serit.classList.contains('hidden')) return;
        const fareAcik = !pop.classList.contains('hidden');
        seritShow(true); if (fareAcik) show(true);
      };
      box.appendChild(g);
      continue;
    }
    const it = item(r[0]);
    if (!it) continue;
    const b = document.createElement('button');
    b.className = 'rb'; b.setAttribute('aria-label', r[0]);
    b.innerHTML = `<svg class="i"><use href="#i-r-${r[1]}"/></svg>`;
    b.addEventListener('click', () => { it.set(!it.get()); groups.refresh(); });
    b.addEventListener('mouseenter', () => ipucuGoster(b, r[0]));
    b.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
    box.appendChild(b);
    railBtns.push([b, it]);
  }
  // Basınca ipucu hemen kaybolur; menü açıkken o düğmede çıkmaz, fare çıkıp yeniden gelince normal (Özcan 03.12).
  for (const x of document.querySelectorAll('#rail .rb, #rail-alt .rb')) x.addEventListener('click', () => { tip.style.display = 'none'; });
}
function railRefresh() { for (const [b, it] of railBtns) { const on = !!it.get(); b.classList.toggle('on', renkliMi(b, on)); b.setAttribute('aria-pressed', on ? 'true' : 'false'); } }
{ const r0 = groups.refresh; groups.refresh = () => { r0(); railRefresh(); degistiGuncelle(); }; }
// Değişti işareti (Özcan 04.12 "turuncu olmasını niye istedim burda ayar yapılmış diye görebileyim"):
// menüsünde varsayılandan farklı bir ayar varsa sütun düğmesi menü kapalıyken de turuncu kalır.
// Arka Plan kendi kuralıyla (popDef.varsayilanMi) işaretlenir.
// Açılış durumu (Özcan 04.12 06:01 "ayarlar ve güneş renkli kalmış"): modelin kuzeyi ve kişisel arayüz tercihleri
// (kenarlık, boy, çizgi, zemin, fare) açılışta nasılsa o "değişmemiş" sayılır; turuncu yalnız sonradan değişince.
const ACILIS = { north: 0, ayar: null };
const ayarDurumu = () => {
  const g = (l) => groups.groups.flatMap((x) => x.items).find((x) => x.label === l)?.get();
  return JSON.stringify([document.documentElement.dataset.t || 'koyu', document.documentElement.dataset.kenar === 'yok', document.documentElement.dataset.boy || '', !!g('Çizgiler'), g('Zemin') !== false, Object.entries(nav.mouse).sort()]);
};
// Ayarlar çarkı fabrika ayarına göre renklenir (Özcan 06.12 00:39 "default 50 ise 50 tıklanınca ayarlar çarkı renksiz olsun"):
// Koyu, kenar var, boy 50, çizgiler kapalı, zemin açık, fare varsayılan. Açılıştaki kişisel tercih değişti sayılır.
const AYAR_FABRIKA = () => JSON.stringify(['koyu', false, '', false, true, Object.entries(MOUSE_DEFAULTS).sort()]);
function acilisKaydet() { ACILIS.north = env.settings.north || 0; ACILIS.ayar = ayarDurumu(); degistiGuncelle(); }
const DEGISTI = {
  saat: () => {
    const s = env.settings, d = DEFAULTS, g = (l) => groups.groups.flatMap((x) => x.items).find((x) => x.label === l);
    return s.zaman !== d.zaman || !!s.follow || s.city !== d.city || s.month !== d.month || s.day !== d.day
      || Math.abs((s.north || 0) - ACILIS.north) > 0.5 || ['Gölgeler', 'Keskin gölgeler', 'Güneş tonları', 'Mesafe tonu'].some((l) => !!g(l)?.get() !== OA_GRUP[l]);
  },
  hava: () => { const s = env.settings, d = DEFAULTS; return !!s.hava || Math.abs(s.exposure - d.exposure) > 0.01 || Math.abs(s.wet - d.wet) > 0.005 || Math.abs(s.wind - d.wind) > 0.005 || Math.abs((s.birikme || 0) - d.birikme) > 0.005; },
  goruntu: () => kip !== 'dengeli' || renkler.v !== 'sketchup',
  ayar: () => ayarDurumu() !== AYAR_FABRIKA() || !!document.querySelector('.toplandi'), // toplanmış düğme varken de renkli
};
function degistiGuncelle() {
  for (const [k, f] of Object.entries(DEGISTI)) { const b = document.querySelector(`#rail .rb.${k}, #rail-alt .rb.${k}`); if (b) b.classList.toggle('degisti', !!f()); }
}
env.onChange(degistiGuncelle);
for (const t of ['click', 'dblclick', 'contextmenu', 'change']) document.addEventListener(t, () => requestAnimationFrame(degistiGuncelle), true);

railRefresh(); degistiGuncelle();
queueMicrotask(acilisKaydet);
if (panel.compass) panel.setCompass(false); // büyük pusula yalnız Güneş şeridinde Pusula seçiliyken
// Ortam ayarı SketchUp'a gönderilir; Lens onu bellekte tutar ve model kaydedilirken
// .skp'ye yazar (Geri Al listesine adım eklemez).
// Açılış ayarı: varsayılan görüntü (Görüntü kipi, Renkler, ortam, gölge düğmeleri); bkz. onAyar.
let ortamGeldi = false;
function acilisAyari() { onAyar.uygula(onAyar.acilisVarsayilani()); }
// Kaydedilen görüntü (1.3.2, Özcan 09.12 21:51 "model kaydedilirse varsayılan görüntü ile başlamasın kaydedilenle
// başlasın"): kip, renkler, ortam (saat, hava, gökyüzü, pozlama), gölge düğmeleri, il ve tarih. SketchUp bellekte
// tutar, model kaydedilirken .skp'ye yazar. Kaydedilmemiş modelde açılış fabrika görüntüsü.
let kayitliGorunum = null;
const KONUM_ALANLARI = ['month', 'day', 'city', 'lat', 'lon', 'tz'];
function gorunumTopla() {
  const a = onAyar.topla();
  a.konum = {};
  for (const k of KONUM_ALANLARI) if (env.settings[k] !== undefined) a.konum[k] = env.settings[k];
  return a;
}
function kayitliGorunumuUygula(a) {
  onAyar.uygula(a);
  const k = {};
  for (const x of KONUM_ALANLARI) if (a.konum?.[x] !== undefined) k[x] = a.konum[x];
  if (Object.keys(k).length) env.set(k);
}
let sonGorunum = '';
let gorunumZaman = 0;
function gorunumBak() {
  if (!ortamGeldi) return; // açılış uygulanmadan gönderilmez
  clearTimeout(gorunumZaman);
  gorunumZaman = setTimeout(() => {
    const a = gorunumTopla();
    const j = JSON.stringify(a);
    if (j === sonGorunum) return;
    sonGorunum = j;
    send({ t: 'gorunum', ayar: a });
  }, 800);
}
env.onChange(gorunumBak);
for (const t of ['click', 'change', 'pointerup']) document.addEventListener(t, gorunumBak, true);
queueMicrotask(() => { acilisAyari(); clearTimeout(saveTimer); }); // modül sonuna kadar beklenir (kip ayarı FPS yazısını da günceller); açılış ayarı SketchUp'a gönderilmez
let saveTimer = 0;
env.onChange((settings, meta) => {
  if (meta?.fromSketchUp) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    send({ t: 'env', env: settings });
  }, 800);
});

// ---------------------------------------------------------------------------
// Bağlantı
// ---------------------------------------------------------------------------

let ws = null;

let oturum; // eklentinin model oturumu (hello)
function send(obj) {
  if (oturum !== undefined && (obj.t === 'env' || obj.t === 'lscenes' || obj.t === 'gorunum')) obj = { ...obj, oturum };
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

// Kütüphane (v1.0): sol üst düğme, şerit ve paneller.
// Kütüphane açılınca sağdaki menüler ve Sahne paneli kapanır (Özcan 06.12 01:08 "kütüphane açılınca sahne").
// Malzeme paneli (v1 Adım 2) görüntüleyiciden şunları alır: modeldeki malzemeler, anında önizleme, tıklamanın ışını.
const isinci = new THREE.Raycaster();
const malzemeApi = {
  liste: () => [...matMesaj.values()].map((mm) => {
    const m = materials.get(mm.id), u = m?.userData || {};
    return { id: mm.id, ad: mm.name || '', renk: mm.c || [200, 200, 200], tex: !!mm.tex, lib: mm.lib || null, kaplama: !!mm.kaplama, url: u.dokuUrl || null, tw: u.tw || 0, r: u.r, r0: u.r0 };
  }),
  katalog: () => kutupKatalog,
  /** Geometride gerçekten kullanılan malzeme kimlikleri (yüzler ve örnekler). Modelde duran ama hiçbir yerde
   *  kullanılmayan malzeme (silinmiş nesnenin parçaları, denemeden kalan boya) sayılmaz. */
  kullanilan() {
    const s = new Set();
    for (const d of defs.values()) {
      for (const p of d.meshes) if (p.mat) s.add(p.mat);
      for (const c of d.children || []) if (c.mat) s.add(c.mat);
    }
    return s;
  },
  /** Lens'te kaplanmış cephe desenleri (SketchUp'a gönderirken desen resmi buradan çizilir). */
  kaplamalar: () => [...matMesaj.values()].filter((mm) => mm.kaplama && mm.uret).map((mm) => ({ id: mm.id, uret: mm.uret })),
  yol: yolKodla,
  onizle(id, { r, olcek } = {}) {
    const m = materials.get(id);
    if (!m) return;
    const u = m.userData;
    if (r != null) { u.r = r; puruzUygula(m); }
    if (olcek && u.tw) {
      u.th = u.th ? u.th * (olcek / u.tw) : olcek; u.tw = olcek;
      u.rx = 1 / u.tw; u.ry = 1 / u.th;
      for (const y of DOKU_YUVALARI) if (m[y]) m[y].repeat.set(u.rx, u.ry);
    }
  },
  isin(x, y) {
    const r = canvas.getBoundingClientRect();
    isinci.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
    const o = isinci.ray.origin, d = isinci.ray.direction;
    return { o: [o.x, o.y, o.z].map((v) => +v.toFixed(5)), d: [d.x, d.y, d.z].map((v) => +v.toFixed(6)) };
  },
};
// Nesne yerleştirme (v1 Adım 3): hayalet imlecin altındaki yüzeye oturur (ekran kartıyla tek piksel; boşlukta z=0 düzlemi).
const zeminDuzlemi = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
function yerNoktasi(cx, cy) {
  const r = canvas.getBoundingClientRect();
  let p = gpuPick(cx, cy, r);
  if (p === undefined) p = nav.pickAt(cx, cy);
  if (p) return p;
  isinci.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), camera);
  return isinci.ray.intersectPlane(zeminDuzlemi, new THREE.Vector3());
}
// SketchUp'a giden yerleştirme isteği yanıtsız kalırsa (eski Ruby yeni isteği tanımaz) bildirim (Testçi 06.12).
let yanitSaati = 0;
function istekGonder(m) {
  // Varsayılan: yalnız Lens'te (1.2.3); "SketchUp'a da uygula" açıkken SketchUp'a bileşen olarak.
  if (m.t === 'nesne_koy' && !kutupRef?.suDa) m = { ...m, lens: true };
  send(m);
  if (m.t !== 'nesne_koy') return;
  clearTimeout(yanitSaati);
  yanitSaati = setTimeout(() => flash('SketchUp yanıt vermedi: SketchUp\'ı kapatıp yeniden açın.', 8000), 4000);
}
const yer = initYerlestirme({ scene, nokta: yerNoktasi, isin: (x, y) => malzemeApi.isin(x, y), send: istekGonder, flash: (t, ms) => flash(t, ms), uret, katalog: () => URETILEN, etiket: $('yer-etiket') });
// Kart resimleri: üretilen nesne küçük bir sahnede bir kez çizilir (kare başına bir tane, takılma olmasın).
const kucuk = { rt: null, sahne: null, kam: null, kuyruk: [], hazir: new Map() };
function nesneResmi(id) {
  if (kucuk.hazir.has(id)) return kucuk.hazir.get(id);
  const p = new Promise((res) => kucuk.kuyruk.push([id, res]));
  kucuk.hazir.set(id, p);
  return p;
}
function kucukResimSirasi() {
  const is = kucuk.kuyruk.shift();
  if (!is) return;
  const [id, res] = is;
  try { res(kucukResimCiz(id)); } catch (e) { res(null); }
}
function kucukResimCiz(id) {
  const g = yer.modelAl(id);
  if (!g) return null;
  const B = 176;
  if (!kucuk.rt) {
    kucuk.rt = new THREE.WebGLRenderTarget(B, B, { samples: 4 });
    kucuk.rt.texture.colorSpace = THREE.SRGBColorSpace;
    kucuk.sahne = new THREE.Scene();
    kucuk.sahne.add(new THREE.HemisphereLight(0xffffff, 0x8a8070, 1.6));
    const gun = new THREE.DirectionalLight(0xffffff, 2.2);
    gun.position.set(-3, -5, 8);
    kucuk.sahne.add(gun);
    kucuk.kam = new THREE.PerspectiveCamera(28, 1, 0.01, 500);
    kucuk.kam.up.set(0, 0, 1);
  }
  const grup = new THREE.Group();
  for (const p of g.parcalar) grup.add(new THREE.Mesh(p.geometry, new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(p.renk[0] / 255, p.renk[1] / 255, p.renk[2] / 255, THREE.SRGBColorSpace), roughness: 0.85, flatShading: true, emissive: p.isik ? 0xfff0d0 : 0x000000, emissiveIntensity: p.isik ? 0.8 : 0 })));
  kucuk.sahne.add(grup);
  const kutu = new THREE.Box3().setFromObject(grup);
  const kure = kutu.getBoundingSphere(new THREE.Sphere());
  const yon = new THREE.Vector3(0.9, -1.6, 0.75).normalize();
  const uzak = kure.radius / Math.sin((kucuk.kam.fov / 2) * Math.PI / 180) * 1.02;
  kucuk.kam.position.copy(kure.center).addScaledVector(yon, uzak);
  kucuk.kam.near = uzak / 50; kucuk.kam.far = uzak * 4;
  kucuk.kam.lookAt(kure.center);
  kucuk.kam.updateProjectionMatrix();
  const eskiHedef = renderer.getRenderTarget(), cc = renderer.getClearColor(new THREE.Color()), ca = renderer.getClearAlpha(), tm = renderer.toneMapping;
  const buf = new Uint8Array(B * B * 4);
  try {
    renderer.setRenderTarget(kucuk.rt);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.clear();
    renderer.render(kucuk.sahne, kucuk.kam);
    renderer.readRenderTargetPixels(kucuk.rt, 0, 0, B, B, buf);
  } finally {
    renderer.setRenderTarget(eskiHedef);
    renderer.setClearColor(cc, ca);
    renderer.toneMapping = tm;
    kucuk.sahne.remove(grup);
    for (const m of grup.children) m.material.dispose();
  }
  const cv = document.createElement('canvas');
  cv.width = cv.height = B;
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(B, B);
  for (let y = 0; y < B; y++) img.data.set(buf.subarray((B - 1 - y) * B * 4, (B - y) * B * 4), y * B * 4);
  ctx.putImageData(img, 0, 0);
  return cv.toDataURL('image/png');
}
// Yalnız Lens'teki nesneler: SketchUp yerlerini saklar, burada çizilir.
const lensNesne = createLensNesneler({ scene, modelAl: yer.modelAl, patchMaterial, isiklar,
  isikBilgisi: (id) => URETILEN.find((o) => o.id === id.split('#')[0])?.isik || null,
  degisti: () => { golgeSurum++; } });
const nesneApi = {
  katalog: () => URETILEN,
  lens: lensNesne,
  /** Silgi: ekrandaki noktanın altındaki yalnız Lens'teki nesnenin satırı. */
  sec(x, y) {
    const r = canvas.getBoundingClientRect();
    isinci.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
    return lensNesne.sec(isinci);
  },
  takimlar: TAKIMLAR,
  yer,
  resim: nesneResmi,
  get pencere() { return env.settings.pencere ?? 0.35; },
  set pencere(v) { env.set({ pencere: v }); },
  geceyeAl() {
    env.applyTime('gece');
    if (env.suShade) flash('Armatür ışıkları SketchUp tonunda yanmaz; Görüntü > Ton > Sinematik ile görünür.', 5000);
  },
};
// Çevre (1.3.0, Özcan 09.12): OpenStreetMap'ten yollar, kaldırımlar, yeşil alanlar ve binalar; yalnız Lens'te
// (SketchUp .skp içinde not olarak saklar). İndirme önce buradan; olmazsa SketchUp indirir (cevre_indir).
// Boyanan çevre binalarının malzemesi (1.3.3): model malzemesi aynen; kütüphane malzemesi ve cephe deseni yalnız
// Lens'te kurulan ayrı malzeme (SketchUp modeline malzeme eklenmez).
const cevreMalz = new Map();
function cevreMalzemeAl(a) {
  const [tur, id] = [a.slice(0, 1), a.slice(2)];
  if (tur === 'm') return materials.get(id) || null;
  if (tur !== 'l' && tur !== 'u') return null;
  let m = cevreMalz.get(a);
  if (!m) {
    m = patchMaterial(new THREE.MeshStandardMaterial({ color: 0xd8d4cc, roughness: 0.8, side: THREE.DoubleSide }));
    m.userData.matId = a;
    cevreMalz.set(a, m);
    cevreMalzKur(m, a);
  }
  return m;
}
function cevreMalzKur(m, a) {
  const [tur, id] = [a.slice(0, 1), a.slice(2)];
  if (tur === 'u') { dokuUygula(m, { id: a, uret: { id } }); return; }
  const oge = kutupKatalog.ogeler.get(id);
  if (!oge) return; // katalog gelince kurulur (kutupKatalogGeldi)
  const o = oge.olcek > 0 ? oge.olcek : /traverten|mermer/i.test(oge.ad || '') ? 1.2 : 1;
  dokuUygula(m, { id: a, lib: id, tex: true, tw: o, th: o });
}
const cevre = createCevre({ scene, patchMaterial, modelKutusu: () => sonKutu, kuzey: () => env.currentSolar().north,
  degisti: () => { golgeSurum++; kutupRef?.cevreCizildi?.(); }, malzemeAl: cevreMalzemeAl,
  aniz: Math.min(8, renderer.capabilities.getMaxAnisotropy()) });
cevreRef = cevre;
{
  let k = null;
  env.onChange(() => { const n = env.currentSolar().north; if (n !== k) { k = n; cevre.kuzeyDegisti(); } });
}
let cevreHam = null;
let cevreKayit = 0;
// Kaydırılan yer kısa beklemeyle yazılır; pencere kapanırken bekleyen kayıt hemen gider (1.3.2).
function cevreYerYaz() { if (!cevreKayit) return; clearTimeout(cevreKayit); cevreKayit = 0; if (cevre.mevcut) send({ t: 'cevre_kaydet', veri: cevre.mevcut }); }
window.addEventListener('pagehide', cevreYerYaz);
window.addEventListener('beforeunload', cevreYerYaz);
const cevreApi = {
  get veri() { return cevre.mevcut; },
  get ozet() { return cevre.ozet; },
  get gizli() { return cevre.gizli; },
  get katmanlar() { return cevre.katmanlar; },
  katman: (k, v) => cevre.katman(k, v),
  /** SketchUp modeline coğrafi konum verilmişse orijinin enlem/boylamı. */
  suKonum() { const s = env.su; return s && s.geo && Number.isFinite(s.lat) && Number.isFinite(s.lon) ? { lat: s.lat, lon: s.lon } : null; },
  async indir(k, r, kaynak) {
    let json;
    try {
      json = await cevreWeb(k.lat, k.lon, r);
    } catch (e) {
      json = await new Promise((tamam, olmadi) => {
        const z = setTimeout(() => { cevreHam = null; olmadi(e); }, 120000);
        cevreHam = (m) => { clearTimeout(z); cevreHam = null; if (m.ok && m.veri) tamam(m.veri); else olmadi(e); };
        send({ t: 'cevre_indir', sorgu: cevreSorgu(k.lat, k.lon, r) });
      });
    }
    const d = cevreCozumle(json, k.lat, k.lon, r);
    const [ox, oy] = kaynak === 'su' ? [0, 0] : cevre.modelOrtasi();
    Object.assign(d, { ox, oy, kaynak, tarih: new Date().toISOString().slice(0, 10) });
    cevre.veri(d);
    send({ t: 'cevre_kaydet', veri: d });
    return d;
  },
  sil() { send({ t: 'cevre_sil' }); },
  /** İnce ayar (Özcan 09.12 "dört yönde ve düşeyde"): sağ/ileri ekrana göre (kameranın yere izdüşümü), metre.
   * Son kaydırmadan 1 sn sonra yeni yer modele yazılır. */
  kaydir(sag, ileri, yukari) {
    const v = cevre.mevcut;
    if (!v) return;
    const e = camera.matrixWorld.elements;
    let rx = e[0], ry = e[1];
    const l = Math.hypot(rx, ry);
    if (l < 1e-6) { rx = 1; ry = 0; } else { rx /= l; ry /= l; }
    cevre.kaydir(sag * rx - ileri * ry, sag * ry + ileri * rx, yukari);
    clearTimeout(cevreKayit);
    cevreKayit = setTimeout(cevreYerYaz, 300);
  },
  gorunur: (x) => cevre.gorunur(x),
  /** Bina görünümü: 'cephe' ya da 'kutle'; değişince modele yazılır. */
  gorunum(v) {
    if (v === undefined) return cevre.gorunum();
    if (!cevre.mevcut || cevre.gorunum() === v) return cevre.gorunum();
    cevre.gorunum(v);
    send({ t: 'cevre_kaydet', veri: cevre.mevcut });
    return v;
  },
  get boyali() { return cevre.boyali; },
  /** Boya kovası çevre binasında (1.3.3): tıklanan yerde model yüzeyi daha yakınsa false (SketchUp'a gider).
   * anahtar: 'l:' / 'm:' / 'u:' fırça, null: Silgi. hepsi: bütün çevre binaları. */
  /** Ekrandaki noktada (önünde model yüzeyi yoksa) çevre binasının sırası; yoksa -1. */
  binaAt(x, y) {
    if (!cevre.mevcut) return -1;
    const r = canvas.getBoundingClientRect();
    isinci.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), camera);
    const v = cevre.sec(isinci);
    if (!v) return -1;
    const o = isinci.ray.origin.clone();
    let p = gpuPick(x, y, r);
    if (p === undefined) p = nav.pickAt(x, y);
    return p && o.distanceTo(p) < v.mesafe - 0.05 ? -1 : v.i;
  },
  boyaTikla(x, y, anahtar, hepsi) {
    const i = this.binaAt(x, y);
    if (i < 0) return false;
    cevre.boya(i, anahtar, hepsi);
    send({ t: 'cevre_kaydet', veri: cevre.mevcut });
    return true;
  },
  gonder() {
    const geo = cevre.gonderi();
    if (!geo || (!geo.bina.length && !Object.keys(geo.yuzey).length)) return false;
    send({ t: 'cevre_gonder', geo });
    return true;
  },
};
const kutuphane = initKutuphane({ $, send, flash, malzeme: malzemeApi, nesne: nesneApi, cevre: cevreApi, digerleriniKapat: () => { for (const f of popShows) f(false); if (!$('dock-body').classList.contains('hidden')) setDock(false); } });
kutupRef = kutuphane;
// Boyama ve pipet: görüntüde sol tuşla sürüklemeden tıklama (sürükleme gezinmeye kalır). Pencere düzeyinde
// yakalanır: gezinme olayları durdursa da kaçmaz.
{
  let bas = null;
  window.addEventListener('pointerdown', (e) => {
    const yerKip = kutuphane.boyaKipi === 'yer';
    bas = (e.button === 0 || (e.button === 2 && yerKip)) && e.target === canvas && kutuphane.boyaKipi ? { x: e.clientX, y: e.clientY, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, tus: e.button } : null;
  }, true);
  window.addEventListener('pointerup', (e) => {
    const b = bas;
    bas = null;
    if (!b || e.button !== b.tus || Math.hypot(e.clientX - b.x, e.clientY - b.y) > 4) return;
    // Sağ tık (sürüklemesiz): çizgi/alanı bitirir ya da son takıma +1 / Shift −1 (Özcan 05.12).
    if (b.tus === 2) { if (yer.sagTik(e.shiftKey)) kutuphane.yenile(); return; }
    kutuphane.tikla(e.clientX, e.clientY, b);
  }, true);
  // Hayalet imleci izler (kare başına bir kez).
  let hx = 0, hy = 0, hraf = 0;
  window.addEventListener('pointermove', (e) => {
    if (!yer.aktif || e.target !== canvas) return;
    hx = e.clientX; hy = e.clientY;
    if (!hraf) hraf = requestAnimationFrame(() => { hraf = 0; yer.hareket(hx, hy); });
  }, true);
  // Çizgi/alan noktası varken tekerlek aralığı/sıklığı değiştirir; yoksa yakınlaştırır.
  window.addEventListener('wheel', (e) => {
    if (e.target !== canvas || !yer.aktif) return;
    if (yer.tekerlek(e.deltaY)) { e.preventDefault(); e.stopImmediatePropagation(); }
  }, { capture: true, passive: false });
  window.addEventListener('dblclick', (e) => {
    if (e.target === canvas && yer.aktif && yer.ciftTik()) { e.preventDefault(); e.stopImmediatePropagation(); kutuphane.yenile(); }
  }, true);
  window.addEventListener('keydown', (e) => {
    if (!yer.aktif || e.key === 'Escape' || /INPUT|SELECT|TEXTAREA/.test(e.target?.tagName || '')) return;
    if (yer.tus(e)) { e.preventDefault(); e.stopImmediatePropagation(); kutuphane.yenile(); }
  }, true);
}
// Sağdaki bir menü açılınca Kütüphane kapanır (biri açıkken öbürü kapalı).
popShows.push((on) => { if (!on && kutuphane.acik) kutuphane.ac(false); });

// HDRI dosyası: SketchUp'a bağlıyken SketchUp'ın dosya penceresi açılır, dosya Lens kütüphanesine kopyalanır
// ve oradan yüklenir (Özcan 02.12). Bağlı değilse (tarayıcı) false döner, tarayıcının dosya seçicisi kullanılır.
function hdriPick() {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  send({ t: 'hdri_pick' });
  return true;
}
function hdriFromLibrary(name, url, quiet) {
  const v = $('v-hdri'); if (!quiet && v) v.textContent = 'Yükleniyor…';
  return env.loadHdri({ url: url || `/kutuphane/hdri/${encodeURIComponent(name)}`, name })
    .then(() => panel.refresh())
    .catch(() => { if (!quiet) flash('HDRI okunamadı. .hdr (Radiance) dosyası seçin.'); });
}

function handle(msg) {
  switch (msg.t) {
    case 'hello':
      modelName = msg.model || '-';
      // Dosyalar yeni, SketchUp'taki Ruby eski (kurulumdan sonra SketchUp yeniden açılmadı): Ruby yeni istekleri
      // tanımaz, sessizce düşürür (Testçi 06.12). Kalıcı uyarı.
      if (msg.surum !== LENS_SURUM) flash('Lens güncellendi: SketchUp\'ı kapatıp yeniden açın.', Infinity, { label: 'Tamam', run: () => {} });
      // Başka modele geçildi (0.4.98): açılış gibi davranılır; eski modelin sahneleri, küçük resimleri ve bekleyen
      // ortam kaydı yeni modele taşınmaz.
      if (msg.oturum !== undefined && oturum !== undefined && msg.oturum !== oturum) {
        ortamGeldi = false; kayitliGorunum = null; clearTimeout(saveTimer); clearTimeout(gorunumZaman); scenes.setLens([]); thumbs.clear(); thumbQueue.length = 0;
        // Eski modelin malzemeleri bırakılır (paylaşılan varsayılan malzeme kalır); yeni model kendi malzemelerini yollar.
        for (const m of materials.values()) m.dispose();
        materials.clear();
        matMesaj.clear();
        applyMaterial({ t: 'mat', id: '_v', c: [230, 227, 222], a: 1, r: 0.8, varsayilan: true }); // eski modelin Lens kaplaması kalmasın
        lensNesne.tablo({});
      }
      oturum = msg.oturum;
      if (typeof msg.cizgi === 'boolean') { cizgiSunucu = msg.cizgi; cizgiIste(lineMaterial.visible); }
      break;
    case 'oa_durum':
      onAyar.durum(msg);
      if (msg.boyut) arayuzBoyu.ayarla(msg.boyut);
      if (!ACILIS.boyGeldi) { ACILIS.boyGeldi = true; acilisKaydet(); } // kayıtlı arayüz boyu da açılış durumu
      break;
    case 'oa_ayar':
      onAyar.uygula(msg.ayar, msg.ad);
      break;
    case 'reset':
      resetScene();
      lastSuCam = null;
      $('progress').firstElementChild.style.width = '5%';
      break;
    case 'mat':
      applyMaterial(msg);
      break;
    case 'tags':
      applyTags(msg.items);
      break;
    case 'undef':
      removeDef(msg.id);
      break;
    case 'xf':
      applyTransform(msg.id, msg.m);
      showLatency(msg.ts);
      break;
    case 'xfs':
      for (const it of msg.items) applyTransform(it.id, it.m);
      showLatency(msg.ts);
      break;
    case 'cam': {
      // Lens'te kamera elle gezdirilince izleme durur. SketchUp'ta görünüm
      // değişince (gezinme, sahne sekmesi) Lens kendiliğinden yeniden izler;
      // böylece Lens eski bir görünümde takılı kalmaz.
      lastCamMsg = msg; // Testçi: window.lens.suCam (kadraj karşılaştırması)
      const sig = camSig(msg);
      const moved = lastSuCam !== null && sig !== lastSuCam;
      lastSuCam = sig;
      if (!follow && moved) {
        setFollow(true);
        flash('SketchUp\'ta görünüm değişti; Lens yeniden SketchUp kamerasını izliyor.');
      }
      applyCamera(msg);
      break;
    }
    case 'scenes':
      scenes.update(msg);
      break;
    case 'lscenes': // Lens sahneleri (.skp içinde saklı)
      scenes.setLens(msg.list, msg.sinir);
      break;
    case 'scene_moved': // eski "Lens sahne N" SketchUp sahnesi Lens'e taşındı
      scenes.moved(msg.name, msg.cam);
      break;
    case 'sun':
      env.setSketchUpSun(msg);
      break;
    case 'style':
      env.setSketchUpStyle(msg);
      setFaceColors(msg);
      break;
    case 'perf_run':
      // Uzaktan hız testi (lens_render/hiz_testi_baslat dosyası).
      perf.run();
      break;
    case 'viewer_updated':
      // Yeni Lens sürümü kuruldu: pencere kendini yeniler.
      flash('Lens güncellendi, yenileniyor…');
      setTimeout(() => location.reload(), 600);
      break;
    case 'lib_list':
      kutupKatalogGeldi(msg);
      kutuphane.katalog(msg);
      lensNesne.mevsim(msg.mevsim);
      break;
    case 'lens_nesneler':
      lensNesne.tablo(msg.tablo);
      kutuphane.kullanimDegisti();
      break;
    case 'lens_nesne':
      lensNesne.satir(msg.anahtar, msg.kayit);
      kutuphane.kullanimDegisti();
      break;
    case 'lens_nesne_silindi':
    case 'cevre_sonuc':
      kutuphane.sonuc(msg);
      break;
    case 'cevre':
      cevre.veri(msg.veri);
      kutuphane.cevreDegisti();
      break;
    case 'cevre_ham':
      cevreHam?.(msg);
      break;
    case 'doku':
      dokuGeldi(msg);
      break;
    case 'mat_sonuc':
    case 'pipet':
    case 'nesne_sonuc':
      clearTimeout(yanitSaati);
    case 'cephe_sonuc':
    case 'kaplama_gonder_sonuc':
      kutuphane.sonuc(msg);
      break;
    case 'mevsim':
      kutuphane.mevsim(msg.v);
      lensNesne.mevsim(msg.v);
      break;
    case 'hdri_file':
      if (msg.error) flash(`HDRI kopyalanamadı: ${msg.error}`);
      else hdriFromLibrary(msg.name, msg.url, false);
      break;
    case 'gorunum':
      kayitliGorunum = msg.ayar && typeof msg.ayar === 'object' ? msg.ayar : null;
      break;
    case 'env':
      // Kaydedilmiş modelde kaydedilen görüntüyle (1.3.2, gorunum mesajı), değilse varsayılan görüntüyle başlar. Her açılış varsayılan görüntüyle başlar; modelde ya da önceki oturumda kalan ayar gelmez (Özcan 04.12 05:14
      // "her açılışta default olsun bir önceki ayarlar gelmesin"). Modelin kuzeyi korunur. Açılıştan sonra başka
      // bir Lens penceresinde değişen ayar ise uygulanır.
      if (!ortamGeldi) {
        ortamGeldi = true;
        if (kayitliGorunum) kayitliGorunumuUygula(kayitliGorunum); else acilisAyari();
        sonGorunum = JSON.stringify(gorunumTopla());
        const k = msg.env || {};
        if (Number.isFinite(k.north) || typeof k.northBadge === 'boolean') env.set({ ...(Number.isFinite(k.north) ? { north: k.north } : {}), ...(typeof k.northBadge === 'boolean' ? { northBadge: k.northBadge } : {}) });
        panel.refresh(); acilisKaydet();
        // Açılış ayarı kullanıcı değişikliği değildir: SketchUp'a yazılmaz, öbür açık pencerelerin ayarını bozmaz (0.4.98).
        clearTimeout(saveTimer);
        break;
      }
      if (!msg.env || !Object.keys(msg.env).length) break; // modelde kayıt yok: o anki ayar kalır
      // Lens her açıldığında tarih o günün tarihi; kayıtlı tarih olsa bile (Özcan 02.12 "ne zaman açarsak o gün"). Saat kayıttaki gibi.
      // İl de her açılışta İstanbul (Özcan 04.12 04:20 "il default istanbul olacak"); modelde kayıtlı il açılışta gelmez.
      { const t = new Date(); env.replace(cleanSettings({ ...msg.env, month: t.getMonth() + 1, day: t.getDate(), city: DEFAULTS.city, lat: DEFAULTS.lat, lon: DEFAULTS.lon, tz: DEFAULTS.tz })); }
      panel.refresh();
      // Modeldeki HDRI adı Lens kütüphanesinde varsa kendiliğinden yüklenir.
      if (env.settings.hdriName && !env.hdri) hdriFromLibrary(env.settings.hdriName, null, true);
      break;
    case 'ready':
      $('progress').firstElementChild.style.width = '100%';
      setTimeout(() => { $('progress').firstElementChild.style.width = '0'; }, 800);
      updateBounds();
      requestThumbs(true); // model yüklendi: sahne küçük resimlerini yeniden çiz
      if (!follow && !gorunumuKoru) fitView();
      gorunumuKoru = false;
      sonYukleme = { tanim: msg.defs, ucgen: msg.tris, kenar: msg.edges ?? null, tumKenarlar: msg.cizgi ?? null, ms: msg.ms };
      flash(`Sahne yüklendi: ${fmt(msg.defs)} tanım, ${fmt(msg.tris)} üçgen${msg.edges ? `, ${fmt(msg.edges)} çizgi` : ''}, ${fmt(msg.ms)} ms`);
      break;
    default:
      break;
  }
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const url = new URLSearchParams(location.search).get('ws') || `${proto}://${location.host}/ws`;
  setStatus('', 'Bağlanıyor…');
  ws = new WebSocket(url);
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => setStatus('ok', 'SketchUp’a bağlı');
  ws.onmessage = (ev) => {
    const t0 = performance.now();
    wake();
    try {
      if (typeof ev.data !== 'string') {
        const { header, body } = decodeBinary(ev.data);
        if (header.t === 'def') {
          receiveDefPart(header, body);
          if (header.final) {
            totalExpected++;
            $('progress').firstElementChild.style.width = `${Math.min(95, 5 + totalExpected)}%`;
          }
        }
        return;
      }
      handle(JSON.parse(ev.data));
    } catch (err) {
      console.error('Lens mesaj hatası', err);
    } finally {
      hitch.msg += performance.now() - t0;
    }
  };
  ws.onclose = () => {
    setStatus('bad', 'Bağlantı yok, yeniden deneniyor…');
    setTimeout(connect, 1000);
  };
}
connect();

// ---------------------------------------------------------------------------
// Çizim döngüsü
// ---------------------------------------------------------------------------

let frames = 0;
let fpsAt = performance.now();
// Ekranın tazeleme hızı (Hz): çizimden bağımsız requestAnimationFrame sayısından, görülen en yüksek değer,
// bilinen ekran hızlarına yuvarlanır. FPS bunun %85'ini geçince göstergesi parlar (Özcan 03.12).
const ekran = { hz: 60, say: 0, at: performance.now(), parla: false, ust: 0, alt: 0 };
function ekranOlc(now) {
  ekran.say++;
  if (now - ekran.at < 1000) return;
  const r = (ekran.say * 1000) / (now - ekran.at);
  ekran.say = 0; ekran.at = now;
  if (document.hidden || r > 500 || r < 45) return; // 45'in altı ekran hızı değil, ağır çizim
  const yakin = [60, 75, 90, 100, 120, 144, 165, 180, 200, 240, 360].find((h) => r <= h * 1.04) || Math.round(r);
  if (r > ekran.hz * 0.96 && yakin > ekran.hz) { ekran.hz = yakin; ekran.dus = 0; return; }
  // Ekran hızı düşebilir (pencere başka ekrana geçti, güç tasarrufu; Testçi 03.12): ölçülen hız 5 sn üst üste aynı
  // standart değere ±%3 yakın ve ondan düşükse yeni hız odur. Ağır çizimde hız rastgele dalgalandığı için tutmaz.
  const std = [60, 75, 90, 100, 120, 144, 165, 180, 200, 240].find((h) => Math.abs(r - h) <= h * 0.03);
  if (std && std < ekran.hz) { ekran.dus = ekran.dusHz === std ? (ekran.dus || 0) + 1 : 1; ekran.dusHz = std; if (ekran.dus >= 5) { ekran.hz = std; ekran.dus = 0; } }
  else ekran.dus = 0;
}
// Eşikte gidip gelmesin: 2 sn üst üste %85 üstü parlatır, 2 sn üst üste %80 altı söndürür.
// Kare hızı sınırı (03.12, Windows kaydı: Intel iGPU sürücüsü TDR). Lens NVIDIA'da çiziyor, dizüstü ekranı Intel
// üzerinden gösteriliyor; 240 Hz'de her kare Intel'e aktarılınca sürücü kilitlenip bütün pencereler kararabiliyor.
// 4 kademe, alttaki FPS yazısına basınca değişir: 30 → 60 → 120 → 240 (Özcan 03.12 22:04). Varsayılan 60.
// Tercih localStorage lens.kareSinir. Hız testinde sınır yok.
const KARE_KADEME = [30, 60, 120, 240];
let KARE_SINIR = 60;
try { const v = Number(localStorage.getItem('lens.kareSinir')); if (KARE_KADEME.includes(v)) KARE_SINIR = v; } catch (e) { /* yok say */ }
$('s-fps').title = 'Kare sınırı'; // yalnız sınır (Özcan 04.12 10:10)
$('s-fps').addEventListener('click', () => {
  KARE_SINIR = KARE_KADEME[(KARE_KADEME.indexOf(KARE_SINIR) + 1) % KARE_KADEME.length];
  try { localStorage.setItem('lens.kareSinir', String(KARE_SINIR)); } catch (e) { /* yok say */ }
  $('s-fps').title = 'Kare sınırı'; // yalnız sınır (Özcan 04.12 10:10)
  ekran.ust = 0; ekran.alt = 0; showFps(); // bildirim yok: değer zaten yazıda (Özcan 04.12 11:37)
});
let sonCizim = 0;
const hedefHz = () => (KARE_SINIR > 0 ? Math.min(ekran.hz, KARE_SINIR) : ekran.hz);
function parlaGuncelle(fps) {
  const hz = hedefHz();
  if (fps >= hz * 0.85) { ekran.ust++; ekran.alt = 0; } else if (fps < hz * 0.8) { ekran.alt++; ekran.ust = 0; } else { ekran.ust = 0; ekran.alt = 0; }
  if (!ekran.parla && ekran.ust >= 2) ekran.parla = true;
  else if (ekran.parla && ekran.alt >= 2) ekran.parla = false;
  $('status').classList.toggle('parla', ekran.parla);
}
let lastFrame = performance.now();

// Takılma kaydı: 50 ms'yi aşan kareler ve o karede ne olduğu (hız testi dosyasına girer).
const hitch = {
  msg: 0, prev: 0, list: [], count: 0, since: performance.now(),
  note(now, js, render, built, thumb) {
    const gap = this.prev ? now - this.prev : 0;
    this.prev = now;
    if (gap > 50 && !document.hidden) {
      this.count++;
      const r = (x) => Math.round(x * 10) / 10;
      this.list.push({ sn: r((now - this.since) / 1000), ms: r(gap), js: r(js), cizim: r(render), mesaj: r(this.msg),
        ...(built ? { kurulum: true } : {}), ...(thumb ? { kucukResim: true } : {}),
        ...(now - lastResizeAt < 1000 ? { boyut: true } : {}) });
      if (this.list.length > 40) this.list.shift();
    }
    this.msg = 0;
  },
};
// Ekran kartı süresi (destekleniyorsa), yalnız hız testinde.
const gpuTimer = {
  ext: null, q: null, sum: 0, n: 0,
  begin(gl) {
    if (this.ext === null) this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') || false;
    if (!this.ext) return false;
    if (this.q) {
      if (!gl.getQueryParameter(this.q, gl.QUERY_RESULT_AVAILABLE)) return false;
      const ns = gl.getQueryParameter(this.q, gl.QUERY_RESULT);
      if (!gl.getParameter(this.ext.GPU_DISJOINT_EXT)) { this.sum += ns / 1e6; this.n++; }
      gl.deleteQuery(this.q);
      this.q = null;
    }
    this.q = gl.createQuery();
    gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.q);
    return true;
  },
  end(gl) { gl.endQuery(this.ext.TIME_ELAPSED_EXT); },
  reset() { this.sum = 0; this.n = 0; },
  get avg() { return this.n ? Math.round((this.sum / this.n) * 10) / 10 : null; },
};

// Boşta seyrek çizim (Özcan: üç Lens açıkken işlemci %85-90). Kamera, SketchUp'tan gelen
// mesaj, fare/klavye, yağmur/kar ya da bekleyen kurulum yoksa 1,5 sn sonra saniyede
// 10 kare çizilir; en küçük hareketle hemen tam hıza döner. Hız testinde hep tam hız.
const IDLE_AFTER_MS = 1500;
const IDLE_FRAME_MS = 100;
let activeAt = performance.now();
let idleDrawAt = 0;
function wake() { activeAt = performance.now(); }
for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'keydown', 'keyup', 'resize']) {
  window.addEventListener(ev, wake, { passive: true, capture: true });
}
const lastView = new Float64Array(24);
function viewMoved() {
  const a = camera.position, q = camera.quaternion, pm = camera.projectionMatrix.elements;
  const v = [a.x, a.y, a.z, q.x, q.y, q.z, q.w, camera === orthoCamera ? 1 : 2];
  let moved = false;
  for (let i = 0; i < 8; i++) if (lastView[i] !== v[i]) { lastView[i] = v[i]; moved = true; }
  for (let i = 0; i < 16; i++) if (lastView[8 + i] !== pm[i]) { lastView[8 + i] = pm[i]; moved = true; }
  return moved;
}
function sceneBusy() {
  return perf.on || nav.orbiting || batch.pending || kurulumKuyrugu.length > 0 || isinma.bekliyor || thumbQueue.length > 0 || env.envDirty ||
    env.rain.visible || env.snow.visible;
}

// Gölgelendirici ısıtma (0.4.99): ışık/ortam düzeni değişince (açılış, ortam gelince) tüm gölgelendiriciler
// yeniden derlenir; three bunu ilk çizimde ana iş parçacığını kilitleyerek yapıyordu (satış ofisi açılışta
// 738 ms). Düzen değişince sahne ve model malzemelerinin örnekleri ekran kartında arka planda derlenir
// (KHR_parallel_shader_compile); bitene kadar (en çok 1,5 sn) yeni kare çizilmez, eski görüntü kalır.
const isinma = { imza: '', bekliyor: false, at: 0, sahne: null };
function isinmaSahnesi() {
  if (isinma.sahne) return isinma.sahne;
  const s = new THREE.Scene();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(9), 3, true));
  g.setIndex(new THREE.BufferAttribute(new Uint16Array([0, 1, 2]), 1));
  // Model malzemelerinin üç türü: malzemesiz (arka yüz rengi), malzemeli, saydam (iki geçişli).
  const yuzey = patchMaterial(new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.75, side: THREE.DoubleSide }));
  const saydam = patchMaterial(new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.75, side: THREE.DoubleSide, transparent: true, opacity: 0.5, depthWrite: false }));
  for (const m of [defaultMaterial, yuzey, saydam]) {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    s.add(mesh);
    // Hızlı çizim çok kopyalı parçaları BatchedMesh ile çizer: ayrı gölgelendirici türü.
    const b = new THREE.BatchedMesh(1, 3, 3, m);
    b.addInstance(b.addGeometry(g));
    b.castShadow = true;
    b.receiveShadow = true;
    b.frustumCulled = false;
    s.add(b);
  }
  isinma.sahne = s;
  return s;
}
function isinmaImzasi() {
  const e = scene.environment;
  let k = e ? `${e.mapping}:${e.image?.height ?? ''}` : '-';
  for (const o of scene.children) if (o.isLight) k += `|${o.type}${o.visible ? 1 : 0}${o.castShadow ? 1 : 0}`;
  return `${k}|${!!scene.fog}|${renderer.toneMapping}|${renderer.shadowMap.enabled}|${renderer.shadowMap.type}|${effects.active}`;
}
// Derlemenin bitip bitmediği kendimiz yoklanır (0.4.100): three'nin compileAsync'i, arada ortam değişip silinen
// gölgelendiriciyi de soruyordu (konsolda GL_INVALID_VALUE, Testçi 0.4.99). Silinmiş program sorulmaz.
function isinmaBittiMi() {
  const ext = renderer.extensions.get('KHR_parallel_shader_compile');
  if (!ext) return true;
  const gl = renderer.getContext();
  for (const p of renderer.info.programs || []) {
    const g = p.program;
    if (g && gl.isProgram(g) && !gl.getProgramParameter(g, ext.COMPLETION_STATUS_KHR)) return false;
  }
  return true;
}
function isinmaDenetle(now) {
  if (isinma.bekliyor && isinmaBittiMi()) isinma.bekliyor = false;
  const k = isinmaImzasi();
  if (k === isinma.imza) return;
  isinma.imza = k;
  if (typeof renderer.compile !== 'function') return;
  const once = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(effects.hedef());
    renderer.compile(isinmaSahnesi(), camera, scene);
    renderer.compile(scene, camera);
    isinma.bekliyor = !isinmaBittiMi();
    isinma.at = now;
  } catch (e) {
    isinma.bekliyor = false;
  } finally {
    renderer.setRenderTarget(once);
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  ekranOlc(now);
  const t0 = performance.now();
  // Boyutlanırken hiç çizilmez; CSS eski kareyi gerdirir, bırakınca tampon bir kez yeniden kurulur: tampon/çizim yükü pencere sürüklemesini kilitlemesin (03.12).
  if (now < resizingUntil) { fpsAt = now; frames = 0; lastFrame = now; hitch.prev = 0; return; }
  if (perf.on) perf.tick(now);
  if (perf.mode === 'bos') { frames++; hitch.prev = 0; return; }
  if (!perf.on && KARE_SINIR > 0) { if (now - sonCizim < 1000 / KARE_SINIR - 2) return; sonCizim = now; }
  kurulumDilimi();
  controls.update();
  if (viewMoved() || sceneBusy() || yer.degisti()) activeAt = now;
  const idle = now - activeAt > IDLE_AFTER_MS;
  if (idle) {
    // FPS yazısı son etkin değerde kalır; takılma kaydına boşta kareler girmez.
    fpsAt = now; frames = 0; hitch.prev = 0;
    if (now - idleDrawAt < IDLE_FRAME_MS) { lastFrame = now; return; }
    idleDrawAt = now;
  }
  if (axes.visible) scaleDashes(axes, camera.position.length());
  env.update(Math.min(0.1, (now - lastFrame) / 1000), camera, viewport.h);
  isiklar.guncelle(camera, env.gece || 0, now);
  kucukResimSirasi();
  north.update();
  lastFrame = now;
  if (sinirBekliyor && now - xfAt > 400) { sinirBekliyor = false; boundsDirty = true; }
  if (boundsDirty && now - lastBoundsAt > 500) {
    boundsDirty = false;
    lastBoundsAt = now;
    updateBounds();
    updateStats();
  }
  // Bekleyen sahne küçük resmi: ana görüntüden hemen önce, aynı karede.
  const builds = batch.builds;
  let thumb = false;
  // Hızlı çizim yeniden kurulurken eski (yarım) topluluk çizilir: küçük resim kurulum bitince
  // (Hürriyet'te kartlar boş kalıyordu).
  if (thumbQueue.length && !nav.orbiting && world.children.length && !batch.pending) {
    renderThumb(thumbQueue.shift());
    if (!thumbQueue.length) stage.refreshThumbs();
    thumb = true;
  }
  env.fitShadow(camera);
  const hid = batch.before();
  isinmaDenetle(now);
  { const k = golgeAnahtari(); if (perf.on || k !== sonGolgeAnahtari || now - sonGolgeAt > 2000) { sun.shadow.needsUpdate = true; sonGolgeAnahtari = k; sonGolgeAt = now; golgeYenileme++; } }
  const gl = perf.on ? renderer.getContext() : null;
  const timing = gl && gpuTimer.begin(gl);
  // Hız testinde çizimin parçaları ayrı ölçülür: sahne ağacı, gölge, toplu çizim hazırlığı.
  let tree = 0;
  if (perf.on) {
    shadowStat.ms = 0;
    batch.stats.topluMs = 0;
    const a = performance.now();
    scene.updateMatrixWorld();
    tree = performance.now() - a;
    scene.matrixWorldAutoUpdate = false;
  }
  const r0 = performance.now();
  updateDepthTone();
  const derleniyor = isinma.bekliyor && !perf.on && now - isinma.at < 1500;
  if (!batch.waiting && !derleniyor) effects.render(scene, camera); // ilk hızlı çizim kurulumu sürüyor ya da gölgelendiriciler derleniyor: görüntü bekler
  const r1 = performance.now();
  // Boşta seyrek çizilen kareler ortalamaya girmez (boyutlanma başlayınca yanlış "ağır" sanılmasın).
  if (perf.on) scene.matrixWorldAutoUpdate = true;
  if (timing) gpuTimer.end(gl);
  // Her 10 karede bir: ekran kartı sürecinin işi bitirmesini bekleme süresi.
  let wait = -1;
  if (gl && perf.n % 10 === 5) { const a = performance.now(); gl.getError(); wait = performance.now() - a; }
  batch.after(hid);
  const js = performance.now() - t0;
  if (perf.on) perf.cpu(js, r1 - r0, tree, shadowStat.ms, batch.stats.topluMs, wait);
  if (perf.on || idle) hitch.prev = 0; else hitch.note(now, js, r1 - r0, batch.builds !== builds, thumb);
  frames++;
  if (now - fpsAt > 1000) {
    const fps = (frames * 1000) / (now - fpsAt);
    lastFps = fps;
    parlaGuncelle(fps);
    showFps();
    frames = 0;
    fpsAt = now;
    updateStats();
  }
}

// FPS alt ortada.
let lastFps = null;
function showFps() {
  $('s-fps').innerHTML = `<span class="n">${lastFps == null ? '-' : Math.round(lastFps)}</span><small>/${KARE_SINIR}</small><span class="bf">Fps</span>`;
  // FPS dairesi: 60 fps ve üstü tam boy yeşil; düştükçe küçülür, sarıdan kırmızıya döner (Özcan 02.12).
  const f = lastFps == null ? 0 : Math.min(1, lastFps / 60);
  $('status').style.setProperty('--f', String(f));
  // Renk 240'a kadar kademeli, rahattan zorlanmaya (Özcan 06.12 03:13 kartı "240 kırmızı"): 30 ve altı yeşil,
  // 60 sarı-yeşil, 120 turuncu, 240 kırmızı (ekran kartı en çok çalışıyor). Ölçek logaritmik: her ikiye katlanma bir kademe.
  const t = lastFps == null ? 0 : Math.min(1, Math.max(0, (Math.log2(Math.max(lastFps, 1)) - Math.log2(30)) / 3));
  $('status').style.setProperty('--fc', `hsl(${Math.round((1 - t) * 135)} 72% 52%)`);
}

// Görüntü kipi değişince çözünürlük (tampon) bir kez yeniden kurulur.
function setResolution(pct) {
  resPct = pct;
  pixelRatio = Math.min(3, BASE_PIXEL_RATIO * pct / 100);
  renderer.setPixelRatio(tamponOrani());
  renderer.setSize(viewport.w, viewport.h, false);
  showFps();
}
showFps();

// Hız testi (Ayarlar > Görüntü kalitesi): görüntüyü değiştirmeden darboğazı ölçer.
// Her aşama 3 sn; ilk 0,7 sn ısınma sayılmaz. Sonuç ekranda ve SketchUp'a gider
// (lens_render/hiz_testi.json). Test bitince her şey eski hâline döner.
// ad: hiz_testi.json'daki uzun ad (Testçi okur); kisa: kartta görünen ad, değer kesilmesin (Testçi 06.12).
const PERF_PHASES = [
  { id: 'normal', ad: 'Normal', kisa: 'Normal' },
  { id: 'bos', ad: 'Çizim yok (pencerenin kare sınırı)', kisa: 'Kare sınırı' },
  { id: 'golge', ad: 'Gölge haritası her karede yenilenmezse', kisa: 'Gölge sabit' },
  { id: 'cam', ad: 'Buzlu cam (blur) kapalıyken', kisa: 'Blur kapalı' },
  { id: 'yarim', ad: 'Çözünürlük %50 iken', kisa: 'Çözünürlük %50' },
  { id: 'hizli', ad: 'Hızlı çizim açıkken (birleşik)', kisa: 'Hızlı çizim' },
  { id: 'camsiz', ad: 'Birleşik, saydam (cam) kopyalar gizli', kisa: 'Cam gizli' },
  { id: 'hizliEski', ad: 'Hızlı çizim, eski yol (0.4.29)', kisa: 'Eski hızlı yol' },
  { id: 'normal2', ad: 'Normal (tekrar)', kisa: 'Normal (tekrar)' },
];
const perf = {
  on: false, mode: null, i: 0, start: 0, n: 0, sum: 0, worst: 0, last: 0, res: [],
  run() {
    if (this.on) return;
    Object.assign(this, { on: true, i: -1, res: [], restarts: 0, fastWas: batch.enabled });
    $('perf-run').disabled = true;
    this.next(performance.now());
  },
  apply(id) {
    renderer.shadowMap.autoUpdate = id !== 'golge';
    renderer.shadowMap.needsUpdate = true;
    document.body.classList.toggle('perf-nocam', id === 'cam');
    // Normalde kullanılan sınırlı tampon (0.4.98): test sonrası ham oran tamponu 4K sınırının üstünde bırakıyordu.
    renderer.setPixelRatio(id === 'yarim' ? tamponOrani() * 0.5 : tamponOrani());
    // Hızlı çizim: hizli/hizliEski/camsiz'de açık, öbürlerinde kullanıcının ayarı (kapalı aşama 0.4.97'de kalktı: ağır modelde 1 fps).
    const want = (id === 'hizli' || id === 'hizliEski' || id === 'camsiz') ? true : this.fastWas;
    batch.setTransparentVisible(id !== 'camsiz');
    batch.setMode(id === 'hizliEski' ? 'toplu' : 'birlesik');
    if (batch.enabled !== want) batch.setEnabled(want);
    renderer.setSize(viewport.w, viewport.h, false);
    this.mode = id;
  },
  next(now) {
    this.i++;
    if (this.i >= PERF_PHASES.length) return this.finish();
    this.apply(PERF_PHASES[this.i].id);
    Object.assign(this, { start: now, n: 0, sum: 0, worst: 0, last: 0, js: 0, rend: 0, cn: 0, tree: 0, shadow: 0, toplu: 0, wait: 0, wn: 0 });
    gpuTimer.reset();
    $('perf-run').textContent = `Ölçülüyor… ${(PERF_PHASES.length - this.i) * 3} sn`;
  },
  cpu(js, rend, tree, shadow, toplu, wait) {
    if (!this.last) return;
    this.js += js; this.rend += rend; this.cn++;
    this.tree += tree; this.shadow += shadow; this.toplu += toplu;
    if (wait >= 0) { this.wait += wait; this.wn++; }
  },
  tick(now) {
    // Hızlı çizim kurulurken geçen süre ölçüme girmesin.
    if (batch.enabled && !batch.active) { this.start = now; this.last = 0; this.js = this.rend = this.cn = this.tree = this.shadow = this.toplu = this.wait = this.wn = 0; gpuTimer.reset(); return; }
    // Pencere arkada kalıp çizim durduysa (kare gelmedi) bu aşamayı baştan say; en çok 3 kez.
    if (this.last && now - this.last > 1500 && (this.restarts = (this.restarts || 0) + 1) <= 3) {
      Object.assign(this, { start: now, n: 0, sum: 0, worst: 0, last: 0, js: 0, rend: 0, cn: 0, tree: 0, shadow: 0, toplu: 0, wait: 0, wn: 0 });
      gpuTimer.reset();
      return;
    }
    const t = now - this.start;
    if (t > 700) {
      if (this.last) { const d = now - this.last; this.n++; this.sum += d; this.worst = Math.max(this.worst, d); }
      this.last = now;
    } else if (t > 600) gpuTimer.reset();
    if (t > 3000) {
      const p = PERF_PHASES[this.i];
      this.res.push({ id: p.id, ad: p.ad, fps: this.n ? Math.round((1000 * this.n) / this.sum) : 0, enUzunMs: Math.round(this.worst * 10) / 10,
        cizim: renderer.info.render.calls,
        // Kare başına: JS süresi, bunun içinde çizim komutları, ekran kartı süresi (ms).
        jsMs: this.cn ? Math.round((this.js / this.cn) * 10) / 10 : null,
        cizimJsMs: this.cn ? Math.round((this.rend / this.cn) * 10) / 10 : null,
        ekranKartiMs: gpuTimer.avg,
        // cizimJsMs'in parçaları: gölge haritası, toplu (BatchedMesh) hazırlığı; ağaç ayrıca.
        agacMs: this.cn ? Math.round((this.tree / this.cn) * 10) / 10 : null,
        golgeMs: this.cn ? Math.round((this.shadow / this.cn) * 10) / 10 : null,
        topluMs: this.cn ? Math.round((this.toplu / this.cn) * 10) / 10 : null,
        beklemeMs: this.wn ? Math.round((this.wait / this.wn) * 10) / 10 : null,
        ...(batch.enabled ? { yol: batch.mode, parca: batch.drawables, kurulumMs: batch.buildMs, kurulumAdimMs: batch.stats.kurulumAdimMs } : {}) });
      this.next(now);
    }
  },
  finish() {
    this.apply(null);
    this.on = false;
    this.mode = null;
    const btn = $('perf-run');
    btn.disabled = false;
    btn.textContent = 'Hız Testi';
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const info = renderer.info.render;
    const buf = renderer.getDrawingBufferSize(new THREE.Vector2());
    const data = {
      zaman: new Date().toISOString(),
      ekranKarti: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      tampon: [buf.x, buf.y], pencere: [viewport.w, viewport.h], dpr: window.devicePixelRatio, cozunurlukYuzde: Math.round((pixelRatio / BASE_PIXEL_RATIO) * 100),
      cizimCagrisi: info.calls, ucgen: info.triangles, golgeHaritasi: sun.shadow.mapSize.x,
      multiDraw: !!gl.getExtension('WEBGL_multi_draw'), hizliCizimAyari: batch.enabled, hizliYol: batch.mode,
      zamanOlcer: !!gpuTimer.ext, saydamKopya: batch.stats.saydamKopya,
      bellekMb: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
      takilmalar: { sayi: hitch.count, sureSn: Math.round((performance.now() - hitch.since) / 1000), son: hitch.list.slice() },
      pencereGorunur: document.visibilityState, yenidenBaslama: this.restarts || 0,
      tarayici: navigator.userAgent, asamalar: this.res,
      cizgiler: lineMaterial.visible, cizgiNokta: batch.stats.cizgiNokta ?? null, yukleme: sonYukleme,
    };
    // Ekran kartı kısa adı: "ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 (0x…) Direct3D11 …, D3D11)" → "NVIDIA GeForce RTX 4060".
    const ekKisa = (() => { const t = data.ekranKarti.replace(/^ANGLE \(|\)$/g, '').split(', '); return (t.length > 2 ? t.slice(1, -1).join(', ') : t[0]).replace(/\s*\(0x[0-9a-f]+\).*$/i, '').replace(/\s+Direct3D.*$/i, '')
      .replace(/^(NVIDIA|AMD|Intel\(R\)|Intel)\s+/i, '').replace(/\s+(Laptop\s+)?GPU$/i, '').replace(/\(R\)|\(TM\)/gi, ''); })();
    const kisa = (r) => PERF_PHASES.find((p) => p.id === r.id)?.kisa || r.ad;
    // Kartta yalnız fps; çizim sayısı ipucunda ve hiz_testi.json'da (değer kesilmesin, Testçi 06.12).
    $('perf-out').innerHTML = this.res.map((r) => `<div class="row" title="${r.cizim.toLocaleString('tr-TR')} çizim">${kisa(r)} <b>${r.fps} fps</b></div>`).join('')
      + `<div class="row">Çizim / üçgen <b>${info.calls} / ${info.triangles.toLocaleString('tr-TR')}</b></div>`
      + `<div class="row">GPU <b title="${data.ekranKarti.replace(/"/g, '')}">${ekKisa.replace(/</g, '')}</b></div>`;
    send({ t: 'perf', data });
    window.lens.lastPerf = data;
  },
};
$('perf-run').addEventListener('click', () => perf.run());
requestAnimationFrame(frame);

// Test ve hata ayıklama için.
window.lens = { yer, isiklar, nesneApi, lensNesne, cevre, cevreApi, materials, malzemeApi, effects, defaultMaterial, panel, nav, axes, setView, viewPad, stage, thumbs, pickAt: (x, y) => nav.pickAt(x, y), Box3: THREE.Box3, scenes, groups, handle, ground, north, scene, world, defs, instNodes, defNodes, tagVisible, env, renderer, get camera() { return camera; }, controls, fitView, layoutView, get bufferResizes() { return bufferResizes; }, get golgeYenileme() { return golgeYenileme; }, get kurulumKuyrugu() { return kurulumKuyrugu.length; }, kutuphane, isinma, cocukKaydi, gpuPick, secim, get pixelRatio() { return pixelRatio; }, ekran, setResolution, batch, get suCam() { return lastCamMsg; }, get viewport() { return { ...viewport, suAspect, suFov, suScale2d, fov: perspCamera.fov }; } };
