// Fully procedural sound — no audio files needed.
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.on = true;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0.85;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    this.master.connect(comp);
    comp.connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0.22;
    this.musicBus.connect(this.master);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(3.4, 2.4);
    const rg = ctx.createGain();
    rg.gain.value = 0.55;
    this.reverb.connect(rg);
    rg.connect(this.master);
    this.noise = this.noiseBuffer(3);
    this.startMusic();
    this.loadSamples();
  }

  /* ---------- recorded sound effects (sfx/*.mp3, generated with ElevenLabs) ---------- */
  async loadSamples() {
    this.buf = {};
    const names = ["footstep", "flap", "roar", "wind", "land", "whoosh", "glitch", "click", "cyber_enter", "synth_loop", "warp_loop", "blip", "flash"];
    await Promise.all(
      names.map(async (n) => {
        try {
          const res = await fetch(`sfx/${n}.mp3`);
          const b = await this.ctx.decodeAudioData(await res.arrayBuffer());
          // find where the sound actually starts so short one-shots feel instant
          const d = b.getChannelData(0);
          let onset = 0;
          for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > 0.02) { onset = Math.max(0, i / b.sampleRate - 0.01); break; }
          this.buf[n] = { b, onset };
        } catch (e) {
          console.warn("sfx missing:", n);
        }
      })
    );
    this.startWindSample();
  }
  play(name, { vol = 0.5, rate = 1, dur = null, reverb = 0, offset = null } = {}) {
    const s = this.buf?.[name];
    if (!this.ctx || !s) return null;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = s.b;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(g).connect(this.sfx);
    if (reverb) {
      const rg = this.ctx.createGain();
      rg.gain.value = reverb;
      g.connect(rg).connect(this.reverb);
    }
    const start = offset ?? s.onset;
    if (dur) {
      g.gain.setValueAtTime(vol, t + dur * 0.7);
      g.gain.linearRampToValueAtTime(0.0001, t + dur);
      src.start(t, start, dur * rate + 0.05);
    } else src.start(t, start);
    return src;
  }
  loop(name, vol = 0.5) {
    const s = this.buf?.[name];
    if (!this.ctx || !s) return { stop() {} };
    const ctx = this.ctx, src = ctx.createBufferSource();
    src.buffer = s.b;
    src.loop = true;
    src.loopStart = Math.min(0.5, s.b.duration * 0.1);
    src.loopEnd = s.b.duration - 0.3;
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    src.connect(g).connect(this.sfx);
    src.start(ctx.currentTime, s.onset);
    g.gain.setTargetAtTime(vol, ctx.currentTime, 0.5);
    return { stop: () => { g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.25); src.stop(ctx.currentTime + 1.5); } };
  }
  // "world" = medieval music + wind, "cyber" / "void" = modern loops take over
  setMode(mode) {
    this.cyber = mode !== "world";
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.musicBus.gain.setTargetAtTime(mode === "world" ? 0.22 : 0.0001, t, 0.35);
    if (this.windS) this.windS.g.gain.setTargetAtTime(0.0001, t, 0.2);
    this.modeLoop?.stop();
    this.modeLoop2?.stop();
    this.modeLoop = mode === "cyber" ? this.startSynthwave(116, 0) : mode === "void" ? this.startSynthwave(128, 1) : null;
    this.modeLoop2 = mode === "void" ? this.loop("warp_loop", 0.18) : null; // faint warp rush under the about track
  }
  startWindSample() {
    const s = this.buf?.wind;
    if (!s) return this.startWind();
    const src = this.ctx.createBufferSource();
    src.buffer = s.b;
    src.loop = true;
    src.loopStart = 1;
    src.loopEnd = s.b.duration - 1;
    const lp = this.ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 900;
    const g = this.ctx.createGain();
    g.gain.value = 0;
    src.connect(lp).connect(g).connect(this.sfx);
    src.start(0, 1);
    this.windS = { src, lp, g };
  }

  impulse(sec, decay) {
    const ctx = this.ctx, len = ctx.sampleRate * sec, b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return b;
  }
  noiseBuffer(sec) {
    const ctx = this.ctx, b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02; // brown-ish
      d[i] = w * 0.6 + last * 3.5;
    }
    return b;
  }
  src() {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    return s;
  }
  env(g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  /* ---------- continuous wind ---------- */
  startWind() {
    const ctx = this.ctx;
    const s = this.src();
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 450;
    bp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.value = 0;
    s.connect(bp).connect(g).connect(this.sfx);
    s.start();
    const s2 = this.src();
    const hp = ctx.createBiquadFilter();
    hp.type = "bandpass";
    hp.frequency.value = 2600;
    hp.Q.value = 2.5;
    const g2 = ctx.createGain();
    g2.gain.value = 0;
    s2.connect(hp).connect(g2).connect(this.sfx);
    s2.start();
    this.wind = { bp, g, hp, g2 };
  }
  setWind(speed, boost, ambient = 0.03) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.windS) {
      this.windS.g.gain.setTargetAtTime(ambient * 2 + speed * 0.55 + boost * 0.3, t, 0.3);
      this.windS.lp.frequency.setTargetAtTime(700 + speed * 3000 + boost * 4000, t, 0.3);
      this.windS.src.playbackRate.setTargetAtTime(0.9 + speed * 0.2 + boost * 0.15, t, 0.3);
      return;
    }
    if (!this.wind) return;
    this.wind.g.gain.setTargetAtTime(ambient + speed * 0.32 + boost * 0.2, t, 0.25);
    this.wind.bp.frequency.setTargetAtTime(320 + speed * 900 + boost * 700, t, 0.3);
    this.wind.g2.gain.setTargetAtTime(boost * 0.05 + speed * 0.012, t, 0.25);
    this.wind.hp.frequency.setTargetAtTime(2200 + boost * 1400, t, 0.3);
  }

  /* ---------- one-shots ---------- */
  flap(k = 1) {
    if (!this.ctx) return;
    if (this.play("flap", { vol: 0.55 * k, rate: 0.92 + Math.random() * 0.16, dur: 1.1, reverb: 0.15 })) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = this.src();
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(700, t);
    lp.frequency.exponentialRampToValueAtTime(140, t + 0.35);
    const g = ctx.createGain();
    this.env(g, t, 0.03, 0.55 * k, 0.4);
    s.connect(lp).connect(g).connect(this.sfx);
    s.start(t);
    s.stop(t + 0.5);
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(70, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.25);
    const og = ctx.createGain();
    this.env(og, t, 0.02, 0.35 * k, 0.25);
    o.connect(og).connect(this.sfx);
    o.start(t);
    o.stop(t + 0.3);
  }
  step() {
    if (!this.ctx) return;
    // slime hop: a soft, quiet jelly "bloop" (pitch drops, tiny wet noise)
    {
      const ctx = this.ctx, t = ctx.currentTime, f = 260 + Math.random() * 80;
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.45, t + 0.12);
      const g = ctx.createGain();
      this.env(g, t, 0.006, 0.07, 0.12);
      o.connect(g).connect(this.sfx);
      o.start(t);
      o.stop(t + 0.16);
      const n = this.src();
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 900;
      const ng = ctx.createGain();
      this.env(ng, t, 0.004, 0.025, 0.06);
      n.connect(lp).connect(ng).connect(this.sfx);
      n.start(t);
      n.stop(t + 0.08);
      return;
    }
    const ctx = this.ctx, t = ctx.currentTime;
    const s = this.src();
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1400 + Math.random() * 900;
    bp.Q.value = 1.2;
    const g = ctx.createGain();
    this.env(g, t, 0.005, 0.22, 0.09);
    s.connect(bp).connect(g).connect(this.sfx);
    s.start(t);
    s.stop(t + 0.12);
    // armor clink
    const o = ctx.createOscillator();
    o.type = "triangle";
    o.frequency.value = 2400 + Math.random() * 800;
    const og = ctx.createGain();
    this.env(og, t + 0.01, 0.003, 0.02, 0.08);
    o.connect(og).connect(this.sfx);
    o.start(t);
    o.stop(t + 0.12);
  }
  roar() {
    if (!this.ctx) return;
    if (this.play("roar", { vol: 0.75, reverb: 0.35 })) return;
    const ctx = this.ctx, t = ctx.currentTime, D = 2.2;
    const ws = ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = (i / 512) - 1;
      curve[i] = Math.tanh(x * 6);
    }
    ws.curve = curve;
    const f1 = ctx.createBiquadFilter();
    f1.type = "bandpass";
    f1.frequency.setValueAtTime(800, t);
    f1.frequency.linearRampToValueAtTime(380, t + D);
    f1.Q.value = 1.6;
    const f2 = ctx.createBiquadFilter();
    f2.type = "lowpass";
    f2.frequency.value = 2200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.18);
    g.gain.setValueAtTime(0.5, t + D * 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + D);
    const trem = ctx.createGain();
    trem.gain.value = 0.7;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 28;
    const lg = ctx.createGain();
    lg.gain.value = 0.3;
    lfo.connect(lg).connect(trem.gain);
    for (const [type, f0, f1v, det] of [["sawtooth", 150, 52, 0], ["sawtooth", 225, 78, 9], ["square", 76, 30, -5]]) {
      const o = ctx.createOscillator();
      o.type = type;
      o.detune.value = det;
      o.frequency.setValueAtTime(f0 * 0.8, t);
      o.frequency.exponentialRampToValueAtTime(f0, t + 0.25);
      o.frequency.exponentialRampToValueAtTime(f1v, t + D);
      const og = ctx.createGain();
      og.gain.value = type === "square" ? 0.25 : 0.4;
      o.connect(og).connect(ws);
      o.start(t);
      o.stop(t + D + 0.1);
    }
    const n = this.src();
    const ng = ctx.createGain();
    ng.gain.value = 0.6;
    n.connect(ng).connect(ws);
    n.start(t);
    n.stop(t + D + 0.1);
    lfo.start(t);
    lfo.stop(t + D + 0.1);
    ws.connect(f1).connect(f2).connect(trem).connect(g);
    g.connect(this.sfx);
    g.connect(this.reverb);
  }
  whoosh(dur = 1.2, k = 1) {
    if (!this.ctx) return;
    if (this.play("whoosh", { vol: 0.5 * k, rate: 1.6 / Math.max(0.6, dur) > 2 ? 1.4 : 1, reverb: 0.2 })) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const s = this.src();
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(250, t);
    bp.frequency.exponentialRampToValueAtTime(2200, t + dur * 0.45);
    bp.frequency.exponentialRampToValueAtTime(350, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.45 * k, t + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(bp).connect(g).connect(this.sfx);
    g.connect(this.reverb);
    s.start(t);
    s.stop(t + dur + 0.05);
  }
  thud() {
    if (!this.ctx) return;
    if (this.play("land", { vol: 0.7, dur: 2.2 })) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(30, t + 0.5);
    const g = ctx.createGain();
    this.env(g, t, 0.01, 0.7, 0.55);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + 0.6);
    const s = this.src();
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 500;
    const sg = ctx.createGain();
    this.env(sg, t, 0.01, 0.5, 0.4);
    s.connect(lp).connect(sg).connect(this.sfx);
    s.start(t);
    s.stop(t + 0.5);
  }
  ui(kind = "click") {
    if (!this.ctx) return;
    if (this.cyber && this.play("blip", { vol: kind === "hover" ? 0.08 : 0.3, rate: kind === "hover" ? 1.4 : 1 })) return;
    if (kind === "click" && this.play("click", { vol: 0.35 })) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = kind === "hover" ? "sine" : "triangle";
    const g = ctx.createGain();
    if (kind === "hover") {
      o.frequency.value = 1500;
      this.env(g, t, 0.004, 0.012, 0.04);
    } else {
      o.frequency.setValueAtTime(620, t);
      o.frequency.exponentialRampToValueAtTime(1240, t + 0.07);
      this.env(g, t, 0.005, 0.12, 0.12);
    }
    o.connect(g).connect(this.sfx);
    g.connect(this.reverb);
    o.start(t);
    o.stop(t + 0.2);
  }
  glitch() {
    if (!this.ctx) return;
    if (this.play("glitch", { vol: 0.35, rate: 0.9 + Math.random() * 0.2 })) return;
    const ctx = this.ctx, t0 = ctx.currentTime;
    for (let i = 0; i < 9; i++) {
      const t = t0 + i * 0.035 + Math.random() * 0.02;
      const o = ctx.createOscillator();
      o.type = "square";
      o.frequency.value = 80 + Math.random() * 1800;
      const g = ctx.createGain();
      this.env(g, t, 0.002, 0.06 + Math.random() * 0.05, 0.03);
      o.connect(g).connect(this.sfx);
      o.start(t);
      o.stop(t + 0.06);
    }
    const s = this.src();
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 3000;
    const g = ctx.createGain();
    this.env(g, t0, 0.01, 0.12, 0.3);
    s.connect(hp).connect(g).connect(this.sfx);
    s.start(t0);
    s.stop(t0 + 0.35);
  }
  chime() {
    // soft, airy shimmer (replaces the old plucked arpeggio)
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + i * 0.06);
      g.gain.exponentialRampToValueAtTime(0.012, t + i * 0.06 + 0.25);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.06 + 2.2);
      o.connect(g);
      g.connect(this.reverb);
      g.connect(this.sfx);
      o.start(t + i * 0.06);
      o.stop(t + i * 0.06 + 2.3);
    });
  }
  select() {
    // game-menu "select": two bright ascending notes + a soft tick (replaces the glitch on next/prev)
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    [[880, 0], [1318.5, 0.07]].forEach(([f, d]) => {
      const o = ctx.createOscillator();
      o.type = "square";
      o.frequency.value = f;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 3200;
      const g = ctx.createGain();
      this.env(g, t + d, 0.004, 0.05, 0.12);
      o.connect(lp).connect(g).connect(this.sfx);
      g.connect(this.reverb);
      o.start(t + d);
      o.stop(t + d + 0.16);
    });
  }
  /* upbeat synthwave for WORKS (bpm 116) and ABOUT (bpm 128): four-on-the-floor, rolling bass, arps */
  startSynthwave(bpm = 116, bright = 0) {
    const ctx = this.ctx;
    const bus = ctx.createGain();
    bus.gain.value = 0.0001;
    bus.connect(this.sfx);
    const wet = ctx.createGain();
    wet.gain.value = 0.45;
    bus.connect(wet).connect(this.reverb);
    bus.gain.setTargetAtTime(0.75, ctx.currentTime, 0.4);
    const n = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const prog = bright ? [[64, 68, 71], [61, 64, 68], [57, 61, 64], [59, 63, 66]] : [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]; // E C#m A B  |  Am F C G
    const beat = 60 / bpm, s16 = beat / 4;
    let step = 0, next = ctx.currentTime + 0.1;
    const env = (node, t, a, peak, d) => { node.gain.setValueAtTime(0.0001, t); node.gain.exponentialRampToValueAtTime(peak, t + a); node.gain.exponentialRampToValueAtTime(0.0001, t + a + d); };
    const voice = (type, f, t, a, peak, d, cutoff) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.setValueAtTime(cutoff, t);
      lp.frequency.exponentialRampToValueAtTime(Math.max(200, cutoff * 0.3), t + a + d);
      const g = ctx.createGain();
      env(g, t, a, peak, d);
      o.connect(lp).connect(g).connect(bus);
      o.start(t);
      o.stop(t + a + d + 0.05);
    };
    const tick = () => {
      while (next < ctx.currentTime + 0.4) {
        const t = next, bar = Math.floor(step / 16), s = step % 16;
        const ch = prog[bar % prog.length];
        if (s % 4 === 0) { // kick
          const o = ctx.createOscillator();
          o.frequency.setValueAtTime(140, t);
          o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
          const g = ctx.createGain();
          env(g, t, 0.003, 0.5, 0.2);
          o.connect(g).connect(bus);
          o.start(t);
          o.stop(t + 0.25);
        }
        if (s === 4 || s === 12) { // clap
          const nn = this.src();
          const bp = ctx.createBiquadFilter();
          bp.type = "bandpass";
          bp.frequency.value = 1600;
          const g = ctx.createGain();
          env(g, t, 0.003, 0.22, 0.14);
          nn.connect(bp).connect(g).connect(bus);
          nn.start(t);
          nn.stop(t + 0.2);
        }
        if (s % 4 === 2) { // open hat
          const nn = this.src();
          const hp = ctx.createBiquadFilter();
          hp.type = "highpass";
          hp.frequency.value = 7000;
          const g = ctx.createGain();
          env(g, t, 0.002, 0.05, 0.09);
          nn.connect(hp).connect(g).connect(bus);
          nn.start(t);
          nn.stop(t + 0.12);
        }
        voice("sawtooth", n(ch[0] - 24), t, 0.004, s % 2 ? 0.07 : 0.11, s16 * 0.9, 900); // rolling 16th bass
        if (s % 2 === 0) voice("square", n(ch[(s / 2) % 3] + 12 + (s >= 8 ? 12 : 0)), t, 0.003, 0.035, s16 * 1.6, 4200); // arp
        if (s === 0) ch.forEach((m) => voice("sawtooth", n(m), t, 0.25, 0.02, beat * 3.6, 2400)); // pad stab
        next += s16;
        step++;
      }
    };
    tick();
    const id = setInterval(tick, 100);
    return { stop: () => { clearInterval(id); bus.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.2); } };
  }
  boing(k = 1) {
    // slime jump: a rubbery upward "boing"
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(180 * k, t);
    o.frequency.exponentialRampToValueAtTime(520 * k, t + 0.09);
    o.frequency.exponentialRampToValueAtTime(380 * k, t + 0.22);
    const g = ctx.createGain();
    this.env(g, t, 0.008, 0.08, 0.22);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 28;
    const lg = ctx.createGain();
    lg.gain.value = 25 * k;
    lfo.connect(lg).connect(o.frequency);
    o.connect(g).connect(this.sfx);
    o.start(t);
    lfo.start(t);
    o.stop(t + 0.26);
    lfo.stop(t + 0.26);
  }
  /* ---------- ambient medieval music ---------- */
  pluck(freq, t, vol = 0.08, dest = this.musicBus) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(4000, t);
    lp.frequency.exponentialRampToValueAtTime(700, t + 1.2);
    for (const [m, a] of [[1, 1], [2, 0.35], [3, 0.12]]) {
      const o = ctx.createOscillator();
      o.type = m === 1 ? "triangle" : "sine";
      o.frequency.value = freq * m;
      const og = ctx.createGain();
      og.gain.value = a;
      o.connect(og).connect(lp);
      o.start(t);
      o.stop(t + 2.5);
    }
    lp.connect(g);
    g.connect(dest);
    g.connect(this.reverb);
  }
  /* ---------- uplifting game-exploration theme (D major, ~84 bpm, lush reverb) ---------- */
  startMusic() {
    const ctx = this.ctx;
    const bus = ctx.createGain();
    bus.gain.value = 0.9;
    bus.connect(this.musicBus);
    const wet = ctx.createGain();
    wet.gain.value = 0.85; // big hall reverb
    bus.connect(wet).connect(this.reverb);
    const n = (m) => 440 * Math.pow(2, (m - 69) / 12);
    // I – V – vi – IV  (D  A  Bm  G), then IV – I – V – V for variety
    const prog = [[62, 66, 69], [57, 61, 64], [59, 62, 66], [55, 59, 62], [55, 59, 62], [62, 66, 69], [57, 61, 64], [57, 61, 64]];
    const scale = [62, 64, 66, 69, 71, 74, 76, 78, 81];
    const beat = 60 / 84;
    let bar = 0, next = ctx.currentTime + 0.2;
    const tone = (freq, t, dur, vol, type = "sine", attack = 0.01, dest = bus) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(dest);
      o.start(t);
      o.stop(t + dur + 0.05);
      return o;
    };
    const flute = (freq, t, dur) => {
      const o = tone(freq, t, dur, 0.05, "sine", 0.08);
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5.2;
      const lg = ctx.createGain();
      lg.gain.value = freq * 0.006;
      lfo.connect(lg).connect(o.frequency);
      lfo.start(t);
      lfo.stop(t + dur);
    };
    const motif = [0, 2, 3, 2, 4, 3, 2, 1];
    const schedule = () => {
      while (next < ctx.currentTime + 1.2) {
        const ch = prog[bar % prog.length];
        const t0 = next;
        // warm string pad
        ch.forEach((m) => {
          tone(n(m - 12), t0, beat * 4.2, 0.022, "triangle", 0.6);
          tone(n(m), t0, beat * 4.2, 0.014, "sawtooth", 0.8);
        });
        // soft bass
        tone(n(ch[0] - 24), t0, beat * 1.8, 0.09, "sine", 0.02);
        tone(n(ch[0] - 24), t0 + beat * 2, beat * 1.8, 0.07, "sine", 0.02);
        // harp arpeggio (8ths)
        for (let k = 0; k < 8; k++) {
          const m = ch[k % 3] + (k >= 3 ? 12 : 0) + (k === 7 ? 12 : 0);
          this.pluck(n(m), t0 + k * beat * 0.5, 0.045 + (k === 0 ? 0.02 : 0), bus);
        }
        // flute melody: a gentle phrase every other bar
        if (bar % 2 === 0) {
          const base = scale.indexOf(ch[1]) >= 0 ? scale.indexOf(ch[1]) : 2;
          for (let k = 0; k < 4; k++) {
            if (Math.random() < 0.15) continue;
            const idx = Math.min(scale.length - 1, Math.max(0, base + motif[(bar / 2 + k) % motif.length] - 1));
            flute(n(scale[idx] + 12), t0 + k * beat, beat * (k === 3 ? 1.8 : 0.95));
          }
        }
        // light percussion: frame drum on 1, shaker on the off-beats
        tone(90, t0, 0.25, 0.08, "sine", 0.003);
        for (let k = 0; k < 4; k++) {
          const s = this.src();
          const hp = ctx.createBiquadFilter();
          hp.type = "highpass";
          hp.frequency.value = 6000;
          const g = ctx.createGain();
          const tt = t0 + (k + 0.5) * beat;
          g.gain.setValueAtTime(0.0001, tt);
          g.gain.exponentialRampToValueAtTime(0.012, tt + 0.005);
          g.gain.exponentialRampToValueAtTime(0.0001, tt + 0.08);
          s.connect(hp).connect(g).connect(bus);
          s.start(tt);
          s.stop(tt + 0.1);
        }
        next += beat * 4;
        bar++;
      }
    };
    schedule();
    this.musicTimer = setInterval(schedule, 250);
  }

  toggle() {
    this.on = !this.on;
    if (this.ctx) this.master.gain.setTargetAtTime(this.on ? 0.85 : 0, this.ctx.currentTime, 0.1);
    return this.on;
  }
}
