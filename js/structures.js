import * as THREE from "three";
import { getTextures, noise, fbm, signText } from "./textures.js";
import { shared } from "./terrain.js";

/* =========================================================
   Materials
   ========================================================= */
let M = null;
export function materials() {
  if (M) return M;
  const T = getTextures();
  const std = (t, o = {}) => new THREE.MeshStandardMaterial({ map: t?.map, normalMap: t?.normalMap, roughness: 0.88, ...o });
  M = {
    stone: std(T.stone),
    stoneDark: std(T.stoneDark),
    roofRed: std(T.roofRed, { roughness: 0.65 }),
    roofBlue: std(T.roofBlue, { roughness: 0.65 }),
    wood: std(T.wood, { roughness: 0.8 }),
    woodDark: std(T.woodDark, { roughness: 0.8 }),
    plaster: std(T.plaster),
    cobble: std(T.cobble),
    metal: new THREE.MeshStandardMaterial({ color: 0x70757b, metalness: 0.9, roughness: 0.35 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x2c2e31, metalness: 0.8, roughness: 0.5 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd4a23c, metalness: 1, roughness: 0.3 }),
    clothRed: new THREE.MeshStandardMaterial({ color: 0x8e2424, roughness: 0.92, side: THREE.DoubleSide }),
    clothCream: new THREE.MeshStandardMaterial({ color: 0xd8c9a6, roughness: 0.92, side: THREE.DoubleSide }),
    banner: new THREE.MeshStandardMaterial({ map: T.banner, roughness: 0.9, side: THREE.DoubleSide }),
    glowWarm: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffa04a, emissiveIntensity: 3.2 }),
    glowCyan: new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0x6fe6ff, emissiveIntensity: 3.5 }),
    crystal: new THREE.MeshStandardMaterial({ color: 0x2a0f40, emissive: 0xb46bff, emissiveIntensity: 2.4, roughness: 0.15, metalness: 0.2 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x050403, roughness: 1 }),
    rock: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, normalMap: T.rock, normalScale: new THREE.Vector2(0.8, 0.8) }),
    straw: new THREE.MeshStandardMaterial({ color: 0xc8a75a, roughness: 1 }),
  };
  return M;
}

/* =========================================================
   Geometry helpers
   ========================================================= */
export function boxUV(w, h, d, tile = 3) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++)
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      uv.setXY(i, (uv.getX(i) * dims[f][0]) / tile, (uv.getY(i) * dims[f][1]) / tile);
    }
  return g;
}
export function cylUV(rt, rb, h, seg = 24, tile = 3, open = false) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
  const uv = g.attributes.uv;
  const sx = (2 * Math.PI * Math.max(rt, rb)) / tile, sy = h / tile;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * sx, uv.getY(i) * sy);
  return g;
}
function scaleUV(g, s) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * s, uv.getY(i) * s);
  return g;
}
export function mesh(geo, mat, x = 0, y = 0, z = 0, parent = null, cast = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}
function rockGeo(r, seed = 1, squash = 0.7) {
  const g = new THREE.IcosahedronGeometry(r, 3);
  const p = g.attributes.position, v = new THREE.Vector3();
  const cols = [];
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm(v.x * 0.3 + seed, v.z * 0.3 + v.y * 0.25, 4, seed) - 0.5;
    v.multiplyScalar(1 + n * 0.6);
    v.y *= squash;
    p.setXYZ(i, v.x, v.y, v.z);
    const k = 0.35 + fbm(v.x * 0.2, v.y * 0.4, 2, seed + 4) * 0.25;
    const moss = v.y > r * squash * 0.5 ? 0.4 : 0;
    c.setRGB(k * (1 - moss) + 0.22 * moss, k * 0.92 * (1 - moss) + 0.32 * moss, k * 0.85 * (1 - moss) + 0.12 * moss, THREE.SRGBColorSpace);
    cols.push(c.r, c.g, c.b);
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  g.computeVertexNormals();
  return g;
}

/* =========================================================
   Animated FX: fire, portal, lava, flags
   ========================================================= */
const GLSL_NOISE = /* glsl */ `
  float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
  float vn(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
    return mix(mix(h21(i),h21(i+vec2(1,0)),u.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),u.x), u.y); }
  float fbm2(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*vn(p); p*=2.03; a*=0.5; } return s; }`;

