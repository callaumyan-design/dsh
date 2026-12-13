import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { insightToBookmark, useStore } from '../lib/store';
import { sync } from '../lib/sync';
import type { Brief, Edition, Insight, Story } from '../lib/types';
import { formatDay, timeAgo } from '../lib/format';
import { CHANNEL_CONFIG, categoryOf, filterStories, follows, INSIGHT_KIND_CLASS, type Channel, type ChannelConfig } from '../lib/topics';

export function useEdition(date: string | null, channel: Channel = 'tech') {
  const [edition, setEdition] = useState<Edition | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    (date ? api.edition(date, channel) : api.latest(channel))
      .then((e) => alive && setEdition(e))
      .catch((e: ApiError) => alive && setError(e.status === 404 ? (date ? `没有 ${date} 这一期` : '第一期还没出来，明天早上再来看看') : e.message))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [date, channel]);
  return { edition, error, loading };
}

export function EditionView({ date, channel = 'tech' }: { date: string | null; channel?: Channel }) {
  const cfg = CHANNEL_CONFIG[channel];
  const { edition, error, loading } = useEdition(date, channel);
  const followed = useStore((st) => (channel === 'world' ? st.worldTopics : st.categories));
  const [active, setActive] = useState<string | null>(null);

  const { visible, counts, hidden, total } = useMemo(() => filterStories(edition?.stories ?? [], followed, active, cfg), [edition, followed, active, cfg]);

  if (loading && !edition) return <div className="state">正在加载…</div>;
  if (error && !edition) return <div className="state">{error}</div>;
  if (!edition) return null;

  const insights = edition.insights ?? [];
  const showInsights = insights.length > 0 && cfg.sections.includes('每日信息差') && follows(followed, '每日信息差');
  const showProducts = edition.products.length > 0 && cfg.sections.includes('今日新品') && follows(followed, '今日新品');
  const showGithub = edition.github.length > 0 && cfg.sections.includes('GitHub 热榜') && follows(followed, 'GitHub 热榜');
  const isSection = cfg.sections.includes(active ?? '');
  const showStories = !isSection;
  const sectionChips = [
    showInsights && ['每日信息差', insights.length],
    showProducts && ['今日新品', edition.products.length],
    showGithub && ['GitHub 热榜', edition.github.length],
  ].filter(Boolean) as [string, number][];

  return (
    <article className="edition">
      <header className="masthead">
        <p className="dateline">{formatDay(edition.date)}</p>
        <h1 className="headline">{edition.headline ?? cfg.todayTitle}</h1>
        <p className="tally">
          {edition.stories.length} {cfg.storyUnit}
          {insights.length > 0 && ` · ${insights.length} 条信息差`}
          {channel === 'tech' && ` · ${edition.products.length} 个新品 · ${edition.github.length} 个热门仓库`}
        </p>
      </header>

      <nav className="chips" aria-label="按门类筛选">
        <button className={`chip${active === null ? ' on' : ''}`} onClick={() => setActive(null)} aria-pressed={active === null}>
          全部<span className="n">{total}</span>
        </button>
        {/* 关注的门类全部列出来；当天没有新闻的显示 0、不能点，这样一眼能看到所有门类 */}
        {cfg.categories.filter((c) => follows(followed, c)).map((c) => {
          const n = counts.get(c) ?? 0;
          return (
            <button
              key={c}
              className={`chip ${cfg.topicClass[c] ?? ''}${active === c ? ' on' : ''}${n ? '' : ' empty'}`}
              onClick={() => setActive(active === c ? null : c)}
              aria-pressed={active === c}
              disabled={!n}
              title={n ? undefined : '今天这个门类没有新闻'}
            >
              {c}
              <span className="n">{n}</span>
            </button>
          );
        })}
        {sectionChips.map(([c, n]) => (
          <button key={c} className={`chip section${active === c ? ' on' : ''}`} onClick={() => setActive(active === c ? null : c)} aria-pressed={active === c}>
            {c}
            <span className="n">{n}</span>
          </button>
        ))}
      </nav>

      {/* 信息差放在新闻前面：条数少、最容易被错过 */}
      {showInsights && (active === null || active === '每日信息差') && <InsightList items={insights} date={edition.date} />}

      {showStories && (
        <ol className="stories">
          {visible.map((s) => (
            <StoryCard key={s.id} story={s} date={edition.date} cfg={cfg} />
          ))}
        </ol>
      )}
      {showStories && !visible.length && (
        <p className="state small">{total ? '这个门类今天没有新闻。' : '你关注的门类今天没有新闻。'}</p>
      )}

      {showProducts && (active === null || active === '今日新品') && <BriefList title="今日新品" note="来自 Product Hunt" items={edition.products} />}
      {showGithub && (active === null || active === 'GitHub 热榜') && <BriefList title="GitHub 热榜" note="今天新增 star 最多、一个月内没上过榜的仓库" items={edition.github} github />}

      {hidden > 0 && (
        <p className="hidden-note">
          还有 {hidden} 条新闻属于你没关注的门类，没有显示。<a href="#/me">管理关注的门类</a>
        </p>
      )}

      <footer className="colophon">
        {edition.backfilled && (
          <p className="backfill-note">这一期是事后补录的：根据互联网档案馆的存档和各媒体的历史页面整理，部分来源（尤其是中文媒体）可能不全。</p>
        )}
        <p>
          生成于 {new Date(edition.generatedAt).toLocaleString('zh-CN', { hour12: false })}，共 {edition.sourceStatus.filter((s) => s.ok).length}/{edition.sourceStatus.length} 个来源可用。
        </p>
        {edition.ai ? (
          <p>
            标题、摘要、门类和每日信息差由 AI（{edition.ai.model}
            {edition.ai.fallback?.model && `，部分由 ${edition.ai.fallback.model} 完成`}）根据各媒体的报道生成，可能有疏漏，以原文为准。
          </p>
        ) : (
          <p>今天没有使用 AI：显示的是各媒体的原标题，门类按关键词自动归类。</p>
        )}
      </footer>
    </article>
  );
}

