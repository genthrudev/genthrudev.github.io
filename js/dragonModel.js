import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/* Rigged dragon model ("Low Poly Dragon Model 3D" by bocdagla, CC-BY —
   https://bocdagla.itch.io/low-poly-dragon), recoloured crimson/gold for GenthruDev.
   Exposes the same interface the game loop uses for the procedural dragon. */

const norm = (n) => n.replace(/[.\s_:]/g, "").toLowerCase();

export async function loadDragonAsset() {
  return new GLTFLoader().loadAsync("models/dragon/dragon_genthru.glb?v=3");
}

export function paletteTexture(url) {
  const t = new THREE.TextureLoader().load(url);
  t.flipY = false;
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  return t;
}

export function makeDragonFromAsset(gltf, { palette = null, glow = 0xff5a1f, light = true } = {}) {
  const root = new THREE.Group();
  const model = SkeletonUtils.clone(gltf.scene);
  root.add(model);
  const rimK = { value: 1.3 };
  if (light) {
    const pl = new THREE.PointLight(glow, 30, 18, 2);
    pl.position.set(0, 2.2, 0.5);
    root.add(pl);
  }

  const bones = {};
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;
      o.material = o.material.clone();
      if (palette) o.material.map = palette;
      o.material.roughness = 0.5;
      o.material.metalness = 0.15;
      // night glow: ember fresnel rim + faint body emission so the dragon shines in the dark
      const rim = new THREE.Color(glow);
      o.material.emissive = new THREE.Color(glow).multiplyScalar(0.025);
      o.material.onBeforeCompile = (sh) => {
        sh.uniforms.uRim = { value: rim };
        sh.uniforms.uRimK = rimK;
        sh.fragmentShader = sh.fragmentShader
          .replace("#include <common>", "#include <common>\nuniform vec3 uRim; uniform float uRimK;")
          .replace(
            "#include <emissivemap_fragment>",
            `#include <emissivemap_fragment>
            float fr = pow(1.0 - clamp(dot(normalize(vViewPosition), -normal) * -1.0, 0.0, 1.0), 2.6);
            totalEmissiveRadiance += uRim * fr * uRimK;`
          );
      };
    }
    if (o.isBone) bones[norm(o.name)] = o;
  });

  const mixer = new THREE.AnimationMixer(model);
  // the export can contain duplicate clips per name — use the most complete one (most tracks)
  const clip = (n) => gltf.animations.filter((a) => norm(a.name) === norm(n)).sort((a, b) => b.tracks.length - a.tracks.length)[0];
  const act = (n) => {
    const c = clip(n);
    return c ? mixer.clipAction(c) : null;
  };
  const fly = act("Flying_loop"), idle = act("Idle_loop"), attack = act("Attack"), sleep = act("Sleep");
  for (const a of [fly, idle, sleep]) if (a) { a.play(); a.setEffectiveWeight(0); }
  if (idle) idle.setEffectiveWeight(1);
  if (attack) {
    attack.setLoop(THREE.LoopOnce, 1);
    attack.clampWhenFinished = false;
  }

  // saddle anchored to the spine so the rider moves with every wingbeat
  mixer.update(0);
  model.updateMatrixWorld(true);
  const spine = bones["body002"] || bones["body"];
  const saddle = new THREE.Object3D();
  const seat = new THREE.Vector3(0, 2.18, 0.3);
  spine.worldToLocal(seat);
  saddle.position.copy(seat);
  saddle.quaternion.copy(spine.getWorldQuaternion(new THREE.Quaternion()).invert());
  spine.add(saddle);
  // which way is "forward" in model space (head vs tail)
  const hp = (bones["head"] || spine).getWorldPosition(new THREE.Vector3());
  const tp = (bones["tail"] || spine).getWorldPosition(new THREE.Vector3());
  const fz = Math.sign(hp.z - tp.z) || 1;
  if (light) saddle.add(buildSaddle(fz)); // only the player's dragon is saddled
  addFur(model, bones, fz, glow);
  const tipBones = [bones["body002l009"], bones["body002r009"]].filter(Boolean);
  const tips = tipBones.map(() => new THREE.Vector3());

  const w = { fly: 0, idle: 1, sleep: 0 };
  let prevPhase = 0, attackT = -1, prevRoar = 0;
  const tmp = new THREE.Vector3();

  function update(dt, t, p = {}) {
    const { flapSpeed = 5.5, pose = { fly: 1 }, roar = 0 } = p;
    const flyT = pose.fly || 0;
    const sleepT = pose.sleep || 0;
    const groundT = (pose.stand || 0) + (pose.lie || 0);
    const k = 1 - Math.exp(-4 * dt);
    w.fly += (flyT - w.fly) * k;
    w.idle += (groundT - w.idle) * k;
    w.sleep += (sleepT - w.sleep) * (1 - Math.exp(-2.2 * dt)); // waking up is a slow, heavy blend
    if (sleep) sleep.setEffectiveWeight(w.sleep);

    if (roar > 0.5 && prevRoar <= 0.5 && attack) {
      attack.reset().setEffectiveWeight(1).play();
      attackT = 0;
    }
    prevRoar = roar;
    let atkW = 0;
    if (attackT >= 0) {
      attackT += dt;
      const d = attack.getClip().duration;
      atkW = attackT < d ? 1 : 0;
      if (attackT > d) attackT = -1;
    }
    if (fly) {
      fly.setEffectiveWeight(w.fly * (1 - atkW));
      fly.timeScale = Math.max(0.5, flapSpeed / 5.5);
    }
    if (idle) {
      idle.setEffectiveWeight(w.idle * (1 - atkW));
      idle.timeScale = (pose.lie || 0) > 0.5 ? 0.6 : 1;
    }
    mixer.update(dt);
    furMats.forEach((m) => m.userData.tick());

    // wingbeat event for sound: once per flying loop
    let down = false;
    if (fly) {
      const ph = (fly.time % fly.getClip().duration) / fly.getClip().duration;
      down = w.fly > 0.5 && prevPhase < 0.3 && ph >= 0.3;
      prevPhase = ph;
    }
    root.updateMatrixWorld(true);
    tipBones.forEach((b, i) => root.worldToLocal(b.getWorldPosition(tips[i])));
    return { downstroke: down };
  }

  return { root, update, saddle, groundOffset: () => 0, tips, head: bones["head"] };
}

