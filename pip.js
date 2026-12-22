// Pip, the keeper of the Cove: a small creature in a pine-green hooded coat, sitting by the fire with a lantern.
import * as THREE from 'three';
const V = (x, y, z) => new THREE.Vector3(x, y, z), lerp = (a, b, k) => a + (b - a) * k, wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

// eye: how open, lid: how far it droops, tilt and brow: eyebrows, blush: cheeks
const MOODS = {
  neutral: { eye: 1, lid: 0, tilt: 0, brow: 0, mouth: 'soft', blush: .45 },
  deadpan: { eye: 1, lid: .4, tilt: 0, brow: .1, mouth: 'flat', blush: .35 },
  smug: { eye: 1, lid: .42, tilt: -.12, brow: .25, mouth: 'smirk', blush: .8 },
  happy: { eye: 0, lid: 0, tilt: 0, brow: .3, mouth: 'smile', blush: 1 },
  surprised: { eye: 1.15, lid: 0, tilt: -.1, brow: .6, mouth: 'o', blush: .5 },
  sad: { eye: 1, lid: .1, tilt: -.45, brow: .15, mouth: 'frown', blush: .35 },
  curious: { eye: 1.06, lid: 0, tilt: -.05, brow: .3, mouth: 'soft', blush: .5, uneven: 1 },
  sleepy: { eye: 1, lid: .62, tilt: -.1, brow: 0, mouth: 'flat', blush: .5 },
};
export const PIP_MOODS = Object.keys(MOODS);

function wool() { // a soft knitted bump for the coat and scarf
  const n = 128, c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d'), im = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = (x % 16) / 16, v = ((y + (u < .5 ? u : 1 - u) * 14) % 11) / 11;
    const h = Math.sin(u * Math.PI * 2 % Math.PI) * Math.sin(v * Math.PI) * 190 + 40 + Math.random() * 25, i = (y * n + x) * 4;
    im.data[i] = im.data[i + 1] = im.data[i + 2] = h; im.data[i + 3] = 255;
  }
  g.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
function loft(points, radii, sides = 12) { // a tapered tube through points
  const curve = new THREE.CatmullRomCurve3(points.map(p => V(...p))), steps = (points.length - 1) * 6;
  const geo = new THREE.TubeGeometry(curve, steps, 1, sides, false), pos = geo.attributes.position, v = V(0, 0, 0);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, c = curve.getPointAt(t), f = t * (radii.length - 1), k = Math.min(radii.length - 2, Math.floor(f)), r = lerp(radii[k], radii[k + 1], f - k);
    for (let j = 0; j <= sides; j++) { const q = i * (sides + 1) + j; v.fromBufferAttribute(pos, q).sub(c).multiplyScalar(r).add(c); pos.setXYZ(q, v.x, v.y, v.z); }
  }
  geo.computeVertexNormals(); return geo;
}

