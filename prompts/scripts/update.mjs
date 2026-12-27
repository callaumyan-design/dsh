#!/usr/bin/env node
// 更新数据：抓取五个来源 → 筛选合并 → 写入 site/data/。
//   node scripts/update.mjs             写文件
//   node scripts/update.mjs --dry-run   只打印结果
// 某个来源抓取失败时沿用它上一次的数据；全部失败才报错。
import { readFile, writeFile } from 'node:fs/promises';
import { makeGetter } from '../lib/fetch.mjs';
import { SOURCES } from '../lib/sources.mjs';
import { combine } from '../lib/select.mjs';
import { isTested } from '../site/lib.js';

const dryRun = process.argv.includes('--dry-run');
const file = (p) => new URL(`../${p}`, import.meta.url);
const readJson = async (p, fallback) => {
  try { return JSON.parse(await readFile(file(p), 'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
};

const now = Date.now();
const today = new Date(now).toISOString().slice(0, 10);
const [titles, exclude, oldIndex, oldText, oldMeta] = await Promise.all([
  readJson('data/titles.json', {}), readJson('data/exclude.json', {}),
  readJson('site/data/index.json', []), readJson('site/data/text.json', []), readJson('site/data/meta.json', { sources: [] }),
]);

/** 把上一次写出去的数据还原成来源条目 */
function previous(key) {
  const texts = new Map(oldText.map((t) => [t.id, t]));
  return oldIndex.filter((e) => e.sources[0] === key).map((e) => ({ ...e, text: texts.get(e.id)?.text ?? '', textZh: texts.get(e.id)?.textZh ?? null }));
}

const get = makeGetter();
const results = await Promise.all(SOURCES.map(async (s) => {
  const old = previous(s.key);
  const oldDate = oldMeta.sources.find((m) => m.key === s.key)?.updated ?? null;
  try {
    const entries = s.parse(await s.fetch(get), now);
    // 数量突然少一半多半是对方改了格式，不是真的没有了
    if (entries.length < Math.max(1, old.length / 2)) throw new Error(`只解析出 ${entries.length} 条，上次有 ${old.length} 条`);
    return { key: s.key, entries, updated: today, ok: true };
  } catch (e) {
    console.warn(`⚠ ${s.name} 更新失败，沿用 ${oldDate ?? '（无）'} 的数据：${e.message}`);
    return { key: s.key, entries: old, updated: oldDate, ok: false };
  }
}));
if (!results.some((r) => r.ok)) {
  console.error('所有来源都失败了，不更新');
  process.exit(1);
}

const { entries, dropped } = combine(results, { titles, exclude });
const count = (list, f) => list.reduce((m, x) => ((m[f(x)] = (m[f(x)] ?? 0) + 1), m), {});
console.log(`共 ${entries.length} 条`, count(entries, (e) => e.sources[0]), count(entries, (e) => e.cat));
console.log(`实测有效 ${entries.filter(isTested).length} 条；没有中文标题 ${entries.filter((e) => !e.zh).length} 条；剔除 ${dropped.length} 条`, count(dropped, ([, why]) => why));

if (!dryRun) {
  // 每条一行，更新时 diff 小，也方便看
  const lines = (list) => `[\n${list.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`;
  const preview = (s) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > 140 ? `${t.slice(0, 140)}…` : t; };
  const index = entries.map(({ text, textZh, rank, ...e }) => ({ ...e, preview: preview(textZh ?? text) }));
  // 正文按 id 排，名次变化时这个文件不跟着变
  const texts = entries.map(({ id, text, textZh }) => ({ id, text, ...(textZh ? { textZh } : {}) })).sort((a, b) => (a.id < b.id ? -1 : 1));
  const meta = {
    updated: today,
    sources: SOURCES.map(({ key, name, home, repo, license, signal }) => ({
      key, name, home, repo, license, signal,
      updated: results.find((r) => r.key === key).updated,
      count: entries.filter((e) => e.sources.includes(key)).length,
    })),
  };
  await Promise.all([
    writeFile(file('site/data/index.json'), lines(index)),
    writeFile(file('site/data/text.json'), lines(texts)),
    writeFile(file('site/data/meta.json'), `${JSON.stringify(meta, null, 2)}\n`),
  ]);
}
