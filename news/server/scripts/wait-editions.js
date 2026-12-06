#!/usr/bin/env node
// 等各版块的新一期生成出来，并打印概况（部署后、设置 AI 后在 GitHub Actions 里用，也可以在本地用）。
//
//   node scripts/wait-editions.js --base https://dsh-news.azurewebsites.net/api/v1 --since 2026-12-05T18:40:56Z [--require-ai] [--timeout 720]
//   node scripts/wait-editions.js --file edition.json        只打印一期
//
// AI 或来源出错时输出 ::warning::。加 --require-ai 时，只要有一个版块 AI 什么都没生成（比如密钥无效）、
// 或者超时没等到新的一期，就以失败退出，方便在 Actions 里一眼看出来。
// 这个文件只用 Node 自带的功能：部署动作会删掉工作区里的 scripts/，工作流会先把它复制出去再运行。
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CHANNELS = { tech: '科技', world: '世界' };

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
const requireAi = process.argv.includes('--require-ai');

function tally(list, key) {
  const m = new Map();
  for (const x of list) m.set(x[key] ?? '无', (m.get(x[key] ?? '无') ?? 0) + 1);
  return [...m].map(([k, v]) => `${k} ${v}`).join('、');
}

/** 打印一期，返回问题列表 */
export function describe(e) {
  const problems = [];
  const name = CHANNELS[e.channel ?? 'tech'] ?? e.channel;
  const fb = e.ai?.fallback;
  console.log(`\n【${name}】${e.date}（生成于 ${e.generatedAt}）${e.ai ? `AI：${e.ai.model}${fb ? `（${fb.steps.join('、')} 改由备用 ${fb.model} 完成）` : ''}` : '没有使用 AI'}`);
  console.log(`标题：${e.headline ?? '（无）'}`);
  console.log(`新闻 ${e.stories.length} 条：${tally(e.stories, 'category')}`);
  if ((e.channel ?? 'tech') === 'tech') console.log(`新品 ${e.products.length} 个，GitHub ${e.github.length} 个`);
  const insights = e.insights ?? [];
  console.log(`每日信息差 ${insights.length} 条：`);
  for (const it of insights) console.log(`  [${it.kind ?? '-'}] ${it.title}（来源：${[...new Set(it.sources.map((s) => s.name))].join('、')}）`);
  // 同一步骤可能有好几次请求，原因相同的只打印一次
  for (const line of new Set((fb?.errors ?? []).map((err) => `主 AI 在 ${err.step} 步骤出错，已改用备用 AI：${err.message}`))) console.log(`::notice::【${name}】${line}`);
  for (const err of e.aiErrors ?? []) console.log(`::warning::【${name}】AI 步骤 ${err.step} 出错：${err.message}`);
  const failed = (e.sourceStatus ?? []).filter((s) => !s.ok);
  if (failed.length) console.log(`::warning::【${name}】${failed.length} 个来源抓取失败：${failed.map((s) => `${s.name}（${s.error}）`).join('；')}`);
  if (e.ai && !e.headline) problems.push(`【${name}】AI 没有生成任何内容，检查 AI 密钥是否有效`);
  else if (e.ai && !insights.length) console.log(`::warning::【${name}】这一期没有生成每日信息差`);
  return problems;
}

// 被别的脚本 import 时只提供 describe()，不执行下面的等待
const isMain = Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) await main();

async function main() {
  const file = arg('file');
  if (file) {
    describe(JSON.parse(fs.readFileSync(file, 'utf8')));
    process.exit(0);
  }

  const base = (arg('base') ?? '').replace(/\/+$/, '');
  const since = arg('since');
  const timeout = Number(arg('timeout') ?? 720) * 1000;
  if (!base || !since) {
    console.error('用法：node scripts/wait-editions.js --base <接口地址> --since <触发时间> [--require-ai]');
    process.exit(2);
  }

  const pending = new Set(Object.keys(CHANNELS));
  const problems = [];
  const deadline = Date.now() + timeout;
  while (pending.size && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15_000));
    for (const ch of [...pending]) {
      try {
        const res = await fetch(`${base}${ch === 'tech' ? '' : `/${ch}`}/editions/latest`, { signal: AbortSignal.timeout(20_000) });
        if (!res.ok) continue;
        const e = await res.json();
        if (e.generatedAt >= since) {
          pending.delete(ch);
          problems.push(...describe(e));
        }
      } catch {
        // 函数重启中，下一轮再试
      }
    }
  }
  for (const ch of pending) problems.push(`【${CHANNELS[ch]}】${Math.round(timeout / 60000)} 分钟内没有等到新的一期`);
  for (const p of problems) console.log(`${requireAi ? '::error::' : '::warning::'}${p}`);
  process.exit(requireAi && problems.length ? 1 : 0);
}
