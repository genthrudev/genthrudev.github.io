import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";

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
  const leather = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.42, 0.8, 14, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).rotateY(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x3a2214, roughness: 0.7 })
  );
  leather.scale.set(1, 0.3, 1);
  leather.position.y = -0.04;
  leather.castShadow = true;
  saddle.add(leather);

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