const fires = [];
const fireBase = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  uniforms: { uTime: shared.time, uSeed: { value: 0 }, uA: { value: new THREE.Color(0.9, 0.12, 0.02) }, uB: { value: new THREE.Color(1.0, 0.5, 0.06) }, uC: { value: new THREE.Color(1.0, 0.9, 0.6) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform float uTime; uniform float uSeed; uniform vec3 uA; uniform vec3 uB; uniform vec3 uC; varying vec2 vUv; ${GLSL_NOISE}
    void main(){
      vec2 uv=vUv;
      float n = fbm2(vec2(uv.x*3.2 + uSeed, uv.y*2.4 - uTime*2.6 + uSeed));
      float shape = smoothstep(0.55, 0.0, length((uv-vec2(0.5,0.28))*vec2(1.9, 0.85+uv.y*0.9)));
      float f = clamp((shape*(0.6+n*1.0) - uv.y*0.45)*2.0, 0.0, 1.0);
      vec3 col = mix(uA, uB, smoothstep(0.08,0.5,f));
      col = mix(col, uC, smoothstep(0.55,0.95,f));
      gl_FragColor = vec4(col*2.4*f, f);
    }`,
});
export function makeFire(size = 1, palette = null) {
  const g = new THREE.Group();
  const mat = fireBase.clone();
  mat.uniforms.uTime = shared.time;
  mat.uniforms.uSeed.value = Math.random() * 50;
  if (palette) {
    mat.uniforms.uA.value.set(palette[0]);
    mat.uniforms.uB.value.set(palette[1]);
    mat.uniforms.uC.value.set(palette[2]);
  }
  for (let i = 0; i < 2; i++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(size, size * 1.7).translate(0, size * 0.8, 0), mat);
    p.rotation.y = i * (Math.PI / 2);
    g.add(p);
  }
  fires.push(g);
  return g;
}

const portals = [];
export function portalMaterial(c1, c2, center, radius) {
  const m = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: shared.time, uC1: { value: new THREE.Color(c1) }, uC2: { value: new THREE.Color(c2) }, uCenter: { value: center }, uRadius: { value: radius } },
    vertexShader: `varying vec2 vP; void main(){ vP=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform float uTime; uniform vec3 uC1; uniform vec3 uC2; uniform vec2 uCenter; uniform float uRadius; varying vec2 vP; ${GLSL_NOISE}
      void main(){
        vec2 p=(vP-uCenter)/uRadius; float r=length(p); float a=atan(p.y,p.x);
        float sw = fbm2(vec2(a*2.0 + r*4.0 - uTime*0.8, r*3.0 - uTime*0.6));
        float rings = sin(r*18.0 - uTime*3.0)*0.5+0.5;
        vec3 col = mix(uC1, uC2, sw);
        col += uC2 * smoothstep(0.5, 0.0, r) * 0.6;
        float alpha = (0.12 + 0.45*sw*(0.6+0.4*rings)) * smoothstep(1.15, 0.8, r);
        gl_FragColor = vec4(col*1.6, alpha);
      }`,
  });
  portals.push(m);
  return m;
}

const lavaMat = new THREE.ShaderMaterial({
  uniforms: { uTime: shared.time },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform float uTime; varying vec2 vUv; ${GLSL_NOISE}
    void main(){ float n=fbm2(vUv*6.0+vec2(uTime*0.15, uTime*0.1)); vec3 c=mix(vec3(0.5,0.04,0.0), vec3(1.6,0.6,0.08), smoothstep(0.35,0.8,n)); gl_FragColor=vec4(c*1.8,1.0); }`,
});

const flags = [];
export function makeFlag(w = 2.4, h = 1.5, mat = null) {
  const geo = new THREE.PlaneGeometry(w, h, 14, 6);
  geo.translate(w / 2, 0, 0);
  const base = geo.attributes.position.array.slice();
  const m = new THREE.Mesh(geo, mat || materials().banner);
  m.castShadow = true;
  flags.push({ geo, base, w, seed: Math.random() * 6 });
  return m;
}

const lights = [];
export function makeLight(color, intensity, x, y, z, parent) {
  const l = new THREE.PointLight(color, intensity, 0, 2);
  l.position.set(x, y, z);
  parent.add(l);
  lights.push({ l, base: intensity, seed: Math.random() * 10 });
  return l;
}

export const emitters = []; // {obj, offset, spread, kind}
function emit(obj, y, spread = 0.4, kind = "ember") {
  emitters.push({ obj, off: new THREE.Vector3(0, y, 0), spread, kind });
}

export function updateFX(camera, t) {
  for (const f of fires) {
    f.getWorldPosition(_v);
    f.rotation.y = Math.atan2(camera.position.x - _v.x, camera.position.z - _v.z);
  }
  for (const fl of flags) {
    const p = fl.geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = fl.base[i * 3], y = fl.base[i * 3 + 1];
      const k = x / fl.w;
      p.array[i * 3 + 2] = Math.sin(t * 5 + fl.seed + x * 2.2 - y * 0.5) * 0.22 * k + Math.sin(t * 2 + x) * 0.08 * k;
    }
    p.needsUpdate = true;
    fl.geo.computeVertexNormals();
  }
  for (const fn of cityAnims) fn(t);
  for (const L of lights) L.l.intensity = L.base * (0.82 + 0.12 * Math.sin(t * 11 + L.seed) + 0.08 * Math.sin(t * 27 + L.seed * 3));
}
const _v = new THREE.Vector3();

/* =========================================================
   Brazier, torch, lantern
   ========================================================= */
function brazier(parent, x, y, z, size = 1) {
  const m = materials();
  mesh(new THREE.CylinderGeometry(0.75 * size, 0.45 * size, 0.6 * size, 12), m.iron, x, y + 0.3 * size, z, parent);
  mesh(new THREE.CylinderGeometry(0.12 * size, 0.2 * size, 1.4 * size, 8), m.iron, x, y - 0.4 * size, z, parent);
  const f = makeFire(1.3 * size);
  f.position.set(x, y + 0.45 * size, z);
  parent.add(f);
  emit(f, 1.2 * size, 0.5 * size);
  return f;
}
function lantern(parent, x, y, z) {
  const m = materials();
  mesh(new THREE.CylinderGeometry(0.08, 0.1, 2.6, 6), m.woodDark, x, y + 1.3, z, parent);
  mesh(new THREE.BoxGeometry(0.42, 0.5, 0.42), m.iron, x, y + 2.75, z, parent);
  mesh(new THREE.BoxGeometry(0.3, 0.36, 0.3), m.glowWarm, x, y + 2.75, z, parent, false);
}

/* =========================================================
   Builders — each returns a Group whose origin sits on the island top
   ========================================================= */
export function buildGate() {
  const m = materials();
  const g = new THREE.Group();
  const OC = 12, OR = 8.5;
  const shape = new THREE.Shape();
  shape.moveTo(-13, 0);
  shape.lineTo(-OR, 0);
  shape.lineTo(-OR, OC);
  shape.absarc(0, OC, OR, Math.PI, 0, true);
  shape.lineTo(OR, 0);
  shape.lineTo(13, 0);
  shape.lineTo(13, 26);
  shape.lineTo(-13, 26);
  shape.closePath();
  const arch = new THREE.ExtrudeGeometry(shape, { depth: 3.6, bevelEnabled: true, bevelThickness: 0.3, bevelSize: 0.3, bevelSegments: 2, curveSegments: 32 });
  arch.translate(0, 0, -1.8);
  mesh(scaleUV(arch, 0.28), m.stone, 0, 0, 0, g);
  const band = new THREE.Shape();
  band.moveTo(10.2, OC);
  band.absarc(0, OC, 10.2, 0, Math.PI, false);
  band.lineTo(-OR, OC);
  band.absarc(0, OC, OR, Math.PI, 0, true);
  band.closePath();
  const bandG = new THREE.ExtrudeGeometry(band, { depth: 4.3, bevelEnabled: false, curveSegments: 32 });
  bandG.translate(0, 0, -2.15);
  mesh(scaleUV(bandG, 0.3), m.stoneDark, 0, 0, 0, g);
  mesh(boxUV(28.5, 1.6, 4.6), m.stoneDark, 0, 26.8, 0, g);
  for (let x = -13; x <= 13; x += 2.6) mesh(boxUV(1.5, 1.6, 4.2), m.stone, x, 28.4, 0, g);
  for (const sx of [-1, 1]) {
    mesh(boxUV(3.6, 22, 5.2), m.stoneDark, sx * 15, 11, 0, g);
    mesh(boxUV(4.4, 1.2, 6), m.stone, sx * 15, 22.6, 0, g);
    brazier(g, sx * 15, 23.2, 0, 1.2);
  }
  for (let a = 0; a <= 180; a += 15) {
    const r = (a * Math.PI) / 180;
    for (const z of [-2.0, 2.0]) mesh(new THREE.BoxGeometry(0.5, 0.5, 0.1), m.glowCyan, Math.cos(r) * (OR + 0.55), OC + Math.sin(r) * (OR + 0.55), z, g, false);
  }
  for (let y = 1.5; y < OC; y += 2.4)
    for (const sx of [-1, 1]) for (const z of [-2.0, 2.0]) mesh(new THREE.BoxGeometry(0.1, 0.6, 0.1), m.glowCyan, sx * (OR + 0.5), y, z, g, false);
  const hole = new THREE.Shape();
  hole.moveTo(-OR, 0);
  hole.lineTo(OR, 0);
  hole.lineTo(OR, OC);
  hole.absarc(0, OC, OR, 0, Math.PI, false);
  hole.closePath();
  const portal = new THREE.Mesh(new THREE.ShapeGeometry(hole, 32), portalMaterial(0xffc861, 0x6fe6ff, new THREE.Vector2(0, 10), 12));
  g.add(portal);
  makeLight(0x8feaff, 160, 0, 10, 6, g);
  return g;
}

