// 所有声音都是现场合成的，没有音频文件。
let ac, master, wet, noiseBuf;
let on = true;

function unlock() {
  if (!on) return;
  if (!ac) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    master = ac.createGain();
    master.gain.value = 0.55;
    const comp = ac.createDynamicsCompressor();
    master.connect(comp).connect(ac.destination);

    noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // 混响：一段指数衰减的噪声
    const len = ac.sampleRate * 2.6, ir = ac.createBuffer(2, len, ac.sampleRate);
    for (let c = 0; c < 2; c++) {
      const x = ir.getChannelData(c);
      for (let i = 0; i < len; i++) x[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3.2;
    }
    wet = ac.createConvolver();
    wet.buffer = ir;
    const g = ac.createGain();
    g.gain.value = 0.35;
    wet.connect(g).connect(master);
  }
  if (ac.state === 'suspended') ac.resume().catch(() => {});
}

const ready = () => on && ac && ac.state === 'running';

function env(gain, decay, at, attack = 0.001) {
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
  return g;
}

function noise({ f, q = 1, decay = 0.05, gain = 0.3, delay = 0, type = 'bandpass', to, verb = 0 }) {
  if (!ready()) return;
  const at = ac.currentTime + delay, src = ac.createBufferSource(), fl = ac.createBiquadFilter();
  src.buffer = noiseBuf;
  src.loop = true;
  fl.type = type;
  fl.frequency.setValueAtTime(f, at);
  if (to) fl.frequency.exponentialRampToValueAtTime(to, at + decay);
  fl.Q.value = q;
  const g = env(gain, decay, at);
  src.connect(fl).connect(g).connect(master);
  if (verb) g.connect(wet);
  src.start(at, Math.random() * 0.8);
  src.stop(at + decay + 0.1);
}

function tone({ f, to, decay = 0.2, gain = 0.2, delay = 0, type = 'sine', verb = 0, attack = 0.002 }) {
  if (!ready()) return;
  const at = ac.currentTime + delay, o = ac.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, at);
  if (to) o.frequency.exponentialRampToValueAtTime(to, at + decay * 0.7);
  const g = env(gain, decay, at, attack);
  o.connect(g).connect(master);
  if (verb) g.connect(wet);
  o.start(at);
  o.stop(at + decay + attack + 0.1);
}

const SCALE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.7, 1318.5, 1568, 1760];
const rnd = (a, b) => a + Math.random() * (b - a);

export const sound = {
  get on() { return on; },
  set on(v) { on = v; if (!v && ac) ac.suspend().catch(() => {}); else if (v) unlock(); },
  unlock,
  /** 骰子碰撞，v 是撞击力度 0–1 */
  dice(v) {
    noise({ f: rnd(1900, 3400), q: 2.5, decay: 0.03 + v * 0.03, gain: 0.7 * v });
    tone({ f: rnd(700, 1200), decay: 0.045, gain: 0.25 * v, type: 'triangle' });
    noise({ f: 220, q: 0.8, decay: 0.07, gain: 0.5 * v });
  },
  whoosh(gain = 0.12, d = 0.5) { noise({ f: 300, to: 1400, q: 0.7, decay: d, gain }); },
  /** 竹签相碰 */
  wood(v) { for (let i = 0; i < 4; i++) noise({ f: rnd(900, 2300), q: 9, decay: rnd(0.02, 0.06), gain: 0.9 * v, delay: rnd(0, 0.06) }); },
  tap(v = 1) { noise({ f: 1300, q: 6, decay: 0.08, gain: 0.8 * v }); noise({ f: 420, q: 3, decay: 0.1, gain: 0.6 * v }); },
  /** 翻点：一帧里翻了 n 个 */
  ticks(n) { if (n) noise({ f: rnd(3200, 5200), q: 1.2, decay: 0.018, gain: Math.min(0.22, 0.02 * Math.sqrt(n)) }); },
  drop(v = 1) { tone({ f: rnd(420, 620), to: rnd(1100, 1500), decay: 0.13, gain: 0.22 * v, verb: 1 }); tone({ f: 110, to: 60, decay: 0.3, gain: 0.25 * v }); },
  stamp() { noise({ f: 180, q: 0.7, decay: 0.12, gain: 1, type: 'lowpass' }); tone({ f: 95, to: 45, decay: 0.2, gain: 0.6 }); },
  gather(d) { tone({ f: 70, to: 420, decay: d, gain: 0.12, attack: d * 0.8, verb: 1 }); noise({ f: 200, to: 3000, q: 1.5, decay: d, gain: 0.05, verb: 1 }); },
  boom() { tone({ f: 120, to: 28, decay: 1.5, gain: 0.7, verb: 1 }); noise({ f: 2400, to: 160, q: 0.6, decay: 1.1, gain: 0.35, verb: 1 }); },
  star() { tone({ f: SCALE[Math.floor(rnd(3, 10))] * 2, decay: rnd(0.4, 1), gain: 0.028, verb: 1 }); },
  pop(v = 1) { tone({ f: rnd(240, 420), to: rnd(120, 200), decay: 0.06, gain: 0.22 * v, type: 'triangle' }); },
  air(d) { noise({ f: 500, q: 0.4, decay: d, gain: 0.07, type: 'lowpass' }); },
  /** 揭晓 */
  chime(n = 0) {
    const r = SCALE[n % 5];
    [1, 1.5, 2, 2.5].forEach((k, i) => tone({ f: r * k, decay: 1.5 - i * 0.2, gain: 0.07 / (i + 1), delay: i * 0.06, verb: 1 }));
  },
};
