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

const REC_FS = /* glsl */`
uniform sampler2D tDepth;
uniform vec2 uTexel;       // tam çözünürlük doku pikseli
uniform float uOrtho;
uniform float uOrthoSpan;
uniform mat4 uViewInv;     // kameranın dünya matrisi
uniform float uGroundZ;    // zemin düzlemi yüksekliği (dünya)
uniform float uRecessH;    // ekran yüksekliği (piksel): arama yarıçapları bunun oranı
// Yakınlık: perspektifte 1/uzaklık, izometride -uzaklık; ikisi de derinliğe doğrusal (uNearAB).
uniform vec2 uNearAB;
float lensNearD(float d) { return uNearAB.x * d + uNearAB.y; }
bool lensIsGround(vec3 vp) { return (uViewInv * vec4(vp, 1.0)).z < uGroundZ + 0.03; }
varying vec2 vUv;
${VIEW_POS}
vec2 snapUv(vec2 uv) { return (floor(uv / uTexel) + 0.5) * uTexel; }
void main() {
  vec2 vUv = snapUv(vUv);
  float d = texture2D(tDepth, vUv).x;
  if (d >= 1.0) { gl_FragColor = vec4(0.0); return; }
  // Mesafe tonu (Özcan 01.12): bir cephenin gerisinde kalan yüz (pencereden görünen duvar)
  // koyulaşır. Düz döşeme, duvar, zemin, gökyüzü değişmez. 0.4.54 ekran ortasına göre
  // tonluyordu (ufukta koyu bant); 0.4.55 kolon, kiriş, koltuk kenarlarında leke yapıyordu.
  vec3 vp = viewPos(vUv, d);
  float rec = 0.0;
  if (!lensIsGround(vp)) {
    // Yakınlık n (perspektifte 1/uzaklık, izometride -uzaklık) düz yüz üzerinde ekranda doğrusal.
    // 1 piksellik derinlik delikleri (üçgen dikişleri) çizgi yapmasın: komşuların en önü.
    float nC = lensNearD(d);
    for (int k = 0; k < 4; k++) {
      vec2 e = k == 0 ? vec2(uTexel.x, 0.0) : (k == 1 ? vec2(-uTexel.x, 0.0) : (k == 2 ? vec2(0.0, uTexel.y) : vec2(0.0, -uTexel.y)));
      float de = texture2D(tDepth, vUv + e).x;
      if (de < 1.0) nC = max(nC, lensNearD(de));
    }
    float den = uOrtho > 0.5 ? uOrthoSpan : nC;
    // Her doğrultuda iki yana 10 adım: öndeki noktaların yakınlığı (n) ve kendi eğimi (g, +yön).
    // Bir yandan i, öbür yandan j noktası aynı düz cepheyse (eğimler birbirini tutar), cephenin
    // merkezdeki değeri ikisi arasında doğrusal: f. Hangi adımın cepheye denk geldiği sonucu
    // değiştirmez (cephe düz), bu yüzden ton kademesiz çıkar. Pencere boşluğu her yandan
    // cepheyle çevrili: 4 doğrultunun en az 3'ünde bulunmalı (sıra kolon, kiriş sayılmaz).
    float lo1 = 1e9, lo2 = 1e9;
    float front = uOrtho > 0.5 ? 0.01 * uOrthoSpan : 0.02 * nC;
    for (int q = 0; q < 4; q++) {
      float ang = float(q) * 0.7854;
      vec2 dirPx = vec2(cos(ang), sin(ang));
      float An[10], Ag[10], Bn[10], Bg[10], Rr[10];
      for (int r = 0; r < 10; r++) {
        // 1,45 katı adımlar: ince cephe şeritleri (pencere üstü) atlanmasın.
        float R = uRecessH * 0.012 * pow(1.46, float(r));
        Rr[r] = R;
        float S = max(2.0, R * 0.15);
        vec2 o = dirPx * R * uTexel, so = dirPx * S * uTexel;
        float da = texture2D(tDepth, vUv + o).x, dab = texture2D(tDepth, vUv + o + so).x;
        float db = texture2D(tDepth, vUv - o).x, dbb = texture2D(tDepth, vUv - o - so).x;
        An[r] = -1e9; Bn[r] = -1e9;
        if (da < 1.0 && dab < 1.0) { float n = lensNearD(da); if (n > nC + front) { An[r] = n; Ag[r] = (lensNearD(dab) - n) / S; } }
        if (db < 1.0 && dbb < 1.0) { float n = lensNearD(db); if (n > nC + front) { Bn[r] = n; Bg[r] = (n - lensNearD(dbb)) / S; } }
      }
      float rq = 0.0;
      for (int i = 0; i < 10; i++) {
        if (An[i] < -1e8) continue;
        for (int j = 0; j < 10; j++) {
          if (Bn[j] < -1e8) continue;
          float L = Rr[i] + Rr[j];
          float f = An[i] + (Bn[j] - An[i]) * Rr[i] / L;
          float tol = uOrtho > 0.5 ? 0.01 * uOrthoSpan : 0.02 * f;
          if (abs(An[i] - Ag[i] * L - Bn[j]) > tol || abs(Bn[j] + Bg[j] * L - An[i]) > tol) continue;
          rq = max(rq, (f - nC) / den);
        }
      }
      if (rq < lo1) { lo2 = lo1; lo1 = rq; } else if (rq < lo2) lo2 = rq;
    }
    rec = lo2;
  }
  // Cephenin %25 gerisi (8 m.deki cephenin 2 m arkası) tam ton; %4 altı hiç.
  gl_FragColor = vec4(vec3(smoothstep(0.04, 0.25, rec)), 1.0);
}`;

