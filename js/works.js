import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";

/* WORKS — samsy-style theatre in the dark.
   One subject: a screen that rises out of still black "venom" water as a liquid blob
   and flattens into the display. The water mirrors everything. The screen (and the
   title beside it) turn toward the mouse in 3D. Switching projects is a quick, clean
   wipe — no explosion. A handful of 3D pieces frame the stage. */

const strip = (s) => s.replace(/<[^>]+>.*?<\/[^>]+>/g, "").replace(/<[^>]+>/g, "").trim();

function placeholder(title, idx) {
  const c = document.createElement("canvas");
  c.width = 1280;
  c.height = 720;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(640, 360, 40, 640, 360, 760);
  grd.addColorStop(0, "#1a0308");
  grd.addColorStop(1, "#040102");
  g.fillStyle = grd;
  g.fillRect(0, 0, 1280, 720);
  g.strokeStyle = "rgba(255,0,51,0.12)";
  g.lineWidth = 1;
  for (let x = 0; x <= 1280; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 720); g.stroke(); }
  for (let y = 0; y <= 720; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(1280, y); g.stroke(); }
  g.fillStyle = "#ff0033";
  g.font = "600 24px Consolas, monospace";
  g.textAlign = "left";
  g.fillText(`WORK_${String(idx).padStart(2, "0")}`, 64, 84);
  g.textAlign = "right";
  g.fillText("● STANDBY", 1216, 84);
  g.textAlign = "center";
  g.fillStyle = "#ffffff";
  g.font = "800 96px 'Inter Tight', 'Segoe UI', sans-serif";
  g.fillText(title, 640, 380);
  g.fillStyle = "rgba(255,255,255,0.5)";
  g.font = "26px Consolas, monospace";
  g.fillText("footage coming soon", 640, 436);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const NOISE = /* glsl */ `
  float h31(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7)))*43758.5453); }
  float vn3(vec3 p){
    vec3 i = floor(p), f = fract(p); vec3 u = f*f*(3.0-2.0*f);
    float a = mix(mix(h31(i), h31(i+vec3(1,0,0)), u.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), u.x), u.y);
    float b = mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), u.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), u.x), u.y);
    return mix(a, b, u.z);
  }
  float fbm3(vec3 p){ return vn3(p)*0.55 + vn3(p*2.1)*0.3 + vn3(p*4.3)*0.15; }`;

// glossy black symbiote surface: near-black body, white specular streaks, red rim
const LIQUID_FS = /* glsl */ `
  vec3 liquidColor(vec3 N, vec3 V, vec3 W, float t){
    float fr = pow(1.0 - max(dot(N, V), 0.0), 2.4);
    vec3 R = reflect(-V, N);
    float env = smoothstep(0.6, 1.0, fbm3(R*1.7 + vec3(0.0, t*0.12, 0.0)));
    vec3 col = vec3(0.006, 0.006, 0.009);
    col += vec3(0.7, 0.72, 0.8) * env * (0.15 + fr*0.7);
    col += vec3(1.0, 0.0, 0.18) * pow(fr, 3.2) * 1.2;
    col += vec3(1.0) * pow(max(dot(R, normalize(vec3(-0.4,0.8,0.5))), 0.0), 80.0) * 1.6;
    return col;
  }`;

