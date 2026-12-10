#!/usr/bin/env node
// 自动更新重置记录（GitHub Actions 每天跑两次，见 .github/workflows/reset-update.yml）：
//   1. 抓几个第三方追踪站的页面（sources.mjs），挑出最近 21 天里、还没收录也没判断过的 X 帖子；
//   2. 把帖子附近的文字和已有的记录交给 Claude，判断是不是一次新的“给所有人重置额度”；
//   3. 是的话写进 site/resets.json；判断过的帖子都记进 data/seen.json，以后不再重复问。
// 写进去之前用 lib.validate 检查一遍，有问题就整个放弃，不会写坏数据。
//
// 用法（在 reset/ 目录）：
//   node scripts/update.mjs              需要 ANTHROPIC_API_KEY；没有就只列出候选，不改文件
//   node scripts/update.mjs --dry-run    只列出候选
//   node scripts/update.mjs --lookback 45   往前看多少天（默认 21）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Anthropic from '@anthropic-ai/sdk';
import * as lib from '../site/lib.js';
import { SOURCES, findCandidates, statusId } from './sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'site/resets.json');
const SEEN = path.join(ROOT, 'data/seen.json');
const MODEL = 'claude-opus-5-5';
const BATCH = 25;

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const LOOKBACK = Number(args[args.indexOf('--lookback') + 1]) || 21;

const readJson = (f, fallback) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : fallback);
const writeJson = (f, v) => fs.writeFileSync(f, `${JSON.stringify(v, null, 1)}\n`);
const bj = (ms) => `${lib.formatBJ(ms)} 北京时间`;

function output(name, value) {
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}
function summary(md) {
  console.log(md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
}

async function fetchPages() {
  const results = await Promise.allSettled(SOURCES.map(async (s) => {
    const res = await fetch(s.url, {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; ai-reset-calendar/1.0)', accept: 'text/html' },
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { name: s.name, html: await res.text() };
  }));
  const pages = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') pages.push(r.value);
    else console.warn(`⚠ ${SOURCES[i].name} 抓取失败：${r.reason?.message ?? r.reason}`);
  });
  return pages;
}

// ---- 让 Claude 判断 ----

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'verdict', 'provider', 'partial', 'scope', 'reason', 'until'],
        properties: {
          id: { type: 'string', description: '帖子编号，原样照抄' },
          verdict: {
            type: 'string',
            enum: ['reset', 'voucher', 'duplicate', 'not_reset'],
            description: 'reset：这条帖子宣布已经（或正在）给用户重置了用量额度；voucher：给用户发了一次以后自己领/自己点的重置（banked reset、免费重置按钮等）；duplicate：是已有记录或本批另一条候选说的同一次重置；not_reset：其他（预告、规则调整、额度上调、闲聊、不确定）',
          },
          provider: { type: 'string', enum: ['codex', 'claude', 'antigravity', 'other'], description: 'codex：OpenAI 的 Codex / ChatGPT；claude：Anthropic 的 Claude / Claude Code；antigravity：Google 的 Antigravity / Gemini' },
          partial: { type: 'boolean', description: '只发给一小部分人（某个付费档、受影响的少数用户、候补名单等）时为 true；所有付费用户或所有用户为 false' },
          scope: { type: 'string', description: '中文，发给谁、重置哪些额度，简短' },
          reason: { type: 'string', description: '中文一句话原因；没说就写“未说明”' },
          until: { type: 'string', description: 'voucher 的领取截止时间（ISO 8601，带时区）；没有或不是 voucher 时写空字符串' },
        },
      },
    },
  },
};

const SYSTEM = `你在维护一个“AI 额度重置日历”，记录 OpenAI Codex、Anthropic Claude、Google Antigravity 临时给用户把用量额度清零重置的日子。
每 5 小时、每周固定的自动刷新不算；调高额度上限、改计费规则、预告“明天会重置”都不算重置（预告不算，等到说“已经重置/重置完成”的那条才算）。
发了一次让用户自己选时间用的重置（banked reset、Reset for free 按钮）算 voucher。

你会拿到一批候选帖子：帖子编号、作者、发帖时间、在哪些追踪站上出现、追踪站上它附近的文字，以及这前后几天已经收录的记录。
追踪站的文字可能夹着导航、别的帖子的内容，只根据和【这条帖子】直接相关的部分判断。
同一次重置常有好几条帖子（宣布、完成、补充说明），整个日历一次重置只记一条：如果已有记录已经是这次重置，标 duplicate；
本批候选里有几条说的是同一次、且已有记录里没有，只把最能说明“已经重置”的那一条标 reset 或 voucher，其余标 duplicate。
拿不准就标 not_reset。每条候选都要给出结果，id 原样照抄。scope、reason 用简短的中文。`;

