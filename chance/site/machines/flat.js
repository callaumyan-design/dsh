// 平面版：浏览器用不了 WebGL 时，六台机器都改用普通画布来演，不依赖 three。
import { SOLIDS, dot, relabel } from '../solids.js';
import { STEP, simulate } from '../throw.js';
import { digitsOf, hanzi } from '../rng.js';
import { Timeline, clamp, ease, mix, span } from '../time.js';

const TAU = Math.PI * 2;
const SONG = '"Song", "Songti SC", serif', BRUSH = '"Brush", STKaiti, KaiTi, serif';
const sheet = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

// —— 四元数，[x, y, z, w] ——
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const spin = (x, y, z, a) => { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)]; };
function turn(q, v) {
  const [x, y, z, w] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}
function qslerp(a, b, t) {
  let c = a.reduce((s, x, i) => s + x * b[i], 0), k = 1;
  if (c < 0) { c = -c; k = -1; }
  const w = Math.acos(Math.min(1, c)), s = Math.sin(w), [p, r] = s < 1e-4 ? [1 - t, t] : [Math.sin((1 - t) * w) / s, Math.sin(t * w) / s];
  return a.map((x, i) => x * p + b[i] * r * k);
}
/** 三行互相垂直的单位向量组成的旋转矩阵 → 四元数 */
function qfrom([a, b, c]) {
  const t = a[0] + b[1] + c[2];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return [(c[1] - b[2]) / s, (a[2] - c[0]) / s, (b[0] - a[1]) / s, s / 4]; }
  if (a[0] > b[1] && a[0] > c[2]) { const s = Math.sqrt(1 + a[0] - b[1] - c[2]) * 2; return [s / 4, (a[1] + b[0]) / s, (a[2] + c[0]) / s, (c[1] - b[2]) / s]; }
  if (b[1] > c[2]) { const s = Math.sqrt(1 + b[1] - a[0] - c[2]) * 2; return [(a[1] + b[0]) / s, s / 4, (b[2] + c[1]) / s, (a[2] - c[0]) / s]; }
  const s = Math.sqrt(1 + c[2] - a[0] - b[1]) * 2;
  return [(a[2] + c[0]) / s, (b[2] + c[1]) / s, s / 4, (b[0] - a[1]) / s];
}
function hull(p) {
  p = [...p].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (l) => { const h = []; for (const q of l) { while (h.length > 1 && (h.at(-1)[0] - h.at(-2)[0]) * (q[1] - h.at(-2)[1]) <= (h.at(-1)[1] - h.at(-2)[1]) * (q[0] - h.at(-2)[0])) h.pop(); h.push(q); } h.pop(); return h; };
  return [...half(p), ...half(p.reverse())];
}
const path = (g, pts) => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); };

