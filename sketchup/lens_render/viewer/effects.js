// Lens - görüntü sonrası etkiler (0.4.54 denemesi, Özcan 01.12: pencere kenarı ile arka duvar
// aynı yöne bakınca ayırt edilemiyor). İkisi de ayrı düğmeli, ikisi de kapalıyken sahne eskisi
// gibi doğrudan ekrana çizilir (hiç maliyet yok).
//  - Kenar çizgisi: öndeki yüzün arkadakiyle buluştuğu yerde (derinlik sıçraması) ince koyu çizgi,
//    SketchUp'taki profil çizgileri gibi.
//  - Girinti gölgesi: pencere içleri, köşe dipleri hafif koyulaşır (derinlikten ortam kapatma).
// Etkiler açıkken sahne önce çok örnekli (MSAA) bir ara görüntüye çizilir, sonra tek geçişte
// ekrana aktarılır.
import * as THREE from 'three';

const QUAD_VS = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// Derinlikten görünüm uzayı konumu (perspektif ve dik kamera için projectionMatrixInverse ile).
const VIEW_POS = /* glsl */`
uniform mat4 uProjInv;
vec3 viewPos(vec2 uv, float d) {
  vec4 p = uProjInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}`;

const AO_FS = /* glsl */`
uniform sampler2D tDepth;
uniform vec2 uTexel;      // tam çözünürlük doku pikseli
uniform float uRadius;    // dünya biriminde (m)
uniform float uProjScale; // 1 m'nin 1 m uzaklıkta kaç piksel olduğu
uniform float uOrtho;
varying vec2 vUv;
${VIEW_POS}
float hash(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); } // düzenli desen vermeyen gürültü
// Derinlik dokusu en yakın piksel okunur: konum da o pikselin ortasından hesaplanmalı, yoksa eğik
// duvarda yarım piksellik kayma sahte karartma (dikey çizgiler) yapıyordu.
vec2 snapUv(vec2 uv) { return (floor(uv / uTexel) + 0.5) * uTexel; }
void main() {
  vec2 vUv = snapUv(vUv);
  float d = texture2D(tDepth, vUv).x;
  if (d >= 1.0) { gl_FragColor = vec4(1.0); return; }
  vec3 P = viewPos(vUv, d);
  vec3 Px = viewPos(vUv + vec2(uTexel.x, 0.0), texture2D(tDepth, vUv + vec2(uTexel.x, 0.0)).x);
  vec3 Py = viewPos(vUv + vec2(0.0, uTexel.y), texture2D(tDepth, vUv + vec2(0.0, uTexel.y)).x);
  vec3 Pxm = viewPos(vUv - vec2(uTexel.x, 0.0), texture2D(tDepth, vUv - vec2(uTexel.x, 0.0)).x);
  vec3 Pym = viewPos(vUv - vec2(0.0, uTexel.y), texture2D(tDepth, vUv - vec2(0.0, uTexel.y)).x);
  // Normal: iki yandan küçük olan fark (kenarda yanlış yüze taşmasın).
  vec3 dx = abs(Px.z - P.z) < abs(P.z - Pxm.z) ? Px - P : P - Pxm;
  vec3 dy = abs(Py.z - P.z) < abs(P.z - Pym.z) ? Py - P : P - Pym;
  vec3 N = normalize(cross(dx, dy));
  if (dot(N, P) > 0.0) N = -N; // kameraya bakan yüz normali
  float rPx = uOrtho > 0.5 ? uRadius * uProjScale : uRadius * uProjScale / max(-P.z, 0.05);
  rPx = min(rPx, 120.0);
  if (rPx < 1.5) { gl_FragColor = vec4(1.0); return; }
  float a0 = hash(gl_FragCoord.xy) * 6.2832;
  float occ = 0.0;
  const int S = 12;
  for (int i = 0; i < S; i++) {
    float t = (float(i) + 0.5) / float(S);
    float ang = a0 + float(i) * 2.3999; // altın açı
    vec2 o = vec2(cos(ang), sin(ang)) * rPx * t * uTexel;
    vec2 uv = snapUv(vUv + o);
    float ds = texture2D(tDepth, uv).x;
    if (ds >= 1.0) continue;
    vec3 v = viewPos(uv, ds) - P;
    float l = length(v);
    float c = dot(v / max(l, 1e-4), N);
    // Aynı düzlemdeki örnekler (c ~ 0) sayılmaz: düz duvar kendini karartmasın.
    // Derinlik basamaklarından doğan sahte karartma: yüzeyden en az uzaklığın %1,5'i kadar önde olmalı.
    if (dot(v, N) < 0.015 * max(-P.z, 1.0)) continue;
    occ += smoothstep(0.25, 0.6, c) * max(0.0, 1.0 - l / uRadius);
  }
  gl_FragColor = vec4(vec3(clamp(1.0 - occ / float(S) * 3.0, 0.0, 1.0)), 1.0);
}`;

