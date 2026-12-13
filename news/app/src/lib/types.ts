export interface SourceRef {
  name: string;
  url: string;
  title: string;
  lang: string;
  publishedAt: string | null;
}

export interface Story {
  id: string;
  title: string;
  summary: string | null;
  category: string | null;
  importance: number | null;
  image: string | null;
  publishedAt: string | null;
  sources: SourceRef[];
}

export interface Brief {
  id: string;
  name: string;
  url: string;
  tagline: string | null;
  summary: string | null;
  image: string | null;
  repo?: { language: string | null; stars: number | null; starsToday: number | null };
  /** GitHub 仓库的类别（AI 分的，如“开发工具”），旧的期没有 */
  kind?: string;
}

/** 每日信息差：大多数人想不到、容易错过的信息 */
export interface Insight {
  id: string;
  title: string;
  detail: string | null;
  audience: string | null;
  kind: string | null;
  sources: { name: string; url: string; title: string; lang: string }[];
}

export interface Edition {
  date: string;
  generatedAt: string;
  /** fallback：主 AI 出错时，哪些步骤改由备用 AI 完成 */
  ai: { provider: string; model: string; fallback?: { provider: string | null; model: string | null; steps: string[] } } | null;
  headline: string | null;
  stories: Story[];
  products: Brief[];
  github: Brief[];
  /** 旧的期没有这一栏 */
  insights?: Insight[];
  sourceStatus: { id: string; name: string; ok: boolean; count: number; error?: string; note?: string }[];
  aiErrors: { step: string; message: string }[];
  /** 事后补录的期：根据档案和各媒体的历史页面整理 */
  backfilled?: { coversFrom: string; coversTo: string };
}

export interface EditionIndexEntry {
  date: string;
  headline: string | null;
  storyCount: number;
  generatedAt: string;
}

export interface User {
  id: string;
  name: string;
  createdAt: string;
}

export interface Bookmark {
  id: string;
  title: string;
  url: string;
  summary: string | null;
  date: string | null;
  category: string | null;
  source: string | null;
  savedAt: string;
}
