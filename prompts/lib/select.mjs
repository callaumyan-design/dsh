// 决定页面上放什么：
//   精选      data/picks.json 里逐条读过、写了理由的
//   实测有效、近期热门   按规则自动挑，没有逐条读，所以限量，并限制人物写真类的占比
import { bestScore, isRecent, isTested } from '../site/lib.js';
import { applyEdits } from './library.mjs';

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

/** 自动部分的上限：各 30 条，同一作者最多 3 条，人物写真类最多占五分之一，太短的不要 */
export const AUTO_MAX = 30;
export const MAX_PER_AUTHOR = 3;
export const MAX_PEOPLE = AUTO_MAX / 5;
export const MIN_LENGTH = 300;
const PEOPLE = /\b(woman|women|girls?|female|lady|actress|idol|selfie|portrait|influencer)\b|美女|女孩|女生|女子|少女|自拍|写真/i;

/** 带链接或一串话题标签的是宣传帖，不是提示词 */
const PROMO = /https?:\/\/|(?:#[\p{L}\p{N}_]+\s*){3}/u;

export const fingerprint = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '').slice(0, 200);

/** 按顺序取，直到够数；超过作者或人物写真上限的跳过 */
function take(list) {
  const out = [];
  const perAuthor = new Map();
  let people = 0;
  for (const e of list) {
    if (out.length === AUTO_MAX) break;
    const mine = perAuthor.get(e.author) ?? 0;
    const isPeople = PEOPLE.test(`${e.zh ?? ''}\n${e.text}`);
    if ((e.author && mine >= MAX_PER_AUTHOR) || (isPeople && people >= MAX_PEOPLE)) continue;
    perAuthor.set(e.author, mine + 1);
    if (isPeople) people++;
    out.push(e);
  }
  return out;
}

/**
 * @param {{key: string, auto?: boolean, entries: object[]}[]} groups 各来源的条目
 * @param {object[]} picks 人工精选名单
 * @param {object} opts old 上次写出的条目（id → 条目）；titles 人工补的中文标题；exclude 人工剔除的 id；
 *   refresh 为真时精选也采用来源的新正文
 * @returns entries 先精选、后自动；changed 来源改过正文、但没有采用的精选；missing 哪里都找不到的精选
 */
export function select(groups, picks, { old = new Map(), titles = {}, exclude = {}, now = Date.now(), refresh = false } = {}) {
  // 同一条被两个来源收录：保留先出现的，补上它没有的信息
  const seen = new Map();
  const autoIds = new Set();
  for (const { key, auto, entries } of groups) {
    for (const e of entries) {
      const print = `t:${fingerprint(e.text)}`;
      let entry = seen.get(e.id) ?? seen.get(print);
      if (entry) {
        if (!entry.sources.includes(key)) entry.sources.push(key);
        entry.zh ??= e.zh;
        entry.image ??= e.image;
        entry.retests ??= e.retests;
        entry.pick ||= e.pick;
        entry.metrics = { ...e.metrics, ...entry.metrics };
      } else {
        entry = { ...e, metrics: { ...e.metrics }, sources: [key] };
        seen.set(print, entry);
      }
      seen.set(e.id, entry);
      if (auto) autoIds.add(entry.id);
    }
  }

  const changed = [];
  const missing = [];
  const picked = picks.flatMap(({ id, zh, cat, why, use, fill, edit }) => {
    const found = seen.get(id);
    const prev = old.get(id);
    if (!found && !prev) { missing.push(id); return []; }
    // 精选的正文是读过的那一版。来源后来改了不自动换：没读过，不能算精选，也防止被人改成有害内容
    const reviewed = prev?.why && !refresh;
    let fresh = null;
    try { fresh = found && { text: applyEdits(found.text, edit), textZh: found.textZh ?? null }; }
    catch (e) { if (!reviewed) throw new Error(`${id}：${e.message}`); }
    const keep = reviewed ? prev : fresh ?? prev;
    if (found && fresh?.text !== keep.text) changed.push(id);
    const base = found ?? prev;
    return [{ ...base, id, zh, cat: cat ?? base.cat, why, use, fill, text: keep.text, textZh: keep.textZh ?? null }];
  });

  const pickedIds = new Set(picks.flatMap(({ id }) => [id, seen.get(id)?.id]));
  const pool = [...autoIds].map((id) => seen.get(id))
    .filter((e) => !pickedIds.has(e.id) && !exclude[e.id] && e.text.length >= MIN_LENGTH && !PROMO.test(e.text) && !unfitReason(e))
    .map((e) => ({ ...e, zh: titles[e.id] ?? e.zh ?? null }));
  const heat = (e) => e.metrics.interactions ?? e.metrics.likes ?? 0;
  const tested = take(pool.filter(isTested).sort((a, b) => bestScore(b) - bestScore(a) || heat(b) - heat(a)));
  const recent = take(pool.filter((e) => isRecent(e.date, now) && heat(e)).sort((a, b) => heat(b) - heat(a)));
  return { entries: [...picked, ...new Set([...tested, ...recent])], changed, missing };
}