function InsightList({ items, date }: { items: Insight[]; date: string }) {
  return (
    <section className="insights" aria-labelledby="insights-title">
      <h2 className="section-title" id="insights-title">
        每日信息差
        <small>大多数人想不到、容易错过的事</small>
      </h2>
      <ol>
        {items.map((it) => (
          <InsightItem key={it.id} item={it} date={date} />
        ))}
      </ol>
    </section>
  );
}

function InsightItem({ item, date }: { item: Insight; date: string }) {
  const saved = useStore((s) => s.bookmarks.some((b) => b.id === item.id));
  const toggleSaved = useStore((s) => s.toggleSaved);
  // 同一家媒体的多篇报道只列一次名字
  const sources = item.sources.filter((s, i, all) => all.findIndex((x) => x.name === s.name) === i);
  return (
    <li className="insight">
      {item.kind && <span className={`kind ${INSIGHT_KIND_CLASS[item.kind] ?? ''}`}>{item.kind}</span>}
      <h3 className="insight-title">{item.title}</h3>
      {item.detail && <p className="insight-detail">{item.detail}</p>}
      <p className="insight-meta">
        {item.audience && (
          <span>
            <b>适合</b>
            {item.audience}
          </span>
        )}
        <span className="insight-sources">
          来源：
          {sources.map((s, i) => (
            <span key={s.url}>
              {i > 0 && '、'}
              <a href={s.url} target="_blank" rel="noopener noreferrer" title={s.title} lang={s.lang}>
                {s.name}
              </a>
            </span>
          ))}
        </span>
      </p>
      <div className="story-actions">
        <button
          className={`action${saved ? ' on' : ''}`}
          aria-pressed={saved}
          onClick={() => {
            toggleSaved(insightToBookmark(item, date));
            void sync().catch(() => {});
          }}
        >
          {saved ? '已收藏' : '收藏'}
        </button>
      </div>
    </li>
  );
}

function StoryCard({ story, date, cfg }: { story: Story; date: string; cfg: ChannelConfig }) {
  const [open, setOpen] = useState(false);
  const read = useStore((s) => s.read.includes(story.id));
  const saved = useStore((s) => s.bookmarks.some((b) => b.id === story.id));
  const toggleBookmark = useStore((s) => s.toggleBookmark);
  const markRead = useStore((s) => s.markRead);
  const [imgOk, setImgOk] = useState(true);
  const names = story.sources.map((s) => s.name);
  const lead = story.sources[0];

  const expand = () => {
    setOpen(!open);
    if (!read) {
      markRead(story.id);
      void sync().catch(() => {});
    }
  };

  return (
    <li className={`story${read ? ' read' : ''}`}>
      <div className="story-main">
        <div className="story-tags">
          <span className={`tag ${cfg.topicClass[categoryOf(story, cfg)] ?? ''}`}>{categoryOf(story, cfg)}</span>
          {(story.importance ?? 0) >= 4 && <span className="tag hot">要闻</span>}
        </div>
        <h2 className="story-title">
          <button className="linklike" onClick={expand} aria-expanded={open}>
            {story.title}
          </button>
        </h2>
        {story.summary && <p className="story-summary">{story.summary}</p>}
        <p className="story-meta">
          {names.length > 2 ? `${names.slice(0, 2).join('、')} 等 ${names.length} 家报道` : names.join('、')}
          {story.publishedAt && <> · {timeAgo(story.publishedAt)}</>}
        </p>
        {open && (
          <ul className="sources">
            {story.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noopener noreferrer">
                  <b>{s.name}</b>
                  <span lang={s.lang}>{s.title}</span>
                </a>
              </li>
            ))}
          </ul>
        )}
        <div className="story-actions">
          {lead && (
            <a className="action" href={lead.url} target="_blank" rel="noopener noreferrer" onClick={() => markRead(story.id)}>
              读原文
            </a>
          )}
          <button
            className={`action${saved ? ' on' : ''}`}
            aria-pressed={saved}
            onClick={() => {
              toggleBookmark(story, date);
              void sync().catch(() => {});
            }}
          >
            {saved ? '已收藏' : '收藏'}
          </button>
        </div>
      </div>
      {story.image && imgOk && <img className="thumb" src={story.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImgOk(false)} />}
    </li>
  );
}

function BriefList({ title, note, items, github = false }: { title: string; note: string; items: Brief[]; github?: boolean }) {
  return (
    <section className="briefs">
      <h2 className="section-title">
        {title}
        <small>{note}</small>
      </h2>
      <ol>
        {items.map((b, i) => (
          <li key={b.id}>
            <span className="brief-rank">{i + 1}</span>
            <div className="brief-body">
              <a href={b.url} target="_blank" rel="noopener noreferrer" className={`brief-name${github ? ' mono' : ''}`}>
                {b.name}
              </a>
              {b.tagline && <p className="brief-tagline">{b.tagline}</p>}
              {b.summary && <p className="brief-summary">{b.summary}</p>}
              {b.repo && (
                <p className="brief-meta">
                  {b.kind && <span>{b.kind}</span>}
                  {b.repo.language && <span>{b.repo.language}</span>}
                  {b.repo.starsToday != null && <span className="stars">+{b.repo.starsToday.toLocaleString('en-US')} 今日</span>}
                  {b.repo.stars != null && <span>★ {b.repo.stars.toLocaleString('en-US')}</span>}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
