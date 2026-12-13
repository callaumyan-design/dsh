#!/usr/bin/env node
// 用 GitHub Trending 现在的数据，对比旧标准和新标准挑出来的 GitHub 热榜。只打印，不写存储、不推送。
//   node scripts/preview-github.js [--base https://dsh-news.azurewebsites.net/api/v1]
// “最近上过榜”的仓库从线上 API 读最近 30 天的期。
// 有 GEMINI_API_KEY（或服务器那样的 AI_* 设置）时用 AI 分类、写一句话定位；没有时只按规则。
// “晨读（检查新闻来源）”工作流会运行它（我们的开发环境连不上 GitHub）。
import { SOURCES } from '../src/lib/sources/config.js';
import { fetchTrending, parseTrending } from '../src/lib/sources/github.js';
import { fetchText } from '../src/lib/sources/index.js';
import { REPEAT_DAYS, MIN_STARS_TODAY, describeRepos, fetchReadmes, finalizeRepos, looksLikeCollection, looksUnfit, shortlistRepos } from '../src/lib/github-list.js';
import { createProvider } from '../src/lib/ai/index.js';
import { editionDate } from '../src/lib/pipeline.js';
import { githubEnv } from './github-env.js';

const args = process.argv.slice(2);
const base = (args.includes('--base') ? args[args.indexOf('--base') + 1] : 'https://dsh-news.azurewebsites.net/api/v1').replace(/\/+$/, '');
const source = SOURCES.find((s) => s.id === 'github');
const today = editionDate(new Date());
const getJson = async (url) => JSON.parse(await fetchText(url, { headers: { Accept: 'application/json' } }));
const fmt = (n) => (n == null ? '-' : n.toLocaleString('en-US'));
const line = (i, it, extra = '') => `${String(i + 1).padStart(2)}. ${it.title.padEnd(44)} +${fmt(it.repo.starsToday).padEnd(6)} ★ ${fmt(it.repo.stars).padEnd(8)} ${(it.repo.language ?? '-').padEnd(11)}${extra}`;

// 最近 30 天上过榜的
const from = new Date(Date.parse(`${today}T00:00:00Z`) - REPEAT_DAYS * 86400_000).toISOString().slice(0, 10);
const dates = (await getJson(`${base}/editions`)).map((e) => e.date).filter((d) => d >= from && d < today);
const recent = new Set();
for (const d of dates) for (const g of (await getJson(`${base}/editions/${d}`)).github ?? []) recent.add(g.name.toLowerCase());
console.log(`今天 ${today}；最近 ${dates.length} 期（${dates.at(-1) ?? '-'} ~ ${dates[0] ?? '-'}）上过榜的仓库 ${recent.size} 个`);

// 旧标准：总榜前 10，GitHub 自己的顺序
const main = parseTrending(await fetchText(source.url), source);
const why = (it) =>
  [recent.has(it.title.toLowerCase()) && '最近上过榜', (it.repo.starsToday ?? 0) < MIN_STARS_TODAY && `今天不到 ${MIN_STARS_TODAY} 星`, looksLikeCollection(it.title) && '资料合集', looksUnfit(it.title) && '不宜推荐']
    .filter(Boolean)
    .join('、');
console.log(`\n【旧标准】总榜前 10（总榜共 ${main.length} 个，按 GitHub 的顺序）：`);
main.slice(0, 10).forEach((it, i) => console.log(line(i, it, why(it) ? `  ✗ 新标准不要：${why(it)}` : '')));

// 新标准
const pool = await fetchTrending(source, (url) => fetchText(url));
const shortlist = shortlistRepos(pool, { recent });
console.log(`\n【新标准】总榜和 ${source.languages.length} 个语言分榜共 ${pool.length} 个仓库${pool.note ? `（${pool.note}）` : ''}，按规则筛完留下 ${shortlist.length} 个交给 AI`);

const ai = process.env.GEMINI_API_KEY ? createProvider(githubEnv({}, { gemini: { key: process.env.GEMINI_API_KEY, model: process.env.GEMINI_MODEL } }).env) : createProvider(process.env);
let texts = new Map();
if (ai) {
  const getText = (url) => fetchText(url, { headers: { Accept: 'text/plain', Range: 'bytes=0-30000' }, timeoutMs: 10000 });
  const readmes = await fetchReadmes(shortlist, getText);
  console.log(`读到 ${readmes.size} 个 README；AI：${ai.model}`);
  const t0 = Date.now();
  texts = await describeRepos(ai, shortlist, readmes);
  console.log(`AI 用时 ${((Date.now() - t0) / 1000).toFixed(1)} 秒`);
} else {
  console.log('没有配置 AI：不分类，按规则取前 10');
}
const kindOf = (it) => texts.get(it.id)?.kind ?? null;
const skipped = [];
const picked = finalizeRepos(shortlist, kindOf, { onSkip: (it, reason) => skipped.push([it, reason]) });
console.log(`\n最后上榜 ${picked.length} 个（按今天新增的 star 排序）：`);
picked.forEach((it, i) => console.log(line(i, it, `  [${kindOf(it) ?? '-'}] ${texts.get(it.id)?.tagline ?? it.summary ?? ''}`)));
if (skipped.length) {
  console.log('\n交给 AI 但没选上的：');
  for (const [it, reason] of skipped) console.log(`  ${it.title}（+${fmt(it.repo.starsToday)}）：${reason}${texts.get(it.id)?.tagline ? `；${texts.get(it.id).tagline}` : ''}`);
}
const unfit = pool.filter((it) => looksUnfit(it.title) && (it.repo.starsToday ?? 0) >= MIN_STARS_TODAY);
if (unfit.length) console.log(`\n名字一看就不宜推荐、直接去掉的：${unfit.map((it) => it.title).join('、')}`);