function describe(c, events) {
  const near = events.filter((e) => Math.abs(e.time - c.time) <= 3 * 86400000);
  return [
    `### 候选 ${c.id}`,
    `作者：@${c.handle}　发帖时间：${bj(c.time)}（UTC ${new Date(c.time).toISOString().slice(0, 16)}）`,
    `出现在：${c.sources.join('、')}`,
    near.length
      ? `前后三天已收录的记录：\n${near.map((e) => `- ${e.provider}｜${bj(e.time)}｜${e.kind}｜${e.reason}｜${e.source}`).join('\n')}`
      : '前后三天没有已收录的记录。',
    `追踪站上的文字：\n${c.snippets.map((s) => `> ${s}`).join('\n') || '（没有取到附近的文字）'}`,
  ].join('\n');
}

async function judge(client, batch, events) {
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    // 安全分类器偶尔会误拒；拒绝时由服务端自动换推荐的备用模型重试。
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: batch.map((c) => describe(c, events)).join('\n\n') }],
  });
  if (response.stop_reason === 'refusal') throw new Error(`Claude 拒绝了这次判断（${response.stop_details?.category ?? '未知原因'}）`);
  if (response.stop_reason === 'max_tokens') throw new Error('判断结果被 max_tokens 截断');
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return JSON.parse(text).items;
}

// ---- 主流程 ----

async function main() {
  const data = readJson(DATA);
  const seen = readJson(SEEN, { note: '自动更新判断过的 X 帖子：编号 → 结果。这里有的不会再问 AI；想重新判断某条就删掉它。', ids: {} });
  const known = new Set([...data.events.map((e) => statusId(e.source)).filter(Boolean), ...Object.keys(seen.ids)]);

  const pages = await fetchPages();
  if (!pages.length) throw new Error('所有追踪站都抓取失败');
  console.log(`抓到 ${pages.length}/${SOURCES.length} 个追踪站`);

  const candidates = findCandidates(pages, known, Date.now(), LOOKBACK);
  console.log(`最近 ${LOOKBACK} 天里有 ${candidates.length} 条没判断过的帖子`);
  for (const c of candidates) console.log(`  ${bj(c.time)} @${c.handle} ${c.id}（${c.sources.length} 个追踪站）`);
  output('added', 0);
  if (!candidates.length) return;
  if (DRY || (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN)) {
    if (DRY) console.warn('（--dry-run：不判断、不改文件）');
    else {
      // 在 Actions 页面上显示成黄色警告，方便发现
      console.log('::warning::没有设置 ANTHROPIC_API_KEY：找到了候选帖子，但没法判断，这次没有更新数据');
      summary(`⚠ 没有设置 ANTHROPIC_API_KEY，${candidates.length} 条候选帖子没有判断。到仓库 Settings → Secrets and variables → Actions 里加上它。`);
    }
    return;
  }

  const client = new Anthropic();
  const ids = new Set(data.providers.map((p) => p.id));
  const added = [];
  for (let i = 0; i < candidates.length; i += BATCH) {
    const batch = candidates.slice(i, i + BATCH);
    const events = data.events.map((e) => ({ ...e, time: lib.eventTime(e) }));
    const verdicts = new Map((await judge(client, batch, events)).map((v) => [v.id, v]));
    for (const c of batch) {
      const v = verdicts.get(c.id);
      if (!v) {
        console.warn(`⚠ ${c.id} 没有拿到判断结果，下次再试`);
        continue;
      }
      seen.ids[c.id] = `${v.verdict}${v.provider !== 'other' ? ` ${v.provider}` : ''}`;
      if (!['reset', 'voucher'].includes(v.verdict) || !ids.has(v.provider)) continue;
      const event = {
        provider: v.provider,
        kind: v.verdict,
        scope: v.scope || '未说明',
        reason: v.reason || '未说明',
        source: c.url,
        confidence: c.sources.length >= 2 ? 'confirmed' : 'reported',
      };
      if (v.partial) event.partial = true;
      if (v.verdict === 'voucher' && v.until && Number.isFinite(Date.parse(v.until))) event.until = v.until;
      data.events.push(event);
      added.push({ ...event, time: c.time });
    }
  }

  if (added.length) {
    data.updated = lib.fromDay(lib.todayBJ());
  }
  const errors = lib.validate(data);
  if (errors.length) throw new Error(`新数据没通过检查，放弃这次更新：\n${errors.join('\n')}`);
  writeJson(DATA, data);
  fs.mkdirSync(path.dirname(SEEN), { recursive: true });
  writeJson(SEEN, seen);

  output('added', added.length);
  summary(added.length
    ? `新收录 ${added.length} 次重置：\n${added.map((e) => `- ${e.provider} ${bj(e.time)} ${e.kind}：${e.reason}（${e.source}）`).join('\n')}`
    : `判断了 ${candidates.length} 条帖子，没有新的重置。`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
