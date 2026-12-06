#!/usr/bin/env node
// 试一下 AI 设置能不能用：和服务器一样按环境变量（AI_PROVIDER、AI_MODEL、AI_EXTRA_BODY…）创建 AI，让它返回一个小 JSON。
//   AI_PROVIDER=openai AI_BASE_URL=... AI_MODEL=... AI_API_KEY=... node scripts/check-ai.js
// “晨读（设置 AI）”工作流在改服务器设置之前先跑它：不能用就不改，免得今天的一期被没有 AI 的版本覆盖。
import { createProvider } from '../src/lib/ai/index.js';

const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['ok', 'title'],
  properties: {
    ok: { type: 'boolean', description: '固定填 true' },
    title: { type: 'string', description: '译成中文的标题' },
  },
};

let ai;
try {
  ai = createProvider(process.env);
} catch (err) {
  console.log(`::error::AI 设置有误：${err.message}`);
  process.exit(1);
}
if (!ai) {
  console.log('AI_PROVIDER=none：不用 AI，跳过检查');
  process.exit(0);
}

const started = Date.now();
try {
  const out = await ai.generateJson({
    system: '你是中文新闻编辑。把英文新闻标题译成简洁的中文，ok 固定填 true。',
    prompt: 'Apple releases iOS 27 with a redesigned Control Center',
    schema,
  });
  if (out?.ok !== true || typeof out.title !== 'string' || !out.title.trim()) {
    throw new Error(`返回的内容不对：${JSON.stringify(out).slice(0, 200)}`);
  }
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`AI 能用（${ai.name} / ${ai.model}，用时 ${seconds} 秒）：${out.title}`);
} catch (err) {
  console.log(`::error::AI 不能用（${ai.name} / ${ai.model}）：${err.message}`);
  process.exit(1);
}