export function buildKeep() {
  const m = materials();
  const g = new THREE.Group();
  mesh(boxUV(20, 0.3, 20), m.cobble, 0, 0.05, 0, g);
  const wallH = 8, half = 10;
  const merlonGeo = boxUV(1.2, 1.4, 1.9);
  const wall = (len, x, z, rotY, gap = 0) => {
    if (gap) {
      const seg = (len - gap) / 2;
      for (const s of [-1, 1]) {
        const w = mesh(boxUV(seg, wallH, 1.8), m.stone, 0, wallH / 2, 0, g);
        const off = s * (gap / 2 + seg / 2);
        w.position.set(x + Math.cos(rotY) * off, wallH / 2, z - Math.sin(rotY) * off);
        w.rotation.y = rotY;
      }
      const lintel = mesh(boxUV(gap + 1, 2.4, 2.2), m.stoneDark, x, wallH - 1.2, z, g);
      lintel.rotation.y = rotY;
    } else {
      const w = mesh(boxUV(len, wallH, 1.8), m.stone, x, wallH / 2, z, g);
      w.rotation.y = rotY;
    }
    for (let k = -len / 2 + 0.8; k <= len / 2 - 0.8; k += 2.2) {
      const mm = mesh(merlonGeo, m.stone, x + Math.cos(rotY) * k, wallH + 0.7, z - Math.sin(rotY) * k, g);
      mm.rotation.y = rotY;
    }
  };
  wall(20, 0, half, 0, 5);
  wall(20, 0, -half, 0);
  wall(20, half, 0, Math.PI / 2);
  wall(20, -half, 0, Math.PI / 2);
  mesh(boxUV(4.4, 5.2, 0.35), m.woodDark, 0, 2.6, half - 0.3, g);
  for (let i = -2; i <= 2; i++) mesh(new THREE.BoxGeometry(0.14, 5.4, 0.14), m.iron, i * 0.9, 2.7, half + 0.2, g);
  for (const sx of [-1, 1]) {
    const f = makeFire(0.6);
    f.position.set(sx * 3.4, 4.2, half + 1.2);
    g.add(f);
    mesh(new THREE.CylinderGeometry(0.08, 0.12, 0.8, 6), m.iron, sx * 3.4, 3.9, half + 1.15, g);
  }
  for (const [tx, tz] of [[-half, -half], [half, -half], [-half, half], [half, half]]) {
    mesh(cylUV(3, 3.3, 15, 24), m.stone, tx, 7.5, tz, g);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const mm = mesh(merlonGeo, m.stone, tx + Math.cos(a) * 3.05, 15.7, tz + Math.sin(a) * 3.05, g);
      mm.rotation.y = -a;
    }
    mesh(scaleUV(new THREE.ConeGeometry(3.9, 7.5, 24), 2.2), m.roofRed, tx, 15 + 4.6, tz, g);
    mesh(new THREE.ConeGeometry(0.18, 1.6, 8), m.gold, tx, 24.4, tz, g);
    const out = new THREE.Vector3(tx, 0, tz).normalize();
    for (const y of [6, 10.5]) {
      const w = mesh(new THREE.BoxGeometry(0.5, 1.4, 0.2), m.glowWarm, tx + out.x * 3.15, y, tz + out.z * 3.15, g, false);
      w.lookAt(tx + out.x * 10, y, tz + out.z * 10);
    }
  }
  mesh(boxUV(10, 18, 10), m.stone, 0, 9, 0, g);
  for (let k = -4; k <= 4; k += 2) for (const [x, z] of [[k, 5.1], [k, -5.1], [5.1, k], [-5.1, k]]) mesh(boxUV(1.1, 1.3, 1.1), m.stone, x, 18.6, z, g);
  const roofG = new THREE.ConeGeometry(7.4, 9, 4);
  roofG.rotateY(Math.PI / 4);
  mesh(scaleUV(roofG, 2.5), m.roofBlue, 0, 18 + 4.6, 0, g);
  for (const y of [7, 12.5])
    for (const [x, z, ry] of [[0, 5.06, 0], [0, -5.06, Math.PI], [5.06, 0, Math.PI / 2], [-5.06, 0, -Math.PI / 2]]) {
      const w = mesh(new THREE.BoxGeometry(1, 1.8, 0.12), m.glowWarm, x, y, z, g, false);
      w.rotation.y = ry;
    }
  mesh(new THREE.CylinderGeometry(0.1, 0.1, 6, 6), m.woodDark, 0, 30, 0, g);
  const fl = makeFlag(3.2, 2);
  fl.position.set(0.1, 32, 0);
  g.add(fl);
  for (const sx of [-1, 1]) {
    const b = mesh(new THREE.PlaneGeometry(2.2, 5), m.banner, sx * 3, 11, 5.12, g);
    b.castShadow = false;
  }
  makeLight(0xffa860, 90, 0, 5, half + 4, g);
  return g;
}

