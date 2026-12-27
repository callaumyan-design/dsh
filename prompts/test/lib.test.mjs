import test from 'node:test';
import assert from 'node:assert/strict';
import { VIEWS, evidence, fillVars, findVars, formatCount, matches, parseBackup, safeUrl, withUnit } from '../site/lib.js';

const names = (t) => findVars(t).map((v) => v.name);

test('占位符：识别几种写法，同名只算一个', () => {
  assert.deepEqual(names('写给 ${name:小王}，关于 [文章主题] 和 [BRAND NAME]，再提一次 [BRAND NAME]'), ['name', '文章主题', 'BRAND NAME']);
  assert.deepEqual(names('Act on {{topic}} and {argument name="city" default="Paris"} with [product name]'), ['topic', 'city', 'product name']);
  assert.deepEqual(names('请根据【主题】生成'), ['主题']);
});

test('占位符：JSON 数组、Markdown 链接、中文小标题不算', () => {
  assert.deepEqual(names('{"a": ["Juicy meat", "Tofu"], "b": [1, 2]}'), []);
  assert.deepEqual(names('见 [the docs](https://example.com)'), []);
  assert.deepEqual(names('【要求】：简洁\n【格式】\n列表'), []);
});

test('占位符：填了用填的，没填用默认值，都没有就保留原样', () => {
  const text = '给 ${name:小王} 写 [主题]，署名 ${name:小王}';
  const vars = findVars(text);
  assert.equal(fillVars(text, vars, {}), '给 小王 写 [主题]，署名 小王');
  assert.equal(fillVars(text, vars, { name: '小李', 主题: '周报' }), '给 小李 写 周报，署名 小李');
  // 填的内容里有 $& 这类替换符号也要原样保留
  assert.equal(fillVars('[主题]', findVars('[主题]'), { 主题: '$& $1' }), '$& $1');
});

test('上榜依据和分类视图', () => {
  const tested = { retests: [{ verdict: 'reproduced', score: 81 }, { verdict: 'failed', score: 90 }], metrics: { interactions: 12345 }, date: '2026-12-01' };
  assert.deepEqual(evidence(tested).map((x) => x.label), ['实测可复现 81 分', 'X 互动 1.2 万']);
  assert.equal(VIEWS.tested({ retests: [{ verdict: 'reproduced', score: 69 }] }), false);
  assert.equal(VIEWS.tested({ retests: [{ verdict: 'degraded', score: 95 }] }), false);
  const now = Date.parse('2026-12-27');
  assert.equal(VIEWS.recent(tested, now), true);
  assert.equal(VIEWS.recent({ ...tested, date: '2026-09-01' }, now), false);
  assert.equal(VIEWS.recent({ date: '2026-12-01', metrics: {} }, now), false);
  assert.equal(VIEWS.recent({ date: null, metrics: { copies: 9 } }, now), false);
});

test('数字显示', () => {
  assert.deepEqual([999, 10000, 99686, 1234567].map(formatCount), ['999', '1 万', '10 万', '123 万']);
  assert.equal(withUnit(5072, '赞'), '5072 赞');
  assert.equal(withUnit(445226, '浏览'), '44.5 万浏览');
});

test('搜索：多个词都要有，正文也能搜到', () => {
  const e = { zh: '产品海报', title: 'Product Poster', cat: '图片' };
  assert.ok(matches(e, 'poster 产品'));
  assert.ok(!matches(e, 'poster 视频'));
  assert.ok(matches(e, 'levitating', 'a levitating bottle'));
  assert.ok(matches(e, '  '));
});

test('备份：能还原，去掉危险链接和不完整的条目', () => {
  const list = parseBackup(JSON.stringify({ saved: [{ id: 'my-1', title: 'a', text: 'b', url: 'javascript:alert(1)', mine: true, metrics: { likes: 3, x: 'y' } }, { id: 'my-2' }] }));
  assert.equal(list.length, 1);
  assert.equal(list[0].url, null);
  assert.deepEqual(list[0].metrics, { likes: 3 });
  assert.throws(() => parseBackup('[]'));
  assert.equal(safeUrl('https://x.com/a'), 'https://x.com/a');
});
