import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  COLLECTION,
  MAX_PER_KIND,
  describeRepos,
  fetchReadmes,
  finalizeRepos,
  looksLikeCollection,
  readmeExcerpt,
  readmeUrl,
  recentRepos,
  reselectRepos,
  shortlistRepos,
} from '../src/lib/github-list.js';
import { fetchTrending, languageUrl } from '../src/lib/sources/github.js';
import { buildEdition } from '../src/lib/pipeline.js';
import { memoryStore } from '../src/lib/store.js';

const fx = (f) => fs.readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const source = { id: 'github', name: 'GitHub Trending', url: 'https://github.com/trending?since=daily', section: 'github', lang: 'en' };
const repo = (name, starsToday, extra = {}) => ({
  id: `gh-${name.replace('/', '--')}`,
  sourceName: 'GitHub Trending',
  section: 'github',
  lang: 'en',
  title: name,
  url: `https://github.com/${name}`,
  summary: `${name} description`,
  repo: { language: 'Python', stars: 5000, starsToday },
  ...extra,
});
// 一页最简单的 Trending 页面
const page = (rows) =>
  rows
    .map(
      ([name, stars, today, lang = 'Python']) => `<article class="Box-row"><h2><a href="/${name}">${name}</a></h2><p>${name} desc</p>
<span itemprop="programmingLanguage">${lang}</span><a href="/${name}/stargazers">${stars}</a> ${today} stars today</article>`,
    )
    .join('\n');

test('仓库名像资料合集', () => {
  for (const name of ['lukasz-madon/awesome-remote-job', 'rohitg00/ai-engineering-from-scratch', 'XiaomingX/ai-money-maker-handbook', 'x/system-prompts-and-models', 'EbookFoundation/free-programming-books', 'kamranahmedse/developer-roadmap', 'sindresorhus/awesome']) {
    assert.ok(looksLikeCollection(name), name);
  }
  for (const name of ['promptfoo/promptfoo', 'storybookjs/storybook', 'facebook/react', 'mksglu/context-mode', 'awesomeWM/awesomewm']) {
    assert.ok(!looksLikeCollection(name), name);
  }
});

test('先按规则筛：去掉最近上过榜的、新增 star 不够的、资料合集，按今天新增排序', () => {
  const items = [
    repo('a/old-friend', 5000),
    repo('b/slow', 99),
    repo('c/no-data', null),
    repo('d/awesome-things', 3000),
    repo('e/mid', 300),
    repo('f/top', 2000),
    repo('g/tie-small', 300, { repo: { stars: 10, starsToday: 300 } }),
    repo('h/Hentai-Park', 9000),
  ];
  const out = shortlistRepos(items, { recent: new Set(['a/old-friend'.toLowerCase()]) });
  // 只按规则筛，不按内容筛
  assert.deepEqual(out.map((i) => i.title), ['h/Hentai-Park', 'f/top', 'e/mid', 'g/tie-small']);
  // 最近上过榜的按小写比较
  assert.deepEqual(shortlistRepos([repo('Big/Repo', 500)], { recent: new Set(['big/repo']) }), []);
  assert.equal(shortlistRepos(Array.from({ length: 30 }, (_, i) => repo(`x/r${i}`, 1000 + i))).length, 20);
});

test('定名单：去掉资料合集，同一类最多 4 个，最多 10 个；没有分类时按顺序取', () => {
  const list = Array.from({ length: 16 }, (_, i) => repo(`x/r${i}`, 2000 - i));
  const kinds = new Map([['x/r1', COLLECTION], ...list.slice(2, 9).map((it) => [it.title, 'AI 智能体'])]);
  const skipped = [];
  const out = finalizeRepos(list, (it) => kinds.get(it.title) ?? null, { onSkip: (it, why) => skipped.push(`${it.title} ${why}`) });
  // r0 没分类；r1 是资料合集；r2–r5 是前 4 个智能体，r6–r8 超出同类上限；r9 起没分类
  assert.deepEqual(out.map((i) => i.title), ['x/r0', 'x/r2', 'x/r3', 'x/r4', 'x/r5', 'x/r9', 'x/r10', 'x/r11', 'x/r12', 'x/r13']);
  assert.deepEqual(skipped, [
    'x/r1 AI 判断是资料合集',
    'x/r6 “AI 智能体”已经有 4 个',
    'x/r7 “AI 智能体”已经有 4 个',
    'x/r8 “AI 智能体”已经有 4 个',
    'x/r14 已经选满 10 个',
    'x/r15 已经选满 10 个',
  ]);
  assert.equal(MAX_PER_KIND, 4);
  assert.equal(finalizeRepos(list).length, 10);
});

