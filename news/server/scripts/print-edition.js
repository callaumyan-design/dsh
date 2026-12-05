#!/usr/bin/env node
// 打印一期的概况（部署后在 Actions 日志里检查用）：标题、条数、门类、每日信息差、AI 和来源的问题。
//   node scripts/print-edition.js <edition.json>
// AI 出错或有来源抓取失败时输出 GitHub Actions 的 ::warning::，但不报错退出。
import fs from 'node:fs';

const e = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const count = (arr, key) => Object.entries(arr.reduce((m, x) => ((m[x[key] ?? '无'] = (m[x[key] ?? '无'] ?? 0) + 1), m), {}));
console.log(`${e.date}（生成于 ${e.generatedAt}）${e.ai ? `AI：${e.ai.model}` : '没有使用 AI'}`);
console.log(`标题：${e.headline ?? '（无）'}`);
console.log(`新闻 ${e.stories.length} 条：${count(e.stories, 'category').map(([k, v]) => `${k} ${v}`).join('、')}`);
console.log(`新品 ${e.products.length} 个，GitHub ${e.github.length} 个`);
const insights = e.insights ?? [];
console.log(`每日信息差 ${insights.length} 条：`);
for (const it of insights) console.log(`  [${it.kind ?? '-'}] ${it.title}（来源：${[...new Set(it.sources.map((s) => s.name))].join('、')}）`);
for (const err of e.aiErrors ?? []) console.log(`::warning::AI 步骤 ${err.step} 出错：${err.message}`);
const failed = (e.sourceStatus ?? []).filter((s) => !s.ok);
if (failed.length) console.log(`::warning::${failed.length} 个来源抓取失败：${failed.map((s) => `${s.name}（${s.error}）`).join('；')}`);
if (e.ai && !insights.length) console.log('::warning::这一期没有生成每日信息差');
