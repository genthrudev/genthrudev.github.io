import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

/* GenthruDev chibi "mini me" — modelled, rigged and animated in Blender
   (models/chibi/chibi_source.blend). Actions: Idle, Walk, Jump, Ride, Watch.
   Same interface as the old knight: group origin sits at the hips. */

export const CHIBI_SCALE = 1.35;
export const CHIBI_FOOT = 0.5 * CHIBI_SCALE; // hips height above the feet

export async function loadChibiAsset() {
  return new GLTFLoader().loadAsync("models/chibi/chibi.glb");
}

export function makeChibi(gltf) {
  const group = new THREE.Group();
  const model = gltf.scene;
  model.scale.setScalar(CHIBI_SCALE);
  model.position.y = -CHIBI_FOOT;
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
      o.frustumCulled = false;
    }
  });
  group.add(model);

  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const clip of gltf.animations) {
    const a = mixer.clipAction(clip);
    a.play();
    a.setEffectiveWeight(0);
    actions[clip.name.toLowerCase()] = a;
  }
  const weights = Object.fromEntries(Object.keys(actions).map((k) => [k, k === "idle" ? 1 : 0]));
  const map = { stand: "idle", walk: "walk", jump: "jump", ride: "ride", watch: "watch" };
  let prevPhase = 0;

  function update(t, dt, { pose = "stand", boost = 0 } = {}) {
    const target = map[pose] || "idle";
    const k = 1 - Math.exp(-10 * dt);
    for (const name in actions) {
      weights[name] += ((name === target ? 1 : 0) - weights[name]) * k;
      actions[name].setEffectiveWeight(weights[name]);
    }
    if (actions.walk) actions.walk.timeScale = 1.35;
    if (actions.ride) actions.ride.timeScale = 1 + boost * 0.8;
    mixer.update(dt);
    let step = false;
    if (actions.walk && weights.walk > 0.5) {
      const d = actions.walk.getClip().duration;
      const ph = (actions.walk.time % d) / d;
      step = (prevPhase < 0.02 && ph >= 0.02) || (prevPhase < 0.52 && ph >= 0.52) || ph < prevPhase - 0.5;
      prevPhase = ph;
    }
    return { step };
  }
  return { group, update };
}
