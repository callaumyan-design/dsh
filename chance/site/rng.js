// 随机数与数字格式：纯函数，和画面无关。
// 数字总是先在这里定好，再交给“机器”去演，画面不影响结果。

export const LIMIT = 9999;
export const MAX_COUNT = 10;

const cryptoSource = () => crypto.getRandomValues(new Uint32Array(1))[0];

/** [min, max] 之间的均匀整数。超出整倍数的那一小段丢掉重抽，避免取模带来的偏差。 */
export function randInt(min, max, next = cryptoSource) {
  const span = max - min + 1;
  const top = Math.floor(2 ** 32 / span) * span;
  let x;
  do x = next(); while (x >= top);
  return min + (x % span);
}

/** 抽 count 个；unique 时用部分洗牌，不会重复。 */
export function draw({ min, max, count, unique }, next = cryptoSource) {
  if (!unique) return Array.from({ length: count }, () => randInt(min, max, next));
  const pool = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  for (let i = 0; i < count; i++) {
    const j = randInt(i, pool.length - 1, next);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

const int = (v, fallback) => {
  const n = Math.trunc(Number(v));
  return v === '' || v === null || v === undefined || !Number.isFinite(n) ? fallback : n;
};
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** 把用户输入整理成合法的设置：范围 0–9999，写反了就对调，不重复时个数不超过总数。 */
export function normalize(raw = {}) {
  let min = clamp(int(raw.min, 1), 0, LIMIT);
  let max = clamp(int(raw.max, 100), 0, LIMIT);
  if (min > max) [min, max] = [max, min];
  const unique = raw.unique !== false;
  const most = unique ? Math.min(MAX_COUNT, max - min + 1) : MAX_COUNT;
  return { min, max, count: clamp(int(raw.count, 1), 1, most), unique };
}

/** 固定位数的数字，前面补零。 */
export const digitsOf = (n, width) => String(n).padStart(width, '0').split('').map(Number);

const H = '〇一二三四五六七八九';
/** 中文数字：100 以内按读法（三十七），整百整千写作三百、三千，其余逐位（三七二八）。 */
export function hanzi(n) {
  if (n < 10) return H[n];
  if (n < 100) {
    const t = Math.floor(n / 10), u = n % 10;
    return (t > 1 ? H[t] : '') + '十' + (u ? H[u] : '');
  }
  if (n % 1000 === 0) return H[n / 1000] + '千';
  if (n < 1000 && n % 100 === 0) return H[n / 100] + '百';
  return String(n).split('').map((d) => H[d]).join('');
}