// —— 骰子：和 3D 版同一套物理，自己投影、自己上色 ——
function dice({ g, sound }) {
  const PIPS = { 1: [[0, 0]], 2: [[-1, 1], [1, -1]], 3: [[-1, 1], [0, 0], [1, -1]], 4: [[-1, 1], [1, 1], [-1, -1], [1, -1]], 5: [[-1, 1], [1, 1], [0, 0], [-1, -1], [1, -1]], 6: [[-1, 1], [1, 1], [-1, 0], [1, 0], [-1, -1], [1, -1]] };
  const LOOK = [[[206, 22, 50], '#fff0dc'], [[250, 236, 216], '#8d0a20']];
  // 镜头在斜上方；cam 把世界方向转成“右、上、朝向镜头”
  const up = [0, 0.436, -0.9], back = [0, 0.9, 0.436], cam = qfrom([[1, 0, 0], up, back]);
  const lamp = [-0.42, 0.62, 0.66];
  let v, f, D, mx, my, list = [], roll, sides;
  const sidesFor = (s) => (s.min >= 1 && s.max <= 6 ? 6 : s.min >= 1 && s.max <= 20 ? 20 : 10);
  const per = (s) => (sidesFor(s) === 10 ? String(s.max).length : 1);
  const at = (p) => { const k = f / (D - p[2]); return [mx + p[0] * k, my - p[1] * k]; };
  function body(d, p, q, size) {
    const S = SOLIDS[sides], P = S.verts.map((x) => { const r = turn(q, x); return [p[0] + r[0] * size, p[1] + r[1] * size, p[2] + r[2] * size]; });
    const eye = [-p[0], -p[1], D - p[2]];
    S.faces.forEach((face, i) => {
      const n = turn(q, face.n), c0 = turn(q, face.c), c = [p[0] + c0[0] * size, p[1] + c0[1] * size, p[2] + c0[2] * size];
      if (dot(n, [eye[0] - c0[0] * size, eye[1] - c0[1] * size, eye[2] - c0[2] * size]) <= 0) return;
      const [rgb, ink] = LOOK[d.look], lit = 0.5 + 0.62 * Math.max(0, dot(n, lamp)), fill = `rgb(${rgb.map((x) => Math.min(255, x * lit) | 0)})`;
      const poly = face.idx.map((j) => at(P[j]));
      path(g, poly);
      g.fillStyle = g.strokeStyle = fill; g.lineJoin = 'round'; g.lineWidth = size * f / D * 0.09; g.stroke(); g.fill();
      const L = d.labels[i], o = at(c), unitAt = (dir) => { const r = turn(q, dir); const e = at([c[0] + r[0] * size, c[1] + r[1] * size, c[2] + r[2] * size]); return [e[0] - o[0], e[1] - o[1]]; };
      const R = unitAt(L.right), U = unitAt(L.up);
      g.save();
      g.transform(R[0] / 100, R[1] / 100, -U[0] / 100, -U[1] / 100, o[0], o[1]);
      g.fillStyle = ink;
      if (sides === 6) for (const [x, y] of PIPS[L.value]) { g.beginPath(); g.arc(x * 38, -y * 38, L.value === 1 ? 24 : 15, 0, TAU); g.fill(); }
      else { const px = sides === 20 ? 58 : 100; g.font = `800 ${px}px Bodoni, Didot, serif`; g.textAlign = 'center'; g.fillText(L.value, 0, px * 0.36); if (L.value === 6 || L.value === 9) g.fillRect(-px * 0.2, px * 0.45, px * 0.4, px * 0.05); }
      g.restore();
    });
  }
  const T = () => roll.duration;
  return {
    batch: (n, s) => n * per(s) <= 10,
    layout(nv) { v = nv; D = 24; mx = v.w / 2; my = v.top + v.fh / 2; f = Math.min((v.w / 8.4) * D, (v.fh / 7) * D); },
    set(values, s) {
      sides = sidesFor(s);
      const k = per(s), S = SOLIDS[sides], faces = values.flatMap((n) => (sides === 10 ? digitsOf(n, k) : [n]));
      roll = simulate(sides, faces.length, { x: clamp((v.w / f) * D * 0.5 - 1.4, 1.8, 7), z: clamp((v.fh / f) * D * 0.44, 1.8, 4) });
      list = faces.map((value, i) => {
        const m = relabel(S, value, roll.tops[i]), go = (x) => [0, 1, 2].map((r) => dot(m.slice(r * 3, r * 3 + 3), x)), grp = Math.floor(i / k);
        const labels = S.faces.map((slot) => { const a = S.faces.find((x) => dot(go(x.n), slot.n) > 0.999); return { value: a.value, up: go(a.up), right: go(a.right) }; });
        const t = labels[roll.tops[i]], n = S.faces[roll.tops[i]].n;
        return { i, look: grp % 2, grp, labels, idle: i % k < k - String(values[grp]).length, face: qfrom([t.right, t.up, n]) };
      });
      // 排队：每行放几个数字最大，就放几个
      const on = list.filter((d) => !d.idle), groups = [];
      for (const d of on) (groups[d.grp] ??= []).push(d);
      const wide = (l) => l.reduce((a, x) => a + x.length * 2.3, 0) + (l.length - 1) * 0.7, W = (v.w / f) * D * 0.92, H = (v.fh / f) * D * 0.86;
      let best = null;
      for (let row = 1; row <= groups.length; row++) {
        const rows = Array.from({ length: Math.ceil(groups.length / row) }, (_, i) => groups.slice(i * row, i * row + row)), k2 = Math.min(W / Math.max(...rows.map(wide)), H / (rows.length * 2.7), 2.1);
        if (!best || k2 > best.k) best = { k: k2, rows };
      }
      let n = 0;
      best.rows.forEach((r, j) => { let x = -wide(r) / 2 + 1.15; for (const grp of r) { for (const d of grp) { d.seat = [x * best.k, ((best.rows.length - 1) / 2 - j) * 2.7 * best.k, 0]; d.size = best.k; d.n = n++; x += 2.3; } x += 0.7; } });
    },
    end: () => T() + 2 + list.length * 0.07,
    cues: () => roll.hits.map((h) => [0.2 + h.t, () => sound.dice(h.v)]),
    paint(t, time) {
      const tt = t - 0.2;
      if (tt < 0) return;
      const fr = clamp(tt / STEP, 0, roll.frames.length - 1), a = roll.frames[Math.floor(fr)], b = roll.frames[Math.ceil(fr)], k = fr % 1;
      const items = list.map((d) => {
        const o = d.i * 7, pos = [0, 1, 2].map((j) => mix(a[o + j], b[o + j], k)), q = qslerp([...a.slice(o + 3, o + 7)], [...b.slice(o + 3, o + 7)], k);
        const u = d.idle ? 0 : ease.io(span(tt, T() + 0.35 + d.n * 0.07, T() + 1.3 + d.n * 0.07)), out = d.idle ? 1 - ease.in(span(tt, T() + 0.4, T() + 0.85)) : 1;
        let p = turn(cam, pos), r = qmul(cam, q);
        if (u) {
          const tilt = qmul(spin(1, 0, 0, -0.16 + Math.sin(time * 0.8 + d.i) * 0.04), spin(0, 1, 0, 0.2 + Math.cos(time * 0.6 + d.i) * 0.06));
          p = p.map((x, j) => mix(x, d.seat[j], u)); p[1] += Math.sin(u * Math.PI) * 1.2 + Math.sin(time + d.i) * 0.05 * u;
          r = qslerp(r, qmul(tilt, d.face), u);
        }
        return { d, pos, q, p, r, u, size: u ? mix(1, d.size, u) : out };
      });
      for (const { pos, q, u } of items) {
        const size = 1, lift = u * 3;
        g.fillStyle = `rgba(60,0,14,${mix(0.42, 0.2, u)})`;
        path(g, hull(SOLIDS[sides].verts.map((x) => { const w = turn(q, x), y = pos[1] + w[1] * size + lift; return at(turn(cam, [pos[0] + w[0] * size + y * 0.5, 0, pos[2] + w[2] * size - y * 0.12])); })));
        g.fill();
      }
      for (const { d, p, r, size } of items.sort((x, y) => x.p[2] - y.p[2])) if (size > 0.01) body(d, p, r, size);
    },
  };
}

