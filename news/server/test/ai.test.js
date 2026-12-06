import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProvider, extractJson } from '../src/lib/ai/index.js';
import { anthropicProvider } from '../src/lib/ai/anthropic.js';
import { openaiProvider } from '../src/lib/ai/openai.js';
import { customProvider } from '../src/lib/ai/custom.js';

const schema = { type: 'object', properties: { a: { type: 'integer' } }, required: ['a'], additionalProperties: false };

test('按环境变量选择 AI', () => {
  assert.equal(createProvider({}), null);
  assert.equal(createProvider({ AI_PROVIDER: 'none', ANTHROPIC_API_KEY: 'k' }), null);
  assert.equal(createProvider({ ANTHROPIC_API_KEY: 'k' }).model, 'claude-opus-5-5');
  assert.equal(createProvider({ AI_PROVIDER: 'openai', AI_MODEL: 'deepseek-chat', AI_API_KEY: 'k' }).name, 'openai');
  assert.throws(() => createProvider({ AI_PROVIDER: 'openai' }), /AI_MODEL/);
  assert.throws(() => createProvider({ AI_PROVIDER: 'custom' }), /AI_BASE_URL/);
  assert.throws(() => createProvider({ AI_PROVIDER: 'gemini' }), /不认识/);
});

test('从回复里取 JSON', () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJson('好的：\n```json\n{"a":2}\n```'), { a: 2 });
  assert.deepEqual(extractJson('结果是 {"a":3} 。'), { a: 3 });
  assert.throws(() => extractJson('没有'), /没有可解析的 JSON/);
});

test('Anthropic：结构化输出与拒绝回退', async () => {
  let req;
  const client = { beta: { messages: { create: async (r) => { req = r; return { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"a":1}' }] }; } } } };
  const ai = anthropicProvider({ ANTHROPIC_API_KEY: 'k' }, { client });
  assert.deepEqual(await ai.generateJson({ system: 's', prompt: 'p', schema }), { a: 1 });
  assert.equal(req.model, 'claude-opus-5-5');
  assert.equal(req.fallbacks, 'default');
  assert.deepEqual(req.output_config.format, { type: 'json_schema', schema });
  // 不支持回退的模型不带 fallbacks
  const old = anthropicProvider({ ANTHROPIC_API_KEY: 'k', AI_MODEL: 'claude-haiku-5-5' }, { client });
  await old.generateJson({ system: 's', prompt: 'p', schema });
  assert.equal(req.fallbacks, undefined);
  const refusing = anthropicProvider({}, { client: { beta: { messages: { create: async () => ({ stop_reason: 'refusal', stop_details: { category: 'cyber' }, content: [] }) } } } });
  await assert.rejects(refusing.generateJson({ system: 's', prompt: 'p', schema }), /拒绝.*cyber/);
});

test('OpenAI 兼容接口：地址、密钥、JSON 模式', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: '```json\n{"a":5}\n```' } }] });
  };
  const ds = openaiProvider({ AI_MODEL: 'deepseek-chat', AI_API_KEY: 'sk-1', AI_BASE_URL: 'https://api.deepseek.com/v1/' }, { fetchImpl });
  assert.deepEqual(await ds.generateJson({ system: 's', prompt: 'p', schema }), { a: 5 });
  assert.equal(calls[0].url, 'https://api.deepseek.com/v1/chat/completions');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-1');
  assert.deepEqual(calls[0].body.response_format, { type: 'json_object' });
  assert.equal(calls[0].body.max_tokens, 16000);
  assert.match(calls[0].body.messages[0].content, /JSON Schema/);

  const capped = openaiProvider({ AI_MODEL: 'deepseek-chat', AI_MAX_TOKENS: '8192' }, { fetchImpl });
  await capped.generateJson({ system: 's', prompt: 'p', schema });
  assert.equal(calls.at(-1).body.max_tokens, 8192);
  calls.length = 1;

  const az = openaiProvider({ AI_MODEL: 'gpt', AI_API_KEY: 'az', AI_AUTH_HEADER: 'api-key', AI_JSON_MODE: 'none', AI_BASE_URL: 'https://x.openai.azure.com/openai/deployments/gpt/chat/completions?api-version=2024-10-21' }, { fetchImpl });
  await az.generateJson({ system: 's', prompt: 'p', schema });
  assert.equal(calls[1].url, 'https://x.openai.azure.com/openai/deployments/gpt/chat/completions?api-version=2024-10-21');
  assert.equal(calls[1].init.headers['api-key'], 'az');
  assert.equal(calls[1].body.response_format, undefined);

  const bad = openaiProvider({ AI_MODEL: 'm' }, { fetchImpl: async () => new Response('nope', { status: 401 }) });
  await assert.rejects(bad.generateJson({ system: 's', prompt: 'p', schema }), /HTTP 401/);
});