export function createWorks({ regions, sound, onChange }) {
  const works = regions.map((r, i) => ({ ...r, ri: i })).filter((r) => r.type === "work");
  const media = works.map((w, i) => {
    if (w.video) {
      const v = document.createElement("video");
      Object.assign(v, { src: w.video, muted: true, loop: true, playsInline: true, crossOrigin: "anonymous", preload: "auto" });
      const tex = new THREE.VideoTexture(v);
      tex.colorSpace = THREE.SRGBColorSpace;
      return { tex, video: v };
    }
    return { tex: placeholder(strip(w.title || w.name), i + 1), video: null };
  });

  /* ---------- scene ---------- */
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x010102);
  scene.fog = new THREE.FogExp2(0x010102, 0.02);
  const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 400);
  camera.position.set(0, 6, 24);
  const SCREEN_Y = 5.6;

  // backdrop: black with a faint red horizon haze (gives the water something to mirror)
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(150, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `varying vec3 vD; void main(){
        float h = vD.y;
        vec3 col = vec3(0.004,0.004,0.007);
        col += vec3(0.012,0.0,0.003) * exp(-abs(h-0.01)*26.0);
        col += vec3(0.002,0.002,0.004) * exp(-abs(h)*5.0);
        gl_FragColor = vec4(col, 1.0); }`,
    })
  );
  scene.add(sky);

  /* ---------- black venom water (real planar reflection) ---------- */
  const rip = new THREE.Vector4(0, 0, 99, 0); // x, z, age, strength
  const WaterShader = {
    name: "VenomWater",
    uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uTime: { value: 0 }, uRip: { value: rip } },
    vertexShader: /* glsl */ `
      uniform mat4 textureMatrix;
      varying vec4 vUv;
      varying vec3 vW;
      void main(){
        vUv = textureMatrix * vec4(position, 1.0);
        vec4 w = modelMatrix * vec4(position, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 color; uniform sampler2D tDiffuse; uniform float uTime; uniform vec4 uRip;
      varying vec4 vUv; varying vec3 vW;
      float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
        return mix(mix(h21(i),h21(i+vec2(1,0)),u.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),u.x), u.y); }
      float height(vec2 p){
        float t = uTime;
        // thick, slow, viscous swell — almost still
        float h = vn(p*0.22 + vec2(t*0.05, t*0.03)) * 0.6 + vn(p*0.55 - vec2(t*0.04, -t*0.06)) * 0.28 + vn(p*1.3 + vec2(t*0.08, 0.0)) * 0.08;
        // a ring that spreads when something touches the surface
        float d = length(p - uRip.xy);
        float age = uRip.z;
        h += sin(d*1.8 - age*6.0) * exp(-abs(d - age*4.0)*0.7) * exp(-age*0.55) * uRip.w * 0.9;
        return h;
      }
      void main(){
        vec2 p = vW.xz;
        float e = 0.12;
        float h = height(p);
        vec2 g = vec2(height(p + vec2(e, 0.0)) - h, height(p + vec2(0.0, e)) - h) / e;
        vec3 N = normalize(vec3(-g.x*0.22, 1.0, -g.y*0.22));
        vec3 V = normalize(cameraPosition - vW);
        float fr = 0.32 + 0.68 * pow(1.0 - max(dot(N, V), 0.0), 3.0);
        vec4 uv = vUv;
        uv.xy += N.xz * 0.12 * uv.w * 0.1;
        vec3 refl = textureProj(tDiffuse, uv).rgb;
        vec3 col = vec3(0.002, 0.002, 0.003) + refl * fr * 0.9;
        // oily gloss streaks
        vec3 L = normalize(vec3(-0.3, 0.5, -1.0));
        col += vec3(1.0, 0.1, 0.25) * pow(max(dot(N, normalize(L + V)), 0.0), 900.0) * 0.06;
        col *= exp(-max(length(vW - cameraPosition) - 18.0, 0.0) * 0.03);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  };
  const pr = Math.min(devicePixelRatio, 1.5);
  const water = new Reflector(new THREE.PlaneGeometry(400, 400), {
    shader: WaterShader,
    textureWidth: Math.round(innerWidth * pr * 0.5),
    textureHeight: Math.round(innerHeight * pr * 0.5),
    clipBias: 0.003,
    multisample: 0,
  });
  water.rotation.x = -Math.PI / 2;
  scene.add(water);
  const wU = water.material.uniforms;

  /* ---------- the subject: liquid → screen ---------- */
  const W = 16, H = 9;
  const U = {
    uTime: { value: 0 }, uMorph: { value: 0 }, uTex: { value: media[0].tex }, uTex2: { value: media[0].tex },
    uWipe: { value: 0 }, uPar: { value: new THREE.Vector2() }, uAspect: { value: W / H }, uGlow: { value: 0 },
  };
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(W, H, 120, 68),
    new THREE.ShaderMaterial({
      uniforms: U,
      transparent: true,
      side: THREE.DoubleSide,
      vertexShader: `uniform float uTime; uniform float uMorph;
        varying vec2 vUv; varying vec3 vW; varying float vEdge; ${NOISE}
        void main(){
          vUv = uv;
          float th = uv.x * 6.28318 + 1.5708, ph = uv.y * 3.14159;
          vec3 sph = vec3(sin(ph)*cos(th), -cos(ph), sin(ph)*sin(th)) * 3.0;
          sph *= 0.84 + fbm3(sph*0.5 + vec3(0.0, uTime*0.4, uTime*0.25)) * 0.4;
          vec3 scr = vec3(position.xy, 0.0);
          float e = max(abs(uv.x-0.5)*2.0, abs(uv.y-0.5)*2.0);
          vEdge = e;
          // the last bit of liquid wobble settles out as it becomes glass
          scr.z += (sin(position.x*0.8 + uTime*2.0) + sin(position.y*1.2 - uTime*1.6)) * 0.08 * (1.0 - uMorph) * (0.3 + e);
          float m = smoothstep(0.0, 1.0, clamp(uMorph*1.3 - e*0.3, 0.0, 1.0));
          vec4 w4 = modelMatrix * vec4(mix(sph, scr, m), 1.0);
          vW = w4.xyz;
          gl_Position = projectionMatrix * viewMatrix * w4;
        }`,
      fragmentShader: `uniform float uTime; uniform float uMorph; uniform sampler2D uTex; uniform sampler2D uTex2; uniform float uWipe;
        uniform vec2 uPar; uniform float uAspect; uniform float uGlow;
        varying vec2 vUv; varying vec3 vW; varying float vEdge; ${NOISE} ${LIQUID_FS}
        float rbox(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q,0.0)) + min(max(q.x,q.y),0.0) - r; }
        void main(){
          vec3 N = normalize(cross(dFdx(vW), dFdy(vW)));
          vec3 V = normalize(cameraPosition - vW);
          if (dot(N, V) < 0.0) N = -N;
          vec3 liq = liquidColor(N, V, vW, uTime);
          // content sits slightly "behind the glass": parallax with the mouse
          vec2 uv = (vUv - 0.5) * 0.95 + 0.5 + uPar * 0.022;
          // samsy-style switch: a fast diagonal wipe with a thin red scan edge + RGB split at the seam
          float edge = uWipe * 1.4 - 0.2;
          float x = vUv.x + (vUv.y - 0.5) * 0.18;
          float seam = exp(-abs(x - edge) * 60.0) * step(0.001, uWipe) * step(uWipe, 0.999);
          vec2 sh = vec2(seam * 0.02, 0.0);
          vec3 a = vec3(texture2D(uTex, uv + sh).r, texture2D(uTex, uv).g, texture2D(uTex, uv - sh).b);
          vec3 b = vec3(texture2D(uTex2, uv + sh).r, texture2D(uTex2, uv).g, texture2D(uTex2, uv - sh).b);
          vec3 tex = mix(a, b, 1.0 - smoothstep(edge - 0.015, edge + 0.015, x));
          tex += vec3(1.0, 0.0, 0.2) * seam * 1.5;
          // glass: a soft sheen that slides with the view angle, fine scanlines
          tex *= 0.93 + 0.07 * sin(vUv.y * 900.0);
          tex += vec3(1.0) * pow(max(dot(reflect(-V, N), normalize(vec3(-0.5, 0.6, 0.6))), 0.0), 24.0) * 0.12;
          float show = smoothstep(0.75, 1.0, uMorph) * smoothstep(1.0, 0.6, vEdge + (1.0 - uMorph) * 3.0);
          float rim = smoothstep(0.965, 1.0, vEdge) * smoothstep(0.7, 1.0, uMorph);
          vec3 col = mix(liq, tex * 0.82, show); // keep the picture just under the bloom threshold
          col = mix(col, vec3(1.0, 0.0, 0.2) * (0.9 + uGlow), rim * 0.85);
          vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
          float alpha = mix(1.0, 1.0 - smoothstep(-0.004, 0.004, rbox(p, vec2(uAspect*0.5, 0.5), 0.04)), smoothstep(0.9, 1.0, uMorph));
          gl_FragColor = vec4(col, alpha);
        }`,
    })
  );
  screen.material.toneMapped = false;
  screen.frustumCulled = false;
  screen.position.set(0, SCREEN_Y, 0);
  scene.add(screen);

  // play button rides on the screen
  const playG = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.0, 48), new THREE.MeshBasicMaterial({ color: 0xff0033, transparent: true, opacity: 0, depthWrite: false }));
  const tri = new THREE.Shape([new THREE.Vector2(-0.28, -0.42), new THREE.Vector2(0.46, 0), new THREE.Vector2(-0.28, 0.42)]);
  const triM = new THREE.Mesh(new THREE.ShapeGeometry(tri), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
  triM.position.z = 0.01;
  playG.add(disc, triM);
  playG.position.z = 0.2;
  screen.add(playG);

  /* ---------- six pieces of set dressing (no more) ---------- */
  const set = new THREE.Group();
  scene.add(set);
  // 1) thin red halo ring behind the screen
  const halo = new THREE.Mesh(new THREE.TorusGeometry(12.5, 0.03, 8, 200), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.0, 0.2).multiplyScalar(0.9), toneMapped: false, fog: false }));
  halo.position.set(0, SCREEN_Y, -10);
  set.add(halo);
  // 2-3) two black monoliths with a red seam of light
  const monoMat = new THREE.ShaderMaterial({
    vertexShader: `varying vec3 vN; varying vec3 vW; varying vec3 vL; void main(){ vL = position; vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `varying vec3 vN; varying vec3 vW; varying vec3 vL;
      void main(){
        vec3 V = normalize(cameraPosition - vW);
        float fr = pow(1.0 - max(dot(normalize(vN), V), 0.0), 3.0);
        vec3 col = vec3(0.008, 0.008, 0.011) + vec3(0.2, 0.22, 0.3) * fr * 0.5;
        col *= 0.6 + 0.4 * smoothstep(-8.0, 8.0, vL.y);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const seamMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.0, 0.2).multiplyScalar(2.5), toneMapped: false });
  [[-19, -12, 0.35, 17], [20, -16, -0.3, 21]].forEach(([x, z, ry, h]) => {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(new THREE.BoxGeometry(1.6, h, 1.6), monoMat));
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.06, h * 0.82, 0.06), seamMat);
    s.position.z = 0.81;
    g.add(s);
    g.position.set(x, h / 2 - 0.3, z);
    g.rotation.y = ry;
    set.add(g);
  });
  // 4-6) three floating drops of the symbiote, orbiting slowly
  const blobMat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime },
    vertexShader: `uniform float uTime; varying vec3 vW; varying vec3 vN; ${NOISE}
      void main(){
        vec3 p = position * (0.86 + fbm3(position*1.3 + uTime*0.35) * 0.3);
        vec4 w = modelMatrix*vec4(p,1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix)*normal);
        gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform float uTime; varying vec3 vW; varying vec3 vN; ${NOISE} ${LIQUID_FS}
      void main(){
        vec3 N = normalize(cross(dFdx(vW), dFdy(vW)));
        vec3 V = normalize(cameraPosition - vW);
        if (dot(N, V) < 0.0) N = -N;
        gl_FragColor = vec4(liquidColor(N, V, vW, uTime), 1.0); }`,
  });
  blobMat.toneMapped = false;
  const blobs = [
    { p: [-13.5, 9.5, -3], r: 1.35, s: 0.7 },
    { p: [14, 3.2, -1], r: 0.85, s: 1.0 },
    { p: [9.5, 12.5, -9], r: 0.6, s: 1.3 },
  ].map((b, i) => {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(b.r, 4), blobMat);
    m.position.set(...b.p);
    m.userData = { ...b, ph: i * 2.1 };
    set.add(m);
    return m;
  });

  // faint dust so the air has depth
  const moteGeo = new THREE.BufferGeometry();
  const mp = new Float32Array(260 * 3);
  for (let i = 0; i < 260; i++) mp.set([(Math.random() - 0.5) * 70, 0.5 + Math.random() * 22, -30 + Math.random() * 44], i * 3);
  moteGeo.setAttribute("position", new THREE.BufferAttribute(mp, 3));
  const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({ color: 0xffd0d8, size: 0.05, transparent: true, opacity: 0.45, depthWrite: false }));
  scene.add(motes);

  /* ---------- DOM (samsy layout: title beside the screen, ticks along the bottom) ---------- */
  const el = document.getElementById("works");
  const cap = el.querySelector(".w-cap");
  const track = document.getElementById("w-track");
  works.forEach((w, i) => {
    const b = document.createElement("button");
    b.className = "w-tick";
    b.title = strip(w.title);
    b.onclick = () => go(i);
    track.appendChild(b);
    if (i < works.length - 1)
      for (let k = 0; k < 6; k++) {
        const m = document.createElement("span");
        m.className = "w-minor";
        track.appendChild(m);
      }
  });
  const st = { t0: 0, open: false, cur: 0, next: -1, wipe: 0, t: 0, intro: 0, morph: 0, ripT: 99 };
  function render() {
    const w = works[st.cur];
    document.getElementById("w-kicker").textContent = `WORK_${String(st.cur + 1).padStart(2, "0")} — ${w.name.toUpperCase()}`;
    document.getElementById("w-title").innerHTML = w.title;
    document.getElementById("w-count").textContent = `${String(st.cur + 1).padStart(2, "0")} / ${String(works.length).padStart(2, "0")}`;
    document.getElementById("w-desc").textContent = w.desc;
    document.getElementById("w-tags").innerHTML = w.tags.map((t) => `<span>${t}</span>`).join("");
    document.getElementById("w-details").innerHTML = w.details;
    document.getElementById("w-details").classList.remove("open");
    document.getElementById("w-visit").href = w.visit;
    document.getElementById("w-label").textContent = `${st.cur + 1}  ${strip(w.title)}`;
    [...track.querySelectorAll(".w-tick")].forEach((b, i) => b.classList.toggle("active", i === st.cur));
    el.classList.remove("swap");
    void el.offsetWidth;
    el.classList.add("swap");
  }
  function ripple(x, z, s) {
    rip.set(x, z, 0, s);
  }
  function open(i = 0) {
    st.open = true;
    st.intro = 0;
    st.t0 = performance.now();
    st.t = 0;
    st.cur = Math.max(0, Math.min(works.length - 1, i));
    st.next = -1;
    U.uTex.value = U.uTex2.value = media[st.cur].tex;
    U.uWipe.value = 0;
    st.morph = 0;
    camera.position.set(0, 9, 40);
    el.classList.add("open");
    render();
    ripple(0, 0, 1);
  }
  function close() {
    st.open = false;
    el.classList.remove("open");
    media.forEach((m) => m.video?.pause());
  }
  function go(i) {
    if (!st.open) return;
    i = (i + works.length) % works.length;
    if (i === st.cur || st.next >= 0) return;
    media[st.cur].video?.pause();
    st.next = i;
    st.wipe = 0;
    U.uTex2.value = media[i].tex;
    media[i].video?.play().catch(() => {});
    st.cur = i;
    render(); // text swaps right away, the picture wipes across
    sound.select();
    ripple(0, 1.5, 0.25);
  }
  function togglePlay() {
    const m = media[st.cur];
    if (m.video) (m.video.paused ? m.video.play() : m.video.pause()).catch?.(() => {});
    else {
      sound.ui("click");
      document.getElementById("w-count").textContent = "NO FOOTAGE YET — ADD A VIDEO IN js/content.js";
    }
  }
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  document.getElementById("webgl").addEventListener("click", (e) => {
    if (!st.open || st.morph < 0.95) return;
    ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (ray.intersectObject(screen, false)[0]) togglePlay();
  });
  document.getElementById("w-prev").onclick = () => go(st.cur - 1);
  document.getElementById("w-next").onclick = () => go(st.cur + 1);
  document.getElementById("w-close").onclick = () => onChange?.("close");
  document.getElementById("w-infos").onclick = () => document.getElementById("w-details").classList.toggle("open");
  addEventListener("keydown", (e) => {
    if (!st.open) return;
    if (e.code === "ArrowRight" || e.code === "KeyD" || e.code === "KeyE") go(st.cur + 1);
    if (e.code === "ArrowLeft" || e.code === "KeyA" || e.code === "KeyQ") go(st.cur - 1);
    if (e.code === "Escape") onChange?.("close");
    if (e.code === "Enter") togglePlay();
  });
  const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener("pointermove", (e) => {
    mouse.x = (e.clientX / innerWidth) * 2 - 1;
    mouse.y = (e.clientY / innerHeight) * 2 - 1;
  });

  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  function update(dt, t) {
    U.uTime.value = t;
    wU.uTime.value = t;
    st.t += dt;
    st.intro = (performance.now() - st.t0) / 1000; // real time: unaffected by frame-rate caps
    rip.z += dt;

    // intro: the blob surfaces from the water, then flattens into the screen
    const rise = ease(Math.min(1, st.intro / 1.3));
    const k = Math.max(0, Math.min(1, (st.intro - 0.9) / 1.2));
    const prevMorph = st.morph;
    st.morph = ease(k);
    if (prevMorph < 1 && st.morph >= 1) media[st.cur].video?.play().catch(() => {});
    U.uMorph.value = st.morph;
    U.uGlow.value = Math.max(0, 1 - Math.abs(st.intro - 2.2) * 2);

    // switch wipe (~0.6s)
    if (st.next >= 0) {
      st.wipe = Math.min(1, st.wipe + dt / 0.6);
      U.uWipe.value = ease(st.wipe);
      if (st.wipe >= 1) {
        U.uTex.value = U.uTex2.value;
        U.uWipe.value = 0;
        st.next = -1;
      }
    }

    // mouse: the screen turns to face the cursor and drifts toward it (with inertia)
    mouse.sx += (mouse.x - mouse.sx) * (1 - Math.exp(-3.2 * dt));
    mouse.sy += (mouse.y - mouse.sy) * (1 - Math.exp(-3.2 * dt));
    const bump = st.next >= 0 ? Math.sin(st.wipe * Math.PI) : 0;
    screen.rotation.set(mouse.sy * 0.16, mouse.sx * 0.3 + (1 - st.morph) * t * 0.5, -mouse.sx * 0.02);
    screen.position.set(mouse.sx * 0.9, -2.6 + (SCREEN_Y + 2.6) * rise + Math.sin(t * 0.7) * 0.12 * st.morph - mouse.sy * 0.45, bump * -0.6);
    U.uPar.value.set(-mouse.sx, mouse.sy);

    // play button: only once the screen has formed and nothing is playing
    const playing = media[st.cur].video && !media[st.cur].video.paused;
    const pa = st.morph > 0.97 && !playing ? 1 : 0;
    disc.material.opacity += (pa * 0.9 - disc.material.opacity) * (1 - Math.exp(-6 * dt));
    triM.material.opacity += (pa - triM.material.opacity) * (1 - Math.exp(-6 * dt));

    // set dressing
    halo.rotation.set(0.12 + mouse.sy * 0.05, mouse.sx * 0.12, t * 0.05);
    blobs.forEach((b) => {
      const u = b.userData;
      b.position.y = u.p[1] + Math.sin(t * 0.6 * u.s + u.ph) * 0.5;
      b.position.x = u.p[0] + Math.cos(t * 0.3 * u.s + u.ph) * 0.4;
      b.rotation.y = t * 0.2 * u.s;
    });
    motes.rotation.y = t * 0.008;

    // caption tilts with the screen, like it's printed in the same 3D space
    if (innerWidth > 760) cap.style.transform = `translateY(-50%) perspective(1100px) rotateY(${mouse.sx * 9}deg) rotateX(${-mouse.sy * 5}deg) translate3d(${mouse.sx * 14}px, ${mouse.sy * 8}px, 0)`;
    else cap.style.transform = "";

    // camera: slow push-in on open, then a gentle counter-drift
    const ik = ease(Math.min(1, st.intro / 2.2));
    const kc = 1 - Math.exp(-2.5 * dt);
    camera.position.x += (-mouse.sx * 0.8 - camera.position.x) * kc;
    camera.position.y += (6.2 + (1 - ik) * 3 + mouse.sy * 0.4 - camera.position.y) * kc;
    camera.position.z += (40 + (24 - 40) * ik - camera.position.z) * (1 - Math.exp(-4 * dt));
    camera.lookAt(0, 4.4, 0);
  }
  function resize() {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    water.getRenderTarget().setSize(Math.round(innerWidth * pr * 0.5), Math.round(innerHeight * pr * 0.5));
  }
  return { scene, camera, open, close, go, update, resize, isOpen: () => st.open, count: works.length };
}