const COMP_FS = /* glsl */`
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform sampler2D tAO;
uniform vec2 uTexel;
uniform float uEdge;   // 0 kapalı, 1 tam
uniform float uAO;     // 0 kapalı, 1 tam
uniform float uOrtho;
uniform float uOrthoSpan;
uniform float uDepthTone;  // 0 kapalı; >0 uzak yüz açılır (pus), <0 uzak yüz koyulaşır
uniform vec3 uHaze;        // pus rengi (sRGB)
uniform mat4 uViewInv;     // kameranın dünya matrisi
uniform float uGroundZ;    // zemin düzlemi yüksekliği (dünya)
uniform float uFarDist;    // modelin kameradan en uzak noktası
uniform float uModelDist;  // (kullanılmıyor)
uniform float uRecessH;    // ekran yüksekliği (piksel): arama yarıçapları bunun oranı
bool lensIsGround(vec3 vp) { return (uViewInv * vec4(vp, 1.0)).z < uGroundZ + 0.03; }
varying vec2 vUv;
${VIEW_POS}
// Yakınlık: perspektifte 1/uzaklık, izometride -uzaklık; gökyüzü -1e9.
float lensNear(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  if (d >= 1.0) return -1e9;
  float z = -viewPos(uv, d).z;
  return uOrtho > 0.5 ? -z : 1.0 / z;
}
float viewDist(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  return d >= 1.0 ? 1e9 : -viewPos(uv, d).z;
}
void main() {
  vec4 col = texture2D(tColor, vUv);
  float d = texture2D(tDepth, vUv).x;
  float k = 1.0;
  if (d < 1.0) {
    float z = -viewPos(vUv, d).z;
    if (uEdge > 0.0) {
      // Öndeki yüzün kenarı: komşulardan biri belirgin daha uzaksa (derinlik sıçraması) çizgi.
      // 1/uzaklık düzlem üzerinde ekranda doğrusal: ikinci türev düz yüzde ~0, sıçramada büyük.
      float zl = viewDist(vUv - vec2(uTexel.x, 0.0)), zr = viewDist(vUv + vec2(uTexel.x, 0.0));
      float zd = viewDist(vUv - vec2(0.0, uTexel.y)), zu = viewDist(vUv + vec2(0.0, uTexel.y));
      float e;
      if (uOrtho > 0.5) {
        float j = max(max(zl + zr - 2.0 * z, 0.0), max(zd + zu - 2.0 * z, 0.0));
        e = smoothstep(0.004, 0.012, j / uOrthoSpan);
      } else {
        float w = 1.0 / z;
        float j = max(max(2.0 * w - 1.0 / zl - 1.0 / zr, 0.0), max(2.0 * w - 1.0 / zd - 1.0 / zu, 0.0)) / w;
        e = smoothstep(0.01, 0.04, j);
        e *= 1.0 - smoothstep(250.0, 600.0, z); // uzakta derinlik hassasiyeti düşer
      }
      k *= 1.0 - 0.8 * uEdge * e;
    }
    if (uAO > 0.0) {
      // Yarım çözünürlüklü girinti gölgesi, derinliğe duyarlı 3x3 yumuşatma.
      float sum = 0.0, wsum = 0.0;
      for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
        vec2 uv = vUv + vec2(float(i), float(j)) * uTexel * 2.0;
        float zs = viewDist(uv);
        float wt = 1.0 / (1.0 + 40.0 * abs(zs - z) / z);
        sum += texture2D(tAO, uv).r * wt; wsum += wt;
      }
      k *= mix(1.0, clamp(sum / wsum, 0.0, 1.0), uAO);
    }
  }
  vec3 rgb = col.rgb * k;
  if (uDepthTone != 0.0 && d < 1.0) {
    // Mesafe tonu (Özcan 01.12, 0.4.55): çevresindeki yüzlerden daha geride kalan yüz koyulaşır.
    // Pencereden görünen arka duvar, etrafındaki pencere kenarından uzak: koyu. Düz döşeme ya da
    // duvar (uzaklığı kademeli artsa da) çevresinden geride değil: değişmez. 0.4.54'te ekran
    // ortasına göre tonlanıyordu; ön plandaki döşeme ve ufuktaki zemin de kararıyordu.
    // Karşılıklı iki komşunun ikisi de merkezden öndeyse yüz çukurda (geride) kalıyor demektir.
    vec3 vp = viewPos(vUv, d);
    float rec = 0.0;
    if (!lensIsGround(vp)) {
      // Yakınlık n: perspektifte 1/uzaklık, izometride -uzaklık. İkisi de düz yüz üzerinde
      // ekranda doğrusal; yüzün kendi düzlemini komşulara uzatıp (eğim) beklenen n bulunur.
      // Bir komşu bu düzlemden öndeyse yüzün önünde bir şey var demektir. Eğik duvarın kendi
      // yakın ucu (0.4.55 ilk deneme: duvar dibi kararıyordu) böylece sayılmaz.
      float nC = lensNear(vUv);
      vec2 tx = vec2(uTexel.x * 2.0, 0.0), ty = vec2(0.0, uTexel.y * 2.0);
      float a1 = nC - lensNear(vUv - tx), a2 = lensNear(vUv + tx) - nC;
      float b1 = nC - lensNear(vUv - ty), b2 = lensNear(vUv + ty) - nC;
      // Kenarda iki yandan küçük olan (aynı yüzde kalan) fark alınır; 2 piksel adım.
      vec2 g = vec2(abs(a1) < abs(a2) ? a1 : a2, abs(b1) < abs(b2) ? b1 : b2) * 0.5;
      float den = uOrtho > 0.5 ? uOrthoSpan : nC;
      // 6 doğrultu (30° adım); her doğrultuda iki yöne 5 adım yürünür, her yönde düzlemin en
      // önünde kalan nokta alınır. İki yönde de öndeyse (pencere çerçevesi) yüz çukurdadır.
      for (int q = 0; q < 6; q++) {
        float ang = float(q) * 0.5236;
        vec2 dirPx = vec2(cos(ang), sin(ang)) * uRecessH;
        float m1 = -1e9, m2 = -1e9;
        for (int r = 0; r < 5; r++) {
          float R = r == 0 ? 0.015 : (r == 1 ? 0.04 : (r == 2 ? 0.08 : (r == 3 ? 0.14 : 0.22)));
          vec2 op = dirPx * R, o = op * uTexel;
          float pr = dot(g, op);
          float n1 = lensNear(vUv + o), n2 = lensNear(vUv - o);
          if (n1 > -1e8) m1 = max(m1, n1 - (nC + pr));
          if (n2 > -1e8) m2 = max(m2, n2 - (nC - pr));
        }
        rec = max(rec, min(m1, m2) / den);
      }
    }
    // %30 geride (8 m.deki kenarın 2,4 m arkası) tam ton; %8 altı (eğik duvar, iç köşe) hiç.
    float a = smoothstep(0.08, 0.3, rec);
    if (uDepthTone > 0.0) rgb = mix(rgb, uHaze, a * uDepthTone);
    else rgb *= 1.0 + a * uDepthTone;
  }
  // Ara görüntü ekranın birebir aynısı (sRGB, ton eşlemeli): yalnız tonlanır.
  gl_FragColor = vec4(rgb, col.a);
}`;

