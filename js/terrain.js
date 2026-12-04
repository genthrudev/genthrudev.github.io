import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { noise, fbm } from "./textures.js";

const sm = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const C = new THREE.Color();
const srgb = (r, g, b) => C.setRGB(r, g, b, THREE.SRGBColorSpace);
export const shared = { time: { value: 0 } };

/* =========================================================
   Floating island: grassy top + jagged rocky underside
   ========================================================= */
export function makeIsland(o) {
  const { cx, cy, cz, R, amp = 1.2, depth = R * 1.15, flat = 0.5, seed = 1, rings = 34, segs = 112, mat } = o;
  const rad = (th) =>
    1 + (noise(Math.cos(th) * 1.6 + seed * 7.1, Math.sin(th) * 1.6 + seed * 3.3, seed) - 0.5) * 0.3 +
    (noise(Math.cos(th) * 5 + seed, Math.sin(th) * 5, seed + 9) - 0.5) * 0.08;
  const topH = (lx, lz, t) => {
    const n = fbm(lx * 0.045 + seed * 13, lz * 0.045, 4, seed) - 0.5;
    const hill = n * 2 * amp * sm(flat * 0.8, flat + 0.25, t);
    const rim = sm(0.84, 1.0, t);
    return hill - rim * rim * 3.2;
  };

  const pos = [], col = [], uv = [];
  const ring = segs + 1;
  // top
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    for (let i = 0; i <= segs; i++) {
      const th = (i / segs) * Math.PI * 2;
      const r = R * rad(th) * t;
      const lx = Math.cos(th) * r, lz = Math.sin(th) * r;
      const y = topH(lx, lz, t);
      pos.push(lx, y, lz);
      uv.push(lx / 5, lz / 5);
      const g = fbm(lx * 0.07 + 40, lz * 0.07, 3, seed);
      const dry = sm(0.55, 0.75, fbm(lx * 0.03, lz * 0.03 + 9, 2, seed + 4));
      let rC = 0.26 + g * 0.12 + dry * 0.18, gC = 0.42 + g * 0.16 + dry * 0.08, bC = 0.13 + g * 0.05;
      const dirt = sm(0.86, 0.97, t);
      rC = rC * (1 - dirt) + 0.42 * dirt;
      gC = gC * (1 - dirt) + 0.33 * dirt;
      bC = bC * (1 - dirt) + 0.24 * dirt;
      srgb(rC, gC, bC);
      col.push(C.r, C.g, C.b);
    }
  }
  // underside
  const rimY = [];
  for (let i = 0; i <= segs; i++) {
    const th = (i / segs) * Math.PI * 2, r = R * rad(th);
    rimY.push(topH(Math.cos(th) * r, Math.sin(th) * r, 1));
  }
  const avgRim = rimY.reduce((a, b) => a + b, 0) / rimY.length;
  for (let j = 0; j <= rings; j++) {
    const t = 1 - j / rings, k = 1 - t;
    for (let i = 0; i <= segs; i++) {
      const th = (i / segs) * Math.PI * 2;
      const dn = fbm(Math.cos(th) * 2 + seed, Math.sin(th) * 2 + k * 3, 3, seed + 5);
      const dv = dn * (1 - k * k * k) + 0.5 * k * k * k;
      const ry = rimY[i] * (1 - k) + avgRim * k;
      const y = ry - depth * Math.pow(k, 0.55) * (0.7 + 0.6 * dv) - k * 1.5;
      const jag = 1 + (noise(th * 9 + seed, y * 0.25, seed + 2) - 0.5) * 0.28 * Math.min(1, k * 3);
      const r = R * rad(th) * t * jag;
      pos.push(Math.cos(th) * r, y, Math.sin(th) * r);
      uv.push((th * R) / 5, y / 5);
      const band = noise(y * 0.35 + seed, th * 2, seed + 3);
      const dark = 1 - 0.4 * k;
      const moss = sm(0.12, 0.0, k) * 0.5;
      srgb((0.42 + band * 0.16) * dark * (1 - moss) + 0.25 * moss, (0.36 + band * 0.13) * dark * (1 - moss) + 0.36 * moss, (0.3 + band * 0.1) * dark * (1 - moss) + 0.14 * moss);
      col.push(C.r, C.g, C.b);
    }
  }
  const idx = [];
  for (const base of [0, (rings + 1) * ring])
    for (let j = 0; j < rings; j++)
      for (let i = 0; i < segs; i++) {
        const a = base + j * ring + i, b = a + 1, c = a + ring, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(cx, cy, cz);
  mesh.castShadow = mesh.receiveShadow = true;

  const heightAt = (wx, wz) => {
    const lx = wx - cx, lz = wz - cz;
    const th = Math.atan2(lz, lx);
    const t = Math.hypot(lx, lz) / (R * rad(((th % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)));
    if (t > 0.97) return null;
    return cy + topH(lx, lz, t);
  };
  const tAt = (wx, wz) => {
    const lx = wx - cx, lz = wz - cz;
    const th = Math.atan2(lz, lx);
    return Math.hypot(lx, lz) / (R * rad(((th % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)));
  };
  return { mesh, heightAt, tAt, cx, cy, cz, R };
}

/* =========================================================
   Grass (instanced blades with wind)
   ========================================================= */
export function makeGrass(points) {
  const geo = new THREE.BufferGeometry();
  const p = [], uvs = [];
  const segs = 4;
  for (let i = 0; i <= segs; i++) {
    const v = i / segs, w = 0.07 * (1 - v * 0.85);
    p.push(-w, v, 0, w, v, 0);
    uvs.push(0, v, 1, v);
  }
  const ind = [];
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    ind.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  geo.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(ind);
  // normals point up so blades catch the sky light from any angle (no black backfaces)
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(new Array(p.length / 3).fill(0).flatMap(() => [0, 1, 0]), 3));
  const mat = new THREE.MeshLambertMaterial({ color: 0x8fbf4a, side: THREE.DoubleSide });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.time;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime; varying float vH;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec4 wp = instanceMatrix * vec4(0.0,0.0,0.0,1.0);
        float h = position.y;
        float sway = sin(uTime*1.8 + wp.x*0.35 + wp.z*0.27)*0.22 + sin(uTime*3.3 + wp.x*0.9)*0.06;
        transformed.x += sway*h*h;
        transformed.z += sway*0.5*h*h;
        vH = h;`
      );
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vH;")
      .replace("#include <color_fragment>", "#include <color_fragment>\n diffuseColor.rgb *= mix(0.62, 1.3, vH);");
  };
  const im = new THREE.InstancedMesh(geo, mat, points.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3();
  const e = new THREE.Euler();
  const cc = new THREE.Color();
  points.forEach((pt, i) => {
    e.set((Math.random() - 0.5) * 0.3, Math.random() * Math.PI, (Math.random() - 0.5) * 0.3);
    q.setFromEuler(e);
    const h = 0.45 + Math.random() * 0.6;
    m.compose(v.set(pt.x, pt.y - 0.05, pt.z), q, s.set(1, h, 1));
    im.setMatrixAt(i, m);
    cc.setHSL(0.2 + Math.random() * 0.07, 0.42 + Math.random() * 0.18, 0.42 + Math.random() * 0.14);
    im.setColorAt(i, cc);
  });
  im.receiveShadow = true;
  im.frustumCulled = false;
  return im;
}

/* =========================================================
   Trees + rocks (instanced templates)
   ========================================================= */
function colorize(g, r, gg, b, jit = 0.08) {
  g = g.index ? g.toNonIndexed() : g;
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const k = 1 + (Math.random() - 0.5) * jit * 2;
    srgb(r * k, gg * k, b * k);
    arr[i * 3] = C.r;
    arr[i * 3 + 1] = C.g;
    arr[i * 3 + 2] = C.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return g;
}
function displace(g, amt, freq, seed = 0) {
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = noise(v.x * freq + seed, v.y * freq + v.z * freq * 0.7, seed) - 0.5;
    v.multiplyScalar(1 + n * amt);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export function treeTemplates() {
  const pine = (() => {
    const parts = [colorize(new THREE.CylinderGeometry(0.18, 0.3, 3, 7).translate(0, 1.5, 0), 0.32, 0.22, 0.14)];
    for (let i = 0; i < 4; i++) {
      const r = 2.3 - i * 0.48, h = 2.6 - i * 0.3;
      const cone = displace(new THREE.ConeGeometry(r, h, 9, 2), 0.25, 1.3, i).translate(0, 2.4 + i * 1.25, 0);
      parts.push(colorize(cone, 0.14 + i * 0.012, 0.3 + i * 0.02, 0.15, 0.1));
    }
    return mergeGeometries(parts);
  })();
  const oak = (blossom) => {
    const parts = [colorize(new THREE.CylinderGeometry(0.22, 0.38, 3.2, 7).translate(0, 1.6, 0), 0.34, 0.24, 0.15)];
    const col = blossom ? [0.93, 0.62, 0.75] : [0.25, 0.44, 0.16];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const r = 1.3 + Math.random() * 0.5;
      const g = displace(new THREE.IcosahedronGeometry(r, 2), 0.35, 0.9, i * 3).translate(Math.cos(a) * 1.2, 3.8 + Math.random() * 1.0, Math.sin(a) * 1.2);
      parts.push(colorize(g, col[0], col[1], col[2], 0.12));
    }
    parts.push(colorize(displace(new THREE.IcosahedronGeometry(1.7, 2), 0.3, 0.8, 9).translate(0, 4.9, 0), col[0] * 1.08, col[1] * 1.08, col[2], 0.1));
    return mergeGeometries(parts);
  };
  return { pine, oak: oak(false), blossom: oak(true) };
}

export function rockTemplate() {
  const g = displace(new THREE.IcosahedronGeometry(1, 2), 0.55, 1.4, 3);
  g.scale(1, 0.65, 1);
  return colorize(g, 0.46, 0.42, 0.38, 0.12);
}

export function instancedFrom(geo, items, mat, { cast = true } = {}) {
  const im = new THREE.InstancedMesh(geo, mat, Math.max(1, items.length));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), e = new THREE.Euler();
  items.forEach((it, i) => {
    e.set(it.rx || 0, it.ry ?? Math.random() * Math.PI * 2, it.rz || 0);
    q.setFromEuler(e);
    m.compose(v.set(it.x, it.y, it.z), q, s.set(it.sx ?? it.s, it.sy ?? it.s, it.sz ?? it.s));
    im.setMatrixAt(i, m);
  });
  im.count = items.length;
  im.castShadow = cast;
  im.receiveShadow = true;
  im.frustumCulled = false;
  return im;
}

export function treeMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.time;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;").replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      vec4 twp = instanceMatrix * vec4(0.0,0.0,0.0,1.0);
      float bend = max(0.0, position.y - 1.5);
      transformed.x += sin(uTime*1.2 + twp.x*0.2) * 0.03 * bend;
      transformed.z += cos(uTime*1.0 + twp.z*0.2) * 0.02 * bend;`
    );
  };
  return mat;
}

