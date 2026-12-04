import * as THREE from "three";
import { makeSlime } from "./slime.js";

/* WORKS — a sudden cut from the medieval night sky into a dark neon "cyber" space.
   Its own scene: a giant glitch screen surrounded by floating holographic panels,
   a reflective floor and your mini-me watching. Prev / next with glitch transitions. */

const strip = (s) => s.replace(/<[^>]+>.*?<\/[^>]+>/g, "").replace(/<[^>]+>/g, "").trim();
const COLS = ["#ff2d55", "#3fe8ff", "#ff3fae", "#b48bff", "#ffd25a", "#ffffff"];
const KANA = ["ゲーム開発", "ネオン", "ドラゴン", "システム", "ワールド", "サイバー", "オンライン", "データ", "プレイ", "コード"];
const WORDS = ["GENTHRU", "WORKS", "LUAU", "ONLINE", "DEV//01", "GATEBOUND", "SYSTEMS", "PLAY", "RENDER", "NIGHT CITY", "v3.0", "SIGNAL"];

function panelTexture(kind, color) {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 320;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(4,5,10,0.6)";
  g.fillRect(0, 0, 512, 320);
  g.strokeStyle = color;
  g.fillStyle = color;
  g.shadowColor = color;
  g.shadowBlur = 16;
  g.lineWidth = 4;
  g.strokeRect(10, 10, 492, 300);
  g.textBaseline = "middle";
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  if (kind === 0) {
    g.font = "bold 92px 'Meiryo', 'Segoe UI', sans-serif";
    g.textAlign = "center";
    g.fillText(pick(KANA), 256, 140);
    g.font = "28px Consolas, monospace";
    g.fillText(pick(WORDS) + " // " + Math.floor(Math.random() * 999), 256, 250);
  } else if (kind === 1) {
    for (let i = 0; i < 9; i++) {
      const w = 60 + Math.random() * 380;
      g.globalAlpha = 0.4 + Math.random() * 0.6;
      g.fillRect(40, 40 + i * 28, w, 14);
    }
    g.globalAlpha = 1;
    g.font = "24px Consolas, monospace";
    g.fillText("LOAD " + Math.floor(Math.random() * 100) + "%", 40, 296);
  } else if (kind === 2) {
    for (let x = 40; x < 470; x += 6 + Math.random() * 10) g.fillRect(x, 50, 2 + Math.random() * 6, 170);
    g.font = "bold 40px Consolas, monospace";
    g.textAlign = "center";
    g.fillText(pick(WORDS), 256, 270);
  } else if (kind === 3) {
    g.beginPath();
    g.arc(256, 160, 110, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(256, 160, 70, 0.4, 5.2);
    g.stroke();
    g.beginPath();
    g.moveTo(256, 30);
    g.lineTo(256, 290);
    g.moveTo(126, 160);
    g.lineTo(386, 160);
    g.stroke();
  } else {
    g.save();
    g.beginPath();
    g.rect(10, 10, 492, 300);
    g.clip();
    for (let x = -320; x < 600; x += 60) {
      g.beginPath();
      g.moveTo(x, 320);
      g.lineTo(x + 30, 320);
      g.lineTo(x + 350, 0);
      g.lineTo(x + 320, 0);
      g.fill();
    }
    g.restore();
    g.fillStyle = "#05060c";
    g.fillRect(120, 110, 272, 100);
    g.fillStyle = color;
    g.font = "bold 54px 'Segoe UI', sans-serif";
    g.textAlign = "center";
    g.fillText(pick(WORDS), 256, 162);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function placeholder(title, idx) {
  const c = document.createElement("canvas");
  c.width = 1280;
  c.height = 720;
  const g = c.getContext("2d");
  const grd = g.createLinearGradient(0, 0, 1280, 720);
  grd.addColorStop(0, "#14060c");
  grd.addColorStop(1, "#05060c");
  g.fillStyle = grd;
  g.fillRect(0, 0, 1280, 720);
  g.strokeStyle = "rgba(255,45,85,0.7)";
  g.lineWidth = 3;
  for (let i = 0; i < 12; i++) g.strokeRect(40 + i * 2, 40 + i * 2, 1200 - i * 4, 640 - i * 4), (g.globalAlpha = 0.6 - i * 0.05);
  g.globalAlpha = 1;
  g.fillStyle = "#ff2d55";
  g.font = "28px Consolas, monospace";
  g.textAlign = "left";
  g.fillText(`WORK_${String(idx).padStart(2, "0")}.MP4`, 80, 100);
  g.textAlign = "right";
  g.fillText("● NO SIGNAL", 1200, 100);
  g.textAlign = "center";
  g.fillStyle = "#ffffff";
  g.font = "bold 96px 'Segoe UI', sans-serif";
  g.fillText(title.toUpperCase(), 640, 380);
  g.fillStyle = "#ff2d55";
  g.font = "30px Consolas, monospace";
  g.fillText("FOOTAGE INCOMING — ADD A VIDEO IN js/content.js", 640, 450);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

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
  scene.background = new THREE.Color(0x030409);
  scene.fog = new THREE.FogExp2(0x05060d, 0.028);
  const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 400);
  camera.position.set(0, 4.2, 17);
  scene.add(new THREE.AmbientLight(0x404060, 0.6));
  const pinkL = new THREE.PointLight(0xff2d55, 60, 40, 2);
  pinkL.position.set(-8, 6, 6);
  const cyanL = new THREE.PointLight(0x3fe8ff, 50, 40, 2);
  cyanL.position.set(9, 8, 4);
  scene.add(pinkL, cyanL);

  // ---------- carousel of screens (one per work) ----------
  const W = 16, H = 9;
  const screenGeo = new THREE.PlaneGeometry(W, H);
  const screens = media.map((m, i) => {
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: { uTex: { value: m.tex }, uDim: { value: 1 }, uTime: { value: 0 }, uStatic: { value: 1 - m.live }, uAspect: { value: W / H } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform sampler2D uTex; uniform float uDim; uniform float uTime; uniform float uStatic; uniform float uAspect; varying vec2 vUv;
        float rnd(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
        float rbox(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q,0.0)) + min(max(q.x,q.y),0.0) - r; }
        void main(){
          vec3 c = texture2D(uTex, vUv).rgb;
          float n = rnd(floor(vUv*vec2(420.0,240.0)) + floor(uTime*24.0));
          c = mix(c, c*0.85 + vec3(n)*0.1, uStatic*0.5);
          vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
          float d = rbox(p, vec2(uAspect*0.5, 0.5), 0.045);
          float a = 1.0 - smoothstep(-0.003, 0.003, d);
          float vig = smoothstep(0.9, 0.2, length(vUv - 0.5));
          gl_FragColor = vec4(c * uDim * (0.85 + 0.15*vig) * 1.15, a);
        }`,
    });
    mat.toneMapped = false;
    const mesh = new THREE.Mesh(screenGeo, mat);
    mesh.position.set(0, 6, 0);
    scene.add(mesh);
    return { mesh, mat, x: 0, z: 0, ry: 0, s: 1, dim: 1 };
  });
  // play button that sits on the centre screen
  const playG = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.15, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false }));
  const tri = new THREE.Shape([new THREE.Vector2(-0.35, -0.5), new THREE.Vector2(0.55, 0), new THREE.Vector2(-0.35, 0.5)]);
  const triM = new THREE.Mesh(new THREE.ShapeGeometry(tri), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }));
  triM.position.z = 0.01;
  playG.add(disc, triM);
  playG.position.set(0, 8.2, 0.08);
  scene.add(playG);
  // soft glow under the centre screen instead of a hard frame
  const glowM = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.1, 0.25).multiplyScalar(1.6), transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.15, 1.2), glowM);
  glow.position.set(0, 8.2 - H / 2 - 0.25, 0.02);
  glow.scale.y = 0.25;
  scene.add(glow);
  const frameM = glowM;
  const screen = screens[0].mesh;

  // floating holo panels
  const panels = [];
  for (let i = 0; i < 70; i++) {
    const a = -1.9 + Math.random() * 3.8, r = 14 + Math.random() * 30;
    const x = Math.sin(a) * r, z = -Math.cos(a) * r * 0.8 - 2;
    if (Math.abs(x) < 9.5 && z > -6) continue;
    const col = COLS[i % COLS.length];
    const w = 3 + Math.random() * 5;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, w * 0.625),
      new THREE.MeshBasicMaterial({ map: panelTexture(i % 5, col), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, color: new THREE.Color(1.5, 1.5, 1.5), side: THREE.DoubleSide })
    );
    m.position.set(x, 1 + Math.random() * 22, z);
    m.lookAt(0, m.position.y * 0.6, 14);
    m.userData = { base: m.position.y, seed: Math.random() * 10 };
    scene.add(m);
    panels.push(m);
  }
  // vertical neon strips
  for (let i = 0; i < 24; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.06, 6 + Math.random() * 18, 0.06), new THREE.MeshBasicMaterial({ color: new THREE.Color(COLS[i % 4]).multiplyScalar(2), toneMapped: false }));
    const a = -1.6 + Math.random() * 3.2, r = 12 + Math.random() * 30;
    s.position.set(Math.sin(a) * r, s.geometry.parameters.height / 2, -Math.cos(a) * r - 4);
    scene.add(s);
  }
  // reflective floor with a neon grid
  const gc = document.createElement("canvas");
  gc.width = gc.height = 256;
  const gg = gc.getContext("2d");
  gg.fillStyle = "#000";
  gg.fillRect(0, 0, 256, 256);
  gg.strokeStyle = "#ff2d55";
  gg.lineWidth = 2;
  gg.strokeRect(0, 0, 256, 256);
  const gridT = new THREE.CanvasTexture(gc);
  gridT.wrapS = gridT.wrapT = THREE.RepeatWrapping;
  gridT.repeat.set(60, 60);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), new THREE.MeshStandardMaterial({ color: 0x07080d, metalness: 0.9, roughness: 0.22, emissive: 0xffffff, emissiveMap: gridT, emissiveIntensity: 0.35 }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  // dust
  const dustG = new THREE.BufferGeometry();
  const dp = new Float32Array(600 * 3);
  for (let i = 0; i < 600; i++) dp.set([(Math.random() - 0.5) * 60, Math.random() * 25, (Math.random() - 0.5) * 50], i * 3);
  dustG.setAttribute("position", new THREE.BufferAttribute(dp, 3));
  const dust = new THREE.Points(dustG, new THREE.PointsMaterial({ color: 0xff8aa0, size: 0.06, transparent: true, opacity: 0.6, depthWrite: false }));
  scene.add(dust);
  // the slime watching the screen
  const kid = makeSlime();
  kid.group.scale.setScalar(1.5);
  kid.group.position.set(-11, 0.5 * 1.25 * 1.5, 3);
  kid.group.rotation.y = Math.PI;
  scene.add(kid.group);
  const mixer = { update: (dt) => kid.update(performance.now() / 1000, dt, { pose: "watch" }) };

  /* ---------- DOM ---------- */
  const el = document.getElementById("works");
  const track = document.getElementById("w-track");
  works.forEach((w, i) => {
    const b = document.createElement("button");
    b.className = "w-tick";
    b.innerHTML = `<span>${String(i + 1).padStart(2, "0")}</span>`;
    b.onclick = () => go(i);
    track.appendChild(b);
  });
  for (let k = 0; k < 40; k++) {
    const m = document.createElement("i");
    m.className = "w-minor";
    track.appendChild(m);
  }
  const st = { open: false, cur: 0, glitch: 0, switching: false, next: 0, t0: 0, intro: 0 };
  const easeOut = (k) => 1 - Math.pow(1 - Math.min(1, k), 4);
  function render() {
    const w = works[st.cur];
    document.getElementById("w-kicker").textContent = `WORK_${String(st.cur + 1).padStart(2, "0")} / ${String(works.length).padStart(2, "0")} — ${w.name.toUpperCase()}`;
    document.getElementById("w-title").innerHTML = w.title;
    document.getElementById("w-desc").textContent = w.desc;
    document.getElementById("w-tags").innerHTML = w.tags.map((t) => `<span>${t}</span>`).join("");
    document.getElementById("w-details").innerHTML = w.details;
    document.getElementById("w-details").classList.remove("open");
    document.getElementById("w-visit").href = w.visit;
    document.getElementById("w-label").textContent = `${st.cur + 1}. ${strip(w.title).toUpperCase()}`;
    document.getElementById("w-count").textContent = `${String(st.cur + 1).padStart(2, "0")} / ${String(works.length).padStart(2, "0")}`;
    [...track.querySelectorAll(".w-tick")].forEach((b, i) => b.classList.toggle("active", i === st.cur));
    el.classList.remove("swap");
    void el.offsetWidth;
    el.classList.add("swap");
  }
  function open(i = 0) {
    st.open = true;
    st.intro = 0;
    camera.position.set(0, 10, 40);
    st.cur = Math.max(0, Math.min(works.length - 1, i));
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
    if (i === st.cur) return;
    media[st.cur].video?.pause();
    st.cur = i;
    sound.select();
    render();
  }
  function togglePlay() {
    const m = media[st.cur];
    if (m.video) (m.video.paused ? m.video.play() : m.video.pause()).catch?.(() => {});
    else {
      sound.ui("click");
      document.getElementById("w-count").textContent = "NO FOOTAGE YET — ADD A VIDEO IN js/content.js";
    }
  }
  // click the centre screen (or press Enter) to play its video right there
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  document.getElementById("webgl").addEventListener("click", (e) => {
    if (!st.open) return;
    ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(screens.map((s) => s.mesh))[0];
    if (!hit) return;
    const idx = screens.findIndex((s) => s.mesh === hit.object);
    idx === st.cur ? togglePlay() : go(idx);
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
  const mouse = { x: 0, y: 0 };
  addEventListener("pointermove", (e) => {
    mouse.x = (e.clientX / innerWidth) * 2 - 1;
    mouse.y = (e.clientY / innerHeight) * 2 - 1;
  });

  function update(dt, t) {
    const kc = 1 - Math.exp(-7 * dt);
    screens.forEach((sc, i) => {
      let o = i - st.cur;
      if (o > works.length / 2) o -= works.length;
      if (o < -works.length / 2) o += works.length;
      const ao = Math.abs(o);
      sc.x += (o * 13.5 - sc.x) * kc;
      sc.z += (-ao * 5 - sc.z) * kc;
      sc.ry += (-Math.sign(o) * 0.42 - sc.ry) * kc;
      sc.s += ((o === 0 ? 1 : 0.62) - sc.s) * kc;
      sc.dim += ((o === 0 ? 1 : 0.32) - sc.dim) * kc;
      sc.mesh.position.set(sc.x, 8.2 + (1 - sc.s) * -1.2, sc.z);
      sc.mesh.rotation.y = sc.ry;
      sc.mesh.scale.setScalar(sc.s);
      sc.mesh.visible = ao <= 2;
      sc.mat.uniforms.uDim.value = sc.dim;
      sc.mat.uniforms.uTime.value = t;
    });
    const playing = media[st.cur].video && !media[st.cur].video.paused;
    const pa = playing ? 0 : 1;
    disc.material.opacity += (pa * 0.22 - disc.material.opacity) * kc;
    triM.material.opacity += (pa * 0.9 - triM.material.opacity) * kc;
    playG.scale.setScalar(1 + Math.sin(t * 2.4) * 0.04);
    st.intro += dt;
    const ik = easeOut(st.intro / 2.2);
    panels.forEach((p, i) => {
      const u = p.userData;
      const on = Math.min(1, Math.max(0, (st.intro - 0.25 - (i % 20) * 0.045) / 0.35)); // staggered power-on
      p.position.y = u.base + Math.sin(t * 0.4 + u.seed) * 0.4 - (1 - on) * 2;
      const flick = on < 1 ? (Math.random() < 0.5 ? 1 : 0.2) : Math.random() < 0.008 ? 0.15 : 1;
      p.material.opacity = on * flick * (0.75 + 0.25 * Math.sin(t * 2.3 + u.seed));
    });
    glowM.opacity = 0.18 * ik;
    dust.rotation.y = t * 0.02;
    // cinematic dolly-in, then a slow drift that follows the mouse with inertia
    const tx = mouse.x * 2.2 + Math.sin(t * 0.25) * 0.6;
    const ty = 6 - mouse.y * 1.0 + Math.sin(t * 0.33) * 0.25;
    const tz = 40 + (17 - 40) * ik;
    const k = 1 - Math.exp(-2.4 * dt);
    camera.position.x += (tx - camera.position.x) * k;
    camera.position.y += (ty + (1 - ik) * 6 - camera.position.y) * k;
    camera.position.z += (tz - camera.position.z) * (1 - Math.exp(-5 * dt));
    camera.lookAt(0, 6.4, 0);
    camera.rotation.z = Math.sin(t * 0.2) * 0.008;
    mixer?.update(dt);
  }
  function resize() {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
  }
  return { scene, camera, open, close, go, update, resize, isOpen: () => st.open, count: works.length };
}
