// 每日流程：抓取 → AI 挑出当天大事并合并重复报道 → 写中文标题和摘要 → 找出每日信息差 → 生成当天这一期。
// AI 任何一步失败都退回到“原标题 + 原简介”，新闻照常更新，失败原因记在 aiErrors 里。
import { createHash } from 'node:crypto';
import { collect, fetchText } from './sources/index.js';
import { CATEGORIES_BY_CHANNEL, sourcesFor } from './sources/config.js';
import { classify } from './classify.js';
import { UNTRUSTED, safe } from './prompt-utils.js';
import { findInsights } from './insights.js';
import { describeRepos, fetchReadmes, finalizeRepos, shortlistRepos } from './github-list.js';

export const MAX_CANDIDATES = 250;
// 世界版块来源多、更新频繁，多给一些候选
const MAX_CANDIDATES_BY_CHANNEL = { tech: MAX_CANDIDATES, world: 300 };
export const MAX_STORIES = 30;
const SUMMARY_BATCH = 10;
const BRIEF_LIMIT = 10;

/** 北京时间的日期，如 2026-11-20。 */
const fallbackInfo = (ai, used) => ({
  provider: ai.fallback?.name ?? null,
  model: ai.fallback?.model ?? null,
  steps: [...new Set(used.map((u) => u.step))],
  errors: used,
});

export function editionDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

const selectSchema = (categories) => ({
  type: 'object',
  additionalProperties: false,
  required: ['headline', 'stories'],
  properties: {
    headline: { type: 'string', description: '今天的一句话总览' },
    stories: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['items', 'category', 'importance'],
        properties: {
          items: { type: 'array', items: { type: 'integer' }, description: '报道同一件事的条目编号' },
          category: { type: 'string', enum: categories },
          importance: { type: 'integer', description: '1 到 5，5 最重要' },
        },
      },
    },
  },
});

const TECH_SELECT = `你是中文科技新闻 App 的值班主编，负责从过去一天各家科技媒体的报道里挑出“数码圈、科技圈的大事”。

要求：
- 选出最多 ${MAX_STORIES} 件最值得读者知道的事，按重要程度从高到低排列。
- 多家媒体报道同一件事时，把这些条目编号放进同一个 items 里，只算一件事。
- 优先：重要产品发布、行业重大变化、大公司动态、政策与监管、重大安全事件、技术突破、引发广泛讨论的事件。
- 不要：促销与优惠信息、导购、小版本更新、纯观点或评测汇总、软文广告、明显的标题党。
- category 从给定分类中选一个；importance 用 1–5 分。
- headline：一句话（不超过 40 个字）概括今天科技圈最重要的动向。

${UNTRUSTED}`;

// 世界版块：政治话题多，特别要求中立、注明说法来自谁
const NEUTRAL = `保持中立客观：只陈述资料里的事实；各方的说法要注明是谁说的（如“据路透社报道”“某国政府称”“批评者认为”）；
资料之间说法不一致时都写上；不加评论、不下结论、不用带立场的形容词，也不替任何一方定性。`;

const WORLD_SELECT = `你是中文新闻 App「晨读」世界版块的值班主编，负责从过去一天各家媒体的报道里挑出世界上的大事。

要求：
- 选出最多 ${MAX_STORIES} 件最值得读者知道的事，按重要程度从高到低排列。
- 多家媒体报道同一件事时，把这些条目编号放进同一个 items 里，只算一件事。
- 优先：影响大、涉及多国或大量人口的事；重要政策、选举和外交动向；重要经济数据和央行决定；金融市场的大幅波动；战争和冲突的重大进展；重大灾害和公共卫生事件。
- 不要：娱乐八卦、体育赛果（除非有重大社会影响）、地方性小事件、纯评论和专栏、软文、明显的标题党。
- category 从给定门类中选一个；importance 用 1–5 分。
- headline：一句话（不超过 40 个字）概括今天世界上最重要的动向，只陈述事实。
${NEUTRAL}

${UNTRUSTED}`;

const SUMMARY_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['stories'],
  properties: {
    stories: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'title', 'summary'],
        properties: {
          key: { type: 'string', description: '原样照抄' },
          title: { type: 'string', description: '中文标题' },
          summary: { type: 'string', description: '中文摘要' },
        },
      },
    },
  },
};

const TECH_SUMMARY = `你是中文科技新闻 App 的编辑。每件事给你一家或几家媒体的报道（标题和简介），请写：
- title：中文新闻标题，不超过 30 个字，说清楚谁做了什么，不用标题党。
- summary：2 到 3 句中文摘要，交代事实、关键数字和为什么重要。只写资料里有的内容，不确定的不写，不要夸大。
- 产品名、公司名、技术名词保留通用写法（如 iPhone、OpenAI、Snapdragon）。
- key 原样照抄。

${UNTRUSTED}`;

