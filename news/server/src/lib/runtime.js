// 线上运行环境：连接存储、执行每日流程。
import { azureStore } from './store.js';
import { createProvider } from './ai/index.js';
import { buildEdition, editionDate } from './pipeline.js';
import { broadcast } from './push.js';
import { recentRepos } from './github-list.js';

let storePromise;
export function getStore(env = process.env) {
  storePromise ??= azureStore(env.AzureWebJobsStorage).catch((err) => {
    storePromise = undefined; // 下次请求重试
    throw err;
  });
  return storePromise;
}

/**
 * 生成某个版块今天这一期、保存、推送。返回一段摘要用于日志。
 * onlyIfMissing：今天这一期已经有了就什么都不做（服务器 07:30 的保底生成用）。
 */
export async function runDaily({ channel = 'tech', store, env = process.env, log = console, now = new Date(), onlyIfMissing = false } = {}) {
  store ??= await getStore(env);
  if (onlyIfMissing && (await store.getEdition(editionDate(now), channel))) return { channel, date: editionDate(now), skipped: true };
  const ai = createProvider(env);
  const edition = await buildEdition({ ai, channel, now, log, recentRepos: await reposShownRecently(store, channel, editionDate(now), log) });
  await store.putEdition(edition);
  const push = await broadcast(store, edition, { env, log });
  const failedSources = edition.sourceStatus.filter((s) => !s.ok).map((s) => `${s.name}（${s.error}）`);
  return {
    channel,
    date: edition.date,
    stories: edition.stories.length,
    products: edition.products.length,
    github: edition.github.length,
    insights: edition.insights.length,
    ai: edition.ai,
    aiErrors: edition.aiErrors,
    failedSources,
    push,
  };
}

/** 科技版块最近 30 天上过 GitHub 热榜的仓库（这次不再选）。读不出来就当没有，不影响生成。 */
export async function reposShownRecently(store, channel, date, log = console) {
  if (channel !== 'tech') return new Set();
  try {
    return await recentRepos(store, date);
  } catch (err) {
    log.warn?.(`读取最近上过榜的 GitHub 仓库失败：${err.message}`);
    return new Set();
  }
}
