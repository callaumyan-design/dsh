import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PAGES, parseCostgoat, parseWhenaireset, findNew } from '../scripts/sources.mjs';
import * as lib from '../site/lib.js';

const H = 3600e3;
const NOW = Date.parse('2026-12-30T00:00:00Z');
const X = 'https://x.com/a/status/';
const rec = (site, type, iso, over = {}) => ({ provider: 'codex', site, type, time: Date.parse(iso), source: `${X}2136995950824673692`, plans: [], summary: '', ...over });
const find = (records, existing = [], ignore = new Set()) => findNew(records, existing, ignore, NOW - 90 * 24 * H, NOW);

test('parseCostgoat：读页面里的 JSON，同一条只算一次', () => {
  const item = '{"id":"c-1","brand":"claude","date":"2026-12-21T19:45:00Z","type":"banked","plans":["Pro","Max"],"summary":"Holiday","source":"https://x.com/a/status/2135099285721289000","sourceLabel":"@a","expires":"2026-12-25T07:59:00Z"}';
  const limit = '{"id":"c-2","brand":"claude","date":"2026-12-21T19:52:00Z","type":"limit-change","plans":[],"summary":"2x","source":"https://x.com/a/status/1","expires":null}';
  const got = parseCostgoat(`<script>[${item},${limit}]</script><script>${item}</script>`);
  assert.deepEqual(got.map((r) => r.type), ['voucher', 'other']);
  assert.equal(got[0].until, '2026-12-25T07:59:00Z');
  assert.deepEqual(got[0].plans, ['Pro', 'Max']);
});

test('parseWhenaireset：读标签、时间和原帖，不会拿到正文里引用的别的帖子', () => {
  const html = `<article class="a"><span class="t">REGULAR</span><span data-absolute="2026-12-27T01:21:52.000Z">x</span>
    <p class="m">Done. Earlier: <a href="https://x.com/a/status/111111111111111111">p</a></p>
    <a href="https://x.com/a/status/2136995950824673692" target="_blank" data-track-kind="event">s</a></article>
    <article><span>POLICY</span><span data-absolute="2026-12-28T00:00:00Z"></span></article><article>没有时间</article>`;
  const got = parseWhenaireset(html);
  assert.deepEqual(got.map((r) => r.type), ['reset', 'other']);
  assert.equal(got[0].source, `${X}2136995950824673692`);
  assert.equal(got[0].time, Date.parse('2026-12-27T01:21:52Z'));
});

test('findNew：两家都有 → confirmed，只记一条，用“已完成”那条', () => {
  const got = find([
    rec('costgoat', 'reset', '2026-12-25T19:39:00Z', { source: `${X}2136547424890200433`, summary: 'Christmas global reset' }),
    rec('whenaireset', 'reset', '2026-12-25T22:49:00Z', { source: `${X}2136595292728484104` }),
  ]);
  assert.equal(got.length, 1);
  assert.equal(got[0].source, `${X}2136595292728484104`);
  assert.equal(got[0].confidence, 'confirmed');
  assert.equal(got[0].reason, '圣诞节');
});

test('findNew：连着两天各算一次；已收录、忽略、未来、规则调整的跳过', () => {
  const a = rec('costgoat', 'reset', '2026-12-28T00:04:00Z', { source: `${X}1` });
  const b = rec('costgoat', 'reset', '2026-12-28T23:03:00Z', { source: `${X}2` });
  assert.equal(find([a, b]).length, 2);
  assert.equal(find([a, b], [{ provider: 'codex', time: a.time + 5 * H }]).length, 1);
  assert.equal(find([a, b], [{ provider: 'claude', time: a.time }]).length, 2);
  assert.equal(find([a], [], new Set([a.source])).length, 0);
  assert.equal(find([rec('costgoat', 'reset', '2026-12-31T00:00:00Z'), rec('costgoat', 'other', '2026-12-20T00:00:00Z')]).length, 0);
});

test('findNew：只有 whenaireset 有时，收直接重置、不收 BANKED', () => {
  assert.equal(find([rec('whenaireset', 'reset', '2026-12-20T00:00:00Z')])[0].confidence, 'reported');
  assert.equal(find([rec('whenaireset', 'voucher', '2026-12-20T00:00:00Z')]).length, 0);
});

test('findNew：只给部分套餐、有截止时间、原帖不在 X 上，结果都能通过检查', () => {
  const got = find([
    rec('costgoat', 'voucher', '2026-12-20T00:00:00Z', { plans: ['Business'], until: '2026-12-25T00:00:00Z', source: 'https://example.com/a' }),
  ]);
  assert.equal(got[0].partial, true);
  assert.equal(got[0].at, '2026-12-20T00:00:00.000Z');
  const data = JSON.parse(fs.readFileSync(new URL('../site/resets.json', import.meta.url), 'utf8'));
  assert.deepEqual(lib.validate({ ...data, events: got }), []);
});

test('每家都有两个追踪站', () => {
  const data = JSON.parse(fs.readFileSync(new URL('../site/resets.json', import.meta.url), 'utf8'));
  for (const p of data.providers) assert.equal(PAGES.filter((x) => x.provider === p.id).length, 2);
});
