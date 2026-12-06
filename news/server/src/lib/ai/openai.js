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

export function openaiProvider(env, { fetchImpl = fetch } = {}) {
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

      // 有的模型偶尔会输出不合法的 JSON（DeepSeek 实测约 1/7 的概率），再请求一次通常就好了
      for (let attempt = 1; ; attempt++) {
        const res = await fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders(env) },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(300_000),
        });
        if (!res.ok) throw new Error(`AI 接口返回 HTTP ${res.status}：${(await res.text()).slice(0, 300)}`);
        const data = await res.json();
        const choice = data.choices?.[0];
        if (choice?.finish_reason === 'length') throw new Error('AI 输出被长度上限截断（可以调大或清空 AI_MAX_TOKENS；开着思考模式时，思考过程也算在输出里）');
        try {
          return extractJson(choice?.message?.content);
        } catch (err) {
          if (attempt >= JSON_ATTEMPTS) throw new Error(`AI 连续 ${JSON_ATTEMPTS} 次没有返回合法的 JSON：${err.message}`);
        }
      }
    },
  };
}