export function buildTheatre() {
  const m = materials();
  const g = new THREE.Group();
  mesh(boxUV(1.6, 13, 18), m.stone, -5.8, 6.5, 0, g);
  for (const sz of [-9.8, 9.8]) {
    mesh(cylUV(1.1, 1.3, 15, 16), m.stoneDark, -5.2, 7.5, sz, g);
    mesh(boxUV(3, 0.8, 3), m.stone, -5.2, 15.4, sz, g);
    brazier(g, -5.2, 16, sz, 1);
  }
  mesh(boxUV(4.5, 1.4, 14), m.wood, -2.6, 0.7, 0, g);
  const cx = -2;
  for (let k = 0; k < 6; k++) {
    const rIn = 6 + k * 1.15, rOut = rIn + 1.15, h = 0.55 * (k + 1);
    const aisle = Math.asin(Math.min(0.99, 1.4 / rIn));
    for (const [a0, a1] of [[aisle, 1.4], [-1.4, -aisle]]) {
      const pts = [];
      const N = 14;
      for (let i = 0; i <= N; i++) {
        const a = a0 + ((a1 - a0) * i) / N;
        pts.push(new THREE.Vector2(Math.cos(a) * rOut, -Math.sin(a) * rOut));
      }
      for (let i = N; i >= 0; i--) {
        const a = a0 + ((a1 - a0) * i) / N;
        pts.push(new THREE.Vector2(Math.cos(a) * rIn, -Math.sin(a) * rIn));
      }
      const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: h, bevelEnabled: false });
      geo.rotateX(-Math.PI / 2);
      scaleUV(geo, 0.35);
      mesh(geo, k % 2 ? m.clothRed : m.stone, cx, 0, 0, g);
    }
  }
  makeLight(0xffb070, 110, 1, 7, 0, g);
  return g;
}

export function buildDungeon() {
  const m = materials();
  const g = new THREE.Group();
  const mound = new THREE.IcosahedronGeometry(9.5, 5);
  const p = mound.attributes.position, v = new THREE.Vector3(), cols = [], c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm(v.x * 0.14 + 3, v.z * 0.14 + v.y * 0.12, 4, 7) - 0.5;
    v.multiplyScalar(1 + n * 0.45);
    v.y *= 0.62;
    if (v.y < -0.4) v.y = -0.4;
    if (v.x < -5.8 && Math.abs(v.z) < 4.6 && v.y < 8) v.x = -5.8 - Math.abs(v.z) * 0.15;
    p.setXYZ(i, v.x, v.y, v.z);
    const k = 0.2 + fbm(v.x * 0.2, v.y * 0.3, 2, 2) * 0.18;
    const moss = v.y > 3.8 ? 0.55 : 0;
    c.setRGB(k * 0.95 * (1 - moss) + 0.2 * moss, k * 0.88 * (1 - moss) + 0.3 * moss, k * 1.05 * (1 - moss) + 0.12 * moss, THREE.SRGBColorSpace);
    cols.push(c.r, c.g, c.b);
  }
  mound.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  mound.computeVertexNormals();
  mesh(mound, m.rock, 0, 0, 0, g);
  const s = new THREE.Shape();
  s.moveTo(-5, 0);
  s.lineTo(-3, 0);
  s.lineTo(-3, 4.2);
  s.absarc(0, 4.2, 3, Math.PI, 0, true);
  s.lineTo(3, 0);
  s.lineTo(5, 0);
  s.lineTo(5, 9);
  s.lineTo(-5, 9);
  s.closePath();
  const fr = new THREE.ExtrudeGeometry(s, { depth: 2.2, bevelEnabled: true, bevelSize: 0.2, bevelThickness: 0.2, curveSegments: 20 });
  fr.translate(0, 0, -1.1);
  const frame = mesh(scaleUV(fr, 0.3), m.stoneDark, -7.2, 0, 0, g);
  frame.rotation.y = -Math.PI / 2;
  mesh(new THREE.BoxGeometry(0.4, 8, 7), m.dark, -6.2, 4, 0, g);
  const hole = new THREE.Shape();
  hole.moveTo(-3, 0);
  hole.lineTo(3, 0);
  hole.lineTo(3, 4.2);
  hole.absarc(0, 4.2, 3, 0, Math.PI, false);
  hole.closePath();
  const port = new THREE.Mesh(new THREE.ShapeGeometry(hole, 24), portalMaterial(0x4a0f90, 0xd08bff, new THREE.Vector2(0, 3.6), 4.4));
  port.position.set(-6.6, 0, 0);
  port.rotation.y = -Math.PI / 2;
  g.add(port);
  const cg = new THREE.OctahedronGeometry(1, 0);
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + 0.3;
    const cl = new THREE.Group();
    cl.position.set(Math.cos(a) * 11.5, 0, Math.sin(a) * 11.5);
    if (cl.position.x < -8 && Math.abs(cl.position.z) < 6) continue;
    for (let j = 0; j < 3; j++) {
      const cr = mesh(cg, m.crystal, (Math.random() - 0.5) * 1.4, 0.8, (Math.random() - 0.5) * 1.4, cl);
      cr.scale.set(0.45, 1.6 + Math.random() * 1.6, 0.45);
      cr.rotation.set((Math.random() - 0.5) * 0.7, Math.random() * 3, (Math.random() - 0.5) * 0.7);
    }
    g.add(cl);
  }
  for (const sz of [-4.2, 4.2]) {
    const f = makeFire(0.8, [0x3a0a6a, 0x9a4bff, 0xf0d0ff]);
    f.position.set(-8.4, 6.4, sz);
    g.add(f);
  }
  makeLight(0xb46bff, 140, -10, 3, 0, g);
  return g;
}

