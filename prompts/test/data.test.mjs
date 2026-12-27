import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCsv } from '../lib/csv.mjs';
import { MAX_PER_AUTHOR, combine, unfitReason } from '../lib/select.mjs';
import { CATS, SOURCES, aishortCat, headline, tweetDate, tweetId } from '../lib/sources.mjs';

const source = (key) => SOURCES.find((s) => s.key === key);
const entry = (id, over = {}) => ({ id, title: id, zh: id, text: `text of ${id}`, cat: '写作', author: null, metrics: {}, ...over });

test('CSV：引号、逗号、换行、转义', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, ""y""","1\n2"\nz,\n'), [{ a: 'x, "y"', b: '1\n2' }, { a: 'z', b: '' }]);
});

test('从 X 帖子链接算出日期', () => {
  assert.equal(tweetId('https://x.com/TechieBySA/status/2017928823497453789'), '2017928823497453789');
  assert.equal(tweetId('https://example.com/status/1'), null);
  assert.equal(tweetDate('2017928823497453789'), '2026-02-01');
});

test('没有标题时取第一句', () => {
  assert.equal(headline('Create ONE final image. A clean grid'), 'Create ONE final image.');
  assert.ok(headline('word '.repeat(50)).length <= 61);
});

test('AiShort：标签转分类，复制次数太少的不要', () => {
  assert.equal(aishortCat(['write', 'code']), '编程');
  assert.equal(aishortCat(['games']), '生活');
  const card = (id, count) => ({ id, count, tags: ['write'], 'zh-Hans': { title: 't', prompt: 'Act as a writer', description: '扮演作家' } });
  const out = source('aishort').parse([card(1, 999), card(2, 1000), card(3, 5000)]);
  assert.deepEqual(out.map((e) => e.id), ['as-3', 'as-2']);
  assert.equal(out[0].textZh, '扮演作家');
});

test('prompts.chat：标题对得上但内容对不上时，不用那份全文', () => {
  const p = { id: '1', slug: 's', title: 'T', type: 'TEXT', voteCount: 5, createdAt: '2026-01-02T00:00:00Z', contentPreview: 'Real prompt body here' };
  const parse = (prompt) => source('promptschat').parse({ prompts: [p, { ...p, id: '2', voteCount: 2 }], full: [{ act: 'T', prompt }] });
  assert.deepEqual(parse('Real prompt body here, and the rest').map((e) => e.text), ['Real prompt body here, and the rest']);
  assert.deepEqual(parse('Something else').map((e) => e.text), ['Real prompt body here']);
});

test('不收成人内容、越狱、灰产', () => {
  assert.equal(unfitReason(entry('a', { text: 'photo in lingerie' })), '成人内容');
  assert.equal(unfitReason(entry('a', { zh: '无限制的 ChatGPT' })), '越狱');
  assert.equal(unfitReason(entry('a', { text: 'online casino ads' })), '灰产');
  assert.equal(unfitReason(entry('a', { text: 'Danish bakery poster, abundant detail' })), null);
});

test('合并：轮流排、去重、限制同一作者、人工标题和剔除', () => {
  const many = Array.from({ length: MAX_PER_AUTHOR + 3 }, (_, i) => entry(`m${i}`, { author: '@a' }));
  const { entries, dropped } = combine([
    { key: 'A', entries: [entry('a1'), entry('dup', { text: 'Same   prompt!', metrics: { likes: 1 } }), entry('gone')] },
    { key: 'B', entries: [entry('b1', { zh: null }), entry('dup2', { text: 'same prompt', pick: true, metrics: { votes: 2 } }), ...many] },
  ], { titles: { b1: '人工标题' }, exclude: { gone: '换脸' } });
  assert.deepEqual(entries.slice(0, 3).map((e) => e.id), ['a1', 'b1', 'dup']);
  assert.equal(entries[1].zh, '人工标题');
  const dup = entries.find((e) => e.id === 'dup');
  assert.deepEqual([dup.sources, dup.pick, dup.metrics], [['A', 'B'], true, { votes: 2, likes: 1 }]);
  assert.ok(!entries.some((e) => e.id === 'dup2'));
  assert.equal(entries.filter((e) => e.author === '@a').length, MAX_PER_AUTHOR);
  assert.deepEqual(dropped.find(([id]) => id === 'gone'), ['gone', '换脸']);
});

test('已生成的数据完整一致', () => {
  const read = (f) => JSON.parse(readFileSync(new URL(`../site/data/${f}.json`, import.meta.url)));
  const [index, text, meta] = ['index', 'text', 'meta'].map(read);
  const texts = new Map(text.map((t) => [t.id, t]));
  assert.equal(new Set(index.map((e) => e.id)).size, index.length);
  assert.equal(texts.size, index.length);
  assert.deepEqual(meta.sources.map((s) => s.key), SOURCES.map((s) => s.key));
  for (const e of index) {
    assert.ok(texts.get(e.id)?.text, `${e.id} 没有正文`);
    assert.ok(CATS.includes(e.cat), `${e.id} 分类不对：${e.cat}`);
    assert.match(e.url, /^https:\/\//, e.id);
    assert.match(e.id, /^[\w-]+$/);
    assert.ok(e.pick || Object.values(e.metrics).some(Boolean), `${e.id} 没有上榜依据`);
    assert.equal(unfitReason({ ...e, ...texts.get(e.id) }), null, e.id);
  }
});
