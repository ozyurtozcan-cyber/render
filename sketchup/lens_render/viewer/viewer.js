// Lens - canlı render görüntüleyicisi (teknik deneme).
//
// SketchUp eklentisinden WebSocket ile gelen mesajları sahneye uygular.
// Protokol: docs/protokol.md. Eksen: Z yukarı, birim: metre.

import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';
import { RoomEnvironment } from './vendor/RoomEnvironment.js';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

// ---------------------------------------------------------------------------
// Sahne kurulumu
// ---------------------------------------------------------------------------

const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc9d6e3);

const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;

const perspCamera = new THREE.PerspectiveCamera(35, window.innerWidth / window.innerHeight, 0.05, 5000);
perspCamera.position.set(8, -10, 6);
const orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, -5000, 5000);
let camera = perspCamera;
let orthoHeight = 10;

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.target.set(0, 0, 0.5);

const hemi = new THREE.HemisphereLight(0xdfeaff, 0x5b5346, 0.6);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xfff3e0, 2.6);
sun.position.set(30, -20, 40);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun);
scene.add(sun.target);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshStandardMaterial({ color: 0xb9b4ab, roughness: 0.95 })
);
ground.receiveShadow = true;
ground.position.z = -0.001;
ground.scale.set(400, 400, 1);
scene.add(ground);

// Tüm SketchUp içeriği bu düğümün altında; kök tanımın kapsayıcısıdır.
const world = new THREE.Group();
world.matrixAutoUpdate = false;
world.userData = { defId: 'root', inheritMat: null };
scene.add(world);

// ---------------------------------------------------------------------------
// Durum
// ---------------------------------------------------------------------------

const defs = new Map();      // defId -> { meshes:[{geometry, mat}], children:[...] , tris }
const defNodes = new Map();  // defId -> Set<Object3D>  (içeriği o tanım olan kapsayıcılar)
const instNodes = new Map(); // instId -> Set<Object3D>
const materials = new Map(); // matId -> THREE.Material
const tagVisible = new Map(); // tagId -> bool
const pendingParts = new Map(); // defId -> [parça başlıkları] (son parça gelene kadar)
const defaultMaterial = new THREE.MeshStandardMaterial({ color: 0xe6e3de, roughness: 0.8, side: THREE.DoubleSide });

let modelName = '-';
let totalExpected = 0;
let follow = true;
let boundsDirty = false;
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
    m = new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.75, side: THREE.DoubleSide });
    materials.set(id, m);
  }
  return m;
}

