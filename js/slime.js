import * as THREE from "three";

/* GenthruDev slime — a glossy jelly mascot with glowing eyes.
   Moves like a soft creature: glides + hops with squash & stretch, leans into
   motion, jiggles on springs, blinks, breathes. Interface matches the old rider:
   group origin = slime centre, feet SLIME_FOOT below it. */

export const SLIME_SCALE = 1.25;
export const SLIME_FOOT = 0.5 * SLIME_SCALE;
export const SLIME_RIDE = 0.55; // height of the centre above the saddle (world units)

const spring = (s, target, k, c, dt) => {
  s.v += ((target - s.x) * k - s.v * c) * dt;
  s.x += s.v * dt;
  return s.x;
};

export function makeSlime({ color = 0x8c0f22, glow = 0xff0033, eye = 0xff2a44 } = {}) {
  const group = new THREE.Group();
  const inner = new THREE.Group(); // hop offset lives here
  inner.scale.setScalar(SLIME_SCALE);
  group.add(inner);

  const U = { uSquash: { value: 1 }, uLean: { value: new THREE.Vector2() }, uJig: { value: 0.02 }, uTime: { value: 0 }, uRim: { value: new THREE.Color(glow) } };
  const mat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.16, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.08, sheen: 0.6, sheenColor: new THREE.Color(0xff4466), emissive: new THREE.Color(glow).multiplyScalar(0.06) });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uSquash; uniform vec2 uLean; uniform float uJig; uniform float uTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float h = clamp(transformed.y + 0.5, 0.0, 1.0);
        transformed.y = (transformed.y + 0.5) * uSquash - 0.5;
        transformed.xz *= mix(1.0, 1.0 / sqrt(max(uSquash, 0.2)), 0.85 + 0.15*h);
        transformed.xz += uLean * h * h;
        transformed += normal * sin(uTime*7.0 + transformed.y*7.0 + transformed.x*4.0) * uJig * h;`
      );
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uRim;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float fr = pow(1.0 - clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0), 2.4);
        totalEmissiveRadiance += uRim * fr * 0.9;`
      );
  };
  // body: a sphere with a flattened, slightly spread base (a resting blob)
  const geo = new THREE.SphereGeometry(0.5, 72, 48);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (y < -0.18) {
      const k = (-0.18 - y) / 0.32;
      y = -0.18 - (y + 0.18) * -1 * (1 - k * 0.55);
      x *= 1 + k * 0.18;
      z *= 1 + k * 0.18;
    }
    y += 0.04 * Math.max(0, y); // softly domed top
    p.setXYZ(i, x, y, z);
  }
  geo.computeBoundingBox();
  geo.translate(0, -0.5 - geo.boundingBox.min.y, 0); // bottom rests exactly at y = -0.5
  geo.computeVertexNormals();
  const body = new THREE.Mesh(geo, mat);
  body.castShadow = true;
  body.receiveShadow = true;
  inner.add(body);

  // inner core glow
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.22, 24, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(glow).multiplyScalar(0.9), transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  inner.add(core);

  // eyes
  const eyeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(eye).multiplyScalar(3.2), toneMapped: false });
  const eyes = [-1, 1].map((s) => {
    const e = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.07, 6, 12), eyeMat);
    e.userData.s = s;
    inner.add(e);
    return e;
  });
  const light = new THREE.PointLight(glow, 4, 4, 2);
  light.position.set(0, 0.2, 0.4);
  inner.add(light);

  const S = { sq: { x: 1, v: 0 }, lx: { x: 0, v: 0 }, lz: { x: 0, v: 0 }, hop: 0, phase: 0, blink: 0, nextBlink: 2, prevGround: true, look: 0 };

  function surface(xn, yn) {
    // point on the deformed front surface (mirrors the vertex shader)
    const y0 = yn;
    const h = Math.min(1, Math.max(0, y0 + 0.5));
    const sq = U.uSquash.value;
    const y = (y0 + 0.5) * sq - 0.5;
    const k = 1 / Math.sqrt(Math.max(sq, 0.2));
    const r = Math.sqrt(Math.max(0, 0.25 - y0 * y0)) * 1.0;
    const x = xn * k + U.uLean.value.x * h * h;
    const z = Math.sqrt(Math.max(0, r * r - xn * xn)) * k + U.uLean.value.y * h * h;
    return new THREE.Vector3(x, y, z);
  }

  function update(t, dt, { pose = "stand", boost = 0 } = {}) {
    U.uTime.value = t;
    let sqT = 1 + Math.sin(t * 2.2) * 0.035, lzT = 0, lxT = 0, jig = 0.012, hopH = 0, look = 0;
    let step = false;
    if (pose === "walk") {
      // light glide: a soft bob, gentle squash, leaning into the move (no heavy hopping)
      S.phase += dt * 10.5;
      const s = Math.sin(S.phase);
      hopH = Math.abs(s) * 0.07;
      const ground = Math.abs(s) < 0.25;
      sqT = 1 + Math.cos(S.phase * 2) * 0.045;
      lzT = 0.2;
      lxT = Math.sin(S.phase * 0.5) * 0.03;
      jig = 0.012;
      if (ground && !S.prevGround) step = true;
      S.prevGround = ground;
    } else if (pose === "run") {
      // smooth sprint: glides fast, leans forward, stretches slightly — airy, not heavy
      S.phase += dt * 12;
      const s = Math.sin(S.phase);
      hopH = Math.abs(s) * 0.05;
      const ground = Math.abs(s) < 0.3;
      sqT = 1.03 + Math.cos(S.phase * 2) * 0.035;
      lzT = 0.3;
      lxT = Math.sin(S.phase * 0.5) * 0.025;
      jig = 0.01;
      S.prevGround = ground;
    } else if (pose === "jump") {
      sqT = 1.28;
      lzT = -0.05;
      hopH = 0.3;
      jig = 0.03;
    } else if (pose === "ride") {
      sqT = 0.86 + Math.sin(t * 5.5) * 0.04 - boost * 0.05;
      lzT = -0.06 - boost * 0.1;
      lxT = Math.sin(t * 1.3) * 0.03;
      jig = 0.025 + boost * 0.02;
    } else if (pose === "watch") {
      sqT = 1.04 + Math.sin(t * 1.6) * 0.03;
      lzT = -0.06;
      lxT = Math.sin(t * 0.7) * 0.025;
      look = 0.5;
    }
    spring(S.sq, sqT, 160, 14, dt); // softer, better-damped springs = smoother
    spring(S.lz, lzT, 70, 13, dt);
    spring(S.lx, lxT, 70, 13, dt);
    S.hop += (hopH - S.hop) * (1 - Math.exp(-10 * dt));
    S.look += (look - S.look) * (1 - Math.exp(-4 * dt));
    U.uSquash.value = S.sq.x;
    U.uLean.value.set(S.lx.x, S.lz.x);
    U.uJig.value = jig;
    inner.position.y = S.hop * SLIME_SCALE;
    // blink
    S.nextBlink -= dt;
    if (S.nextBlink < 0) {
      S.blink = 0.14;
      S.nextBlink = 2 + Math.random() * 3.5;
    }
    S.blink = Math.max(0, S.blink - dt);
    const bl = S.blink > 0 ? 0.15 : 1;
    eyes.forEach((e) => {
      const pt = surface(0.12 * e.userData.s, 0.06 + S.look * 0.08);
      e.position.copy(pt).addScaledVector(new THREE.Vector3(0, 0, 1), 0.005);
      e.rotation.x = -0.15 - S.look * 0.5;
      e.scale.set(1, bl * (0.9 + 0.1 * S.sq.x), 0.5);
    });
    core.scale.setScalar(1 + Math.sin(t * 3) * 0.08);
    core.material.opacity = 0.2 + Math.sin(t * 3) * 0.06;
    return { step };
  }

  // external squash impulse (landings, jumps)
  const kick = (v) => (S.sq.v += v);
  return { group, update, kick };
}