// —— 签筒 ——
function sticks({ g, sound }) {
  let v, n = 1, U, cx, base;
  const N = 9, jump = Array.from({ length: N }, (_, i) => ({ x: (i - (N - 1) / 2) / N, h: ((i * 5) % 7) / 7 }));
  function stick(w, h, chars) {
    const grd = g.createLinearGradient(-w / 2, 0, w / 2, 0);
    grd.addColorStop(0, '#dcbb7c'); grd.addColorStop(0.35, '#f3dda9'); grd.addColorStop(1, '#d3ae69');
    g.fillStyle = grd; g.beginPath(); g.roundRect(-w / 2, 0, w, h, [w * 0.2, w * 0.2, 0, 0]); g.fill();
    g.save(); g.clip(); g.fillStyle = '#c1331f'; g.fillRect(-w / 2, 0, w, w * 0.42); g.fillRect(-w / 2, w * 0.47, w, w * 0.035); g.restore();
    if (!chars) return;
    g.fillStyle = '#1d120a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let y = w * 0.86;
    const put = (c, s) => { g.font = `900 ${s}px ${SONG}`; y += s * 0.52; g.fillText(c, 0, y); y += s * 0.52; };
    put('第', w * 0.42); for (const c of chars) put(c, w * 0.8); put('签', w * 0.42);
  }
  return {
    layout(nv) { v = nv; U = Math.min(v.fh / 6.2, v.w / 6.6); cx = v.w / 2; base = v.top + v.fh * 0.5 + U * 2.7; },
    set(values) { n = values[0]; },
    end: () => 3.9,
    cues: () => [...Array.from({ length: 12 }, (_, i) => [0.4 + i * 0.15, () => sound.wood(0.35 + Math.random() * 0.5)]), [2.3, () => { sound.tap(); sound.whoosh(0.1, 0.8); }], [3.3, () => sound.tap(0.6)]],
    paint(t, time) {
      const E = span(t, 0.3, 0.6) * (1 - span(t, 2.1, 2.4)), sh = Math.sin(t * 21) * E, away = ease.io(span(t, 2.4, 3.5)), lean = ease.io(span(t, 0, 0.5)) * (1 - ease.io(span(t, 2.4, 3.2)));
      const tw = U * 2, th = U * 3.1, x = cx - away * Math.min(v.w * 0.22, U * 2.3), y = base - Math.abs(sh) * U * 0.3 - lean * U * 0.4, pop = ease.io(span(t, 0.7, 2.2)) * U * 1.7, fly = ease.io(span(t, 2.25, 3.4));
      g.fillStyle = 'rgba(20,66,58,.3)'; g.beginPath(); g.ellipse(x + U * 0.7, base, tw * 0.85, U * 0.28, 0, 0, TAU); g.fill();
      g.save(); g.translate(x, y); g.rotate(lean * 0.2 + sh * 0.07);
      jump.forEach((j, i) => { g.save(); g.translate(j.x * tw * 0.86, -th - U * (0.75 + j.h * 0.55) - Math.max(0, Math.sin(t * 21 + i * 2.1)) * E * U * 0.35); g.rotate(j.x * 0.3); stick(U * 0.46, U * 3.2); g.restore(); });
      if (!fly) { g.save(); g.translate(U * 0.12, -th - U * 0.7 - pop); stick(U * 0.46, U * 3.4); g.restore(); }
      const lac = g.createLinearGradient(-tw / 2, 0, tw / 2, 0);
      lac.addColorStop(0, '#7e130c'); lac.addColorStop(0.28, '#d23a2a'); lac.addColorStop(0.42, '#b32318'); lac.addColorStop(1, '#6d0f09');
      g.fillStyle = lac; g.beginPath(); g.roundRect(-tw / 2, -th, tw, th, U * 0.12); g.fill();
      g.fillStyle = '#3a0905'; g.fillRect(-tw / 2, -th + U * 0.26, tw, U * 0.1); g.fillRect(-tw / 2, -U * 0.36, tw, U * 0.1);
      g.fillStyle = '#f3e4c3'; g.fillRect(-U * 0.4, -th + U * 0.62, U * 0.8, U * 1.8);
      g.fillStyle = '#2a0704'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${U * 0.66}px ${BRUSH}`; g.fillText('偶', 0, -th + U * 1.08); g.fillText('得', 0, -th + U * 1.94);
      g.restore();
      if (fly) {
        const chars = [...hanzi(n)], w = Math.min(v.w * 0.3, (v.fh * 0.94) / (2.1 + chars.length * 0.84)), face = Math.cos((1 - fly) * Math.PI * 4);
        g.save();
        g.translate(mix(x + U * 0.12, cx + v.w * 0.1, fly), mix(y - th - U * 0.7 - pop, v.top + v.fh * 0.03, fly) - Math.sin(fly * Math.PI) * U * 1.1);
        g.rotate(0.035 + Math.sin(time * 0.6) * 0.006); g.scale(Math.max(0.05, Math.abs(face)), 1);
        const ww = mix(U * 0.46, w, fly); stick(ww, v.h, face > 0 && fly > 0.25 ? chars : null); g.restore();
      }
    },
  };
}

// —— 星群 ——
function stars({ g, sound }) {
  const N = 5200, TINT = ['#9cc4ff', '#dbe8ff', '#fff4e2', '#ffcf96', '#ff9a72'];
  const S = Array.from({ length: N }, (_, i) => { const core = Math.random() < 0.25, r = core ? Math.random() ** 2 * 0.2 : 0.1 + Math.random() ** 0.7 * 0.9; return { r, a: core ? Math.random() * TAU : (i % 2) * Math.PI + Math.log(r + 0.08) * 2.5 + (Math.random() + Math.random() - 1) * 0.8, b: Math.random() * TAU, d: 0.25 + Math.random() ** 0.6, w: Math.random(), s: Math.random() > 0.985 ? 3 : 1.2 + Math.random() * 1.3, c: Math.floor(Math.random() * 5), x: null, y: 0 }; });
  let v;
  return {
    layout(nv) { v = nv; },
    set(values) {
      const c = sheet(v.w, v.fh), q = c.getContext('2d', { willReadFrequently: true }), text = String(values[0]);
      q.font = '700 100px Outfit, sans-serif';
      const size = Math.min((v.w * 0.84) / q.measureText(text).width * 100, v.fh * 1.05, 520);
      q.font = `700 ${size}px Outfit, sans-serif`; q.textAlign = 'center'; q.fillText(text, c.width / 2, c.height / 2 + size * 0.35);
      const d = q.getImageData(0, 0, c.width, c.height).data, hit = [];
      for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) if (d[(y * c.width + x) * 4 + 3] > 120) hit.push([x, y]);
      const share = clamp((hit.length * 4) / 42000, 0.35, 0.82);
      for (const s of S) if (s.w < share && hit.length) { const p = hit[Math.floor(Math.random() * hit.length)]; s.x = p[0] + Math.random() * 2; s.y = v.top + p[1] + Math.random() * 2; } else s.x = null;
    },
    end: () => 4.3,
    cues: () => [[0.1, () => sound.gather(1.5)], [1.68, () => sound.boom()], ...Array.from({ length: 14 }, (_, i) => [2.1 + i * 0.11, () => sound.star()])],
    paint(t, time) {
      const cx = v.w / 2, cy = v.top + v.fh / 2, R = Math.min(v.w * 0.52, v.fh * 0.85), fall = ease.in(span(t, 0.6, 1.7)), burst = ease.out(span(t, 1.7, 2.9)), flash = t < 1.68 ? 0 : Math.exp(-(t - 1.68) * 3.5) * 0.85;
      g.globalCompositeOperation = 'lighter';
      const glow = Math.max(flash, (1 - burst) * (0.25 + fall * 0.5));
      if (glow > 0.01) { const r = g.createRadialGradient(cx, cy, 0, cx, cy, R * (0.5 + flash)); r.addColorStop(0, `rgba(255,214,170,${glow})`); r.addColorStop(1, 'rgba(120,60,30,0)'); g.fillStyle = r; g.fillRect(0, 0, v.w, v.h); }
      for (let c = 0; c < 5; c++) {
        g.fillStyle = TINT[c];
        for (const s of S) {
          if (s.c !== c) continue;
          const r = s.r * R * (1 - fall * 0.96), a = s.a + (time * 0.08 + 7 * ease.in(span(t, 0, 1.7))) / (s.r + 0.3), gx = Math.cos(a) * r, gy = Math.sin(a) * r * 0.48;
          const far = s.d * Math.max(v.w, v.h) * 0.62;
          let x = mix(cx + gx * 0.92 - gy * 0.4, cx + Math.cos(s.b) * far, burst), y = mix(cy + gy * 0.92 + gx * 0.4, cy + Math.sin(s.b) * far, burst), al = 0.45;
          if (s.x !== null) { const k = ease.io(span(t, 2 + s.w, 3 + s.w)), wob = (1 - k) * 40; x = mix(x, s.x, k) + Math.sin(k * 9 + s.b) * wob * k; y = mix(y, s.y, k) + Math.cos(k * 9 + s.b) * wob * k; al = 0.65 + 0.35 * k; }
          g.globalAlpha = al * (0.7 + 0.3 * Math.sin(time * (1 + s.w * 3) + s.b * 50));
          g.fillRect(x - s.s / 2, y - s.s / 2, s.s, s.s);
          if (s.s === 3) { g.globalAlpha *= 0.5; g.fillRect(x - 7, y - 0.4, 14, 0.8); g.fillRect(x - 0.4, y - 7, 0.8, 14); }
        }
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    },
  };
}

// —— 水墨 ——
function ink({ g, sound }) {
  let v, word, wash, mist, seal, drops = [];
  const Z = 14;   // 墨团先画在很小的画布上再放大，边缘自然就晕开
  function blob(q, x, y, r, seed, a) {
    for (let k = 0; k < 4; k++) {
      q.beginPath();
      for (let i = 0; i <= 40; i++) { const th = (i / 40) * TAU, m = r * (1 - k * 0.13) * (1 + 0.13 * Math.sin(th * 3 + seed + k) + 0.08 * Math.sin(th * 7 + seed * 2) + 0.04 * Math.sin(th * 13 + seed * 5)); q.lineTo(x + Math.cos(th) * m, y + Math.sin(th) * m); }
      q.fillStyle = `rgba(18,20,24,${a})`; q.fill();
    }
  }
  return {
    layout(nv) { v = nv; },
    set(values) {
      const n = values[0], chars = [...hanzi(n)], m = chars.length, down = v.fh > v.w * 1.05 && m > 1, size = down ? Math.min(v.w * 0.62, (v.fh * 0.94) / m / 0.92) : Math.min(v.fh * 0.86, (v.w * 0.84) / m / 0.9);
      word = sheet(v.w * v.dpr, v.h * v.dpr); wash = sheet(word.width, word.height); mist = sheet(v.w / Z, v.h / Z);
      const q = word.getContext('2d'), cx = v.w / 2, cy = v.top + v.fh / 2;
      q.scale(v.dpr, v.dpr); q.fillStyle = '#15171a'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.font = `${size}px ${BRUSH}`;
      const spots = chars.map((c, i) => { const o = (i - (m - 1) / 2) * size * (down ? 0.92 : 0.9), p = down ? [cx, cy + o] : [cx + o, cy]; q.fillText(c, ...p); return p; });
      // 浓淡和飞白：在字上再擦掉一点墨
      q.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 90; i++) { q.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`; q.beginPath(); q.ellipse(Math.random() * v.w, v.top + Math.random() * v.fh, size * 0.3, size * (0.02 + Math.random() * 0.14), 0.1, 0, TAU); q.fill(); }
      const s = clamp(size * 0.24, 40, 100);
      seal = { s, x: Math.min(v.w - s * 0.7 - 8, down ? cx + size * 0.5 + s * 0.3 : cx + (m / 2) * size * 0.9 + s * 0.4), y: down ? spots.at(-1)[1] + size * 0.28 : cy + size * 0.33 };
      drops = Array.from({ length: 8 }, (_, i) => { const p = spots[i % m]; return { at: 0.15 + i * 0.19, x: p[0] + (Math.random() - 0.5) * size * 0.8, y: p[1] + (Math.random() - 0.5) * size * 0.8, r: size * (0.22 + Math.random() * 0.24), seed: Math.random() * 9 }; });
    },
    end: () => 3.9,
    cues: () => [...drops.map((d) => [d.at, () => sound.drop(0.8)]), [3.32, () => sound.stamp()]],
    paint(t) {
      const fade = 1 - ease.io(span(t, 1.9, 3)), grow = (d) => ease.out(span(t, d.at, d.at + 2.4));
      const q = mist.getContext('2d'), fresh = () => { q.setTransform(1, 0, 0, 1, 0, 0); q.clearRect(0, 0, mist.width, mist.height); q.scale(1 / Z, 1 / Z); };
      g.imageSmoothingQuality = 'high';
      if (fade > 0) {
        fresh();
        for (const d of drops) if (t > d.at) blob(q, d.x + Math.sin(t * 1.4 + d.seed) * 9, d.y + Math.cos(t * 1.1 + d.seed) * 9, d.r * (0.25 + 0.95 * grow(d)), d.seed + t * 0.7, 0.27 * fade);
        g.drawImage(mist, 0, 0, v.w, v.h);
      }
      if (t > 1.5) {
        if (t >= 3.05) g.drawImage(word, 0, 0, v.w, v.h);
        else {
          // 字从墨滴落下的地方往外显出来
          const m = wash.getContext('2d');
          fresh();
          for (const d of drops) blob(q, d.x, d.y, d.r * 5.5 * ease.in(span(t, 1.45, 3.05)) + d.r * 0.5, d.seed, 0.5);
          m.setTransform(v.dpr, 0, 0, v.dpr, 0, 0); m.globalCompositeOperation = 'source-over'; m.clearRect(0, 0, v.w, v.h);
          m.drawImage(mist, 0, 0, v.w, v.h); m.globalCompositeOperation = 'source-in'; m.drawImage(word, 0, 0, v.w, v.h);
          g.globalAlpha = span(t, 1.5, 2); g.drawImage(wash, 0, 0, v.w, v.h); g.globalAlpha = 1;
        }
      }
      const k = ease.in(span(t, 3.15, 3.35));
      if (!k) return;
      g.save(); g.translate(seal.x, seal.y); g.scale(mix(1.7, 1, k), mix(1.7, 1, k)); g.globalAlpha = k * 0.92;
      const s = seal.s; g.fillStyle = '#c42c1e'; g.beginPath(); g.roundRect(-s / 2, -s / 2, s, s, s * 0.09); g.fill();
      g.fillStyle = '#f4f3ef'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `${s * 0.52}px ${BRUSH}`;
      for (const [c, x] of [['偶', 0.2], ['得', -0.2]]) { g.save(); g.translate(x * s, 0); g.scale(0.82, 1.4); g.fillText(c, 0, 0); g.restore(); }
      g.restore();
    },
  };
}

