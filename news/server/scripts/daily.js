#!/usr/bin/env node
// 每天的新一期：GitHub Actions 的“晨读（每天生成）”在北京时间 06:47 运行它。
// 在 GitHub 上生成，是因为主 AI 用 Gemini，而服务器在 Azure 香港，Gemini 不对香港开放。
// 生成、保存、推送都和服务器一样（runDaily）；今天已经有了的版块跳过，加 --force 重新生成。
//
//   node scripts/daily.js [--channel tech|world|all] [--force]
//
// 需要的环境变量：AzureWebJobsStorage（存储）、VAPID_*（推送）、AI_*（主 AI）、AI_FALLBACK_*（备用 AI），
// 一般由 scripts/github-env.js 从服务器的设置里读出来。
import { getStore, runDaily } from '../src/lib/runtime.js';
import { CHANNELS } from '../src/lib/sources/config.js';
import { createProvider } from '../src/lib/ai/index.js';
import { describe } from './wait-editions.js';

const NAMES = { tech: '科技', world: '世界' };
const args = process.argv.slice(2);
const asked = args.includes('--channel') ? args[args.indexOf('--channel') + 1] : 'all';
const force = args.includes('--force');
const channels = asked === 'all' ? CHANNELS : CHANNELS.filter((c) => c === asked);
if (!channels.length) {
  console.error(`不认识的版块：${asked}（可选 ${CHANNELS.join('、')}、all）`);
  process.exit(2);
}

const ai = createProvider(process.env);
console.log(ai ? `AI：${ai.model}${ai.fallback ? `，备用 ${ai.fallback.model}` : ''}` : '没有配置 AI：显示原标题，门类按关键词归类');

const store = await getStore(process.env);
const problems = [];
// 一个版块接一个版块地跑，免得同时请求太多、碰到免费额度的每分钟上限
for (const channel of channels) {
  try {
    const s = await runDaily({ channel, store, onlyIfMissing: !force });
    if (s.skipped) {
      console.log(`\n【${NAMES[channel] ?? channel}】今天（${s.date}）的已经有了，跳过（要重新生成就勾选 force）`);
      continue;
    }
    const edition = await store.getEdition(s.date, channel);
    problems.push(...describe(edition));
    console.log(`推送：发出 ${s.push.sent}，失败 ${s.push.failed}，清理失效订阅 ${s.push.removed}`);
  } catch (err) {
    problems.push(`【${NAMES[channel] ?? channel}】生成失败：${err.message}`);
  }
}
for (const p of problems) console.log(`::error::${p}`);
process.exit(problems.length ? 1 : 0);
