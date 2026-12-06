import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runDaily } from '../src/lib/runtime.js';
import { githubEnv } from '../scripts/github-env.js';

test('保底生成：今天这一期已经有了就跳过', async () => {
  const now = new Date('2026-11-20T23:30:00Z'); // 北京时间 11 月 21 日 07:30
  const asked = [];
  const store = {
    async getEdition(date, channel) {
      asked.push([date, channel]);
      return channel === 'world' ? { date } : null;
    },
  };
  assert.deepEqual(await runDaily({ channel: 'world', store, env: {}, now, onlyIfMissing: true }), { channel: 'world', date: '2026-11-21', skipped: true });
  assert.deepEqual(asked, [['2026-11-21', 'world']]);
});

test('GitHub 上的设置：有 Gemini 密钥时 Gemini 为主、服务器上的 AI 备用', () => {
  const settings = {
    AzureWebJobsStorage: 'conn',
    VAPID_PUBLIC_KEY: 'pub',
    VAPID_PRIVATE_KEY: 'priv',
    AI_PROVIDER: 'openai',
    AI_BASE_URL: 'https://api.deepseek.com/v1',
    AI_MODEL: 'deepseek-flash',
    AI_API_KEY: 'ds-key',
    AI_MAX_TOKENS: '',
    AI_EXTRA_BODY: '{"thinking":{"type":"disabled"}}',
    OTHER: 'x',
  };
  const { env, secrets, summary } = githubEnv(settings, { push: true, gemini: { key: 'g-key' } });
  assert.deepEqual(env, {
    AzureWebJobsStorage: 'conn',
    VAPID_PUBLIC_KEY: 'pub',
    VAPID_PRIVATE_KEY: 'priv',
    AI_FALLBACK_PROVIDER: 'openai',
    AI_FALLBACK_MODEL: 'deepseek-flash',
    AI_FALLBACK_BASE_URL: 'https://api.deepseek.com/v1',
    AI_FALLBACK_API_KEY: 'ds-key',
    AI_FALLBACK_EXTRA_BODY: '{"thinking":{"type":"disabled"}}',
    AI_PROVIDER: 'openai',
    AI_BASE_URL: 'https://generativelanguage.googleapis.com/v1beta/openai',
    AI_MODEL: 'gemini-3.8-flash',
    AI_API_KEY: 'g-key',
    AI_EXTRA_BODY: '{"reasoning_effort":"low"}',
    AI_JSON_MODE: 'json_object',
  });
  assert.deepEqual(secrets.sort(), ['conn', 'ds-key', 'g-key', 'priv']);
  assert.match(summary, /主 gemini-3\.8-flash，备用 deepseek-flash/);

  // 换模型；补录不要推送密钥
  const custom = githubEnv(settings, { gemini: { key: 'g-key', model: 'gemini-3.5-flash-lite' } });
  assert.equal(custom.env.AI_MODEL, 'gemini-3.5-flash-lite');
  assert.equal(custom.env.VAPID_PRIVATE_KEY, undefined);

  // 没有 Gemini 密钥：只用服务器上的 AI
  const plain = githubEnv(settings, {});
  assert.equal(plain.env.AI_MODEL, 'deepseek-flash');
  assert.equal(plain.env.AI_API_KEY, 'ds-key');
  assert.equal(plain.env.AI_FALLBACK_PROVIDER, undefined);
  assert.match(plain.summary, /不用 Gemini/);
});
