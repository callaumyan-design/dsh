// 五个公开来源。每个来源负责两件事：
//   fetch(get)      把原始数据取回来（get 由 lib/fetch.mjs 提供）
//   parse(raw, now) 整理成统一格式，挑出够热门 / 有证据的，按热度从高到低排好
//
// 统一格式：
//   { id, title, zh, text, textZh, cat, author, url, date, image, metrics, retests, pick }
//   title 原标题；zh 中文标题；text 提示词全文；textZh 中文译文（有的来源自带）
//   metrics 来源给出的原始数字，不同来源之间不能直接比大小
import { isRecent, isTested } from '../site/lib.js';
import { parseCsv } from './csv.mjs';

export const CATS = ['写作', '编程', '学习', '工作', '生活', '图片', '视频', '技能'];

export const hasChinese = (s) => /[\u4e00-\u9fff]/.test(s ?? '');
export const tweetId = (url) => /(?:x|twitter)\.com\/[^/]+\/status\/(\d+)/.exec(url ?? '')?.[1] ?? null;
/** X 的帖子 ID 里编码了发布时间，可以直接算出日期 */
export const tweetDate = (id) => new Date(Number((BigInt(id) >> 22n) + 1288834974657n)).toISOString().slice(0, 10);
const byHeat = (key) => (a, b) => (b.metrics[key] ?? 0) - (a.metrics[key] ?? 0) || (a.id < b.id ? -1 : 1);

// ---------- AiShort：中文用户的复制次数 ----------
const AISHORT_CATS = [
  ['编程', ['code']],
  ['写作', ['write', 'article', 'text', 'comments', 'seo', 'social', 'speech', 'music']],
  ['学习', ['language', 'pedagogy', 'academic', 'philosophy', 'interpreter', 'mind']],
  ['工作', ['company', 'finance', 'professional', 'tool', 'ai']],
];
export function aishortCat(tags = []) {
  return AISHORT_CATS.find(([, words]) => tags.some((t) => words.includes(t)))?.[0] ?? '生活';
}
export const MIN_COPIES = 1000;

const aishort = {
  key: 'aishort',
  name: 'AiShort',
  home: 'https://www.aishort.top/',
  repo: 'https://github.com/rockbenben/ChatGPT-Shortcut',
  license: 'MIT',
  signal: '累计复制次数',
  async fetch(get) {
    const files = await get.repo('rockbenben/chatgpt-shortcut', ['/src/data/cards/*_zh-Hans.json']);
    return [...files.values()].map((s) => JSON.parse(s));
  },
  parse(cards) {
    return cards
      .filter((c) => c['zh-Hans']?.prompt && c.count >= MIN_COPIES)
      .map((c) => {
        const { title, prompt, description, remark } = c['zh-Hans'];
        return {
          id: `as-${c.id}`,
          title,
          zh: title,
          note: remark || null,
          text: prompt,
          textZh: hasChinese(description) && description !== prompt && !isMostlyChinese(prompt) ? description : null,
          cat: aishortCat(c.tags),
          author: null,
          url: `https://www.aishort.top/prompt/${c.id}`,
          date: null, // 累计数字，没有单条的热度时间
          metrics: { copies: c.count },
        };
      })
      .sort(byHeat('copies'));
  },
};
function isMostlyChinese(s) {
  return (s.match(/[\u4e00-\u9fff]/g)?.length ?? 0) > s.length * 0.3;
}