export function buildForge() {
  const m = materials();
  const g = new THREE.Group();
  mesh(boxUV(9.6, 1, 8.6), m.stoneDark, -1, 0.5, 0, g);
  mesh(boxUV(9, 5, 8, 4), m.plaster, -1, 3.5, 0, g);
  const tri = new THREE.Shape([new THREE.Vector2(-5, 0), new THREE.Vector2(5, 0), new THREE.Vector2(0, 4.2)]);
  const roofG = new THREE.ExtrudeGeometry(tri, { depth: 10.2, bevelEnabled: false });
  roofG.translate(0, 0, -5.1);
  roofG.rotateY(Math.PI / 2);
  mesh(scaleUV(roofG, 0.35), m.roofRed, -1, 6, 0, g);
  mesh(boxUV(1.8, 12, 1.8), m.stone, -4.2, 6, 2.4, g);
  const cf = makeFire(0.9);
  cf.position.set(-4.2, 12, 2.4);
  g.add(cf);
  emit(cf, 1, 0.4, "smoke");
  mesh(boxUV(0.25, 2.8, 1.8), m.woodDark, 3.55, 2.4, 0, g);
  for (const sz of [-2.4, 2.4]) mesh(new THREE.BoxGeometry(0.1, 1, 1), m.glowWarm, 3.56, 3.3, sz, g, false);
  for (const sz of [-3.2, 3.2]) mesh(new THREE.CylinderGeometry(0.16, 0.16, 4.6, 8), m.woodDark, 7.6, 2.3, sz, g);
  const aw = mesh(boxUV(4.6, 0.25, 7.6), m.wood, 5.6, 4.6, 0, g);
  aw.rotation.z = -0.22;
  mesh(new THREE.BoxGeometry(0.9, 0.7, 0.7), m.iron, 5.4, 0.35, -1.8, g);
  mesh(new THREE.BoxGeometry(1.8, 0.4, 0.62), m.metal, 5.4, 0.9, -1.8, g);
  const horn = mesh(new THREE.ConeGeometry(0.25, 0.8, 10), m.metal, 6.6, 0.9, -1.8, g);
  horn.rotation.z = -Math.PI / 2;
  mesh(boxUV(2.6, 1, 2.2), m.stoneDark, 5.6, 0.5, 2.1, g);
  const lava = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.7), lavaMat);
  lava.rotation.x = -Math.PI / 2;
  lava.position.set(5.6, 1.02, 2.1);
  g.add(lava);
  const lf = makeFire(0.9);
  lf.position.set(5.6, 1, 2.1);
  g.add(lf);
  emit(lf, 0.8, 1.0);
  for (const [x, z] of [[2.6, -3.6], [3.4, -2.9]]) {
    mesh(cylUV(0.5, 0.45, 1.2, 12), m.wood, x, 0.6, z, g);
    for (const y of [0.25, 0.95]) {
      const hoop = mesh(new THREE.TorusGeometry(0.5, 0.04, 6, 16), m.iron, x, y, z, g);
      hoop.rotation.x = Math.PI / 2;
    }
  }
  makeLight(0xff7a30, 120, 5.6, 2.5, 2.2, g);
  return g;
}

export function buildCamp() {
  const m = materials();
  const g = new THREE.Group();
  const tent = (x, z, ry, mat) => {
    const tri = new THREE.Shape([new THREE.Vector2(-2.2, 0), new THREE.Vector2(2.2, 0), new THREE.Vector2(0, 3.1)]);
    const geo = new THREE.ExtrudeGeometry(tri, { depth: 4.4, bevelEnabled: false });
    geo.translate(0, 0, -2.2);
    const t = mesh(geo, mat, x, 0, z, g);
    t.rotation.y = ry;
    const door = mesh(new THREE.PlaneGeometry(1.4, 1.9), m.dark, 0, 0.95, 2.22, null, false);
    t.add(door);
    const p = mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.8, 6), m.woodDark, 0, 1.9, 2.4, null);
    t.add(p);
  };
  // tents face the fire in a half-ring
  for (const [a, mat] of [[2.4, m.clothCream], [3.3, m.clothRed], [4.2, m.clothCream], [5.1, m.clothRed]]) {
    const x = 3 + Math.cos(a) * 7.5, z = 1.5 + Math.sin(a) * 7.5;
    tent(x, z, -a - Math.PI / 2, mat);
  }
  // split-rail log fence around the back of the camp
  for (let k = 0; k < 9; k++) {
    const a = 2.2 + (k / 8) * 3.2;
    const x = 3 + Math.cos(a) * 11, z = 1.5 + Math.sin(a) * 11;
    mesh(new THREE.CylinderGeometry(0.12, 0.14, 1.4, 6), m.woodDark, x, 0.7, z, g);
    if (k < 8) {
      const a2 = 2.2 + ((k + 1) / 8) * 3.2;
      const x2 = 3 + Math.cos(a2) * 11, z2 = 1.5 + Math.sin(a2) * 11;
      for (const y of [0.55, 1.05]) {
        const rail = mesh(new THREE.CylinderGeometry(0.07, 0.07, Math.hypot(x2 - x, z2 - z), 5), m.wood, (x + x2) / 2, y, (z + z2) / 2, g);
        rail.rotation.z = Math.PI / 2;
        rail.rotation.y = -Math.atan2(z2 - z, x2 - x);
      }
    }
  }
  const fx = 3, fz = 1.5;
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2;
    const r = mesh(rockGeo(0.35, k), m.rock, fx + Math.cos(a) * 1.2, 0.15, fz + Math.sin(a) * 1.2, g);
    r.rotation.y = a;
  }
  for (let k = 0; k < 3; k++) {
    const l = mesh(new THREE.CylinderGeometry(0.13, 0.15, 1.6, 7), m.woodDark, fx, 0.25, fz, g);
    l.rotation.set(Math.PI / 2 - 0.35, (k / 3) * Math.PI * 2, 0);
  }
  const fire = makeFire(1.5);
  fire.position.set(fx, 0.1, fz);
  g.add(fire);
  emit(fire, 1.4, 0.6);
  emit(fire, 2.2, 0.5, "smoke");
  makeLight(0xff8a3a, 130, fx, 2, fz, g);
  for (const [x, z, ry] of [[fx + 3, fz, 0], [fx, fz + 3.2, Math.PI / 2], [fx - 2.6, fz - 1.8, 1]]) {
    const b = mesh(new THREE.CylinderGeometry(0.32, 0.34, 2.6, 10), m.wood, x, 0.32, z, g);
    b.rotation.set(0, ry, Math.PI / 2);
  }
  mesh(new THREE.CylinderGeometry(0.12, 0.14, 2.2, 8), m.woodDark, 8, 1.1, 5, g);
  mesh(new THREE.CylinderGeometry(0.38, 0.38, 1.1, 10), m.straw, 8, 1.75, 5, g);
  mesh(new THREE.SphereGeometry(0.3, 12, 10), m.straw, 8, 2.6, 5, g);
  const arm = mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.8, 6), m.woodDark, 8, 2.0, 5, g);
  arm.rotation.z = Math.PI / 2;
  mesh(boxUV(0.2, 2.2, 3.2), m.woodDark, 8, 1.1, -3, g);
  for (let k = 0; k < 4; k++) {
    const sw = mesh(new THREE.BoxGeometry(0.06, 1.6, 0.03), m.metal, 7.8, 1.3, -4.2 + k * 0.8, g);
    sw.rotation.z = 0.12;
  }
  mesh(new THREE.CylinderGeometry(0.09, 0.09, 7, 6), m.woodDark, -1, 3.5, 9, g);
  const fl = makeFlag(2.6, 1.7);
  fl.position.set(-0.9, 6.2, 9);
  g.add(fl);
  mesh(boxUV(1.4, 0.8, 0.9), m.wood, 6.5, 0.4, 4.2, g);
  mesh(new THREE.BoxGeometry(1.45, 0.1, 0.95), m.gold, 6.5, 0.6, 4.2, g);
  return g;
}

