// 页面和数据脚本共用的纯函数（有测试）。

export const RECENT_DAYS = 90;
const STABLE_SCORE = 70;

/** 实测有效：原提示词重跑过，至少一次判定“复现”且不低于 70 分 */
export const isTested = (e) => (e.retests ?? []).some((t) => t.verdict === 'reproduced' && t.score >= STABLE_SCORE);

/** 判定“复现”的那几次里最高的分数 */
export const bestScore = (e) => Math.max(...(e.retests ?? []).filter((t) => t.verdict === 'reproduced').map((t) => t.score), 0);

/** date 在 now（毫秒）之前 90 天以内 */
export const isRecent = (date, now) => Boolean(date) && now - Date.parse(date) <= RECENT_DAYS * 86400000;

export function formatCount(n) {
  if (n < 10000) return String(n);
  const wan = n / 10000;
  return `${wan < 100 ? Number(wan.toFixed(1)) : Math.round(wan)} 万`;
}

/** 5072 赞、44.5 万浏览 */
export const withUnit = (n, unit) => (n < 10000 ? `${n} ${unit}` : `${formatCount(n)}${unit}`);

/** 这条凭什么上榜：[{ kind, label }]，数字都是来源给的原始数字 */
export function evidence(e) {
  const m = e.metrics ?? {};
  const out = [];
  if (isTested(e)) out.push({ kind: 'tested', label: `实测可复现 ${bestScore(e)} 分` });
  if (m.copies) out.push({ kind: 'used', label: `复制 ${withUnit(m.copies, '次')}` });
  if (m.likes) out.push({ kind: 'hot', label: `X ${withUnit(m.likes, '赞')}` });
  if (m.interactions) out.push({ kind: 'hot', label: `X 互动 ${formatCount(m.interactions)}` });
  if (m.votes) out.push({ kind: 'voted', label: `${m.votes} 人投票` });
  if (e.pick) out.push({ kind: 'pick', label: '原项目推荐' });
  if (m.stars) out.push({ kind: 'pick', label: `出自 ${formatCount(m.stars)}星项目` });
  return out;
}

const heat = (e) => e.metrics?.interactions ?? e.metrics?.likes ?? 0;
/** 每个页签收哪些、怎么排（没写 sort 的按数据里的顺序） */
export const VIEWS = {
  picks: { has: (e) => Boolean(e.why) },
  tested: { has: isTested, sort: (a, b) => bestScore(b) - bestScore(a) || heat(b) - heat(a) },
  recent: { has: (e, now) => isRecent(e.date, now) && heat(e) > 0, sort: (a, b) => heat(b) - heat(a) },
};

/** 搜索：空格隔开的词都要出现，不分大小写 */
export function matches(e, query, text = '') {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [e.zh, e.title, e.why, e.use, e.preview, e.author, e.cat, text].filter(Boolean).join('\n').toLowerCase();
  return words.every((w) => hay.includes(w));
}

// 占位符的几种写法：${name:默认值}  {{name}}  {argument name="x" default="y"}  【主题】  [中文]  [ALL CAPS] / [product name]
const VAR = /\$\{([^}:\n]{1,40})(?::([^}\n]{0,120}))?\}|\{\{([^{}\n]{1,40})\}\}|\{argument name="([^"\n]{1,60})"(?: default="([^"\n]{0,200})")?\}|【([^】\n]{1,30})】|\[([^[\]\n"',:;{}]{2,40})\](?!\()/g;
const looksLikeName = (s) => /[\u4e00-\u9fff]/.test(s) || /^[A-Z][A-Z0-9 _/&’'-]+$/.test(s) || /^[a-z][a-z _/-]+$/.test(s);

/**
 * 找出提示词里要替换的地方：[{ name, label, def, raws }]，同名的算一个。
 * 精选条目给了 fill（{ 占位符名: 中文说明 }），就只认这些，不靠猜。
 */
export function findVars(text, fill = null) {
  if (fill) return Object.entries(fill).map(([name, label]) => named(text, name, label)).filter((v) => v.raws.length);
  const vars = new Map();
  for (const m of text.matchAll(VAR)) {
    const name = (m[1] ?? m[3] ?? m[4] ?? m[6] ?? m[7]).trim();
    // 【】在中文里也用来做小标题，后面跟着冒号或换行的不算
    if (m[6] && /^\s*(?:[:：]|\n|$)/.test(text.slice(m.index + m[0].length))) continue;
    if (m[7] && !looksLikeName(m[7].trim())) continue;
    const v = vars.get(name) ?? { name, label: name, def: '', raws: [] };
    v.def ||= m[2] ?? m[5] ?? '';
    if (!v.raws.includes(m[0])) v.raws.push(m[0]);
    vars.set(name, v);
  }
  return [...vars.values()];
}

function named(text, name, label) {
  const n = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`\\$\\{${n}(?::([^}\\n]*))?\\}|\\{\\{${n}\\}\\}|\\{${n}\\}|【${n}】|\\[${n}\\]`, 'g');
  const found = [...text.matchAll(re)];
  return { name, label, def: found.find((m) => m[1])?.[1] ?? '', raws: [...new Set(found.map((m) => m[0]))] };
}

/** 把填好的值代进去；没填的用默认值，连默认值都没有就保留原样 */
export function fillVars(text, vars, values = {}) {
  let out = text;
  for (const v of vars) {
    const value = values[v.name]?.trim() || v.def;
    if (value) for (const raw of v.raws) out = out.split(raw).join(value);
  }
  return out;
}

/** 英文提示词多半会得到英文回答，所以可以在开头加一句。图片、视频不是聊天，已经写了用中文的也不用加 */
export const needsChinese = (e, text) => !['图片', '视频'].includes(e.cat) && (text.match(/[\u4e00-\u9fff]/g)?.length ?? 0) < text.length * 0.1 && !/in chinese|用中文/i.test(text);
export const IN_CHINESE = '请全程用中文回答。\n\n';

/** 解析备份。格式不对就抛错；只取认识的字段 */
export function parseBackup(json) {
  const data = JSON.parse(json);
  if (!Array.isArray(data?.saved)) throw new Error('不是这个页面导出的备份');
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null);
  return data.saved
    .filter((e) => e && typeof e.id === 'string' && typeof e.text === 'string' && e.text)
    .map((e) => ({
      id: e.id.slice(0, 200), title: str(e.title, 300) ?? '未命名', zh: str(e.zh, 300), text: str(e.text, 100000), textZh: str(e.textZh, 100000),
      preview: str(e.preview, 300) ?? '', cat: str(e.cat, 20) ?? '生活', author: str(e.author, 100), url: safeUrl(e.url), date: str(e.date, 10), mine: Boolean(e.mine),
      why: str(e.why, 500), use: str(e.use, 300), fill: e.fill && typeof e.fill === 'object' ? labels(e.fill) : null,
      image: safeUrl(e.image), metrics: numbers(e.metrics), pick: Boolean(e.pick),
      retests: (Array.isArray(e.retests) ? e.retests : []).map((t) => ({ model: str(t?.model, 80) ?? '', verdict: str(t?.verdict, 20) ?? '', score: Number(t?.score) || 0 })),
    }));
}
const labels = (m) => Object.fromEntries(Object.entries(m).filter(([, v]) => typeof v === 'string').slice(0, 40));
const numbers = (m) => Object.fromEntries(Object.entries(m ?? {}).filter(([, v]) => typeof v === 'number'));

/** 只允许 http(s) 链接，别的（比如 javascript:）一律不要 */
export function safeUrl(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.href : null;
  } catch {
    return null;
  }
}
