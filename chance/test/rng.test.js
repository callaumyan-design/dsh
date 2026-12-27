import { test } from 'node:test';
import assert from 'node:assert/strict';
import { digitsOf, draw, hanzi, normalize, randInt } from '../site/rng.js';

test('randInt 落在范围内，并且丢掉会造成偏差的那一段', () => {
  const seq = [2 ** 32 - 1, 7];
  // 2^32 % 10 = 6，最后 6 个值要重抽
  assert.equal(randInt(1, 10, () => seq.shift()), 8);
  assert.equal(seq.length, 0);
  assert.equal(randInt(5, 5), 5);
});

test('均匀：1–6 抽 60000 次的卡方检验', () => {
  const c = Array(6).fill(0);
  for (let i = 0; i < 60000; i++) c[randInt(1, 6) - 1]++;
  const chi = c.reduce((s, x) => s + (x - 10000) ** 2 / 10000, 0);
  assert.ok(chi < 30, `chi=${chi}`); // 自由度 5，p < 0.00002 才会超过 30
});

test('不重复抽取：每个数最多一次，抽满时正好是全部；每个位置都均匀', () => {
  const all = draw({ min: 3, max: 12, count: 10, unique: true });
  assert.deepEqual([...all].sort((a, b) => a - b), [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  const c = Array(4).fill(0);
  for (let i = 0; i < 40000; i++) c[draw({ min: 0, max: 3, count: 2, unique: true })[1]]++;
  assert.ok(c.every((x) => Math.abs(x - 10000) < 500), String(c));
});

test('整理输入', () => {
  assert.deepEqual(normalize({}), { min: 1, max: 100, count: 1, unique: true });
  assert.deepEqual(normalize({ min: '20', max: '3', count: 99 }), { min: 3, max: 20, count: 10, unique: true });
  assert.equal(normalize({ min: 1, max: 6, count: 9 }).count, 6);
  assert.equal(normalize({ min: 1, max: 6, count: 9, unique: false }).count, 9);
  assert.deepEqual(normalize({ min: -5, max: 1e9 }), { min: 0, max: 9999, count: 1, unique: true });
  assert.deepEqual(normalize({ min: '', max: 'abc' }), { min: 1, max: 100, count: 1, unique: true });
});

test('中文数字', () => {
  const want = { 0: '〇', 7: '七', 10: '十', 13: '十三', 20: '二十', 37: '三十七', 100: '一百', 105: '一〇五', 300: '三百', 2000: '二千', 3728: '三七二八', 9999: '九九九九' };
  for (const [n, s] of Object.entries(want)) assert.equal(hanzi(Number(n)), s);
  assert.ok(Array.from({ length: 10000 }, (_, n) => [...hanzi(n)].length).every((l) => l >= 1 && l <= 4));
});

test('补零', () => assert.deepEqual(digitsOf(7, 3), [0, 0, 7]));
