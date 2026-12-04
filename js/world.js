import * as THREE from "three";
import { makeIsland, makeGrass, rockTemplate, instancedFrom, treeMaterial, shared, realisticTrees, leafMaterial, leafDepthMaterial } from "./terrain.js";
import * as S from "./structures.js";
import { makeSky, makeCloudSea, makeClouds, SUN, FOG_COLOR } from "./sky.js";
import { getTextures, fbm } from "./textures.js";

const UP = new THREE.Vector3(0, 1, 0);

/* ------------------------------------------------------------------
   One island per stop. Local frame: f = along `dir`, s = sideways.
     pad = landing ledge {f, r}    land = touchdown {f, s, y?}
     screen = project screen       watch = f where the knight stands
   ------------------------------------------------------------------ */
export const LANDMARKS = [
  { key: "cliff", c: [0, 0, 80], R: 46, amp: 2.4, flat: 0.0, focus: [0, 4, 80], hover: [0, 16, 20],
    dir: [0, -1], land: { f: 27, s: 0 }, faceOut: true, spawnF: 4 },
  { key: "keep", c: [85, 2, -125], R: 25, focus: [85, 12, -125], hover: [56, 22, -96],
    dir: [0, 1], pad: { f: 23, r: 9.5 }, land: { f: 25, s: 8 },
    screen: { f: 15, w: 9, h: 5.06, bottom: 1.8, frame: true }, watch: 19.5 },
  { key: "theatre", c: [-25, -4, -215], R: 23, focus: [-27, 3, -215], hover: [6, 12, -192],
    dir: [1, 0], pad: { f: 21, r: 9.5 }, land: { f: 23, s: 8 },
    screen: { f: -4.9, w: 13, h: 7.3, bottom: 3.2, frame: false }, watch: 5, camUp: -1, camDist: 8, camSide: 0 },
  { key: "dungeon", c: [80, -8, -305], R: 24, focus: [77, -3, -305], hover: [49, 4, -285],
    dir: [-1, 0], pad: { f: 23, r: 9.5 }, land: { f: 25, s: 8 },
    screen: { f: 15.5, w: 9, h: 5.06, bottom: 1.8, frame: true }, watch: 19.5 },
  { key: "forge", c: [5, 4, -395], R: 21, focus: [5, 9, -395], hover: [36, 16, -372],
    dir: [1, 0], pad: { f: 20, r: 9.5 }, land: { f: 22, s: 8 },
    screen: { f: 11.5, w: 9, h: 5.06, bottom: 1.8, frame: true }, watch: 15.5 },
  { key: "camp", c: [-80, -1, -480], R: 23, focus: [-80, 2, -480], hover: [-48, 12, -456],
    dir: [0.82, 0.57], pad: { f: 20, r: 6.5 }, land: { f: 21, s: 0 } },
  { key: "roost", c: [5, 8, -575], R: 17, focus: [5, 42, -575], hover: [32, 48, -552],
    dir: [0.78, 0.62], land: { f: 0, s: 0, y: 33.6 } },
];
export const GATE = { c: [0, -7, -28], R: 15 };