function applyMaterial(msg) {
  const m = materialFor(msg.id);
  m.color.setRGB(msg.c[0] / 255, msg.c[1] / 255, msg.c[2] / 255, THREE.SRGBColorSpace);
  const a = msg.a ?? 1;
  m.transparent = a < 0.999;
  m.opacity = a;
  m.depthWrite = a >= 0.999;
  m.name = msg.name || '';
  m.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// Ağaç oluşturma
// ---------------------------------------------------------------------------

function buildContent(container, depth = 0) {
  const { defId, inheritMat } = container.userData;
  const def = defs.get(defId);
  if (!def || depth > 64) return;
  for (const part of def.meshes) {
    const mesh = new THREE.Mesh(part.geometry, materialFor(part.mat || inheritMat));
    mesh.castShadow = shadowsOn;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.userData.isPart = true;
    if (part.tag) { mesh.userData.tag = part.tag; mesh.visible = tagVisible.get(part.tag) !== false; }
    container.add(mesh);
  }
  for (const c of def.children) {
    const g = new THREE.Group();
    g.matrixAutoUpdate = false;
    g.matrix.fromArray(c.m);
    g.userData = { instId: c.id, defId: c.def, inheritMat: c.mat || inheritMat, tag: c.tag };
    if (c.tag) g.visible = tagVisible.get(c.tag) !== false;
    registry(instNodes, c.id).add(g);
    registry(defNodes, c.def).add(g);
    container.add(g);
    buildContent(g, depth + 1);
  }
}

function unregister(node) {
  node.traverse((o) => {
    if (o === node) return;
    const u = o.userData;
    if (u.instId) instNodes.get(u.instId)?.delete(o);
    if (u.defId) defNodes.get(u.defId)?.delete(o);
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
  const children = [];
  let tris = 0;
  for (const p of parts) {
    for (const m of p.header.meshes) {
      if (!m.vc) continue;
      tris += m.ic / 3;
      meshes.push({ geometry: makeGeometry(m, p.body), mat: m.mat || null, tag: m.tag || null });
    }
    children.push(...p.header.children);
  }
  applyDef({ id: header.id, meshes, children, tris });
}

function applyDef(msg) {
  const old = defs.get(msg.id);
  defs.set(msg.id, { meshes: msg.meshes, children: msg.children, tris: msg.tris });
  for (const node of [...(defNodes.get(msg.id) || [])]) {
    clearContent(node);
    buildContent(node);
  }
  if (old) for (const part of old.meshes) part.geometry.dispose();
  boundsDirty = true;
}

function removeDef(id) {
  const old = defs.get(id);
  defs.delete(id);
  for (const node of [...(defNodes.get(id) || [])]) clearContent(node);
  if (old) for (const part of old.meshes) part.geometry.dispose();
}

function applyTags(items) {
  for (const [id, v] of Object.entries(items)) tagVisible.set(id, v);
  world.traverse((o) => {
    const t = o.userData.tag;
    if (t) o.visible = tagVisible.get(t) !== false;
  });
}

function applyTransform(id, m) {
  const nodes = instNodes.get(id);
  if (!nodes) return;
  for (const g of nodes) {
    g.matrix.fromArray(m);
    g.matrixWorldNeedsUpdate = true;
  }
}

function resetScene() {
  clearContent(world);
  for (const d of defs.values()) for (const part of d.meshes) part.geometry.dispose();
  defs.clear();
  instNodes.clear();
  defNodes.clear();
  pendingParts.clear();
  registry(defNodes, 'root').add(world);
  totalExpected = 0;
}

// ---------------------------------------------------------------------------
// Kamera ve sınırlar
// ---------------------------------------------------------------------------

function setOrthoFrustum() {
  const aspect = window.innerWidth / window.innerHeight;
  orthoCamera.top = orthoHeight / 2;
  orthoCamera.bottom = -orthoHeight / 2;
  orthoCamera.left = (-orthoHeight * aspect) / 2;
  orthoCamera.right = (orthoHeight * aspect) / 2;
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
  camera.position.fromArray(msg.eye);
  controls.target.fromArray(msg.target);
  // Normalde dünya Z'si yukarı; yalnızca tam tepeden bakışta SketchUp'ın
  // kamera yukarı vektörü kullanılır (yoksa yön belirsiz kalır).
  const dir = controls.target.clone().sub(camera.position).normalize();
  if (Math.abs(dir.z) > 0.999) camera.up.fromArray(msg.up);
  else camera.up.set(0, 0, 1);
  if (msg.fov && camera.isPerspectiveCamera) camera.fov = msg.fov;
  camera.updateProjectionMatrix();
  camera.lookAt(controls.target);
}

function worldBounds() {
  world.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(world);
}

function updateBounds() {
  const box = worldBounds();
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const radius = Math.max(size.length() / 2, 1);

  // Güneş gölgesi sahneyi tam kapsasın.
  const dir = new THREE.Vector3(0.55, -0.4, 0.73).normalize();
  sun.target.position.copy(center);
  sun.position.copy(center).addScaledVector(dir, radius * 3);
  const cam = sun.shadow.camera;
  cam.left = -radius; cam.right = radius; cam.top = radius; cam.bottom = -radius;
  cam.near = radius * 0.5; cam.far = radius * 6;
  cam.updateProjectionMatrix();

  ground.position.set(center.x, center.y, box.min.z - 0.001);
  const g = Math.max(radius * 20, 50);
  ground.scale.set(g, g, 1);
  perspCamera.far = Math.max(5000, radius * 50);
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
let shadowsOn = true;

function setStatus(kind, text) {
  statusEl.className = kind;
  $('status-text').textContent = text;
}

function flash(text) {
  flashEl.textContent = text;
  flashEl.classList.add('on');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => flashEl.classList.remove('on'), 1600);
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
  if (follow) send({ t: 'camera' });
});
$('c-shadows').addEventListener('change', (e) => {
  shadowsOn = e.target.checked;
  sun.castShadow = shadowsOn;
  world.traverse((o) => { if (o.isMesh) o.castShadow = shadowsOn; });
});
$('c-ground').addEventListener('change', (e) => { ground.visible = e.target.checked; });
$('b-fit').addEventListener('click', () => { setFollow(false); fitView(); });
$('b-resync').addEventListener('click', () => send({ t: 'resync' }));

function setFollow(v) {
  follow = v;
  $('c-follow').checked = v;
}

// Kullanıcı görüntüleyicide kamerayı kendisi oynatırsa izlemeyi bırak.
controls.addEventListener('start', () => { camera.up.set(0, 0, 1); if (follow) { setFollow(false); flash('Kamera serbest. SketchUp kamerasını izlemek için kutuyu işaretleyin.'); } });

window.addEventListener('resize', () => {
  perspCamera.aspect = window.innerWidth / window.innerHeight;
  perspCamera.updateProjectionMatrix();
  setOrthoFrustum();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------------------
// Bağlantı
// ---------------------------------------------------------------------------

let ws = null;

function send(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function handle(msg) {
  switch (msg.t) {
    case 'hello':
      modelName = msg.model || '-';
      break;
    case 'reset':
      resetScene();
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
    case 'cam':
      applyCamera(msg);
      break;
    case 'ready':
      $('progress').firstElementChild.style.width = '100%';
      setTimeout(() => { $('progress').firstElementChild.style.width = '0'; }, 800);
      updateBounds();
      if (!follow) fitView();
      flash(`Sahne yüklendi: ${fmt(msg.defs)} tanım, ${fmt(msg.tris)} üçgen, ${fmt(msg.ms)} ms`);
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

function frame(now) {
  requestAnimationFrame(frame);
  controls.update();
  if (boundsDirty && now - lastBoundsAt > 500) {
    boundsDirty = false;
    lastBoundsAt = now;
    updateBounds();
    updateStats();
  }
  renderer.render(scene, camera);
  frames++;
  if (now - fpsAt > 1000) {
    $('s-fps').textContent = `${Math.round((frames * 1000) / (now - fpsAt))} fps`;
    frames = 0;
    fpsAt = now;
    updateStats();
  }
}
requestAnimationFrame(frame);

// Test ve hata ayıklama için.
window.lens = { scene, world, defs, instNodes, defNodes, tagVisible, get camera() { return camera; }, controls, fitView };