export function buildRoost() {
  const m = materials();
  const g = new THREE.Group();
  const prof = [];
  for (let i = 0; i <= 26; i++) {
    const y = -3 + (i / 26) * 36;
    prof.push(new THREE.Vector2(Math.max(2.2, 5.6 - y * 0.085 + Math.sin(i * 1.7) * 0.35), y));
  }
  const sp = new THREE.LatheGeometry(prof, 32);
  const p = sp.attributes.position, v = new THREE.Vector3(), cols = [], c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm(v.x * 0.3 + 5, v.z * 0.3 + v.y * 0.15, 4, 3) - 0.5;
    const s = 1 + n * 0.35;
    v.x *= s;
    v.z *= s;
    p.setXYZ(i, v.x, v.y, v.z);
    const k = 0.36 + fbm(v.y * 0.3, v.x * 0.2, 2, 6) * 0.2;
    const moss = noise(v.x * 0.4, v.y * 0.25 + v.z * 0.4, 9) > 0.62 ? 0.6 : 0;
    c.setRGB(k * (1 - moss) + 0.22 * moss, k * 0.93 * (1 - moss) + 0.34 * moss, k * 0.86 * (1 - moss) + 0.12 * moss, THREE.SRGBColorSpace);
    cols.push(c.r, c.g, c.b);
  }
  sp.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  sp.computeVertexNormals();
  mesh(sp, m.rock, 0, 0, 0, g);
  mesh(cylUV(7, 6, 1.4, 32), m.stone, 0, 32.7, 0, g);
  const nest = mesh(new THREE.TorusGeometry(4.3, 1.0, 12, 48), m.woodDark, 0, 33.9, 0, g);
  nest.rotation.x = Math.PI / 2;
  nest.scale.z = 0.7;
  const stick = new THREE.CylinderGeometry(0.06, 0.08, 2.2, 5);
  for (let k = 0; k < 70; k++) {
    const a = Math.random() * Math.PI * 2, r = 3.4 + Math.random() * 1.8;
    const s = mesh(stick, m.wood, Math.cos(a) * r, 34 + Math.random() * 0.6, Math.sin(a) * r, g);
    s.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
  }
  for (const [x, z] of [[6.3, 0], [-6.3, 0], [0, 6.3], [0, -6.3]]) brazier(g, x, 34.6, z, 0.9);
  makeLight(0xffb060, 160, 0, 37, 0, g);
  return g;
}

export function buildCliffDecor() {
  const m = materials();
  const g = new THREE.Group();
  mesh(new THREE.CylinderGeometry(6, 6.2, 0.4, 40), m.cobble, 0, 0.1, 0, g);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + 0.3;
    const h = 2 + ((k * 37) % 5);
    mesh(cylUV(0.55, 0.65, h, 14), m.stone, Math.cos(a) * 5.4, h / 2, Math.sin(a) * 5.4, g);
    if (k % 2 === 0) mesh(boxUV(1.6, 0.4, 1.6), m.stoneDark, Math.cos(a) * 5.4, h + 0.2, Math.sin(a) * 5.4, g);
  }
  const slab = mesh(boxUV(5.2, 2.4, 0.5), m.stoneDark, 0, 1.6, -2.2, g);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.72), new THREE.MeshStandardMaterial({ map: signText("GENTHRUDEV", "ROBLOX GAME DEVELOPER"), emissive: 0xffffff, emissiveIntensity: 0.25, emissiveMap: null, roughness: 0.8 }));
  sign.position.set(0, 1.6, -1.94);
  sign.material.emissiveMap = sign.material.map;
  g.add(sign);
  slab.rotation.y = 0;
  const fire = makeFire(1.2);
  fire.position.set(3, 0.3, 2.5);
  g.add(fire);
  emit(fire, 1.2, 0.5);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    mesh(rockGeo(0.3, k + 20), m.rock, 3 + Math.cos(a), 0.15, 2.5 + Math.sin(a), g);
  }
  makeLight(0xff8a3a, 70, 3, 2, 2.5, g);
  return g;
}

export function lanternPath(parent, pts) {
  for (const p of pts) lantern(parent, p.x, p.y, p.z);
}

export function makePad(r) {
  const m = materials();
  const g = new THREE.Group();
  const top = new THREE.CylinderGeometry(r, r, 0.7, 64);
  const uv = top.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * r * 0.9, uv.getY(i) * r * 0.9); // ~0.5 m stones instead of giant discs
  mesh(top, m.cobble, 0, -0.1, 0, g);
  // carved stone rim: low kerb blocks around the edge
  const kerb = boxUV(1.6, 0.45, 0.7, 2);
  const n = Math.round((Math.PI * 2 * r) / 1.75);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const b = mesh(kerb, m.stoneDark, Math.cos(a) * (r - 0.3), 0.35, Math.sin(a) * (r - 0.3), g);
    b.rotation.y = -a + Math.PI / 2;
  }
  // inlaid compass ring
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.55, 0.08, 6, 64), m.stone);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.26;
  g.add(ring);
  const under = rockGeo(r * 0.95, r, 1.1);
  const pp = under.attributes.position;
  for (let i = 0; i < pp.count; i++) if (pp.getY(i) > 0) pp.setY(i, pp.getY(i) * 0.1);
  under.computeVertexNormals();
  mesh(under, m.rock, 0, -0.5, 0, g);
  for (let k = 0; k < 2; k++) {
    const a = Math.PI * 0.25 + k * Math.PI * 1.5; // two lanterns, flanking the far side
    lantern(g, Math.cos(a) * (r - 1.1), 0.2, Math.sin(a) * (r - 1.1));
  }
  return g;
}

export function makeScreenFrame(w, h, bottom) {
  const m = materials();
  const g = new THREE.Group();
  const top = bottom + h + 0.4;
  for (const sx of [-1, 1]) {
    mesh(boxUV(0.7, top + 0.6, 0.7), m.woodDark, sx * (w / 2 + 0.55), (top + 0.6) / 2, -0.25, g);
    mesh(new THREE.BoxGeometry(0.4, 0.5, 0.4), m.glowWarm, sx * (w / 2 + 0.55), top + 1.05, -0.25, g, false);
  }
  mesh(boxUV(w + 2.2, 0.6, 0.9), m.wood, 0, top + 0.5, -0.25, g);
  mesh(boxUV(w + 0.6, h + 0.6, 0.3), m.woodDark, 0, bottom + h / 2, -0.25, g);
  return g;
}

