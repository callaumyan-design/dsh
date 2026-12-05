import { useEffect, useState } from 'react';
import { EditionView } from './components/Edition';
import { Archive, Me, Saved } from './components/Pages';
import { sync } from './lib/sync';
import { useStore } from './lib/store';
import { CHANNELS, CHANNEL_CONFIG, type Channel } from './lib/topics';
import { archiveHref, parse, todayHref } from './lib/routes';

function useRoute() {
  const [route, setRoute] = useState(() => {
    // 从主屏幕打开时地址里没有 #：回到上次看的版块
    if (!location.hash && useStore.getState().channel === 'world') history.replaceState(null, '', todayHref('world'));
    return parse(location.hash);
  });
  useEffect(() => {
    const on = () => {
      setRoute(parse(location.hash));
      window.scrollTo(0, 0);
    };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function App() {
  const route = useRoute();
  const savedCount = useStore((s) => s.bookmarks.length);
  const lastChannel = useStore((s) => s.channel);
  const setChannel = useStore((s) => s.setChannel);
  const channel = 'channel' in route ? route.channel : lastChannel;

  // 记住正在看的版块：底部“今天”“往期”和下次打开都回到这里
  useEffect(() => {
    if ('channel' in route && route.channel !== lastChannel) setChannel(route.channel);
  }, [route, lastChannel, setChannel]);

  useEffect(() => {
    void sync().catch(() => {});
    const onFocus = () => document.visibilityState === 'visible' && void sync().catch(() => {});
    document.addEventListener('visibilitychange', onFocus);
    return () => document.removeEventListener('visibilitychange', onFocus);
  }, []);

  // 打开收藏和我的页面时也同步一次，保证看到的是其他设备上的最新改动
  useEffect(() => {
    if (route.name === 'saved' || route.name === 'me') void sync().catch(() => {});
  }, [route.name]);

  // 切换版块：今天 ↔ 今天，往期 ↔ 往期，其他页面去那个版块的今天
  const switchTo = (c: Channel) => (route.name === 'archive' ? archiveHref(c) : todayHref(c));

  const tabs = [
    { href: todayHref(channel), label: '今天', on: route.name === 'today' || route.name === 'day' },
    { href: archiveHref(channel), label: '往期', on: route.name === 'archive' },
    { href: '#/saved', label: '收藏', on: route.name === 'saved' },
    { href: '#/me', label: '我的', on: route.name === 'me' },
  ];

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-left">
          <a href={todayHref(channel)} className="brand">
            晨读
          </a>
          <nav className="channels" aria-label="版块">
            {CHANNELS.map((c) => (
              <a key={c} href={switchTo(c)} className={`channel${c === channel ? ' on' : ''}`} aria-current={c === channel && 'channel' in route ? 'true' : undefined}>
                {CHANNEL_CONFIG[c].name}
              </a>
            ))}
          </nav>
        </div>
        <nav className="tabs" aria-label="主导航">
          {tabs.map((t) => (
            <a key={t.label} href={t.href} className={`tab${t.on ? ' on' : ''}`} aria-current={t.on ? 'page' : undefined}>
              {t.label}
              {t.label === '收藏' && savedCount > 0 && <span className="count">{savedCount}</span>}
            </a>
          ))}
        </nav>
      </header>
      <main className="content">
        {route.name === 'today' && <EditionView key={`${route.channel}-today`} channel={route.channel} date={null} />}
        {route.name === 'day' && <EditionView key={`${route.channel}-${route.date}`} channel={route.channel} date={route.date} />}
        {route.name === 'archive' && <Archive key={route.channel} channel={route.channel} />}
        {route.name === 'saved' && <Saved />}
        {route.name === 'me' && <Me />}
      </main>
    </div>
  );
}