export function buildWorld(renderer, scene, pathSamples) {
  const M = S.materials();
  const T = getTextures();
  const islandMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, normalMap: T.rock, normalScale: new THREE.Vector2(0.7, 0.7) });

  makeSky(renderer, scene);
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.0014);
  const seaU = makeCloudSea(scene);

  scene.add(new THREE.HemisphereLight(0x5a6cb8, 0x120c18, 0.55));
  const sun = new THREE.DirectionalLight(0xa9bfff, 1.6); // moonlight
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 320 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  scene.add(sun, sun.target);

  const islands = [];
  const grassPts = [];
  const trees = { pine: [], oak: [], blossom: [] };
  const rocks = [];
  const colliders = []; // {x, z, r} — solid things the slime bumps into on foot
  const solids = []; // islands for flight collision {x, z, r, cy, depth, heightAt}
  const treeCols = []; // {x, z, y, h, r}
  const LM = LANDMARKS.map((l) => ({ ...l, focusV: new THREE.Vector3(...l.focus), hoverV: new THREE.Vector3(...l.hover) }));

  function scatter(isl, { grass = 0.8, nTrees = 6, nRocks = 6, exclude = () => false }) {
    const { cx, cz, R } = isl;
    const area = Math.PI * R * R * 0.7;
    const nGrass = Math.min(16000, Math.floor(area * grass));
    let made = 0;
    for (let k = 0; k < nGrass * 1.6 && made < nGrass; k++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (exclude(x, z) || isl.tAt(x, z) > 0.9) continue;
      const y = isl.heightAt(x, z);
      if (y === null) continue;
      grassPts.push({ x, y, z });
      made++;
    }
    const placed = [];
    for (let k = 0; k < nTrees * 8 && placed.length < nTrees; k++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R * 0.85;
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (exclude(x, z) || isl.tAt(x, z) > 0.8 || placed.some((p) => Math.hypot(p.x - x, p.z - z) < 4.5)) continue;
      const y = isl.heightAt(x, z);
      if (y === null) continue;
      placed.push({ x, z });
      const roll = Math.random();
      const kind = roll < 0.55 ? "pine" : roll < 0.85 ? "oak" : "blossom";
      const ts = 0.8 + Math.random() * 0.6;
      trees[kind].push({ x, y: y - 0.2, z, s: ts, ry: Math.random() * Math.PI * 2 });
      treeCols.push({ x, z, y, h: (kind === "pine" ? 9 : 7) * ts, r: (kind === "pine" ? 2.2 : 2.8) * ts });
      colliders.push({ x, z, r: 0.55 * ts });
    }
    for (let k = 0; k < nRocks; k++) {
      const a = Math.random() * Math.PI * 2, r = R * (0.3 + Math.random() * 0.62);
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (exclude(x, z)) continue;
      const y = isl.heightAt(x, z);
      if (y === null) continue;
      const s = 0.4 + Math.random() * 1.3;
      rocks.push({ x, y: y - s * 0.2, z, s, sy: s * (0.6 + Math.random() * 0.5) });
      if (s > 0.6) colliders.push({ x, z, r: s * 0.95 });
    }
  }

  /* ---------- landmark islands ---------- */
  LM.forEach((l, i) => {
    const [cx, cy, cz] = l.c;
    const isl = makeIsland({ cx, cy, cz, R: l.R, amp: l.amp ?? 0.8, flat: l.flat ?? 0.6, seed: i * 3 + 1, mat: islandMat, depth: l.R * 1.25 });
    scene.add(isl.mesh);
    l.island = isl;
    solids.push({ x: cx, z: cz, r: l.R, cy, depth: l.R * 1.25, heightAt: isl.heightAt });
    islands.push({ x: cx, z: cz, r: l.R });
    const d = new THREE.Vector3(l.dir[0], 0, l.dir[1]).normalize();
    const s = new THREE.Vector3().crossVectors(d, UP).normalize();
    l.dirV = d;
    l.sideV = s;
    const at = (f, sv) => new THREE.Vector3(cx, 0, cz).addScaledVector(d, f).addScaledVector(s, sv);
    l.at = at;
    const builders = { keep: S.buildNeonCity, theatre: S.buildTheatre, dungeon: S.buildDungeon, forge: S.buildForge, camp: S.buildCamp, roost: S.buildRoost };
    l.structH = { keep: 52, theatre: 18, dungeon: 10, forge: 14, camp: 8, roost: 40 }[l.key] || 0;
    const structR = { keep: 18.5, theatre: 14, dungeon: 13.5, forge: 10.5, camp: 15, roost: 8 }[l.key] || 0;
    l.structR = structR;
    if (builders[l.key]) {
      const grp = builders[l.key]();
      grp.position.set(cx, cy, cz);
      scene.add(grp);
    }
    if (l.land.y !== undefined) l.groundY = cy + l.land.y;
    else if (l.pad) l.groundY = cy + 0.25;
    else {
      const p = at(l.land.f, l.land.s);
      l.groundY = isl.heightAt(p.x, p.z) ?? cy;
    }
    l.landV = at(l.land.f, l.land.s).setY(l.groundY);
    if (l.pad) {
      const pad = S.makePad(l.pad.r);
      const pc = at(l.pad.f, 0);
      pad.position.set(pc.x, cy, pc.z);
      scene.add(pad);
    }
    if (l.screen) {
      const sc = l.screen;
      const base = at(sc.f, 0);
      const rotY = Math.atan2(d.x, d.z);
      if (sc.frame) {
        const fr = l.key === "keep" ? S.makeNeonFrame(sc.w, sc.h, sc.bottom) : S.makeScreenFrame(sc.w, sc.h, sc.bottom);
        fr.position.set(base.x, cy, base.z);
        fr.rotation.y = rotY;
        scene.add(fr);
      }
      l.screenV = { center: base.clone().addScaledVector(d, 0.02).setY(cy + 0.25 + sc.bottom + sc.h / 2), w: sc.w, h: sc.h, rotY };
      l.watchV = at(l.watch, 0).setY(l.groundY);
    }
    let exclude;
    if (l.key === "cliff") {
      l.spawnV = at(l.spawnF, 0);
      l.spawnV.y = isl.heightAt(l.spawnV.x, l.spawnV.z);
      const shrineP = at(13, -11);
      shrineP.y = isl.heightAt(shrineP.x, shrineP.z) ?? cy;
      const shrine = S.buildCliffDecor();
      shrine.position.copy(shrineP);
      shrine.rotation.y = Math.atan2(l.spawnV.x - shrineP.x, l.spawnV.z - shrineP.z) + 0.6;
      scene.add(shrine);
      shrine.updateMatrixWorld(true);
      const sp = new THREE.Vector3();
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.3;
        sp.set(Math.cos(a) * 5.4, 0, Math.sin(a) * 5.4).applyMatrix4(shrine.matrixWorld);
        colliders.push({ x: sp.x, z: sp.z, r: 0.75 });
      }
      for (const sx of [-2, 0, 2]) {
        sp.set(sx, 0, -2.2).applyMatrix4(shrine.matrixWorld);
        colliders.push({ x: sp.x, z: sp.z, r: 0.9 });
      }
      sp.set(3, 0, 2.5).applyMatrix4(shrine.matrixWorld);
      colliders.push({ x: sp.x, z: sp.z, r: 1.4 }); // campfire
      const lan = new THREE.Group();
      scene.add(lan);
      const lp = [];
      for (let f = l.spawnF + 4; f < l.land.f - 4; f += 6)
        for (const sv of [-3.6, 3.6]) {
          const p = at(f, sv);
          p.y = isl.heightAt(p.x, p.z) ?? cy;
          lp.push(p);
        }
      S.lanternPath(lan, lp);
      for (const q of lp) colliders.push({ x: q.x, z: q.z, r: 0.3 });
      exclude = (x, z) => {
        const lx = (x - cx) * d.x + (z - cz) * d.z, ls = (x - cx) * s.x + (z - cz) * s.z;
        if (Math.abs(ls) < 6 && lx > l.spawnF - 6 && lx < l.land.f + 9) return true;
        if (Math.hypot(x - shrineP.x, z - shrineP.z) < 8) return true;
        return Math.hypot(x - l.landV.x, z - l.landV.z) < 10;
      };
      scatter(isl, { grass: 2.4, nTrees: 30, nRocks: 22, exclude });
    } else {
      exclude = (x, z) => {
        if (structR && Math.hypot(x - cx, z - cz) < structR) return true;
        if (l.pad) {
          const pc = at(l.pad.f, 0);
          if (Math.hypot(x - pc.x, z - pc.z) < l.pad.r + 2) return true;
        }
        if (l.screen) {
          const pc = at((l.screen.f + l.watch) / 2, 0);
          if (Math.hypot(x - pc.x, z - pc.z) < 7.5) return true;
        }
        return false;
      };
      scatter(isl, { grass: 1.0, nTrees: 7, nRocks: 8, exclude });
    }
  });

  /* ---------- the Gate monument ---------- */
  const gateIsl = makeIsland({ cx: GATE.c[0], cy: GATE.c[1], cz: GATE.c[2], R: GATE.R, amp: 0.6, flat: 0.7, seed: 77, mat: islandMat });
  scene.add(gateIsl.mesh);
  solids.push({ x: GATE.c[0], z: GATE.c[2], r: GATE.R, cy: GATE.c[1], depth: GATE.R * 1.2, heightAt: gateIsl.heightAt });
  islands.push({ x: GATE.c[0], z: GATE.c[2], r: GATE.R });
  const gateG = S.buildGate();
  gateG.position.set(...GATE.c);
  scene.add(gateG);
  scatter(gateIsl, { grass: 1.0, nTrees: 4, nRocks: 6, exclude: (x) => Math.abs(x - GATE.c[0]) < 17 });
  const gatePoint = new THREE.Vector3(GATE.c[0], GATE.c[1] + 10, GATE.c[2]);

  /* ---------- filler islands (kept clear of the route) ---------- */
  const farFromPath = (x, z, pad) => {
    for (let i = 0; i < pathSamples.length; i += 2) if (Math.hypot(pathSamples[i].x - x, pathSamples[i].z - z) < pad) return false;
    return true;
  };
  const clearOfLandmarks = (x, z, r) => LM.every((l) => Math.hypot(l.c[0] - x, l.c[2] - z) > r + l.R + 18) && Math.hypot(GATE.c[0] - x, GATE.c[2] - z) > r + GATE.R + 12;
  let made = 0;
  for (let i = 0; i < 500 && made < 24; i++) {
    const R = 6 + Math.random() * 9;
    const x = -190 + Math.random() * 400, z = -680 + Math.random() * 800, y = -20 + Math.random() * 46;
    if (!clearOfLandmarks(x, z, R) || !farFromPath(x, z, R + 16)) continue;
    if (islands.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + R + 10)) continue;
    const isl = makeIsland({ cx: x, cy: y, cz: z, R, amp: 1.2, flat: 0.2, seed: 100 + i, mat: islandMat, rings: 20, segs: 64 });
    scene.add(isl.mesh);
    islands.push({ x, z, r: R });
    solids.push({ x, z, r: R, cy: y, depth: R * 1.15, heightAt: isl.heightAt });
    scatter(isl, { grass: 0.6, nTrees: 1 + Math.floor(Math.random() * 4), nRocks: 2 });
    made++;
  }
  made = 0;
  for (let i = 0; i < 500 && made < 28; i++) {
    const R = 1.8 + Math.random() * 2.4;
    const x = -230 + Math.random() * 470, z = -720 + Math.random() * 860, y = -30 + Math.random() * 80;
    if (!clearOfLandmarks(x, z, R) || !farFromPath(x, z, R + 9)) continue;
    const isl = makeIsland({ cx: x, cy: y, cz: z, R, amp: 0.3, flat: 0.2, seed: 300 + i, mat: islandMat, rings: 8, segs: 28, depth: R * 1.6 });
    scene.add(isl.mesh);
    made++;
  }

  /* ---------- stone spires rising from the cloud sea ---------- */
  {
    const tmpl = [];
    for (let k = 0; k < 4; k++) {
      const prof = [];
      for (let i = 0; i <= 14; i++) {
        const y = i / 14;
        prof.push(new THREE.Vector2(Math.max(0.05, (1 - y * 0.75) * (0.8 + Math.sin(i * 1.9 + k) * 0.12)), y));
      }
      const g = new THREE.LatheGeometry(prof, 9);
      const p = g.attributes.position, v = new THREE.Vector3(), cols = [], c = new THREE.Color();
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        const n = fbm(v.x * 2 + k, v.z * 2 + v.y * 3, 3, k) - 0.5;
        v.x *= 1 + n * 0.5;
        v.z *= 1 + n * 0.5;
        p.setXYZ(i, v.x, v.y, v.z);
        const kk = 0.32 + fbm(v.y * 4, v.x, 2, k + 2) * 0.2;
        const moss = v.y > 0.92 ? 0.6 : 0;
        c.setRGB(kk * (1 - moss) + 0.22 * moss, kk * 0.93 * (1 - moss) + 0.34 * moss, kk * 0.86 * (1 - moss) + 0.12 * moss, THREE.SRGBColorSpace);
        cols.push(c.r, c.g, c.b);
      }
      g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
      g.computeVertexNormals();
      tmpl.push({ g, items: [] });
    }
    for (let k = 0; k < 160; k++) {
      const x = -320 + Math.random() * 660, z = -800 + Math.random() * 1000;
      if (LM.some((l) => Math.hypot(l.c[0] - x, l.c[2] - z) < l.R + 14)) continue;
      if (!farFromPath(x, z, 10)) continue;
      const h = 35 + Math.random() * 55, w = 3 + Math.random() * 6;
      tmpl[k % 4].items.push({ x, y: -80, z, sx: w, sy: h, sz: w * (0.7 + Math.random() * 0.6) });
    }
    for (const t of tmpl) scene.add(instancedFrom(t.g, t.items, M.rock, { cast: false }));
  }

  /* ---------- vegetation ---------- */
  const TT = realisticTrees();
  const tmat = treeMaterial();
  for (const k of ["pine", "oak", "blossom"]) {
    scene.add(instancedFrom(TT[k].wood, trees[k], tmat));
    const leaves = instancedFrom(TT[k].leaf, trees[k], leafMaterial(TT[k].tex));
    leaves.customDepthMaterial = leafDepthMaterial(TT[k].tex);
    scene.add(leaves);
  }
  scene.add(instancedFrom(rockTemplate(), rocks, M.rock));
  scene.add(makeGrass(grassPts));

  const clouds = makeClouds(scene);

  /* ---------- embers + smoke ---------- */
  const EN = 320;
  const ePos = new Float32Array(EN * 3);
  const eData = [];
  const fireEm = S.emitters.filter((e) => e.kind === "ember");
  const smokeEm = S.emitters.filter((e) => e.kind === "smoke");
  for (let i = 0; i < EN; i++) eData.push({ life: Math.random() * 2, v: new THREE.Vector3(), e: fireEm[i % Math.max(1, fireEm.length)] });
  const eGeo = new THREE.BufferGeometry();
  eGeo.setAttribute("position", new THREE.BufferAttribute(ePos, 3));
  const embers = new THREE.Points(eGeo, new THREE.PointsMaterial({ map: T.dot, color: new THREE.Color(1.0, 0.55, 0.15).multiplyScalar(3), size: 0.22, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  embers.frustumCulled = false;
  scene.add(embers);
  const smoke = [];
  for (let i = 0; i < 36 && smokeEm.length; i++) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.cloud, color: 0x6f665c, transparent: true, depthWrite: false, opacity: 0 }));
    sp.userData = { life: Math.random() * 4, e: smokeEm[i % smokeEm.length] };
    scene.add(sp);
    smoke.push(sp);
  }
  const wp = new THREE.Vector3();

  function update(t, dt, camera) {
    shared.time.value = t;
    S.updateFX(camera, t);
    seaU.uCam.value.copy(camera.position);
    clouds.userData.moon.position.copy(camera.position).addScaledVector(SUN, 9000);
    for (let i = 0; i < EN; i++) {
      const d = eData[i];
      if (!d.e) break;
      d.life -= dt;
      if (d.life <= 0) {
        d.e.obj.getWorldPosition(wp).add(d.e.off);
        ePos[i * 3] = wp.x + (Math.random() - 0.5) * d.e.spread;
        ePos[i * 3 + 1] = wp.y;
        ePos[i * 3 + 2] = wp.z + (Math.random() - 0.5) * d.e.spread;
        d.v.set((Math.random() - 0.5) * 0.8, 1.6 + Math.random() * 2.4, (Math.random() - 0.5) * 0.8);
        d.life = 1 + Math.random() * 2;
      } else {
        ePos[i * 3] += (d.v.x + Math.sin(t * 2 + i) * 0.4) * dt;
        ePos[i * 3 + 1] += d.v.y * dt;
        ePos[i * 3 + 2] += d.v.z * dt;
      }
    }
    eGeo.attributes.position.needsUpdate = true;
    for (const sp of smoke) {
      const u = sp.userData;
      u.life += dt;
      if (u.life > 4) {
        u.life = 0;
        u.e.obj.getWorldPosition(wp).add(u.e.off);
        sp.position.copy(wp);
      }
      const k = u.life / 4;
      sp.position.y += dt * 1.4;
      sp.position.x += dt * 0.6;
      const s = 1 + k * 5;
      sp.scale.set(s, s, 1);
      sp.material.opacity = Math.sin(k * Math.PI) * 0.35;
    }
  }

  function setShadowFocus(p) {
    sun.position.copy(p).addScaledVector(SUN, 140);
    sun.target.position.copy(p);
    sun.target.updateMatrixWorld();
  }

  return { landmarks: LM, islands, gatePoint, update, setShadowFocus, colliders, solids, treeCols };
}
