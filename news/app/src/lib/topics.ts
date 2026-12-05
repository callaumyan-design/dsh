// 版块与门类。
//   科技版块：新闻按门类筛选；“每日信息差”“今日新品”“GitHub 热榜”三个栏目也可以像门类一样关掉。
//   世界版块：国际政治、经济、市场等门类，加上“每日信息差”栏目。
// 每个版块各有一份“关注了哪些”的列表（null = 全部关注），互不影响。
import type { Story } from './types';

export type Channel = 'tech' | 'world';
export const CHANNELS: Channel[] = ['tech', 'world'];

export interface ChannelConfig {
  id: Channel;
  name: string;
  /** 新闻门类（最后一个是“其他”） */
  categories: readonly string[];
  /** 栏目：可以像门类一样关掉 */
  sections: readonly string[];
  /** categories + sections */
  allTopics: string[];
  /**
   * 关注列表是“勾选了哪些”。以后新加的门类或栏目，在旧列表里自然没有，会被当成没勾选。
   * 所以每个版本新加了什么记在 addedIn 里，读取旧版本存下的列表时自动补上（新东西默认关注）。
   */
  version: number;
  addedIn: Record<number, string[]>;
  topicClass: Record<string, string>;
  /** 页面上的叫法 */
  todayTitle: string;
  storyUnit: string;
}

function config(c: Omit<ChannelConfig, 'allTopics'>): ChannelConfig {
  return { ...c, allTopics: [...c.categories, ...c.sections] };
}

export const TECH = config({
  id: 'tech',
  name: '科技',
  categories: ['数码', 'AI', '互联网', '芯片与硬件', '开发者', '科学与前沿', '商业与政策', '其他'],
  sections: ['每日信息差', '今日新品', 'GitHub 热榜'],
  version: 3,
  addedIn: {
    2: ['其他', '今日新品', 'GitHub 热榜'],
    3: ['每日信息差'],
  },
  topicClass: {
    数码: 'c-gadget',
    AI: 'c-ai',
    互联网: 'c-web',
    芯片与硬件: 'c-chip',
    开发者: 'c-dev',
    科学与前沿: 'c-sci',
    商业与政策: 'c-biz',
  },
  todayTitle: '今日科技要闻',
  storyUnit: '条新闻',
});

export const WORLD = config({
  id: 'world',
  name: '世界',
  categories: ['国际', '中国', '经济', '市场', '冲突与安全', '能源与气候', '社会', '其他'],
  sections: ['每日信息差'],
  version: 1,
  addedIn: {},
  topicClass: {
    国际: 'c-gadget',
    中国: 'c-sci',
    经济: 'c-chip',
    市场: 'c-dev',
    冲突与安全: 'c-ai',
    能源与气候: 'c-web',
    社会: 'c-biz',
  },
  todayTitle: '今日世界要闻',
  storyUnit: '条要闻',
});

export const CHANNEL_CONFIG: Record<Channel, ChannelConfig> = { tech: TECH, world: WORLD };

// 科技版块的常量，沿用原来的名字
export const CATEGORIES = TECH.categories;
export const SECTIONS = TECH.sections;
export const ALL_TOPICS = TECH.allTopics;
export const TOPICS_VERSION = TECH.version;
export const TOPIC_CLASS = TECH.topicClass;

/** 把 fromVersion 时存下的关注列表升级到当前版本；全部都关注时返回 null */
export function upgradeFollowed(list: string[] | null, fromVersion: number, cfg: ChannelConfig = TECH): string[] | null {
  if (list === null) return null;
  const next = new Set(list);
  for (let v = fromVersion + 1; v <= cfg.version; v++) for (const t of cfg.addedIn[v] ?? []) next.add(t);
  const known = cfg.allTopics.filter((t) => next.has(t));
  return known.length === cfg.allTopics.length ? null : known;
}

/** 信息差的类型 → 样式（两个版块共用） */
export const INSIGHT_KIND_CLASS: Record<string, string> = {
  机会: 'k-chance',
  工具: 'k-tool',
  政策: 'k-policy',
  影响: 'k-impact',
  避坑: 'k-warn',
  冷知识: 'k-trivia',
  数据: 'k-data',
  背景: 'k-context',
};

/** 旧的期刊或没归类的新闻算“其他” */
export const categoryOf = (s: Story, cfg: ChannelConfig = TECH): string => (s.category && cfg.categories.includes(s.category) ? s.category : '其他');

/** followed 为 null 表示全部关注 */
export const follows = (followed: string[] | null, topic: string) => followed === null || followed.includes(topic);

/**
 * 按关注的门类和当前选中的门类筛选新闻。
 * @returns visible 要显示的新闻；counts 每个已关注门类的条数（按门类表的顺序）；hidden 因为没关注而隐藏的条数
 */
export function filterStories(stories: Story[], followed: string[] | null, active: string | null, cfg: ChannelConfig = TECH) {
  const counts = new Map<string, number>();
  let hidden = 0;
  const kept: Story[] = [];
  for (const s of stories) {
    const c = categoryOf(s, cfg);
    if (!follows(followed, c)) {
      hidden++;
      continue;
    }
    kept.push(s);
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const ordered = new Map(cfg.categories.filter((c) => counts.has(c)).map((c) => [c, counts.get(c)!]));
  const visible = active && cfg.categories.includes(active) ? kept.filter((s) => categoryOf(s, cfg) === active) : kept;
  return { visible, counts: ordered, hidden, total: kept.length };
}

/** 切换关注：至少保留一个；全部选上时存成 null（以后新增的门类也自动关注） */
export function toggleFollow(followed: string[] | null, topic: string, cfg: ChannelConfig = TECH): string[] | null {
  const all = cfg.allTopics;
  const current = followed ?? all;
  const next = current.includes(topic) ? current.filter((t) => t !== topic) : [...current, topic];
  if (next.length === 0) return current.length ? [...current] : null;
  return all.every((t) => next.includes(t)) ? null : all.filter((t) => next.includes(t));
}
