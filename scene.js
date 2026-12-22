import * as THREE from 'three';
import { OrbitControls } from './lib/controls/OrbitControls.js';
import { EffectComposer } from './lib/postprocessing/EffectComposer.js';
import { RenderPass } from './lib/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './lib/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './lib/postprocessing/OutputPass.js';
import { Pip } from './pip.js?v=19';

// Small seeded random so the scene looks the same on every visit
let seed = 11;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const rr = (a, b) => a + rand() * (b - a);

function softDot(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, inner); gr.addColorStop(0.35, inner.replace(/[\d.]+\)$/, '0.55)')); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

function noiseTex(size, fn, repeat) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = fn(x, y), i = (y * size + x) * 4;
    img.data[i] = v[0]; img.data[i + 1] = v[1]; img.data[i + 2] = v[2]; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); return t;
}


// ---------- procedural textures (tileable noise, bark, stone, ember bed) ----------
function hash2(x, y, sd) { let h = (x * 374761393 + y * 668265263 + sd * 982451653) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
function vnoise(x, y, px, py, sd) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const w = (a, p) => ((a % p) + p) % p;
  const a = hash2(w(xi, px), w(yi, py), sd), b = hash2(w(xi + 1, px), w(yi, py), sd), c = hash2(w(xi, px), w(yi + 1, py), sd), d = hash2(w(xi + 1, px), w(yi + 1, py), sd);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm2(x, y, px, py, sd, oct = 5) { let t = 0, amp = 0.5, f = 1, n = 0; for (let i = 0; i < oct; i++) { t += amp * vnoise(x * f, y * f, px * f, py * f, sd + i * 17); n += amp; amp *= 0.5; f *= 2; } return t / n; }
function makeTex(size, fill, srgb) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'), img = g.createImageData(size, size);
  fill(img.data, size); g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
function normalFrom(hgt, size, strength) {
  return makeTex(size, (d) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const H = (a, b) => hgt[((b + size) % size) * size + ((a + size) % size)];
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength, dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
      d[i] = (-dx / l * 0.5 + 0.5) * 255; d[i + 1] = (dy / l * 0.5 + 0.5) * 255; d[i + 2] = (1 / l * 0.5 + 0.5) * 255; d[i + 3] = 255;
    }
  }, false);
}
function barkSet(size, charred) {
  const hgt = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    const warp = fbm2(u * 3, v * 2, 3, 2, 3, 4);
    const col = u * 11 + (warp - 0.5) * 2.2;                 // wavy fissures running along the log
    const dl = Math.abs(col - Math.round(col)) * 2;          // 0 in a fissure, 1 mid-plate
    const wid = 0.12 + fbm2(u * 11, v * 3, 11, 3, 5, 2) * 0.25;
    const plate = Math.min(1, Math.max(0, (dl - wid) / 0.18));
    const row = v * 7 + fbm2(u * 5, v * 3, 5, 3, 9, 3) * 2.5, dr = Math.abs(row - Math.round(row)) * 2;
    const brk = (hash2(Math.round(col), Math.round(row), 4) > 0.55 && dr < 0.07) ? 0.35 : 1;  // some plates split across
    const fine = fbm2(u * 64, v * 16, 64, 16, 11, 3);
    hgt[y * size + x] = Math.pow(plate, 0.6) * brk * 0.8 + fine * 0.2;
  }
  const map = makeTex(size, d => { for (let i = 0; i < size * size; i++) { const h = hgt[i], k = i * 4;
    if (charred) { const v = 10 + h * 38; d[k] = v * 1.05; d[k + 1] = v * 0.85; d[k + 2] = v * 0.75; }
    else { const v = 14 + h * 105, grey = h * h * 40; d[k] = v * 0.86 + grey; d[k + 1] = v * 0.66 + grey; d[k + 2] = v * 0.5 + grey; }
    d[k + 3] = 255; } }, true);
  const emis = charred ? makeTex(size, d => { for (let i = 0; i < size * size; i++) { const h = hgt[i], k = i * 4, e = Math.max(0, 0.26 - h) / 0.26; const v = Math.pow(e, 1.5) * 255; d[k] = v; d[k + 1] = v * 0.32; d[k + 2] = v * 0.06; d[k + 3] = 255; } }, true) : null;
  return { map, normal: normalFrom(hgt, size, 9), emis };
}
function stoneSet(size) {
  const hgt = new Float32Array(size * size);
  const map = makeTex(size, d => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, n = fbm2(u * 6, v * 6, 6, 6, 21, 5), sp = hash2(x, y, 5), i = y * size + x, k = i * 4;
    hgt[i] = n + (sp > 0.97 ? 0.15 : 0);
    let c = 48 + n * 62; if (sp > 0.985) c += 60; if (sp < 0.02) c -= 40;
    d[k] = c * 0.95; d[k + 1] = c * 0.97; d[k + 2] = c * 1.04; d[k + 3] = 255; } }, true);
  return { map, normal: normalFrom(hgt, size, 7) };
}
function emberBed(size) {
  const pts = Array.from({ length: 70 }, (_, i) => [hash2(i, 1, 9) * size, hash2(i, 2, 9) * size]);
  return makeTex(size, d => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let a = 1e9, b = 1e9; for (const [px, py] of pts) { const q = Math.hypot(x - px, y - py); if (q < a) { b = a; a = q; } else if (q < b) b = q; }
    const edge = Math.max(0, 1 - (b - a) / 5), n = fbm2(x / size * 8, y / size * 8, 8, 8, 31, 3);
    const r = Math.hypot(x - size / 2, y - size / 2) / (size / 2), fall = Math.max(0, 1 - r * r);
    const e = Math.min(1, (edge * 0.9 + Math.max(0, n - 0.5) * 1.6) * fall), k = (y * size + x) * 4;
    d[k] = 255 * e; d[k + 1] = 90 * e * e; d[k + 2] = 18 * e * e * e; d[k + 3] = 255; } }, true);
}
function ringTex(size) {
  return makeTex(size, d => { for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = x - size / 2, dy = y - size / 2, r = Math.hypot(dx, dy) / (size / 2), a = Math.atan2(dy, dx);
    const ring = 0.5 + 0.5 * Math.sin((r + fbm2(a / 6.283 * 8 + 8, r * 2, 8, 2, 41, 2) * 0.06) * 70), k = (y * size + x) * 4;
    const bark = r > 0.9 ? 0.35 : 1, c = (150 + ring * 40) * bark;
    d[k] = c; d[k + 1] = c * 0.75; d[k + 2] = c * 0.5; d[k + 3] = 255; } }, true);
}
const groundH = (x, z) => { const d = Math.hypot(x, z); let y = Math.sin(x * 0.18) * Math.cos(z * 0.15) * 0.35 + Math.sin(x * 0.05 + z * 0.07) * 0.9 + Math.sin(x * 0.6 + z * 0.4) * 0.04; y *= THREE.MathUtils.smoothstep(d, 3, 14); y -= Math.max(0, 1.3 - d) * 0.12; return y; };

