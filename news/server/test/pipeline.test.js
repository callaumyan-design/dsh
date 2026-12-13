import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildEdition, editionDate } from '../src/lib/pipeline.js';

const now = new Date('2026-11-20T22:47:00Z'); // 北京时间 11 月 21 日早上
const n = (id, src, title, extra = {}) => ({ id, sourceId: src, sourceName: src, lang: 'en', section: 'news', title, url: `https://${src}/${id}`, summary: `${title} summary`, publishedAt: '2026-11-20T10:00:00.000Z', image: null, ...extra });
const items = [
  n('a', 'verge', 'Apple launches M6', { image: 'https://img/a.jpg' }),
  n('b', 'ithome', '苹果发布 M6 芯片'),
  n('c', '9to5', 'iPhone 18 leak <script>'),
  n('d', 'deal', '50% off headphones'),
  { id: 'ph1', sourceName: 'Product Hunt', section: 'products', title: 'Notely', url: 'https://ph/notely', summary: 'Notes app', lang: 'en' },
  { id: 'gh-x--y', sourceName: 'GitHub Trending', section: 'github', title: 'x/y', url: 'https://github.com/x/y', summary: 'A tool', lang: 'en', repo: { stars: 1000, starsToday: 300 } },
];
const collectImpl = async () => ({ items, status: [{ id: 'verge', ok: true, count: 1 }] });
// 读 README 的请求：测试里一律当没有 README，不连网
const fetchImpl = async () => new Response('', { status: 404 });

function fakeAi(handlers) {
  const prompts = [];
  return {
    prompts,
    name: 'fake',
    model: 'fake-1',
    async generateJson(req) {
      prompts.push(req);
      if (req.schema.required.includes('headline')) return handlers.select(req);
      if (req.schema.properties.stories) return handlers.summary(req);
      if (req.schema.properties.items.items.properties.refs) return (handlers.insights ?? (() => ({ items: [] })))(req);
      if (req.schema.properties.items.items.properties.kind) return (handlers.repos ?? (() => ({ items: [] })))(req);
      return handlers.brief(req);
    },
  };
}

test('记下哪些步骤由备用 AI 完成', async () => {
  const base = fakeAi({
    select: () => ({ headline: '苹果 M6 发布', stories: [{ items: [0, 1], category: '数码', importance: 5 }] }),
    summary: () => ({ stories: [{ key: '0', title: '苹果发布 M6', summary: '摘要' }] }),
    brief: () => ({ items: [] }),
    insights: () => ({ items: [{ title: '一条信息差', detail: 'd', audience: 'a', kind: '工具', refs: [0] }] }),
  });
  // 假装主 AI 在信息差这一步被内容审核拒绝，由备用 AI 完成
  const ai = {
    name: 'openai',
    model: 'gemini',
    fallback: { name: 'openai', model: 'deepseek' },
    async generateJson(req, opts) {
      const out = await base.generateJson(req);
      if (req.schema.properties.items?.items?.properties?.refs) opts?.onFallback?.(new Error('HTTP 400 Content Exists Risk'));
      return out;
    },
  };
  const ed = await buildEdition({ ai, now, collectImpl, fetchImpl });
  assert.deepEqual(ed.ai, {
    provider: 'openai',
    model: 'gemini',
    fallback: { provider: 'openai', model: 'deepseek', steps: ['insights'], errors: [{ step: 'insights', message: 'HTTP 400 Content Exists Risk' }] },
  });
  assert.equal(ed.insights.length, 1);
  assert.deepEqual(ed.aiErrors, []);
});

test('北京时间日期', () => {
  assert.equal(editionDate(now), '2026-11-21');
});