const COMP_FS = /* glsl */`
uniform sampler2D tColor;
uniform sampler2D tRec;    // mesafe tonu (yarım çözünürlük)
uniform sampler2D tDepth;
uniform sampler2D tAO;
uniform vec2 uTexel;
uniform float uEdge;   // 0 kapalı, 1 tam
uniform float uAO;     // 0 kapalı, 1 tam
uniform float uOrtho;
uniform float uOrthoSpan;
uniform float uDepthTone;  // 0 kapalı; >0 uzak yüz açılır (pus), <0 uzak yüz koyulaşır
uniform vec3 uHaze;        // pus rengi (sRGB)
varying vec2 vUv;
${VIEW_POS}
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
    // Mesafe tonu: yarım çözünürlükte hesaplanan girinti değeri, derinliğe duyarlı 5x5 yumuşatma.
    float z = -viewPos(vUv, d).z;
    float sum = 0.0, wsum = 0.0;
    for (int i = -2; i <= 2; i++) for (int j = -2; j <= 2; j++) {
      vec2 uv = vUv + vec2(float(i), float(j)) * uTexel * 2.5;
      float zs = viewDist(uv);
      float wt = 1.0 / (1.0 + 400.0 * abs(zs - z) / z);
      sum += texture2D(tRec, uv).r * wt; wsum += wt;
    }
    float a = sum / wsum;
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
        tColor: { value: null }, tDepth: { value: null }, tAO: { value: null }, tRec: { value: null }, uTexel: { value: new THREE.Vector2() },
        uEdge: { value: 0 }, uAO: { value: 0 }, uOrtho: { value: 0 }, uOrthoSpan: { value: 1 }, uDepthTone: { value: 0 }, uHaze: { value: new THREE.Color(0.86, 0.9, 0.95) }, uProjInv: { value: new THREE.Matrix4() },
      },
    });
    this.recMat = new THREE.ShaderMaterial({
      vertexShader: QUAD_VS, fragmentShader: REC_FS, depthTest: false, depthWrite: false,
      uniforms: { tDepth: { value: null }, uTexel: { value: new THREE.Vector2() }, uOrtho: { value: 0 }, uOrthoSpan: { value: 1 }, uViewInv: { value: new THREE.Matrix4() }, uGroundZ: { value: -1e9 }, uRecessH: { value: 900 }, uNearAB: { value: new THREE.Vector2(1, 0) }, uProjInv: { value: new THREE.Matrix4() } },
    });
    this.recScene = new THREE.Scene(); this.recScene.add(new THREE.Mesh(geo, this.recMat));
    this.aoScene = new THREE.Scene(); this.aoScene.add(new THREE.Mesh(geo, this.aoMat));
    this.compScene = new THREE.Scene(); this.compScene.add(new THREE.Mesh(geo, this.compMat));
    this.size = new THREE.Vector2();
  }

  get active() { return this.edges || this.ao || this.depthTone !== 0; }
  /** Sahnenin çizildiği hedef (etkiler kapalıysa ekran, null): gölgelendirici ısıtma aynı hedefle derlesin. */
  hedef() { if (!this.active) return null; this.ensureTargets(); return this.rt; }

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
    if (this.depthTone !== 0) {
      if (!this.recRT) this.recRT = new THREE.WebGLRenderTarget(aw, ah, { depthBuffer: false });
      else if (this.recRT.width !== aw || this.recRT.height !== ah) this.recRT.setSize(aw, ah);
    }
    return [w, h];
  }

  /** Etkiler açıksa sahneyi ara görüntü üzerinden çizer; kapalıysa doğrudan. */
  render(scene, camera) {
    const r = this.renderer;
    if (!this.active) { r.render(scene, camera); return; }
    const [w, h] = this.ensureTargets();
    // Hız testi sayaçları sahne çizimini göstersin (ekrana aktarma geçişi sıfırlamasın).
    // Doğrudan çizimdeki gibi: three sayaçları gölge haritasından sonra sıfırlar (autoReset).
    const autoReset = r.info.autoReset;
    r.setRenderTarget(this.rt);
    r.render(scene, camera);
    r.info.autoReset = false;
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
    c.tRec.value = null;
    if (this.depthTone !== 0) {
      // Mesafe tonu yarım çözünürlükte (ayrı geçiş, sahne yeniden çizilmez; yalnız derinlik okunur).
      const u = this.recMat.uniforms;
      u.tDepth.value = this.rt.depthTexture;
      u.uTexel.value.set(1 / w, 1 / h);
      u.uOrtho.value = ortho;
      u.uOrthoSpan.value = c.uOrthoSpan.value;
      u.uRecessH.value = h;
      u.uViewInv.value.copy(camera.matrixWorld);
      u.uGroundZ.value = this.getGroundZ();
      u.uProjInv.value.copy(projInv);
      // n = A·derinlik + B (derinlik 0..1). Perspektif: 1/uzaklık = (ndc + P10) / P14.
      // İzometri: -uzaklık = görüş z = (ndc - P14) / P10. ndc = 2·derinlik - 1.
      const pe = camera.projectionMatrix.elements;
      if (ortho) u.uNearAB.value.set(2 / pe[10], (-1 - pe[14]) / pe[10]);
      else u.uNearAB.value.set(2 / pe[14], (pe[10] - 1) / pe[14]);
      r.setRenderTarget(this.recRT);
      r.render(this.recScene, this.quadCam);
      r.setRenderTarget(null);
      c.tRec.value = this.recRT.texture;
    }
    c.uProjInv.value.copy(projInv);
    r.render(this.compScene, this.quadCam);
    [ri.calls, ri.triangles, ri.points, ri.lines] = counts;
    r.info.autoReset = autoReset;
  }

  dispose() {
    this.rt?.dispose(); this.rt?.depthTexture?.dispose(); this.aoRT?.dispose(); this.recRT?.dispose();
    this.rt = null; this.aoRT = null; this.recRT = null;
  }
}