/* ---------- riding saddle: blanket, leather seat, pommel, cantle, stirrups ---------- */
function arch(r, len, span, mat) {
  // a curved sheet draped over the back (cylinder segment, axis along z, centred on top)
  const g = new THREE.CylinderGeometry(r, r, len, 28, 1, true, Math.PI - span / 2, span);
  g.rotateX(Math.PI / 2);
  const m = new THREE.Mesh(g, mat);
  m.position.y = -r;
  m.castShadow = true;
  return m;
}
function buildSaddle(fz) {
  const g = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: 0xd9a53a, metalness: 0.9, roughness: 0.3, emissive: 0x2a1800 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x141016, roughness: 0.85, side: THREE.DoubleSide, emissive: 0x050204 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x3b2012, roughness: 0.55, side: THREE.DoubleSide });
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c100a, roughness: 0.7 });
  // blanket with a gold hem
  const blanket = arch(0.6, 1.25, 2.7, cloth);
  blanket.position.y += 0.02;
  g.add(blanket);
  [-1, 1].forEach((e) => {
    const hem = arch(0.605, 0.05, 2.72, gold);
    hem.position.set(0, -0.605 + 0.02, e * 0.6);
    g.add(hem);
  });
  // seat
  const seat = arch(0.63, 0.78, 1.5, leather);
  seat.position.y += 0.06;
  g.add(seat);
  // pommel (front) and cantle (back)
  const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.2, 12), gold);
  pommel.position.set(0, 0.15, fz * 0.36);
  pommel.rotation.x = fz * 0.3;
  g.add(pommel);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 8), gold);
  knob.position.set(0, 0.26, fz * 0.39);
  g.add(knob);
  const cantle = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.05, 8, 20, Math.PI), leather);
  cantle.position.set(0, 0.06, -fz * 0.37);
  cantle.rotation.x = -fz * 0.25;
  g.add(cantle);
  // girth straps + stirrups
  [-1, 1].forEach((sd) => {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.5, 0.06), dark);
    strap.position.set(sd * 0.6, -0.3, 0);
    strap.rotation.z = sd * 0.25;
    g.add(strap);
    const stir = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.016, 6, 16), gold);
    stir.position.set(sd * 0.68, -0.58, 0);
    stir.rotation.y = Math.PI / 2;
    g.add(stir);
  });
  return g;
}

