// 本机状态（存在 localStorage）。登录后与服务器同步，没登录也能正常用。
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Bookmark, Insight, Story, User } from './types';
import { TECH, upgradeFollowed, type Channel } from './topics';

interface State {
  token: string | null;
  user: User | null;
  bookmarks: Bookmark[];
  read: string[];
  /** 科技版块关注的门类和栏目（见 topics.ts）；null = 全部关注 */
  categories: string[] | null;
  /** 世界版块关注的门类和栏目；null = 全部关注 */
  worldTopics: string[] | null;
  /** 上次看的版块 */
  channel: Channel;
  /** 每日提醒要哪些版块 */
  pushChannels: Channel[];
  /** 登录状态下还没同步到服务器的改动 */
  pending: { put: string[]; del: string[]; read: string[]; prefs: boolean };

  setSession(token: string, user: User): void;
  clearSession(): void;
  toggleBookmark(story: Story, date: string | null): boolean;
  /** 收藏或取消收藏任意条目（新闻、信息差），返回操作后是否已收藏 */
  toggleSaved(entry: Bookmark): boolean;
  removeBookmark(id: string): void;
  markRead(id: string): void;
  setCategories(c: string[] | null): void;
  setWorldTopics(c: string[] | null): void;
  setChannel(c: Channel): void;
  setPushChannels(c: Channel[]): void;
}

const READ_LIMIT = 2000;
const emptyPending = () => ({ put: [], del: [], read: [], prefs: false });

export const toBookmark = (s: Story, date: string | null): Bookmark => ({
  id: s.id,
  title: s.title,
  url: s.sources[0]?.url ?? '',
  summary: s.summary,
  date,
  category: s.category,
  source: s.sources.map((x) => x.name).join('、'),
  savedAt: new Date().toISOString(),
});

export const insightToBookmark = (it: Insight, date: string | null): Bookmark => ({
  id: it.id,
  title: it.title,
  url: it.sources[0]?.url ?? '',
  summary: it.detail,
  date,
  category: '信息差',
  source: [...new Set(it.sources.map((x) => x.name))].join('、'),
  savedAt: new Date().toISOString(),
});

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      bookmarks: [],
      read: [],
      categories: null,
      worldTopics: null,
      channel: 'tech',
      pushChannels: ['tech', 'world'],
      pending: emptyPending(),

      setSession: (token, user) => set({ token, user }),
      clearSession: () => set({ token: null, user: null, pending: emptyPending() }),

      toggleBookmark(story, date) {
        return get().toggleSaved(toBookmark(story, date));
      },
      toggleSaved(entry) {
        const { bookmarks, pending, token } = get();
        const id = entry.id;
        if (bookmarks.some((b) => b.id === id)) {
          set({
            bookmarks: bookmarks.filter((b) => b.id !== id),
            pending: token ? { ...pending, put: pending.put.filter((i) => i !== id), del: [...new Set([...pending.del, id])] } : pending,
          });
          return false;
        }
        set({
          bookmarks: [entry, ...bookmarks],
          pending: token ? { ...pending, del: pending.del.filter((i) => i !== id), put: [...new Set([...pending.put, id])] } : pending,
        });
        return true;
      },
      removeBookmark(id) {
        const { bookmarks, pending, token } = get();
        set({
          bookmarks: bookmarks.filter((b) => b.id !== id),
          pending: token ? { ...pending, put: pending.put.filter((i) => i !== id), del: [...new Set([...pending.del, id])] } : pending,
        });
      },
      markRead(id) {
        const { read, pending, token } = get();
        if (read.includes(id)) return;
        set({ read: [...read, id].slice(-READ_LIMIT), pending: token ? { ...pending, read: [...pending.read, id] } : pending });
      },
      setCategories(categories) {
        const { pending, token } = get();
        set({ categories, pending: token ? { ...pending, prefs: true } : pending });
      },
      setWorldTopics(worldTopics) {
        const { pending, token } = get();
        set({ worldTopics, pending: token ? { ...pending, prefs: true } : pending });
      },
      setChannel: (channel) => set({ channel }),
      setPushChannels: (pushChannels) => set({ pushChannels }),
    }),
    {
      name: 'tech-morning',
      version: 4,
      // 旧版本存下的关注列表里没有后来新加的门类和栏目，补上（见 topics.ts）。
      // 存储版本 1–3 正好对应科技版块门类表的版本 1–3；版本 4 加了世界版块，科技门类没变
      migrate: (persisted, version) => {
        const s = persisted as Partial<State>;
        if (Array.isArray(s.categories)) s.categories = upgradeFollowed(s.categories, Math.min(version, TECH.version));
        return s as State;
      },
    },
  ),
);
