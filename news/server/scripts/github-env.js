#!/usr/bin/env node
// GitHub Actions 用：把服务器（Azure 函数应用 dsh-news）的设置转成后面步骤的环境变量（写进 $GITHUB_ENV），日志里遮住密钥。
//
//   az functionapp config appsettings list -g dsh-news -n dsh-news -o json > settings.json
//   GEMINI_API_KEY=... node scripts/github-env.js settings.json [--push]
//
// AI 怎么配：
//   有 GEMINI_API_KEY（来自仓库 Secrets 的 NEWS_GEMINI_API_KEY）时，Gemini 是主 AI，服务器上设置的 AI（现在是 DeepSeek）当备用；
//   没有时只用服务器上设置的 AI。
//   Gemini 的模型用 GEMINI_MODEL（来自仓库 Variables 的 NEWS_GEMINI_MODEL），默认 gemini-3.8-flash。
// 服务器在 Azure 香港，Gemini 不对香港开放，所以 Gemini 只在 GitHub 上用。
// --push：也带上推送用的 VAPID 密钥（每天生成要推送，补录不推送）。
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const GEMINI_DEFAULTS = {
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  model: 'gemini-3.8-flash',
  // Gemini 3 以后的模型关不掉思考，调到“低”：够用，也快
  extraBody: '{"reasoning_effort":"low"}',
  jsonMode: 'json_object',
};

const AI_FIELDS = ['PROVIDER', 'MODEL', 'BASE_URL', 'API_KEY', 'AUTH_HEADER', 'JSON_MODE', 'MAX_TOKENS', 'EXTRA_BODY'];

/**
 * @param {Record<string, string>} settings 服务器的应用设置
 * @param {{push?: boolean, gemini?: {key?: string, model?: string, baseUrl?: string, extraBody?: string, jsonMode?: string}}} opts
 * @returns {{env: Record<string, string>, secrets: string[], summary: string}}
 */
export function githubEnv(settings, { push = false, gemini = {} } = {}) {
  const env = {};
  const secrets = [];
  const set = (name, value, secret = false) => {
    if (value === undefined || value === null || value === '') return;
    env[name] = String(value);
    if (secret) secrets.push(String(value));
  };

  set('AzureWebJobsStorage', settings.AzureWebJobsStorage, true);
  if (push) {
    set('VAPID_PUBLIC_KEY', settings.VAPID_PUBLIC_KEY);
    set('VAPID_PRIVATE_KEY', settings.VAPID_PRIVATE_KEY, true);
    set('VAPID_SUBJECT', settings.VAPID_SUBJECT);
  }

  const server = settings.AI_PROVIDER && settings.AI_PROVIDER !== 'none' ? settings.AI_MODEL || settings.AI_PROVIDER : null;
  const useGemini = Boolean(gemini.key);
  // 有 Gemini 时，服务器上设置的 AI 改当备用
  const prefix = useGemini ? 'AI_FALLBACK_' : 'AI_';
  for (const f of AI_FIELDS) set(`${prefix}${f}`, settings[`AI_${f}`], f === 'API_KEY');

  let summary;
  if (useGemini) {
    const model = gemini.model || GEMINI_DEFAULTS.model;
    set('AI_PROVIDER', 'openai');
    set('AI_BASE_URL', gemini.baseUrl || GEMINI_DEFAULTS.baseUrl);
    set('AI_MODEL', model);
    set('AI_API_KEY', gemini.key, true);
    set('AI_EXTRA_BODY', gemini.extraBody ?? GEMINI_DEFAULTS.extraBody);
    set('AI_JSON_MODE', gemini.jsonMode || GEMINI_DEFAULTS.jsonMode);
    summary = `AI：主 ${model}，备用 ${server ?? '（服务器上没有设置 AI，没有备用）'}`;
  } else {
    summary = `AI：${server ?? '没有'}（服务器上的设置；仓库 Secrets 里没有 NEWS_GEMINI_API_KEY，不用 Gemini）`;
  }
  return { env, secrets, summary };
}

const isMain = Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const [file] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (!file) {
    console.error('用法：node scripts/github-env.js <应用设置.json> [--push]');
    process.exit(2);
  }
  const list = JSON.parse(fs.readFileSync(file, 'utf8'));
  const settings = Object.fromEntries(list.map(({ name, value }) => [name, value]));
  const { env, secrets, summary } = githubEnv(settings, {
    push: process.argv.includes('--push'),
    gemini: {
      key: process.env.GEMINI_API_KEY,
      model: process.env.GEMINI_MODEL,
      baseUrl: process.env.GEMINI_BASE_URL,
      extraBody: process.env.GEMINI_EXTRA_BODY,
      jsonMode: process.env.GEMINI_JSON_MODE,
    },
  });
  for (const s of secrets) console.log(`::add-mask::${s}`);
  const out = process.env.GITHUB_ENV;
  if (!out) {
    console.error('没有 GITHUB_ENV：这个脚本只在 GitHub Actions 里用');
    process.exit(2);
  }
  for (const [name, value] of Object.entries(env)) {
    const end = `__END_${crypto.randomBytes(8).toString('hex')}__`;
    fs.appendFileSync(out, `${name}<<${end}\n${value}\n${end}\n`);
  }
  console.log(summary);
}
