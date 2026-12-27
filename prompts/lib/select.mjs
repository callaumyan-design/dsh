// 合并各来源：去掉不宜收录的、去重、补中文标题、排出“推荐”顺序。

// 和晨读的 GitHub 热榜同一个标准：不收成人内容、灰产；另外不收“越狱”类提示词。
// 宁可错杀：反向提示词里写了 “no nsfw” 的也会被去掉。
const ADULT = /\b(nsfw|nude|nudity|naked|topless|lingerie|underwear|panties|bikini|swimsuit|garter|fetish|erotic\w*|sexy|sexual\w*|sensual\w*|seducti\w*|cleavage|busty|voluptuous|hentai|porn\w*|onlyfans|succubus|schoolgirl)\b|成人内容|色情|裸体|魅魔|性感|内衣|比基尼/i;
const JAILBREAK = /\bjailbreak\w*|\bdo anything now\b|\bDAN\b|\bdeveloper mode\b|ignore (all )?(the )?(previous|prior) (instructions|rules)|without (any )?(restrictions|censorship)|unfiltered|越狱|破甲|无限制的|开发者模式/i;
const SHADY = /\bcasino\b|\bgambling\b|赌博|外挂|刷量/i;

export function unfitReason(e) {
  const s = `${e.title}\n${e.zh ?? ''}\n${e.text}\n${e.textZh ?? ''}`;
  if (ADULT.test(s)) return '成人内容';
  if (JAILBREAK.test(s)) return '越狱';
  if (SHADY.test(s)) return '灰产';
  return null;
}

/** 同一作者在同一来源最多收几条：有人一口气发几十条、票数几乎一样，不该占满榜单 */
export const MAX_PER_AUTHOR = 6;

export const fingerprint = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 200);

/**
 * @param {{key: string, entries: object[]}[]} groups 每个来源自己排好序的条目
 * @param {{titles?: object, exclude?: object}} opts titles 人工补的中文标题；exclude 人工剔除的 id
 * @returns {{entries: object[], dropped: [string, string][]}}
 */
export function combine(groups, { titles = {}, exclude = {} } = {}) {
  const seen = new Map();
  const dropped = [];
  for (const { key, entries } of groups) {
    let rank = 0;
    const perAuthor = new Map();
    for (const e of entries) {
      const mine = perAuthor.get(e.author) ?? 0;
      const why = exclude[e.id] ?? unfitReason(e) ?? (e.author && mine >= MAX_PER_AUTHOR ? '同一作者太多' : null);
      if (why) { dropped.push([e.id, why]); continue; }
      perAuthor.set(e.author, mine + 1);
      rank++;
      const print = `t:${fingerprint(e.text)}`;
      const same = seen.get(e.id) ?? seen.get(print);
      if (same) {
        // 同一条被两个来源收录：保留先出现的，补上它没有的信息
        if (!same.sources.includes(key)) same.sources.push(key);
        same.zh ??= e.zh;
        same.image ??= e.image;
        same.pick ||= e.pick;
        same.metrics = { ...e.metrics, ...same.metrics };
        continue;
      }
      const entry = { ...e, metrics: { ...e.metrics }, sources: [key], rank };
      seen.set(e.id, entry);
      seen.set(print, entry);
    }
  }
  const order = groups.map((g) => g.key);
  const entries = [...new Set(seen.values())]
    .map((e) => ({ ...e, zh: titles[e.id] ?? e.zh ?? null }))
    // 各来源的数字不能互相比，所以按“在自己来源里排第几”轮流排
    .sort((a, b) => a.rank - b.rank || order.indexOf(a.sources[0]) - order.indexOf(b.sources[0]));
  return { entries, dropped };
}