export class Effects {
  constructor(renderer) {
    this.renderer = renderer;
    this.edges = false;
    this.ao = false;
    this.edgeStrength = 1;
    this.aoStrength = 1;
    this.aoRadius = 0.5;
    this.depthTone = 0; // mesafe tonu gücü
    this.getBox = () => null;     // model kutusu (viewer verir)
    this.getGroundZ = () => -1e9; // zemin düzlemi
    this.rt = null;
    this.aoRT = null;
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const geo = new THREE.PlaneGeometry(2, 2);
    this.aoMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VS, fragmentShader: AO_FS, depthTest: false, depthWrite: false,
      uniforms: { tDepth: { value: null }, uTexel: { value: new THREE.Vector2() }, uRadius: { value: 0.5 }, uProjScale: { value: 1 }, uOrtho: { value: 0 }, uProjInv: { value: new THREE.Matrix4() } },
    });
    this.compMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VS, fragmentShader: COMP_FS, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: {
        tColor: { value: null }, tDepth: { value: null }, tAO: { value: null }, uTexel: { value: new THREE.Vector2() },
        uEdge: { value: 0 }, uAO: { value: 0 }, uOrtho: { value: 0 }, uOrthoSpan: { value: 1 }, uDepthTone: { value: 0 }, uHaze: { value: new THREE.Color(0.86, 0.9, 0.95) }, uViewInv: { value: new THREE.Matrix4() }, uGroundZ: { value: -1e9 }, uFarDist: { value: 1e9 }, uModelDist: { value: 10 }, uRecessH: { value: 900 }, uProjInv: { value: new THREE.Matrix4() },
      },
    });
    this.aoScene = new THREE.Scene(); this.aoScene.add(new THREE.Mesh(geo, this.aoMat));
    this.compScene = new THREE.Scene(); this.compScene.add(new THREE.Mesh(geo, this.compMat));
    this.size = new THREE.Vector2();
  }

  get active() { return this.edges || this.ao || this.depthTone !== 0; }

  ensureTargets() {
    const s = this.renderer.getDrawingBufferSize(this.size);
    const w = Math.max(1, s.x), h = Math.max(1, s.y);
    if (!this.rt) {
      const depth = new THREE.DepthTexture(w, h, THREE.FloatType);
      this.rt = new THREE.WebGLRenderTarget(w, h, { samples: 4, colorSpace: THREE.SRGBColorSpace, depthTexture: depth });
      // Ekranla birebir aynı renk: three, XR hedefinde olduğu gibi gölgelendiricide sRGB'ye çevirip
      // ton eşler, değerleri olduğu gibi (RGBA8) saklar; saydam yüzeyler de ekrandaki gibi karışır.
      // Doğrusal ara görüntüde cam, gök ve zemin gölge katmanı farklı (açık) görünüyordu.
      this.rt.isXRRenderTarget = true;
      this.rt.texture.internalFormat = 'RGBA8';
    } else if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    const aw = Math.max(1, w >> 1), ah = Math.max(1, h >> 1);
    if (this.ao) {
      if (!this.aoRT) this.aoRT = new THREE.WebGLRenderTarget(aw, ah, { depthBuffer: false });
      else if (this.aoRT.width !== aw || this.aoRT.height !== ah) this.aoRT.setSize(aw, ah);
    }
    return [w, h];
  }

  /** Etkiler açıksa sahneyi ara görüntü üzerinden çizer; kapalıysa doğrudan. */
  render(scene, camera) {
    const r = this.renderer;
    if (!this.active) { r.render(scene, camera); return; }
    const [w, h] = this.ensureTargets();
    // Hız testi sayaçları sahne çizimini göstersin (ekrana aktarma geçişi sıfırlamasın).
    const autoReset = r.info.autoReset;
    r.info.reset();
    r.info.autoReset = false;
    r.setRenderTarget(this.rt);
    r.render(scene, camera);
    const ri = r.info.render;
    const counts = [ri.calls, ri.triangles, ri.points, ri.lines];
    const ortho = camera.isOrthographicCamera ? 1 : 0;
    const projInv = camera.projectionMatrixInverse;
    if (this.ao) {
      const u = this.aoMat.uniforms;
      u.tDepth.value = this.rt.depthTexture;
      u.uTexel.value.set(1 / w, 1 / h);
      u.uRadius.value = this.aoRadius;
      u.uOrtho.value = ortho;
      u.uProjInv.value.copy(projInv);
      // 1 m'nin ekranda kaç (tam çözünürlük) piksel olduğu: perspektifte 1 m uzaklıkta.
      u.uProjScale.value = ortho ? h / ((camera.top - camera.bottom) / camera.zoom) : h / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
      r.setRenderTarget(this.aoRT);
      r.render(this.aoScene, this.quadCam);
    }
    r.setRenderTarget(null);
    const c = this.compMat.uniforms;
    c.tColor.value = this.rt.texture;
    c.tDepth.value = this.rt.depthTexture;
    c.tAO.value = this.ao ? this.aoRT.texture : null;
    c.uTexel.value.set(1 / w, 1 / h);
    c.uEdge.value = this.edges ? this.edgeStrength : 0;
    c.uAO.value = this.ao ? this.aoStrength : 0;
    c.uOrtho.value = ortho;
    c.uOrthoSpan.value = ortho ? (camera.top - camera.bottom) / camera.zoom : 1;
    c.uDepthTone.value = this.depthTone;
    c.uRecessH.value = h;
    if (this.depthTone !== 0) {
      c.uViewInv.value.copy(camera.matrixWorld);
      c.uGroundZ.value = this.getGroundZ();
      const box = this.getBox();
      if (box && !box.isEmpty()) {
        const p = camera.position;
        const dx = Math.max(Math.abs(p.x - box.min.x), Math.abs(p.x - box.max.x));
        const dy = Math.max(Math.abs(p.y - box.min.y), Math.abs(p.y - box.max.y));
        const dz = Math.max(Math.abs(p.z - box.min.z), Math.abs(p.z - box.max.z));
        c.uFarDist.value = Math.hypot(dx, dy, dz);
        c.uModelDist.value = Math.max(0.5, box.getCenter(this._v || (this._v = new THREE.Vector3())).distanceTo(p));
      } else { c.uFarDist.value = 1e9; c.uModelDist.value = 10; }
    }
    c.uProjInv.value.copy(projInv);
    r.render(this.compScene, this.quadCam);
    [ri.calls, ri.triangles, ri.points, ri.lines] = counts;
    r.info.autoReset = autoReset;
  }

  dispose() {
    this.rt?.dispose(); this.rt?.depthTexture?.dispose(); this.aoRT?.dispose();
    this.rt = null; this.aoRT = null;
  }
}
