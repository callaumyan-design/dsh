#!/usr/bin/env node
// 按现在的标准重排往期的 GitHub 热榜（科技版块）。新闻、新品、每日信息差都不动，不推送。
//
//   node scripts/regithub.js 7                                最近 7 期（不含今天）
//   node scripts/regithub.js --dates 2026-12-07,2026-12-13    只重排这几天
//   加 --dry-run 只打印，不写存储
//
// GitHub 查不到过去某天的榜单，所以只能从那一期存下的仓库（当时的总榜前 10）里按现在的标准重新挑，个数会比新的期少。
// 按日期从早到晚重排，“最近 30 天上过榜”用的是重排以后的名单。AI 出错就停下，那一天和后面的都不改。
// 需要 AzureWebJobsStorage 和 AI_*（同 backfill.js），一般通过“晨读（补录往期）”工作流运行。
import { createProvider } from '../src/lib/ai/index.js';
import { editionDate } from '../src/lib/pipeline.js';
import { azureStore } from '../src/lib/store.js';
import { reselectRepos } from '../src/lib/github-list.js';
import { reposShownRecently } from '../src/lib/runtime.js';

const args = process.argv.slice(2);
const days = Number(args.find((a) => /^\d+$/.test(a)) ?? 7);
const only = (args.includes('--dates') ? args[args.indexOf('--dates') + 1] : '').split(',').filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
const dryRun = args.includes('--dry-run');

const today = editionDate(new Date());
const noon = new Date(`${today}T12:00:00+08:00`).getTime();
const dates = only.length ? [...only].sort() : Array.from({ length: days }, (_, i) => editionDate(new Date(noon - (days - i) * 86400_000)));

const store = await azureStore(process.env.AzureWebJobsStorage);
const ai = createProvider(process.env);
console.log(`重排 ${dates[0]} ~ ${dates.at(-1)} 的 GitHub 热榜${dryRun ? '（只打印，不写存储）' : ''}；AI：${ai ? `${ai.model}${ai.fallback ? `，备用 ${ai.fallback.model}` : ''}` : '没有'}`);

// 只打印时存储不会变，前面几天重排的结果也要算进“最近上过榜”
const changed = new Map();
const view = {
  listEditions: (...a) => store.listEditions(...a),
  getEdition: async (date, channel) => (channel === 'tech' && changed.has(date) ? changed.get(date) : store.getEdition(date, channel)),
};
const show = (b, i) => `  ${String(i + 1).padStart(2)}. ${b.name.padEnd(44)} +${String(b.repo?.starsToday ?? '-').padEnd(6)}${b.kind ? ` [${b.kind}]` : ''} ${b.tagline ?? ''}`;

for (const date of dates) {
  const edition = await store.getEdition(date, 'tech');
  if (!edition) {
    console.log(`\n${date}：没有这一期，跳过`);
    continue;
  }
  const recent = await reposShownRecently(view, 'tech', date);
  const { github, error } = await reselectRepos(edition, { ai, recent });
  if (error) {
    console.log(`::error::${date}：AI 出错，这一天和后面的都没改：${error.message}`);
    process.exit(1);
  }
  console.log(`\n${date}：原来 ${edition.github.length} 个 → 现在 ${github.length} 个`);
  console.log('原来：');
  edition.github.forEach((b, i) => console.log(show(b, i)));
  console.log('现在：');
  github.forEach((b, i) => console.log(show(b, i)));
  const next = { ...edition, github, githubReselectedAt: new Date().toISOString() };
  changed.set(date, next);
  if (!dryRun) await store.putEdition(next);
}
console.log(dryRun ? '\n只打印，没有写存储' : '\n已写入');