/* =========================================================
   Realistic foliage: bark trunks + alpha-tested leaf cards
   ========================================================= */
function leafTexture(kind) {
  const S = 256;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  const pal = kind === "blossom" ? ["#f6b6cf", "#ee9dbd", "#fbd2e2", "#e486ab"] : kind === "pine" ? ["#1f4a2a", "#2a5c33", "#173c22", "#346b3c"] : ["#3f7a2c", "#4f8d35", "#335f24", "#5c9a3d", "#6aa646"];
  if (kind === "pine") {
    for (let i = 0; i < 260; i++) {
      const x = Math.random() * S, y = Math.random() * S;
      const d = Math.hypot(x - S / 2, y - S / 2) / (S / 2);
      if (d > 0.95) continue;
      g.strokeStyle = pal[(Math.random() * pal.length) | 0];
      g.lineWidth = 2;
      const a = Math.atan2(y - S / 2, x - S / 2) + (Math.random() - 0.5) * 0.6;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + Math.cos(a) * 16, y + Math.sin(a) * 16);
      g.stroke();
    }
  } else {
    const n = kind === "blossom" ? 220 : 170;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * S * 0.44;
      const x = S / 2 + Math.cos(a) * r, y = S / 2 + Math.sin(a) * r;
      const len = kind === "blossom" ? 9 + Math.random() * 5 : 13 + Math.random() * 9;
      g.save();
      g.translate(x, y);
      g.rotate(Math.random() * Math.PI * 2);
      g.fillStyle = pal[(Math.random() * pal.length) | 0];
      g.beginPath();
      g.ellipse(0, 0, len, len * (kind === "blossom" ? 0.75 : 0.45), 0, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = "rgba(0,0,0,0.25)";
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(-len, 0);
      g.lineTo(len, 0);
      g.stroke();
      g.restore();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function cardsGeometry(cards, center) {
  // cards: [{p: Vector3, size, ry, rx}] → merged quads with normals pointing away from the crown centre
  const pos = [], nor = [], uv = [], idx = [];
  const q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), n = new THREE.Vector3();
  cards.forEach((c, k) => {
    e.set(c.rx, c.ry, c.rz || 0);
    q.setFromEuler(e);
    const h = c.size / 2;
    const corners = [[-h, -h], [h, -h], [h, h], [-h, h]];
    corners.forEach(([x, y], j) => {
      v.set(x, y, 0).applyQuaternion(q).add(c.p);
      pos.push(v.x, v.y, v.z);
      n.copy(v).sub(center).normalize();
      nor.push(n.x, n.y * 0.6 + 0.4, n.z);
      uv.push(j === 0 || j === 3 ? 0 : 1, j < 2 ? 0 : 1);
    });
    const b = k * 4;
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function realisticTrees() {
  const out = {};
  const bark = (h, r0, r1, branches) => {
    const parts = [colorize(new THREE.CylinderGeometry(r1, r0, h, 9, 4).translate(0, h / 2, 0), 0.3, 0.21, 0.14, 0.12)];
    for (const [y, a, len, tilt] of branches) {
      const b = new THREE.CylinderGeometry(0.05, 0.12, len, 6).translate(0, len / 2, 0);
      b.rotateZ(tilt);
      b.rotateY(a);
      b.translate(0, y, 0);
      parts.push(colorize(b, 0.3, 0.21, 0.14, 0.1));
    }
    return mergeGeometries(parts);
  };
  // broadleaf crown (oak + blossom)
  const crown = (cy, rx, ry, count, size) => {
    const cards = [];
    const center = new THREE.Vector3(0, cy, 0);
    for (let i = 0; i < count; i++) {
      const u = Math.random(), vv = Math.random();
      const th = u * Math.PI * 2, ph = Math.acos(2 * vv - 1);
      const r = Math.pow(Math.random(), 0.35);
      const p = new THREE.Vector3(Math.sin(ph) * Math.cos(th) * rx * r, Math.cos(ph) * ry * r, Math.sin(ph) * Math.sin(th) * rx * r).add(center);
      cards.push({ p, size: size * (0.75 + Math.random() * 0.5), rx: (Math.random() - 0.5) * 1.6, ry: Math.random() * Math.PI * 2, rz: Math.random() * Math.PI });
    }
    return cardsGeometry(cards, center);
  };
  const oakBr = [[2.4, 0.3, 1.8, 0.9], [2.8, 2.4, 1.6, 0.8], [3.2, 4.4, 1.5, 0.9], [3.6, 1.4, 1.2, 0.5]];
  out.oak = { wood: bark(4.2, 0.36, 0.2, oakBr), leaf: crown(4.6, 2.6, 2.0, 110, 1.6), tex: leafTexture("oak") };
  out.blossom = { wood: bark(3.8, 0.3, 0.17, oakBr), leaf: crown(4.3, 2.4, 1.8, 120, 1.4), tex: leafTexture("blossom") };
  // pine: tiers of drooping needle boughs
  {
    const cards = [];
    const center = new THREE.Vector3(0, 4.5, 0);
    for (let t = 0; t < 7; t++) {
      const y = 1.8 + t * 0.95, rad = 2.5 - t * 0.33;
      const n = 9 - Math.floor(t / 2);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + t * 0.4;
        cards.push({ p: new THREE.Vector3(Math.cos(a) * rad * 0.55, y, Math.sin(a) * rad * 0.55), size: rad * 1.25, rx: -Math.PI / 2 + 0.45, ry: -a + Math.PI / 2, rz: 0 });
      }
    }
    cards.push({ p: new THREE.Vector3(0, 8.6, 0), size: 1.2, rx: 0, ry: 0, rz: 0 });
    cards.push({ p: new THREE.Vector3(0, 8.6, 0), size: 1.2, rx: 0, ry: Math.PI / 2, rz: 0 });
    out.pine = { wood: bark(8.6, 0.32, 0.08, []), leaf: cardsGeometry(cards, center), tex: leafTexture("pine") };
  }
  return out;
}

export function leafMaterial(tex) {
  const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = shared.time;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime;").replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      vec4 twp = instanceMatrix * vec4(0.0,0.0,0.0,1.0);
      float bend = max(0.0, position.y - 1.5);
      transformed.x += sin(uTime*1.6 + twp.x*0.3 + position.y*0.8) * 0.045 * bend;
      transformed.z += cos(uTime*1.3 + twp.z*0.3 + position.x) * 0.035 * bend;
      transformed.y += sin(uTime*2.4 + position.x*3.0 + position.z*2.0) * 0.03;`
    );
  };
  return mat;
}
export function leafDepthMaterial(tex) {
  return new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.45 });
}
