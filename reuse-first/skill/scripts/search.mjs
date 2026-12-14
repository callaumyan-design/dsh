#!/usr/bin/env node
// 搜现成的开源项目：GitHub 仓库，可选 npm 包。
// 不需要安装依赖，Node 18+ 直接跑。
//
//   node search.mjs "<关键词>" [--lang python] [--min-stars 20] [--limit 8] [--npm] [--json]
//
// 有 GITHUB_TOKEN / GH_TOKEN 环境变量，或者本机已登录 gh，会自动带上令牌（搜索额度 10 → 30 次/分钟）。

import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const DAY = 24 * 60 * 60 * 1000;
export const STALE_DAYS = 730;

export function parseArgs(argv) {
  const opts = { query: [], lang: null, minStars: 20, limit: 8, npm: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--lang') opts.lang = argv[++i];
    else if (a === '--min-stars') opts.minStars = Number(argv[++i]);
    else if (a === '--limit') opts.limit = Number(argv[++i]);
    else if (a === '--npm') opts.npm = true;
    else if (a === '--json') opts.json = true;
    else if (a === '-h' || a === '--help') opts.help = true;
    else opts.query.push(a);
  }
  opts.query = opts.query.join(' ').trim();
  return opts;
}

export function buildGithubQuery({ query, lang, minStars }) {
  const parts = [query, 'archived:false'];
  if (minStars > 0) parts.push(`stars:>=${minStars}`);
  if (lang) parts.push(`language:${lang}`);
  return parts.join(' ');
}

export function ago(iso, now = Date.now()) {
  if (!iso) return '?';
  const days = Math.floor((now - new Date(iso).getTime()) / DAY);
  if (days < 1) return '今天';
  if (days < 30) return `${days} 天前`;
  if (days < 365) return `${Math.floor(days / 30)} 个月前`;
  return `${(days / 365).toFixed(1).replace(/\.0$/, '')} 年前`;
}

export function compactNumber(n) {
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(n);
}

export function licenseWarnings(license) {
  if (!license) return ['没有许可证，只能参考'];
  if (/^(A?GPL|LGPL)/i.test(license)) return [`${license}，分发时有传染性要求`];
  return [];
}

// npm 的仓库地址常写成 git+https://...git，整理成能直接打开的网址。
export function cleanRepoUrl(url) {
  if (!url) return url;
  return url.replace(/^git\+/, '').replace(/^git:\/\//, 'https://').replace(/\.git$/, '');
}

// 把 GitHub 返回的仓库整理成统一格式，并给出需要注意的地方。
export function summarizeRepo(r, now = Date.now()) {
  const license = r.license?.spdx_id && r.license.spdx_id !== 'NOASSERTION' ? r.license.spdx_id : r.license ? '其他' : null;
  const warnings = licenseWarnings(license);
  if (r.pushed_at && now - new Date(r.pushed_at).getTime() > STALE_DAYS * DAY) warnings.push('两年以上没更新');
  if (r.fork) warnings.push('是 fork');
  return {
    source: 'github',
    name: r.full_name,
    url: r.html_url,
    stars: r.stargazers_count,
    updated: r.pushed_at,
    license,
    language: r.language,
    description: (r.description || '').trim(),
    warnings,
  };
}

export function summarizeNpm(o, now = Date.now()) {
  const p = o.package;
  const warnings = licenseWarnings(p.license);
  if (p.date && now - new Date(p.date).getTime() > STALE_DAYS * DAY) warnings.push('两年以上没发版');
  return {
    source: 'npm',
    name: p.name,
    url: cleanRepoUrl(p.links?.repository) || p.links?.npm,
    downloads: o.downloads?.monthly,
    updated: p.date,
    license: p.license || null,
    description: (p.description || '').trim(),
    warnings,
  };
}

export function formatItem(item, now = Date.now()) {
  const metric = item.source === 'github'
    ? `⭐ ${compactNumber(item.stars)}`
    : item.downloads != null ? `⬇ ${compactNumber(item.downloads)}/月` : '';
  const meta = [metric, `更新 ${ago(item.updated, now)}`, item.license || '无许可证', item.language].filter(Boolean).join(' · ');
  const lines = [`${item.warnings.length ? '⚠' : '•'} ${item.name}  (${meta})`];
  if (item.description) lines.push(`  ${item.description.slice(0, 160)}`);
  if (item.warnings.length) lines.push(`  注意：${item.warnings.join('；')}`);
  if (item.url) lines.push(`  ${item.url}`);
  return lines.join('\n');
}

function githubToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN;
  if (process.env.GH_TOKEN) return process.env.GH_TOKEN;
  try {
    return execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim() || null;
  } catch {
    return null;
  }
}

async function searchGithub(opts) {
  const url = new URL('https://api.github.com/search/repositories');
  url.searchParams.set('q', buildGithubQuery(opts));
  url.searchParams.set('per_page', String(opts.limit));
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'reuse-first-search' };
  const token = githubToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const hint = res.status === 403 || res.status === 429 ? '（搜索额度用完了，等一分钟，或设置 GITHUB_TOKEN）' : '';
    throw new Error(`GitHub 搜索失败：HTTP ${res.status}${hint}`);
  }
  const data = await res.json();
  return { total: data.total_count, items: data.items.map((r) => summarizeRepo(r)) };
}

async function searchNpm(opts) {
  const url = new URL('https://registry.npmjs.org/-/v1/search');
  url.searchParams.set('text', opts.query);
  url.searchParams.set('size', String(opts.limit));
  const res = await fetch(url, { headers: { 'User-Agent': 'reuse-first-search' } });
  if (!res.ok) throw new Error(`npm 搜索失败：HTTP ${res.status}`);
  const data = await res.json();
  return { total: data.total, items: data.objects.map((o) => summarizeNpm(o)) };
}

const HELP = `用法：node search.mjs "<关键词>" [选项]

  --lang <语言>      只看某种语言的仓库，如 python、typescript、go
  --min-stars <n>    最少 star 数，默认 20（填 0 不限）
  --limit <n>        每个来源最多列几个，默认 8
  --npm              同时搜 npm 包
  --json             输出 JSON，方便程序处理

建议中英文关键词各搜一次。PyPI 没有搜索接口，Python 包请用网页搜索 site:pypi.org。`;

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || !opts.query) {
    console.log(HELP);
    process.exit(opts.help ? 0 : 1);
  }

  const tasks = [['GitHub', searchGithub(opts)]];
  if (opts.npm) tasks.push(['npm', searchNpm(opts)]);
  const results = await Promise.allSettled(tasks.map(([, p]) => p));

  if (opts.json) {
    const out = {};
    tasks.forEach(([name], i) => {
      const r = results[i];
      out[name] = r.status === 'fulfilled' ? r.value : { error: r.reason.message };
    });
    console.log(JSON.stringify(out, null, 2));
    return;
  }

  let failed = 0;
  tasks.forEach(([name], i) => {
    const r = results[i];
    if (r.status === 'rejected') {
      failed++;
      console.log(`## ${name}\n${r.reason.message}\n`);
      return;
    }
    const { total, items } = r.value;
    console.log(`## ${name}：共 ${total} 个结果，列出前 ${items.length} 个\n`);
    if (!items.length) console.log('没有找到，换个说法或去掉 --lang / 调低 --min-stars 再试。\n');
    for (const item of items) console.log(formatItem(item) + '\n');
  });
  if (failed === tasks.length) process.exit(2);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(2);
  });
}