export function rockMesh(r, seed) {
  return mesh(rockGeo(r, seed), materials().rock);
}

/* =========================================================
   NEON CITADEL — floating tech city (replaces the castle)
   ========================================================= */
export const cityAnims = [];
const NEON = { cyan: 0x3fe8ff, pink: 0xff3fae, amber: 0xffb347, violet: 0x9b6bff, red: 0xff2d55 };
const neonMat = (hex, k = 2.2) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), toneMapped: false });

function facadeTexture(accent) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 512;
  const g = c.getContext("2d");
  g.fillStyle = "#0a0d15";
  g.fillRect(0, 0, 256, 512);
  const cols = 8, rows = 26, cw = 256 / cols, rh = 512 / rows;
  for (let r = 0; r < rows; r++)
    for (let k = 0; k < cols; k++) {
      const lit = Math.random();
      g.fillStyle = lit < 0.42 ? (Math.random() < 0.55 ? accent : "#ffe6b8") : lit < 0.5 ? "#2a3550" : "#121826";
      g.globalAlpha = lit < 0.42 ? 0.6 + Math.random() * 0.4 : 1;
      g.fillRect(k * cw + 4, r * rh + 4, cw - 8, rh - 7);
    }
  g.globalAlpha = 1;
  g.fillStyle = "#05070c";
  for (let r = 0; r < rows; r += 6) g.fillRect(0, r * rh, 256, 3);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
function signTexture(text, color, sub = "") {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(5,6,12,0.55)";
  g.fillRect(0, 0, 512, 256);
  g.strokeStyle = color;
  g.lineWidth = 6;
  g.shadowColor = color;
  g.shadowBlur = 24;
  g.strokeRect(14, 14, 484, 228);
  g.fillStyle = color;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "bold 96px 'Segoe UI', 'Meiryo', Arial, sans-serif";
  g.fillText(text, 256, sub ? 110 : 128);
  if (sub) {
    g.shadowBlur = 10;
    g.font = "32px 'Consolas', monospace";
    g.fillText(sub, 256, 196);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export function holoPanel(w, h, text, color, sub) {
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: signTexture(text, color, sub), transparent: true, side: THREE.DoubleSide, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(1.6, 1.6, 1.6) })
  );
  const seed = Math.random() * 10;
  cityAnims.push((t) => (m.material.opacity = Math.random() < 0.015 ? 0.2 : 0.85 + 0.15 * Math.sin(t * 3 + seed)));
  return m;
}