test('AI 挑选、合并、摘要', async () => {
  const ai = fakeAi({
    select: () => ({ headline: '苹果 M6 发布', stories: [{ items: [0, 1, 99], category: '数码', importance: 5 }, { items: [1, 2], category: '不存在', importance: 9 }] }),
    summary: () => ({ stories: [{ key: '0', title: '苹果发布 M6', summary: '摘要一' }, { key: '1', title: 'iPhone 18 曝光', summary: '摘要二' }] }),
    brief: () => ({ items: [{ key: 'ph1', tagline: '笔记应用', summary: '记笔记' }] }),
    repos: () => ({ items: [{ key: 'gh-x--y', kind: '开发工具', tagline: '一个工具', summary: '好用' }] }),
  });
  const ed = await buildEdition({ ai, now, collectImpl, fetchImpl });
  assert.equal(ed.date, '2026-11-21');
  assert.equal(ed.headline, '苹果 M6 发布');
  assert.deepEqual(ed.ai, { provider: 'fake', model: 'fake-1' });
  assert.equal(ed.stories.length, 2);
  const [s1, s2] = ed.stories;
  assert.equal(s1.title, '苹果发布 M6');
  assert.deepEqual(s1.sources.map((s) => s.name), ['verge', 'ithome']); // 越界编号被忽略
  assert.equal(s1.image, 'https://img/a.jpg');
  assert.equal(s2.category, '数码'); // AI 给的门类不在分类表里：按关键词（iPhone）归类
  assert.equal(s2.importance, 5); // 限制在 1–5
  assert.deepEqual(s2.sources.map((s) => s.name), ['9to5']); // 编号 1 已被第一件事用掉
  assert.equal(ed.products[0].tagline, '笔记应用');
  assert.equal(ed.github[0].repo.starsToday, 300);
  assert.equal(ed.github[0].tagline, '一个工具');
  assert.equal(ed.github[0].kind, '开发工具');
  assert.deepEqual(ed.aiErrors, []);
  // 订阅源里的尖括号不会进入提示词
  assert.ok(!ai.prompts[0].prompt.includes('<script>'));
});

test('AI 失败时退回原标题，并记录原因', async () => {
  const ai = fakeAi({
    select: () => { throw new Error('rate limited'); },
    summary: () => ({ stories: [] }),
    brief: () => { throw new Error('boom'); },
  });
  const ed = await buildEdition({ ai, now, collectImpl, fetchImpl, log: { error() {} } });
  assert.equal(ed.headline, null);
  assert.equal(ed.stories.length, 4);
  assert.equal(ed.stories[0].title, 'Apple launches M6');
  assert.ok(ed.stories.every((s) => s.category), '没有 AI 时也要有门类');
  assert.equal(ed.products[0].tagline, null);
  assert.deepEqual(ed.aiErrors.map((e) => e.step), ['news', 'briefs']);
});

test('没有配置 AI', async () => {
  const ed = await buildEdition({ ai: null, now, collectImpl });
  assert.equal(ed.ai, null);
  assert.equal(ed.stories.length, 4);
  assert.equal(ed.stories[0].sources[0].url, 'https://verge/a');
});

test('每日信息差：看全部资料，只保留有出处的，出处映射到原文', async () => {
  const ai = fakeAi({
    select: () => ({ headline: 'h', stories: [{ items: [0, 1], category: '数码', importance: 5 }] }),
    summary: () => ({ stories: [{ key: '0', title: '苹果发布 M6', summary: '摘要' }] }),
    brief: () => ({ items: [] }),
    insights: () => ({
      items: [
        { title: '某笔记应用限时免费', detail: '事实。为什么。怎么用。', audience: '学生', kind: '机会', refs: [4, 4, 99] },
        { title: '没有出处的不要', detail: 'x', audience: 'x', kind: '工具', refs: [] },
        { title: '编号全无效的也不要', detail: 'x', audience: 'x', kind: '工具', refs: [-1, 100] },
        { title: 'iPhone 18 曝光背后的供应链变化', detail: 'd', audience: '果粉', kind: '不存在的类型', refs: [2] },
      ],
    }),
  });
  const ed = await buildEdition({ ai, now, collectImpl, fetchImpl });
  assert.deepEqual(ed.insights.map((i) => i.title), ['某笔记应用限时免费', 'iPhone 18 曝光背后的供应链变化']);
  const [a, b] = ed.insights;
  assert.match(a.id, /^in-[\w-]{10}$/);
  assert.deepEqual(a.sources, [{ name: 'Product Hunt', url: 'https://ph/notely', title: 'Notely', lang: 'en' }]); // 编号 4 是新品，重复和越界的编号去掉
  assert.equal(a.kind, '机会');
  assert.equal(b.kind, null);
  assert.equal(b.sources[0].url, 'https://9to5/c');
  // 提示词里有全部资料（含没入选的促销新闻），也告诉 AI 今天的头条是什么
  const req = ai.prompts.find((p) => p.schema.properties.items?.items?.properties?.refs);
  assert.match(req.prompt, /50% off headphones/);
  assert.match(req.prompt, /今天的头条[\s\S]*苹果发布 M6/);
  assert.match(req.prompt, /kind="GitHub 仓库"/);
  assert.deepEqual(ed.aiErrors, []);
});

