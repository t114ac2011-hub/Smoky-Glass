"use strict";
/* =========================================================
   AI 旋律：依心情測驗結果生成一段 8 小節、可循環的旋律
   - 心情原型決定音階、音色、殘響；心情向量決定速度、音符密度、跳音
   - 旋律採 A A' B A'' 的樂句結構，最後回到主音，聽起來像一首完整的小曲
   - 用 Web Audio 即時合成，不需要任何音檔
   ========================================================= */
(function () {
  /* ---------- 音樂素材 ---------- */
  const SCALES = {
    major: { n: [0, 2, 4, 5, 7, 9, 11], name: "大調" },
    minor: { n: [0, 2, 3, 5, 7, 8, 10], name: "小調" },
    dorian: { n: [0, 2, 3, 5, 7, 9, 10], name: "多利安調式" },
    phrygian: { n: [0, 1, 3, 5, 7, 8, 10], name: "弗里幾亞調式" },
    lydian: { n: [0, 2, 4, 6, 7, 9, 11], name: "利底亞調式" },
    majPenta: { n: [0, 2, 4, 7, 9], name: "大調五聲" },
    minPenta: { n: [0, 3, 5, 7, 10], name: "小調五聲" },
    wholetone: { n: [0, 2, 4, 6, 8, 10], name: "全音階" },
    yo: { n: [0, 2, 5, 7, 9], name: "日式陽音階" },
  };
  const TIMBRES = { sine: "柔和正弦", epiano: "電鋼琴", pluck: "撥弦", bell: "玻璃鐘聲", square: "復古方波", saw: "合成鋸齒", koto: "古箏撥奏" };
  const KEYS = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];

  /* 每種心情原型的音樂個性 */
  const STYLE = {
    fog:     { scales: ["minPenta", "dorian"], timbre: ["sine", "bell"], oct: 5, reverb: .6, delay: .1, hats: false },
    hearth:  { scales: ["major", "majPenta"], timbre: ["epiano"], oct: 5, reverb: .35, delay: .05, hats: false },
    soda:    { scales: ["majPenta", "major"], timbre: ["pluck", "square"], oct: 5, reverb: .25, delay: .2, hats: true },
    storm:   { scales: ["phrygian", "minor"], timbre: ["saw"], oct: 4, reverb: .3, delay: .25, hats: true },
    rain:    { scales: ["minor", "minPenta"], timbre: ["bell", "epiano"], oct: 5, reverb: .55, delay: .15, hats: false },
    neon:    { scales: ["wholetone", "lydian"], timbre: ["square", "saw"], oct: 5, reverb: .3, delay: .3, hats: true },
    frost:   { scales: ["lydian", "majPenta"], timbre: ["bell"], oct: 6, reverb: .65, delay: .15, hats: false },
    blossom: { scales: ["yo", "majPenta"], timbre: ["koto", "pluck"], oct: 5, reverb: .4, delay: .1, hats: false },
  };

  /* 可重現的亂數（同一個 seed 會得到同一段旋律） */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const STEPS = 64; /* 8 小節 × 8 個八分音符 */

  /* ---------- 生成 ---------- */
  function generate(base, seed = Math.floor(Math.random() * 1e9)) {
    const rng = mulberry32(seed);
    const r = (a, b) => a + rng() * (b - a);
    const pick = (arr) => arr[Math.floor(rng() * arr.length)];
    const v = (base && base.vector) || { energy: 0, valence: 0, warmth: 0, chaos: 0, vivid: 0 };
    const style = STYLE[base && base.mood && base.mood.id] || STYLE.fog;

    const scaleKey = pick(style.scales);
    const scale = SCALES[scaleKey].n;
    const n = scale.length;
    const rootPc = Math.floor(rng() * 12);
    const bpm = Math.round(Math.min(144, Math.max(60, 66 + (v.energy + 1) * 35 + r(-6, 6))));
    const density = Math.min(.85, Math.max(.25, .42 + v.energy * .22 + v.chaos * .1 + r(-.05, .05)));
    const leap = Math.min(.5, Math.max(.05, .14 + v.chaos * .22));
    const timbre = pick(style.timbre);

    /* 2 小節的動機 */
    function motif(startDeg, steps = 16) {
      const out = [];
      let deg = startDeg, s = 0;
      while (s < steps) {
        if (rng() < density || s === 0) {
          const durs = v.energy > .3 ? [1, 1, 1, 2, 2, 3] : v.energy < -.3 ? [2, 2, 3, 4, 4, 6] : [1, 2, 2, 3, 4];
          const dur = Math.min(pick(durs), steps - s);
          out.push({ s, deg, dur, vel: r(.55, .95) * (s % 4 === 0 ? 1 : .85) });
          const big = rng() < leap;
          const delta = big ? pick([-5, -4, -3, 3, 4, 5]) : pick([-2, -1, -1, 0, 1, 1, 2]);
          deg = Math.max(-2, Math.min(n * 2, deg + delta));
          s += dur;
        } else s += 1;
      }
      return out;
    }
    const shift = (arr, off) => arr.map((x) => ({ ...x, s: x.s + off }));
    const A = motif(Math.floor(r(0, n)));
    const half = A.filter((x) => x.s < 8);
    const A2 = half.concat(motif(A[A.length - 1].deg, 8).map((x) => ({ ...x, s: x.s + 8 })));
    const B = motif(Math.floor(r(n * .5, n * 1.5)));
    const A3 = half.concat([{ s: 8, deg: n, dur: 4, vel: .8 }, { s: 12, deg: 0 + (rng() < .5 ? n : 0), dur: 4, vel: .9 }]);
    const notes = [...A, ...shift(A2, 16), ...shift(B, 32), ...shift(A3, 48)];

    /* 和弦進行（每 2 小節一個和弦）：開心偏 I–V–vi–IV，低落偏 i–VI–III–VII */
    const prog = v.valence > .2 ? [0, 4, 5, 3] : v.valence < -.2 ? [0, 5, 2, 6] : [0, 3, 4, 0];

    return {
      seed, scale: scaleKey, rootPc, bpm, timbre, density, notes,
      prog: prog.map((d) => d % n),
      oct: style.oct, reverb: style.reverb, delay: style.delay,
      hats: style.hats && v.energy > 0,
      name: `${KEYS[rootPc]} ${SCALES[scaleKey].name}・${bpm} BPM・${TIMBRES[timbre]}`,
    };
  }

  /* 音階級數 → MIDI 音高 */
  function midiOf(mel, deg, octave) {
    const sc = SCALES[mel.scale].n, n = sc.length;
    const o = Math.floor(deg / n), i = ((deg % n) + n) % n;
    return 12 * (octave + 1) + mel.rootPc + 12 * o + sc[i];
  }
  const hz = (m) => 440 * Math.pow(2, (m - 69) / 12);

  /* ---------- 合成器 ---------- */
  let ctx = null, master, comp, leadBus, padBus, reverb, revGain, delay, delayFb, delayGain, noiseBuf;
  let volume = .7, intensity = .6;
  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = volume;
    comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
    leadBus = ctx.createGain(); leadBus.gain.value = intensity;
    padBus = ctx.createGain(); padBus.gain.value = .8;
    leadBus.connect(master); padBus.connect(master);
    /* 殘響：用衰減的雜訊做脈衝響應 */
    reverb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 2.8), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    reverb.buffer = ir;
    revGain = ctx.createGain(); revGain.gain.value = .4;
    reverb.connect(revGain).connect(master);
    /* 延遲回音 */
    delay = ctx.createDelay(2); delayFb = ctx.createGain(); delayFb.gain.value = .32;
    delayGain = ctx.createGain(); delayGain.gain.value = .15;
    delay.connect(delayFb).connect(delay); delay.connect(delayGain).connect(master);
    leadBus.connect(reverb); padBus.connect(reverb); leadBus.connect(delay);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * .2, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    return ctx;
  }

  function env(g, t, a, peak, dec, end) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, .0002), t + a);
    g.gain.exponentialRampToValueAtTime(.0001, t + a + dec);
    return t + a + dec + (end || .05);
  }
  function osc(type, f, t, stop, dest) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
    o.connect(dest); o.start(t); o.stop(stop); return o;
  }

  /* 主旋律的各種音色 */
  function lead(kind, t, f, dur, vel, bus = leadBus) {
    const g = ctx.createGain(); g.connect(bus);
    const p = .16 * vel;
    switch (kind) {
      case "sine": { const end = env(g, t, .03, p, dur * .95 + .3); osc("sine", f, t, end, g); osc("sine", f * 2, t, end, g).detune.value = 3; break; }
      case "epiano": {
        const end = env(g, t, .005, p, Math.max(.6, dur * 1.2));
        const mg = ctx.createGain(); mg.gain.setValueAtTime(f * 1.2, t); mg.gain.exponentialRampToValueAtTime(1, t + .5);
        const m = osc("sine", f * 1, t, end, mg); const c = osc("sine", f, t, end, g); mg.connect(c.frequency); m.connect(mg); break;
      }
      case "pluck": {
        const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(5000, t); lp.frequency.exponentialRampToValueAtTime(700, t + .35); lp.connect(g);
        const end = env(g, t, .004, p * 1.1, .55); osc("triangle", f, t, end, lp); osc("square", f, t, end, lp).detune.value = 5; break;
      }
      case "bell": {
        const end = env(g, t, .004, p * 1.1, 2.2);
        const mg = ctx.createGain(); mg.gain.setValueAtTime(f * 2.2, t); mg.gain.exponentialRampToValueAtTime(1, t + 1.6);
        const m = ctx.createOscillator(); m.frequency.value = f * 3.5; m.connect(mg); m.start(t); m.stop(end);
        const c = osc("sine", f, t, end, g); mg.connect(c.frequency); break;
      }
      case "square": {
        const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1800; lp.connect(g);
        const end = env(g, t, .01, p * .6, dur * .8 + .1); osc("square", f, t, end, lp); break;
      }
      case "saw": {
        const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.Q.value = 6;
        lp.frequency.setValueAtTime(400, t); lp.frequency.exponentialRampToValueAtTime(2600, t + .06); lp.frequency.exponentialRampToValueAtTime(700, t + dur * .9 + .1); lp.connect(g);
        const end = env(g, t, .01, p * .55, dur * .9 + .15); osc("sawtooth", f, t, end, lp); osc("sawtooth", f, t, end, lp).detune.value = -8; break;
      }
      case "koto": {
        const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.setValueAtTime(4200, t); lp.frequency.exponentialRampToValueAtTime(900, t + .5); lp.connect(g);
        const end = env(g, t, .003, p * 1.2, .9);
        const o = osc("triangle", f * 1.01, t, end, lp); o.frequency.exponentialRampToValueAtTime(f, t + .08);
        osc("sawtooth", f, t, end, lp).detune.value = 4; break;
      }
    }
  }
  function pad(t, freqs, dur) {
    const g = ctx.createGain(); g.connect(padBus);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 1100; lp.connect(g);
    g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.035, t + .8);
    g.gain.setValueAtTime(.035, t + dur - .4); g.gain.exponentialRampToValueAtTime(.0001, t + dur + .8);
    for (const f of freqs) { osc("triangle", f, t, t + dur + 1, lp).detune.value = -6; osc("sine", f, t, t + dur + 1, lp).detune.value = 6; }
  }
  function bass(t, f, dur) {
    const g = ctx.createGain(); g.connect(padBus);
    const end = env(g, t, .02, .12, dur);
    osc("sine", f, t, end, g); osc("triangle", f, t, end, g);
  }
  function hat(t, vel) {
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 7000;
    const g = ctx.createGain(); s.connect(hp).connect(g).connect(master);
    env(g, t, .002, .05 * vel, .06); s.start(t); s.stop(t + .12);
  }

  /* ---------- 播放（提前排程，循環播放） ---------- */
  let cur = null, timer = null, nextTime = 0, step = 0, byStep = null, playing = false;
  const listeners = new Set();
  const notify = () => listeners.forEach((f) => { try { f(playing, cur); } catch {} });

  function index(mel) {
    byStep = Array.from({ length: STEPS }, () => []);
    for (const nt of mel.notes) if (nt.s < STEPS) byStep[nt.s].push(nt);
  }
  function configure(mel) {
    const t = ctx.currentTime;
    revGain.gain.setTargetAtTime(mel.reverb, t, .3);
    delayGain.gain.setTargetAtTime(mel.delay, t, .3);
    delay.delayTime.setTargetAtTime((60 / mel.bpm / 2) * 3, t, .05);
  }
  function scheduleStep(st, t, stepT) {
    const mel = cur;
    for (const nt of byStep[st]) lead(mel.timbre, t, hz(midiOf(mel, nt.deg, mel.oct)), nt.dur * stepT, nt.vel);
    if (st % 16 === 0) {
      const d = mel.prog[(st / 16) % mel.prog.length];
      pad(t, [0, 2, 4].map((k) => hz(midiOf(mel, d + k, mel.oct - 2))), 16 * stepT);
    }
    if (st % 8 === 0 || (st % 8 === 4 && mel.bpm > 90)) {
      const d = mel.prog[Math.floor(st / 16) % mel.prog.length];
      bass(t, hz(midiOf(mel, d, mel.oct - 3)), (mel.bpm > 90 ? 4 : 8) * stepT * .9);
    }
    if (mel.hats && st % 2 === 1) hat(t, st % 4 === 3 ? 1 : .6);
  }
  function tick() {
    if (!cur || !ctx) return;
    const stepT = 60 / cur.bpm / 2;
    while (nextTime < ctx.currentTime + .15) {
      scheduleStep(step, nextTime, stepT);
      nextTime += stepT;
      step = (step + 1) % STEPS;
    }
  }

  function play(mel) {
    if (!mel || !ensure()) return false;
    if (ctx.state === "suspended") ctx.resume();
    const changed = !cur || cur.seed !== mel.seed || cur.name !== mel.name;
    cur = mel; index(mel); configure(mel);
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(volume, ctx.currentTime, .05);
    if (!playing || changed) { step = 0; nextTime = ctx.currentTime + .08; }
    if (!timer) timer = setInterval(tick, 25);
    playing = true; notify();
    return true;
  }
  function stop() {
    if (timer) { clearInterval(timer); timer = null; }
    if (ctx && master) { master.gain.cancelScheduledValues(ctx.currentTime); master.gain.setTargetAtTime(.0001, ctx.currentTime, .15); }
    playing = false; notify();
  }
  /* 換旋律：播放中就無縫切換 */
  function swap(mel) { if (playing) play(mel); else cur = mel; }

  function setVolume(v) { volume = v; if (ctx && playing) master.gain.setTargetAtTime(v, ctx.currentTime, .05); }
  /* 噴煙時旋律變明顯，停下來時退到背景 */
  function setIntensity(x) {
    const v = .45 + .55 * Math.max(0, Math.min(1, x));
    if (Math.abs(v - intensity) < .01) return;
    intensity = v;
    if (ctx) leadBus.gain.setTargetAtTime(v, ctx.currentTime, .4);
  }
  /* 開始噴煙時的一聲鐘音 */
  function accent() {
    if (!playing || !cur || !ctx) return;
    const deg = Math.floor(Math.random() * SCALES[cur.scale].n.length) + SCALES[cur.scale].n.length;
    lead("bell", ctx.currentTime + .02, hz(midiOf(cur, deg, cur.oct)), .5, .5);
  }
  /* 使用者有操作時才能開啟聲音（瀏覽器規定） */
  function unlock() { if (ensure() && ctx.state === "suspended") ctx.resume(); }

  window.SGMusic = {
    generate, play, stop, swap, setVolume, setIntensity, accent, unlock,
    isPlaying: () => playing, current: () => cur,
    canPlay: () => !!(ctx && ctx.state === "running"),
    onChange: (f) => listeners.add(f),
  };
})();