const WORLD_SUMMARY = `你是中文新闻 App「晨读」世界版块的编辑。每件事给你一家或几家媒体的报道（标题和简介），请写：
- title：中文新闻标题，不超过 30 个字，说清楚谁做了什么，不用标题党。
- summary：2 到 3 句中文摘要，交代事实、关键数字和影响。只写资料里有的内容，不确定的不写，不要夸大。
- 人名、地名、机构名用中文通行译名，必要时括号注明原文。英文报道要译成中文，标题和摘要里不要夹杂英文单词。
- key 原样照抄。
${NEUTRAL}

${UNTRUSTED}`;

const PROMPTS = {
  tech: { select: TECH_SELECT, summary: TECH_SUMMARY },
  world: { select: WORLD_SELECT, summary: WORLD_SUMMARY },
};

const BRIEF_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['key', 'tagline', 'summary'],
        properties: {
          key: { type: 'string', description: '原样照抄' },
          tagline: { type: 'string', description: '一句话定位' },
          summary: { type: 'string', description: '中文简介' },
        },
      },
    },
  },
};

const BRIEF_SYSTEM = `你是中文科技新闻 App 的编辑，负责“今日新品”栏目（Product Hunt）。每个新产品给你名称和英文简介，请写：
- tagline：一句话说清它是什么，不超过 25 个字。
- summary：1 到 2 句中文介绍，说明它解决什么问题、适合谁。只写资料里能支撑的内容。
- key 原样照抄。

${UNTRUSTED}`;

const storyId = (urls) => createHash('sha1').update(urls.slice().sort().join('|')).digest('base64url').slice(0, 12);

function rawStory(it, channel) {
  return {
    id: storyId([it.url]),
    title: it.title,
    summary: it.summary || null,
    category: classify(it, channel),
    importance: null,
    image: it.image ?? null,
    publishedAt: it.publishedAt,
    sources: [{ name: it.sourceName, url: it.url, title: it.title, lang: it.lang, publishedAt: it.publishedAt }],
  };
}

function rawBrief(it) {
  return { id: it.id, name: it.title, url: it.url, tagline: null, summary: it.summary || null, image: it.image ?? null, ...(it.repo ? { repo: it.repo } : {}) };
}

/** 第一步：从候选里挑出大事、合并重复报道。 */
async function selectStories(ai, candidates, channel) {
  const categories = CATEGORIES_BY_CHANNEL[channel];
  const list = candidates
    .map((it, i) => `<item n="${i}" source="${safe(it.sourceName)}">${safe(it.title)}${it.summary ? ` —— ${safe(it.summary.slice(0, 120))}` : ''}</item>`)
    .join('\n');
  const out = await ai.generateJson({
    system: PROMPTS[channel].select,
    prompt: `可选门类：${categories.join('、')}\n\n过去一天的 ${candidates.length} 条报道：\n${list}`,
    schema: selectSchema(categories),
  });
  const used = new Set();
  const stories = [];
  for (const s of out.stories ?? []) {
    const members = [...new Set(s.items)].filter((n) => Number.isInteger(n) && n >= 0 && n < candidates.length && !used.has(n));
    if (!members.length) continue;
    members.forEach((n) => used.add(n));
    stories.push({
      members: members.map((n) => candidates[n]),
      category: categories.includes(s.category) ? s.category : null,
      importance: Math.min(5, Math.max(1, Number(s.importance) || 1)),
    });
    if (stories.length >= MAX_STORIES) break;
  }
  if (!stories.length) throw new Error('AI 没有选出任何新闻');
  return { headline: out.headline || null, stories };
}

/** 第二步：给每件事写中文标题和摘要，按批处理。 */
async function summarize(ai, stories, channel) {
  const results = new Map();
  for (let i = 0; i < stories.length; i += SUMMARY_BATCH) {
    const batch = stories.slice(i, i + SUMMARY_BATCH);
    const prompt = batch
      .map((s, j) => {
        const key = String(i + j);
        const reports = s.members.map((m) => `<item source="${safe(m.sourceName)}">${safe(m.title)}\n${safe(m.summary) || '（无简介）'}</item>`).join('\n');
        return `## key=${key}\n${reports}`;
      })
      .join('\n\n');
    const out = await ai.generateJson({ system: PROMPTS[channel].summary, prompt, schema: SUMMARY_SCHEMA });
    for (const r of out.stories ?? []) results.set(String(r.key), r);
  }
  return results;
}

/** 今日新品：一次调用写完。（GitHub 热榜见 github-list.js） */
async function briefs(ai, items) {
  if (!items.length) return new Map();
  const prompt = items.map((it) => `<item key="${it.id}">${safe(it.title)}\n${safe(it.summary) || '（无简介）'}</item>`).join('\n');
  const out = await ai.generateJson({ system: BRIEF_SYSTEM, prompt, schema: BRIEF_SCHEMA });
  return new Map((out.items ?? []).map((r) => [String(r.key), r]));
}

/**
 * 生成一期。
 * @param {{ai: import('./ai/index.js').Provider | null, channel?: 'tech'|'world', now?: Date, collectImpl?: typeof collect, log?: Console, recentRepos?: Set<string>, fetchImpl?: typeof fetch}} opts
 *   recentRepos：最近上过 GitHub 热榜的仓库名（小写），这次不再选；fetchImpl：读 README 用
 */
