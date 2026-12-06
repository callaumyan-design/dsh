// OpenAI 兼容接口（/chat/completions）。OpenAI、DeepSeek、通义千问、Kimi、智谱、Ollama、Azure OpenAI 等都能用。
import { extractJson } from './json.js';

export function authHeaders(env) {
  const key = env.AI_API_KEY;
  if (!key) return {};
  const header = env.AI_AUTH_HEADER || 'Authorization';
  return { [header]: header.toLowerCase() === 'authorization' ? `Bearer ${key}` : key };
}

/**
 * AI_EXTRA_BODY：原样并进每次请求的额外参数（JSON 对象），用来开关各家特有的功能。
 * 比如 DeepSeek 的新模型默认开着思考模式，关掉用 {"thinking":{"type":"disabled"}}。
 */
export function extraBody(env) {
  const raw = String(env.AI_EXTRA_BODY ?? '').trim();
  if (!raw) return {};
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error('AI_EXTRA_BODY 不是合法的 JSON');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('AI_EXTRA_BODY 要是一个 JSON 对象，比如 {"thinking":{"type":"disabled"}}');
  return value;
}

const JSON_ATTEMPTS = 3;
// 国内的接口都有内容审核，偶尔会误拦整次请求（DeepSeek 返回 HTTP 400 “Content Exists Risk”），接口也会偶尔繁忙（429、5xx）。
// 遇到这些情况隔几秒原样再请求，一共最多请求 RETRY_ATTEMPTS 次。
const RETRY_ATTEMPTS = 4;
const RETRY_DELAY_MS = 5_000;
const REFUSED = /Content Exists Risk|data_inspection_failed|content_filter|contentFilter/i;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function openaiProvider(env, { fetchImpl = fetch, sleep = wait } = {}) {
  const base = (env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const url = /\/chat\/completions(\?|$)/.test(base) ? base : `${base}/chat/completions`;
  const model = env.AI_MODEL;
  if (!model) throw new Error('AI_PROVIDER=openai 时必须设置 AI_MODEL');
  const mode = (env.AI_JSON_MODE || 'json_object').toLowerCase();
  // 各家的输出上限不同（比如 DeepSeek 以前的 deepseek-chat 是 8192），超过会直接报错，所以允许用 AI_MAX_TOKENS 压低
  const cap = Number(env.AI_MAX_TOKENS) || Infinity;
  const extra = extraBody(env);

  return {
    name: 'openai',
    model,
    async generateJson({ system, prompt, schema, maxTokens = 16000 }) {
      const body = {
        ...extra, // 放在前面：模型、输出上限、消息由程序决定，额外参数改不了它们
        model,
        max_tokens: Math.min(maxTokens, cap),
        messages: [
          { role: 'system', content: `${system}\n\n只输出一个 JSON 对象，符合这个 JSON Schema：\n${JSON.stringify(schema)}` },
          { role: 'user', content: prompt },
        ],
      };
      if (mode === 'json_object') body.response_format = { type: 'json_object' };
      if (mode === 'json_schema') body.response_format = { type: 'json_schema', json_schema: { name: 'result', schema, strict: true } };

      let retries = 0;
      const retry = async () => {
        if (++retries >= RETRY_ATTEMPTS) return false;
        await sleep(RETRY_DELAY_MS * retries);
        return true;
      };
      // 有的模型偶尔会输出不合法的 JSON（DeepSeek 实测约 1/7 的概率），再请求一次通常就好了
      let badJson = 0;
      for (;;) {
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders(env) },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(300_000),
        });
        if (!res.ok) {
          const text = (await res.text()).slice(0, 300);
          const refused = REFUSED.test(text);
          const transient = refused || res.status === 429 || res.status >= 500;
          if (transient && (await retry())) continue;
          const note = refused ? `（重试 ${RETRY_ATTEMPTS - 1} 次后仍被内容审核拦下）` : transient ? `（重试 ${RETRY_ATTEMPTS - 1} 次后仍然失败）` : '';
          throw new Error(`AI 接口返回 HTTP ${res.status}：${text}${note}`);
        }
        const data = await res.json();
        const choice = data.choices?.[0];
        if (choice?.finish_reason === 'length') throw new Error('AI 输出被长度上限截断（可以调大或清空 AI_MAX_TOKENS；开着思考模式时，思考过程也算在输出里）');
        if (choice?.finish_reason === 'content_filter') {
          if (await retry()) continue;
          throw new Error(`AI 的输出被内容审核过滤（重试 ${RETRY_ATTEMPTS - 1} 次后仍然如此）`);
        }
        try {
          return extractJson(choice?.message?.content);
        } catch (err) {
          if (++badJson >= JSON_ATTEMPTS) throw new Error(`AI 连续 ${JSON_ATTEMPTS} 次没有返回合法的 JSON：${err.message}`);
        }
      }
    },
  };
}
