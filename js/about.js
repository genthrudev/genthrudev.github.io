import * as THREE from "three";
import { makeSlime, makeTrail } from "./slime.js";

/* ABOUT — flash cut into a black void: the mini-me runs through warp-speed light
   streaks while the bio types over the top. */

export function createAbout({ onChange }) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.FogExp2(0x000000, 0.012);
  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 500);
  scene.add(new THREE.AmbientLight(0x6070a0, 0.5));
  const rim = new THREE.PointLight(0x3fa8ff, 40, 20, 2);
  rim.position.set(-2, 3, -3);
  const red = new THREE.PointLight(0xff2d55, 30, 20, 2);
  red.position.set(3, 1, 2);
  scene.add(rim, red);

  // warp streaks flowing past toward the camera (+z)
  const N = 1400;
  const pos = new Float32Array(N * 6), col = new Float32Array(N * 6);
  const data = [];
  const palette = [[1, 1, 1], [0.35, 0.55, 1], [0.25, 0.85, 1], [0.6, 0.6, 0.75], [1, 0.25, 0.4]];
  for (let i = 0; i < N; i++) {
    const a = Math.random() * Math.PI * 2, r = 1.8 + Math.pow(Math.random(), 0.6) * 34;
    const c = palette[i % 17 === 0 ? 4 : Math.floor(Math.random() * 4)];
    // tube of streaks around the z axis: the runner comes toward the camera, the world rushes away behind it
    data.push({ x: Math.cos(a) * r, y: Math.sin(a) * r * 0.75 + 1, z: Math.random() * 300 - 260, len: 3 + Math.random() * 14, sp: 0.7 + Math.random() * 0.8 });
    const b = 0.5 + Math.random() * 1.2;
    col.set([c[0] * b, c[1] * b, c[2] * b, 0, 0, 0], i * 6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const streaks = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  streaks.frustumCulled = false;
  scene.add(streaks);

  // the runner: the slime gliding at full speed into the streaks
  const slime = makeSlime();
  const kid = slime.group;
  kid.scale.setScalar(1.6);
  scene.add(kid);
  const mixer = { update: (dt) => slime.update(performance.now() / 1000, dt, { pose: "run" }) };
  const trail = makeTrail(scene, { gap: 0.12, size: 1.6, life: 1.3 });
  const fill = new THREE.PointLight(0xffd6de, 14, 14, 2); // soft front fill so the feet and hands read
  fill.position.set(2.5, -0.2, 4.5);
  scene.add(fill);
  const feetP = new THREE.Vector3(), drift = new THREE.Vector3();

  const el = document.getElementById("about");
  document.getElementById("a-close").onclick = () => onChange?.("close");
  addEventListener("keydown", (e) => {
    if (st.open && e.code === "Escape") onChange?.("close");
  });
  const st = { open: false, t: 0 };
  function open() {
    st.open = true;
    st.t = 0;
    el.classList.add("open");
    el.classList.remove("typed");
    void el.offsetWidth;
    el.classList.add("typed");
  }
  function close() {
    st.open = false;
    el.classList.remove("open");
  }
  function update(dt, t) {
    st.t += dt;
    const speed = 90 + Math.sin(t * 0.5) * 20;
    for (let i = 0; i < N; i++) {
      const d = data[i];
      d.z -= speed * d.sp * dt;
      if (d.z < -260) d.z += 300;
      const L = d.len * (1 + speed / 120);
      pos.set([d.x, d.y, d.z, d.x, d.y, d.z + L], i * 6);
    }
    geo.attributes.position.needsUpdate = true;
    // the slime runs straight at us, body turned a little off-axis so it reads in 3D
    const ik = 1 - Math.pow(1 - Math.min(1, st.t / 1.8), 4);
    camera.position.set(1.4 + Math.sin(t * 0.25) * 0.25 + (1 - ik) * 3, 1.0 + Math.sin(t * 0.33) * 0.08 + (1 - ik) * 1.5, 6.6 + (1 - ik) * 9);
    camera.lookAt(-1.6, 0.2, 0);
    camera.fov = 48 + (1 - ik) * 20;
    camera.updateProjectionMatrix();
    kid.position.set(Math.sin(t * 0.7) * 0.25, Math.sin(t * 1.1) * 0.05, Math.sin(t * 0.5) * 0.25);
    kid.rotation.set(0.1, 0.5 + Math.sin(t * 0.6) * 0.08, Math.sin(t * 0.9) * 0.04);
    kid.updateMatrixWorld();
    feetP.set(0, -0.6, -0.3).applyMatrix4(kid.matrixWorld);
    st.drop = (st.drop || 0) + dt;
    if (st.drop > 0.035) { st.drop = 0; trail.spawn(feetP); }
    trail.update(dt, drift.set(0, 0, -speed * 0.12));
    mixer?.update(dt);
  }
  function resize() {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  return { scene, camera, open, close, update, resize, isOpen: () => st.open };
}