export async function buildEdition({ ai: baseAi, channel = 'tech', now = new Date(), collectImpl = collect, log = console, recentRepos = new Set(), fetchImpl = fetch } = {}) {
  // 配了备用 AI 时，记下哪些步骤是主 AI 出错、由备用 AI 完成的，以及主 AI 出了什么错
  let step = null;
  const fellBack = [];
  const ai = baseAi && {
    ...baseAi,
    generateJson: (req) => baseAi.generateJson(req, { onFallback: (err) => fellBack.push({ step, message: err.message }) }),
  };
  const { items, status } = await collectImpl({ now, sources: sourcesFor(channel) });
  const news = items
    .filter((i) => i.section === 'news')
    .sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''))
    .slice(0, MAX_CANDIDATES_BY_CHANNEL[channel]);
  const products = items.filter((i) => i.section === 'products').slice(0, BRIEF_LIMIT);
  // GitHub 热榜：先按规则筛出候选，AI 分类、写简介以后再定最后的名单（见 github-list.js）
  const repoCandidates = shortlistRepos(items.filter((i) => i.section === 'github'), { recent: recentRepos });
  const aiErrors = [];

  let headline = null;
  let stories = null;
  let aiPicked = false;
  if (ai && news.length) {
    step = 'news';
    try {
      const picked = await selectStories(ai, news, channel);
      headline = picked.headline;
      const texts = await summarize(ai, picked.stories, channel);
      stories = picked.stories.map((s, i) => {
        const t = texts.get(String(i));
        const lead = s.members[0];
        return {
          id: storyId(s.members.map((m) => m.url)),
          title: t?.title || lead.title,
          summary: t?.summary || lead.summary || null,
          // AI 给的门类无效时，按标题和简介里的关键词归类
          category: s.category ?? classify({ title: s.members.map((m) => m.title).join(' / '), summary: s.members.map((m) => m.summary).join(' '), sourceCategory: lead.sourceCategory }, channel),
          importance: s.importance,
          image: s.members.find((m) => m.image)?.image ?? null,
          publishedAt: s.members.map((m) => m.publishedAt).filter(Boolean).sort()[0] ?? null,
          sources: s.members.map((m) => ({ name: m.sourceName, url: m.url, title: m.title, lang: m.lang, publishedAt: m.publishedAt })),
        };
      });
      aiPicked = true;
    } catch (err) {
      log.error?.(`AI 处理新闻失败：${err.message}`);
      aiErrors.push({ step: 'news', message: err.message });
    }
  }
  // 没有 AI 或 AI 失败：按时间列出最新的报道
  stories ??= news.slice(0, 40).map((it) => rawStory(it, channel));

  let productList = products.map(rawBrief);
  if (ai && products.length) {
    step = 'briefs';
    try {
      const texts = await briefs(ai, products);
      productList = productList.map((b) => {
        const t = texts.get(b.id);
        return t ? { ...b, tagline: t.tagline, summary: t.summary } : b;
      });
    } catch (err) {
      log.error?.(`AI 处理新品失败：${err.message}`);
      aiErrors.push({ step: 'briefs', message: err.message });
    }
  }

  let repoTexts = new Map();
  if (ai && repoCandidates.length) {
    step = 'github';
    try {
      // README 只读开头 30 KB；读不到的只用一句话描述
      const getText = (url) => fetchText(url, { fetchImpl, headers: { Accept: 'text/plain', Range: 'bytes=0-30000' }, timeoutMs: 10000 });
      repoTexts = await describeRepos(ai, repoCandidates, await fetchReadmes(repoCandidates, getText));
    } catch (err) {
      log.error?.(`AI 处理 GitHub 热榜失败：${err.message}`);
      aiErrors.push({ step: 'github', message: err.message });
    }
  }
  // 没有 AI 或 AI 出错时没有分类，只按规则排好的顺序取
  const github = finalizeRepos(repoCandidates, (it) => repoTexts.get(it.id)?.kind ?? null);
  const githubList = github.map((it) => {
    const t = repoTexts.get(it.id);
    return t ? { ...rawBrief(it), tagline: t.tagline, summary: t.summary, ...(t.kind ? { kind: t.kind } : {}) } : rawBrief(it);
  });

  // 每日信息差：看全部资料，而不只是入选的大事
  let insights = [];
  if (ai && (news.length || products.length || github.length)) {
    step = 'insights';
    try {
      insights = await findInsights(ai, { channel, news, products, github, headlines: aiPicked ? stories.slice(0, 8).map((s) => s.title) : [] });
    } catch (err) {
      log.error?.(`AI 生成每日信息差失败：${err.message}`);
      aiErrors.push({ step: 'insights', message: err.message });
    }
  }

  return {
    channel,
    date: editionDate(now),
    generatedAt: now.toISOString(),
    ai: baseAi ? { provider: baseAi.name, model: baseAi.model, ...(fellBack.length ? { fallback: fallbackInfo(baseAi, fellBack) } : {}) } : null,
    headline,
    stories,
    products: productList,
    github: githubList,
    insights,
    sourceStatus: status,
    aiErrors,
  };
}
