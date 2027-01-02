// 自动更新用：从两个追踪站的页面里读出它们已经分好类的记录，挑出日历里还没有的。
// 这里只有纯函数和网址，不发请求，能直接测试（test/sources.test.js）。

/** 每家在两个追踪站上的页面。 */
export const PAGES = [
  { provider: 'codex', site: 'costgoat', url: 'https://costgoat.com/resets/codex' },
  { provider: 'claude', site: 'costgoat', url: 'https://costgoat.com/resets/claude' },
  { provider: 'antigravity', site: 'costgoat', url: 'https://costgoat.com/resets/gemini' },
  { provider: 'codex', site: 'whenaireset', url: 'https://whenaireset.com/openai' },
  { provider: 'claude', site: 'whenaireset', url: 'https://whenaireset.com/anthropic' },
  { provider: 'antigravity', site: 'whenaireset', url: 'https://whenaireset.com/google' },
];

/** 同一家 12 小时内的算同一次（宣布和“已完成”常隔几个小时；连着几天重置时，两次至少隔 20 多个小时）。 */
const SAME = 12 * 3600e3;

/** costgoat：页面里带着 JSON，type 是 reset / banked / limit-change。 */
export function parseCostgoat(html) {
  const byId = new Map();
  for (const [text] of String(html).matchAll(/\{"id":"[^"]+","brand":"[^"]+","date":"[^"]+","type":"[^"]+"[^{}]*\}/g)) {
    const o = JSON.parse(text);
    byId.set(o.id, {
      type: { reset: 'reset', banked: 'voucher' }[o.type] ?? 'other',
      time: Date.parse(o.date),
      source: o.source,
      plans: o.plans ?? [],
      summary: o.summary ?? '',
      until: o.expires ?? null,
    });
  }
  return [...byId.values()];
}

/** whenaireset：每条记录是一个 <article>，标着 REGULAR / BANKED / POLICY。 */
export function parseWhenaireset(html) {
  return String(html).split('<article').slice(1).map((part) => {
    const s = part.split('</article>')[0];
    const label = s.match(/>(REGULAR|BANKED|POLICY)<\/span>/)?.[1];
    return {
      type: { REGULAR: 'reset', BANKED: 'voucher' }[label] ?? 'other',
      time: Date.parse(s.match(/data-absolute="([^"]+)"/)?.[1]),
      source: s.match(/<a href="(https:\/\/[^"]+)"[^>]*data-track-kind="event"/)?.[1] ?? null,
      summary: (s.match(/<p[^>]*>([\s\S]*?)<\/p>/)?.[1] ?? '').replace(/\s+/g, ' '),
    };
  }).filter((r) => Number.isFinite(r.time));
}

export const PARSERS = { costgoat: parseCostgoat, whenaireset: parseWhenaireset };

const REASONS = [
  [/end[- ]of[- ](the[- ])?year/i, '年底'],
  [/new year|starting the year/i, '新年'],
  [/christmas|santa/i, '圣诞节'],
  [/thanksgiving/i, '感恩节'],
  [/holiday/i, '节日'],
  [/anniversary|birthday/i, '周年'],
  [/apolog|outage|incident|\bbugs?\b|billing error/i, '出了故障，补偿'],
  [/million/i, '用户数达到新里程碑'],
  [/launch|release/i, '新模型或新功能上线'],
];
const reasonOf = (text) => REASONS.find(([re]) => re.test(text))?.[1] ?? '见原帖';

/**
 * 找出还没收录的重置。
 * records：[{ provider, site, type, time, source, … }]；existing：已有记录（带 time）；ignore：不收的原帖链接。
 * 收录规则（用 2025-09 到 2027-01 的全部历史核对过）：
 *   - costgoat 标成重置或补发的都收；
 *   - 只有 whenaireset 有时，只收直接重置。它单独标的 BANKED 多半是补充说明，不收。
 */
export function findNew(records, existing, ignore, since, now) {
  const fresh = records
    .filter((r) => r.type !== 'other' && r.time >= since && r.time <= now && !ignore.has(r.source))
    .filter((r) => !existing.some((e) => e.provider === r.provider && Math.abs(e.time - r.time) <= SAME))
    .sort((a, b) => a.time - b.time);

  const groups = [];
  for (const r of fresh) {
    const g = groups.find((x) => x[0].provider === r.provider && r.time - x[0].time <= SAME);
    if (g) g.push(r);
    else groups.push([r]);
  }

  return groups.flatMap((g) => {
    const cg = g.find((r) => r.site === 'costgoat');
    const wr = g.find((r) => r.site === 'whenaireset');
    if (!cg && wr.type !== 'reset') return [];
    // 优先用 X 原帖；两家都有时用 whenaireset 的，它记的多是“已完成”那条，时间更准
    const main = [wr, cg].find((r) => /\/status\/\d+/.test(r?.source)) ?? [wr, cg].find((r) => r?.source);
    if (!main) return [];
    const kind = (cg ?? wr).type;
    const plans = cg?.plans ?? [];
    const event = {
      provider: main.provider,
      kind,
      scope: plans.length ? plans.join('、') : '没有特别说明，按所有人算',
      reason: reasonOf((cg ?? wr).summary),
      source: main.source,
      confidence: cg && wr ? 'confirmed' : 'reported',
    };
    if (!/\/status\/\d+/.test(main.source)) event.at = new Date(main.time).toISOString();
    if (plans.length && !plans.includes('Pro')) event.partial = true;
    if (kind === 'voucher' && Number.isFinite(Date.parse(cg?.until))) event.until = cg.until;
    return [event];
  });
}
