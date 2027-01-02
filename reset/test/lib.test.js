import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as lib from '../site/lib.js';

const data = JSON.parse(fs.readFileSync(new URL('../site/resets.json', import.meta.url), 'utf8'));

test('数据文件：格式正确，没有重复', () => {
  assert.deepEqual(lib.validate(data), []);
  assert.ok(data.events.length > 50);
});

test('validate：能发现常见错误', () => {
  const bad = {
    providers: [{ id: 'x', name: 'X', color: '#000', since: '2026-01-01' }],
    events: [
      { provider: 'y', kind: 'reset', scope: 'a', reason: 'b', source: 'https://x.com/a/status/2129336314948681895', confidence: 'confirmed' },
      { provider: 'x', kind: 'gift', scope: 'a', reason: 'b', source: 'https://example.com/', confidence: 'maybe' },
      { provider: 'x', kind: 'reset', scope: 'a', reason: 'b', source: 'https://x.com/a/status/1968163721034994139', confidence: 'confirmed' },
    ],
  };
  const errors = lib.validate(bad).join('\n');
  assert.match(errors, /未知 provider/);
  assert.match(errors, /kind 只能是/);
  assert.match(errors, /没有时间/);
  assert.match(errors, /confidence/);
  assert.match(errors, /早于这家的 since/);
});

test('snowflakeTime：从 X 帖子编号算出发帖时间', () => {
  assert.equal(new Date(lib.snowflakeTime('https://x.com/thsottiaux/status/1992370994028388670')).toISOString(), '2025-11-22T23:13:56.096Z');
  assert.equal(new Date(lib.snowflakeTime('https://twitter.com/a/status/2129336314948681895?s=20')).toISOString(), '2026-12-05T22:05:13.296Z');
  assert.equal(lib.snowflakeTime('https://example.com/status/123'), null);
  assert.equal(lib.eventTime({ at: '2026-01-02T03:04:05Z', source: 'https://example.com/' }), Date.parse('2026-01-02T03:04:05Z'));
});

test('北京时间换算和日序号', () => {
  assert.equal(lib.formatBJ(Date.parse('2025-11-22T23:13:56Z')), '2025-11-23 07:13');
  assert.equal(lib.fromDay(lib.bjDay(Date.parse('2025-11-22T15:59:59Z'))), '2025-11-22');
  assert.equal(lib.fromDay(lib.bjDay(Date.parse('2025-11-22T16:00:00Z'))), '2025-11-23');
  assert.equal(lib.weekday(lib.toDay('2026-12-10')), 4); // 周四
  assert.equal(lib.fromDay(lib.nthWeekday(2026, 11, 4, 4)), '2026-11-26'); // 感恩节
  assert.equal(lib.fromDay(lib.nthWeekday(2027, 11, 4, 4)), '2027-11-25');
  assert.equal(lib.fromDay(lib.nthWeekday(2026, 5, 1, -1)), '2026-05-25'); // 阵亡将士纪念日
});

test('resetDays：同一天只算一次，partial 不算', () => {
  const events = [
    { provider: 'a', source: 'https://x.com/a/status/2127987172976529572' }, // 12-02 12:44 北京
    { provider: 'a', source: 'https://x.com/a/status/2128395632465576043' }, // 12-03 15:47 北京
    { provider: 'a', at: '2026-12-03T01:00:00Z', source: 'https://example.com/' }, // 同一天
    { provider: 'a', at: '2026-12-05T01:00:00Z', source: 'https://example.com/2', partial: true },
    { provider: 'b', at: '2026-12-06T01:00:00Z', source: 'https://example.com/3' },
  ];
  assert.deepEqual(lib.resetDays(events, 'a').map(lib.fromDay), ['2026-12-02', '2026-12-03']);
});