/* ---------- fur: a mane along the neck and back, a tuft on the tail ---------- */
function furMaterial(glow) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, emissive: new THREE.Color(glow).multiplyScalar(0.06) });
  const uTime = { value: 0 };
  m.userData.uTime = uTime;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime; attribute float aTip; attribute float aSeed;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        // tips sway in the wind; roots stay put
        float sw = aTip * aTip;
        transformed.x += sin(uTime * 3.0 + aSeed * 6.28) * 0.035 * sw;
        transformed.z += cos(uTime * 2.3 + aSeed * 4.0) * 0.03 * sw;`
      );
  };
  return m;
}
function furClump(n, len, fz, base, tip) {
  const parts = [];
  for (let i = 0; i < n; i++) {
    const L = len * (0.7 + Math.random() * 0.5);
    const g = new THREE.ConeGeometry(0.03 + Math.random() * 0.015, L, 4, 3);
    g.translate(0, L / 2, 0);
    // colour + sway weight from root (0) to tip (1)
    const pa = g.attributes.position, cols = [], tipA = [], seedA = [];
    const sd = Math.random();
    for (let k = 0; k < pa.count; k++) {
      const h = pa.getY(k) / L;
      const c = base.clone().lerp(tip, h);
      cols.push(c.r, c.g, c.b);
      tipA.push(h);
      seedA.push(sd);
    }
    g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
    g.setAttribute("aTip", new THREE.Float32BufferAttribute(tipA, 1));
    g.setAttribute("aSeed", new THREE.Float32BufferAttribute(seedA, 1));
    // sweep backwards like wind-combed fur, with a little spread
    g.rotateX(-fz * (0.75 + Math.random() * 0.35));
    g.rotateZ((Math.random() - 0.5) * 0.7);
    g.translate((Math.random() - 0.5) * 0.12, 0, (Math.random() - 0.5) * 0.12);
    parts.push(g);
  }
  return mergeGeometries(parts);
}
function addFur(model, bones, fz, glow) {
  const meshes = [];
  model.traverse((o) => o.isMesh && meshes.push(o));
  const mat = furMaterial(glow);
  const base = new THREE.Color(0x2a0408), tipC = new THREE.Color(0xffb347);
  const ray = new THREE.Raycaster();
  const wp = (n) => bones[n]?.getWorldPosition(new THREE.Vector3());
  // spine chain from mid-back to the head (mane) — skip the saddle area
  const chain = ["body001", "body002", "body003", "head", "head001"].filter((n) => bones[n]);
  const seat = new THREE.Vector3(0, 2.18, 0.3);
  const place = (p, bone, len, n) => {
    ray.set(new THREE.Vector3(p.x, p.y + 6, p.z), new THREE.Vector3(0, -1, 0));
    const hit = ray.intersectObjects(meshes, false)[0];
    const top = hit ? hit.point : p.clone().setY(p.y + 0.3);
    const clump = new THREE.Mesh(furClump(n, len, fz, base, tipC), mat);
    clump.castShadow = true;
    clump.frustumCulled = false;
    const local = bone.worldToLocal(top.clone().addScaledVector(new THREE.Vector3(0, 1, 0), -0.04));
    clump.position.copy(local);
    clump.quaternion.copy(bone.getWorldQuaternion(new THREE.Quaternion()).invert());
    bone.add(clump);
  };
  for (let i = 0; i < chain.length - 1; i++) {
    const a = wp(chain[i]), b = wp(chain[i + 1]);
    const steps = 7;
    for (let k = 0; k < steps; k++) {
      const p = a.clone().lerp(b, k / steps);
      if (Math.hypot(p.x - seat.x, p.z - seat.z) < 0.85) continue; // keep the saddle clear
      const neck = i >= 2;
      place(p, bones[chain[i]], neck ? 0.62 : 0.45, neck ? 10 : 7);
    }
  }
  // tail tip tuft
  const tt = bones["tailtip"] || bones["tail004"];
  if (tt) {
    const p = tt.getWorldPosition(new THREE.Vector3());
    const clump = new THREE.Mesh(furClump(18, 0.7, fz, base, tipC), mat);
    clump.quaternion.copy(tt.getWorldQuaternion(new THREE.Quaternion()).invert());
    clump.rotateX(-fz * 1.2);
    clump.position.copy(tt.worldToLocal(p.clone()));
    tt.add(clump);
  }
  const t0 = performance.now();
  mat.userData.tick = () => (mat.userData.uTime.value = (performance.now() - t0) / 1000);
  furMats.push(mat);
}
export const furMats = [];
