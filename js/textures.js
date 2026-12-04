import * as THREE from "three";

/* =========================================================
   Noise
   ========================================================= */
export function hash(x, y, s = 0) {
  let h = (Math.imul((x | 0) + Math.imul(s | 0, 1013), 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise(x, y, s = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, oct = 4, s = 0) {
  let a = 0.5, f = 1, sum = 0, n = 0;
  for (let i = 0; i < oct; i++) {
    sum += a * noise(x * f, y * f, s + i * 31);
    n += a;
    a *= 0.5;
    f *= 2.03;
  }
  return sum / n;
}
// tileable noise for textures
const md = (a, p) => ((a % p) + p) % p;
function tnoise(x, y, px, py, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(md(xi, px), md(yi, py), s), b = hash(md(xi + 1, px), md(yi, py), s);
  const c = hash(md(xi, px), md(yi + 1, py), s), d = hash(md(xi + 1, px), md(yi + 1, py), s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function tfbm(u, v, px, py, oct = 4, s = 0) {
  let a = 0.5, f = 1, sum = 0, n = 0;
  for (let i = 0; i < oct; i++) {
    sum += a * tnoise(u * f, v * f, px * f, py * f, s + i * 31);
    n += a;
    a *= 0.5;
    f *= 2;
  }
  return sum / n;
}

/* =========================================================
   Canvas helpers
   ========================================================= */
const mk = (s) => {
  const c = document.createElement("canvas");
  c.width = c.height = s;
  return c;
};
function toTex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
  ctx.fill();
}
const rgb = (c, k = 1) => `rgb(${Math.min(255, c[0] * k) | 0},${Math.min(255, c[1] * k) | 0},${Math.min(255, c[2] * k) | 0})`;
const gray = (v) => `rgb(${v | 0},${v | 0},${v | 0})`;

function normalFrom(hc, strength = 3) {
  const S = hc.width;
  const src = hc.getContext("2d").getImageData(0, 0, S, S).data;
  const out = mk(S);
  const ctx = out.getContext("2d");
  const img = ctx.createImageData(S, S);
  const d = img.data;
  const H = (x, y) => src[(md(y, S) * S + md(x, S)) * 4] / 255;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength;
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1);
      const i = (y * S + x) * 4;
      d[i] = (-dx / l) * 127.5 + 127.5;
      d[i + 1] = (dy / l) * 127.5 + 127.5;
      d[i + 2] = (1 / l) * 127.5 + 127.5;
      d[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return toTex(out, false);
}

function grain(ctx, S, amt, P = 8, s = 0) {
  const img = ctx.getImageData(0, 0, S, S);
  const d = img.data;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const n = tfbm((x / S) * P, (y / S) * P, P, P, 4, s) - 0.5;
      const f = 1 + n * amt * 2;
      const i = (y * S + x) * 4;
      d[i] *= f;
      d[i + 1] *= f;
      d[i + 2] *= f;
    }
  ctx.putImageData(img, 0, 0);
}

function pair(S, paint, strength = 3) {
  const c = mk(S), h = mk(S);
  paint(c.getContext("2d"), h.getContext("2d"), S);
  return { map: toTex(c), normalMap: normalFrom(h, strength) };
}

/* =========================================================
   Material textures
   ========================================================= */
export function stone({ size = 512, rows = 8, tint = [150, 142, 128], mortar = [64, 58, 52] } = {}) {
  return pair(size, (c, h, S) => {
    c.fillStyle = rgb(mortar);
    c.fillRect(0, 0, S, S);
    h.fillStyle = gray(25);
    h.fillRect(0, 0, S, S);
    const rh = S / rows;
    for (let r = 0; r < rows; r++) {
      let x = -Math.random() * rh * 2;
      const y = r * rh;
      while (x < S) {
        const bw = rh * (1.2 + Math.random() * 1.4);
        const k = 0.75 + Math.random() * 0.4;
        const hv = 150 + Math.random() * 80;
        for (const ox of [0, -S, S]) {
          if (x + ox > S || x + ox + bw < 0) continue;
          c.fillStyle = rgb(tint, k);
          rr(c, x + ox + 2, y + 2, bw - 4, rh - 4, 5);
          h.fillStyle = gray(hv);
          rr(h, x + ox + 3, y + 3, bw - 6, rh - 6, 6);
        }
        x += bw;
      }
    }
    grain(c, S, 0.32, 8, 1);
    grain(h, S, 0.6, 16, 2);
  }, 4);
}

export function roof(tint = [150, 52, 40]) {
  return pair(512, (c, h, S) => {
    const rows = 10, cols = 8, rh = S / rows, tw = S / cols;
    c.fillStyle = rgb(tint, 0.4);
    c.fillRect(0, 0, S, S);
    h.fillStyle = "#000";
    h.fillRect(0, 0, S, S);
    for (let r = -1; r <= rows; r++) {
      const y = r * rh, off = (r % 2) * tw * 0.5;
      for (let k = -1; k <= cols; k++) {
        const x = k * tw + off;
        const kk = 0.8 + Math.random() * 0.35;
        const gc = c.createLinearGradient(0, y, 0, y + rh * 1.3);
        gc.addColorStop(0, rgb(tint, kk * 0.55));
        gc.addColorStop(1, rgb(tint, kk * 1.1));
        const gh = h.createLinearGradient(0, y, 0, y + rh * 1.3);
        gh.addColorStop(0, "#333");
        gh.addColorStop(1, "#fff");
        for (const [ctx, fill] of [[c, gc], [h, gh]]) {
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.moveTo(x + 1, y);
          ctx.lineTo(x + tw - 1, y);
          ctx.lineTo(x + tw - 1, y + rh * 0.85);
          ctx.quadraticCurveTo(x + tw / 2, y + rh * 1.35, x + 1, y + rh * 0.85);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
    grain(c, S, 0.2, 8, 3);
  }, 3);
}

export function wood(tint = [120, 82, 50]) {
  return pair(512, (c, h, S) => {
    const ci = c.createImageData(S, S), hi = h.createImageData(S, S);
    const planks = 5, pw = S / planks;
    const shade = Array.from({ length: planks }, () => 0.8 + Math.random() * 0.35);
    for (let y = 0; y < S; y++)
      for (let x = 0; x < S; x++) {
        const p = Math.floor(x / pw), lx = (x % pw) / pw;
        const g = tfbm((x / S) * 16, (y / S) * 2, 16, 2, 4, p * 7);
        const ring = 0.5 + 0.5 * Math.sin(g * 30);
        const edge = lx < 0.03 || lx > 0.97 ? 0.35 : 1;
        const k = shade[p] * (0.7 + 0.25 * ring + 0.2 * g) * edge;
        const i = (y * S + x) * 4;
        ci.data[i] = tint[0] * k;
        ci.data[i + 1] = tint[1] * k;
        ci.data[i + 2] = tint[2] * k;
        ci.data[i + 3] = 255;
        const hv = (edge < 1 ? 0.1 : 0.55 + ring * 0.25) * 255;
        hi.data[i] = hi.data[i + 1] = hi.data[i + 2] = hv;
        hi.data[i + 3] = 255;
      }
    c.putImageData(ci, 0, 0);
    h.putImageData(hi, 0, 0);
  }, 2.5);
}

export function cobble() {
  return pair(512, (c, h, S) => {
    c.fillStyle = "rgb(58,52,46)";
    c.fillRect(0, 0, S, S);
    h.fillStyle = "#111";
    h.fillRect(0, 0, S, S);
    const n = 9, cs = S / n;
    for (let gy = 0; gy < n; gy++)
      for (let gx = 0; gx < n; gx++) {
        const cx = (gx + 0.5 + (Math.random() - 0.5) * 0.3) * cs;
        const cy = (gy + 0.5 + (Math.random() - 0.5) * 0.3) * cs;
        const rx = cs * (0.4 + Math.random() * 0.08), ry = cs * (0.38 + Math.random() * 0.08);
        const k = 0.75 + Math.random() * 0.4;
        for (const ox of [-S, 0, S])
          for (const oy of [-S, 0, S]) {
            c.fillStyle = rgb([150, 142, 130], k);
            c.beginPath();
            c.ellipse(cx + ox, cy + oy, rx, ry, Math.random(), 0, Math.PI * 2);
            c.fill();
            const g = h.createRadialGradient(cx + ox, cy + oy, 1, cx + ox, cy + oy, rx);
            g.addColorStop(0, "#fff");
            g.addColorStop(1, "#555");
            h.fillStyle = g;
            h.beginPath();
            h.ellipse(cx + ox, cy + oy, rx, ry, 0, 0, Math.PI * 2);
            h.fill();
          }
      }
    grain(c, S, 0.25, 8, 5);
  }, 4);
}

export function scales() {
  return pair(512, (c, h, S) => {
    c.fillStyle = "#777";
    c.fillRect(0, 0, S, S);
    h.fillStyle = "#000";
    h.fillRect(0, 0, S, S);
    const cols = 14, rows = 22, sw = S / cols, sh = S / rows;
    for (let r = -1; r <= rows + 1; r++)
      for (let k = -1; k <= cols; k++) {
        const x = k * sw + (r % 2) * sw * 0.5 + sw / 2, y = r * sh;
        const v = 175 + Math.random() * 60;
        const gc = c.createRadialGradient(x, y - sh * 0.3, 1, x, y, sw * 0.7);
        gc.addColorStop(0, gray(v));
        gc.addColorStop(1, gray(v * 0.55));
        const gh = h.createRadialGradient(x, y - sh * 0.3, 1, x, y, sw * 0.7);
        gh.addColorStop(0, "#fff");
        gh.addColorStop(1, "#222");
        for (const [ctx, fill] of [[c, gc], [h, gh]]) {
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.ellipse(x, y, sw * 0.62, sh * 1.25, 0, 0, Math.PI);
          ctx.fill();
        }
      }
  }, 3.5);
}

export function plaster() {
  return pair(512, (c, h, S) => {
    c.fillStyle = "rgb(214,198,168)";
    c.fillRect(0, 0, S, S);
    h.fillStyle = "#888";
    h.fillRect(0, 0, S, S);
    grain(c, S, 0.25, 16, 9);
    const beam = (x, y, w, hh) => {
      c.fillStyle = "rgb(74,48,30)";
      c.fillRect(x, y, w, hh);
      h.fillStyle = "#ddd";
      h.fillRect(x, y, w, hh);
    };
    beam(0, 0, S, 26);
    beam(0, S - 26, S, 26);
    beam(0, 0, 26, S);
    beam(S / 2 - 13, 0, 26, S);
    c.strokeStyle = "rgb(74,48,30)";
    h.strokeStyle = "#ddd";
    for (const ctx of [c, h]) {
      ctx.lineWidth = 22;
      ctx.beginPath();
      ctx.moveTo(26, S - 26);
      ctx.lineTo(S / 2 - 13, 26);
      ctx.moveTo(S / 2 + 13, 26);
      ctx.lineTo(S, S - 26);
      ctx.stroke();
    }
  }, 2);
}

export function rockDetail() {
  const S = 256;
  const h = mk(S);
  const ctx = h.getContext("2d");
  const img = ctx.createImageData(S, S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const v = tfbm((x / S) * 8, (y / S) * 8, 8, 8, 5, 11);
      const i = (y * S + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v * 255;
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return normalFrom(h, 5);
}

export function banner() {
  const c = mk(256);
  const g = c.getContext("2d");
  g.fillStyle = "#7d1b1b";
  g.fillRect(0, 0, 256, 256);
  grain(g, 256, 0.15, 16, 4);
  g.strokeStyle = "#d9a441";
  g.lineWidth = 12;
  g.strokeRect(10, 10, 236, 236);
  g.fillStyle = "#d9a441";
  g.font = "bold 150px Georgia, serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("G", 128, 136);
  return toTex(c);
}

export function cloudPuff() {
  // volumetric-looking cumulus: fbm density inside a soft lumpy silhouette, lit from the top
  const S = 512;
  const c = mk(S);
  const g = c.getContext("2d");
  const img = g.createImageData(S, S);
  const blobs = Array.from({ length: 7 }, (_, i) => ({ x: 0.3 + Math.random() * 0.4, y: 0.45 + Math.random() * 0.12 - (i % 2) * 0.08, r: 0.14 + Math.random() * 0.12 }));
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const u = x / S, v = y / S;
      let dens = 0;
      for (const b of blobs) dens = Math.max(dens, 1 - Math.hypot((u - b.x) / 1.15, v - b.y) / b.r);
      dens *= Math.min(1, (0.72 - v) * 6); // flat base
      const n = fbm(u * 7, v * 7, 5, 3);
      let a = Math.max(0, Math.min(1, (dens + (n - 0.5) * 0.7) * 1.8));
      a = a * a * (3 - 2 * a);
      const light = 0.55 + (1 - v) * 0.55 + (n - 0.5) * 0.35;
      const i = (y * S + x) * 4;
      img.data[i] = 255 * Math.min(1, light);
      img.data[i + 1] = 255 * Math.min(1, light);
      img.data[i + 2] = 255 * Math.min(1, light * 1.05);
      img.data[i + 3] = a * 235;
    }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function softDot() {
  const c = mk(64);
  const g = c.getContext("2d");
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.3, "rgba(255,255,255,0.5)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function signText(text, sub) {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 384;
  const g = c.getContext("2d");
  g.fillStyle = "#2a2219";
  g.fillRect(0, 0, 1024, 384);
  g.fillStyle = "#ffd27a";
  g.font = "bold 140px Georgia, serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 512, 160);
  g.font = "44px Georgia, serif";
  g.fillStyle = "#e8b04a";
  g.fillText(sub, 512, 290);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* cached set */
let cache = null;
export function getTextures() {
  if (cache) return cache;
  cache = {
    stone: stone(),
    stoneDark: stone({ tint: [104, 98, 92], rows: 6 }),
    roofRed: roof([150, 52, 40]),
    roofBlue: roof([48, 72, 130]),
    wood: wood(),
    woodDark: wood([70, 46, 28]),
    cobble: cobble(),
    scales: scales(),
    plaster: plaster(),
    rock: rockDetail(),
    banner: banner(),
    cloud: cloudPuff(),
    dot: softDot(),
  };
  return cache;
}
