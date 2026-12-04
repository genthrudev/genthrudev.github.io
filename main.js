import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { LANDMARKS, GATE, buildWorld } from "./js/world.js";
import { makeSlime, makeTrail, SLIME_FOOT as KNIGHT_FOOT, SLIME_RIDE } from "./js/slime.js";
import { createNPCs } from "./js/npcs.js";
import { ICONS, iconFor } from "./js/icons.js";
import { loadDragonAsset, makeDragonFromAsset, paletteTexture } from "./js/dragonModel.js";
import { REGIONS } from "./js/content.js";
import { SoundEngine } from "./js/audio.js";
import { createWorks } from "./js/works.js";
import { createAbout } from "./js/about.js";

const $ = (id) => document.getElementById(id);
const UP = new THREE.Vector3(0, 1, 0);
const LAST = REGIONS.length - 1;
const MAX_BOOST = 70, CRUISE = 30, WALK = 6.2, RUN = 10.5;
const DS = 1.25; // dragon scale
const smooth = THREE.MathUtils.smoothstep;
const clamp = THREE.MathUtils.clamp;
const easeInOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const dampF = (rate, dt) => 1 - Math.exp(-rate * dt);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const sound = new SoundEngine();

/* =========================================================
   Loader
   ========================================================= */
let loadPct = 0;
const loadTimer = setInterval(() => {
  loadPct = Math.min(loadPct + Math.random() * 7, 92);
  $("loader-fill").style.width = loadPct + "%";
  $("loader-pct").textContent = Math.floor(loadPct) + "%";
}, 110);

/* =========================================================
   Renderer + post
   ========================================================= */
