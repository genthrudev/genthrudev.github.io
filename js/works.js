import * as THREE from "three";

/* WORKS — one subject in the dark: a floating nanotech liquid (symbiote-like) that
   morphs into a screen to play each project, splits into droplets and re-forms when
   you switch. Behind it, a waving particle field that ripples where the mouse moves. */

const strip = (s) => s.replace(/<[^>]+>.*?<\/[^>]+>/g, "").replace(/<[^>]+>/g, "").trim();

function placeholder(title, idx) {
  const c = document.createElement("canvas");
  c.width = 1280;
  c.height = 720;
  const g = c.getContext("2d");
  const grd = g.createLinearGradient(0, 0, 1280, 720);
  grd.addColorStop(0, "#0c0c12");
  grd.addColorStop(1, "#050507");
  g.fillStyle = grd;
  g.fillRect(0, 0, 1280, 720);
  g.fillStyle = "rgba(255,255,255,0.04)";
  for (let y = 0; y < 720; y += 4) g.fillRect(0, y, 1280, 1);
  g.fillStyle = "#ff0033";
  g.font = "600 26px Consolas, monospace";
  g.textAlign = "left";
  g.fillText(`WORK_${String(idx).padStart(2, "0")}`, 70, 90);
  g.textAlign = "right";
  g.fillText("● NO SIGNAL", 1210, 90);
  g.textAlign = "center";
  g.fillStyle = "#ffffff";
  g.font = "700 92px 'Inter Tight', 'Segoe UI', sans-serif";
  g.fillText(title, 640, 380);
  g.fillStyle = "rgba(255,255,255,0.55)";
  g.font = "28px Consolas, monospace";
  g.fillText("footage coming soon", 640, 440);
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

// the liquid "look": dark chrome with a red rim and drifting highlights
const LIQUID_FS = /* glsl */ `
  vec3 liquidColor(vec3 N, vec3 V, vec3 W, float t){
    float fr = pow(1.0 - max(dot(N, V), 0.0), 2.2);
    vec3 R = reflect(-V, N);
    float env = smoothstep(0.55, 1.0, fbm3(R*1.6 + vec3(0.0, t*0.15, 0.0)));
    vec3 base = vec3(0.012, 0.012, 0.016);
    vec3 col = base + vec3(0.75, 0.78, 0.85) * env * (0.25 + fr*0.9);
    col += vec3(1.0, 0.0, 0.2) * pow(fr, 3.0) * 1.4;
    col += vec3(1.0) * pow(max(dot(R, normalize(vec3(-0.4,0.8,0.5))), 0.0), 60.0) * 1.5;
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
      return { tex, video: v, live: 1 };
    }
    return { tex: placeholder(strip(w.title || w.name), i + 1), video: null, live: 0 };
  });

  /* ---------- scene ---------- */
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x030305);
  scene.fog = new THREE.FogExp2(0x030305, 0.022);
  const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.1, 400);
  camera.position.set(0, 3, 26);

  /* ---------- waving particle field (mouse-reactive) ---------- */
  const GX = 260, GZ = 140;
  const fieldPos = new Float32Array(GX * GZ * 3);
  for (let i = 0; i < GX; i++)
    for (let j = 0; j < GZ; j++) {
      const k = (i * GZ + j) * 3;
      fieldPos[k] = (i / (GX - 1) - 0.5) * 140;
      fieldPos[k + 1] = 0;
      fieldPos[k + 2] = -70 + (j / (GZ - 1)) * 90;
    }
  const fieldGeo = new THREE.BufferGeometry();
  fieldGeo.setAttribute("position", new THREE.BufferAttribute(fieldPos, 3));
  const fieldU = { uTime: { value: 0 }, uMouse: { value: new THREE.Vector3(0, 0, -999) } };
  const field = new THREE.Points(
    fieldGeo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: fieldU,
      vertexShader: `uniform float uTime; uniform vec3 uMouse; varying float vA; varying float vH;
        void main(){
          vec3 p = position;
          float w = sin(p.x*0.12 + uTime*0.9)*0.9 + sin(p.z*0.16 - uTime*0.7)*0.7 + sin((p.x+p.z)*0.07 + uTime*0.5)*1.2;
          float d = length(p.xz - uMouse.xz);
          float rip = exp(-d*0.12) * sin(d*0.9 - uTime*6.0) * 1.6;   // ripple under the cursor
          p.y = w + rip;
          vH = (p.y + 3.0) / 6.0;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (1.4 + vH*1.6) * (120.0 / -mv.z);
          vA = smoothstep(130.0, 20.0, -mv.z) * (0.35 + vH*0.65) * (1.0 + exp(-d*0.15)*1.5);
        }`,
      fragmentShader: `varying float vA; varying float vH;
        void main(){
          vec2 c = gl_PointCoord - 0.5; float r = length(c);
          float a = smoothstep(0.5, 0.0, r) * vA;
          vec3 col = mix(vec3(0.55,0.58,0.7), vec3(1.0,0.25,0.4), smoothstep(0.75, 1.1, vH));
          gl_FragColor = vec4(col * a, a);
        }`,
    })
  );
  field.position.y = -7;
  field.frustumCulled = false;
  scene.add(field);
  const moteGeo = new THREE.BufferGeometry();
  const mp = new Float32Array(500 * 3);
  for (let i = 0; i < 500; i++) mp.set([(Math.random() - 0.5) * 90, Math.random() * 30 - 6, -50 + Math.random() * 70], i * 3);
  moteGeo.setAttribute("position", new THREE.BufferAttribute(mp, 3));
  const motes = new THREE.Points(moteGeo, new THREE.PointsMaterial({ color: 0x9aa3c0, size: 0.06, transparent: true, opacity: 0.5, depthWrite: false }));
  scene.add(motes);

  /* ---------- the nanotech liquid → screen ---------- */
  const W = 16, H = 9;
  const U = {
    uTime: { value: 0 }, uMorph: { value: 0 }, uSplit: { value: 0 }, uTex: { value: media[0].tex },
    uStatic: { value: 1 - media[0].live }, uMouse: { value: new THREE.Vector2() }, uAspect: { value: W / H },
  };
  const liquid = new THREE.Mesh(
    new THREE.PlaneGeometry(W, H, 140, 80),
    new THREE.ShaderMaterial({
      uniforms: U,
      transparent: true,
      side: THREE.DoubleSide,
      vertexShader: `uniform float uTime; uniform float uMorph; uniform float uSplit; uniform vec2 uMouse;
        varying vec2 vUv; varying vec3 vW; varying float vEdge; ${NOISE}
        void main(){
          vUv = uv;
          // liquid blob: wrap the sheet onto a sphere, then let it churn
          float th = uv.x * 6.28318 + 1.5708, ph = uv.y * 3.14159;
          vec3 sph = vec3(sin(ph)*cos(th), -cos(ph), sin(ph)*sin(th)) * 3.2;
          float n = fbm3(sph*0.45 + vec3(0.0, uTime*0.35, uTime*0.2));
          sph *= 0.82 + n*0.42;
          // screen: flat sheet with a faint liquid ripple that dies as it settles
          vec3 scr = vec3(position.xy, 0.0);
          float e = max(abs(uv.x-0.5)*2.0, abs(uv.y-0.5)*2.0);
          vEdge = e;
          scr.z += (sin(position.x*0.9 + uTime*2.2) + sin(position.y*1.3 - uTime*1.7)) * 0.05 * (1.0 - uMorph*0.85) * (0.3 + e);
          scr.z += uMouse.x * position.x * 0.03 + uMouse.y * position.y * 0.03;
          // the edges solidify last, so the screen "grows" out of the liquid
          float mEdge = smoothstep(0.0, 1.0, clamp(uMorph*1.35 - e*0.35, 0.0, 1.0));
          vec3 p = mix(sph, scr, mEdge);
          // nanotech split: the sheet breaks into cells that drift apart and reassemble
          vec2 cell = floor(uv * vec2(18.0, 10.0));
          float r = fract(sin(dot(cell, vec2(12.9898,78.233)))*43758.5453);
          vec3 dir = normalize(vec3(cell.x-9.0, cell.y-5.0, (r-0.5)*12.0) + 0.001);
          p += dir * uSplit * (1.5 + r*5.0) + vec3(0.0, sin(uTime*3.0 + r*20.0)*0.4*uSplit, 0.0);
          vec4 w4 = modelMatrix * vec4(p, 1.0);
          vW = w4.xyz;
          gl_Position = projectionMatrix * viewMatrix * w4;
        }`,
      fragmentShader: `uniform float uTime; uniform float uMorph; uniform float uSplit; uniform sampler2D uTex; uniform float uStatic; uniform float uAspect;
        varying vec2 vUv; varying vec3 vW; varying float vEdge; ${NOISE} ${LIQUID_FS}
        float rbox(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q,0.0)) + min(max(q.x,q.y),0.0) - r; }
        void main(){
          vec3 N = normalize(cross(dFdx(vW), dFdy(vW)));
          vec3 V = normalize(cameraPosition - vW);
          if (dot(N, V) < 0.0) N = -N;
          vec3 liq = liquidColor(N, V, vW, uTime);
          vec3 tex = texture2D(uTex, vUv).rgb;
          float nn = fract(sin(dot(floor(vUv*vec2(400.0,225.0)) + floor(uTime*24.0), vec2(12.9898,78.233)))*43758.5453);
          tex = mix(tex, tex*0.85 + vec3(nn)*0.08, uStatic*0.5);
          // the picture fades in from the centre outward once the sheet is flat
          float show = smoothstep(0.78, 1.0, uMorph) * smoothstep(1.0, 0.55, vEdge + (1.0-uMorph)*3.0);
          float rim = smoothstep(0.86, 1.0, vEdge) * smoothstep(0.7, 1.0, uMorph);
          vec3 col = mix(liq, tex * 1.12, show * (1.0 - rim*0.85));
          col += vec3(1.0,0.0,0.2) * rim * 0.35 * (0.6 + 0.4*sin(uTime*3.0));
          vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
          float a = mix(1.0, 1.0 - smoothstep(-0.004, 0.004, rbox(p, vec2(uAspect*0.5, 0.5), 0.05)), smoothstep(0.9, 1.0, uMorph));
          gl_FragColor = vec4(col, a);
        }`,
    })
  );
  liquid.material.toneMapped = false;
  liquid.frustumCulled = false;
  liquid.position.set(0, 5, 0);
  scene.add(liquid);

  // satellite droplets that peel off while it divides
  const dropMat = new THREE.ShaderMaterial({
    uniforms: { uTime: U.uTime },
    vertexShader: `varying vec3 vW; varying vec3 vN; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `uniform float uTime; varying vec3 vW; varying vec3 vN; ${NOISE} ${LIQUID_FS}
      void main(){ vec3 V = normalize(cameraPosition - vW); gl_FragColor = vec4(liquidColor(normalize(vN), V, vW, uTime), 1.0); }`,
  });
  dropMat.toneMapped = false;
  const drops = Array.from({ length: 16 }, (_, i) => {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.35 + Math.random() * 0.45, 3), dropMat);
    m.userData = { a: (i / 16) * Math.PI * 2, r: 6 + Math.random() * 4, y: (Math.random() - 0.5) * 6, sp: 0.6 + Math.random() * 0.8 };
    m.visible = false;
    scene.add(m);
    return m;
  });

  // play button
  const playG = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.0, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
  const tri = new THREE.Shape([new THREE.Vector2(-0.3, -0.45), new THREE.Vector2(0.5, 0), new THREE.Vector2(-0.3, 0.45)]);
  const triM = new THREE.Mesh(new THREE.ShapeGeometry(tri), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
  triM.position.z = 0.01;
  playG.add(disc, triM);
  playG.position.set(0, 5, 0.25);
  scene.add(playG);

  /* ---------- DOM ---------- */
  const el = document.getElementById("works");
  const track = document.getElementById("w-track");
  works.forEach((w, i) => {
    const b = document.createElement("button");
    b.className = "w-tick";
    b.onclick = () => go(i);
    track.appendChild(b);
  });
  const st = { open: false, cur: 0, next: 0, phase: "idle", t: 0, intro: 0, morph: 0, split: 0 };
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
    document.getElementById("w-label").textContent = `${st.cur + 1}. ${strip(w.title).toUpperCase()}`;
    [...track.querySelectorAll(".w-tick")].forEach((b, i) => b.classList.toggle("active", i === st.cur));
    el.classList.remove("swap");
    void el.offsetWidth;
    el.classList.add("swap");
  }
  function setMedia(i) {
    U.uTex.value = media[i].tex;
    U.uStatic.value = 1 - media[i].live;
  }
  function open(i = 0) {
    st.open = true;
    st.intro = 0;
    st.cur = Math.max(0, Math.min(works.length - 1, i));
    setMedia(st.cur);
    st.morph = 0; // arrives as liquid, then forms the screen
    st.phase = "form";
    st.t = 0;
    camera.position.set(0, 6, 40);
    el.classList.add("open");
    render();
  }
  function close() {
    st.open = false;
    el.classList.remove("open");
    media.forEach((m) => m.video?.pause());
  }
  function go(i) {
    if (!st.open) return;
    i = (i + works.length) % works.length;
    if (i === st.cur || st.phase === "melt") return;
    media[st.cur].video?.pause();
    st.next = i;
    st.phase = "melt"; // screen → liquid → splits → reforms with the next project
    st.t = 0;
    sound.select();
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
    if (ray.intersectObject(liquid)[0]) togglePlay();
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
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 7);
  const hitP = new THREE.Vector3();

  function update(dt, t) {
    U.uTime.value = t;
    fieldU.uTime.value = t;
    st.t += dt;
    st.intro += dt;
    if (st.phase === "form") {
      const k = Math.max(0, (st.t - 0.6) / 1.6); // float as liquid briefly, then become the screen
      st.morph = Math.min(1, k);
      st.split = Math.max(0, st.split - dt * 2);
      if (k >= 1) {
        st.phase = "idle";
        media[st.cur].video?.play().catch(() => {});
      }
    } else if (st.phase === "melt") {
      const k = st.t / 0.55;
      st.morph = Math.max(0, 1 - k);
      st.split = Math.min(1, k * 1.4);
      if (k >= 1) {
        st.cur = st.next;
        setMedia(st.cur);
        render();
        st.phase = "form";
        st.t = 0.35;
        sound.whoosh(0.7, 0.35);
      }
    } else st.split = Math.max(0, st.split - dt * 2);
    U.uMorph.value = st.morph;
    U.uSplit.value = st.split;
    const spread = Math.max(st.split, (1 - st.morph) * 0.35);
    drops.forEach((d, i) => {
      const u = d.userData;
      const a = u.a + t * u.sp;
      d.visible = spread > 0.02;
      d.position.set(Math.cos(a) * u.r * spread, 5 + u.y * spread + Math.sin(t * 2 + i) * 0.3, Math.sin(a) * u.r * spread * 0.6);
      d.scale.setScalar(0.4 + spread * 0.8);
    });
    mouse.sx += (mouse.x - mouse.sx) * (1 - Math.exp(-4 * dt));
    mouse.sy += (mouse.y - mouse.sy) * (1 - Math.exp(-4 * dt));
    U.uMouse.value.set(mouse.sx, -mouse.sy);
    liquid.rotation.y = mouse.sx * 0.18 + (1 - st.morph) * t * 0.4;
    liquid.rotation.x = mouse.sy * 0.1;
    liquid.position.y = 5 + Math.sin(t * 0.8) * 0.18;
    ndc.set(mouse.sx, -mouse.sy);
    ray.setFromCamera(ndc, camera);
    if (ray.ray.intersectPlane(plane, hitP)) fieldU.uMouse.value.set(hitP.x, 0, hitP.z);
    const playing = media[st.cur].video && !media[st.cur].video.paused;
    const pa = st.morph > 0.97 && !playing ? 1 : 0;
    disc.material.opacity += (pa * 0.18 - disc.material.opacity) * (1 - Math.exp(-6 * dt));
    triM.material.opacity += (pa * 0.85 - triM.material.opacity) * (1 - Math.exp(-6 * dt));
    playG.position.y = liquid.position.y;
    playG.rotation.copy(liquid.rotation);
    motes.rotation.y = t * 0.01;
    const ik = 1 - Math.pow(1 - Math.min(1, st.intro / 2.4), 4);
    const k = 1 - Math.exp(-2.2 * dt);
    camera.position.x += (mouse.sx * 1.6 + Math.sin(t * 0.2) * 0.5 - camera.position.x) * k;
    camera.position.y += (3.4 - mouse.sy * 0.8 + (1 - ik) * 3 - camera.position.y) * k;
    camera.position.z += (44 + (24 - 44) * ik - camera.position.z) * (1 - Math.exp(-4 * dt));
    camera.lookAt(0, 1.8, 0);
  }
  function resize() {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  return { scene, camera, open, close, go, update, resize, isOpen: () => st.open, count: works.length };
}