export class Pip {
  constructor({ x, z, y = 0, scale = .72, barkMat, ringMat, snowMat, glowTex }) {
    const bump = wool(), knit = (color, rx, ry, k = 1.6) => { const b = bump.clone(); b.repeat.set(rx, ry); b.needsUpdate = true; return new THREE.MeshStandardMaterial({ color, roughness: .92, bumpMap: b, bumpScale: k, side: THREE.DoubleSide }); };
    const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: .85, ...o });
    const coat = knit(0x2c7a58, 7, 4), hoodM = knit(0x2c7a58, 6, 4), sleeve = knit(0x256a4c, 3, 2), scarf = knit(0xc8322c, 9, 2, 2.2), tailM = knit(0xc8322c, 1, 1, 2.2);
    const skin = std(0xe6c4a2, { roughness: .8 }), fur = std(0xf7efe2, { roughness: 1 }), wood = std(0x7a4f33), boot = std(0x6b4128, { roughness: .6 }), brass = std(0xd9a441, { metalness: .7, roughness: .35 });
    const root = this.root = new THREE.Group(); root.position.set(x, y, z); root.scale.setScalar(scale);
    const mk = (parent, geo, mat, at, rot, sc) => { const m = new THREE.Mesh(geo, mat); if (at) m.position.set(...at); if (rot) m.rotation.set(...rot); if (sc) m.scale.set(...sc); m.castShadow = true; parent.add(m); return m; };
    // fluffy trim: little tufts scattered along a path
    const fluff = (parent, pts, r, n) => {
      const im = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(r * .62, 1), fur, pts.length * n), d = new THREE.Object3D(); let i = 0;
      for (const p of pts) for (let k = 0; k < n; k++) { const a = Math.random() * 6.28, b = Math.random() * 6.28, q = r * .72; d.position.set(p.x + Math.cos(a) * q * Math.cos(b), p.y + Math.sin(a) * q, p.z + Math.cos(a) * q * Math.sin(b)); d.rotation.set(a, b, a); d.scale.setScalar(.65 + Math.random() * .5); d.updateMatrix(); im.setMatrixAt(i++, d.matrix); }
      im.castShadow = true; parent.add(im); return im;
    };
    const circle = (r, h, n) => Array.from({ length: n }, (_, i) => V(Math.cos(i / n * 6.283) * r, h, Math.sin(i / n * 6.283) * r));

    // the stump Pip sits on (does not turn with Pip)
    const stump = this.stump = new THREE.Group(); root.add(stump);
    const st = mk(stump, new THREE.CylinderGeometry(.44, .52, .5, 28, 3, true), barkMat, [0, .2, 0]); st.receiveShadow = true;
    mk(stump, new THREE.CircleGeometry(.44, 32), ringMat, [0, .451, 0], [-Math.PI / 2, 0, 0]).receiveShadow = true;
    mk(stump, new THREE.TorusGeometry(.55, .1, 8, 26), snowMat, [0, .0, 0], [Math.PI / 2, 0, 0], [1, 1, .6]).receiveShadow = true;

    this.fig = new THREE.Group(); this.fig.position.y = .38; root.add(this.fig);
    this.boots = [-1, 1].map(s => {
      const g = new THREE.Group(); g.position.set(s * .2, .13, .4); this.fig.add(g);
      mk(g, loft([[0, .06, -.12], [0, .03, .08], [0, -.12, .15]], [.1, .1, .105]), boot); mk(g, new THREE.SphereGeometry(.125, 16, 12), boot, [0, -.17, .2], null, [.95, .8, 1.35]);
      fluff(g, Array.from({ length: 9 }, (_, i) => V(Math.cos(i / 9 * 6.28) * .1, -.05, .125 + Math.sin(i / 9 * 6.28) * .1)), .045, 6); return g;
    });
    this.body = new THREE.Group(); this.fig.add(this.body);
    const prof = [[.02, .06], [.46, .07], [.53, .13], [.54, .24], [.49, .42], [.41, .62], [.32, .82], [.24, .98], [.12, 1.05], [.01, 1.06]].map(p => new THREE.Vector2(...p));
    mk(this.body, new THREE.LatheGeometry(new THREE.SplineCurve(prof).getPoints(40), 40), coat).receiveShadow = true;
    fluff(this.body, circle(.53, .13, 60), .07, 7);
    for (const [y, zz] of [[.36, .515], [.54, .45], [.72, .375]]) mk(this.body, new THREE.CylinderGeometry(.034, .034, .11, 10), wood, [0, y, zz], [0, 0, Math.PI / 2]);
    // scarf
    mk(this.body, new THREE.TorusGeometry(.265, .1, 14, 36), scarf, [0, 1.0, .02], [Math.PI / 2 - .1, 0, 0], [1.08, 1, 1]);
    mk(this.body, new THREE.TorusGeometry(.24, .085, 14, 36), scarf, [.01, 1.1, .02], [Math.PI / 2 + .1, .08, 0]);
    this.tail = []; let par = this.body, at = V(-.17, .97, .27);
    for (let i = 0; i < 4; i++) { const g = new THREE.Group(); g.position.copy(at); mk(g, new THREE.CapsuleGeometry(.05, .1, 4, 10), tailM, [0, -.07, 0], null, [1.65 + i * .1, 1, .62]); par.add(g); this.tail.push(g); par = g; at = V(0, -.12, 0); }
    fluff(par, [V(-.06, -.17, 0), V(0, -.18, 0), V(.06, -.17, 0)], .035, 4);

    // head
    const head = this.head = new THREE.Group(); head.position.y = 1.08; this.body.add(head);
    const c = [0, .39, 0], sc = [1.1, .96, 1];
    mk(head, new THREE.SphereGeometry(.42, 36, 28), skin, c, null, sc);
    const gap = 1.1, hood = new THREE.Group(); hood.position.set(0, .42, -.035); hood.scale.set(1.12, 1.02, 1.04); hood.rotation.x = .5; head.add(hood);
    mk(hood, new THREE.SphereGeometry(.48, 40, 28, Math.PI / 2 + gap, Math.PI * 2 - gap * 2), hoodM);
    const rim = []; const on = (phi, th, r = .485) => V(-r * Math.cos(phi) * Math.sin(th), r * Math.cos(th), r * Math.sin(phi) * Math.sin(th));
    for (let i = 0; i <= 24; i++) rim.push(on(Math.PI / 2 - gap, i / 24 * Math.PI * .95), on(Math.PI / 2 + gap, i / 24 * Math.PI * .95));
    fluff(hood, rim, .085, 13);
    this.tip = new THREE.Group(); this.tip.position.set(0, .76, -.14); head.add(this.tip);
    mk(this.tip, loft([[0, -.1, 0], [.02, .16, -.04], [.12, .36, -.08], [.32, .42, -.1], [.47, .28, -.08]], [.4, .24, .155, .1, .06], 18), hoodM);
    fluff(this.tip, [V(.5, .2, -.07)], .12, 60);
    for (const s of [-1, 1]) {
      mk(head, loft([[s * .34, .68, -.06], [s * .5, .86, -.08], [s * .55, 1.05, -.04], [s * .67, 1.2, -.05]], [.046, .038, .031, .014], 8), wood);
      mk(head, loft([[s * .5, .86, -.08], [s * .66, .92, -.04], [s * .75, 1.03, -.02]], [.032, .026, .012], 8), wood);
    }
    mk(head, new THREE.SphereGeometry(.05, 16, 12), std(0xd6493c, { roughness: .35 }), [0, .35, .425]);
    const fc = this.faceCanvas = document.createElement('canvas'); fc.width = 512; fc.height = 384;
    this.faceTex = new THREE.CanvasTexture(fc); this.faceTex.colorSpace = THREE.SRGBColorSpace; this.faceTex.anisotropy = 4;
    const face = new THREE.Mesh(new THREE.SphereGeometry(.425, 32, 24, Math.PI / 2 - .95, 1.9, .86, 1.42), new THREE.MeshStandardMaterial({ map: this.faceTex, transparent: true, depthWrite: false, roughness: .45, polygonOffset: true, polygonOffsetFactor: -2 }));
    face.position.set(...c); face.scale.set(...sc); head.add(face);

    // arms
    this.arms = [-1, 1].map(s => {
      const g = new THREE.Group(); g.position.set(s * .29, .87, .05); this.body.add(g);
      mk(g, loft([[0, .05, 0], [0, -.18, 0], [0, -.36, 0]], [.09, .115, .13], 16), sleeve);
      fluff(g, circle(.1, -.36, 12), .05, 6); mk(g, new THREE.SphereGeometry(.1, 16, 12), std(0xc8322c), [0, -.45, 0]); return g;
    });
    // a crook with a lantern hanging from it
    this.staff = new THREE.Group(); this.fig.add(this.staff); this.staff.position.set(.66, -.38, .36);
    mk(this.staff, loft([[0, 0, 0], [.02, .7, 0], [0, 1.35, 0], [.06, 1.66, .0], [.24, 1.72, 0], [.34, 1.58, 0]], [.036, .034, .032, .03, .026, .018], 10), wood);
    this.lamp = new THREE.Group(); this.lamp.position.set(.34, 1.57, 0); this.staff.add(this.lamp);
    mk(this.lamp, new THREE.TorusGeometry(.045, .01, 8, 18), brass, [0, -.04, 0]); mk(this.lamp, new THREE.ConeGeometry(.115, .09, 8), brass, [0, -.12, 0]); mk(this.lamp, new THREE.CylinderGeometry(.1, .11, .03, 8), brass, [0, -.375, 0]);
    this.glass = new THREE.MeshBasicMaterial({ color: 0xffb35c, toneMapped: false }); const gl = mk(this.lamp, new THREE.CylinderGeometry(.075, .08, .19, 10), this.glass, [0, -.265, 0]); gl.castShadow = false;
    for (let i = 0; i < 4; i++) mk(this.lamp, new THREE.CylinderGeometry(.008, .008, .21, 5), brass, [Math.cos(i * 1.571 + .78) * .098, -.265, Math.sin(i * 1.571 + .78) * .098]);
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: .35, depthWrite: false, blending: THREE.AdditiveBlending })); this.halo.scale.setScalar(.9); this.halo.position.y = -.26; this.lamp.add(this.halo);
    this.light = new THREE.PointLight(0xffb066, 1.1, 5, 2); this.light.position.set(.2, 1.25, 1.0); this.fig.add(this.light);

    // walking: positions are in world units, on the snow around the fire
    this.k = scale; this.home = V(x, 0, z); this.pos = V(x, 0, z); this.path = []; this.pace = 0; this.spot = null; this.stay = 14; this.roam = true; this.out = 0;
    this.t = 0; this.bodyYaw = .32; this.mood = 'neutral'; this.m = { ...MOODS.neutral }; this.blink = 2; this.talk = 0;
    this.look = [0, 0]; this.act = null; this.lag = 0; this.engaged = 0; this.glance = 9; this.atCam = true; this.camPos = V(0, 1, 5); this.ptr = [0, 0]; this.lArm = V(-.4, -1, .5);
  }
  setMood(m) { if (MOODS[m]) this.mood = m; }
  say(seconds) { this.talk = seconds; }
  play(name) { this.act = { name, t: 0, dur: { wave: 2, dance: 3.4, nod: 1.2, shake: 1.2, hop: .9, tend: 2.2 }[name] || 1.4 }; }
  // Walk around the fire (never through it) to an angle and distance from its centre.
  walk(a, r, spot) {
    const a0 = Math.atan2(this.pos.z, this.pos.x), r0 = Math.hypot(this.pos.x, this.pos.z), d = wrap(a - a0), n = Math.max(2, Math.ceil(Math.abs(d) / .16));
    this.path = []; for (let i = 1; i <= n; i++) { const u = i / n, rr = lerp(r0, r, u); this.path.push(V(Math.cos(a0 + d * u) * rr, 0, Math.sin(a0 + d * u) * rr)); }
    this.spot = spot;
  }
  goHome() { this.walk(Math.atan2(this.home.z, this.home.x), Math.hypot(this.home.x, this.home.z), 'home'); }
  wander(dt) {
    if (!this.roam || this.path.length || this.act) return;
    if (this.engaged) return;
    this.stay -= dt; if (this.stay > 0) return;
    if (this.out > 1 || this.spot === 'fire' || (this.out && Math.random() < .35)) { this.out = 0; return this.goHome(); }
    // the stump is between the two sides of the fire, so Pip changes sides by way of home
    const spots = [[.08, 2.12, 'fire'], [-1.35, 2.3, 'moon'], [-1.95, 2.2, 'fire2']].filter(s => s[2] !== this.spot && !(this.out && s[2] === 'fire')); this.out++; this.walk(...spots[Math.floor(Math.random() * spots.length)]);
  }
  arrived() {
    this.path = [];
    if (this.spot === 'home') this.stay = 20 + Math.random() * 14;
    else { this.stay = 6 + Math.random() * 4; if (this.spot !== 'moon') this.play('tend'); }
    this.onSpot?.(this.spot);
  }
  headPoint(v = V(0, 0, 0)) { return this.head.localToWorld(v.set(0, 1.28, 0)); }

  step(dt, camera) {
    this.t += dt; const t = this.t, k = r => 1 - Math.exp(-r * dt);
    let hop = 0, wave = 0, roll = 0, both = 0, nod = 0, shake = 0, lean = 0, tend = 0;
    if (this.act) {
      const A = this.act; A.t += dt; const u = Math.min(1, A.t / A.dur), env = Math.sin(u * Math.PI);
      if (A.name === 'wave') wave = Math.min(1, env * 1.8);
      if (A.name === 'dance') { roll = Math.sin(A.t * 7) * .17 * env; hop = Math.abs(Math.sin(A.t * 7)) * .07 * env; both = env * (.65 + .35 * Math.sin(A.t * 7)); }
      if (A.name === 'nod') nod = Math.sin(u * Math.PI * 4) * .15 * env;
      if (A.name === 'shake') shake = Math.sin(u * Math.PI * 5) * .3 * env;
      if (A.name === 'hop') { hop = env * .16; both = env * .7; }
      if (A.name === 'tend') { tend = env; lean = env * .16; }
      if (u >= 1) this.act = null;
    }
    // where to look: at the visitor while talking, otherwise between the fire and whoever is there
    this.glance -= dt; if (this.glance < 0) { this.atCam = !this.atCam; this.glance = this.atCam ? 7 + Math.random() * 5 : 2 + Math.random() * 2; }
    camera.getWorldPosition(this.camPos); const p = this.pos;
    this.wander(dt);
    let walking = 0, heading = 0;
    if (this.path.length) {
      const q = this.path[0], dx = q.x - this.pos.x, dz = q.z - this.pos.z, d = Math.hypot(dx, dz), v = .62 * dt;
      heading = Math.atan2(dx, dz); walking = 1;
      if (d <= v + .02) { this.pos.set(q.x, 0, q.z); this.path.shift(); if (!this.path.length) this.arrived(); } else { this.pos.x += dx / d * v; this.pos.z += dz / d * v; }
    }
    this.pace = lerp(this.pace, walking, k(8));
    // on the stump when home, stepping down onto the snow as Pip moves away from it
    const sit = 1 - THREE.MathUtils.smoothstep(this.pos.distanceTo(this.home), .08, .56), w = t * 9, step = Math.abs(Math.sin(w)) * .05 * this.pace;
    const baseY = lerp(.11, .38, sit) + Math.sin(sit * Math.PI) * .16 + step;
    const toCam = Math.atan2(this.camPos.x - p.x, this.camPos.z - p.z), toFire = Math.atan2(-p.x, -p.z);
    const front = toCam + wrap(toFire - toCam) * .16; // sit a little turned towards the fire
    const bodyTo = walking ? heading : tend ? toFire : this.engaged ? toCam + wrap(toFire - toCam) * .1 : front;
    this.bodyYaw += wrap(bodyTo - this.bodyYaw) * k(tend || walking ? 5 : 2.2);
    const moon = this.spot === 'moon' && !walking && !this.engaged, cam = (this.engaged || (this.atCam && !walking)) && !tend && !moon, want = cam ? toCam : moon ? Math.atan2(-90 - p.x, -130 - p.z) : walking ? heading : toFire;
    let hy = Math.max(-.95, Math.min(.95, wrap(want - this.bodyYaw))) + (cam ? this.ptr[0] * .3 : 0);
    const dist = Math.hypot(this.camPos.x - p.x, this.camPos.z - p.z), hp = cam ? -Math.atan2(this.camPos.y - 1.15, dist) * .8 + this.ptr[1] * .12 : moon ? -.42 : .1;
    this.look[0] += (hy - this.look[0]) * k(4); this.look[1] += (hp - this.look[1]) * k(4);
    this.fig.rotation.y = this.bodyYaw; this.fig.position.set((p.x - this.root.position.x) / this.k, baseY + hop, (p.z - this.root.position.z) / this.k);
    this.staff.position.y = -baseY + Math.max(0, Math.sin(w * .5)) * .07 * this.pace;
    const br = Math.sin(t * 1.9) * .01; this.body.scale.set(1 - br * .4, 1 + br, 1 - br * .4); this.body.rotation.set(lean + this.pace * .05, 0, roll + Math.sin(w) * .05 * this.pace);
    this.boots.forEach((b, i) => { const s = i ? 1 : -1, sw = Math.sin(w + i * Math.PI) * this.pace;
      b.position.set(s * lerp(.17, .2, sit), lerp(.16, .13, sit) - step + Math.max(0, sw) * .09, lerp(.03, .4, sit) + Math.cos(w + i * Math.PI) * .13 * this.pace);
      b.rotation.x = (Math.sin(t * 1.4 + i * 2.2) * .13) * sit - sw * .3 + (this.act?.name === 'dance' ? Math.sin(t * 7 + i * 3) * .3 : 0); });
    const tl = { smug: .09, curious: .16, sad: -.07, happy: .06, sleepy: .08 }[this.mood] || 0; this.hr = lerp(this.hr || 0, tl + Math.sin(t * .8) * .02, k(5));
    this.head.rotation.set(this.look[1] + nod + (this.mood === 'sad' ? .1 : 0), this.look[0] + shake, this.hr - roll * .5);
    this.lag = lerp(this.lag, hop * 2, k(5)); this.tip.rotation.set(-this.lag * .5 + Math.sin(t * 1.5) * .025, 0, Math.sin(t * 1.2) * .035 + this.lag * .3 - roll * .5);
    this.tail.forEach((g, i) => { g.rotation.x = (i ? .05 : .12) + Math.sin(t * 1.8 + i) * .035; g.rotation.z = Math.sin(t * 1.4 + i * .8) * .04 - roll * .3; });
    this.lamp.rotation.z = Math.sin(t * 1.3) * .06 + roll * .6; this.lamp.rotation.x = Math.sin(t * 1.05 + 1) * .05;
    const fl = .9 + .07 * Math.sin(t * 7.3) + .05 * Math.sin(t * 17); this.bright = lerp(this.bright || 1.2, this.engaged ? .75 : 1.1, k(2)); this.light.intensity = this.bright * fl; this.halo.material.opacity = .34 * fl;
    // arms: right hand on the crook, left hand rests, waves or helps the talking
    const down = V(0, -1, 0), g = V(.68, .52, .36).sub(V(.29, .87 + br, .05)).normalize(); this.arms[1].quaternion.setFromUnitVectors(down, g);
    const l = V(-.18, -.8, .6).lerp(V(-.8, .95, .25), wave).lerp(V(-1, .45, .2), both).lerp(V(-.1, -.15, 1), tend);
    if (wave) l.x += Math.sin(t * 12) * .38 * wave;
    if (this.talk > 0 && !this.act) { l.y += .3 + Math.sin(t * 5) * .14; l.x -= .25; }
    this.lArm.lerp(l, k(9)); this.arms[0].quaternion.setFromUnitVectors(down, this.lArm.clone().normalize());
    this.paintFace(dt);
  }

  paintFace(dt) {
    const M = MOODS[this.mood], m = this.m, k = 1 - Math.exp(-12 * dt);
    for (const q of ['eye', 'lid', 'tilt', 'brow', 'blush']) m[q] = lerp(m[q], M[q], k);
    this.blink -= dt; if (this.blink < -.13) this.blink = 1.8 + Math.random() * 3.6; this.talk = Math.max(0, this.talk - dt);
    const shut = this.blink < 0, open = this.talk > 0 && Math.sin(this.t * 21) > -.1, gx = Math.max(-1, Math.min(1, this.ptr[0]));
    const key = [m.eye, m.lid, m.tilt, m.brow, m.blush, gx].map(v => v.toFixed(1)).join() + shut + open + this.mood;
    if (key === this.faceKey) return; this.faceKey = key;
    const g = this.faceCanvas.getContext('2d'), ink = '#2a1a16'; g.clearRect(0, 0, 512, 384); g.lineCap = g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = ink;
    for (const s of [-1, 1]) {
      const x = 256 + s * 98, y = 180, bl = g.createRadialGradient(256 + s * 160, 246, 2, 256 + s * 160, 246, 44);
      bl.addColorStop(0, `rgba(235,95,80,${m.blush * .6})`); bl.addColorStop(1, 'rgba(235,95,80,0)'); g.fillStyle = bl; g.fillRect(256 + s * 160 - 46, 200, 92, 92); g.fillStyle = ink; g.lineWidth = 10;
      if (shut || m.eye < .25) { const up = this.mood === 'happy' ? -26 : 14; g.beginPath(); g.moveTo(x - 32, y + 6); g.quadraticCurveTo(x, y + 6 + up * 1.5, x + 32, y + 6); g.stroke(); }
      else {
        const H = 48 * m.eye, lid = Math.min(.8, m.lid), ly = y - H + lid * H * 2, sl = m.tilt * s * -34;
        g.save(); g.beginPath(); g.moveTo(x - 60, ly - sl); g.lineTo(x + 60, ly + sl); g.lineTo(x + 60, y + 90); g.lineTo(x - 60, y + 90); g.clip();
        const ex = x + gx * 7, eg = g.createLinearGradient(0, y - H, 0, y + H); eg.addColorStop(0, '#160d0c'); eg.addColorStop(.6, '#2a1712'); eg.addColorStop(1, '#8a4a22');
        g.fillStyle = eg; g.beginPath(); g.ellipse(ex, y, 31, H, 0, 0, 7); g.fill();
        g.fillStyle = '#fff'; g.beginPath(); g.ellipse(ex - 9, y - H * .38, 10, 13, 0, 0, 7); g.fill(); g.globalAlpha = .75; g.beginPath(); g.ellipse(ex + 11, y + H * .38, 5, 6, 0, 0, 7); g.fill(); g.restore(); g.globalAlpha = 1; g.fillStyle = ink;
        if (lid > .1) { g.beginPath(); g.moveTo(x - 36, ly - sl * .6); g.lineTo(x + 36, ly + sl * .6); g.stroke(); }
      }
      const by = 100 - m.brow * 26 - (M.uneven && s < 0 ? 18 : 0), bt = m.tilt * s * -40; g.lineWidth = 9; g.strokeStyle = '#6b4128';
      g.beginPath(); g.moveTo(x - 25, by - bt * .6); g.quadraticCurveTo(x, by - 7, x + 25, by + bt * .6); g.stroke(); g.strokeStyle = ink;
    }
    const mx = 256, my = 294; g.lineWidth = 9; g.beginPath();
    if (open || M.mouth === 'o') { g.fillStyle = '#7a2a22'; g.ellipse(mx, my, 15, open ? 17 : 13, 0, 0, 7); g.fill(); }
    else if (M.mouth === 'smile') { g.moveTo(mx - 34, my - 8); g.quadraticCurveTo(mx, my + 26, mx + 34, my - 8); g.stroke(); }
    else if (M.mouth === 'smirk') { g.moveTo(mx - 24, my + 4); g.quadraticCurveTo(mx + 10, my + 14, mx + 34, my - 10); g.stroke(); }
    else if (M.mouth === 'frown') { g.moveTo(mx - 22, my + 9); g.quadraticCurveTo(mx, my - 9, mx + 22, my + 9); g.stroke(); }
    else if (M.mouth === 'soft') { g.moveTo(mx - 20, my - 3); g.quadraticCurveTo(mx, my + 9, mx + 20, my - 3); g.stroke(); }
    else { g.moveTo(mx - 18, my); g.lineTo(mx + 18, my); g.stroke(); }
    this.faceTex.needsUpdate = true;
  }
}
