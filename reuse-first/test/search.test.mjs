import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseArgs, buildGithubQuery, ago, compactNumber, cleanRepoUrl,
  summarizeRepo, summarizeNpm, formatItem,
} from '../skill/scripts/search.mjs';

const NOW = new Date('2026-12-05T00:00:00Z').getTime();

test('parseArgs 把剩下的词拼成关键词', () => {
  const o = parseArgs(['pdf', 'table', '--lang', 'python', '--npm', '--min-stars', '0']);
  assert.equal(o.query, 'pdf table');
  assert.equal(o.lang, 'python');
  assert.equal(o.npm, true);
  assert.equal(o.minStars, 0);
  assert.equal(o.limit, 8);
});

test('buildGithubQuery 排除归档仓库，min-stars 为 0 时不加条件', () => {
  assert.equal(buildGithubQuery({ query: 'x', lang: 'go', minStars: 20 }), 'x archived:false stars:>=20 language:go');
  assert.equal(buildGithubQuery({ query: 'x', lang: null, minStars: 0 }), 'x archived:false');
});

test('ago 和 compactNumber', () => {
  assert.equal(ago('2026-12-04T12:00:00Z', NOW), '今天');
  assert.equal(ago('2026-11-20T00:00:00Z', NOW), '15 天前');
  assert.equal(ago('2026-06-05T00:00:00Z', NOW), '6 个月前');
  assert.equal(ago('2023-12-05T00:00:00Z', NOW), '3 年前');
  assert.equal(compactNumber(950), '950');
  assert.equal(compactNumber(1000), '1k');
  assert.equal(compactNumber(4210), '4.2k');
});

test('cleanRepoUrl 整理 npm 的仓库地址', () => {
  assert.equal(cleanRepoUrl('git+https://github.com/a/b.git'), 'https://github.com/a/b');
  assert.equal(cleanRepoUrl('git://github.com/a/b.git'), 'https://github.com/a/b');
  assert.equal(cleanRepoUrl(undefined), undefined);
});

const repo = (over = {}) => ({
  full_name: 'a/b', html_url: 'https://github.com/a/b', stargazers_count: 4210,
  pushed_at: '2026-11-20T00:00:00Z', license: { spdx_id: 'MIT' }, language: 'Python',
  description: ' 做某件事 ', fork: false, ...over,
});

test('summarizeRepo：正常仓库没有警告', () => {
  const s = summarizeRepo(repo(), NOW);
  assert.equal(s.license, 'MIT');
  assert.equal(s.description, '做某件事');
  assert.deepEqual(s.warnings, []);
});

test('summarizeRepo：没许可证、GPL、长期不更新、fork 都会提示', () => {
  assert.deepEqual(summarizeRepo(repo({ license: null }), NOW).warnings, ['没有许可证，只能参考']);
  assert.match(summarizeRepo(repo({ license: { spdx_id: 'AGPL-3.0' } }), NOW).warnings[0], /AGPL-3.0/);
  assert.equal(summarizeRepo(repo({ license: { spdx_id: 'NOASSERTION' } }), NOW).license, '其他');
  const old = summarizeRepo(repo({ pushed_at: '2023-01-01T00:00:00Z', fork: true }), NOW);
  assert.deepEqual(old.warnings, ['两年以上没更新', '是 fork']);
});

test('summarizeNpm 和 formatItem', () => {
  const s = summarizeNpm({
    package: { name: 'pkg', description: 'd', license: 'GPL-3.0', date: '2026-10-01T00:00:00Z',
      links: { repository: 'git+https://github.com/a/pkg.git', npm: 'https://www.npmjs.com/package/pkg' } },
    downloads: { monthly: 1500 },
  }, NOW);
  assert.equal(s.url, 'https://github.com/a/pkg');
  assert.match(s.warnings[0], /GPL-3.0/);
  const text = formatItem(s, NOW);
  assert.match(text, /^⚠ pkg {2}\(⬇ 1.5k\/月 · 更新 2 个月前 · GPL-3.0\)/);
  assert.match(text, /注意：GPL-3.0/);

  const ok = formatItem(summarizeRepo(repo(), NOW), NOW);
  assert.match(ok, /^• a\/b {2}\(⭐ 4.2k · 更新 15 天前 · MIT · Python\)/);
});