test('最近 30 天上过榜的仓库：不含当天，也不看更早的', async () => {
  const store = memoryStore();
  const ed = (date, names, channel = 'tech') => store.putEdition({ channel, date, generatedAt: `${date}T00:00:00Z`, stories: [], github: names.map((name) => ({ name })) });
  await ed('2026-11-13', ['too/old']);
  await ed('2026-11-14', ['Edge/Day']);
  await ed('2026-12-10', ['recent/one']);
  await ed('2026-12-14', ['same/day']);
  await ed('2026-12-12', ['world/x'], 'world');
  const got = await recentRepos(store, '2026-12-14');
  assert.deepEqual([...got].sort(), ['edge/day', 'recent/one']);
});

test('README 开头转成纯文字', () => {
  const md = `<!-- 注释 -->
<p align="center"><img src="logo.png" alt="logo"></p>
<h1 align="center">Magnitude</h1>

[![CI](https://img.shields.io/ci.svg)](https://github.com/x/y/actions) [![npm](https://img.shields.io/npm.svg)](https://npm.im/y)

# Magnitude

**Run huge models** across GPU, RAM and SSD. See the [docs](https://docs.example.com) &amp; [blog][1].

| a | b |
|---|---|

\`\`\`bash
pip install magnitude
\`\`\`

- Fast & local

[1]: https://blog.example.com
`;
  assert.equal(readmeExcerpt(md), 'Magnitude Magnitude Run huge models across GPU, RAM and SSD. See the docs & blog. Fast & local');
  assert.equal(readmeExcerpt('x'.repeat(1000), 10), `${'x'.repeat(10)}…`);
  assert.equal(readmeExcerpt(''), '');
});

test('读 README：README.md 没有就试 readme.md，别的错误不再重试', async () => {
  const asked = [];
  const getText = async (url) => {
    asked.push(url);
    if (url === readmeUrl('a/one')) return '# One\nThe first tool.';
    if (url === readmeUrl('b/two', 'readme.md')) return 'Second tool.';
    if (url.includes('c/three')) throw new Error('HTTP 500');
    throw new Error('HTTP 404');
  };
  const got = await fetchReadmes([repo('a/one', 1), repo('b/two', 1), repo('c/three', 1), repo('d/none', 1)], getText);
  assert.deepEqual([...got], [['gh-a--one', 'One The first tool.'], ['gh-b--two', 'Second tool.']]);
  assert.equal(asked.filter((u) => u.includes('c/three')).length, 1);
  assert.equal(asked.filter((u) => u.includes('d/none')).length, 2);
  assert.equal(readmeUrl('a/one'), 'https://raw.githubusercontent.com/a/one/HEAD/README.md');
});

test('Trending：总榜加语言分榜，按仓库去重，一页失败不影响其他页', async () => {
  const pages = {
    [source.url]: fx('trending-daily.html'),
    [languageUrl('python')]: page([['HKUDS/CLI-Anything', '61,068', '1'], ['new/py-tool', '2,000', '640']]),
    [languageUrl('rust')]: page([['new/rust-tool', '900', '300', 'Rust']]),
  };
  const getText = async (url) => {
    if (!pages[url]) throw new Error('HTTP 429');
    return pages[url];
  };
  const items = await fetchTrending({ ...source, languages: ['python', 'rust', 'c++'] }, getText);
  assert.deepEqual(items.map((i) => i.title), ['elementalsouls/Claude-BugHunter', 'obra/superpowers', 'HKUDS/CLI-Anything', 'new/py-tool', 'new/rust-tool']);
  // 总榜和分榜都有的，留总榜那条
  assert.equal(items.find((i) => i.title === 'HKUDS/CLI-Anything').repo.starsToday, 774);
  assert.equal(items.find((i) => i.title === 'new/rust-tool').repo.language, 'Rust');
  assert.match(items.note, /有 1 页没读到：c\+\+ 分榜：HTTP 429/);
  assert.equal(languageUrl('c++'), 'https://github.com/trending/c%2B%2B?since=daily');

  await assert.rejects(fetchTrending({ ...source, languages: ['go'] }, async () => { throw new Error('HTTP 503'); }), /总榜：HTTP 503；go 分榜：HTTP 503/);
  // 没有配置分榜时只读总榜
  const only = await fetchTrending(source, getText);
  assert.equal(only.length, 3);
  assert.equal(only.note, undefined);
});

