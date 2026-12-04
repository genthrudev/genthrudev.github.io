import * as THREE from "three";
import { makeSlime, SLIME_FOOT } from "./slime.js";

/* Friendly NPC slimes on the starting cliff (samsy-style: little creatures with a
   floating "i" marker). Walk up to one and press E — it turns to you, waves and
   talks in a speech tag. Each has a couple of lines it cycles through. */

const CAST = [
  { name: "MOCHI", color: 0x1846c9, glow: 0x3b7bff, eye: 0x9cc4ff, lines: ["Yo! Welcome to GenthruDev's realm.", "Hold SHIFT to sprint — check out that goo trail behind you!"] },
  { name: "PIP", color: 0x138a3e, glow: 0x2bff7a, eye: 0xb6ffd0, lines: ["See that sleepy dragon? Walk up to it and press E to ride.", "While riding, press F to fly anywhere you like."] },
  { name: "YUZU", color: 0xb8860b, glow: 0xffc21a, eye: 0xfff2b0, lines: ["SPACE to jump. Press it again mid-air for a flip!", "Drag the mouse to look around."] },
  { name: "NOX", color: 0x5a1fb0, glow: 0x9b5cff, eye: 0xdcc8ff, lines: ["Every floating island out there is one of Genthru's projects.", "In a hurry? Hit WORKS up top for the theatre."] },
  { name: "KIRI", color: 0x0e7f8c, glow: 0x22e6ff, eye: 0xc0f8ff, lines: ["This whole world runs in your browser — built with three.js.", "Like what you see? CONTACT is on the far island."] },
];

function markerTexture(hex) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const col = "#" + new THREE.Color(hex).getHexString();
  g.fillStyle = col;
  g.beginPath();
  g.arc(64, 64, 50, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "rgba(255,255,255,0.9)";
  g.lineWidth = 6;
  g.stroke();
  g.fillStyle = "#fff";
  g.font = "bold 70px 'Inter Tight', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("i", 64, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createNPCs({ scene, center, heightAt, ok, sound }) {
  const SCALE = 0.8;
  const list = [];
  // scatter them around the spawn on valid, open ground
  let tries = 0;
  while (list.length < CAST.length && tries++ < 800) {
    const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 13;
    const x = center.x + Math.cos(a) * r, z = center.z + Math.sin(a) * r;
    const h = heightAt(x, z);
    if (h === null || h === undefined || !ok(x, z)) continue;
    if (list.some((n) => Math.hypot(n.home.x - x, n.home.z - z) < 4.5)) continue;
    const c = CAST[list.length];
    const s = makeSlime({ color: c.color, glow: c.glow, eye: c.eye, light: false });
    s.group.scale.setScalar(SCALE);
    s.group.position.set(x, h + SLIME_FOOT * SCALE, z);
    scene.add(s.group);
    const marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: markerTexture(c.glow), transparent: true, depthWrite: false, color: new THREE.Color(0.55, 0.55, 0.55) }));
    marker.scale.setScalar(0.45);
    scene.add(marker);
    list.push({ ...c, s, marker, home: new THREE.Vector3(x, h, z), yaw: Math.random() * Math.PI * 2, line: 0, waveT: 0, talkT: 0, wasNear: false, seed: Math.random() * 10 });
  }

  const bubble = document.createElement("div");
  bubble.className = "npc-bubble";
  bubble.innerHTML = "<b></b><p></p>";
  document.body.appendChild(bubble);
  let talking = null;
  const tmp = new THREE.Vector3();

  function near(p) {
    let best = null, bd = 3.2;
    for (const n of list) {
      const d = Math.hypot(p.x - n.home.x, p.z - n.home.z);
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    return best ? { npc: best, name: best.name, d: bd } : null;
  }
  function talk(hit) {
    const n = hit.npc;
    if (talking === n) n.line = (n.line + 1) % n.lines.length;
    talking = n;
    n.talkT = 6;
    n.waveT = 1.2;
    n.s.kick(6);
    bubble.querySelector("b").textContent = n.name;
    bubble.querySelector("p").textContent = n.lines[n.line];
    bubble.classList.add("show");
    sound.boing?.();
  }
  function update(dt, t, player, camera, active) {
    for (const n of list) {
      const d = Math.hypot(player.x - n.home.x, player.z - n.home.z);
      const isNear = active && d < 5;
      if (isNear && !n.wasNear) n.waveT = 1.4; // waves hello when you come close
      n.wasNear = isNear;
      // face the player when near, otherwise idly look around
      const target = isNear ? Math.atan2(player.x - n.home.x, player.z - n.home.z) : n.yaw + Math.sin(t * 0.3 + n.seed) * 0.02;
      let dA = target - n.yaw;
      dA = Math.atan2(Math.sin(dA), Math.cos(dA));
      n.yaw += dA * (1 - Math.exp(-(isNear ? 6 : 0.5) * dt));
      n.s.group.rotation.y = n.yaw;
      n.waveT = Math.max(0, n.waveT - dt);
      n.talkT = Math.max(0, n.talkT - dt);
      n.s.update(t + n.seed, dt, { pose: n.waveT > 0 ? "wave" : isNear ? "watch" : "stand" });
      n.marker.position.set(n.home.x, n.home.y + 1.75 + Math.sin(t * 2 + n.seed) * 0.08, n.home.z);
      n.marker.material.opacity = 1 - Math.min(1, n.talkT * 2) * 0.8;
      n.marker.scale.setScalar(0.45 * (isNear ? 1.15 + Math.sin(t * 6) * 0.05 : 1));
      n.marker.visible = active;
      n.s.group.visible = true;
    }
    if (talking) {
      const d = Math.hypot(player.x - talking.home.x, player.z - talking.home.z);
      if (!active || talking.talkT <= 0 || d > 6) {
        bubble.classList.remove("show");
        talking = null;
      } else {
        tmp.copy(talking.home).setY(talking.home.y + 1.55).project(camera);
        bubble.style.left = `${(tmp.x * 0.5 + 0.5) * innerWidth}px`;
        bubble.style.top = `${(-tmp.y * 0.5 + 0.5) * innerHeight}px`;
      }
    }
  }
  return { near, talk, update, colliders: list.map((n) => ({ x: n.home.x, z: n.home.z, r: 0.55 })) };
}