const renderer = new THREE.WebGLRenderer({ canvas: $("webgl"), antialias: false, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(64, innerWidth / innerHeight, 0.1, 30000);
scene.add(camera);

const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.setSize(innerWidth, innerHeight);
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.85, 0.6, 0.62);
composer.addPass(bloom);
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAb: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform float uAb; varying vec2 vUv;
    float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec2 c = vUv - 0.5; float d = length(c);
      vec2 off = c * (0.0015 + uAb*0.012);
      vec3 col = vec3(texture2D(tDiffuse, vUv+off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv-off).b);
      col *= 1.0 - 0.42*smoothstep(0.32, 0.9, d);
      col += (rnd(vUv*fract(uTime)*100.0) - 0.5) * 0.03;
      col = mix(col, col*vec3(1.04,1.0,0.94), 0.6);
      gl_FragColor = vec4(col, 1.0);
    }`,
});
composer.addPass(grade);

/* =========================================================
   Flight path
   ========================================================= */
const hoverPts = LANDMARKS.map((l) => V(...l.hover));
const gatePt = V(GATE.c[0], GATE.c[1] + 10, GATE.c[2]);
const pts = [];
let swing = 1;
LANDMARKS.forEach((l, i) => {
  pts.push(hoverPts[i].clone());
  let prev = hoverPts[i];
  if (i === 0) {
    pts.push(gatePt.clone());
    prev = V(8, gatePt.y + 2, GATE.c[2] - 38);
    pts.push(prev);
  }
  if (i < LANDMARKS.length - 1) {
    const mid = prev.clone().lerp(hoverPts[i + 1], 0.5).add(V(swing * 20, -7, 0));
    swing *= -1;
    pts.push(mid);
  }
});
const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
const PATH_LEN = curve.getLength();
const SAMPLES = 700;
const samples = curve.getSpacedPoints(SAMPLES);
const regionU = hoverPts.map((hp) => {
  let best = 0, bd = Infinity;
  samples.forEach((s, k) => {
    const d = s.distanceToSquared(hp);
    if (d < bd) { bd = d; best = k; }
  });
  return best / SAMPLES;
});

/* =========================================================
   World + characters
   ========================================================= */
let world, LM, dragon, knight, ktrail, npcs, wild = [], trails, speedLines, slData, works;
const screens = [];

function placeholderTexture(title) {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 576;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(512, 288, 40, 512, 288, 620);
  grd.addColorStop(0, "#1f1711");
  grd.addColorStop(1, "#060403");
  g.fillStyle = grd;
  g.fillRect(0, 0, 1024, 576);
  g.fillStyle = "rgba(255,255,255,0.025)";
  for (let y = 0; y < 576; y += 4) g.fillRect(0, y, 1024, 1);
  g.strokeStyle = "rgba(232,176,74,0.55)";
  g.lineWidth = 5;
  g.strokeRect(18, 18, 988, 540);
  g.strokeStyle = "rgba(232,176,74,0.4)";
  g.lineWidth = 4;
  g.beginPath();
  g.arc(512, 236, 60, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = "rgba(232,176,74,0.5)";
  g.beginPath();
  g.moveTo(493, 203);
  g.lineTo(545, 236);
  g.lineTo(493, 269);
  g.fill();
  g.textAlign = "center";
  g.fillStyle = "rgba(243,230,200,0.9)";
  g.font = "bold 54px Georgia, serif";
  g.fillText(title.toUpperCase(), 512, 380);
  g.fillStyle = "rgba(232,176,74,0.8)";
  g.font = "26px 'Courier New', monospace";
  g.fillText("— NO FOOTAGE YET —", 512, 430);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const strip = (s) => s.replace(/<[^>]+>.*?<\/[^>]+>/g, "").replace(/<[^>]+>/g, "").trim();

function buildScreens() {
  LM.forEach((l, i) => {
    if (!l.screenV) return;
    const r = REGIONS[i], sv = l.screenV;
    let map = placeholderTexture(strip(r.title || r.name)), video = null;
    if (r.video) {
      video = document.createElement("video");
      Object.assign(video, { src: r.video, muted: true, loop: true, playsInline: true, crossOrigin: "anonymous", preload: "auto" });
      map = new THREE.VideoTexture(video);
      map.colorSpace = THREE.SRGBColorSpace;
    }
    const mat = new THREE.MeshBasicMaterial({ map, toneMapped: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(sv.w, sv.h), mat);
    mesh.position.copy(sv.center);
    mesh.rotation.y = sv.rotY;
    scene.add(mesh);
    screens[i] = { mat, video };
  });
}

class Trail {
  constructor(color, n = 46) {
    this.n = n;
    this.pts = [];
    this.color = new THREE.Color(color);
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 6);
    this.col = new Float32Array(n * 6);
    geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(this.col, 3));
    const idx = [];
    for (let i = 0; i < n - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setIndex(idx);
    this.geo = geo;
    this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }));
    this.mesh.frustumCulled = false;
  }
  update(p, up, intensity) {
    this.pts.unshift(p.clone());
    if (this.pts.length > this.n) this.pts.pop();
    for (let i = 0; i < this.n; i++) {
      const q = this.pts[Math.min(i, this.pts.length - 1)];
      const f = 1 - i / (this.n - 1);
      const w = 0.22 * f;
      this.pos.set([q.x + up.x * w, q.y + up.y * w, q.z + up.z * w, q.x - up.x * w, q.y - up.y * w, q.z - up.z * w], i * 6);
      const k = f * f * intensity;
      this.col.set([this.color.r * k, this.color.g * k, this.color.b * k, this.color.r * k, this.color.g * k, this.color.b * k], i * 6);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}

let dragonAsset = null, chibiAsset = null;
function buildEverything() {
  world = buildWorld(renderer, scene, samples);
  LM = world.landmarks;
  dragon = makeDragonFromAsset(dragonAsset);
  dragon.root.scale.setScalar(DS);
  scene.add(dragon.root);
  knight = makeSlime();
  scene.add(knight.group);
  ktrail = makeTrail(scene);
  wild = [
    { d: makeDragonFromAsset(dragonAsset, { palette: paletteTexture("models/dragon/palette_alt_2.png"), glow: 0x3fe8ff, light: false }), c: V(150, 46, -210), R: 50, sp: 0.2, a: 0 },
    { d: makeDragonFromAsset(dragonAsset, { palette: paletteTexture("models/dragon/palette_alt_1.png"), glow: 0xb46bff, light: false }), c: V(-130, 38, -360), R: 60, sp: -0.16, a: 2 },
  ];
  for (const w of wild) {
    w.d.root.scale.setScalar(DS * 0.9);
    scene.add(w.d.root);
  }
  trails = [new Trail(0xffa860), new Trail(0xffa860)];
  trails.forEach((t) => scene.add(t.mesh));
  const SL = 160;
  slData = [];
  for (let i = 0; i < SL; i++) {
    const a = Math.random() * Math.PI * 2, r = 2.5 + Math.random() * 9;
    slData.push({ x: Math.cos(a) * r, y: Math.sin(a) * r * 0.7, z: -Math.random() * 60, len: 2 + Math.random() * 4 });
  }
  const slGeo = new THREE.BufferGeometry();
  slGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SL * 6), 3));
  speedLines = new THREE.LineSegments(slGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  speedLines.frustumCulled = false;
  camera.add(speedLines);
  buildScreens();
  makeZzz();
  works = createWorks({ regions: REGIONS, sound, chibiAsset, onChange: () => setMode("world") });
  about = createAbout({ chibiAsset, onChange: () => setMode("world") });
  labelEls = LM.map((l, i) => {
    const d = document.createElement("div");
    d.className = "place";
    d.innerHTML = `<b>${REGIONS[i].name.toUpperCase()}</b><span></span><i></i>`;
    $("labels").appendChild(d);
    return d;
  });

  const l0 = LM[0];
  D.pos.copy(l0.landV).setY(l0.groundY);
  D.dir.copy(l0.dirV);
  K.pos.copy(l0.spawnV).setY(l0.spawnV.y + KNIGHT_FOOT);
  K.dir.copy(l0.dirV);
  cam.yaw = Math.atan2(-l0.dirV.x, -l0.dirV.z);
  const mp0 = mountPoint(l0);
  npcs = createNPCs({
    scene,
    center: l0.spawnV,
    heightAt: (x, z) => (l0.island.tAt(x, z) < 0.78 ? l0.island.heightAt(x, z) : null),
    ok: (x, z) =>
      Math.hypot(x - l0.landV.x, z - l0.landV.z) > 7.5 &&
      Math.hypot(x - mp0.x, z - mp0.z) > 4 &&
      Math.hypot(x - l0.spawnV.x, z - l0.spawnV.z) > 3.5 &&
      world.colliders.every((c) => Math.hypot(x - c.x, z - c.z) > c.r + 1.6),
    sound,
  });
  world.colliders.push(...npcs.colliders);
}

/* =========================================================
   Modes: "world" (medieval night realm) · "cyber" (WORKS) · "void" (ABOUT)
   ========================================================= */
let mode = "world", about = null, labelEls = [], nearLand = -1;
function setMode(m, workIdx = 0) {
  if (m === mode || !ready) return;
  const f = $("flash");
  f.classList.remove("go");
  void f.offsetWidth;
  f.classList.add("go");
  sound.play("flash", { vol: 0.45 });
  if (m === "cyber") sound.play("cyber_enter", { vol: 0.7 });
  setTimeout(() => {
    if (mode === "cyber") works.close();
    if (mode === "void") about.close();
    mode = m;
    document.body.classList.toggle("mode-cyber", m === "cyber");
    document.body.classList.toggle("mode-void", m === "void");
    sound.setMode(m);
    if (m === "cyber") works.open(workIdx);
    if (m === "void") about.open();
    const sc = m === "cyber" ? works : m === "void" ? about : null;
    renderPass.scene = sc ? sc.scene : scene;
    renderPass.camera = sc ? sc.camera : camera;
  }, 260);
}

/* =========================================================
   State
   ========================================================= */
const state = {
  phase: "pre", pt: 0, ti: 0, queue: null, freeMode: false, asleep: true,
  u: 0, speed: 0, moveDir: 1, offX: 0, offY: 0, vX: 0, bank: 0, hb: 1, stamina: 100, boost: 0, roar: 0,
};
const D = { pos: V(), dir: V(0, 0, -1) };
const F = { yaw: 0, pitch: 0 }; // free-flight steering
const K = { pos: V(), vel: V(), dir: V(0, 0, -1), walk: 0, pose: "stand", from: V(), to: V(), B: V(), mounted: false, jy: 0, vy: 0, jumps: 0, flip: 0, moved: false };
const cam = { yaw: 0, pitch: 0, drag: false, lx: 0 };
const anim = { from: V(), ctrl: V(), to: V(), dur: 2, dirFrom: V(), dirTo: V() };
const bez = (a, b, c, k, out) => out.set(0, 0, 0).addScaledVector(a, (1 - k) * (1 - k)).addScaledVector(b, 2 * (1 - k) * k).addScaledVector(c, k * k);
const keys = new Set();
const mouse = { x: 0, y: 0 };
let touchBoost = false;
let ready = false;

const atCliff = () => state.ti === 0;
window.__dbg = { state, K, D, log: [] };
const groundAt = (x, z) => {
  const l = LM[state.ti];
  if (l.key === "cliff") return l.island.heightAt(x, z);
  return l.groundY;
};

function mountKnight() {
  dragon.saddle.add(knight.group);
  knight.group.position.set(0, SLIME_RIDE / DS, 0);
  knight.group.quaternion.identity();
  knight.group.scale.setScalar(1 / DS);
  K.mounted = true;
}
function dismountKnight() {
  scene.attach(knight.group);
  knight.group.scale.setScalar(1);
  K.mounted = false;
  knight.group.getWorldPosition(K.from);
  K.pos.copy(K.from);
}
function mountPoint(l) {
  const p = l.landV.clone().addScaledVector(l.sideV, l.key === "cliff" ? 2.9 : -2.6);
  const g = l.key === "cliff" ? l.island.heightAt(p.x, p.z) ?? l.groundY : l.groundY;
  return p.setY(g + KNIGHT_FOOT);
}

/* ---------- sequences ---------- */
function startLand() {
  const l = LM[state.ti];
  anim.from.copy(D.pos);
  anim.to.copy(l.landV).setY(l.groundY + 1.2);
  anim.ctrl.copy(anim.from).lerp(anim.to, 0.55);
  anim.ctrl.y = Math.max(anim.from.y, anim.to.y) + 2;
  anim.dur = clamp(anim.from.distanceTo(anim.to) / 14, 2, 8);
  anim.dirFrom.copy(D.dir);
  anim.dirTo.copy(l.dirV).multiplyScalar(l.faceOut ? 1 : -1);
  state.phase = "land";
  state.pt = 0;
  const r = REGIONS[state.ti];
  showTitle(state.ti === 0 ? r.kicker : r.type === "work" ? `WORK ${String(workNumber(state.ti)).padStart(2, "0")}` : `REGION ${String(state.ti).padStart(2, "0")}`, r.name);
}
function startTakeoff() {
  const target = state.queue ?? state.ti;
  anim.from.copy(D.pos);
  anim.to.copy(curve.getPointAt(regionU[state.ti]));
  anim.ctrl.set(anim.from.x, anim.to.y + 2, anim.from.z);
  anim.dur = 2.4;
  anim.dirFrom.copy(D.dir);
  const sign = Math.sign(regionU[target] - regionU[state.ti]) || 1;
  anim.dirTo.copy(curve.getTangentAt(regionU[state.ti])).multiplyScalar(sign);
  anim.dirTo.y = 0;
  anim.dirTo.normalize();
  state.phase = "takeoff";
  state.pt = 0;
  state.offX = state.offY = 0;
  sound.whoosh(1.6, 0.9);
}
function onLanded() {
  sound.thud();
  if (state.queue !== null) return startTakeoff();
  const l = LM[state.ti];
  if (l.screenV || l.key === "cliff") {
    dismountKnight();
    K.B.copy(mountPoint(l));
    state.phase = "dismount";
    state.pt = 0;
  } else showSettledUI();
}
function showSettledUI() {
  const i = state.ti, r = REGIONS[i];
  if (r.type === "hero") hero.classList.add("show");
  else {
    renderPanel(i);
    panel.classList.add("show");
  }
  hint.innerHTML = i === 0 ? "" : i < LAST ? "PRESS <kbd>SPACE</kbd> TO FLY ON" : "JOURNEY COMPLETE · <kbd>SPACE</kbd> RETURN TO THE CLIFF";
  if (i !== 0) hint.classList.add("show");
  screens[i]?.video?.play().catch(() => {});
}

function goTo(i) {
  if (!ready || i < 0 || i > LAST) return;
  if (mode !== "world") setMode("world");
  const p = state.phase;
  if (p === "freefly") {
    landAt(i);
    return;
  }
  if (p === "fly") {
    if (i !== state.ti) {
      state.ti = i;
      setActive(i);
    }
    return;
  }
  if (p === "pre") return;
  if (i === state.ti && state.queue === null && p !== "free" && p !== "intro") return;
  state.queue = i;
  setActive(i);
  hideUI();
  screens[state.ti]?.video?.pause();
  if (p === "intro" || p === "free") {
    K.to.copy(mountPoint(LM[state.ti]));
    state.phase = "approach";
    state.pt = 0;
  } else if (p === "landed" || p === "land") startTakeoff();
  else if (["dismount", "walk", "watch"].includes(p)) {
    K.from.copy(K.pos);
    state.phase = "return";
    state.pt = 0;
  }
}
function wakeDragon() {
  state.asleep = false;
  sound.play("roar", { vol: 0.25, rate: 1.25, dur: 1.6, reverb: 0.3 });
}
const zzz = [];
function makeZzz() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#ffffff";
  g.font = "bold 96px 'Inter Tight', Arial, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("Z", 64, 70);
  const tex = new THREE.CanvasTexture(c);
  for (let i = 0; i < 3; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, color: new THREE.Color(1.6, 0.4, 0.5) }));
    sp.userData.off = i / 3;
    scene.add(sp);
    zzz.push(sp);
  }
}
function updateZzz(t) {
  const head = dragon.head;
  const show = state.asleep && atCliff() && mode === "world";
  const hp = head ? head.getWorldPosition(new THREE.Vector3()) : D.pos;
  for (const sp of zzz) {
    const k = (t * 0.35 + sp.userData.off) % 1;
    sp.visible = show;
    sp.position.set(hp.x + Math.sin(k * 6 + sp.userData.off * 9) * 0.5 + k * 0.8, hp.y + 0.8 + k * 3, hp.z);
    sp.scale.setScalar(0.4 + k * 0.9);
    sp.material.opacity = Math.sin(k * Math.PI) * 0.9;
  }
}
function slimeJump() {
  if (K.jumps === 0 && K.jy <= 0.001) {
    K.vy = 8.2;
    K.jumps = 1;
    knight.kick?.(6);
    sound.boing(1);
  } else if (K.jumps === 1) {
    K.vy = 8.8;
    K.jumps = 2;
    K.flip = 0.0001; // start the mid-air somersault
    knight.kick?.(8);
    sound.boing(1.35);
  }
}
function collideFlight() {
  // islands: never sink into the ground or the rock underneath
  for (const s of world.solids) {
    const dx = D.pos.x - s.x, dz = D.pos.z - s.z, d = Math.hypot(dx, dz);
    if (d > s.r * 1.08) continue;
    const top = (s.heightAt(D.pos.x, D.pos.z) ?? s.cy) + 4.5;
    const bottom = s.cy - s.depth * (1 - d / (s.r * 1.1));
    if (D.pos.y < top && D.pos.y > bottom) {
      if (D.pos.y > s.cy - 3) {
        D.pos.y += (top - D.pos.y) * 0.35;
        F.pitch = Math.max(F.pitch, 0.25);
      } else {
        const k = (s.r * 1.08) / Math.max(d, 0.001);
        D.pos.x = s.x + dx * k;
        D.pos.z = s.z + dz * k;
      }
    }
  }
  // trees + buildings: slide around them
  const push = (x, z, r, y0, h) => {
    if (D.pos.y > y0 + h + 3 || D.pos.y < y0 - 2) return;
    const dx = D.pos.x - x, dz = D.pos.z - z, d = Math.hypot(dx, dz), min = r + 3.2;
    if (d < min && d > 0.001) {
      D.pos.x = x + (dx / d) * min;
      D.pos.z = z + (dz / d) * min;
    }
  };
  for (const t of world.treeCols) push(t.x, t.z, t.r, t.y, t.h);
  for (const l of LM) if (l.structR) push(l.c[0], l.c[2], l.structR, l.c[1], l.structH);
}
function landAt(i) {
  state.ti = i;
  state.queue = null;
  setActive(i);
  hideUI();
  startLand();
}
function enterFreeFly() {
  state.phase = "freefly";
  state.pt = 0;
  F.yaw = Math.atan2(-D.dir.x, -D.dir.z);
  F.pitch = 0;
  state.speed = Math.max(state.speed, 14);
  hint.innerHTML = '<b style="color:#ff0033">FREE FLIGHT</b><span class="hk"><kbd>W</kbd><kbd>S</kbd> CLIMB / DIVE</span><span class="hk"><kbd>A</kbd><kbd>D</kbd> TURN</span><span class="hk"><kbd class="wide">SPACE</kbd> BOOST</span><span class="hk"><kbd>E</kbd> LAND</span>';
  hint.classList.add("show");
}
function toggleFree() {
  state.freeMode = !state.freeMode;
  $("free-btn").classList.toggle("on", state.freeMode);
  $("free-btn").textContent = state.freeMode ? "✈ FREE FLIGHT: ON" : "✈ FREE FLIGHT";
  if (state.freeMode && state.phase === "fly") enterFreeFly();
  else if (!state.freeMode && state.phase === "freefly") {
    let best = 0, bd = Infinity;
    LM.forEach((l, i) => { const d = D.pos.distanceTo(l.hoverV); if (d < bd) { bd = d; best = i; } });
    landAt(best);
  }
}
$("free-btn").onclick = () => ready && toggleFree();
function hideUI() {
  panel.classList.remove("show");
  hero.classList.remove("show");
  hint.classList.remove("show");
  $("prompt").classList.remove("show");
}

/* ---------- input ---------- */
addEventListener("keydown", (e) => {
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
  keys.add(e.code);
  if (!ready || classicOpen() || mode !== "world") {
    if (e.code === "Escape") closeClassic();
    return;
  }
  if (state.phase === "intro") return skipIntro();
  const p = state.phase;
  const settled = !["fly", "takeoff"].includes(p);
  const nextI = state.ti === LAST && state.queue === null ? 0 : (state.queue ?? state.ti) + 1;
  if (e.code === "KeyF") toggleFree();
  if (p === "free" && e.code === "Space" && !e.repeat) slimeJump();
  if (p === "freefly") {
    if (e.code === "KeyE" && nearLand >= 0) landAt(nearLand);
  } else if (p === "free") {
    const npcNear = LM[state.ti].key === "cliff" && !nearMount ? npcs.near(K.pos) : null;
    if (e.code === "KeyE" && npcNear) npcs.talk(npcNear);
    else if ((e.code === "KeyE" || e.code === "Enter") && nearMount) goTo(1);
    if (e.code === "Enter" && !nearMount) goTo(1);
  } else {
    if (e.code === "Space" && !e.repeat && settled) goTo(nextI);
    if (e.code === "KeyE" || e.code === "Enter") goTo(nextI);
    if (e.code === "KeyQ" || e.code === "Backspace") goTo((state.queue ?? state.ti) - 1);
  }
  if (e.code === "KeyC") openClassic();
  if (e.code === "KeyM") toggleSound();
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => keys.clear());
addEventListener("pointermove", (e) => {
  if (e.pointerType === "mouse") {
    mouse.x = (e.clientX / innerWidth) * 2 - 1;
    mouse.y = -((e.clientY / innerHeight) * 2 - 1);
  }
  if (cam.drag) {
    cam.yaw -= (e.clientX - cam.lx) * 0.005;
    cam.pitch = clamp(cam.pitch + e.movementY * 0.004, -0.6, 1.2);
    cam.lx = e.clientX;
  }
});
const canvasEl = $("webgl");
canvasEl.addEventListener("pointerdown", (e) => {
  if (state.phase === "intro") return skipIntro();
  cam.drag = true;
  cam.lx = e.clientX;
  if (e.pointerType === "touch") touchBoost = true;
});
addEventListener("pointerup", () => {
  cam.drag = false;
  touchBoost = false;
});
let wheelLock = 0;
addEventListener(
  "wheel",
  (e) => {
    if (classicOpen() || mode !== "world" || e.target.closest(".panel") || state.phase === "free" || state.phase === "freefly") return;
    const now = performance.now();
    if (now < wheelLock || Math.abs(e.deltaY) < 25) return;
    wheelLock = now + 1100;
    goTo((state.queue ?? state.ti) + (e.deltaY > 0 ? 1 : -1));
  },
  { passive: true }
);

/* =========================================================
   UI
   ========================================================= */
const panel = $("panel"), hero = $("hero"), hint = $("hint");
let titleTimer, nearMount = false;
function workNumber(i) {
  return REGIONS.slice(0, i + 1).filter((r) => r.type === "work").length;
}
function showTitle(kicker, name) {
  const el = $("region-title");
  $("rt-kicker").textContent = kicker.toUpperCase();
  $("rt-name").textContent = name.toUpperCase();
  el.classList.remove("show");
  void el.offsetWidth;
  el.classList.add("show");
  clearTimeout(titleTimer);
  titleTimer = setTimeout(() => el.classList.remove("show"), 3000);
  sound.chime();
}
function renderPanel(i) {
  const r = REGIONS[i];
  let html = "";
  if (r.type === "work") {
    html = `<div class="panel-kicker">WORK ${String(workNumber(i)).padStart(2, "0")} · ${r.name.toUpperCase()}</div>
      <h2>${r.title}</h2><p>${r.desc}</p>
      <div class="tags">${r.tags.map((t) => `<span>${t}</span>`).join("")}</div>
      <div class="details" id="details">${r.details}</div>
      <div class="panel-btns"><button class="btn" id="infos-btn">INFOS</button><button class="btn" id="theatre-btn">▶ WORKS THEATRE</button><a class="btn primary" href="${r.visit}" target="_blank" rel="noopener">VISIT</a></div>`;
  } else if (r.type === "about") {
    html = `<div class="panel-kicker">REGION · ${r.name.toUpperCase()}</div><h2>${r.title}</h2><p>${r.bio}</p>
      <div class="stats">${r.stats.map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join("")}</div>
      <div class="skills">${r.skills.map(([n, v]) => `<div class="skill"><span>${n}</span><i style="--v:${v}%"></i></div>`).join("")}</div>`;
  } else if (r.type === "contact") {
    html = `<div class="panel-kicker">REGION · ${r.name.toUpperCase()}</div><h2>${r.title}</h2><p>${r.text}</p>
      <div class="links">${r.links.map((l) => `<a class="btn soc ${l.primary ? "primary" : ""}" href="${l.href}" target="_blank" rel="noopener">${iconFor(l.label + l.href)}<span>${l.label}</span></a>`).join("")}</div>`;
  }
  panel.innerHTML = html;
  const ib = $("infos-btn");
  if (ib) ib.onclick = () => $("details").classList.toggle("open");
  const tb = $("theatre-btn");
  if (tb) tb.onclick = () => setMode("cyber", workNumber(i) - 1);
  wireSounds(panel);
}
const track = $("tl-track");
for (let k = 0; k <= 60; k++) {
  const m = document.createElement("i");
  m.className = "tl-minor";
  m.style.left = (k / 60) * 100 + "%";
  track.appendChild(m);
}
const ticks = REGIONS.map((r, i) => {
  const b = document.createElement("button");
  b.className = "tl-tick";
  b.title = r.name;
  b.style.left = regionU[i] * 100 + "%";
  b.onclick = () => goTo(i);
  track.appendChild(b);
  return b;
});
$("tl-prev").onclick = () => goTo((state.queue ?? state.ti) - 1);
$("tl-next").onclick = () => goTo((state.queue ?? state.ti) + 1);
document.querySelectorAll("[data-goto]").forEach((el) =>
  el.addEventListener("click", (e) => {
    e.preventDefault();
    goTo(+el.dataset.goto);
  })
);
$("works-pill").onclick = () => {
  if (!ready) return;
  mode === "cyber" ? setMode("world") : setMode("cyber", Math.max(0, REGIONS[state.ti].type === "work" ? workNumber(state.ti) - 1 : 0));
};
$("about-pill").onclick = () => ready && (mode === "void" ? setMode("world") : setMode("void"));
$("ride-btn").onclick = () => goTo(1);
$("hero-works").onclick = () => ready && setMode("cyber", 0);
$("prompt").onclick = () => (state.phase === "freefly" && nearLand >= 0 ? landAt(nearLand) : goTo(1));
function setActive(i) {
  ticks.forEach((b, k) => b.classList.toggle("active", k === i));
  $("tl-label").textContent = `${String(i).padStart(2, "0")}. ${REGIONS[i].name.toUpperCase()}`;
  document.querySelectorAll(".pill[data-goto]").forEach((p) => p.classList.toggle("active", +p.dataset.goto === i));
}
function renderClassic() {
  const ws = REGIONS.filter((r) => r.type === "work");
  const about = REGIONS.find((r) => r.type === "about");
  const contact = REGIONS.find((r) => r.type === "contact");
  $("classic-inner").innerHTML = `
    <button class="btn classic-close" id="classic-close">✕ BACK TO THE SKY</button>
    <p class="panel-kicker">// ROBLOX GAME DEVELOPER</p><h1>GENTHRUDEV</h1>
    <p class="classic-lead">${about.bio}</p><h2>Works</h2>
    <div class="classic-grid">${ws.map((w) => `<article><div class="panel-kicker">${w.name.toUpperCase()}</div><h3>${w.title}</h3><p>${w.desc}</p><p class="small">${w.details}</p><div class="tags">${w.tags.map((t) => `<span>${t}</span>`).join("")}</div></article>`).join("")}</div>
    <h2>Skills</h2><div class="skills">${about.skills.map(([n, v]) => `<div class="skill"><span>${n}</span><i style="--v:${v}%"></i></div>`).join("")}</div>
    <h2>${contact.title}</h2><div class="links">${contact.links.map((l) => `<a class="btn soc ${l.primary ? "primary" : ""}" href="${l.href}" target="_blank" rel="noopener">${iconFor(l.label + l.href)}<span>${l.label}</span></a>`).join("")}</div>
    <h2>Credits</h2><p class="small">Dragon model: <a href="https://bocdagla.itch.io/low-poly-dragon" target="_blank" rel="noopener">"Low Poly Dragon Model 3D" by bocdagla</a> (CC BY), recoloured. Sound effects generated with ElevenLabs. Built with three.js.</p>`;
  $("classic-close").onclick = closeClassic;
}
const classicOpen = () => $("classic").classList.contains("open");
function openClassic() { $("classic").classList.add("open"); }
function closeClassic() { $("classic").classList.remove("open"); }
$("classic-btn").onclick = openClassic;
renderClassic();
function toggleSound() {
  const on = sound.toggle();
  $("sound-btn").classList.toggle("off", !on);
  $("sound-btn").innerHTML = on ? "♪ SOUND ON" : "♪ SOUND OFF";
}
$("sound-btn").onclick = toggleSound;
function wireSounds(root = document) {
  root.querySelectorAll("button, a.btn, .pill").forEach((b) => {
    if (b.dataset.snd) return;
    b.dataset.snd = 1;
    b.addEventListener("mouseenter", () => sound.ui("hover"));
    b.addEventListener("click", () => sound.ui("click"));
  });
}
wireSounds();

/* ---------- minimap ---------- */
const mm = $("minimap"), mctx = mm.getContext("2d");
const MS = mm.width, MC = MS / 2, MSCALE = MS / 340;
function drawMinimap(pos, dir) {
  mctx.clearRect(0, 0, MS, MS);
  mctx.save();
  mctx.beginPath();
  mctx.arc(MC, MC, MC - 3, 0, Math.PI * 2);
  mctx.clip();
  mctx.fillStyle = "rgba(24,17,9,0.82)";
  mctx.fillRect(0, 0, MS, MS);
  const tx = (x) => (x - pos.x) * MSCALE + MC, tz = (z) => (z - pos.z) * MSCALE + MC;
  for (const is of world.islands) {
    mctx.fillStyle = "rgba(118,160,86,0.85)";
    mctx.beginPath();
    mctx.arc(tx(is.x), tz(is.z), Math.max(2, is.r * MSCALE), 0, Math.PI * 2);
    mctx.fill();
  }
  mctx.strokeStyle = "rgba(232,176,74,0.55)";
  mctx.lineWidth = 2;
  mctx.setLineDash([6, 6]);
  mctx.beginPath();
  samples.forEach((s, k) => {
    if (k % 4) return;
    k === 0 ? mctx.moveTo(tx(s.x), tz(s.z)) : mctx.lineTo(tx(s.x), tz(s.z));
  });
  mctx.stroke();
  mctx.setLineDash([]);
  const goal = state.queue ?? state.ti;
  LM.forEach((l, i) => {
    const x = tx(l.c[0]), y = tz(l.c[2]);
    mctx.save();
    mctx.translate(x, y);
    mctx.rotate(Math.PI / 4);
    mctx.fillStyle = i === goal ? "#ffd27a" : "#b88a3a";
    mctx.fillRect(-6, -6, 12, 12);
    mctx.restore();
    if (i === goal) {
      mctx.strokeStyle = "#ffd27a";
      mctx.lineWidth = 2;
      mctx.beginPath();
      mctx.arc(x, y, 14 + Math.sin(performance.now() / 200) * 3, 0, Math.PI * 2);
      mctx.stroke();
    }
  });
  mctx.save();
  mctx.translate(MC, MC);
  mctx.rotate(Math.atan2(dir.x, -dir.z));
  mctx.fillStyle = "#ff5a3a";
  mctx.strokeStyle = "#fff";
  mctx.lineWidth = 2;
  mctx.beginPath();
  mctx.moveTo(0, -12);
  mctx.lineTo(9, 10);
  mctx.lineTo(0, 5);
  mctx.lineTo(-9, 10);
  mctx.closePath();
  mctx.fill();
  mctx.stroke();
  mctx.restore();
  mctx.restore();
  mctx.strokeStyle = "rgba(232,176,74,0.9)";
  mctx.lineWidth = 4;
  mctx.beginPath();
  mctx.arc(MC, MC, MC - 3, 0, Math.PI * 2);
  mctx.stroke();
}

/* =========================================================
   Intro
   ========================================================= */
function startIntro() {
  state.phase = "intro";
  state.pt = 0;
  sound.init();
  $("start").classList.add("done");
  setTimeout(() => showTitle("Welcome, traveler", "Dragon's Cliff"), 900);
}
function skipIntro() {
  if (state.phase !== "intro") return;
  state.pt = 99;
}
$("start-btn").onclick = startIntro;

/* =========================================================
   Main loop
   ========================================================= */
const clock = new THREE.Clock();
const camTarget = V(), lookTarget = V(), lookCur = V(), camGoal = V(), lookGoal = V();
const HOV_SIDE = [-6, -8, -8, -8, -8, -8, -8];
let first = true;
let fpsAcc = 0, fpsFrames = 0;
const tmp = V(), tmp2 = V(), tmpUp = V();

function landCam(l, P, oPos, oLook) {
  oPos.copy(P).addScaledVector(l.dirV, 20).addScaledVector(UP, 7.5).addScaledVector(l.sideV, HOV_SIDE[state.ti]);
  oLook.copy(P).lerp(l.focusV, 0.42);
}
function followCam(oPos, oLook) {
  const fwd = tmp.set(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw));
  // samsy-like framing: further back, tighter lens, character smaller in a bigger world
  oPos.copy(K.pos).addScaledVector(fwd, -9).addScaledVector(UP, 3.1 + cam.pitch * 2.6);
  oLook.copy(K.pos).addScaledVector(UP, 1.0).addScaledVector(fwd, 1.6);
}
function faceKnight(dir, dt) {
  tmp2.copy(dir).setY(0);
  if (tmp2.lengthSq() < 1e-5) return;
  tmp2.normalize();
  K.dir.lerp(tmp2, dampF(10, dt)).normalize();
}
function walkTo(to, dt, speed = WALK) {
  const d = tmp.copy(to).sub(K.pos).setY(0);
  const len = d.length();
  if (len < speed * dt + 0.02) {
    K.pos.x = to.x;
    K.pos.z = to.z;
    return true;
  }
  d.multiplyScalar(1 / len);
  K.pos.addScaledVector(d, speed * dt);
  faceKnight(d, dt);
  K.walk += dt * speed * 2.6;
  K.pose = "walk";
  return false;
}

function frame() {
  const dt = Math.min(clock.getDelta(), 0.05);
  const t = clock.elapsedTime;
  const paused = mode !== "world";
  if (!paused) state.pt += dt;
  const l = LM[state.ti];
  const ix = (keys.has("KeyD") || keys.has("ArrowRight") ? 1 : 0) - (keys.has("KeyA") || keys.has("ArrowLeft") ? 1 : 0);
  const iy = (keys.has("KeyW") || keys.has("ArrowUp") ? 1 : 0) - (keys.has("KeyS") || keys.has("ArrowDown") ? 1 : 0);
  const boostKey = keys.has("Space") || keys.has("ShiftLeft") || touchBoost;
  const ph = state.phase;

  let pose = { stand: 1 }, flap = { flapSpeed: 5, flapAmp: 0.7 }, fold = 1, flapK = 0.6;
  let boosting = false, bankT = 0, tan = D.dir;
  let look = null;
  K.pose = K.mounted ? "ride" : "stand";

  /* ---------------- dragon by phase ---------------- */
  if (ph === "fly" && !paused) {
    const du = regionU[state.ti] - state.u;
    const dist = Math.abs(du) * PATH_LEN;
    if (dist > 0.25) {
      boosting = boostKey && state.stamina > 1;
      const desired = Math.min(boosting ? MAX_BOOST : CRUISE, 5 + dist * 1.2);
      state.speed += (desired - state.speed) * dampF(2.5, dt);
      state.u += Math.sign(du) * Math.min(Math.abs(du), (state.speed * dt) / PATH_LEN);
      state.moveDir = Math.sign(du) || 1;
    }
    state.hb += (1 - smooth(dist, 3, 30) - state.hb) * dampF(3, dt);
    const free = 1 - state.hb;
    const u = clamp(state.u, 0, 1);
    const p = curve.getPointAt(u);
    tan = curve.getTangentAt(u).multiplyScalar(state.moveDir);
    const tan2 = curve.getTangentAt(clamp(u + 0.004 * state.moveDir, 0, 1)).multiplyScalar(state.moveDir);
    const turn = V().crossVectors(tan, tan2).y;
    const side = V().crossVectors(tan, UP).normalize();
    const prevX = state.offX;
    state.offX += ((ix * 9 + mouse.x * 2.5) * free - state.offX) * dampF(2.5, dt);
    state.offY += ((iy * 6 + mouse.y * 1.5) * free - state.offY) * dampF(2.5, dt);
    state.vX = (state.offX - prevX) / Math.max(dt, 1e-3);
    D.pos.copy(p).addScaledVector(side, state.offX).addScaledVector(UP, state.offY + Math.sin(t * 1.6) * 0.35 * free);
    D.dir.copy(tan);
    bankT = clamp(turn * 14 - state.vX * 0.06, -0.9, 0.9) * free;
    pose = { fly: 1 };
    fold = 0;
    flap = { flapSpeed: 5.5 + state.boost * 5, flapAmp: 0.62 + state.boost * 0.2 + state.hb * 0.25 };
    if (dist <= 0.25) startLand();
  } else if (ph === "freefly" && !paused) {
    boosting = boostKey && state.stamina > 1;
    state.speed += ((boosting ? MAX_BOOST : CRUISE) - state.speed) * dampF(1.5, dt);
    const yawRate = -(ix + mouse.x * 0.35) * 1.1;
    F.yaw += yawRate * dt;
    F.pitch += (iy * 0.55 - F.pitch) * dampF(2.5, dt);
    if (D.pos.y > 140) F.pitch = Math.min(F.pitch, -0.25);
    if (D.pos.y < -30) F.pitch = Math.max(F.pitch, 0.35);
    const cx = D.pos.x, cz = D.pos.z + 250, rr = Math.hypot(cx, cz);
    if (rr > 480) {
      let dA = Math.atan2(cx, cz) - F.yaw;
      dA = Math.atan2(Math.sin(dA), Math.cos(dA));
      F.yaw += dA * dampF(1.2, dt);
    }
    D.dir.set(-Math.sin(F.yaw) * Math.cos(F.pitch), Math.sin(F.pitch), -Math.cos(F.yaw) * Math.cos(F.pitch));
    D.pos.addScaledVector(D.dir, state.speed * dt);
    collideFlight();
    tan = D.dir;
    state.hb += (0 - state.hb) * dampF(3, dt);
    bankT = clamp(yawRate * 0.55, -0.85, 0.85);
    pose = { fly: 1 };
    fold = 0;
    flap = { flapSpeed: 5.5 + state.boost * 5, flapAmp: 0.62 + state.boost * 0.2 };
  } else if (ph === "fly" || ph === "freefly") {
    pose = { fly: 1 };
    fold = 0;
  } else if ((ph === "land" || ph === "takeoff") && !paused) {
    const k = Math.min(state.pt / anim.dur, 1);
    bez(anim.from, anim.ctrl, anim.to, easeInOut(k), D.pos);
    const turnK = ph === "land" ? smooth(k, 0.4, 0.95) : smooth(k, 0.35, 1);
    D.dir.copy(anim.dirFrom).lerp(anim.dirTo, turnK).normalize();
    if (ph === "land") {
      const g = smooth(k, 0.6, 1);
      pose = { fly: 1 - g, stand: g };
      fold = smooth(k, 0.85, 1);
      flap = { flapSpeed: 8, flapAmp: 0.95 };
      flapK = 0.9;
      // settle the root height onto the legs at the end
      const want = l.groundY + dragon.groundOffset() * DS;
      if (k > 0.7) D.pos.y = THREE.MathUtils.lerp(D.pos.y, want, smooth(k, 0.7, 1));
    } else {
      const g = smooth(k, 0.0, 0.35);
      pose = { stand: 1 - g, fly: g };
      fold = 1 - smooth(k, 0, 0.2);
      flap = { flapSpeed: 8.5, flapAmp: 1.0 };
      flapK = 1;
    }
    state.speed *= Math.exp(-dt * 3);
    state.hb = 1;
    if (k >= 1) {
      if (ph === "land") {
        state.phase = "landed";
        state.pt = 0;
        onLanded();
      } else {
        state.ti = state.queue ?? state.ti;
        state.queue = null;
        if (state.freeMode) enterFreeFly();
        else state.phase = "fly";
        state.pt = 0;
      }
    }
  } else {
    // grounded
    state.speed *= Math.exp(-dt * 4);
    // the dragon sleeps on the cliff until you walk up to it (or press ride)
    if (state.asleep && (ph === "approach" || ph === "mount" || (ph === "free" && K.pos.distanceTo(D.pos) < 11))) wakeDragon();
    pose = state.asleep && atCliff() ? { sleep: 1 } : { stand: 1 };
    fold = 1;
    if (ph === "rise") pose = { stand: 1 };
    const gy = l.groundY + dragon.groundOffset() * DS;
    D.pos.y += (gy - D.pos.y) * dampF(6, dt);
    if (!state.asleep && ["free", "approach"].includes(ph)) look = K.pos;
  }
  // keep route progress pinned while grounded (use the LIVE phase: take-off may have just switched to fly)
  if (state.phase !== "fly") state.u = regionU[state.ti];

  /* ---------------- knight by phase ---------------- */
  if (!paused) {
    if (ph === "free") {
      const fwd = V(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw)), right = V(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw));
      const mv = V().addScaledVector(fwd, iy).addScaledVector(right, ix);
      const input = mv.lengthSq() > 0;
      const sprint = keys.has("ShiftLeft") || keys.has("ShiftRight");
      if (input) mv.normalize().multiplyScalar(sprint ? RUN : WALK);
      // ease in / ease out instead of instant start-stop — this is most of the "smooth" feel
      K.vel.lerp(mv, dampF(input ? 6.5 : 9, dt));
      const spd = K.vel.length();
      if (spd > 0.12) {
        const np = K.pos.clone().addScaledVector(K.vel, dt);
        const gy = l.island.heightAt(np.x, np.z);
        if (gy !== null && l.island.tAt(np.x, np.z) < 0.9) {
          const rel = np.clone().sub(D.pos).setY(0);
          const side = V().crossVectors(D.dir, UP).normalize();
          const along = rel.dot(D.dir), sd = rel.dot(side);
          if (Math.abs(sd) < 2.4 && along > -7 && along < 4.5) np.addScaledVector(side, (Math.sign(sd) || 1) * 2.4 - sd);
          for (const c of world.colliders) {
            const dx = np.x - c.x, dz = np.z - c.z, d = Math.hypot(dx, dz), min = c.r + 0.55;
            if (d < min && d > 1e-4) {
              np.x = c.x + (dx / d) * min;
              np.z = c.z + (dz / d) * min;
            }
          }
          K.pos.x = np.x;
          K.pos.z = np.z;
        } else K.vel.multiplyScalar(0.5);
        faceKnight(tmp.copy(K.vel).normalize(), dt);
        K.walk += dt * spd * 2.6;
        K.pose = spd > WALK * 1.15 ? "run" : "walk";
        if (input && !cam.drag && iy >= 0) {
          const target = Math.atan2(-K.dir.x, -K.dir.z);
          let dA = target - cam.yaw;
          dA = Math.atan2(Math.sin(dA), Math.cos(dA));
          cam.yaw += dA * dampF(1.2, dt);
        }
      }
      if (mv.lengthSq() > 0 && !K.moved) {
        K.moved = true;
        hero.classList.remove("show"); // the intro text fades once you start exploring
      }
      // jump / double jump
      if (K.jy > 0 || K.vy > 0) {
        K.vy -= 24 * dt;
        K.jy += K.vy * dt;
        if (K.jy <= 0) {
          K.jy = 0;
          K.vy = 0;
          K.jumps = 0;
          K.flip = 0;
          knight.kick?.(-7);
          sound.step();
        }
      }
      if (K.flip > 0) K.flip = Math.min(Math.PI * 2, K.flip + dt * ((Math.PI * 2) / 0.6));
      if (K.jy > 0) K.pose = "jump";
      const gy = l.island.heightAt(K.pos.x, K.pos.z);
      if (gy !== null) K.pos.y = gy + KNIGHT_FOOT + K.jy;
      const mp = mountPoint(l);
      nearMount = K.pos.distanceTo(mp) < 4.5;
      const npc = l.key === "cliff" ? npcs.near(K.pos) : null;
      if (npc && (!nearMount || npc.d < K.pos.distanceTo(mp))) nearMount = false;
      const mt = npc && !nearMount ? `<kbd>E</kbd> TALK TO ${npc.name}` : "<kbd>E</kbd> MOUNT YOUR DRAGON";
      if ((nearMount || npc) && $("prompt").innerHTML !== mt) $("prompt").innerHTML = mt;
      $("prompt").classList.toggle("show", nearMount || !!npc);
    } else if (ph === "approach") {
      if (walkTo(K.to, dt, WALK * 1.4)) {
        K.from.copy(K.pos);
        state.phase = "mount";
        state.pt = 0;
        sound.whoosh(0.6, 0.5);
      }
      const gy = groundAt(K.pos.x, K.pos.z);
      if (gy !== null) K.pos.y = gy + KNIGHT_FOOT;
    } else if (ph === "dismount" || ph === "mount") {
      const dur = 0.7;
      const k = Math.min(state.pt / dur, 1);
      const to = ph === "dismount" ? K.B : dragon.saddle.getWorldPosition(V()).addScaledVector(UP, 0.3);
      K.pos.copy(K.from).lerp(to, k).addScaledVector(UP, Math.sin(Math.PI * k) * 1.3);
      faceKnight(tmp.copy(to).sub(K.from), dt);
      K.pose = "jump";
      if (k >= 1) {
        if (ph === "dismount") {
          sound.step();
          if (l.key === "cliff") {
            state.phase = "free";
            K.moved = false;
            hero.classList.add("show");
            cam.yaw = Math.atan2(-K.dir.x, -K.dir.z) + Math.PI * 0.85;
          } else {
            K.from.copy(K.B);
            K.to.copy(l.watchV).setY(l.groundY + KNIGHT_FOOT);
            state.phase = "walk";
          }
          state.pt = 0;
        } else {
          mountKnight();
          if (atCliff()) {
            state.phase = "rise";
            state.pt = 0;
            state.roar = 1;
            sound.roar();
          } else startTakeoff();
        }
      }
    } else if (ph === "walk" || ph === "return") {
      const done = walkTo(ph === "walk" ? K.to : K.B, dt);
      K.pos.y = l.groundY + KNIGHT_FOOT;
      if (done) {
        if (ph === "walk") {
          state.phase = "watch";
          showSettledUI();
        } else {
          K.from.copy(K.pos);
          state.phase = "mount";
        }
        state.pt = 0;
      }
    } else if (ph === "watch") {
      K.pose = "watch";
      faceKnight(tmp.copy(l.dirV).negate(), dt);
    } else if (ph === "rise") {
      if (state.pt > 1.0) state.roar = 0;
      if (state.pt > 1.6) startTakeoff();
    }
  }

  /* ---------------- apply transforms ---------------- */
  state.stamina = boosting ? Math.max(0, state.stamina - 26 * dt) : Math.min(100, state.stamina + 16 * dt);
  state.boost += ((boosting ? 1 : 0) - state.boost) * dampF(4, dt);
  state.bank += (bankT - state.bank) * dampF(3, dt);
  dragon.root.position.copy(D.pos);
  dragon.root.lookAt(tmp.copy(D.pos).add(D.dir));
  dragon.root.rotateZ(state.bank);
  const res = dragon.update(dt, t, { ...flap, fold, pose, roar: state.roar, look });
  if (res.downstroke) sound.flap(flapK * (0.6 + state.boost * 0.5));
  if (!K.mounted) {
    knight.group.position.copy(K.pos);
    knight.group.lookAt(tmp.copy(K.pos).add(K.dir));
    if (K.flip > 0 && K.flip < Math.PI * 2) knight.group.rotateX(K.flip); // forward somersault
  }
  ktrail.emit(tmp.copy(K.pos).addScaledVector(UP, 0.06 - KNIGHT_FOOT), !K.mounted && (K.pose === "walk" || K.pose === "run") && K.jy === 0);
  ktrail.update(dt);
  if (!paused) npcs.update(dt, t, K.pos, camera, ph === "free" && l.key === "cliff");
  const kr = knight.update(t, dt, { pose: K.pose, walk: K.walk, boost: state.boost, speed: state.speed / MAX_BOOST });
  if (kr.step) sound.step();

  /* ---------------- trails ---------------- */
  const flying = ph === "fly" || ph === "freefly" ? 1 - state.hb : 0;
  tmpUp.set(0, 1, 0).applyQuaternion(dragon.root.quaternion);
  dragon.tips.forEach((tip, k) => trails[k].update(dragon.root.localToWorld(tmp.copy(tip)), tmpUp, flying * (0.5 + state.boost * 0.9)));

  /* ---------------- camera ---------------- */
  const onFootScreen = ["dismount", "walk", "watch", "return"].includes(ph) && l.screenV;
  if (!paused) {
    if (ph === "pre") {
      const a = t * 0.06;
      camTarget.set(l.landV.x + Math.sin(a) * 42, l.groundY + 16, l.landV.z + Math.cos(a) * 42);
      lookTarget.copy(l.landV).setY(l.groundY + 2);
    } else if (ph === "intro") {
      const k = easeInOut(clamp(state.pt / 6, 0, 1));
      const sPos = V().copy(l.landV).addScaledVector(l.dirV, 14).addScaledVector(l.sideV, 9).addScaledVector(UP, 4);
      const sLook = V().copy(l.landV).addScaledVector(UP, 1.5);
      const ePos = V(), eLook = V();
      followCam(ePos, eLook);
      camTarget.lerpVectors(sPos, ePos, k);
      lookTarget.lerpVectors(sLook, eLook, k);
      if (state.pt >= 6) {
        state.phase = "free";
        hero.classList.add("show");
      }
    } else if (ph === "free" || ph === "approach") {
      followCam(camTarget, lookTarget);
    } else if (onFootScreen) {
      const LD = LANDMARKS[state.ti];
      camTarget.copy(K.pos).addScaledVector(l.dirV, LD.camDist ?? 8.5).addScaledVector(UP, 3.0 + (LD.camUp || 0)).addScaledVector(l.sideV, LD.camSide ?? -1.8);
      lookTarget.copy(l.screenV.center).lerp(K.pos, 0.22);
    } else if (ph === "fly" || ph === "freefly") {
      const chase = V().copy(D.pos).addScaledVector(tan, -(9.5 + state.boost * 3)).addScaledVector(UP, 2.6);
      const chaseLook = V().copy(D.pos).addScaledVector(tan, 14).addScaledVector(UP, 1.4);
      const lc = V(), ll = V();
      landCam(l, D.pos, lc, ll);
      camTarget.lerpVectors(chase, lc, state.hb);
      lookTarget.lerpVectors(chaseLook, ll, state.hb);
    } else {
      landCam(l, D.pos, camTarget, lookTarget);
    }
    if (first) {
      camera.position.copy(camTarget);
      camGoal.copy(camTarget);
      lookCur.copy(lookTarget);
      lookGoal.copy(lookTarget);
      first = false;
    }
    const rate = ph === "intro" ? 4 : onFootScreen ? 2 : ph === "free" || ph === "approach" ? 3.2 : ph === "fly" || ph === "freefly" ? 2.8 : 2.4;
    camGoal.lerp(camTarget, dampF(rate * 1.8, dt));
    camera.position.lerp(camGoal, dampF(rate, dt));
    camera.position.y += Math.sin(t * 0.7) * 0.012;
    // never dip below the ground near the knight
    if (ph === "free" || ph === "approach") {
      const gy = l.island.heightAt(camera.position.x, camera.position.z);
      if (gy !== null && camera.position.y < gy + 0.8) camera.position.y = gy + 0.8;
    }
    lookGoal.lerp(lookTarget, dampF(onFootScreen ? 4 : 7, dt));
    lookCur.lerp(lookGoal, dampF(onFootScreen ? 3 : 4.5, dt));
    camera.lookAt(lookCur);
    camera.rotateZ(state.bank * 0.4);
    if (state.boost > 0.05) {
      camera.position.x += (Math.random() - 0.5) * 0.05 * state.boost;
      camera.position.y += (Math.random() - 0.5) * 0.05 * state.boost;
    }
    const baseFov = ph === "fly" || ph === "freefly" ? 72 : ["free", "approach", "intro"].includes(ph) ? 48 : 58;
    camera.fov += (baseFov + (state.speed / MAX_BOOST) * 10 + state.boost * 10 - camera.fov) * dampF(4, dt);
    camera.updateProjectionMatrix();
  }

  /* ---------------- speed lines / grade ---------------- */
  const sp = state.speed / MAX_BOOST;
  const slArr = speedLines.geometry.attributes.position.array;
  slData.forEach((d, i) => {
    d.z += state.speed * 2.2 * dt;
    if (d.z > 0) d.z -= 60;
    const len = d.len * (0.5 + sp * 2);
    slArr.set([d.x, d.y, d.z, d.x, d.y, d.z - len], i * 6);
  });
  speedLines.geometry.attributes.position.needsUpdate = true;
  speedLines.material.opacity = state.boost * 0.5 + Math.max(0, sp - 0.3) * 0.2;
  $("speed-vignette").style.opacity = (state.boost * 0.9).toFixed(3);
  grade.uniforms.uTime.value = t;
  grade.uniforms.uAb.value = state.boost;

  screens.forEach((s, i) => {
    if (!s || s.video) return;
    s.mat.color.setScalar(0.85 + Math.sin(t * 3 + i) * 0.04 + (Math.random() < 0.02 ? 0.12 : 0));
  });

  for (const w of wild) {
    w.a += w.sp * dt;
    const x = w.c.x + Math.cos(w.a) * w.R, z = w.c.z + Math.sin(w.a) * w.R, y = w.c.y + Math.sin(w.a * 2) * 4;
    const dx = -Math.sin(w.a) * Math.sign(w.sp), dz = Math.cos(w.a) * Math.sign(w.sp);
    w.d.root.position.set(x, y, z);
    w.d.root.lookAt(x + dx, y + Math.cos(w.a * 2) * 0.15, z + dz);
    w.d.root.rotateZ(0.35 * Math.sign(w.sp));
    w.d.update(dt, t, { flapSpeed: 5, flapAmp: 0.6, fold: 0, pose: { fly: 1 } });
  }

  if (mode === "cyber") works.update(dt, t);
  if (mode === "void") about.update(dt, t);
  if (mode === "world") updateLabels();
  updateZzz(t);
  if (mode === "world") {
    world.update(t, dt, camera);
    world.setShadowFocus(K.mounted ? D.pos : K.pos);
  }

  /* ---------------- audio ---------------- */
  if (mode === "world") sound.setWind(ph === "fly" || ph === "freefly" ? Math.min(1, state.speed / CRUISE) * 0.8 : ph === "takeoff" ? 0.4 : 0, state.boost, 0.05);

  /* ---------------- HUD ---------------- */
  document.body.classList.toggle("hero-on", hero.classList.contains("show"));
  $("stamina-fill").style.width = state.stamina + "%";
  $("tl-fill").style.width = state.u * 100 + "%";
  fpsAcc += dt;
  fpsFrames++;
  if (fpsAcc > 0.5) {
    const fps = fpsFrames / fpsAcc;
    autoQuality(fps);
    $("stats-line").textContent = `ENGINE: WEBGL2 · ${Math.round(fps)} FPS · ${qualityName()}`;
    const ref = K.mounted ? D.pos : K.pos;
    $("coords").textContent = `ALT ${Math.round((ref.y + 62) * 3)}M · SPD ${Math.round((K.mounted ? state.speed : K.pose === "walk" ? WALK : 0) * 3.6)} KM/H`;
    fpsAcc = 0;
    fpsFrames = 0;
  }
  drawMinimap(K.mounted ? D.pos : K.pos, K.mounted ? D.dir : K.dir);
  if (document.body.dataset.phase !== ph) window.__dbg.log.push(`${t.toFixed(1)} ${ph} ti=${state.ti} q=${state.queue}`);
  document.body.dataset.phase = ph;

  composer.render();
  requestAnimationFrame(frame);
}

/* =========================================================
   Adaptive quality — drops resolution on slower machines
   ========================================================= */
const QUALITY = [Math.min(devicePixelRatio, 1.5), 1.0, 0.8, 0.65];
let qLevel = 0, lowTime = 0, highTime = 0;
function applyQuality() {
  renderer.setPixelRatio(QUALITY[qLevel]);
  composer.setPixelRatio(QUALITY[qLevel]);
  composer.setSize(innerWidth, innerHeight);
  renderer.shadowMap.enabled = qLevel < 3;
}
function autoQuality(fps) {
  if (fps < 38) { lowTime += 0.5; highTime = 0; } else if (fps > 56) { highTime += 0.5; lowTime = 0; } else { lowTime = highTime = 0; }
  if (lowTime >= 2 && qLevel < QUALITY.length - 1) { qLevel++; lowTime = 0; applyQuality(); }
  if (highTime >= 6 && qLevel > 0) { qLevel--; highTime = 0; applyQuality(); }
}
const qualityName = () => ["ULTRA", "HIGH", "MEDIUM", "LOW"][qLevel];

/* =========================================================
   Boot
   ========================================================= */
requestAnimationFrame(() =>
  setTimeout(async () => {
    try {
      dragonAsset = await loadDragonAsset();
    } catch (e) {
      console.error("dragon model failed to load", e);
    }
    buildEverything();
    setActive(0);
    frame();
    clearInterval(loadTimer);
    $("loader-fill").style.width = "100%";
    $("loader-pct").textContent = "100%";
    setTimeout(() => {
      $("loader").classList.add("done");
      ready = true;
    }, 500);
  }, 60)
);
function updateLabels() {
  const show = state.phase === "freefly";
  $("labels").style.opacity = show ? 1 : 0;
  if (!show) {
    if (nearLand >= 0) $("prompt").classList.remove("show");
    nearLand = -1;
    return;
  }
  let best = -1, bd = Infinity;
  LM.forEach((l, i) => {
    const el = labelEls[i];
    const d = D.pos.distanceTo(l.hoverV);
    tmp.copy(l.focusV).addScaledVector(UP, i === 0 ? 8 : 14).project(camera);
    const vis = tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1;
    el.style.display = vis ? "block" : "none";
    if (vis) {
      el.style.left = ((tmp.x + 1) / 2) * innerWidth + "px";
      el.style.top = ((1 - tmp.y) / 2) * innerHeight + "px";
      el.querySelector("span").textContent = Math.round(d * 3) + " M";
    }
    if (d < bd) { bd = d; best = i; }
  });
  nearLand = bd < 75 ? best : -1;
  labelEls.forEach((e, i) => e.classList.toggle("near", i === nearLand));
  const pr = $("prompt");
  if (nearLand >= 0) {
    const txt = `<kbd>E</kbd> LAND AT ${REGIONS[nearLand].name.toUpperCase()}`;
    if (pr.innerHTML !== txt) pr.innerHTML = txt;
    pr.classList.add("show");
  } else pr.classList.remove("show");
}

addEventListener("resize", () => {
  works?.resize();
  about?.resize();
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

/* ---------- 3D text: hero + about copy tilts with the mouse, like it's printed in the scene ---------- */
{
  const tilt = { x: 0, y: 0 };
  let tx = 0, ty = 0;
  addEventListener("pointermove", (e) => {
    tx = (e.clientX / innerWidth) * 2 - 1;
    ty = (e.clientY / innerHeight) * 2 - 1;
  });
  const root = document.documentElement.style;
  const loop = () => {
    tilt.x += (tx - tilt.x) * 0.06;
    tilt.y += (ty - tilt.y) * 0.06;
    const ax = -tilt.y * 5, ay = tilt.x * 9;
    const ang = Math.hypot(ax, ay);
    root.setProperty("--tilt", ang > 0.01 ? `${ax.toFixed(3)} ${ay.toFixed(3)} 0 ${ang.toFixed(2)}deg` : "none");
    root.setProperty("--shiftx", `${(tilt.x * 10).toFixed(1)}px`);
    root.setProperty("--shifty", `${(tilt.y * 6).toFixed(1)}px`);
    requestAnimationFrame(loop);
  };
  loop();
}

/* Discord has no public profile URL for usernames — copy it instead */
document.getElementById("a-discord")?.addEventListener("click", (e) => {
  e.preventDefault();
  navigator.clipboard?.writeText("genthrudev");
  const lab = e.currentTarget.querySelector("span");
  lab.textContent = "COPIED: genthrudev";
  setTimeout(() => (lab.textContent = "DISCORD"), 1800);
});

/* social icons on static links */
document.querySelectorAll("[data-icon]").forEach((el) => el.insertAdjacentHTML("afterbegin", ICONS[el.dataset.icon] || ""));