test('AI 分类和简介：提示词里有 README 开头，不认识的类别当没有分类', async () => {
  let req;
  const ai = {
    async generateJson(r) {
      req = r;
      return { items: [{ key: 'gh-a--one', kind: '开发工具', tagline: 't', summary: 's' }, { key: 'gh-b--two', kind: '乱写的', tagline: 't2', summary: 's2' }] };
    },
  };
  const got = await describeRepos(ai, [repo('a/one', 500), repo('b/two', 400, { summary: '' })], new Map([['gh-a--one', 'One <b>tool</b> README']]));
  assert.match(req.prompt, /<item key="gh-a--one">a\/one\n主要语言：Python\n描述：a\/one description\nREADME 开头：One  b tool \/b  README<\/item>/);
  assert.match(req.prompt, /<item key="gh-b--two">b\/two\n主要语言：Python\n描述：（无）<\/item>/);
  assert.match(req.system, /资料合集/);
  assert.deepEqual(got.get('gh-a--one'), { kind: '开发工具', tagline: 't', summary: 's' });
  assert.equal(got.get('gh-b--two').kind, null);
  assert.deepEqual(await describeRepos(ai, []), new Map());
});

test('AI 分类和简介：整批被内容审核拦下时分批再试，只有拦下的那批不写', async () => {
  const calls = [];
  const ai = {
    async generateJson(r) {
      const keys = [...r.prompt.matchAll(/key="([^"]+)"/g)].map(([, k]) => k);
      calls.push(keys.length);
      if (keys.includes('gh-x--r7')) throw new Error('AI 接口返回 HTTP 400：Content Exists Risk（重试 3 次后仍被内容审核拦下）');
      return { items: keys.map((key) => ({ key, kind: '开发工具', tagline: key, summary: 's' })) };
    },
  };
  const repos = Array.from({ length: 12 }, (_, i) => repo(`x/r${i}`, 1000 - i));
  const got = await describeRepos(ai, repos);
  assert.deepEqual(calls, [12, 5, 5, 2]);
  assert.deepEqual([...got.keys()], ['gh-x--r0', 'gh-x--r1', 'gh-x--r2', 'gh-x--r3', 'gh-x--r4', 'gh-x--r10', 'gh-x--r11']);
  // 别的错误（比如额度用完）不分批，直接报错
  const quota = { async generateJson() { throw new Error('HTTP 429 quota'); } };
  await assert.rejects(describeRepos(quota, repos), /quota/);
  // 每一批都被拦下：报最初的错
  const strict = { async generateJson() { throw new Error('Content Exists Risk'); } };
  await assert.rejects(describeRepos(strict, repos), /Content Exists Risk/);
});

