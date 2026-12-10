// 自动更新用：去几个第三方追踪站抓页面，挑出还没收录的 X 帖子，附上帖子附近的文字，交给 AI 判断。
// 这里只有纯函数和来源列表，不发请求，能直接测试（test/sources.test.js）。
import { snowflakeTime } from '../site/lib.js';

/** 追踪站。改版或关站了就从这里删掉；一个都抓不到时更新会失败，不会写坏数据。 */
export const SOURCES = [
  { name: 'codexresets.net', url: 'https://codexresets.net/' },
  { name: 'opentherank Codex', url: 'https://opentherank.com/codex-reset/' },
  { name: 'opentherank Antigravity', url: 'https://opentherank.com/antigravity-reset/' },
  { name: 'nextreset Codex', url: 'https://nextreset.org/en/codex-reset-history/' },
  { name: 'nextreset Antigravity', url: 'https://nextreset.org/antigravity-reset-history/' },
  { name: 'claude-resets.com', url: 'https://claude-resets.com/?lang=en' },
  { name: 'costgoat Claude', url: 'https://costgoat.com/resets/claude' },
  { name: 'costgoat Codex', url: 'https://costgoat.com/resets/codex' },
  { name: 'costgoat Gemini', url: 'https://costgoat.com/resets/gemini' },
  { name: 'gemini-resets.com', url: 'https://gemini-resets.com/limits/antigravity' },
  { name: 'whenaireset Anthropic', url: 'https://whenaireset.com/anthropic' },
  { name: 'whenaireset OpenAI', url: 'https://whenaireset.com/openai' },
  { name: 'whenaireset Google', url: 'https://whenaireset.com/google' },
];

const STATUS = /(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{15,20})/g;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

/** 帖子编号。 */
export const statusId = (url) => String(url).match(/status(?:es)?\/(\d{15,20})/)?.[1] ?? null;

/**
 * 网页变成纯文字，每个 X 帖子链接的位置换成 ⟦编号⟧，方便取它附近的文字。
 * 脚本里的内容也留着：不少追踪站把数据放在页面的 JSON 里。
 */
export function pageText(html) {
  let s = String(html);
  s = s.replace(/<style[\s\S]*?<\/style>/gi, ' ');
  s = s.replace(/<a\b[^>]*?href=["'][^"']*?(?:x|twitter)\.com\/[A-Za-z0-9_]+\/status(?:es)?\/(\d{15,20})[^"']*["'][^>]*>/gi, ' ⟦$1⟧ ');
  s = s.replace(STATUS, ' ⟦$2⟧ ');
  s = s.replace(/<[^>]+>/g, ' ');
  s = s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, k) => {
    if (ENTITIES[k]) return ENTITIES[k];
    const n = k[0] !== '#' ? NaN : k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : Number(k.slice(1));
    return Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
  });
  s = s.replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  s = s.replace(/\\[nrt]/g, ' ');
  return s.replace(/\s+/g, ' ');
}

/** 文字里某个编号附近的片段（前 before 个字、后 after 个字）。只取第一次出现的位置。 */
export function snippet(text, id, before = 450, after = 250) {
  const at = text.indexOf(`⟦${id}⟧`);
  if (at < 0) return null;
  const start = Math.max(0, at - before);
  const end = Math.min(text.length, at + id.length + 2 + after);
  return text.slice(start, end).replace(/⟦(\d+)⟧/g, (m, x) => (x === id ? '【这条帖子】' : '[另一条帖子]')).trim();
}

/**
 * 从各追踪站的页面里挑出要判断的帖子：
 *   - 数据里没有、以前也没判断过（known 里没有）；
 *   - 发帖时间在 now 往前 lookbackDays 天之内，且不在未来。
 * pages: [{ name, html }]。返回按时间排好的 [{ id, url, handle, time, sources, snippets }]。
 */
export function findCandidates(pages, known, now, lookbackDays = 21) {
  const found = new Map();
  for (const { name, html } of pages) {
    const text = pageText(html);
    for (const m of String(html).matchAll(STATUS)) {
      const [, handle, id] = m;
      if (known.has(id)) continue;
      const time = snowflakeTime(`https://x.com/${handle}/status/${id}`);
      if (!(time <= now && time >= now - lookbackDays * 86400000)) continue;
      if (!found.has(id)) found.set(id, { id, url: `https://x.com/${handle}/status/${id}`, handle, time, sources: [], snippets: [] });
      const c = found.get(id);
      if (c.sources.includes(name)) continue;
      c.sources.push(name);
      const sn = snippet(text, id);
      if (sn && c.snippets.length < 3) c.snippets.push(`（${name}）${sn}`);
    }
  }
  return [...found.values()].sort((a, b) => a.time - b.time);
}