test('OpenAI 兼容接口：AI_EXTRA_BODY 附带额外参数', async () => {
  let sent;
  const fetchImpl = async (url, init) => {
    sent = JSON.parse(init.body);
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{"a":1}' } }] });
  };
  const extra = JSON.stringify({ thinking: { type: 'disabled' }, model: 'other', max_tokens: 5, messages: [] });
  const ds = openaiProvider({ AI_MODEL: 'deepseek-flash', AI_EXTRA_BODY: extra }, { fetchImpl });
  await ds.generateJson({ system: 's', prompt: 'p', schema });
  assert.deepEqual(sent.thinking, { type: 'disabled' });
  // 模型、输出上限、消息由程序决定，额外参数改不了
  assert.equal(sent.model, 'deepseek-flash');
  assert.equal(sent.max_tokens, 16000);
  assert.equal(sent.messages.length, 2);

  // AI_JSON_MODE=none 时可以自己带 response_format
  const own = openaiProvider({ AI_MODEL: 'm', AI_JSON_MODE: 'none', AI_EXTRA_BODY: '{"response_format":{"type":"text"}}' }, { fetchImpl });
  await own.generateJson({ system: 's', prompt: 'p', schema });
  assert.deepEqual(sent.response_format, { type: 'text' });

  // 不填、只有空格都等于没有
  await openaiProvider({ AI_MODEL: 'm', AI_EXTRA_BODY: '  ' }, { fetchImpl }).generateJson({ system: 's', prompt: 'p', schema });
  assert.equal(sent.thinking, undefined);
  assert.throws(() => openaiProvider({ AI_MODEL: 'm', AI_EXTRA_BODY: '{thinking:' }), /AI_EXTRA_BODY 不是合法的 JSON/);
  assert.throws(() => openaiProvider({ AI_MODEL: 'm', AI_EXTRA_BODY: '[1]' }), /AI_EXTRA_BODY 要是一个 JSON 对象/);
  assert.throws(() => createProvider({ AI_PROVIDER: 'openai', AI_MODEL: 'm', AI_EXTRA_BODY: 'null' }), /AI_EXTRA_BODY/);
});

test('OpenAI 兼容接口：输出被截断时说明原因', async () => {
  const fetchImpl = async () => Response.json({ choices: [{ finish_reason: 'length', message: { content: '{"a":' } }] });
  const ai = openaiProvider({ AI_MODEL: 'deepseek-flash', AI_MAX_TOKENS: '100' }, { fetchImpl });
  await assert.rejects(ai.generateJson({ system: 's', prompt: 'p', schema }), /截断.*AI_MAX_TOKENS.*思考模式/);
});

test('OpenAI 兼容接口：返回的 JSON 不合法时重新请求', async () => {
  let n = 0;
  const fetchImpl = async () => {
    n++;
    const content = n < 3 ? '{"a" 1}' : '{"a":7}';
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content } }] });
  };
  const ai = openaiProvider({ AI_MODEL: 'deepseek-chat' }, { fetchImpl });
  assert.deepEqual(await ai.generateJson({ system: 's', prompt: 'p', schema }), { a: 7 });
  assert.equal(n, 3);
  n = -10; // 一直不合法
  await assert.rejects(ai.generateJson({ system: 's', prompt: 'p', schema }), /连续 3 次/);
});

test('OpenAI 兼容接口：被内容审核误拦、接口繁忙时重试', async () => {
  const waits = [];
  const sleep = async (ms) => { waits.push(ms); };
  const ok = () => Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{"a":2}' } }] });
  const risk = () => Response.json({ error: { message: 'Content Exists Risk (request_id: x)', type: 'invalid_request_error' } }, { status: 400 });

  // DeepSeek 拦了两次，第三次放行
  let n = 0;
  const ds = openaiProvider({ AI_MODEL: 'deepseek-chat' }, { sleep, fetchImpl: async () => (++n <= 2 ? risk() : ok()) });
  assert.deepEqual(await ds.generateJson({ system: 's', prompt: 'p', schema }), { a: 2 });
  assert.equal(n, 3);
  assert.deepEqual(waits, [5000, 10000]);

  // 一直被拦：一共请求 4 次后放弃，报错里写明
  n = 0;
  const always = openaiProvider({ AI_MODEL: 'm' }, { sleep, fetchImpl: async () => { n++; return risk(); } });
  await assert.rejects(always.generateJson({ system: 's', prompt: 'p', schema }), /HTTP 400：.*Content Exists Risk.*重试 3 次后仍被内容审核拦下/);
  assert.equal(n, 4);

  // 接口繁忙（503）、输出被过滤（finish_reason=content_filter）也重试
  n = 0;
  const filtered = () => Response.json({ choices: [{ finish_reason: 'content_filter', message: { content: '' } }] });
  const busy = openaiProvider({ AI_MODEL: 'm' }, { sleep, fetchImpl: async () => (++n === 1 ? new Response('busy', { status: 503 }) : n === 2 ? filtered() : ok()) });
  assert.deepEqual(await busy.generateJson({ system: 's', prompt: 'p', schema }), { a: 2 });
  assert.equal(n, 3);

  // 其他错误（比如密钥不对）不重试
  n = 0;
  const bad = openaiProvider({ AI_MODEL: 'm' }, { sleep, fetchImpl: async () => { n++; return new Response('nope', { status: 401 }); } });
  await assert.rejects(bad.generateJson({ system: 's', prompt: 'p', schema }), (err) => /HTTP 401：nope$/.test(err.message));
  assert.equal(n, 1);
});

test('自定义接口', async () => {
  let sent;
  const fetchImpl = async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return Response.json({ result: { a: 9 } }); };
  const ai = customProvider({ AI_BASE_URL: 'https://my.server/ai' }, { fetchImpl });
  assert.deepEqual(await ai.generateJson({ system: 's', prompt: 'p', schema }), { a: 9 });
  assert.equal(sent.url, 'https://my.server/ai');
  assert.deepEqual(Object.keys(sent.body).sort(), ['maxTokens', 'prompt', 'schema', 'system']);
});