// ---------- X 上的图片提示词：点赞和浏览 ----------
export const MIN_LIKES = 400;
const ximage = {
  key: 'ximage',
  name: 'X 图片提示词（MeiGen 整理）',
  home: 'https://www.meigen.ai',
  repo: 'https://github.com/jau123/nanobanana-trending-prompts',
  license: 'CC BY 4.0',
  signal: 'X 点赞和浏览',
  async fetch(get) {
    const files = await get.repo('jau123/nanobanana-trending-prompts', ['/prompts/prompts.json']);
    return JSON.parse(files.get('prompts/prompts.json'));
  },
  parse(list) {
    return list
      .filter((r) => r.prompt && r.likes >= MIN_LIKES)
      .map((r) => ({
        id: `x-${r.id}`,
        title: headline(r.prompt),
        zh: null,
        text: r.prompt,
        cat: '图片',
        author: `@${r.author}`,
        url: r.source_url,
        date: r.date,
        metrics: { likes: r.likes, views: r.views },
      }))
      .sort(byHeat('likes'));
  },
};
/** 没有标题的提示词，拿开头一句当标题 */
export function headline(text, max = 60) {
  const line = text.replace(/[{}"*#`]/g, ' ').replace(/\s+/g, ' ').trim();
  const first = /^.{12,}?[.。!！?？:：](?=\s|$)/.exec(line)?.[0] ?? line;
  return first.length <= max ? first : `${first.slice(0, max).replace(/\s+\S*$/, '')}…`;
}

// ---------- 视频提示词：X 互动量 + 换模型重跑的复测结果 ----------
export const VIDEO_TESTED = 130;
export const VIDEO_RECENT = 100;
const xvideo = {
  key: 'xvideo',
  name: 'X 视频提示词（goodcase.ai 整理）',
  home: 'https://goodcase.ai',
  repo: 'https://github.com/LearnPrompt/awesome-seedance',
  license: 'MIT',
  signal: 'X 加权互动量、换模型复测',
  async fetch(get) {
    const files = await get.repo('learnprompt/awesome-seedance', ['/data/cases.json']);
    return JSON.parse(files.get('data/cases.json')).cases;
  },
  parse(cases, now) {
    const all = cases
      .filter((c) => c.promptFull && c.provenanceVerified)
      .map((c) => {
        const tid = tweetId(c.sourceUrl);
        return {
          id: tid ? `x-${tid}` : `gc-${c.slug}`,
          title: c.titleEn || c.title,
          zh: hasChinese(c.title) ? c.title : null,
          text: c.promptFull,
          cat: c.category === 'image' ? '图片' : '视频',
          author: c.creator || null,
          url: c.sourceUrl || c.goodcaseUrl,
          date: c.sourcePublishedAt?.slice(0, 10) ?? (tid ? tweetDate(tid) : null),
          image: c.posterUrl?.startsWith('https://media.goodcase.ai/') ? c.posterUrl : null,
          metrics: { interactions: c.weightedInteractions ?? 0 },
          retests: (c.retests ?? []).map((t) => ({
            model: t.model,
            verdict: t.verdict,
            score: Math.round(t.finalScore ?? 0),
            date: t.testedAt?.slice(0, 10) ?? null,
          })),
        };
      })
      .sort(byHeat('interactions'));
    const tested = all.filter(isTested).slice(0, VIDEO_TESTED);
    const recent = all.filter((e) => isRecent(e.date, now)).slice(0, VIDEO_RECENT);
    return [...new Set([...tested, ...recent])].sort(byHeat('interactions'));
  },
};

// ---------- prompts.chat：社区投票 ----------
const PC_CATS = [
  ['编程', /coding|develop|devops|vibe|data science|agent|automation|workflow/i],
  ['写作', /writing|copywrit|creative|music|journal/i],
  ['学习', /educat|learn|teach|academic|exam|stem|tutor|course|research/i],
  ['生活', /health|habit|mindset|self improvement|kids/i],
];
export const MIN_VOTES = 3;
const promptschat = {
  key: 'promptschat',
  name: 'prompts.chat',
  home: 'https://prompts.chat',
  repo: 'https://github.com/f/prompts.chat',
  license: 'CC0 1.0',
  signal: '社区投票数',
  async fetch(get) {
    const [json, csv] = await Promise.all([get.text('https://prompts.chat/prompts.json'), get.text('https://prompts.chat/prompts.csv')]);
    return { prompts: JSON.parse(json).prompts, full: parseCsv(csv) };
  },
  parse({ prompts, full }) {
    const texts = new Map(full.map((r) => [r.act, r.prompt]));
    return prompts
      .filter((p) => p.voteCount >= MIN_VOTES)
      .map((p) => {
        // prompts.json 只有前 500 字，全文按标题到 CSV 里找；对不上开头的不用，免得张冠李戴
        const preview = (p.contentPreview ?? '').replace(/(…|\.\.\.)$/, '');
        const csvText = texts.get(p.title);
        const squash = (s) => s.replace(/\s+/g, '').slice(0, 60);
        const text = csvText && squash(csvText).startsWith(squash(preview).slice(0, 40)) ? csvText : preview.length < 480 ? preview : null;
        const cat = { IMAGE: '图片', VIDEO: '视频', SKILL: '技能' }[p.type]
          ?? (/image generation/i.test(p.category?.name) ? '图片' : /video generation/i.test(p.category?.name) ? '视频' : PC_CATS.find(([, re]) => re.test(p.category?.name ?? ''))?.[0] ?? '工作');
        return {
          id: `pc-${p.id}`,
          title: p.title,
          zh: hasChinese(p.title) ? p.title : null,
          text,
          cat,
          author: p.author?.username ? `@${p.author.username}` : null,
          url: `https://prompts.chat/prompts/${p.id}_${p.slug}`,
          date: p.createdAt.slice(0, 10),
          metrics: { votes: p.voteCount },
        };
      })
      .filter((e) => e.text)
      .sort(byHeat('votes'));
  },
};

// ---------- awesome-gpt-image-2：编辑精选 ----------
const gptimage = {
  key: 'gptimage',
  name: 'awesome-gpt-image-2',
  home: 'https://github.com/freestylefly/awesome-gpt-image-2',
  repo: 'https://github.com/freestylefly/awesome-gpt-image-2',
  license: 'MIT',
  signal: '编辑精选（没有热度数字）',
  async fetch(get) {
    const files = await get.repo('freestylefly/awesome-gpt-image-2', ['/data/cases.json']);
    return JSON.parse(files.get('data/cases.json')).cases;
  },
  parse(cases) {
    return cases
      .filter((c) => c.prompt && c.featured)
      .sort((a, b) => b.id - a.id)
      .map((c) => {
        const tid = tweetId(c.sourceUrl);
        return {
          id: tid ? `x-${tid}` : `gi-${c.id}`,
          title: c.title,
          zh: hasChinese(c.title) ? c.title : null,
          text: c.prompt,
          cat: '图片',
          author: c.sourceLabel?.startsWith('@') ? c.sourceLabel : null,
          url: c.sourceUrl || c.githubUrl,
          date: tid ? tweetDate(tid) : null,
          metrics: {},
          pick: true,
        };
      });
  },
};

/** 顺序就是“推荐”排序里轮流出场的顺序：文字提示词用处最广，放最前 */
export const SOURCES = [aishort, ximage, xvideo, promptschat, gptimage];
