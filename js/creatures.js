import * as THREE from "three";
import { getTextures } from "./textures.js";

const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = v3(0, 1, 0);
const damp = (c, t, r, dt) => c + (t - c) * (1 - Math.exp(-r * dt));
const lerp = (a, b, k) => a + (b - a) * k;

/* tapered bone: base at origin, extends +Y, scaled per use */
const boneGeo = new THREE.CylinderGeometry(0.6, 1, 1, 10, 1).translate(0, 0.5, 0);
function placeBone(m, a, b, r) {
  const d = _t.copy(b).sub(a);
  const len = d.length() || 1e-4;
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(UP, d.multiplyScalar(1 / len));
  m.scale.set(r, len, r);
}
const _t = v3();

function taperedTube(points, segs, radial, r0, r1) {
  const curve = new THREE.CatmullRomCurve3(points);
  const g = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const p = g.attributes.position;
  const c = v3(), v = v3();
  for (let i = 0; i <= segs; i++) {
    curve.getPointAt(i / segs, c);
    const r = lerp(r0, r1, Math.pow(i / segs, 0.9));
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      v.fromBufferAttribute(p, k).sub(c).multiplyScalar(r).add(c);
      p.setXYZ(k, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

/* =========================================================
   DRAGON
   ========================================================= */
const POSES = {
  fly: [[0, 1.5, 5.6], [0, 1.0, 4.4], [0, 0.45, 3.0], [0, 0.2, 1.0], [0, 0.0, -1.0], [0, -0.1, -3.2], [0, -0.15, -5.6], [0, -0.2, -8.0], [0, -0.25, -10.2]],
  stand: [[0, 3.1, 4.4], [0, 2.1, 3.8], [0, 0.8, 2.8], [0, 0.5, 1.0], [0, 0.45, -1.0], [0, 0.1, -3.2], [0, -0.7, -5.3], [0.7, -1.5, -7.3], [1.8, -2.0, -9.0]],
  lie: [[1.7, -0.55, 5.0], [1.2, -0.2, 4.2], [0.5, -0.25, 3.0], [0, -0.45, 1.0], [0, -0.5, -1.0], [-0.5, -0.85, -3.0], [-1.9, -1.05, -4.8], [-3.4, -1.1, -6.0], [-4.4, -1.1, -7.8]],
};
const GROUND = { fly: 2.6, stand: 2.6, lie: 1.55 };

function radiusAt(s) {
  if (s < 0.25) {
    const k = s / 0.25;
    return 0.4 + k * k * 0.47;
  }
  if (s < 0.5) {
    const k = (s - 0.25) / 0.25;
    return 0.87 + Math.sin(k * Math.PI) * 0.3 - k * 0.05;
  }
  const k = (s - 0.5) / 0.5;
  return 0.82 * Math.pow(1 - k, 1.15) + 0.04;
}

export function makeDragon(opts = {}) {
  const {
    body = [0.5, 0.06, 0.05],
    back = [0.18, 0.02, 0.02],
    belly = [0.78, 0.58, 0.3],
    horn = 0xe7dcc2,
    membrane = 0x4a0b0b,
    eye = 0xffa020,
  } = opts;
  const T = getTextures();
  const root = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: T.scales.map, normalMap: T.scales.normalMap, normalScale: new THREE.Vector2(1.3, 1.3), roughness: 0.48, metalness: 0.18 });
  const headCol = new THREE.Color().setRGB(...body, THREE.SRGBColorSpace);
  const headMat = new THREE.MeshStandardMaterial({ color: headCol, map: T.scales.map, normalMap: T.scales.normalMap, roughness: 0.48, metalness: 0.18 });
  const darkMat = new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...back, THREE.SRGBColorSpace), roughness: 0.55, metalness: 0.15, map: T.scales.map });
  const hornMat = new THREE.MeshStandardMaterial({ color: horn, roughness: 0.42 });
  const memMat = new THREE.MeshStandardMaterial({ color: membrane, side: THREE.DoubleSide, roughness: 0.6, emissive: 0x220404, emissiveIntensity: 1 });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: eye, emissiveIntensity: 5 });
  const toothMat = new THREE.MeshStandardMaterial({ color: 0xf2ead8, roughness: 0.35 });

  /* ---------- body tube ---------- */
  const M = 60, K = 16;
  const curve = new THREE.CatmullRomCurve3(POSES.fly.map((p) => v3(...p)), false, "centripetal");
  const tubeGeo = new THREE.BufferGeometry();
  const tPos = new Float32Array(M * (K + 1) * 3);
  const tCol = new Float32Array(M * (K + 1) * 3);
  const tUv = new Float32Array(M * (K + 1) * 2);
  const cBody = new THREE.Color().setRGB(...body, THREE.SRGBColorSpace);
  const cBack = new THREE.Color().setRGB(...back, THREE.SRGBColorSpace);
  const cBelly = new THREE.Color().setRGB(...belly, THREE.SRGBColorSpace);
  const tmpC = new THREE.Color();
  for (let i = 0; i < M; i++)
    for (let k = 0; k <= K; k++) {
      const phi = (k / K) * Math.PI * 2, cp = Math.cos(phi);
      tmpC.copy(cBody);
      if (cp > 0.35) tmpC.lerp(cBack, Math.min(1, (cp - 0.35) / 0.5));
      if (cp < -0.3) tmpC.lerp(cBelly, Math.min(1, (-cp - 0.3) / 0.45));
      const idx = i * (K + 1) + k;
      tCol.set([tmpC.r, tmpC.g, tmpC.b], idx * 3);
      tUv.set([(k / K) * 2, (i / (M - 1)) * 16], idx * 2);
    }
  const tIdx = [];
  for (let i = 0; i < M - 1; i++)
    for (let k = 0; k < K; k++) {
      const a = i * (K + 1) + k, b = a + 1, c = a + K + 1, d = c + 1;
      tIdx.push(a, b, c, b, d, c);
    }
  tubeGeo.setAttribute("position", new THREE.BufferAttribute(tPos, 3));
  tubeGeo.setAttribute("color", new THREE.BufferAttribute(tCol, 3));
  tubeGeo.setAttribute("uv", new THREE.BufferAttribute(tUv, 2));
  tubeGeo.setIndex(tIdx);
  const tube = new THREE.Mesh(tubeGeo, skinMat);
  tube.castShadow = tube.receiveShadow = true;
  tube.frustumCulled = false;
  root.add(tube);

  /* ---------- back spikes ---------- */
  const NS = 24;
  const spikes = new THREE.InstancedMesh(new THREE.ConeGeometry(0.14, 0.6, 5).translate(0, 0.3, 0), hornMat, NS);
  spikes.castShadow = true;
  spikes.frustumCulled = false;
  root.add(spikes);
  const tailSpade = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), darkMat);
  tailSpade.scale.set(1, 0.18, 1.5);
  tailSpade.castShadow = true;
  root.add(tailSpade);

  /* ---------- head ---------- */
  const head = new THREE.Group();
  root.add(head);
  const hm = (geo, mat, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    head.add(m);
    return m;
  };
  hm(new THREE.SphereGeometry(0.56, 24, 16), headMat, 0, 0.1, 0.15).scale.set(0.86, 0.72, 1.15);
  const snoutG = new THREE.CylinderGeometry(0.27, 0.43, 1.55, 18).rotateX(Math.PI / 2);
  hm(snoutG, headMat, 0, -0.02, 1.15).scale.set(1, 0.74, 1);
  for (const s of [-1, 1]) {
    hm(new THREE.SphereGeometry(0.16, 12, 8), headMat, s * 0.3, 0.33, 0.5).scale.set(1, 0.6, 2);
    hm(new THREE.SphereGeometry(0.075, 10, 8), eyeMat, s * 0.34, 0.22, 0.58);
    hm(new THREE.SphereGeometry(0.05, 6, 6), new THREE.MeshStandardMaterial({ color: 0x080303 }), s * 0.12, 0.12, 1.88);
    const hornG = taperedTube([v3(s * 0.28, 0.42, -0.1), v3(s * 0.5, 0.78, -0.75), v3(s * 0.62, 0.86, -1.45), v3(s * 0.5, 0.62, -2.05)], 14, 8, 0.14, 0.012);
    hm(hornG, hornMat, 0, 0, 0);
    const h2 = taperedTube([v3(s * 0.38, 0.05, -0.05), v3(s * 0.65, 0.0, -0.55), v3(s * 0.75, -0.15, -1.0)], 10, 6, 0.08, 0.01);
    hm(h2, hornMat, 0, 0, 0);
    for (let k = 0; k < 3; k++) {
      const sp = hm(new THREE.ConeGeometry(0.05, 0.3, 5), hornMat, s * (0.42 + k * 0.05), -0.18, 0.15 - k * 0.22);
      sp.rotation.set(-1.2, 0, s * 1.1);
    }
    for (let k = 0; k < 5; k++) {
      const tooth = hm(new THREE.ConeGeometry(0.03, 0.12, 5), toothMat, s * (0.24 - k * 0.025), -0.2, 1.75 - k * 0.22);
      tooth.rotation.x = Math.PI;
    }
  }
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.2, 0.05);
  head.add(jaw);
  const jawM = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.33, 1.45, 14).rotateX(Math.PI / 2), darkMat);
  jawM.position.set(0, -0.08, 0.95);
  jawM.scale.set(1, 0.5, 1);
  jawM.castShadow = true;
  jaw.add(jawM);
  for (const s of [-1, 1])
    for (let k = 0; k < 5; k++) {
      const tooth = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.11, 5), toothMat);
      tooth.position.set(s * (0.2 - k * 0.022), 0.02, 1.6 - k * 0.22);
      jaw.add(tooth);
    }
  const mouthGlow = new THREE.PointLight(0xff6a20, 0, 6, 2);
  mouthGlow.position.set(0, -0.1, 1.6);
  head.add(mouthGlow);

  /* ---------- wings ---------- */
  const L1 = 2.4, L2 = 3.0, LF = [4.6, 4.0, 3.3, 2.5];
  const N = 5, VPT = ((N + 1) * (N + 2)) / 2;
  const triIdx = [];
  const idx = (r, c) => r * (N + 1) - (r * (r - 1)) / 2 + c;
  for (let r = 0; r < N; r++)
    for (let c = 0; c < N - r; c++) {
      triIdx.push(idx(r, c), idx(r + 1, c), idx(r, c + 1));
      if (c < N - r - 1) triIdx.push(idx(r + 1, c), idx(r + 1, c + 1), idx(r, c + 1));
    }
  const wings = [-1, 1].map((side) => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(6 * VPT * 3);
    const ind = [];
    for (let t = 0; t < 6; t++) for (const i of triIdx) ind.push(i + t * VPT);
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setIndex(ind);
    const mem = new THREE.Mesh(geo, memMat);
    mem.castShadow = true;
    mem.frustumCulled = false;
    root.add(mem);
    const bones = Array.from({ length: 6 }, () => {
      const b = new THREE.Mesh(boneGeo, darkMat);
      b.castShadow = true;
      root.add(b);
      return b;
    });
    const claw = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.4, 5), hornMat);
    root.add(claw);
    return { side, geo, pos, mem, bones, claw, tip: v3() };
  });

  /* ---------- legs ---------- */
  const legs = [];
  for (const side of [-1, 1])
    for (const front of [true, false]) {
      const L = { side, front, s: front ? 0.27 : 0.47, l1: front ? 1.35 : 1.55, l2: front ? 1.3 : 1.45, bend: front ? -1 : 1 };
      L.thigh = new THREE.Mesh(boneGeo, skinMat);
      L.shin = new THREE.Mesh(boneGeo, darkMat);
      L.muscle = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), skinMat);
      L.foot = new THREE.Group();
      const fm = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), darkMat);
      fm.scale.set(1.1, 0.55, 1.4);
      L.foot.add(fm);
      for (let c = -1; c <= 1; c++) {
        const cl = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.32, 5), hornMat);
        cl.position.set(c * 0.13, -0.05, 0.36);
        cl.rotation.x = Math.PI / 2 + 0.3;
        L.foot.add(cl);
      }
      for (const o of [L.thigh, L.shin, L.muscle, fm]) o.castShadow = true;
      root.add(L.thigh, L.shin, L.muscle, L.foot);
      legs.push(L);
    }

  /* ---------- saddle (rider anchor) ---------- */
  const saddle = new THREE.Object3D();
  root.add(saddle);
  const leather = new THREE.MeshStandardMaterial({ color: 0x4a2c18, roughness: 0.7 });
  const sadM = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 1.2, 16, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).rotateY(Math.PI / 2), leather);
  sadM.scale.set(1, 0.35, 1);
  sadM.position.y = -0.06;
  sadM.castShadow = true;
  saddle.add(sadM);
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), new THREE.MeshStandardMaterial({ color: 0xd4a23c, metalness: 1, roughness: 0.3 }));
  pommel.position.set(0, 0.16, 0.5);
  saddle.add(pommel);

  /* ---------- state ---------- */
  const st = { w: { fly: 0, stand: 0, lie: 1 }, phase: Math.random() * 6, fold: 1, roar: 0, yaw: 0, pitch: 0, prevSin: 0, breathe: 0 };
  const pts = POSES.fly.map(() => v3());
  const F = { C: v3(), T: v3(), B: v3(), N: v3() };
  const tmp = v3(), tmp2 = v3();
  const frameAt = (s, out = F) => {
    curve.getPoint(Math.min(0.999, Math.max(0.001, s)), out.C);
    curve.getTangent(Math.min(0.999, Math.max(0.001, s)), out.T);
    out.B.crossVectors(out.T, UP).normalize();
    if (out.B.lengthSq() < 1e-4) out.B.set(1, 0, 0);
    out.N.crossVectors(out.B, out.T).normalize();
    return out;
  };
  const rot = (v, axis, a) => v.applyAxisAngle(axis, a);
  const AX = v3(1, 0, 0), AY = v3(0, 1, 0), AZ = v3(0, 0, 1);

  function groundOffset() {
    return st.w.fly * GROUND.fly + st.w.stand * GROUND.stand + st.w.lie * GROUND.lie;
  }

  const lookLocal = v3();
  function update(dt, t, p = {}) {
    const { flapSpeed = 6, flapAmp = 0.6, fold = 0, pose = { fly: 1, stand: 0, lie: 0 }, roar = 0, look = null } = p;
    for (const k of ["fly", "stand", "lie"]) st.w[k] = damp(st.w[k], pose[k] || 0, 3, dt);
    const sum = st.w.fly + st.w.stand + st.w.lie || 1;
    st.fold = damp(st.fold, fold, 5, dt);
    st.roar = damp(st.roar, roar, 8, dt);
    st.phase += dt * flapSpeed;
    st.breathe = Math.sin(t * 1.5);

    // spine control points (blended poses + secondary motion)
    const sway = st.w.fly * 0.15 + st.w.stand * 0.25 + st.w.lie * 0.12;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i].set(0, 0, 0);
      for (const k of ["fly", "stand", "lie"]) p.addScaledVector(tmp.fromArray(POSES[k][i]), st.w[k] / sum);
      const tailK = Math.max(0, i - 4) / 4;
      p.x += Math.sin(t * 1.9 - i * 0.55) * sway * tailK * tailK * 2.2;
      p.y += Math.sin(t * 1.4 - i * 0.5) * 0.08 * tailK;
      if (i <= 1) {
        p.y += st.roar * (1.1 - i * 0.4) + st.breathe * 0.04 * st.w.lie;
        p.z += st.roar * 0.3;
      }
      if (i <= 2) p.y -= Math.sin(st.phase) * 0.12 * st.w.fly * flapAmp;
    }
    curve.points = pts;

    // tube
    const br = 1 + 0.025 * st.breathe;
    for (let i = 0; i < M; i++) {
      const s = i / (M - 1);
      frameAt(s);
      const r = radiusAt(s) * (s > 0.2 && s < 0.55 ? br : 1);
      const wide = s > 0.22 && s < 0.6 ? 1.1 : 1.0;
      for (let k = 0; k <= K; k++) {
        const phi = (k / K) * Math.PI * 2, cp = Math.cos(phi), sp = Math.sin(phi);
        const hy = cp < 0 ? 0.84 : 1;
        tmp.copy(F.C).addScaledVector(F.B, sp * r * wide).addScaledVector(F.N, cp * r * hy);
        tPos.set([tmp.x, tmp.y, tmp.z], (i * (K + 1) + k) * 3);
      }
    }
    tubeGeo.attributes.position.needsUpdate = true;
    tubeGeo.computeVertexNormals();
    tubeGeo.computeBoundingSphere();

    // spikes
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = v3();
    for (let i = 0; i < NS; i++) {
      const s = 0.03 + (i / (NS - 1)) * 0.8;
      frameAt(s);
      const r = radiusAt(s);
      tmp.copy(F.C).addScaledVector(F.N, r * 0.92);
      tmp2.copy(F.N).addScaledVector(F.T, 0.9).normalize();
      q.setFromUnitVectors(UP, tmp2);
      const k = 0.45 + r * 0.6;
      mtx.compose(tmp, q, sc.set(k, k, k));
      spikes.setMatrixAt(i, mtx);
    }
    spikes.instanceMatrix.needsUpdate = true;
    frameAt(0.995);
    tailSpade.position.copy(F.C).addScaledVector(F.T, 0.4);
    tailSpade.lookAt(tmp.copy(tailSpade.position).add(F.T));

    // head
    frameAt(0.0);
    const zA = tmp.copy(F.T).negate();
    const xA = tmp2.crossVectors(F.N, zA).normalize();
    const yA = v3().crossVectors(zA, xA);
    head.position.copy(F.C).addScaledVector(zA, 0.15);
    head.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xA, yA, zA));
    let ty = 0, tp = 0;
    if (look) {
      lookLocal.copy(look);
      root.worldToLocal(lookLocal);
      lookLocal.sub(head.position);
      const lx = lookLocal.dot(xA), ly = lookLocal.dot(yA), lz = lookLocal.dot(zA);
      ty = THREE.MathUtils.clamp(Math.atan2(lx, lz), -0.9, 0.9);
      tp = THREE.MathUtils.clamp(Math.atan2(ly, Math.hypot(lx, lz)), -0.5, 0.4);
    }
    st.yaw = damp(st.yaw, ty, 3, dt);
    st.pitch = damp(st.pitch, tp - st.roar * 0.5, 3, dt);
    head.rotateY(st.yaw);
    head.rotateX(-st.pitch);
    jaw.rotation.x = st.roar * 0.6 + Math.max(0, Math.sin(t * 0.7)) * 0.04;
    mouthGlow.intensity = st.roar * 12;

    // wings
    const flyK = st.w.fly / sum;
    const f = Math.min(1, Math.max(st.fold, 1 - flyK * 1.2));
    const bias = 0.12, amp = flapAmp * (1 - f);
    const eA = lerp(bias + amp * Math.sin(st.phase), 0.45, f);
    const eB = lerp(bias + amp * Math.sin(st.phase - 0.45), 0.45, f);
    const eC = lerp(bias + amp * Math.sin(st.phase - 0.85), 0.45, f);
    const sinP = Math.sin(st.phase);
    const down = st.prevSin > 0 && sinP <= 0 && amp > 0.2;
    st.prevSin = sinP;

    const RS = frameAt(0.24, { C: v3(), T: v3(), B: v3(), N: v3() });
    const RH = frameAt(0.46, { C: v3(), T: v3(), B: v3(), N: v3() });
    const r24 = radiusAt(0.24), r46 = radiusAt(0.46);
    for (const W of wings) {
      const s = W.side;
      const X = v3().copy(RS.B).multiplyScalar(s), Y = RS.N.clone(), Z = RS.T.clone().negate();
      const S = RS.C.clone().addScaledVector(RS.N, r24 * 0.55).addScaledVector(RS.B, s * r24 * 0.75);
      const toD = (p) => S.clone().addScaledVector(X, p.x).addScaledVector(Y, p.y).addScaledVector(Z, p.z);
      const sw1 = lerp(-0.15, 0.6, f);
      const d1 = rot(rot(v3(1, 0, 0), AZ, eA), AY, sw1);
      const E = d1.clone().multiplyScalar(L1);
      const sw2 = lerp(0.35, 2.6, f);
      const d2 = rot(rot(v3(1, 0, 0), AZ, eB * 0.9), AY, sw2);
      const Wr = E.clone().addScaledVector(d2, L2 * lerp(1, 0.85, f));
      const tips = LF.map((L, i) => {
        const spread = lerp(0.25 + i * 0.42, 2.85 + i * 0.07, f);
        const di = rot(rot(v3(1, 0, 0), AZ, eC * 0.8 - i * 0.06), AY, spread);
        return Wr.clone().addScaledVector(di, L * lerp(1, 0.5, f));
      });
      const Sd = S, Ed = toD(E), Wd = toD(Wr), Td = tips.map(toD);
      const Hd = RH.C.clone().addScaledVector(RH.B, s * r46 * 0.9).addScaledVector(RH.N, r46 * 0.3);
      W.tip.copy(Td[0]);
      placeBone(W.bones[0], Sd, Ed, 0.17);
      placeBone(W.bones[1], Ed, Wd, 0.13);
      for (let i = 0; i < 4; i++) placeBone(W.bones[2 + i], Wd, Td[i], 0.075);
      W.claw.position.copy(Wd);
      W.claw.lookAt(tmp.copy(Wd).add(Z));
      W.claw.rotateX(Math.PI / 2);
      const tris = [[Wd, Td[0], Td[1]], [Wd, Td[1], Td[2]], [Wd, Td[2], Td[3]], [Wd, Td[3], Hd], [Wd, Hd, Ed], [Ed, Hd, Sd]];
      const sag = 0.35 * Math.cos(st.phase) * amp + 0.12;
      let o = 0;
      const nrm = v3(), e1 = v3(), e2 = v3(), pp = v3();
      for (const [P0, P1, P2] of tris) {
        e1.subVectors(P1, P0);
        e2.subVectors(P2, P0);
        nrm.crossVectors(e1, e2).normalize().multiplyScalar(s);
        for (let r = 0; r <= N; r++)
          for (let c = 0; c <= N - r; c++) {
            const w1 = r / N, w2 = c / N, w0 = 1 - w1 - w2;
            pp.set(0, 0, 0).addScaledVector(P0, w0).addScaledVector(P1, w1).addScaledVector(P2, w2);
            pp.addScaledVector(nrm, 27 * w0 * w1 * w2 * sag);
            W.pos.set([pp.x, pp.y, pp.z], o * 3);
            o++;
          }
      }
      W.geo.attributes.position.needsUpdate = true;
      W.geo.computeVertexNormals();
    }

    // legs (two-bone IK)
    const gl = -groundOffset();
    for (const L of legs) {
      const Fr = frameAt(L.s, { C: v3(), T: v3(), B: v3(), N: v3() });
      const r = radiusAt(L.s);
      const H = Fr.C.clone().addScaledVector(Fr.B, L.side * r * 0.72).addScaledVector(Fr.N, -r * 0.4);
      const stand = v3(H.x + L.side * 0.3, gl, H.z + (L.front ? 0.45 : 0.2));
      const lie = v3(H.x + L.side * 0.6, gl, H.z + (L.front ? 1.3 : 1.1));
      const fly = H.clone().add(v3(L.side * 0.1, -0.85, -1.5));
      const target = v3().addScaledVector(stand, st.w.stand / sum).addScaledVector(lie, st.w.lie / sum).addScaledVector(fly, st.w.fly / sum);
      const d = target.clone().sub(H);
      const dist = THREE.MathUtils.clamp(d.length(), 0.2, L.l1 + L.l2 - 0.02);
      const dir = d.normalize();
      const a = (L.l1 * L.l1 - L.l2 * L.l2 + dist * dist) / (2 * dist);
      const h = Math.sqrt(Math.max(0, L.l1 * L.l1 - a * a));
      const pref = v3(0, 0, L.bend);
      const perp = pref.sub(dir.clone().multiplyScalar(pref.dot(dir))).normalize();
      const Kn = H.clone().addScaledVector(dir, a).addScaledVector(perp, h);
      const Ft = H.clone().addScaledVector(dir, dist);
      placeBone(L.thigh, H, Kn, L.front ? 0.27 : 0.33);
      placeBone(L.shin, Kn, Ft, 0.19);
      L.muscle.position.copy(H);
      L.muscle.scale.setScalar(r * 0.5);
      L.foot.position.copy(Ft);
      L.foot.rotation.set(0, 0, 0);
    }

    // saddle
    const Fs = frameAt(0.31, { C: v3(), T: v3(), B: v3(), N: v3() });
    saddle.position.copy(Fs.C).addScaledVector(Fs.N, radiusAt(0.31) * 0.98);
    const zS = Fs.T.clone().negate();
    const xS = v3().crossVectors(Fs.N, zS).normalize();
    saddle.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xS, v3().crossVectors(zS, xS), zS));

    return { downstroke: down };
  }

  const tips = wings.map((w) => w.tip);
  return { root, update, saddle, groundOffset, tips, head };
}

