import assert from 'node:assert/strict';
import fs from 'node:fs';
import { afterEach, test } from 'node:test';
import { onRequest, targetLang } from '../functions/api/translate.js';

const env = { ACCESS_CODE: 'right-code', DEEPSEEK_API_KEY: 'sk-test' };
const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

function call(body, { code = 'right-code', method = 'POST', vars = env } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (code) headers['X-Access-Code'] = code;
  const init = { method, headers };
  if (method === 'POST') init.body = typeof body === 'string' ? body : JSON.stringify(body);
  return onRequest({ request: new Request('https://x.test/api/translate', init), env: vars });
}
function mock(response) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    if (response instanceof Error) throw response;
    return response;
  };
  return calls;
}

test('口令不对或没带：401，不调用 DeepSeek', async () => {
  const calls = mock(new Response(''));
  for (const code of ['wrong', 'right-cod', 'right-code2', '']) {
    const res = await call({ text: 'hi' }, { code });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { error: 'UNAUTHORIZED', message: '口令无效' });
  }
  assert.equal(calls.length, 0);
});

test('密钥没配置：500，空口令也进不来', async () => {
  assert.equal((await call({ text: 'hi' }, { code: '', vars: { DEEPSEEK_API_KEY: 'k' } })).status, 500);
  assert.equal((await call({ text: 'hi' }, { vars: { ACCESS_CODE: 'right-code' } })).status, 500);
});

test('只验证口令：204，不调用 DeepSeek', async () => {
  const calls = mock(new Response(''));
  assert.equal((await call({ verifyOnly: true })).status, 204);
  assert.equal(calls.length, 0);
});

test('不是 POST：405', async () => {
  assert.equal((await call(null, { method: 'GET' })).status, 405);
});

test('空内容、坏 JSON、太长：直接拒绝', async () => {
  const calls = mock(new Response(''));
  assert.equal((await call({ text: '  \n' })).status, 400);
  assert.equal((await call({ text: 1 })).status, 400);
  assert.equal((await call('{坏的')).status, 400);
  assert.equal((await call({ text: 'a'.repeat(10001) })).status, 413);
  assert.equal(calls.length, 0);
});

test('翻译：原文原样发给 DeepSeek，流式结果原样转交', async () => {
  const sse = 'data: {"choices":[{"delta":{"content":"你好"}}]}\n\ndata: [DONE]\n\n';
  const calls = mock(new Response(sse));
  const res = await call({ text: 'Hello\nworld' });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/event-stream/);
  assert.equal(await res.text(), sse);
  assert.equal(calls[0].init.headers.Authorization, 'Bearer sk-test');
  assert.equal(calls[0].body.stream, true);
  assert.deepEqual(calls[0].body.thinking, { type: 'disabled' });
  assert.match(calls[0].body.messages[0].content, /简体中文/);
  assert.deepEqual(calls[0].body.messages[1], { role: 'user', content: 'Hello\nworld' });
});

test('DeepSeek 出错：给看得懂的提示，不用 401（不然网页会以为口令失效）', async () => {
  for (const [status, word] of [[401, '密钥'], [402, '余额'], [429, '频繁'], [500, '出错']]) {
    mock(new Response('{}', { status }));
    const res = await call({ text: 'hi' });
    assert.ok(res.status >= 500);
    assert.match((await res.json()).message, new RegExp(word));
  }
  mock(new Error('offline'));
  assert.equal((await call({ text: 'hi' })).status, 502);
});

test('语种判断和网页里的一致', () => {
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const source = app.match(/function detectTargetLangCode\(text\) \{[\s\S]*?\n  \}/)[0];
  const page = new Function(`return (${source})`)();
  const cases = { 你好: 'en', hello: 'zh-CN', '这个 API 怎么用': 'en', 'The word 你好 means hello': 'zh-CN', 'ab中文': 'en', '123': 'zh-CN', 'こんにちは': 'zh-CN', '𠮷a': 'en', '': 'zh-CN' };
  for (const [text, want] of Object.entries(cases)) {
    assert.equal(targetLang(text), want, text);
    assert.equal(page(text), want, text);
  }
});
