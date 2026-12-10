import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageText, snippet, findCandidates, statusId, SOURCES } from '../scripts/sources.mjs';

const NOW = Date.parse('2026-12-10T12:00:00Z');
const OLD = '1992370994028388670'; // 2025-11-22，太早
const A = '2129336314948681895'; // 2026-12-05 22:05 UTC
const B = '2128395632465576043'; // 2026-12-03 07:47 UTC

const page1 = `<html><style>.x{}</style><body>
  <div>Dec 5 — Gemini quota reset for everyone, 5M weekly users
    <a href="https://x.com/_mohansolo/status/${A}?s=20">post</a></div>
  <div>Old one <a href="https://twitter.com/thsottiaux/status/${OLD}">post</a></div>
  <script>{"text":"Codex reset done \\u2014 enjoy","url":"https://x.com/thsottiaux/status/${B}"}</script>
</body></html>`;
const page2 = `<p>it&#x27;s &#39;on&#39; &bogus; &#xZZ; Antigravity &amp; Gemini: reset <a href='https://x.com/_mohansolo/status/${A}'>link</a></p>`;

test('statusId：从链接取帖子编号', () => {
  assert.equal(statusId(`https://x.com/a/status/${A}`), A);
  assert.equal(statusId('https://example.com/'), null);
});

test('pageText 和 snippet：链接换成标记，取附近文字', () => {
  const text = pageText(page1);
  assert.ok(!text.includes('<'));
  assert.ok(text.includes(`⟦${A}⟧`));
  const s = snippet(text, A);
  assert.match(s, /Gemini quota reset for everyone/);
  assert.match(s, /【这条帖子】/);
  assert.match(snippet(pageText(page1), B), /Codex reset done — enjoy/);
  assert.match(snippet(pageText(page2), A), /it's 'on' &bogus; &#xZZ; Antigravity & Gemini/);
  assert.equal(snippet(text, '123456789012345'), null);
});

test('findCandidates：合并多个来源，跳过已知的、太早的', () => {
  const pages = [{ name: 'one', html: page1 }, { name: 'two', html: page2 }];
  const got = findCandidates(pages, new Set(), NOW, 21);
  assert.deepEqual(got.map((c) => c.id), [B, A]); // 按时间排序，OLD 太早
  const a = got.find((c) => c.id === A);
  assert.deepEqual(a.sources, ['one', 'two']);
  assert.equal(a.handle, '_mohansolo');
  assert.equal(a.url, `https://x.com/_mohansolo/status/${A}`);
  assert.equal(a.snippets.length, 2);
  assert.deepEqual(findCandidates(pages, new Set([A, B]), NOW, 21), []);
  assert.deepEqual(findCandidates(pages, new Set(), Date.parse('2026-12-04T00:00:00Z'), 21).map((c) => c.id), [B]); // A 在“未来”
});

test('SOURCES：都是 https 链接，名字不重复', () => {
  assert.ok(SOURCES.length >= 5);
  assert.equal(new Set(SOURCES.map((s) => s.name)).size, SOURCES.length);
  for (const s of SOURCES) assert.match(s.url, /^https:\/\//);
});
