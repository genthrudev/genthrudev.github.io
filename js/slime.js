import * as THREE from "three";

/* GenthruDev slime — a glossy jelly mascot with glowing eyes, little feet and hands.
   Moves like a soft creature: light glide with squash & stretch, feet stepping and
   hands swinging so walking and running read clearly, leans into motion, jiggles on
   springs, blinks. group origin = slime centre, feet SLIME_FOOT below it. */

export const SLIME_SCALE = 1.25;
export const SLIME_FOOT = 0.5 * SLIME_SCALE;
export const SLIME_RIDE = 0.55; // height of the centre above the saddle (world units)

const spring = (s, target, k, c, dt) => {
  s.v += ((target - s.x) * k - s.v * c) * dt;
  s.x += s.v * dt;
  return s.x;
};
const damp = (a, b, r, dt) => a + (b - a) * (1 - Math.exp(-r * dt));

export function makeSlime({ color = 0x8c0f22, glow = 0xff0033, eye = 0xff2a44, light: withLight = true } = {}) {
  const group = new THREE.Group();
  const inner = new THREE.Group(); // hop offset lives here
  inner.scale.setScalar(SLIME_SCALE);
  group.add(inner);

  const U = { uSquash: { value: 1 }, uLean: { value: new THREE.Vector2() }, uJig: { value: 0.02 }, uTime: { value: 0 }, uRim: { value: new THREE.Color(glow) } };
  const matOpts = { color, roughness: 0.16, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.08, sheen: 0.6, sheenColor: new THREE.Color(glow).lerp(new THREE.Color(0xffffff), 0.3), emissive: new THREE.Color(glow).multiplyScalar(0.06) };
  const mat = new THREE.MeshPhysicalMaterial(matOpts);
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
    y += 0.04 * Math.max(0, y);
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

  // little feet + hands (same jelly, a touch darker so they read against the body)
  const limbMat = new THREE.MeshPhysicalMaterial({ ...matOpts, color: new THREE.Color(color).multiplyScalar(0.8), emissive: new THREE.Color(glow).multiplyScalar(0.08) });
  const footGeo = new THREE.SphereGeometry(0.13, 20, 14);
  footGeo.scale(1, 0.55, 1.35);
  const handGeo = new THREE.SphereGeometry(0.085, 18, 12);
  const feet = [-1, 1].map((s) => {
    const f = new THREE.Mesh(footGeo, limbMat);
    f.castShadow = true;
    f.userData.s = s;
    inner.add(f);
    return f;
  });
  const hands = [-1, 1].map((s) => {
    const h = new THREE.Mesh(handGeo, limbMat);
    h.castShadow = true;
    h.userData.s = s;
    inner.add(h);
    return h;
  });

  const light = new THREE.PointLight(glow, 4, 4, 2);
  light.position.set(0, 0.2, 0.4);
  if (withLight) inner.add(light);

  const S = { sq: { x: 1, v: 0 }, lx: { x: 0, v: 0 }, lz: { x: 0, v: 0 }, hop: 0, phase: 0, blink: 0, nextBlink: 2, prevGround: true, look: 0, gait: 0, run: 0, air: 0, ride: 0, wave: 0 };
  const L = { f: feet.map(() => new THREE.Vector3()), h: hands.map(() => new THREE.Vector3()) };

  function surface(xn, yn) {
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
    const moving = pose === "walk" || pose === "run";
    if (moving) {
      const run = pose === "run";
      S.phase += dt * (run ? 17 : 12.5);
      const s = Math.sin(S.phase);
      hopH = Math.abs(s) * (run ? 0.06 : 0.05);
      const ground = Math.abs(s) < 0.3;
      sqT = (run ? 1.04 : 1) + Math.cos(S.phase * 2) * 0.04;
      lzT = run ? 0.32 : 0.16;
      lxT = Math.sin(S.phase) * 0.025;
      jig = 0.012;
      if (ground && !S.prevGround) step = true;
      S.prevGround = ground;
    } else if (pose === "jump") {
      sqT = 1.22;
      lzT = -0.05;
      hopH = 0.25;
      jig = 0.03;
    } else if (pose === "ride") {
      sqT = 0.88 + Math.sin(t * 5.5) * 0.04 - boost * 0.05;
      lzT = -0.06 - boost * 0.1;
      lxT = Math.sin(t * 1.3) * 0.03;
      jig = 0.025 + boost * 0.02;
    } else if (pose === "watch") {
      sqT = 1.04 + Math.sin(t * 1.6) * 0.03;
      lzT = -0.06;
      lxT = Math.sin(t * 0.7) * 0.025;
      look = 0.5;
    } else if (pose === "wave") {
      sqT = 1.05 + Math.sin(t * 6) * 0.03;
      lxT = Math.sin(t * 5) * 0.03;
    }
    spring(S.sq, sqT, 160, 14, dt);
    spring(S.lz, lzT, 70, 13, dt);
    spring(S.lx, lxT, 70, 13, dt);
    S.hop = damp(S.hop, hopH, 12, dt);
    S.look = damp(S.look, look, 4, dt);
    S.gait = damp(S.gait, moving ? 1 : 0, 10, dt);
    S.run = damp(S.run, pose === "run" ? 1 : 0, 6, dt);
    S.air = damp(S.air, pose === "jump" ? 1 : 0, 12, dt);
    S.ride = damp(S.ride, pose === "ride" ? 1 : 0, 8, dt);
    S.wave = damp(S.wave, pose === "wave" ? 1 : 0, 8, dt);
    U.uSquash.value = S.sq.x;
    U.uLean.value.set(S.lx.x, S.lz.x);
    U.uJig.value = jig;
    inner.position.y = S.hop * SLIME_SCALE;

    /* ---- limbs ---- */
    const sq = S.sq.x, kx = 1 / Math.sqrt(Math.max(sq, 0.2));
    const stride = 0.15 + S.run * 0.1, lift = 0.09 + S.run * 0.07;
    feet.forEach((f, i) => {
      const s = f.userData.s;
      const ph = S.phase + (s > 0 ? Math.PI : 0);
      const g = S.gait;
      // rest pose → stepping cycle → tucked (jump) → dangling (ride)
      let x = s * 0.2 * kx, y = -0.47 - S.hop, z = 0.06;
      z += Math.sin(ph) * stride * g;
      y += Math.max(0, Math.cos(ph)) * lift * g;
      y += S.air * (0.06 + S.hop);
      x += s * S.ride * 0.2;
      y += S.ride * (0.12 + S.hop);
      z += S.ride * 0.08;
      L.f[i].set(x, y, z);
      f.position.copy(L.f[i]);
      f.rotation.x = -Math.sin(ph) * 0.5 * g;
    });
    hands.forEach((h, i) => {
      const s = h.userData.s;
      const ph = S.phase + (s > 0 ? 0 : Math.PI); // arms swing opposite to the feet
      const hy = 0.42; // shoulder height on the body (0..1 from the bottom)
      let x = s * 0.49 * kx, y = (hy) * sq - 0.5, z = 0.02;
      x += S.lx.x * hy * hy;
      z += S.lz.x * hy * hy;
      const sw = (0.13 + S.run * 0.08) * S.gait;
      z += Math.sin(ph) * sw;
      y += Math.abs(Math.cos(ph)) * 0.03 * S.gait + S.run * 0.04;
      x += s * S.run * 0.04;
      // jump: arms up
      y += S.air * 0.28;
      x += s * S.air * 0.08;
      // ride: hands forward on the reins
      z += S.ride * 0.26;
      y += S.ride * 0.02;
      x -= s * S.ride * 0.18;
      // wave (right hand)
      if (s > 0) {
        y += S.wave * (0.38 + Math.sin(t * 12) * 0.04);
        x += S.wave * (0.06 + Math.sin(t * 12) * 0.08);
      }
      L.h[i].set(x, y, z);
      h.position.copy(L.h[i]);
    });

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

  const kick = (v) => (S.sq.v += v);
  return { group, update, kick };
}

/* Goo trail: glowing jelly drops left on the ground behind a moving slime, plus a few
   sparks that float up — fades out over ~1.6s. emit() wherever the slime is; it only
   drops a blob every `gap` units travelled. */
export function makeTrail(scene, { color = 0xff0033, max = 140, gap = 0.22, life = 1.6, size = 1 } = {}) {
  const pos = new Float32Array(max * 3), age = new Float32Array(max).fill(99), seed = new Float32Array(max);
  for (let i = 0; i < max; i++) seed[i] = Math.random();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("aAge", new THREE.BufferAttribute(age, 1));
  geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(color) }, uLife: { value: life }, uSize: { value: size } },
    vertexShader: `attribute float aAge; attribute float aSeed; uniform float uLife; uniform float uSize; varying float vA; varying float vS;
      void main(){
        float k = clamp(aAge / uLife, 0.0, 1.0);
        vec3 p = position;
        float spark = step(0.7, aSeed);           // 30% of drops become rising sparks
        p.y += spark * k * (0.6 + aSeed);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float s = mix(0.42, 0.12, spark) * (1.0 - k*0.6) * uSize;
        gl_PointSize = s * (300.0 / -mv.z);
        vA = (1.0 - k) * (1.0 - k) * step(aAge, uLife);
        vS = spark;
      }`,
    fragmentShader: `uniform vec3 uColor; varying float vA; varying float vS;
      void main(){
        float r = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.15, r) * vA;
        vec3 c = mix(uColor * 1.6, vec3(1.0, 0.75, 0.8), smoothstep(0.25, 0.0, r) * 0.5 + vS*0.3);
        gl_FragColor = vec4(c * a, a);
      }`,
  });
  mat.toneMapped = false;
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);
  let head = 0;
  const last = new THREE.Vector3(1e9, 0, 0);
  function drop(p) {
    pos[head * 3] = p.x + (Math.random() - 0.5) * 0.12;
    pos[head * 3 + 1] = p.y;
    pos[head * 3 + 2] = p.z + (Math.random() - 0.5) * 0.12;
    age[head] = 0;
    head = (head + 1) % max;
  }
  return {
    points,
    spawn: drop,
    emit(p, active = true) {
      if (!active) {
        last.set(1e9, 0, 0);
        return;
      }
      if (last.distanceToSquared(p) > gap * gap) {
        drop(p);
        last.copy(p);
      }
    },
    // drift: optional per-second offset applied to all drops (for scrolling scenes)
    update(dt, drift = null) {
      for (let i = 0; i < max; i++) {
        age[i] += dt;
        if (drift) {
          pos[i * 3] += drift.x * dt;
          pos[i * 3 + 1] += drift.y * dt;
          pos[i * 3 + 2] += drift.z * dt;
        }
      }
      geo.attributes.aAge.needsUpdate = true;
      geo.attributes.position.needsUpdate = true;
    },
  };
}
