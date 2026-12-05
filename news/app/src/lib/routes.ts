import type { Channel } from './topics';

// 地址：科技版块 #/、#/day/日期、#/archive；世界版块在前面加 /world；收藏和我的不分版块
export type Route =
  | { name: 'today'; channel: Channel }
  | { name: 'day'; channel: Channel; date: string }
  | { name: 'archive'; channel: Channel }
  | { name: 'saved' }
  | { name: 'me' };

export function parse(hash: string): Route {
  const h = hash.replace(/^#/, '');
  if (h === '/saved') return { name: 'saved' };
  if (h === '/me') return { name: 'me' };
  const m = h.match(/^(\/world)?(\/.*)?$/);
  const channel: Channel = m?.[1] ? 'world' : 'tech';
  const rest = m?.[2] ?? '/';
  const day = rest.match(/^\/day\/(\d{4}-\d{2}-\d{2})$/);
  if (day) return { name: 'day', channel, date: day[1] };
  if (rest === '/archive') return { name: 'archive', channel };
  return { name: 'today', channel };
}

const base = (channel: Channel) => (channel === 'world' ? '#/world' : '#');
export const todayHref = (channel: Channel) => (channel === 'world' ? '#/world' : '#/');
export const archiveHref = (channel: Channel) => `${base(channel)}/archive`;
export const dayHref = (channel: Channel, date: string) => `${base(channel)}/day/${date}`;
