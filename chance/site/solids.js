// 圆角多面体骰子：六面、十面、二十面。这里只有几何，不依赖 three，方便测试。
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => mul(a, 1 / Math.hypot(...a));
const mean = (l) => mul(l.reduce(add), 1 / l.length);

function slerp(a, b, t) {
  const w = Math.acos(Math.min(1, Math.max(-1, dot(a, b))));
  if (w < 1e-5) return a;
  return add(mul(a, Math.sin((1 - t) * w) / Math.sin(w)), mul(b, Math.sin(t * w) / Math.sin(w)));
}

/** 面朝外、逆时针；每个面算出中心、法线和“字头朝向”。up 传顶点下标或函数。 */
function solid(verts, faces, upOf, values) {
  const F = faces.map((f, i) => {
    let idx = f;
    const c = mean(idx.map((v) => verts[v]));
    let n = unit(cross(sub(verts[idx[1]], verts[idx[0]]), sub(verts[idx[2]], verts[idx[0]])));
    if (dot(n, c) < 0) { idx = [...idx].reverse(); n = mul(n, -1); }
    const u0 = upOf(i, idx, c);
    const up = unit(sub(u0, mul(n, dot(u0, n))));
    return { idx, c, n, up, right: cross(up, n), value: values[i] };
  });
  return { verts, faces: F };
}

function cube(h) {
  const v = [];
  for (const x of [-h, h]) for (const y of [-h, h]) for (const z of [-h, h]) v.push([x, y, z]);
  const f = [[1, 5, 7, 3], [0, 2, 6, 4], [4, 6, 7, 5], [0, 1, 3, 2], [2, 3, 7, 6], [0, 4, 5, 1]];
  return solid(v, f, (i, idx, c) => sub(mean([v[idx[2]], v[idx[3]]]), c), [1, 6, 3, 4, 2, 5]);
}

function trapezohedron(r) {
  const v = [], p = r * 1.02, z = p * (1 - Math.cos(Math.PI / 5)) / (1 + Math.cos(Math.PI / 5));
  for (let i = 0; i < 10; i++) v.push([r * Math.cos(i * Math.PI / 5), r * Math.sin(i * Math.PI / 5), i % 2 ? -z : z]);
  v.push([0, 0, p], [0, 0, -p]);
  const f = [];
  // 上半圈的面以低处的顶点为尖，下半圈的面以高处的顶点为尖
  for (let i = 0; i < 10; i++) f.push([i % 2 ? 10 : 11, (i + 9) % 10, i, (i + 1) % 10]);
  const values = f.map((_, i) => (i % 2 ? [1, 7, 5, 9, 3][(i - 1) / 2] : [0, 6, 2, 8, 4][i / 2]));
  return solid(v, f, (i, idx, c) => sub(v[i % 2 ? 10 : 11], c), values);
}

function icosahedron(r) {
  const t = (1 + Math.sqrt(5)) / 2, k = r / Math.hypot(1, t);
  const v = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((a) => mul(a, k));
  const f = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  // 对面两数相加为 21
  const order = [20, 8, 14, 2, 12, 18, 10, 4, 16, 6];
  const values = Array(20).fill(0);
  const cs = f.map((x) => unit(mean(x.map((i) => v[i]))));
  let n = 0;
  for (let i = 0; i < 20; i++) {
    if (values[i]) continue;
    const j = cs.findIndex((c) => dot(c, cs[i]) < -0.999);
    values[i] = order[n++];
    values[j] = 21 - values[i];
  }
  return solid(v, f, (i, idx, c) => sub(v[idx[0]], c), values);
}

export const SOLIDS = {
  6: { ...cube(0.82), round: 0.2, label: 0.82 },
  10: { ...trapezohedron(1.16), round: 0.1, label: 1.15 },
  20: { ...icosahedron(1.28), round: 0.09, label: 0.8 },
};

/** 把“写着某值的面”转到“落地后朝上的面”所用的旋转矩阵（行优先 3×3）。
 *  这个旋转是骰子自身的对称，所以外形不变，只是数字换了位置。 */
