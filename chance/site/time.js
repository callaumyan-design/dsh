// 缓动和时间线：不依赖 three，3D 版和平面版的机器都用。
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const span = (t, a, b) => clamp((t - a) / (b - a));
export const mix = (a, b, k) => a + (b - a) * k;
export const smooth = (x) => x * x * (3 - 2 * x);
export const ease = {
  io: (x) => (x < 0.5 ? 4 * x ** 3 : 1 - ((2 - 2 * x) ** 3) / 2),
  out: (x) => 1 - (1 - x) ** 3,
  in: (x) => x ** 3,
  back: (x) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2,
};

/** 一段从 0 走到 end 的时间。cues 是 [时刻, 函数]，走到就执行；跳过时不补放。 */
export class Timeline {
  constructor() { this.t = 0; this.end = 0; this.rate = 1; this.cues = []; }
  get running() { return this.t < this.end; }
  start(end, cues = []) {
    this.t = 0;
    this.end = end;
    this.cues = cues.map(([at, fn]) => ({ at, fn }));
    return new Promise((done) => { this.done = done; });
  }
  tick(dt) {
    if (!this.running) return;
    this.t = Math.min(this.end, this.t + dt * this.rate);
    this.cues = this.cues.filter((c) => { if (c.at > this.t) return true; c.fn(); return false; });
    if (!this.running) this.finish();
  }
  finish() { this.t = this.end; this.cues = []; this.done?.(); this.done = null; }
}