export function buildNeonCity() {
  // a planned city: two-tier hex plaza, towers on clean rings (no overlaps), stepped skyline toward the spire
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x1b1f2a, metalness: 0.85, roughness: 0.32 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x0e1118, metalness: 0.7, roughness: 0.5 });
  const deck = new THREE.MeshStandardMaterial({ color: 0x232838, metalness: 0.6, roughness: 0.45 });
  const hex = (r, h, y, mat) => {
    const m = mesh(new THREE.CylinderGeometry(r, r, h, 6), mat, 0, y, 0, g);
    m.rotation.y = Math.PI / 6;
    return m;
  };
  hex(17.5, 1.4, 0.7, metal);
  hex(15, 4, -1.8, dark);
  hex(11, 1.4, 2.1, deck);
  // neon hex outlines
  const hexLine = (r, y, col) => {
    for (let k = 0; k < 6; k++) {
      const a0 = (k / 6) * Math.PI * 2, a1 = ((k + 1) / 6) * Math.PI * 2;
      const x0 = Math.cos(a0) * r, z0 = Math.sin(a0) * r, x1 = Math.cos(a1) * r, z1 = Math.sin(a1) * r;
      const len = Math.hypot(x1 - x0, z1 - z0);
      const e = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.08), neonMat(col, 2.2));
      e.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
      e.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
      g.add(e);
    }
  };
  hexLine(17.5, 1.42, NEON.cyan);
  hexLine(11, 2.82, NEON.pink);
  // front stairs from the lower deck to the upper deck (toward the landing pad, +z)
  for (let k = 0; k < 4; k++) mesh(new THREE.BoxGeometry(6, 0.35, 0.8), deck, 0, 1.55 + k * 0.35, 12.6 - k * 0.8, g);
  for (let k = -2; k <= 2; k++) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 3.5), neonMat(NEON.cyan, 1.6));
    l.position.set(k * 1.2, 1.42, 15.2);
    g.add(l);
  }

  const facades = [facadeTexture("#3fe8ff"), facadeTexture("#ff3fae"), facadeTexture("#ffb347"), facadeTexture("#9b6bff")];
  const accents = [NEON.cyan, NEON.pink, NEON.amber, NEON.violet];
  const blinkers = [];
  const words = [["ゲーム開発", "GAME DEV"], ["GATEBOUND", "COMBAT // ONLINE"], ["LUAU", "SCRIPTS 24/7"], ["GENTHRU", "ネオン"], ["ドラゴン", "DRAGON AIR"], ["LIVE", "● ON AIR"]];
  const tower = (x, z, baseY, w, d, h, k, face) => {
    const mat = new THREE.MeshStandardMaterial({ map: facades[k], emissiveMap: facades[k], emissive: 0xffffff, emissiveIntensity: 1.25, color: 0x666a74, metalness: 0.5, roughness: 0.35 });
    const grp = new THREE.Group();
    grp.position.set(x, baseY, z);
    grp.rotation.y = face;
    g.add(grp);
    mesh(new THREE.BoxGeometry(w + 0.8, 1.2, d + 0.8), dark, 0, 0.6, 0, grp); // podium
    const h1 = h * 0.68, h2 = h - h1;
    mesh(boxUV(w, h1, d, 6), mat, 0, 1.2 + h1 / 2, 0, grp);
    mesh(boxUV(w * 0.72, h2, d * 0.72, 6), mat, 0, 1.2 + h1 + h2 / 2, 0, grp); // setback
    mesh(new THREE.BoxGeometry(w * 0.8, 0.5, d * 0.8), metal, 0, 1.2 + h + 0.25, 0, grp); // crown
    const ring = new THREE.Mesh(new THREE.BoxGeometry(w * 1.02, 0.12, d * 1.02), neonMat(accents[k], 2.2));
    ring.position.y = 1.2 + h1;
    grp.add(ring);
    for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(0.07, h1, 0.07), neonMat(accents[k], 1.8));
      e.position.set((sx * w) / 2, 1.2 + h1 / 2, (sz * d) / 2);
      grp.add(e);
    }
    const ant = mesh(new THREE.CylinderGeometry(0.05, 0.08, 3.5, 6), metal, 0, 1.2 + h + 2.2, 0, grp);
    const bl = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), neonMat(NEON.red, 3));
    bl.position.y = 1.9;
    ant.add(bl);
    blinkers.push(bl);
    return { grp, h, w, d };
  };
  // inner ring: 5 tall towers on the upper deck (front slot left open for the stairs)
  const inner = [];
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 2; // k=0 sits at +z (front) → skipped
    if (k === 0) continue;
    const r = 7.6, x = Math.cos(a) * r, z = Math.sin(a) * r;
    const t = tower(x, z, 2.8, 3.6, 3.6, 22 + ((k * 7) % 4) * 3, k % 4, -a + Math.PI / 2);
    inner.push(t);
    if (k % 2) {
      const [t1, t2] = words[k % words.length];
      const p = holoPanel(3.4, 1.7, t1, ["#3fe8ff", "#ff3fae", "#ffd25a", "#b48bff"][k % 4], t2);
      p.position.set(0, 9 + (k % 3) * 3, 1.86);
      t.grp.add(p);
    }
  }
  // outer ring: 6 shorter towers on the lower deck, between the inner ones, front sector kept clear
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 2 + Math.PI / 8;
    const fz = Math.sin(a);
    if (fz > 0.55) continue; // keep the plaza facing the pad open
    const r = 14.2, x = Math.cos(a) * r, z = Math.sin(a) * r;
    const t = tower(x, z, 1.4, 3, 3, 9 + ((k * 5) % 3) * 2.5, (k + 1) % 4, -a + Math.PI / 2);
    if (k % 3 === 0) {
      const [t1, t2] = words[(k + 2) % words.length];
      const p = holoPanel(2.8, 1.4, t1, ["#ff3fae", "#3fe8ff", "#ffd25a"][k % 3], t2);
      p.position.set(0, 5, 1.56);
      t.grp.add(p);
    }
  }
  // sky bridges between neighbouring inner towers
  for (let i = 0; i < inner.length - 1; i++) {
    const a = inner[i].grp.position, b = inner[i + 1].grp.position;
    const y = 12 + i * 1.5;
    const len = a.distanceTo(b) - 3.4;
    const br = mesh(new THREE.BoxGeometry(len, 0.5, 1.1), metal, (a.x + b.x) / 2, y, (a.z + b.z) / 2, g);
    br.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
    const nl = new THREE.Mesh(new THREE.BoxGeometry(len, 0.06, 0.06), neonMat(NEON.cyan, 2));
    nl.position.y = -0.3;
    br.add(nl);
  }
  // central spire
  mesh(new THREE.CylinderGeometry(0.9, 2.4, 44, 16), metal, 0, 2.8 + 22, 0, g);
  for (let y = 8; y < 46; y += 5) {
    const band = new THREE.Mesh(new THREE.TorusGeometry(2.4 - ((y - 2.8) / 44) * 1.4, 0.07, 6, 32), neonMat(y % 10 === 3 ? NEON.pink : NEON.cyan, 2));
    band.rotation.x = Math.PI / 2;
    band.position.y = y;
    g.add(band);
  }
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.6, 0), neonMat(NEON.cyan, 2.6));
  core.position.y = 50;
  g.add(core);
  const halos = [[10, 34, NEON.cyan], [6.5, 42, NEON.pink], [13, 26, NEON.violet]].map(([r, y, col]) => {
    const h = new THREE.Mesh(new THREE.TorusGeometry(r, 0.12, 6, 96), neonMat(col, 2));
    h.position.y = y;
    h.rotation.x = Math.PI / 2;
    g.add(h);
    return h;
  });
  const big = holoPanel(12, 3.6, "GENTHRU // DEV", "#ff2d55", "NEON CITADEL — WORK 01");
  big.position.set(0, 17, 8.5);
  g.add(big);
  const cars = [];
  for (let i = 0; i < 22; i++) {
    const car = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.18, 1.1), neonMat(i % 2 ? NEON.cyan : NEON.amber, 2.5));
    car.userData = { r: 18 + Math.random() * 6, y: 14 + Math.random() * 20, sp: (0.3 + Math.random() * 0.4) * (i % 2 ? 1 : -1), a: Math.random() * 6.28 };
    g.add(car);
    cars.push(car);
  }
  makeLight(0x3fe8ff, 260, -6, 16, 4, g);
  makeLight(0xff3fae, 220, 7, 11, -3, g);
  cityAnims.push((t) => {
    core.rotation.y = t * 0.8;
    core.position.y = 50 + Math.sin(t * 1.5) * 0.5;
    halos.forEach((h, i) => (h.rotation.z = t * (0.15 + i * 0.07) * (i % 2 ? -1 : 1)));
    blinkers.forEach((b, i) => (b.visible = Math.sin(t * 3 + i) > 0.2));
    for (const c of cars) {
      const u = c.userData;
      const a = u.a + t * u.sp;
      c.position.set(Math.cos(a) * u.r, u.y + Math.sin(t + u.r) * 0.5, Math.sin(a) * u.r);
      c.rotation.y = -a + (u.sp > 0 ? 0 : Math.PI);
    }
  });
  return g;
}

export function makeNeonFrame(w, h, bottom) {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x1b1f2a, metalness: 0.85, roughness: 0.3 });
  for (const sx of [-1, 1]) mesh(new THREE.BoxGeometry(0.35, bottom + h + 0.8, 0.35), metal, sx * (w / 2 + 0.45), (bottom + h + 0.8) / 2, -0.25, g);
  mesh(new THREE.BoxGeometry(w + 0.5, h + 0.5, 0.25), metal, 0, bottom + h / 2, -0.2, g);
  const t = 0.07, m = neonMat(NEON.cyan, 2.4);
  for (const [bw, bh, x, y] of [[w + 0.3, t, 0, bottom + h + 0.15], [w + 0.3, t, 0, bottom - 0.15], [t, h + 0.3, w / 2 + 0.15, bottom + h / 2], [t, h + 0.3, -w / 2 - 0.15, bottom + h / 2]]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.05), m);
    b.position.set(x, y, -0.05);
    g.add(b);
  }
  return g;
}
