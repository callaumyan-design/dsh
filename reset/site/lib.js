// AI 额度重置日历用到的纯函数：时间换算、预测模型、回测。
// 这里不碰页面、不发请求，所以能直接在 Node 里测试（test/lib.test.js）。
//
// 日期约定：日历和模型都按北京时间（UTC+8，没有夏令时）的日历日计算。
// 计算时换成“日序号”（1970-01-01 起的天数），只做整数加减，不受浏览器时区影响。
// 每次重置的准确时间从 X（推特）帖子的编号里算出来：编号的高位就是发帖时间（毫秒）。

const DAY_MS = 86400000;
const BJ_OFFSET = 8 * 3600000;

export const toDay = (s) => Math.round(Date.parse(`${s}T00:00:00Z`) / DAY_MS);
export const fromDay = (d) => new Date(d * DAY_MS).toISOString().slice(0, 10);
/** 0 = 周日 … 6 = 周六 */
export const weekday = (d) => (((d + 4) % 7) + 7) % 7;
export const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

/** 某年某月第 n 个星期 w（n 为 -1 表示最后一个），返回日序号。month 从 1 开始。 */
export function nthWeekday(year, month, w, n) {
  if (n > 0) {
    const first = toDay(`${year}-${String(month).padStart(2, '0')}-01`);
    return first + ((w - weekday(first) + 7) % 7) + (n - 1) * 7;
  }
  const next = month === 12 ? toDay(`${year + 1}-01-01`) : toDay(`${year}-${String(month + 1).padStart(2, '0')}-01`);
  const last = next - 1;
  return last - ((weekday(last) - w + 7) % 7);
}

/** 时间戳（毫秒）所在的北京时间日序号。 */
export const bjDay = (ms) => Math.floor((ms + BJ_OFFSET) / DAY_MS);
/** 北京时间“今天”的日序号。 */
export const todayBJ = (now = Date.now()) => bjDay(typeof now === 'number' ? now : now.getTime());

/** 时间戳格式化成北京时间 'YYYY-MM-DD HH:MM'。 */
export function formatBJ(ms) {
  return new Date(ms + BJ_OFFSET).toISOString().slice(0, 16).replace('T', ' ');
}

/** X 帖子链接里的编号 → 发帖时间（毫秒）。不是 X 链接返回 null。 */
export function snowflakeTime(url) {
  const m = String(url ?? '').match(/^https:\/\/(?:x|twitter)\.com\/[^/]+\/status\/(\d{15,20})/);
  if (!m) return null;
  return Number(BigInt(m[1]) >> 22n) + 1288834974657;
}

/** 一条记录的时间：写了 at 用 at，否则从 X 链接算。 */
export const eventTime = (e) => (e.at ? Date.parse(e.at) : snowflakeTime(e.source));

// ---- 数据 ----