export function relabel(s, value, topFace) {
  const a = s.faces.find((f) => f.value === value), b = s.faces[topFace];
  const A = [a.right, a.up, a.n], B = [b.right, b.up, b.n];
  const m = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m.push(B[0][r] * A[0][c] + B[1][r] * A[1][c] + B[2][r] * A[2][c]);
  return m;
}

/** 三个平面的交点 */
function meet(n, d) {
  const [a, b, c] = n, det = dot(a, cross(b, c));
  return mul(add(add(mul(cross(b, c), d[0]), mul(cross(c, a), d[1])), mul(cross(a, b), d[2])), 1 / det);
}

/** 圆角网格：每个面内缩，再在棱和角上补圆弧（多面体与小球的闵可夫斯基和）。 */
export function roundedMesh(s, seg = 5) {
  const { verts, faces, round: r, label } = s;
  const pos = [], nor = [], uv = [];
  const cols = Math.ceil(Math.sqrt(faces.length)), rows = Math.ceil(faces.length / cols);
  const blank = [0.004, 0.004];
  const tri = (P, N, U = [blank, blank, blank]) => {
    const g = cross(sub(P[1], P[0]), sub(P[2], P[0]));
    const o = dot(g, add(add(N[0], N[1]), N[2])) < 0 ? [0, 2, 1] : [0, 1, 2];
    for (const i of o) { pos.push(...P[i]); nor.push(...N[i]); uv.push(...U[i]); }
  };
  const around = verts.map((_, v) => faces.map((f, i) => (f.idx.includes(v) ? i : -1)).filter((i) => i >= 0));
  const inner = verts.map((_, v) => {
    const fs = around[v].slice(0, 3).map((i) => faces[i]);
    return meet(fs.map((f) => f.n), fs.map((f) => dot(f.n, f.c) - r));
  });
  const ball = (v, dir) => add(inner[v], mul(dir, r));

  faces.forEach((f, i) => {
    const P = f.idx.map((v) => ball(v, f.n));
    const col = i % cols, row = Math.floor(i / cols);
    const U = P.map((p) => {
      const d = sub(p, f.c), x = dot(d, f.right) / label, y = dot(d, f.up) / label;
      return [(col + 0.5 + x / 2) / cols, 1 - (row + 0.5 - y / 2) / rows];
    });
    for (let k = 1; k < P.length - 1; k++) tri([P[0], P[k], P[k + 1]], [f.n, f.n, f.n], [U[0], U[k], U[k + 1]]);
    f.idx.forEach((a, k) => {
      const b = f.idx[(k + 1) % f.idx.length];
      if (a > b) return;
      const g = faces.find((h) => h !== f && h.idx.includes(a) && h.idx.includes(b));
      for (let q = 0; q < seg; q++) {
        const n0 = slerp(f.n, g.n, q / seg), n1 = slerp(f.n, g.n, (q + 1) / seg);
        tri([ball(a, n0), ball(b, n0), ball(b, n1)], [n0, n0, n1]);
        tri([ball(a, n0), ball(b, n1), ball(a, n1)], [n0, n1, n1]);
      }
    });
  });

  verts.forEach((_, v) => {
    const list = around[v], c = unit(mean(list.map((i) => faces[i].n)));
    const e1 = unit(sub(faces[list[0]].n, mul(c, dot(faces[list[0]].n, c)))), e2 = cross(c, e1);
    const angle = (i) => Math.atan2(dot(faces[i].n, e2), dot(faces[i].n, e1));
    const ring = [...list].sort((a, b) => angle(a) - angle(b));
    ring.forEach((a, k) => {
      const na = faces[a].n, nb = faces[ring[(k + 1) % ring.length]].n;
      for (let q = 0; q < seg; q++) {
        const r0 = slerp(na, nb, q / seg), r1 = slerp(na, nb, (q + 1) / seg);
        for (let m = 0; m < seg; m++) {
          const a0 = slerp(c, r0, m / seg), a1 = slerp(c, r1, m / seg), b0 = slerp(c, r0, (m + 1) / seg), b1 = slerp(c, r1, (m + 1) / seg);
          tri([ball(v, a0), ball(v, b0), ball(v, b1)], [a0, b0, b1]);
          if (m) tri([ball(v, a0), ball(v, b1), ball(v, a1)], [a0, b1, a1]);
        }
      }
    });
  });
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array(uv), cols, rows };
}
