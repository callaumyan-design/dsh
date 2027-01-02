#!/usr/bin/env node
// 自动更新重置记录（GitHub Actions 每天跑两次，见 .github/workflows/reset-update.yml）：
//   1. 抓两个追踪站的页面，读出它们标成“重置 / 补发”的记录（sources.mjs）；
//   2. 日历里还没有的就写进 site/resets.json，并把 checked 改成今天（页面底部显示“最后检查”）。
// 不用 AI，也不需要任何密钥。写之前用 lib.validate 检查，有问题就整个放弃，不会写坏数据。
//
// 用法（在 reset/ 目录）：
//   node scripts/update.mjs             更新
//   node scripts/update.mjs --dry-run   只列出会新收哪些，不改文件
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as lib from '../site/lib.js';
import { PAGES, PARSERS, findNew } from './sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'site/resets.json');
const IGNORE = path.join(ROOT, 'scripts/ignore.json');
const LOOKBACK = 90; // 天。停了一阵子再恢复时也能补上
const DRY = process.argv.includes('--dry-run');

async function readPage({ provider, site, url }) {
  const res = await fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; ai-reset-calendar/1.0)', accept: 'text/html' },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const records = PARSERS[site](await res.text());
  // 每个页面都有好几条历史重置；一条都读不出来说明网站改版了，不能当成“没有新的重置”
  if (!records.some((r) => r.type === 'reset')) throw new Error('页面里读不出记录，可能改版了');
  return records.map((r) => ({ ...r, provider, site }));
}

async function main() {
  const data = JSON.parse(fs.readFileSync(DATA, 'utf8'));
  const ignore = new Set(Object.keys(JSON.parse(fs.readFileSync(IGNORE, 'utf8'))));

  const results = await Promise.allSettled(PAGES.map(readPage));
  const records = [];
  const ok = new Set();
  results.forEach((r, i) => {
    const p = PAGES[i];
    if (r.status === 'fulfilled') {
      records.push(...r.value);
      ok.add(p.provider);
    } else console.log(`::warning::${p.site} 的 ${p.provider} 页面没读到：${r.reason?.message ?? r.reason}`);
  });
  const missing = data.providers.filter((p) => !ok.has(p.id)).map((p) => p.name);
  if (missing.length) throw new Error(`${missing.join('、')} 在两个追踪站上都没读到，这次不更新`);

  const now = Date.now();
  const existing = data.events.map((e) => ({ provider: e.provider, time: lib.eventTime(e) }));
  const added = findNew(records, existing, ignore, now - LOOKBACK * 86400000, now);
  const today = lib.fromDay(lib.todayBJ());
  console.log(added.length ? `新收录 ${added.length} 次：` : '没有新的重置。');
  for (const e of added) console.log(`- ${e.provider} ${lib.formatBJ(lib.eventTime(e))} ${e.kind}${e.partial ? '（部分人）' : ''} ${e.reason} ${e.source}`);
  if (DRY) return;

  data.events.push(...added);
  if (added.length) data.updated = today;
  data.checked = today;
  const errors = lib.validate(data);
  if (errors.length) throw new Error(`新数据没通过检查，放弃这次更新：\n${errors.join('\n')}`);
  fs.writeFileSync(DATA, `${JSON.stringify(data, null, 1)}\n`);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `added=${added.length}\n`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