/** 检查数据文件，返回问题列表（空表示没问题）。测试和页面都用它。 */
export function validate(data) {
  const errors = [];
  const ids = new Set((data.providers ?? []).map((p) => p.id));
  if (!ids.size) errors.push('没有 providers');
  for (const p of data.providers ?? []) {
    if (!/^[a-z][a-z0-9-]*$/.test(p.id ?? '')) errors.push(`provider id 不合法：${p.id}`);
    if (!p.name || !p.color || !/^\d{4}-\d{2}-\d{2}$/.test(p.since ?? '')) errors.push(`provider ${p.id} 缺 name / color / since`);
  }
  const seen = new Set();
  for (const e of data.events ?? []) {
    const where = `${e.provider} ${e.source}`;
    if (!ids.has(e.provider)) errors.push(`${where}：未知 provider`);
    if (!e.source || !/^https:\/\//.test(e.source)) errors.push(`${where}：缺 source 链接`);
    const t = eventTime(e);
    if (!Number.isFinite(t)) errors.push(`${where}：没有时间（写 at，或者 source 用 X 帖子链接）`);
    if (!['reset', 'voucher'].includes(e.kind)) errors.push(`${where}：kind 只能是 reset 或 voucher`);
    if (e.until != null && !Number.isFinite(Date.parse(e.until))) errors.push(`${where}：until 格式不对`);
    if (e.kind !== 'voucher' && e.until != null) errors.push(`${where}：只有 voucher 有 until`);
    if (!e.reason || !e.scope) errors.push(`${where}：缺 reason / scope`);
    if (!['confirmed', 'reported'].includes(e.confidence)) errors.push(`${where}：confidence 只能是 confirmed 或 reported`);
    const p = data.providers?.find((x) => x.id === e.provider);
    if (p && Number.isFinite(t) && bjDay(t) < toDay(p.since)) errors.push(`${where}：早于这家的 since`);
    if (seen.has(e.source)) errors.push(`${where}：重复`);
    seen.add(e.source);
  }
  for (const o of data.occasions ?? []) {
    if (!o.label || !(o.factor > 0)) errors.push(`occasion ${o.label}：缺 label 或 factor`);
    if (!o.date && !o.md && !o.rule) errors.push(`occasion ${o.label}：要写 date、md 或 rule`);
    for (const id of o.providers ?? []) if (!ids.has(id)) errors.push(`occasion ${o.label}：未知 provider ${id}`);
  }
  return errors;
}

/** 某家的记录，按时间排序，附上 time（毫秒）和 day（北京时间日序号）。 */
export function eventsOf(events, provider) {
  return events
    .filter((e) => e.provider === provider)
    .map((e) => ({ ...e, time: eventTime(e), day: bjDay(eventTime(e)) }))
    .sort((a, b) => a.time - b.time);
}

/**
 * 某家的重置日（去重、排序后的日序号），模型只用它。
 * 同一天宣布两次只算一次；只发给一小部分人的（partial）不算。
 */
export function resetDays(events, provider) {
  const days = eventsOf(events, provider).filter((e) => !e.partial).map((e) => e.day);
  return [...new Set(days)];
}

// ---- 特殊日子 ----

/** 规则型节日在某年的日序号。 */
function ruleDay(rule, year) {
  switch (rule) {
    case 'thanksgiving': return nthWeekday(year, 11, 4, 4); // 11 月第四个周四
    case 'memorial-day': return nthWeekday(year, 5, 1, -1);
    case 'labor-day': return nthWeekday(year, 9, 1, 1);
    default: return null;
  }
}

/**
 * 某天对某家有哪些特殊日子（周年、节日、已宣布的发布会）。
 * 每个 occasion 影响 [day - before, day + after] 这几天。返回 [{ label, factor }]。
 */
export function occasionsOn(occasions, provider, day) {
  const y = Number(fromDay(day).slice(0, 4));
  const hits = [];
  for (const o of occasions ?? []) {
    if (o.providers && !o.providers.includes(provider)) continue;
    const before = o.before ?? 0;
    const after = o.after ?? 0;
    const centers = [];
    if (o.date) centers.push(toDay(o.date));
    for (const yy of [y - 1, y, y + 1]) {
      if (o.md) {
        const d = toDay(`${yy}-${o.md}`);
        if (!o.from || d >= toDay(o.from)) centers.push(d);
      }
      if (o.rule) {
        const d = ruleDay(o.rule, yy);
        if (d != null) centers.push(d);
      }
    }
    if (centers.some((c) => day >= c - before && day <= c + after)) hits.push({ label: o.label, factor: o.factor });
  }
  return hits;
}

// ---- 预测模型 ----
//
// 把每家的重置看成一个“频率会慢慢变化”的随机过程，某天发生重置的概率
//   p = 1 − exp(−λ × 星期系数 × 特殊日子系数)
//   λ        最近的重置频率：越近的重置权重越大（半衰期 halfLife 天），再加一点先验，样本少时不至于乱跳
//   星期系数  这家历史上在星期几（北京时间）宣布得多，平滑得很重，样本少时接近 1
//   特殊日子  周年、感恩节、圣诞等，数据文件里写明的倍数
// 参数是用回测（backtest）挑的：在 7 天窗口上，比“按平均频率猜”准，而且整体不偏高也不偏低。
// 试过“刚重置完一两天内更容易/更不容易再来一次”的间隔系数，回测没有变准，没有采用。

export const DEFAULTS = {
  halfLife: 30, // 天：30 天前的一次重置，权重只剩一半
  priorEvents: 1, // 先验：相当于在 priorDays 天里见过 1 次（约两周一次）
  priorDays: 15,
  weekdaySmoothing: 8, // 每个星期几先假装有 8 次，避免样本少时某天系数过大
  maxP: 0.6,
  useWeekday: true,
  useOccasions: true,
};

/** 截至 day（不含）为止的加权频率 λ（次/天）。 */
export function rateAt(days, since, day, opts = DEFAULTS) {
  const tau = opts.halfLife / Math.LN2;
  let w = 0;
  for (const d of days) if (d < day) w += Math.exp(-(day - d - 1) / tau);
  const span = Math.max(0, day - since);
  const exposure = tau * (1 - Math.exp(-span / tau));
  return (w + opts.priorEvents) / (exposure + opts.priorDays);
}

/** 星期系数：长度 7 的数组，平均值为 1。 */
export function weekdayFactors(days, opts = DEFAULTS) {
  const n = Array(7).fill(opts.weekdaySmoothing);
  for (const d of days) n[weekday(d)] += 1;
  const total = n.reduce((a, b) => a + b, 0);
  return n.map((x) => (x * 7) / total);
}

/**
 * 某家某天的预测，返回 { p, rate, factors: [{label, factor}] }。
 * 只用 asOf 之前（不含）的数据，默认就是 day 之前；预测未来时传“今天”，回测时传假装的那一天。
 */
export function predictDay(data, provider, day, opts = DEFAULTS, asOf = day) {
  const p = data.providers.find((x) => x.id === provider);
  const all = resetDays(data.events, provider);
  const past = all.filter((d) => d < asOf);
  const rate = rateAt(past, toDay(p.since), asOf, opts);
  const factors = [];
  if (opts.useWeekday) factors.push({ label: WEEKDAYS[weekday(day)], factor: weekdayFactors(past, opts)[weekday(day)] });
  if (opts.useOccasions) for (const o of occasionsOn(data.occasions, provider, day)) factors.push(o);
  const mult = factors.reduce((a, f) => a * f.factor, 1);
  const prob = Math.min(opts.maxP, 1 - Math.exp(-rate * mult));
  return { p: prob, rate, factors };
}

/** 从 start 起 n 天的预测，只用 start 之前的数据（start 当天已经发生的重置不算进去）。 */
export function forecast(data, provider, start, n, opts = DEFAULTS) {
  const out = [];
  for (let i = 0; i < n; i++) out.push({ day: start + i, ...predictDay(data, provider, start + i, opts, start) });
  return out;
}

/** 预测汇总：n 天内至少一次的概率、最可能的一天、中位等待天数。 */
export function summarize(fc) {
  let none = 1;
  let median = null;
  const within = {};
  fc.forEach((f, i) => {
    none *= 1 - f.p;
    if (median == null && 1 - none >= 0.5) median = i;
    if ([7, 14, 30].includes(i + 1)) within[i + 1] = 1 - none;
  });
  const best = fc.reduce((a, b) => (b.p > a.p ? b : a), fc[0]);
  return { within, best, median };
}

/** fc 里从第一天到第 n 天至少重置一次的概率；planned（官方预告的那天）按 ANNOUNCED_P 算。 */
export function chanceWithin(fc, n, planned = null) {
  return 1 - fc.slice(0, n).reduce((none, f) => none * (1 - (f.day === planned ? Math.max(f.p, ANNOUNCED_P) : f.p)), 1);
}

// ---- 官方预告 ----
//
// 猜单独某一天基本没用（回测只比平均频率准 6%），但 Codex 的人常常提前几小时到一天说“明天下午 4 点前重置”。
// 用下面的规则把 2026-08-15 到 2027-01-01 逐小时重放：标过 27 次，22 次当天兑现，25 次误差不超过一天；
// 同期 30 次重置里 19 次事先有预告。

export const ANNOUNCED_P = 0.8;
const HOUR = 3600e3;

/**
 * 从 nextreset.org 的公开数据（/api/v1/events.json）里找出还没兑现的最新预告。
 * landed：这家已经发生的重置时间（毫秒）。返回 { day, source } 或 null。
 */
export function pendingAnnouncement(api, landed, now) {
  let latest = null;
  const done = [...landed];
  for (const e of api.events) {
    for (const x of e.evidence) {
      const time = Date.parse(x.publishedAt);
      if (time > now) continue;
      if (x.role === 'confirmation' || x.role === 'rollout') done.push(time);
      else if (['announcement', 'timing_update'].includes(x.role) && !(latest?.time >= time)) latest = { time, event: e, source: x.sourceUrl };
    }
  }
  if (!latest) return null;
  const { time, event, source } = latest;
  const text = event.targetWindowText ?? '';
  if (/days|week/i.test(text)) return null; // “接下来 28 天”这种不算哪天
  // 有明确时间就用；只说 today / 几点前的，通常 5 小时左右；说 tomorrow 或没说时间的，20 小时左右
  const given = Date.parse(event.expectedAt);
  const expected = given > time ? given : time + (!text || /tomorrow/i.test(text) ? 20 : 5) * HOUR;
  if (now > expected + 12 * HOUR) return null;
  // 同一条帖子常常既说“这次好了”又说“明天还有一次”，所以只看它之后的重置
  if (done.some((t) => t > time + 60e3 && t <= now)) return null;
  // 有的重置只有“今天会重置”这一条帖子，没有“已完成”，收录的就是它本身：那天已经涂色，不用再标
  if (done.some((t) => t >= time - 60e3 && bjDay(t) === bjDay(expected))) return null;
  return { day: Math.max(bjDay(expected), bjDay(now)), source };
}

// ---- 回测 ----
//
// 假装站在过去的每一天 d，只用 d 之前的数据，预测“从 d 起 window 天内至少有一次重置”的概率，
// 再和实际比。对照组是“这家从开始到 d 的平均频率”。
// Brier 分数 = 预测概率和实际（0 或 1）之差的平方的平均，越小越准；
// skill = 1 − 模型分数 / 对照组分数，大于 0 表示比“按平均频率猜”准。

export function backtest(data, provider, until, opts = DEFAULTS, window = 7, warmup = 30) {
  const p = data.providers.find((x) => x.id === provider);
  const days = resetDays(data.events, provider);
  const since = toDay(p.since);
  let model = 0;
  let naive = 0;
  let n = 0;
  let positives = 0;
  let sumP = 0;
  for (let d = since + warmup; d + window <= until; d++) {
    const y = days.some((x) => x >= d && x < d + window) ? 1 : 0;
    const pm = 1 - forecast(data, provider, d, window, opts).reduce((a, f) => a * (1 - f.p), 1);
    const count = days.filter((x) => x < d).length;
    const rate = (count + opts.priorEvents) / (d - since + opts.priorDays);
    const pn = 1 - Math.exp(-rate * window);
    model += (pm - y) ** 2;
    naive += (pn - y) ** 2;
    sumP += pm;
    positives += y;
    n += 1;
  }
  if (!n) return null;
  return {
    window,
    samples: n,
    observed: positives / n, // 实际上有多大比例的 window 天里出现了重置
    predicted: sumP / n, // 模型平均给的概率，和上面越接近越说明没有整体偏高或偏低
    brier: model / n,
    naiveBrier: naive / n,
    skill: 1 - model / naive,
  };
}

// ---- 显示 ----

/** 相隔 n 天的说法：今天、昨天、前天、N 天前。 */
export const ago = (n) => (n <= 0 ? '今天' : n === 1 ? '昨天' : n === 2 ? '前天' : `${n} 天前`);

/** 频率（次/天）换成“每几天一次”的说法。 */
export function everyDays(rate) {
  const d = 1 / rate;
  if (d < 1.5) return '1 天';
  if (d < 10) return `${Math.round(d)} 天`;
  if (d < 45) return `${Math.round(d / 7)} 周`;
  return `${Math.round(d / 30)} 个月`;
}

/**
 * 格子的底色：一家就是纯色；几家同一天就从左上到右下斜着等分，
 * 分界线是从右上角到左下角的斜线，中间留 1px 白缝。返回 CSS linear-gradient。
 */
export function diagonalSplit(colors) {
  if (colors.length === 1) return `linear-gradient(${colors[0]}, ${colors[0]})`;
  const stops = colors.map((c, i) => {
    const from = (i * 100) / colors.length;
    const to = ((i + 1) * 100) / colors.length;
    const a = i === 0 ? '0%' : `calc(${+from.toFixed(2)}% + 1px)`;
    const b = i === colors.length - 1 ? '100%' : `calc(${+to.toFixed(2)}% - 1px)`;
    return `${c} ${a} ${b}`;
  });
  const gaps = [];
  for (let i = 1; i < colors.length; i++) {
    const at = +((i * 100) / colors.length).toFixed(2);
    gaps.push(`rgb(255 255 255 / 0.7) calc(${at}% - 1px) calc(${at}% + 1px)`);
  }
  // 按位置把颜色段和白缝交错排好
  const parts = [];
  stops.forEach((st, i) => {
    parts.push(st);
    if (gaps[i]) parts.push(gaps[i]);
  });
  return `linear-gradient(to bottom right, ${parts.join(', ')})`;
}

export const pct = (p) => (p >= 0.995 ? '>99%' : p < 0.005 ? '<1%' : `${Math.round(p * 100)}%`);

/** 某个月的日历格子：从该月第一天所在那周的周一开始，到最后一天所在那周的周日。 */
export function monthGrid(year, month) {
  const first = toDay(`${year}-${String(month).padStart(2, '0')}-01`);
  const next = month === 12 ? toDay(`${year + 1}-01-01`) : toDay(`${year}-${String(month + 1).padStart(2, '0')}-01`);
  const start = first - ((weekday(first) + 6) % 7);
  const end = next - 1 + ((7 - weekday(next - 1)) % 7);
  const cells = [];
  for (let d = start; d <= end; d++) cells.push({ day: d, inMonth: d >= first && d < next });
  return cells;
}