const NOISE_GLSL = `
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),u.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),u.x),u.y);}
float fbm(vec2 p){float v=0.,a=.5;for(int i=0;i<5;i++){v+=a*noise(p);p*=2.03;a*=.5;}return v;}
`;

export function startScene(canvas, opts = {}) {
  const reduced = !!opts.reduced;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  // Quality: start lighter on modest phones, then step down further if the frame rate drops.
  const coarse = matchMedia('(pointer: coarse)').matches, cores = navigator.hardwareConcurrency || 4, mem = navigator.deviceMemory || 4;
  const saveData = navigator.connection && navigator.connection.saveData;
  let tier = saveData || (coarse && (cores <= 4 || mem <= 3)) ? 0 : coarse ? 1 : 2;   // 0 low, 1 medium, 2 high
  const DPR = devicePixelRatio || 1;
  renderer.setPixelRatio(Math.min(DPR, [1, 1.3, 1.75][tier]));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0b1526, 0.03);

  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400);
  camera.position.set(4.9, 2.3, 6.0);

  // ---------- sky ----------
  const sky = new THREE.Mesh(new THREE.SphereGeometry(200, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTime: { value: 0 } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: NOISE_GLSL + `varying vec3 vDir; uniform float uTime;
      void main(){
        float h = clamp(vDir.y, -0.1, 1.);
        vec3 col = mix(vec3(0.07,0.11,0.2), vec3(0.015,0.025,0.06), pow(max(h,0.), .55));
        vec2 sp = vec2(atan(vDir.z, vDir.x)*60., vDir.y*120.);
        vec2 cell = floor(sp); vec2 f = fract(sp)-.5;
        float r = hash(cell);
        float star = step(.985, r) * smoothstep(.12, .0, length(f)) * smoothstep(0.02, .25, h);
        star *= .6 + .4*sin(uTime*2. + r*60.);
        col += vec3(.85,.9,1.) * star * 1.4;
        gl_FragColor = vec4(col, 1.);
      }`
  }));
  scene.add(sky);

  const moon = new THREE.Mesh(new THREE.SphereGeometry(5, 32, 16), new THREE.MeshBasicMaterial({ color: 0xdfe7ff, fog: false }));
  moon.position.set(-90, 62, -130); moon.material.color.multiplyScalar(2.2); scene.add(moon);

  // ---------- lights ----------
  scene.add(new THREE.HemisphereLight(0x3b5590, 0x0a0f1a, 0.55));
  const moonLight = new THREE.DirectionalLight(0xa9bfff, 0.55);
  moonLight.position.set(-30, 40, -25); scene.add(moonLight);

  const fire = new THREE.PointLight(0xff7a2a, 20, 0, 2);
  fire.position.set(0, 1.7, 0); fire.castShadow = true;
  fire.shadow.mapSize.set(1024, 1024); fire.shadow.bias = -0.002; fire.shadow.radius = 4;
  scene.add(fire);
  const fireFill = new THREE.PointLight(0xffa25a, 6, 0, 2); fireFill.position.set(0, 0.35, 0); scene.add(fireFill);

  // ---------- snow ground ----------
  const snowBump = noiseTex(256, () => { const v = 200 + rand() * 55; return [v, v, v]; }, [60, 60]);
  const gGeo = new THREE.PlaneGeometry(240, 240, 220, 220); gGeo.rotateX(-Math.PI / 2);
  const pos = gGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), d = Math.hypot(x, z);
    let y = Math.sin(x * 0.18) * Math.cos(z * 0.15) * 0.35 + Math.sin(x * 0.05 + z * 0.07) * 0.9 + Math.sin(x * 0.6 + z * 0.4) * 0.04;
    y *= THREE.MathUtils.smoothstep(d, 3, 14);
    y -= Math.max(0, 1.3 - d) * 0.12; // shallow bowl for the fire pit
    pos.setY(i, y);
  }
  gGeo.computeVertexNormals();
  const ground = new THREE.Mesh(gGeo, new THREE.MeshStandardMaterial({ color: 0xe9eef8, roughness: 0.7, metalness: 0, bumpMap: snowBump, bumpScale: 0.6 }));
  ground.receiveShadow = true; scene.add(ground);
  // warm firelight pooling on the snow
  const poolG = new THREE.RingGeometry(0.01, 6.5, 96, 32); poolG.rotateX(-Math.PI / 2);
  { const pp = poolG.attributes.position; for (let k = 0; k < pp.count; k++) pp.setY(k, groundH(pp.getX(k), pp.getZ(k)) + 0.015); }
  const pool = new THREE.Mesh(poolG, new THREE.MeshBasicMaterial({ map: softDot('rgba(255,150,70,1)', 'rgba(255,110,40,0)'), transparent: true, opacity: 0.42, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2 }));
  pool.renderOrder = 1; scene.add(pool);

  // sparkle in the snow
  {
    const n = 2500, g = new THREE.BufferGeometry(), a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const r = Math.sqrt(rand()) * 16 + 1.2, t = rand() * 6.283; a[i * 3] = Math.cos(t) * r; a[i * 3 + 1] = 0.03; a[i * 3 + 2] = Math.sin(t) * r; }
    for (let i = 0; i < n; i++) { const x = a[i * 3], z = a[i * 3 + 2], d = Math.hypot(x, z); let y = Math.sin(x * 0.18) * Math.cos(z * 0.15) * 0.35 + Math.sin(x * 0.05 + z * 0.07) * 0.9; a[i * 3 + 1] = y * THREE.MathUtils.smoothstep(d, 3, 14) + 0.02; }
    g.setAttribute('position', new THREE.BufferAttribute(a, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 0.025, color: 0xffffff, transparent: true, opacity: 0.8, map: softDot(), depthWrite: false, blending: THREE.AdditiveBlending })));
  }

  // ---------- fire pit ----------
  const stoneTex = stoneSet(256);
  const stoneMat = new THREE.MeshStandardMaterial({ map: stoneTex.map, normalMap: stoneTex.normal, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.88, vertexColors: true });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xf2f5fb, roughness: 0.75 });
  for (let i = 0; i < 15; i++) {
    const g = new THREE.SphereGeometry(0.26, 28, 20), p = g.attributes.position, ph = rand() * 10;
    for (let k = 0; k < p.count; k++) { const x = p.getX(k), y = p.getY(k), z = p.getZ(k); const s = 1 + 0.16 * Math.sin(x * 11 + ph) * Math.cos(z * 9 - ph) + 0.08 * Math.sin(y * 17 + ph * 2) + 0.03 * Math.sin(x * 37 + z * 29 + ph); p.setXYZ(k, x * s, y * s, z * s); }
    // bake scale and tilt so the top of each stone can catch a dusting of snow
    g.scale(rr(1, 1.3), rr(0.6, 0.85), rr(0.9, 1.2)); g.rotateX(rand() * 0.6 - 0.3); g.rotateY(rand() * 6); g.rotateZ(rand() * 0.6 - 0.3);
    g.computeVertexNormals();
    const nrm = g.attributes.normal, col = new Float32Array(p.count * 3), tint = 0.75 + rand() * 0.35, warm = rand() * 0.08;
    for (let k = 0; k < p.count; k++) { const sn = THREE.MathUtils.smoothstep(nrm.getY(k), 0.75, 0.95) * 0.45; const bx = tint + warm, by = tint, bz = tint - warm * 0.5; col[k * 3] = bx + (2.6 - bx) * sn; col[k * 3 + 1] = by + (2.65 - by) * sn; col[k * 3 + 2] = bz + (2.8 - bz) * sn; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.Mesh(g, stoneMat), t = i / 15 * Math.PI * 2;
    m.position.set(Math.cos(t) * 1.15, 0.05, Math.sin(t) * 1.15);
    m.castShadow = m.receiveShadow = true; scene.add(m);
    rand();
  }
  const bedTex = emberBed(256);
  const ashMat = new THREE.MeshStandardMaterial({ color: 0x1b1512, roughness: 1, emissive: 0xffffff, emissiveMap: bedTex, emissiveIntensity: 1.6 });
  const ash = new THREE.Mesh(new THREE.CircleGeometry(1.05, 48), ashMat);
  ash.rotation.x = -Math.PI / 2; ash.position.y = 0.0; ash.receiveShadow = true; scene.add(ash);

  const bk = barkSet(tier ? 512 : 256, false), ch = barkSet(tier ? 256 : 128, true);
  bk.map.repeat.set(2, 1); bk.normal.repeat.set(2, 1);
  const logMat = new THREE.MeshStandardMaterial({ map: bk.map, normalMap: bk.normal, normalScale: new THREE.Vector2(1.8, 1.8), roughness: 0.93 });
  const burntMat = new THREE.MeshStandardMaterial({ map: ch.map, normalMap: ch.normal, roughness: 1 });
  const charMat = new THREE.MeshStandardMaterial({ map: ch.map, normalMap: ch.normal, roughness: 1, emissive: 0xffffff, emissiveMap: ch.emis, emissiveIntensity: 1.4 });
  const logs = [];
  const UP = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 7; i++) {
    const t = i / 7 * Math.PI * 2 + 0.3;
    const a = new THREE.Vector3(Math.cos(t) * 0.62, -0.05, Math.sin(t) * 0.62);
    const b = new THREE.Vector3(Math.cos(t + 0.5) * 0.07, 1.0, Math.sin(t + 0.5) * 0.07);
    const dir = b.clone().sub(a), len = dir.length();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.085, len, 18, 6), burntMat);
    m.position.copy(a).add(b).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(UP, dir.normalize());
    m.castShadow = true; scene.add(m);
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.075, len * 0.45, 18, 4), charMat);
    tip.position.y = -len * 0.18; tip.scale.setScalar(1.06); m.add(tip); logs.push(tip);
  }
  for (let i = 0; i < 2; i++) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 1.6, 24, 6), charMat);
    m.rotation.z = Math.PI / 2; m.rotation.y = i ? 0.9 : -0.6; m.position.y = 0.02; m.castShadow = true; scene.add(m);
  }
  const coalMat = new THREE.MeshStandardMaterial({ color: 0x2a0f05, emissive: 0xff5a14, emissiveIntensity: 2.2, roughness: 1 });
  const coals = [];
  for (let i = 0; i < 40; i++) {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(rr(0.035, 0.09), 1), coalMat.clone());
    const r = Math.sqrt(rand()) * 0.55, t = rand() * 6.283; m.position.set(Math.cos(t) * r, 0.02, Math.sin(t) * r); m.rotation.set(rand() * 6, rand() * 6, 0);
    coals.push(m); scene.add(m);
  }

  // ---------- flames ----------
  const flameMat = (seedV, scale) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
    uniforms: { uTime: { value: 0 }, uSeed: { value: seedV }, uI: { value: scale } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: NOISE_GLSL + `varying vec2 vUv; uniform float uTime, uSeed, uI;
      void main(){
        vec2 uv = vUv; vec2 p = vec2((uv.x-.5)*2., uv.y);
        float n  = fbm(vec2(p.x*2.6+uSeed, p.y*2.2 - uTime*1.8));
        float tg = fbm(vec2(p.x*4.0-uSeed, p.y*2.4 - uTime*3.1));
        float sway = (n-.5)*1.0*uv.y + sin(uTime*1.3+uSeed)*0.05*uv.y;
        float w = 0.85*pow(max(1.-uv.y,0.), 1.25) + 0.03;
        float d = abs(p.x + sway) / w;
        float body = 1. - smoothstep(0.1, 1.05, d + (tg-.5)*0.45);
        float lift = tg*1.9 + n*0.7 - uv.y*1.35 - 0.12;
        float base = smoothstep(0.0, 0.1, uv.y);
        float f = clamp(body*base*clamp(lift*2.2,0.,1.), 0., 1.);
        f = smoothstep(0.02, 0.95, f);
        vec3 col = mix(vec3(.45,.03,.0), vec3(.95,.22,.02), smoothstep(.02,.35,f));
        col = mix(col, vec3(1.,.48,.08), smoothstep(.35,.75,f));
        col = mix(col, vec3(1.,.78,.4), smoothstep(.85,1.,f));
        gl_FragColor = vec4(col*f*uI, f);
      }`
  });
  const flames = [];
  [[1.7, 2.8, 0.0, 0, 0.8], [1.3, 2.3, 0.22, 3.1, 0.65], [1.2, 2.1, -0.22, 5.7, 0.65]].forEach(([w, h, off, s, i]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), flameMat(s, i));
    m.position.set(off, h / 2 + 0.05, off * 0.5); m.userData.off = off; m.userData.y0 = m.position.y; flames.push(m); scene.add(m);
  });
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot('rgba(255,140,60,1)', 'rgba(255,90,20,0)'), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.scale.set(4.5, 4.5, 1); glow.position.y = 0.7; scene.add(glow);

  // ---------- embers ----------
  const EN = 220, eg = new THREE.BufferGeometry(), ep = new Float32Array(EN * 3), ec = new Float32Array(EN * 3), life = [];
  const resetEmber = i => { ep[i * 3] = rr(-0.3, 0.3); ep[i * 3 + 1] = rr(0.1, 0.8); ep[i * 3 + 2] = rr(-0.3, 0.3); life[i] = { t: 0, max: rr(1.5, 4), vy: rr(0.6, 1.6), ph: rand() * 6, sx: rr(-0.25, 0.25) }; };
  for (let i = 0; i < EN; i++) { resetEmber(i); life[i].t = rand() * life[i].max; }
  eg.setAttribute('position', new THREE.BufferAttribute(ep, 3)); eg.setAttribute('color', new THREE.BufferAttribute(ec, 3));
  const embers = new THREE.Points(eg, new THREE.PointsMaterial({ size: 0.05, map: softDot(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  scene.add(embers);

  // ---------- smoke ----------
  const SN = 40, sg = new THREE.BufferGeometry(), sp = new Float32Array(SN * 3), sl = [];
  const resetSmoke = i => { sp[i * 3] = rr(-0.2, 0.2); sp[i * 3 + 1] = rr(2.0, 2.6); sp[i * 3 + 2] = rr(-0.2, 0.2); sl[i] = { t: 0, max: rr(5, 9), sx: rr(-0.15, 0.25) }; };
  for (let i = 0; i < SN; i++) { resetSmoke(i); sl[i].t = rand() * sl[i].max; }
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const smoke = new THREE.Points(sg, new THREE.PointsMaterial({ size: 1.6, map: softDot('rgba(90,95,110,1)', 'rgba(90,95,110,0)'), transparent: true, opacity: 0.05, depthWrite: false }));
  scene.add(smoke);

  // ---------- falling snow ----------
  const FN = 3500, fg = new THREE.BufferGeometry(), fp = new Float32Array(FN * 3), fs = new Float32Array(FN);
  for (let i = 0; i < FN; i++) { fp[i * 3] = rr(-30, 30); fp[i * 3 + 1] = rr(0, 22); fp[i * 3 + 2] = rr(-30, 30); fs[i] = rr(0.4, 1); }
  fg.setAttribute('position', new THREE.BufferAttribute(fp, 3));
  const flakes = new THREE.Points(fg, new THREE.PointsMaterial({ size: 0.07, map: softDot(), transparent: true, opacity: 0.9, depthWrite: false, color: 0xeef3ff }));
  scene.add(flakes);

  // ---------- pine forest ----------
  const tiers = [[1.15, 1.9, 1.25], [0.92, 1.7, 2.0], [0.68, 1.45, 2.75], [0.42, 1.15, 3.45]];
  const pineMat = new THREE.MeshStandardMaterial({ color: 0x1f4a35, roughness: 1, flatShading: true });
  const jag = (g, amt) => { const p = g.attributes.position; for (let k = 0; k < p.count; k++) { const x = p.getX(k), z = p.getZ(k), r = Math.hypot(x, z); if (r > 0.05) { const f = 1 + (((k * 7919) % 13) / 13 - 0.5) * amt; p.setX(k, x * f); p.setZ(k, z * f); } } g.computeVertexNormals(); return g; };
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3a2618, roughness: 1 });
  const trees = [];
  for (let i = 0; i < 90; i++) {
    const t = rand() * 6.283, r = i < 14 ? rr(8.5, 13) : rr(13, 50);
    const x = Math.cos(t) * r, z = Math.sin(t) * r, s = rr(0.9, 2.1) * (r > 20 ? 1.4 : 1);
    trees.push([x, z, s, rand() * 6]);
  }
  const N = trees.length, dummy = new THREE.Object3D();
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.18, 1.2, 8), trunkMat, N);
  trunk.castShadow = true; scene.add(trunk);
  tiers.forEach(([rad, h, y]) => {
    const green = new THREE.InstancedMesh(jag(new THREE.ConeGeometry(rad, h, 18, 2), 0.35), pineMat, N);
    const cap = new THREE.InstancedMesh(jag(new THREE.ConeGeometry(rad * 0.8, h * 0.42, 18, 1), 0.3), snowMat, N);
    green.castShadow = true; green.receiveShadow = true; cap.receiveShadow = true;
    trees.forEach(([x, z, s, rot], k) => {
      const gy = Math.sin(x * 0.18) * Math.cos(z * 0.15) * 0.35 + Math.sin(x * 0.05 + z * 0.07) * 0.9;
      dummy.position.set(x, gy + y * s, z); dummy.rotation.set(0, rot, 0); dummy.scale.setScalar(s); dummy.updateMatrix(); green.setMatrixAt(k, dummy.matrix);
      dummy.position.y = gy + (y + h * 0.16) * s; dummy.updateMatrix(); cap.setMatrixAt(k, dummy.matrix);
      if (y === 1.0) { dummy.position.y = gy + 0.5 * s; dummy.updateMatrix(); trunk.setMatrixAt(k, dummy.matrix); }
    });
    scene.add(green, cap);
  });

  // ---------- log benches ----------
  const seatPts = [];
  const ringMat = new THREE.MeshStandardMaterial({ map: ringTex(256), roughness: 0.9 });
  [[-3.0, 0.5, 1.4], [0.7, -3.0, -0.1], [2.5, 2.1, 2.3]].forEach(([x, z, ry]) => {
    const g = new THREE.Group();
    const lgG = new THREE.CylinderGeometry(0.24, 0.26, 2.0, 40, 24, true), lp = lgG.attributes.position, ph = rand() * 9;
    for (let k = 0; k < lp.count; k++) { const X = lp.getX(k), Y = lp.getY(k), Z = lp.getZ(k), a = Math.atan2(Z, X);
      const bump = 1 + 0.05 * Math.sin(Y * 3.1 + ph) + 0.035 * Math.sin(a * 3 + Y * 1.7 + ph) + 0.06 * Math.exp(-Math.pow((Y - 0.35 + ph * 0.02) * 7, 2)) * Math.max(0, Math.cos(a - ph));
      lp.setX(k, X * bump); lp.setZ(k, Z * bump); }
    lgG.computeVertexNormals();
    const lg = new THREE.Mesh(lgG, logMat); lg.rotation.z = Math.PI / 2; lg.castShadow = lg.receiveShadow = true;
    const ring = new THREE.Mesh(new THREE.CircleGeometry(0.245, 40), ringMat), ring2 = ring.clone();
    ring.position.x = 1.0; ring.rotation.y = Math.PI / 2; ring2.position.x = -1.0; ring2.rotation.y = -Math.PI / 2; g.add(ring2);
    const sn = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 1.9, 16, 1, false, -0.9, 1.8), snowMat); sn.rotation.z = Math.PI / 2; sn.position.y = 0.08; sn.scale.set(1, 1, 0.9);
    g.add(lg, ring, sn); g.position.set(x, 0.2, z); g.rotation.y = ry; scene.add(g);
    g.updateMatrixWorld();
    [-0.5, 0.5, 0].forEach(sx => seatPts.push(new THREE.Vector3(sx, 0.5, 0).applyMatrix4(g.matrixWorld)));
  });

  // ---------- Pip, the keeper ----------
  const PIP = new THREE.Vector3(1.42, 0, -1.02); PIP.y = groundH(PIP.x, PIP.z);
  const pip = new Pip({ x: PIP.x, y: PIP.y, z: PIP.z, barkMat: logMat, ringMat, snowMat, glowTex: glow.material.map });
  scene.add(pip.root); pip.roam = !reduced; pip.onSpot = s => dispatchEvent(new CustomEvent('cove:pipspot', { detail: s }));

  // ---------- post ----------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.5, 0.85);
  composer.addPass(bloom); composer.addPass(new OutputPass());

  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 0.7, 0);
  controls.enableDamping = true; controls.enablePan = false; controls.enableZoom = false;
  controls.minPolarAngle = 0.5; controls.maxPolarAngle = 1.45;
  controls.rotateSpeed = 0.9;
  controls.autoRotate = !reduced; controls.autoRotateSpeed = 0.35;
  controls.enabled = opts.interactive !== false;
  controls.update();
  // Phones: a sideways swipe turns the view, an up/down swipe still scrolls the page.
  canvas.style.touchAction = 'pan-y';
  canvas.style.cursor = 'grab';
  // Pause the slow spin while someone is looking around, then resume.
  let spinTimer = 0;
  const holdSpin = () => { controls.autoRotate = false; clearTimeout(spinTimer); spinTimer = setTimeout(() => { controls.autoRotate = !reduced; }, 5000); };
  controls.addEventListener('start', () => { holdSpin(); canvas.style.cursor = 'grabbing'; });
  controls.addEventListener('end', () => { canvas.style.cursor = 'grab'; });
  // Instead of circling the fire, drift gently from side to side so Pip stays in view.
  let swayMid = controls.getAzimuthalAngle();
  controls.addEventListener('end', () => { swayMid = controls.getAzimuthalAngle(); });
  const sway = () => { const d = controls.getAzimuthalAngle() - swayMid, w = Math.atan2(Math.sin(d), Math.cos(d)), s = controls.autoRotateSpeed; if (w < -0.22 && s > 0 || w > 0.22 && s < 0) controls.autoRotateSpeed = -s; };
  // Trackpads: a two-finger sideways swipe turns the view too.
  const off = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  canvas.addEventListener('wheel', e => {
    if (!controls.enabled || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault(); holdSpin();
    off.copy(camera.position).sub(controls.target).applyAxisAngle(up, e.deltaX * 0.004);
    camera.position.copy(controls.target).add(off); swayMid = controls.getAzimuthalAngle();
  }, { passive: false });

  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight; if (!w || !h) return;
    renderer.setSize(w, h, false); composer.setSize(w, h);
    camera.aspect = w / h;
    frameView();
  }
  // Moving between the wide view and a close-up of Pip: f goes from 0 to 1.
  let f = 0, fTo = 0; const wide = camera.position.clone(), wideTarget = controls.target.clone(), close = new THREE.Vector3(), closeTarget = new THREE.Vector3();
  const mixN = (a, b, k) => a + (b - a) * k;
  function frameView() {
    const w = canvas.clientWidth, h = canvas.clientHeight, k = f * f * (3 - 2 * f), big = w > 900;
    camera.fov = mixN(w / h < 0.9 ? 56 : 38, w / h < 0.9 ? 44 : 34, k);
    camera.setViewOffset(w, h, mixN(big ? -w * 0.2 : w < h ? w * 0.17 : 0, 0, k), mixN(h * (big ? 0.04 : 0.14), h * (w < h ? 0.05 : 0.08), k), w, h);
    camera.updateProjectionMatrix();
  }
  function moveFocus(dt) {
    if (f === fTo) return false;
    f = fTo > f ? Math.min(fTo, f + dt / 1.3) : Math.max(fTo, f - dt / 1.1);
    const k = f * f * (3 - 2 * f); camera.position.lerpVectors(wide, close, k); controls.target.lerpVectors(wideTarget, closeTarget, k); camera.lookAt(controls.target); frameView();
    if (f === 0) { controls.enabled = true; controls.update(); }
    return true;
  }
  const spotY = () => pip.pos.distanceTo(pip.home) < 0.3 ? 0.92 : 0.74;
  function focus(on) {
    const P = pip.pos;
    if (on && fTo === 0) {
      if (pip.path.length) { const d = pip.pos.distanceTo(pip.home); pip.path = []; if (d < 0.6) pip.pos.copy(pip.home); pip.spot = d < 0.6 ? 'home' : 'path'; }
      if (f === 0) { wide.copy(camera.position); wideTarget.copy(controls.target); }
      const a = Math.atan2(wide.x - P.x, wide.z - P.z), out = Math.atan2(P.x, P.z), d = Math.atan2(Math.sin(out - a), Math.cos(out - a));
      const b = Math.abs(d) > 1.7 ? out - Math.sign(d) * 1.1 : a, R = canvas.clientWidth / canvas.clientHeight < 0.9 ? 5.3 : 5.6; // never look at Pip through the flames
      closeTarget.set(P.x, PIP.y + spotY(), P.z); close.set(P.x + Math.sin(b) * R, PIP.y + 0.63 + spotY(), P.z + Math.cos(b) * R);
      controls.enabled = false;
    }
    if (!on) pip.stay = 7;
    fTo = on ? 1 : 0; pip.engaged = on ? 1 : 0;
    if (reduced) { moveFocus(9); snap(); }
  }
  const snap = () => { for (let i = 0; i < 6; i++) pip.step(0.25, camera); composer.render(); };
  // tapping Pip starts a chat
  const ray = new THREE.Raycaster(), at = new THREE.Vector2(); let downAt = null, hoverT = 0;
  const overPip = e => { const r = canvas.getBoundingClientRect(); at.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2); ray.setFromCamera(at, camera); return ray.ray.distanceSqToPoint(new THREE.Vector3(pip.pos.x, PIP.y + spotY() - 0.07, pip.pos.z)) < 0.36; };
  canvas.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointerup', e => { if (downAt && Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) < 8 && overPip(e)) dispatchEvent(new Event('cove:pip')); downAt = null; });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse') return; const r = canvas.getBoundingClientRect(), h = pip.headPoint().project(camera);
    pip.ptr = [Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width * 2 - 1 - h.x) * 1.2)), Math.max(-1, Math.min(1, (h.y - 0.15 - (1 - (e.clientY - r.top) / r.height * 2)) * 1.2))];
    if (!e.buttons && e.timeStamp - hoverT > 60) { hoverT = e.timeStamp; canvas.style.cursor = overPip(e) ? 'pointer' : fTo ? 'default' : 'grab'; }
  });
  const ro = new ResizeObserver(() => { resize(); if (reduced) composer.render(); }); ro.observe(canvas); resize();

  let party = 0, boost = 0;
  let visible = true, last = performance.now(), time = 0, running = true, paused = false;
  const io = new IntersectionObserver(e => { visible = e[0].isIntersecting; }); io.observe(canvas);
  const camDir = new THREE.Vector3();

  function step(dt) {
    time += dt;
    boost += (party - boost) * Math.min(1, dt * 1.5);
    const B = 1 + boost * 0.8;
    sky.material.uniforms.uTime.value = time;
    const flick = 0.82 + 0.1 * Math.sin(time * 9.1) + 0.06 * Math.sin(time * 23.7 + 1.3) + 0.05 * Math.sin(time * 3.3);
    fire.intensity = 20 * flick * B; fireFill.intensity = 2.5 * flick * B;
    fire.position.x = Math.sin(time * 5.3) * 0.05; fire.position.z = Math.cos(time * 4.1) * 0.05;
    glow.material.opacity = 0.18 * flick * B; pool.material.opacity = 0.34 * (0.85 + 0.15 * flick) * B;
    camera.getWorldDirection(camDir);
    const ang = Math.atan2(camera.position.x, camera.position.z);
    flames.forEach((m, i) => { m.rotation.y = ang; m.material.uniforms.uTime.value = time; m.position.x = Math.cos(ang) * m.userData.off; m.position.z = -Math.sin(ang) * m.userData.off; m.scale.setScalar(1 + boost * 0.45); m.position.y = m.userData.y0 * (1 + boost * 0.45); });
    charMat.emissiveIntensity = (1.1 + 0.45 * Math.sin(time * 2.2) + 0.2 * Math.sin(time * 5.3)) * B; ashMat.emissiveIntensity = (1.4 + 0.4 * Math.sin(time * 1.7 + 1)) * B;
    coals.forEach((m, i) => { m.material.emissiveIntensity = 1.6 + 1.0 * Math.sin(time * (1.3 + i % 5 * 0.3) + i); });
    for (let i = 0; i < EN; i++) {
      const L = life[i]; L.t += dt; if (L.t > L.max) resetEmber(i);
      ep[i * 3 + 1] += L.vy * B * dt; ep[i * 3] += (Math.sin(time * 2 + L.ph) * 0.3 + L.sx) * dt; ep[i * 3 + 2] += Math.cos(time * 1.7 + L.ph) * 0.3 * dt;
      const k = Math.max(0, 1 - L.t / L.max) * (0.6 + 0.4 * Math.sin(time * 20 + L.ph));
      if (boost > 0.3 && i % 3 === 0) { const c = i % 2 ? [1.8, 1.4, 0.4] : [0.5, 1.6, 0.6]; ec[i * 3] = c[0] * k; ec[i * 3 + 1] = c[1] * k; ec[i * 3 + 2] = c[2] * k; }
      else { ec[i * 3] = 1.6 * k; ec[i * 3 + 1] = 0.55 * k; ec[i * 3 + 2] = 0.12 * k; }
    }
    eg.attributes.position.needsUpdate = eg.attributes.color.needsUpdate = true;
    for (let i = 0; i < SN; i++) { const L = sl[i]; L.t += dt; if (L.t > L.max) resetSmoke(i); sp[i * 3 + 1] += 0.45 * dt; sp[i * 3] += L.sx * dt; }
    sg.attributes.position.needsUpdate = true;
    for (let i = 0; i < FN; i++) {
      fp[i * 3 + 1] -= 0.55 * fs[i] * dt; fp[i * 3] += Math.sin(time * 0.6 + i) * 0.15 * dt;
      if (fp[i * 3 + 1] < -0.5) fp[i * 3 + 1] = 22;
    }
    fg.attributes.position.needsUpdate = true;
  }

  function applyTier() {
    renderer.setPixelRatio(Math.min(DPR, [1, 1.3, 1.75][tier])); composer.setPixelRatio(renderer.getPixelRatio());
    fire.castShadow = tier > 0; fire.shadow.mapSize.set(tier > 1 ? 1024 : 512, tier > 1 ? 1024 : 512);
    if (fire.shadow.map) { fire.shadow.map.dispose(); fire.shadow.map = null; }
    bloom.enabled = tier > 0;
    fg.setDrawRange(0, [1100, 2200, FN][tier]); eg.setDrawRange(0, [120, 180, EN][tier]);
    resize();
  }
  applyTier();
  let fpsT = 0, fpsN = 0, warm = 0;
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    const raw = (now - last) / 1000, dt = Math.min(0.05, raw); last = now;
    if (!visible || paused || document.hidden) { fpsT = fpsN = 0; return; }
    // watch the frame rate for a couple of seconds at a time, and go lighter if it struggles
    if (raw < 0.5) { warm += raw; if (warm > 1.5) { fpsT += raw; fpsN++; if (fpsT > 2) { if (fpsN / fpsT < 38 && tier > 0) { tier--; applyTier(); warm = 0; } fpsT = fpsN = 0; } } }
    step(dt); pip.step(dt, camera); if (!moveFocus(dt) && f === 0) { sway(); controls.update(); } composer.render();
  }
  if (reduced) { step(1.3); controls.update(); snap(); setTimeout(() => composer.render(), 300); }
  else requestAnimationFrame(frame);

  return {
    setInteractive(v) { controls.enabled = v; },
    celebrate(on = true) { party = on ? 1 : 0; },
    project(x, y, z) { const v = new THREE.Vector3(x, y, z).project(camera); return { x: (v.x + 1) / 2 * canvas.clientWidth, y: (1 - v.y) / 2 * canvas.clientHeight }; },
    seats() {
      const w = canvas.clientWidth, h = canvas.clientHeight, v = new THREE.Vector3();
      return seatPts.map(p => { v.copy(p).project(camera); return { x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, ok: v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1 }; });
    },
    quality() { return ['low', 'medium', 'high'][tier]; },
    pip: {
      it: pip, focus, mood(m) { pip.setMood(m); if (reduced) snap(); }, say(s) { if (!reduced) pip.say(s); }, play(n) { if (!reduced) pip.play(n); },
      flare() { if (party) return; party = 1; setTimeout(() => { party = 0; }, 1600); },
      // screen position of the top of Pip's hood
      point() { const v = pip.headPoint().project(camera); return { x: (v.x + 1) / 2 * canvas.clientWidth, y: (1 - v.y) / 2 * canvas.clientHeight, ok: v.z < 1 && Math.abs(v.x) < 1 && v.y > -1 }; }
    },
    // move everything forward by dt and draw once (used for testing)
    tick(dt) { step(dt); pip.step(dt, camera); if (!moveFocus(dt) && f === 0) { sway(); controls.update(); } composer.render(); },
    renderOnce() { step(0.016); controls.update(); composer.render(); },
    pause() { paused = true; },
    resume() { paused = false; last = performance.now(); resize(); },
    stop() { running = false; ro.disconnect(); io.disconnect(); }
  };
}
