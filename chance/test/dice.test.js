import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOLIDS, dot, relabel, roundedMesh } from '../site/solids.js';
import { simulate } from '../site/throw.js';

const apply = (m, v) => [0, 1, 2].map((r) => dot(m.slice(r * 3, r * 3 + 3), v));
const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-6;

for (const [sides, S] of Object.entries(SOLIDS)) {
  test(`${sides} 面骰：每个面平整，数字齐全`, () => {
    assert.equal(S.faces.length, Number(sides));
    const from = sides === '10' ? 0 : 1;
    assert.deepEqual(S.faces.map((f) => f.value).sort((a, b) => a - b), Array.from({ length: Number(sides) }, (_, i) => i + from));
    for (const f of S.faces) for (const i of f.idx) assert.ok(Math.abs(dot(S.verts[i], f.n) - dot(f.c, f.n)) < 1e-9, '顶点不在面上');
  });

  test(`${sides} 面骰：换数字用的旋转是骰子自身的对称，外形不变`, () => {
    for (const a of S.faces) S.faces.forEach((b, top) => {
      const m = relabel(S, a.value, top);
      assert.ok(near(apply(m, a.n), b.n), '数字没有转到朝上的面');
      for (const v of S.verts) assert.ok(S.verts.some((w) => near(apply(m, v), w)), '外形变了');
    });
  });

  test(`${sides} 面骰：网格没有坏点`, () => {
    const g = roundedMesh(S);
    assert.ok(g.pos.every(Number.isFinite) && g.nor.every(Number.isFinite) && g.uv.every((x) => x >= 0 && x <= 1));
  });
}

test('物理：骰子停稳、留在画面里，少量时都能平放', () => {
  for (const [sides, n] of [[6, 1], [6, 6], [10, 2], [10, 8], [20, 3]]) {
    const runs = Array.from({ length: 6 }, () => simulate(sides, n, { x: 4, z: 3 }, 400));
    assert.ok(runs.every((r) => r.inside && r.tops.length === n), `${sides} 面 × ${n}：滚出了画面`);
    if (n <= 3) assert.ok(runs.every((r) => r.ok), `${sides} 面 × ${n}：没有放平`);
  }
});