// —— 翻点 ——
function flips({ g, sound }) {
  let v, p, cols, rows, n, bits, on, t0, noise, board, was = -1;
  return {
    layout(nv) {
      v = nv; p = Math.min(clamp(Math.sqrt((v.w * v.h) / 3000), 10, 22), v.w / 32, v.fh / 26);
      cols = Math.ceil(v.w / p) + 1; rows = Math.ceil(v.h / p) + 1; n = cols * rows;
      on = new Uint8Array(n); bits = new Uint8Array(n); t0 = new Float32Array(n).fill(-9); noise = Float32Array.from({ length: n }, Math.random);
      board = sheet(v.w * v.dpr, v.h * v.dpr);
      const q = board.getContext('2d'); q.scale(v.dpr, v.dpr);
      for (let i = 0; i < n; i++) { const x = (i % cols) * p, y = Math.floor(i / cols) * p; q.fillStyle = '#d9a500'; q.beginPath(); q.arc(x + p * 0.05, y + p * 0.06, p * 0.46, 0, TAU); q.fill(); q.fillStyle = '#ffcd22'; q.beginPath(); q.arc(x, y, p * 0.44, 0, TAU); q.fill(); }
    },
    set(values) {
      const K = 5, c = sheet(cols * K, rows * K), q = c.getContext('2d', { willReadFrequently: true }), text = String(values[0]);
      q.font = '900 100px Archivo, "Arial Black", sans-serif';
      const s = Math.min((cols * K * 0.86) / q.measureText(text).width * 100, ((v.fh / p) * K * 0.8) / 0.7, 42 * K);
      q.font = `900 ${s}px Archivo, "Arial Black", sans-serif`; q.textAlign = 'center'; q.fillText(text, c.width / 2, ((v.top + v.fh / 2) / p + 0.5) * K + s * 0.345);
      const d = q.getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < n; i++) { let a = 0; for (let y = 0; y < K; y++) for (let x = 0; x < K; x++) a += d[((Math.floor(i / cols) * K + y) * c.width + (i % cols) * K + x) * 4 + 3]; bits[i] = a > 255 * K * K * 0.5 ? 1 : 0; }
      t0.fill(-9); was = -1;
    },
    end: () => 3.8,
    cues: () => [],
    paint(t, time, running) {
      g.drawImage(board, 0, 0, v.w, v.h);
      const cx = v.w / 2, cy = v.top + v.fh / 2, S = Math.min(v.w, v.h), far = Math.max(v.w, v.h);
      let count = 0;
      for (let i = 0; i < n; i++) {
        const x = (i % cols) * p, y = Math.floor(i / cols) * p, dx = (x - cx) / S, dy = (y - cy) / S, r = Math.hypot(dx, dy);
        if (!running) { on[i] = bits[i]; t0[i] = -9; } else if (t - t0[i] > 0.2 + noise[i] * 0.1) {
          let want = bits[i];
          const live = clamp((v.h - v.bottom - y) / (p * 4)) * clamp((y - v.top) / (p * 3));
          if (live > noise[i] && t < 2.6 + (r * S / far) * 1 + noise[i] * 0.1) want = r > t * 1.5 ? on[i] : t < 1.1 ? +(Math.sin(r * 24 - t * 13) > 0.25) : t < 1.9 ? +(Math.sin(Math.atan2(dy, dx) * 3 + r * 13 - t * 9) > 0.3) : +(Math.sin((dx + dy * 0.6) * 9 + Math.sin(dy * 7 + t * 4) * 2 - t * 10) > 0.35);
          if (want !== on[i]) { on[i] = want; t0[i] = t; count++; }
        }
        const k = clamp((t - t0[i]) / 0.22), half = Math.cos(k * Math.PI), black = k < 0.5 ? !on[i] : on[i];
        if (k >= 1 && !on[i]) continue;
        g.fillStyle = black ? '#17120a' : '#ffd84d';
        g.beginPath(); g.ellipse(x, y, p * 0.44, Math.max(0.4, p * 0.44 * Math.abs(half)), Math.PI / 4, 0, TAU); g.fill();
      }
      if (count && t !== was) sound.ticks(count);
      was = t;
    },
  };
}

