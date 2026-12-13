// GitHub Trending 每日榜。GitHub 没有官方 Trending API，只能读页面。
// 除了总榜，还读几个主要语言的分榜（来源配置里的 languages）：总榜每天只有十几个仓库，
// 去掉最近上过榜的就不够挑了。怎么挑见 lib/github-list.js。
import { parse } from 'node-html-parser';

const toInt = (t) => {
  const m = String(t ?? '').replace(/,/g, '').match(/\d+/);
  return m ? Number(m[0]) : null;
};
const clean = (t) => String(t ?? '').replace(/\s+/g, ' ').trim();

/** 返回 GitHub 给出的顺序。页面结构变了就报错。 */
export function parseTrending(html, source) {
  const rows = parse(html).querySelectorAll('article.Box-row');
  if (!rows.length) throw new Error('Trending 页面里没有找到仓库，页面结构可能变了');
  return rows.map((row, i) => {
    const href = row.querySelector('h2 a')?.getAttribute('href') ?? '';
    const fullName = href.replace(/^\/+/, '').split('/').slice(0, 2).join('/');
    if (!/^[\w.-]+\/[\w.-]+$/.test(fullName)) throw new Error(`第 ${i + 1} 条无法识别仓库名`);
    const url = `https://github.com/${fullName}`;
    const today = clean(row.text).match(/([\d,]+)\s+stars?\s+today/i);
    return {
      id: `gh-${fullName.replace('/', '--')}`,
      sourceId: source.id,
      sourceName: source.name,
      lang: 'en',
      section: source.section,
      title: fullName,
      url,
      summary: clean(row.querySelector('p')?.text),
      publishedAt: null,
      image: null,
      rank: i + 1,
      repo: {
        language: clean(row.querySelector('[itemprop="programmingLanguage"]')?.text) || null,
        stars: toInt(row.querySelector('a[href$="/stargazers"]')?.text),
        starsToday: today ? toInt(today[1]) : null,
      },
    };
  });
}

/** 语言分榜的地址，如 https://github.com/trending/c%2B%2B?since=daily */
export const languageUrl = (language) => `https://github.com/trending/${encodeURIComponent(language)}?since=daily`;

/**
 * 读总榜和各语言分榜，按仓库去重（总榜和分榜都有的，留总榜那条）。
 * 一页读不到不影响其他页，失败的页记在返回数组的 note 上；全部失败才报错。
 * @param {{url: string, languages?: string[]}} source
 * @param {(url: string) => Promise<string>} getText
 * @returns {Promise<object[] & {note?: string}>}
 */
export async function fetchTrending(source, getText, { concurrency = 3 } = {}) {
  const pages = [{ label: '总榜', url: source.url }, ...(source.languages ?? []).map((l) => ({ label: `${l} 分榜`, url: languageUrl(l) }))];
  const results = [];
  let next = 0;
  const worker = async () => {
    while (next < pages.length) {
      const i = next++;
      try {
        results[i] = { items: parseTrending(await getText(pages[i].url), source) };
      } catch (err) {
        results[i] = { error: `${pages[i].label}：${err.message}` };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, pages.length) }, worker));

  const errors = results.filter((r) => r.error).map((r) => r.error);
  if (errors.length === pages.length) throw new Error(errors.join('；'));
  const byName = new Map();
  for (const r of results) {
    for (const it of r.items ?? []) {
      const key = it.title.toLowerCase();
      if (!byName.has(key)) byName.set(key, it);
    }
  }
  const items = [...byName.values()];
  if (errors.length) items.note = `有 ${errors.length} 页没读到：${errors.join('；')}`.slice(0, 300);
  return items;
}