test('生成一期：按新标准选 GitHub 热榜', async () => {
  const gh = [
    repo('seen/before', 9000),
    repo('x/awesome-list', 8000),
    repo('a/agent1', 7000),
    repo('a/agent2', 6000),
    repo('a/agent3', 5000),
    repo('a/agent4', 4000),
    repo('a/agent5', 3500),
    repo('c/collection-ish', 3000),
    repo('d/dev-tool', 2000),
    repo('s/slow', 50),
  ];
  const collectImpl = async () => ({ items: gh, status: [] });
  const fetchImpl = async (url) => (url.includes('/d/dev-tool/') && url.endsWith('README.md') ? new Response('# Dev tool\nMakes builds fast.') : new Response('', { status: 404 }));
  const prompts = [];
  const ai = {
    name: 'fake',
    model: 'fake-1',
    async generateJson(req) {
      prompts.push(req);
      if (req.schema.properties.items?.items?.properties?.refs) return { items: [] };
      if (req.schema.properties.items?.items?.properties?.kind) {
        const kinds = { 'gh-c--collection-ish': COLLECTION, 'gh-d--dev-tool': '开发工具' };
        return { items: [...req.prompt.matchAll(/key="([^"]+)"/g)].map(([, key]) => ({ key, kind: kinds[key] ?? 'AI 智能体', tagline: `${key} 定位`, summary: '简介' })) };
      }
      throw new Error('没有新闻和新品，不该有别的 AI 调用');
    },
  };
  const ed = await buildEdition({ ai, now: new Date('2026-12-13T22:47:00Z'), collectImpl, fetchImpl, recentRepos: new Set(['seen/before']) });
  assert.deepEqual(ed.github.map((b) => b.name), ['a/agent1', 'a/agent2', 'a/agent3', 'a/agent4', 'd/dev-tool']);
  assert.deepEqual(ed.github.map((b) => b.kind), ['AI 智能体', 'AI 智能体', 'AI 智能体', 'AI 智能体', '开发工具']);
  assert.equal(ed.github[4].tagline, 'gh-d--dev-tool 定位');
  assert.equal(ed.github[4].repo.starsToday, 2000);
  const repoPrompt = prompts.find((p) => p.schema.properties.items?.items?.properties?.kind && !p.schema.properties.items.items.properties.refs).prompt;
  assert.match(repoPrompt, /README 开头：Dev tool Makes builds fast\./);
  assert.doesNotMatch(repoPrompt, /seen\/before|awesome-list|s\/slow/);
  assert.deepEqual(ed.aiErrors, []);

  // AI 出错：记下来，名单按规则排好的顺序取，不受同类限制
  const broken = { ...ai, async generateJson(req) {
    if (req.schema.properties.items?.items?.properties?.refs) return { items: [] };
    throw new Error('quota');
  } };
  const ed2 = await buildEdition({ ai: broken, now: new Date('2026-12-13T22:47:00Z'), collectImpl, fetchImpl, recentRepos: new Set(['seen/before']), log: { error() {} } });
  assert.deepEqual(ed2.github.map((b) => b.name), ['a/agent1', 'a/agent2', 'a/agent3', 'a/agent4', 'a/agent5', 'c/collection-ish', 'd/dev-tool']);
  assert.equal(ed2.github[0].tagline, null);
  assert.deepEqual(ed2.aiErrors, [{ step: 'github', message: 'quota' }]);
});

test('重排往期：从那一期存下的仓库里按新标准重挑，AI 没写到的留着原来的定位', async () => {
  const brief = (name, starsToday, tagline) => ({ id: `gh-${name.replace('/', '--')}`, name, url: `https://github.com/${name}`, tagline, summary: `${name} 的简介`, image: null, repo: { language: 'Go', stars: 9000, starsToday } });
  const edition = {
    date: '2026-12-08',
    github: [brief('a/shown-before', 3000, '旧1'), brief('b/slow', 60, '旧2'), brief('c/awesome-x', 2000, '旧3'), brief('d/new', 500, '旧4'), brief('e/newer', 900, '旧5')],
  };
  let prompt;
  const ai = {
    async generateJson(req) {
      prompt = req.prompt;
      return { items: [{ key: 'gh-e--newer', kind: '开发工具', tagline: '新定位', summary: '新简介' }] };
    },
  };
  const { github, error } = await reselectRepos(edition, { ai, recent: new Set(['a/shown-before']), fetchImpl: async () => new Response('', { status: 404 }) });
  assert.equal(error, null);
  assert.deepEqual(github.map((b) => b.name), ['e/newer', 'd/new']);
  assert.deepEqual(github[0], { id: 'gh-e--newer', name: 'e/newer', url: 'https://github.com/e/newer', tagline: '新定位', summary: '新简介', image: null, repo: { language: 'Go', stars: 9000, starsToday: 900 }, kind: '开发工具' });
  assert.equal(github[1].tagline, '旧4');
  assert.equal(github[1].summary, 'd/new 的简介');
  assert.match(prompt, /描述：d\/new 的简介/);
});