// —— 摇号 ——
function balls({ g, sound }) {
  const COLORS = ['#ff5a3c', '#ffd23f', '#f7f8ff', '#ff9ec4', '#35c7a4', '#8fd3ff', '#ff8a1f'];
  let v, R, cx, cy, set = [], hero, out = null, last = 0;
  function ball(x, y, r, b, a = 0) {
    const [red, gr, bl] = [1, 3, 5].map((i) => parseInt(b.c.slice(i, i + 2), 16)), sh = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 1.05), mul = (k) => `rgb(${[red, gr, bl].map((c) => Math.min(255, c * k) | 0)})`;
    sh.addColorStop(0, mul(1.18)); sh.addColorStop(0.6, mul(1)); sh.addColorStop(1, mul(0.62));
    g.fillStyle = sh; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = b.c === '#f7f8ff' ? '#1f3fd6' : '#fff'; g.beginPath(); g.arc(0, 0, r * 0.62, 0, TAU); g.fill();
    g.fillStyle = b.c === '#f7f8ff' ? '#fff' : '#10164a'; const s = String(b.n), px = r * [0, 0.9, 0.76, 0.56, 0.44][s.length]; g.font = `700 ${px}px Outfit, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(s, 0, px * 0.35); g.restore();
    g.fillStyle = 'rgba(255,255,255,.5)'; g.beginPath(); g.ellipse(x - r * 0.38, y - r * 0.52, r * 0.24, r * 0.13, -0.6, 0, TAU); g.fill();
  }
  function step(dt, air, t) {
    const B = R * 0.135, lim = R - B;
    let bumps = 0;
    for (let s = 0; s < 2; s++) {
      for (const [i, b] of set.entries()) { if (b === out) continue; const h = dt / 2; b.vy += R * 9 * h; if (air) { b.vy -= air * (Math.abs(b.x) < R * 0.45 ? 27 : 3) * R * h; b.vx += air * Math.sin(t * 5 + i * 1.7) * R * 9 * h; } b.vx *= 1 - 0.4 * h; b.vy *= 1 - 0.4 * h; b.x += b.vx * h; b.y += b.vy * h; b.a += b.vx / B * h; }
      for (let i = 0; i < set.length; i++) {
        const a = set[i]; if (a === out) continue;
        for (let j = i + 1; j < set.length; j++) { const b = set[j]; if (b === out) continue; const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1; if (d < 2 * B) { const nx = dx / d, ny = dy / d, o = (2 * B - d) / 2; a.x -= nx * o; a.y -= ny * o; b.x += nx * o; b.y += ny * o; const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny; if (vn < 0) { const k = -vn * (vn < -R * 0.3 ? 0.88 : 0.5); a.vx -= nx * k; a.vy -= ny * k; b.vx += nx * k; b.vy += ny * k; if (vn < -R) bumps++; } } }
        const d = Math.hypot(a.x, a.y); if (d > lim) { const nx = a.x / d, ny = a.y / d, vn = a.vx * nx + a.vy * ny; a.x = nx * lim; a.y = ny * lim; if (vn > 0) { a.vx -= nx * vn * 1.6; a.vy -= ny * vn * 1.6; } }
      }
    }
    if (bumps && Math.random() < 0.5) sound.pop(Math.min(1, 0.25 + bumps * 0.1));
  }
  return {
    layout(nv) { v = nv; R = Math.min(v.fh * 0.33, v.w * 0.32); cx = v.w / 2; cy = v.top + v.fh * 0.46; set = []; },
    set(values, s) {
      const total = s.max - s.min + 1;
      if (set.length === 0 || set.key !== s.min + '-' + s.max) {
        set = Array.from({ length: 22 }, (_, i) => ({ n: total <= 22 ? s.min + (i % total) : s.min + Math.floor(((i + Math.random()) / 22) * total), c: COLORS[(i * 3) % 7], x: ((i % 6) - 2.5) * R * 0.26, y: R * (0.6 - Math.floor(i / 6) * 0.27), vx: 0, vy: 0, a: i }));
        set.key = s.min + '-' + s.max; out = null; for (let i = 0; i < 90; i++) step(1 / 60, 0, 0);
      }
      if (out) { out.x = 0; out.y = -R * 0.5; out.vx = R; out.vy = 0; }
      out = null; hero = set.find((b) => b.n === values[0]) ?? Object.assign(set[Math.floor(Math.random() * set.length)], { n: values[0] });
    },
    end: () => 3.9,
    cues: () => [[0, () => sound.air(2.2)], [2.4, () => sound.pop(1.6)]],
    paint(t, time) {
      const dt = clamp(time - last, 0, 1 / 30); last = time;
      if (t >= 1.95 && !out) { out = hero; hero.from = [hero.x, hero.y]; }
      step(dt, t < 3.9 ? span(t, 0.05, 0.3) * (1 - span(t, 2.1, 2.6)) : 0, time);
      const go = ease.io(span(t, 2.6, 3.7)), wide = v.w > v.fh * 1.05, x = cx - (wide ? go * v.w * 0.17 : 0), y = cy - (wide ? 0 : go * v.fh * 0.05), B = R * 0.135;
      g.fillStyle = 'rgba(10,21,102,.4)'; g.beginPath(); g.ellipse(x + R * 0.3, y + R * 1.43, R * 0.95, R * 0.12, 0, 0, TAU); g.fill();
      const pl = g.createLinearGradient(x - R * 0.8, 0, x + R * 0.8, 0); pl.addColorStop(0, '#cdd6ff'); pl.addColorStop(0.35, '#ffffff'); pl.addColorStop(1, '#aab8f5');
      g.fillStyle = pl; g.beginPath(); g.moveTo(x - R * 0.55, y + R * 0.8); g.quadraticCurveTo(x - R * 0.5, y + R * 1.2, x - R * 0.82, y + R * 1.42); g.lineTo(x + R * 0.82, y + R * 1.42); g.quadraticCurveTo(x + R * 0.5, y + R * 1.2, x + R * 0.55, y + R * 0.8); g.fill();
      g.fillStyle = 'rgba(190,206,255,.16)'; g.beginPath(); g.arc(x, y, R * 1.02, 0, TAU); g.fill();
      for (const b of set) if (b !== out) ball(x + b.x, y + b.y, B, b, b.a);
      g.strokeStyle = 'rgba(235,241,255,.75)'; g.lineWidth = R * 0.022; g.beginPath(); g.arc(x, y, R * 1.02, 0, TAU); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = R * 0.07; g.lineCap = 'round'; g.beginPath(); g.arc(x, y, R * 0.86, Math.PI * 1.1, Math.PI * 1.36); g.stroke();
      g.fillStyle = '#ff5a3c'; g.beginPath(); g.roundRect(x - R * 0.27, y - R * 1.2, R * 0.54, R * 0.24, R * 0.05); g.fill();
      if (!out) return;
      const up = ease.io(span(t, 1.95, 2.55)), from = hero.from ?? [0, 0], px = up < 0.6 ? mix(from[0], 0, up / 0.6) : 0, py = up < 0.6 ? mix(from[1], -R * 0.85, up / 0.6) : mix(-R * 0.85, -R * 1.5, (up - 0.6) / 0.4);
      const big = Math.min(v.fh * (wide ? 0.31 : 0.22), v.w * 0.28);
      ball(mix(x + px, wide ? cx + v.w * 0.2 : cx + v.w * 0.06, go), mix(y + py, wide ? cy : v.top + v.fh * 0.74, go) - Math.sin(go * Math.PI) * R * 0.5 + Math.sin(time) * 3 * go, mix(B, big, go * go), hero, (1 - go) * -9 - 0.06);
    },
  };
}

const ACTS = { dice, sticks, stars, ink, flips, balls };

export default function flat({ id, stage, sound }) {
  const canvas = stage.querySelector('.flat') ?? stage.appendChild(Object.assign(document.createElement('canvas'), { className: 'flat' }));
  const g = canvas.getContext('2d'), act = ACTS[id]({ g, sound }), tl = new Timeline();
  let v = null, shown = null, spec = null, old = null, now = 0;
  return {
    batch: act.batch,
    resize({ w, h, top, bottom, dpr }) {
      v = { w, h, top, bottom, dpr: Math.min(dpr, 2), fh: Math.max(120, h - top - bottom) };
      canvas.width = Math.round(w * v.dpr); canvas.height = Math.round(h * v.dpr);
      old = null;
      act.layout(v);
      if (shown) { tl.finish(); act.set(shown, spec); }
    },
    show(values, s) { shown = values; spec = s; old = null; act.set(values, s); tl.t = tl.end = act.end(); },
    draw(values, s) {
      if (shown) { old = sheet(canvas.width, canvas.height); old.getContext('2d').drawImage(canvas, 0, 0); }
      shown = values; spec = s;
      act.set(values, s);
      return tl.start(act.end(), [...act.cues(), [act.end() - 0.35, () => sound.chime(values[0])]]);
    },
    skip: () => tl.finish(),
    set rate(r) { tl.rate = r; },
    pointer() {},
    update(dt, time) { tl.tick(dt); now = time; },
    render() {
      if (!shown) return;
      g.setTransform(v.dpr, 0, 0, v.dpr, 0, 0);
      g.clearRect(0, 0, v.w, v.h);
      act.paint(tl.t, now, tl.running);
      // 上一次的画面淡出
      const k = old && tl.running ? 1 - span(tl.t, 0, 0.3) : 0;
      if (k > 0) { g.globalAlpha = k; g.drawImage(old, 0, 0, v.w, v.h); g.globalAlpha = 1; } else old = null;
    },
    get shown() { return shown; },
  };
}