test('每日信息差：AI 出错时这一栏为空，并记录原因；没有 AI 时也为空', async () => {
  const ai = fakeAi({
    select: () => ({ headline: 'h', stories: [{ items: [0], category: '数码', importance: 5 }] }),
    summary: () => ({ stories: [] }),
    brief: () => ({ items: [] }),
    insights: () => {
      throw new Error('timeout');
    },
  });
  const ed = await buildEdition({ ai, now, collectImpl, fetchImpl, log: { error() {} } });
  assert.deepEqual(ed.insights, []);
  assert.deepEqual(ed.aiErrors, [{ step: 'insights', message: 'timeout' }]);
  assert.deepEqual((await buildEdition({ ai: null, now, collectImpl })).insights, []);
});

test('世界版块：只抓世界版块的来源，用世界版块的门类和提示词，没有新品和 GitHub', async () => {
  let asked;
  const worldItems = [
    { id: 'w1', sourceId: 'bbc-world', sourceName: 'BBC', lang: 'en', section: 'news', title: 'Fed cuts rates', url: 'https://bbc/1', summary: 's', publishedAt: '2026-11-20T10:00:00.000Z' },
    { id: 'w2', sourceId: 'chinanews', sourceName: '中国新闻网', lang: 'zh', section: 'news', title: '美联储降息', url: 'https://cn/2', summary: 's', publishedAt: '2026-11-20T11:00:00.000Z' },
  ];
  const collectWorld = async ({ sources }) => {
    asked = sources;
    return { items: worldItems, status: [] };
  };
  const ai = fakeAi({
    select: (req) => {
      assert.match(req.system, /世界版块/);
      assert.match(req.system, /注明是谁说的/); // 中立要求
      assert.deepEqual(req.schema.properties.stories.items.properties.category.enum, ['国际', '中国', '经济', '市场', '冲突与安全', '能源与气候', '社会']);
      return { headline: '美联储降息', stories: [{ items: [0, 1], category: '经济', importance: 5 }] };
    },
    summary: (req) => {
      assert.match(req.system, /世界版块/);
      return { stories: [{ key: '0', title: '美联储降息 25 个基点', summary: '据 BBC 报道……' }] };
    },
    brief: () => {
      throw new Error('世界版块不该有新品和 GitHub');
    },
    insights: (req) => {
      assert.match(req.system, /世界版块/);
      assert.match(req.system, /不推荐买卖任何资产/);
      assert.deepEqual(req.schema.properties.items.items.properties.kind.enum, ['政策', '影响', '数据', '背景', '避坑', '冷知识']);
      return { items: [{ title: '降息对留学生汇款的影响', detail: 'd', audience: '留学生家庭', kind: '影响', refs: [1] }] };
    },
  });
  const ed = await buildEdition({ ai, channel: 'world', now, collectImpl: collectWorld });
  assert.ok(asked.length > 10 && asked.every((s) => s.channel === 'world'), '只传世界版块的来源');
  assert.equal(ed.channel, 'world');
  assert.equal(ed.stories[0].category, '经济');
  assert.deepEqual(ed.products, []);
  assert.deepEqual(ed.github, []);
  assert.equal(ed.insights[0].kind, '影响');
  assert.deepEqual(ed.aiErrors, []);
});

test('没有 AI 时世界版块按世界门类归类', async () => {
  const items = [{ id: 'w1', sourceName: 'CNBC', sourceCategory: '市场', lang: 'en', section: 'news', title: 'Oil prices jump after OPEC output cut', url: 'https://c/1', summary: '', publishedAt: '2026-11-20T10:00:00.000Z' }];
  const ed = await buildEdition({ ai: null, channel: 'world', now, collectImpl: async () => ({ items, status: [] }) });
  assert.equal(ed.stories[0].category, '能源与气候');
  assert.equal(ed.channel, 'world');
});
