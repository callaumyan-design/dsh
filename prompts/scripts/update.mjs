#!/usr/bin/env node
// 更新数据：抓取各来源 → 精选按名单取、其余按规则挑 → 写入 site/data/。
//   node scripts/update.mjs             写文件
//   node scripts/update.mjs --dry-run   只打印结果
//   node scripts/update.mjs --refresh   精选也采用来源的新正文（用之前先读一遍 diff）
// 某个来源抓取失败时沿用它上一次的数据；全部失败才报错。
import { readFile, writeFile } from 'node:fs/promises';
import { makeGetter } from '../lib/fetch.mjs';
import { PICKS, SOURCES } from '../lib/sources.mjs';
import { select } from '../lib/select.mjs';
import { VIEWS, isTested } from '../site/lib.js';

const dryRun = process.argv.includes('--dry-run');
const refresh = process.argv.includes('--refresh');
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

/** 上一次写出去的条目，连同正文 */
const oldTexts = new Map(oldText.map((t) => [t.id, t]));
const old = new Map(oldIndex.map((e) => [e.id, { ...e, textZh: null, ...oldTexts.get(e.id) }]));

const get = makeGetter();
const results = await Promise.all(SOURCES.map(async (s) => {
  const before = oldMeta.sources.find((m) => m.key === s.key);
  // 开源项目只给精选供稿，正文读过就定下来了：没有新增条目就不用再下载
  if (s.library && !refresh && PICKS.every((p) => !p.from?.startsWith(`${s.repo.slice(19)}/`) || old.get(p.id)?.why)) {
    return { ...s, entries: [], updated: before?.updated ?? null, parsed: before?.parsed ?? 0, ok: true };
  }
  try {
    const entries = s.parse(await s.fetch(get));
    // 数量突然少一半多半是对方改了格式，不是真的没有了
    if (entries.length < Math.max(1, (before?.parsed ?? 0) / 2)) throw new Error(`只解析出 ${entries.length} 条，上次有 ${before?.parsed} 条`);
    return { ...s, entries, updated: today, parsed: entries.length, ok: true };
  } catch (e) {
    console.warn(`⚠ ${s.name} 更新失败，沿用 ${before?.updated ?? '（无）'} 的数据：${e.message}`);
    const entries = [...old.values()].filter((x) => !x.why && x.sources[0] === s.key);
    return { ...s, entries, updated: before?.updated ?? null, parsed: before?.parsed ?? 0, ok: false };
  }
}));
if (!results.some((r) => r.ok && !r.library)) {
  console.error('所有来源都失败了，不更新');
  process.exit(1);
}

const { entries, changed, missing } = select(results, PICKS, { old, titles, exclude, now, refresh });
if (missing.length) {
  console.error(`精选名单里这些找不到原文：${missing.join('、')}`);
  process.exit(1);
}
if (changed.length) console.warn(`⚠ 这些精选的来源改过正文，没有采用，读过后用 --refresh 更新：${changed.join('、')}`);
const count = (list, f) => list.reduce((m, x) => ((m[f(x)] = (m[f(x)] ?? 0) + 1), m), {});
console.log(`共 ${entries.length} 条：精选 ${entries.filter((e) => e.why).length}，实测有效 ${entries.filter(isTested).length}，近期热门 ${entries.filter((e) => VIEWS.recent.has(e, now)).length}`);
console.log(count(entries, (e) => e.sources[0]), count(entries, (e) => e.cat));

if (!dryRun) {
  // 每条一行，更新时 diff 小，也方便看
  const lines = (list) => `[\n${list.map((x) => JSON.stringify(x)).join(',\n')}\n]\n`;
  const preview = (s) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > 140 ? `${t.slice(0, 140)}…` : t; };
  const index = entries.map(({ text, textZh, preview: _, ...e }) => ({ ...e, preview: preview(textZh ?? text) }));
  // 正文按 id 排，名次变化时这个文件不跟着变
  const texts = entries.map(({ id, text, textZh }) => ({ id, text, ...(textZh ? { textZh } : {}) })).sort((a, b) => (a.id < b.id ? -1 : 1));
  const meta = {
    updated: today,
    sources: SOURCES.map(({ key, name, home, repo, license, signal, library }) => ({
      key, name, home, repo, license, signal, library,
      updated: results.find((r) => r.key === key).updated,
      parsed: results.find((r) => r.key === key).parsed,
      count: entries.filter((e) => e.sources.includes(key)).length,
    })),
  };
  await Promise.all([
    writeFile(file('site/data/index.json'), lines(index)),
    writeFile(file('site/data/text.json'), lines(texts)),
    writeFile(file('site/data/meta.json'), `${JSON.stringify(meta, null, 2)}\n`),
  ]);
}
