import { describe, expect, it } from 'vitest';
import { archiveHref, dayHref, parse, todayHref } from './routes';

describe('地址', () => {
  it('科技版块', () => {
    expect(parse('')).toEqual({ name: 'today', channel: 'tech' });
    expect(parse('#/')).toEqual({ name: 'today', channel: 'tech' });
    expect(parse('#/day/2026-12-05')).toEqual({ name: 'day', channel: 'tech', date: '2026-12-05' });
    expect(parse('#/archive')).toEqual({ name: 'archive', channel: 'tech' });
  });
  it('世界版块', () => {
    expect(parse('#/world')).toEqual({ name: 'today', channel: 'world' });
    expect(parse('#/world/')).toEqual({ name: 'today', channel: 'world' });
    expect(parse('#/world/day/2026-12-05')).toEqual({ name: 'day', channel: 'world', date: '2026-12-05' });
    expect(parse('#/world/archive')).toEqual({ name: 'archive', channel: 'world' });
  });
  it('不分版块的页面和认不出的地址', () => {
    expect(parse('#/saved')).toEqual({ name: 'saved' });
    expect(parse('#/me')).toEqual({ name: 'me' });
    expect(parse('#/nonsense')).toEqual({ name: 'today', channel: 'tech' });
    expect(parse('#/worldly')).toEqual({ name: 'today', channel: 'tech' });
  });
  it('生成地址，和推送通知里的地址一致', () => {
    expect(todayHref('tech')).toBe('#/');
    expect(todayHref('world')).toBe('#/world');
    expect(archiveHref('world')).toBe('#/world/archive');
    expect(dayHref('world', '2026-12-05')).toBe('#/world/day/2026-12-05');
    expect(dayHref('tech', '2026-12-05')).toBe('#/day/2026-12-05');
    for (const h of [todayHref('world'), archiveHref('tech'), dayHref('world', '2026-12-05')]) expect(parse(h)).not.toEqual({ name: 'today', channel: 'tech' });
  });
});
