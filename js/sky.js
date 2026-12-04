import * as THREE from "three";
import { getTextures } from "./textures.js";
import { shared } from "./terrain.js";

/* ---------------- NIGHT ---------------- */
// SUN is kept as the name of the key light direction (now the moon) so other modules keep working
export const SUN = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 32), THREE.MathUtils.degToRad(205));
export const FOG_COLOR = new THREE.Color().setRGB(0.045, 0.06, 0.13, THREE.SRGBColorSpace);

const NIGHT_VS = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`;
const NIGHT_FS = `
  uniform float uTime; uniform vec3 uMoon; varying vec3 vDir;
  float h3(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7)))*43758.5453); }
  void main(){
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 zen = vec3(0.006,0.010,0.035), hor = vec3(0.05,0.06,0.16), glow = vec3(0.22,0.07,0.22);
    vec3 col = mix(hor, zen, pow(max(h,0.0), 0.45));
    col += glow * exp(-abs(h)*9.0) * 0.55;                       // neon city glow on the horizon
    col = mix(col, vec3(0.03,0.04,0.09), step(h, 0.0));          // below horizon
    // stars
    vec3 g = floor(d*420.0);
    float s = h3(g);
    float star = step(0.9975, s) * smoothstep(0.0, 0.25, h);
    float tw = 0.6 + 0.4*sin(uTime*2.0 + s*90.0);
    col += vec3(0.85,0.9,1.0) * star * tw * (0.6 + 1.4*h3(g+3.1));
    // milky band
    float band = exp(-pow(dot(d, normalize(vec3(0.3,0.5,0.8))), 2.0)*14.0) * smoothstep(0.0,0.3,h);
    col += vec3(0.08,0.07,0.14) * band;
    // moon halo
    float m = max(dot(d, normalize(uMoon)), 0.0);
    col += vec3(0.55,0.65,1.0) * pow(m, 900.0) * 6.0 + vec3(0.25,0.3,0.6) * pow(m, 18.0) * 0.35;
    gl_FragColor = vec4(col, 1.0);
  }`;

function nightDome(radius) {
  return new THREE.Mesh(
    new THREE.SphereGeometry(radius, 48, 24),
    new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { uTime: shared.time, uMoon: { value: SUN } }, vertexShader: NIGHT_VS, fragmentShader: NIGHT_FS })
  );
}

export function makeSky(renderer, scene) {
  const dome = nightDome(20000);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  scene.add(dome);
  // image-based lighting from the night sky (dim blue reflections)
  const pm = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(nightDome(1000));
  scene.environment = pm.fromScene(envScene, 0, 0.1, 5000).texture;
  scene.environmentIntensity = 1.6;
  return dome;
}

const GLSL_NOISE = /* glsl */ `
  float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
  float vn(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.0-2.0*f);
    return mix(mix(h21(i),h21(i+vec2(1,0)),u.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),u.x), u.y); }
  float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<6;i++){ s+=a*vn(p); p=p*2.03+vec2(1.7,9.2); a*=0.5; } return s; }`;

export function makeCloudSea(scene) {
  // NIGHT OCEAN — rolling wave normals, sky reflection, glittering moon path, neon horizon glow
  const uniforms = {
    uTime: shared.time,
    uSun: { value: SUN },
    uFog: { value: FOG_COLOR },
    uCam: { value: new THREE.Vector3() },
  };
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(12000, 12000, 1, 1),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `uniform float uTime; uniform vec3 uSun; uniform vec3 uFog; uniform vec3 uCam; varying vec3 vW; ${GLSL_NOISE}
      float wave(vec2 p){
        float t = uTime;
        return fbm(p*0.035 + vec2(t*0.02, t*0.013)) * 0.6 + fbm(p*0.09 - vec2(t*0.035, -t*0.02)) * 0.3 + fbm(p*0.22 + vec2(t*0.06, t*0.05)) * 0.1;
      }
      void main(){
        vec2 p = vW.xz;
        float e = 0.6;
        float h = wave(p);
        vec3 N = normalize(vec3((h - wave(p + vec2(e,0.0))) * 9.0, 1.0, (h - wave(p + vec2(0.0,e))) * 9.0));
        vec3 V = normalize(uCam - vW);
        vec3 R = reflect(-V, N);
        float fres = 0.02 + 0.98 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
        // reflected night sky
        float ry = max(R.y, 0.0);
        vec3 sky = mix(vec3(0.05,0.06,0.16), vec3(0.006,0.01,0.035), pow(ry, 0.45));
        sky += vec3(0.22,0.07,0.22) * exp(-ry*9.0) * 0.55;
        vec3 deep = vec3(0.004, 0.012, 0.03);
        vec3 col = mix(deep, sky * 1.4, fres);
        // moon glitter path
        vec3 L = normalize(uSun);
        float sp = max(dot(R, L), 0.0);
        col += vec3(0.75,0.82,1.0) * (pow(sp, 900.0) * 9.0 + pow(sp, 90.0) * 0.6);
        // subtle foam sparkle on crests
        col += vec3(0.25,0.3,0.45) * smoothstep(0.62, 0.75, h) * 0.12;
        float d = length(vW - uCam);
        col = mix(col, uFog, clamp(1.0 - exp(-d*0.00085), 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }`,
    })
  );
  water.rotation.x = -Math.PI / 2;
  water.position.y = -60;
  scene.add(water);
  return uniforms;
}

export function makeClouds(scene, avoid) {
  const tex = getTextures().cloud;
  const group = new THREE.Group();
  const mats = [0, 1, 2].map(
    (i) => new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: true, opacity: 0.45, color: new THREE.Color().setRGB(0.32 + i * 0.03, 0.36, 0.55 - i * 0.04, THREE.SRGBColorSpace) })
  );
  for (let c = 0; c < 60; c++) {
    const cx = -420 + Math.random() * 900, cy = 50 + Math.random() * 80, cz = -900 + Math.random() * 1200;
    if (avoid && avoid(cx, cy, cz)) continue;
    const n = 5 + Math.floor(Math.random() * 5);
    for (let k = 0; k < n; k++) {
      const s = new THREE.Sprite(mats[k % 3]);
      const sc = 30 + Math.random() * 45;
      s.scale.set(sc * 1.6, sc, 1);
      s.position.set(cx + (Math.random() - 0.5) * 60, cy + (Math.random() - 0.5) * 10, cz + (Math.random() - 0.5) * 40);
      group.add(s);
    }
  }
  // the moon itself
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  gr.addColorStop(0, "rgba(235,240,255,1)");
  gr.addColorStop(0.32, "rgba(220,228,255,1)");
  gr.addColorStop(0.36, "rgba(150,170,255,0.35)");
  gr.addColorStop(1, "rgba(120,140,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 256, 256);
  const moonTex = new THREE.CanvasTexture(c);
  moonTex.colorSpace = THREE.SRGBColorSpace;
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, fog: false, depthWrite: false, transparent: true, color: new THREE.Color(1.6, 1.7, 2.0) }));
  moon.scale.set(900, 900, 1);
  moon.userData.moon = true;
  group.add(moon);
  group.userData.moon = moon;
  scene.add(group);
  return group;
}
