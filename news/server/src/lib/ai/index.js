// AI 接口：新闻流程只认 generateJson()，用哪家 AI 由环境变量决定。
//
//   AI_PROVIDER   anthropic | openai | custom | none
//   AI_MODEL      模型名（anthropic 默认 claude-opus-5-5；openai 必填）
//   AI_API_KEY    密钥（anthropic 也可以用 ANTHROPIC_API_KEY）
//   AI_BASE_URL   接口地址（anthropic 可选，用于代理；openai 填兼容接口的根地址；custom 填完整地址）
//   AI_AUTH_HEADER  openai/custom 放密钥的请求头，默认 Authorization: Bearer <key>；Azure OpenAI 填 api-key
//   AI_JSON_MODE  openai 的 JSON 输出方式：json_object（默认）| json_schema | none
//   AI_MAX_TOKENS openai 每次最多输出多少 token（接口上限低时填；不填就用程序里的默认值）
//   AI_EXTRA_BODY openai 每次请求额外带上的参数（JSON 对象），比如关掉 DeepSeek 的思考模式：{"thinking":{"type":"disabled"}}
//
// openai 适用于所有 OpenAI 兼容接口：OpenAI、DeepSeek、Gemini、通义千问、Kimi、智谱、Ollama、Azure OpenAI 等。
// custom 把 { system, prompt, schema } 原样 POST 到你自己的地址，返回 JSON 即可，可以接任何东西。
//
// 备用 AI：再设一组 AI_FALLBACK_ 开头的变量（AI_FALLBACK_PROVIDER、AI_FALLBACK_MODEL、AI_FALLBACK_API_KEY…，
// 含义和上面一样），主 AI 出错时（包括被内容审核拒绝、重试后仍然繁忙），同一个请求改发给备用 AI。
import { anthropicProvider } from './anthropic.js';
import { openaiProvider } from './openai.js';
import { customProvider } from './custom.js';

/**
 * @typedef {object} Provider
 * @property {string} name
 * @property {string} model
 * @property {(req: {system: string, prompt: string, schema: object, maxTokens?: number}, opts?: {onFallback?: (err: Error) => void}) => Promise<any>} generateJson
 * @property {{name: string, model: string}} [fallback] 配了备用 AI 时才有
 */

/** 按环境变量创建 AI（配了备用 AI 时带上它）。没有配置时返回 null（新闻照常更新，只是没有中文摘要）。 */
export function createProvider(env = process.env) {
  const primary = createOne(env);
  const backupEnv = fallbackEnv(env);
  const backup = backupEnv && createOne(backupEnv);
  if (!backup) return primary;
  if (!primary) return backup;
  return withFallback(primary, backup);
}

/** AI_FALLBACK_X → AI_X；没有设 AI_FALLBACK_PROVIDER 时返回 null */
export function fallbackEnv(env) {
  if (!env.AI_FALLBACK_PROVIDER) return null;
  const prefix = 'AI_FALLBACK_';
  return Object.fromEntries(Object.entries(env).filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [`AI_${k.slice(prefix.length)}`, v]));
}

/**
 * 主 AI 出错时把同一个请求交给备用 AI。用了备用 AI 时调用 onFallback(主 AI 的错误)，方便记下哪些步骤用了它。
 * @param {Provider} primary
 * @param {Provider} backup
 * @returns {Provider & {fallback: {name: string, model: string}}}
 */
export function withFallback(primary, backup) {
  return {
    name: primary.name,
    model: primary.model,
    fallback: { name: backup.name, model: backup.model },
    async generateJson(req, { onFallback } = {}) {
      try {
        return await primary.generateJson(req);
      } catch (err) {
        let out;
        try {
          out = await backup.generateJson(req);
        } catch (err2) {
          throw new Error(`${err.message}；备用 AI（${backup.model}）也失败了：${err2.message}`);
        }
        onFallback?.(err);
        return out;
      }
    },
  };
}

function createOne(env) {
  const kind = (env.AI_PROVIDER || (env.ANTHROPIC_API_KEY ? 'anthropic' : 'none')).toLowerCase();
  switch (kind) {
    case 'none':
      return null;
    case 'anthropic':
    case 'claude':
      return anthropicProvider(env);
    case 'openai':
    case 'openai-compatible':
      return openaiProvider(env);
    case 'custom':
      return customProvider(env);
    default:
      throw new Error(`不认识的 AI_PROVIDER：${kind}（可选 anthropic、openai、custom、none）`);
  }
}

export { extractJson } from './json.js';