test('occasionsOn：固定日期、规则节日、前后几天', () => {
  const occ = data.occasions;
  const labels = (p, d) => lib.occasionsOn(occ, p, lib.toDay(d)).map((o) => o.label);
  assert.deepEqual(labels('codex', '2026-12-24'), ['圣诞节']);
  assert.deepEqual(labels('codex', '2026-12-27'), []);
  assert.deepEqual(labels('claude', '2026-11-27'), ['感恩节']);
  assert.deepEqual(labels('claude', '2026-11-18'), []); // Antigravity 周年只算 Antigravity
  assert.deepEqual(labels('antigravity', '2027-11-17'), ['Antigravity 周年']);
  assert.deepEqual(labels('codex', '2026-04-17'), ['Codex 周年']);
  assert.deepEqual(labels('codex', '2025-04-16'), []); // from 之前不算
});

test('rateAt：越近的重置权重越大，没有数据时等于先验', () => {
  const opts = lib.DEFAULTS;
  const since = 0;
  const prior = lib.rateAt([], since, 0, opts);
  assert.ok(Math.abs(prior - opts.priorEvents / opts.priorDays) < 1e-12);
  const recent = lib.rateAt([95], since, 100, opts);
  const old = lib.rateAt([10], since, 100, opts);
  assert.ok(recent > old);
  assert.ok(lib.rateAt([100], since, 100, opts) === lib.rateAt([], since, 100, opts), '当天的不算进去');
});

test('weekdayFactors：平均值为 1，宣布多的那天系数大', () => {
  const fri = lib.toDay('2026-12-04');
  const f = lib.weekdayFactors([fri, fri + 7, fri + 14, fri + 21]);
  assert.ok(Math.abs(f.reduce((a, b) => a + b, 0) / 7 - 1) < 1e-12);
  assert.ok(f[5] > 1 && f[1] < 1);
});

test('forecast：概率在 0 到上限之间，只用起点之前的数据', () => {
  const start = lib.toDay('2026-12-10');
  for (const p of data.providers) {
    const fc = lib.forecast(data, p.id, start, 60);
    assert.equal(fc.length, 60);
    for (const f of fc) assert.ok(f.p > 0 && f.p <= lib.DEFAULTS.maxP, `${p.id} ${lib.fromDay(f.day)} ${f.p}`);
    // 起点之后的记录不影响预测
    const cut = { ...data, events: data.events.filter((e) => lib.bjDay(lib.eventTime(e)) < start) };
    assert.deepEqual(lib.forecast(cut, p.id, start, 5).map((f) => f.p), fc.slice(0, 5).map((f) => f.p));
  }
  // 圣诞节前后概率比平时高
  const codex = lib.forecast(data, 'codex', start, 30);
  const xmas = codex.find((f) => lib.fromDay(f.day) === '2026-12-25').p;
  const plain = codex.find((f) => lib.fromDay(f.day) === '2026-12-17').p;
  assert.ok(xmas > plain * 1.5);
});

test('summarize：7/14/30 天内至少一次的概率递增', () => {
  const fc = Array.from({ length: 30 }, (_, i) => ({ day: i, p: 0.1 }));
  const s = lib.summarize(fc);
  assert.ok(Math.abs(s.within[7] - (1 - 0.9 ** 7)) < 1e-12);
  assert.ok(s.within[7] < s.within[14] && s.within[14] < s.within[30]);
  assert.equal(s.median, 6); // 第 7 天累计超过 50%
});

test('chanceWithin：累计概率，预告的那天按 80% 算', () => {
  const fc = [0.1, 0.2, 0.3].map((p, i) => ({ day: 100 + i, p }));
  assert.ok(Math.abs(lib.chanceWithin(fc, 2) - 0.28) < 1e-12);
  assert.ok(Math.abs(lib.chanceWithin(fc, 2, 101) - 0.82) < 1e-12);
  assert.ok(Math.abs(lib.chanceWithin(fc, 1, 101) - 0.1) < 1e-12); // 预告在范围外
});

