import { describe, expect, it } from 'vitest';
import { ALL_TOPICS, categoryOf, filterStories, toggleFollow, upgradeFollowed, TOPICS_VERSION, WORLD } from './topics';
import type { Story } from './types';

const s = (id: string, category: string | null): Story => ({ id, title: id, summary: null, category, importance: null, image: null, publishedAt: null, sources: [] });
const stories = [s('a', '数码'), s('b', 'AI'), s('c', '数码'), s('d', null), s('e', '旧的门类')];

describe('门类', () => {
  it('没有门类或未知门类算“其他”', () => {
    expect(categoryOf(s('x', null))).toBe('其他');
    expect(categoryOf(s('x', '旧的门类'))).toBe('其他');
  });

  it('全部关注：按门类计数，顺序固定', () => {
    const r = filterStories(stories, null, null);
    expect(r.visible.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect([...r.counts]).toEqual([['数码', 2], ['AI', 1], ['其他', 2]]);
    expect(r.hidden).toBe(0);
  });

  it('只看选中的门类', () => {
    expect(filterStories(stories, null, '数码').visible.map((x) => x.id)).toEqual(['a', 'c']);
    // 选中的是栏目（不是新闻门类）时，新闻列表不过滤，由页面决定怎么显示
    expect(filterStories(stories, null, '今日新品').visible.length).toBe(5);
  });

  it('没关注的门类被隐藏并计数', () => {
    const r = filterStories(stories, ['AI', '其他'], null);
    expect(r.visible.map((x) => x.id)).toEqual(['b', 'd', 'e']);
    expect(r.hidden).toBe(2);
    expect([...r.counts.keys()]).toEqual(['AI', '其他']);
  });

  it('旧版本的关注列表：补上后来新加的门类和栏目', () => {
    expect(upgradeFollowed(null, 1)).toBeNull();
    // 第 2 版存的：没有“每日信息差”
    expect(upgradeFollowed(['AI', '今日新品'], 2)).toEqual(['AI', '每日信息差', '今日新品']);
    // 第 1 版存的：只有新闻门类
    expect(upgradeFollowed(['数码'], 1)).toEqual(['数码', '其他', '每日信息差', '今日新品', 'GitHub 热榜']);
    // 当前版本存的不动（用户自己取消的就保持取消）
    expect(upgradeFollowed(['AI'], TOPICS_VERSION)).toEqual(['AI']);
    // 补完以后等于全部：存成 null
    expect(upgradeFollowed(ALL_TOPICS.filter((t) => t !== '每日信息差'), 2)).toBeNull();
    // 不认识的名字去掉
    expect(upgradeFollowed(['AI', '已经删掉的门类'], TOPICS_VERSION)).toEqual(['AI']);
  });

  it('切换关注：至少留一个，全选时存为 null', () => {
    const off = toggleFollow(null, '数码');
    expect(off).toEqual(ALL_TOPICS.filter((t) => t !== '数码'));
    expect(toggleFollow(off, '数码')).toBeNull();
    expect(toggleFollow(['AI'], 'AI')).toEqual(['AI']);
    expect(toggleFollow(['AI'], '数码')).toEqual(['数码', 'AI']);
  });

  it('世界版块：自己的门类，和科技版块互不影响', () => {
    const world = [s('w1', '经济'), s('w2', '市场'), s('w3', '数码'), s('w4', null)];
    const r = filterStories(world, null, null, WORLD);
    expect([...r.counts]).toEqual([['经济', 1], ['市场', 1], ['其他', 2]]); // 科技门类在世界版块算“其他”
    expect(categoryOf(s('x', '国际'), WORLD)).toBe('国际');
    expect(categoryOf(s('x', '国际'))).toBe('其他'); // 科技版块不认识“国际”
    expect(filterStories(world, ['市场'], null, WORLD).visible.map((x) => x.id)).toEqual(['w2']);
    expect(toggleFollow(null, '市场', WORLD)).toEqual(WORLD.allTopics.filter((t) => t !== '市场'));
    expect(upgradeFollowed(['经济'], 1, WORLD)).toEqual(['经济']);
  });
});