/* =========================================================
   KNIGHT — origin at the hips; feet KNIGHT_FOOT below
   poses: stand | walk | jump | ride | watch
   ========================================================= */
export const KNIGHT_FOOT = 0.99;

export function makeKnight() {
  const T = getTextures();
  const armor = new THREE.MeshStandardMaterial({ color: 0xbfc6ce, metalness: 0.95, roughness: 0.3 });
  const armorD = new THREE.MeshStandardMaterial({ color: 0x5c636c, metalness: 0.9, roughness: 0.38 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x8a1d1d, roughness: 0.92, side: THREE.DoubleSide });
  const tabardM = new THREE.MeshStandardMaterial({ map: T.banner, roughness: 0.92, side: THREE.DoubleSide });
  const leather = new THREE.MeshStandardMaterial({ color: 0x46301e, roughness: 0.75 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd4a23c, metalness: 1, roughness: 0.28 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xe8eef4, metalness: 1, roughness: 0.12 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 1 });

  const g = new THREE.Group();
  const add = (parent, geo, mat, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  add(g, new THREE.SphereGeometry(0.17, 16, 12), leather, 0, 0, 0).scale.set(1.25, 0.7, 0.9);
  const torso = new THREE.Group();
  torso.position.y = 0.05;
  g.add(torso);
  add(torso, new THREE.CapsuleGeometry(0.19, 0.28, 6, 18), armor, 0, 0.3, 0).scale.set(1.18, 1, 0.8);
  for (let i = 0; i < 3; i++) add(torso, new THREE.CylinderGeometry(0.2 - i * 0.005, 0.21, 0.06, 18), armorD, 0, 0.04 + i * 0.065, 0).scale.set(1.12, 1, 0.82);
  add(torso, new THREE.PlaneGeometry(0.3, 0.62), tabardM, 0, 0.18, 0.166);
  add(torso, new THREE.PlaneGeometry(0.3, 0.62), tabardM, 0, 0.18, -0.166).rotation.y = Math.PI;
  add(torso, new THREE.TorusGeometry(0.2, 0.025, 6, 20), leather, 0, -0.02, 0).rotation.x = Math.PI / 2;
  add(torso, new THREE.CylinderGeometry(0.1, 0.13, 0.08, 14), armorD, 0, 0.57, 0);

  const head = new THREE.Group();
  head.position.y = 0.7;
  torso.add(head);
  add(head, new THREE.CylinderGeometry(0.14, 0.15, 0.27, 22), armor, 0, 0, 0);
  add(head, new THREE.SphereGeometry(0.14, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), armor, 0, 0.13, 0);
  add(head, new THREE.BoxGeometry(0.2, 0.025, 0.02), dark, 0, 0.03, 0.142);
  add(head, new THREE.BoxGeometry(0.02, 0.14, 0.02), armorD, 0, -0.03, 0.15);
  const plume = taperedTube([v3(0, 0.27, 0.02), v3(0, 0.36, -0.12), v3(0, 0.3, -0.32), v3(0, 0.12, -0.42)], 12, 8, 0.045, 0.01);
  add(head, plume, cloth);

  const joint = (parent, x, y, z) => {
    const j = new THREE.Group();
    j.position.set(x, y, z);
    parent.add(j);
    return j;
  };
  const arms = [-1, 1].map((s) => {
    add(torso, new THREE.SphereGeometry(0.13, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), armor, s * 0.25, 0.5, 0).scale.set(1.25, 0.95, 1.1);
    const sh = joint(torso, s * 0.27, 0.46, 0);
    add(sh, new THREE.CapsuleGeometry(0.055, 0.2, 4, 10), armorD, 0, -0.14, 0);
    const el = joint(sh, 0, -0.29, 0);
    add(el, new THREE.SphereGeometry(0.06, 10, 8), armor, 0, 0, 0);
    add(el, new THREE.CapsuleGeometry(0.05, 0.19, 4, 10), armor, 0, -0.13, 0);
    const hand = joint(el, 0, -0.29, 0);
    add(hand, new THREE.SphereGeometry(0.055, 10, 8), armorD, 0, 0, 0).scale.set(1, 1.2, 1);
    return { s, sh, el, hand, x: 0, z: 0, e: 0 };
  });
  const sword = joint(arms[1].hand, 0, -0.02, 0.02);
  add(sword, new THREE.CylinderGeometry(0.018, 0.018, 0.17, 8), leather, 0, 0, 0);
  add(sword, new THREE.BoxGeometry(0.22, 0.03, 0.04), gold, 0, -0.1, 0);
  add(sword, new THREE.SphereGeometry(0.03, 8, 6), gold, 0, 0.1, 0);
  add(sword, new THREE.BoxGeometry(0.05, 0.86, 0.012), steel, 0, -0.54, 0);
  add(sword, new THREE.ConeGeometry(0.035, 0.1, 4), steel, 0, -1.02, 0).rotation.x = Math.PI;
  const shield = joint(torso, 0, 0.32, -0.19);
  add(shield, new THREE.CylinderGeometry(0.28, 0.28, 0.03, 26).rotateX(Math.PI / 2), tabardM, 0, 0, 0);
  add(shield, new THREE.TorusGeometry(0.28, 0.02, 6, 26), gold, 0, 0, 0);

  const legs = [-1, 1].map((s) => {
    const hip = joint(g, s * 0.1, -0.05, 0);
    add(hip, new THREE.CapsuleGeometry(0.075, 0.26, 4, 10), armorD, 0, -0.2, 0);
    const kn = joint(hip, 0, -0.42, 0);
    add(kn, new THREE.SphereGeometry(0.07, 10, 8), armor, 0, 0, 0.02);
    add(kn, new THREE.CapsuleGeometry(0.065, 0.26, 4, 10), armor, 0, -0.2, 0);
    add(kn, new THREE.BoxGeometry(0.12, 0.1, 0.25), leather, 0, -0.47, 0.04);
    return { s, hip, kn, x: 0, z: 0, k: 0 };
  });

  const capeGeo = new THREE.PlaneGeometry(0.5, 1.0, 6, 14);
  capeGeo.translate(0, -0.5, 0);
  const capeBase = capeGeo.attributes.position.array.slice();
  const cape = add(torso, capeGeo, cloth, 0, 0.55, -0.15);

  const cur = { lean: 0, capeBack: 0.2 };
  let prevS = 0;
  function update(t, dt, { pose = "stand", walk = 0, boost = 0, speed = 0 } = {}) {
    let L = [0, 0], LZ = [0, 0], KN = [0.05, 0.05], AX = [0.05, 0.05], AZ = [-0.12, 0.12], EL = [-0.15, -0.15], lean = 0, capeBack = 0.15, wave = 3;
    const sw = Math.sin(walk);
    if (pose === "walk") {
      L = [-sw * 0.55, sw * 0.55];
      KN = [Math.max(0, Math.sin(walk + 1.3)) * 1.0 + 0.05, Math.max(0, Math.sin(walk + 1.3 + Math.PI)) * 1.0 + 0.05];
      AX = [sw * 0.45, -sw * 0.25 - 0.5];
      EL = [-0.3, -0.7];
      lean = 0.08;
      capeBack = 0.35;
      wave = 7;
    } else if (pose === "jump") {
      L = [-0.9, -0.9];
      KN = [1.4, 1.4];
      AX = [-2.0, -2.2];
      EL = [-0.3, -0.3];
      capeBack = 0.8;
      wave = 8;
    } else if (pose === "ride") {
      L = [-1.35, -1.35];
      LZ = [-0.55, 0.55];
      KN = [1.25, 1.25];
      AX = [-0.9, -2.75 - boost * 0.2];
      AZ = [-0.15, 0.25];
      EL = [-0.6, -0.15];
      lean = 0.12 + boost * 0.15;
      capeBack = 1.0 + boost * 0.4 + speed * 0.3;
      wave = 10 + boost * 6;
    } else if (pose === "watch") {
      AX = [0.05, -0.15];
      EL = [-0.1, -0.25];
      capeBack = 0.1;
      wave = 2;
    } else {
      AX = [0.05, -0.5];
      EL = [-0.15, -0.6];
    }
    const r = 12;
    legs.forEach((l, i) => {
      l.x = damp(l.x, L[i], r, dt);
      l.z = damp(l.z, LZ[i], r, dt);
      l.k = damp(l.k, KN[i], r, dt);
      l.hip.rotation.set(l.x, 0, l.z);
      l.kn.rotation.x = l.k;
    });
    arms.forEach((a, i) => {
      a.x = damp(a.x, AX[i], r, dt);
      a.z = damp(a.z, AZ[i], r, dt);
      a.e = damp(a.e, EL[i], r, dt);
      a.sh.rotation.set(a.x, 0, a.z);
      a.el.rotation.x = a.e;
    });
    cur.lean = damp(cur.lean, lean, 6, dt);
    cur.capeBack = damp(cur.capeBack, capeBack, 5, dt);
    torso.rotation.x = cur.lean;
    torso.position.y = 0.05 + (pose === "walk" ? Math.abs(Math.cos(walk)) * 0.025 : Math.sin(t * 1.6) * 0.006);
    head.rotation.y = pose === "watch" ? Math.sin(t * 0.4) * 0.06 : Math.sin(t * 0.5) * 0.12;
    const p = capeGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = capeBase[i * 3], y = capeBase[i * 3 + 1];
      const v = -y;
      p.array[i * 3 + 2] = -Math.pow(v, 1.3) * cur.capeBack - Math.sin(t * wave + v * 4 + x * 3) * 0.045 * v;
      p.array[i * 3 + 1] = y + Math.pow(v, 2) * cur.capeBack * 0.25;
    }
    p.needsUpdate = true;
    capeGeo.computeVertexNormals();
    const step = pose === "walk" && Math.sign(sw) !== Math.sign(prevS) && prevS !== 0;
    prevS = sw;
    return { step };
  }
  return { group: g, update };
}