test('pendingAnnouncement：推算哪天，兑现、过期、太笼统的不算', () => {
  const T = Date.parse('2026-12-19T05:41:00Z');
  const H = 3600e3;
  const api = (over = {}, more = []) => ({
    events: [{ targetWindowText: 'tomorrow by 4pm PST', expectedAt: '2026-12-20T00:00:00Z', evidence: [{ role: 'announcement', publishedAt: new Date(T).toISOString(), sourceUrl: 'https://x.com/a/status/1' }, ...more], ...over }],
  });
  const day = (a, landed, now) => { const r = lib.pendingAnnouncement(a, landed, now); return r && lib.fromDay(r.day); };
  assert.equal(day(api(), [T], T + H), '2026-12-20'); // 同一条帖子也确认了上一次，预告仍有效
  assert.equal(day(api(), [], T - H), null); // 还没发
  assert.equal(day(api(), [T + 16 * H], T + 17 * H), null); // 已兑现
  assert.equal(day(api({}, [{ role: 'confirmation', publishedAt: new Date(T + 16 * H).toISOString() }]), [], T + 17 * H), null);
  assert.equal(day(api(), [], T + 40 * H), null); // 过期
  assert.equal(day(api({ expectedAt: undefined, targetWindowText: 'today' }), [], T + H), '2026-12-19');
  assert.equal(day(api({ expectedAt: undefined }), [], T + H), '2026-12-20');
  assert.equal(day(api({ expectedAt: undefined, targetWindowText: 'Over the next 28 days' }), [], T + H), null);
  assert.equal(day(api(), [], T + 27 * H), '2026-12-20'); // 稍晚也还算
  const today = api({ expectedAt: undefined, targetWindowText: 'today' });
  assert.equal(day(today, [T], T + H), null); // 收录的就是这条预告帖，已经涂色
  assert.equal(day(today, [T], T + 12 * H), null); // 过了零点也不再冒出来
  assert.equal(lib.pendingAnnouncement({ events: [] }, [], T), null);
});

test('backtest：Codex 和 Antigravity 比平均频率准，整体不明显偏高或偏低', () => {
  const until = lib.toDay('2026-12-10');
  for (const id of ['codex', 'antigravity']) {
    const r = lib.backtest(data, id, until);
    assert.ok(r.skill > 0.05, `${id} skill ${r.skill}`);
    assert.ok(Math.abs(r.predicted - r.observed) < 0.1, `${id} ${r.predicted} vs ${r.observed}`);
  }
});

test('monthGrid：从周一开始，整周', () => {
  const g = lib.monthGrid(2026, 12);
  assert.equal(g.length % 7, 0);
  assert.equal(lib.weekday(g[0].day), 1);
  assert.equal(lib.fromDay(g.find((c) => c.inMonth).day), '2026-12-01');
  assert.equal(g.filter((c) => c.inMonth).length, 31);
});

test('diagonalSplit：一家纯色，几家斜着等分并留白缝', () => {
  assert.equal(lib.diagonalSplit(['#111']), 'linear-gradient(#111, #111)');
  assert.equal(
    lib.diagonalSplit(['#111', '#222']),
    'linear-gradient(to bottom right, #111 0% calc(50% - 1px), rgb(255 255 255 / 0.7) calc(50% - 1px) calc(50% + 1px), #222 calc(50% + 1px) 100%)',
  );
  assert.match(lib.diagonalSplit(['#1', '#2', '#3']), /#1 0% calc\(33\.33% - 1px\).*#2 calc\(33\.33% \+ 1px\) calc\(66\.67% - 1px\).*#3 calc\(66\.67% \+ 1px\) 100%/);
});

test('显示用的小函数', () => {
  assert.equal(lib.pct(0.5), '50%');
  assert.equal(lib.pct(0.001), '<1%');
  assert.equal(lib.pct(0.999), '>99%');
  assert.equal(lib.ago(0), '今天');
  assert.equal(lib.ago(5), '5 天前');
  assert.equal(lib.everyDays(1 / 5), '5 天');
  assert.equal(lib.everyDays(1 / 21), '3 周');
});
