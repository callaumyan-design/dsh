// “每日信息差”：从当天全部资料里（不只是入选的 30 件大事）找出大多数人不知道、想不到或容易错过，
// 但知道了有用的信息。小新闻里往往藏着信息差，所以输入的是所有候选报道、新品和 GitHub 仓库。
// 每条都必须注明出自哪几条资料（refs），没有出处的一律丢掉，避免 AI 凭空编造。
import { createHash } from 'node:crypto';
import { UNTRUSTED, safe } from './prompt-utils.js';

export const INSIGHT_KINDS = ['机会', '工具', '政策', '影响', '避坑', '冷知识'];
export const WORLD_INSIGHT_KINDS = ['政策', '影响', '数据', '背景', '避坑', '冷知识'];
const KINDS_BY_CHANNEL = { tech: INSIGHT_KINDS, world: WORLD_INSIGHT_KINDS };
export const MAX_INSIGHTS = 8;
const MAX_NEWS = 200; // 输入的新闻条数上限，控制提示词长度
const SUMMARY_CHARS = 200; // 比选题时给得长一点：“免费”“降价”这类关键信息常在简介后半段

const schemaFor = (kinds) => ({
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'detail', 'audience', 'kind', 'refs'],
        properties: {
          title: { type: 'string', description: '一句话说清这条信息差' },
          detail: { type: 'string', description: '事实、为什么容易被错过、怎么用或注意什么' },
          audience: { type: 'string', description: '谁最该知道' },
          kind: { type: 'string', enum: kinds },
          refs: { type: 'array', items: { type: 'integer' }, description: '支撑这条信息差的资料编号' },
        },
      },
    },
  },
});

const TECH_SYSTEM = `你是中文科技新闻 App「科技晨读」的“每日信息差”栏目编辑。
信息差，指大多数人不知道、想不到或容易错过，但知道了会有用、会改变判断的信息。

从下面过去一天的资料里，找出今天最值得知道的信息差，通常 4 到 ${MAX_INSIGHTS} 条。好的信息差一般属于这几类（kind）：
- 机会：免费开放、降价、新增免费额度、学生或开发者优惠、国内可以用了、限时活动等，读者现在就能用上的
- 工具：小众但好用的产品或开源项目，或者大产品里少有人知道的新功能、隐藏功能
- 政策：刚生效或即将生效、会影响普通用户或开发者的规定和规则变化
- 影响：一条新闻背后不显眼的连带后果，比如对某类用户、价格、使用方式或某个行业的影响
- 避坑：安全漏洞、隐私风险、涨价、停服、功能下线、限制收紧等需要提前知道的事
- 冷知识：有意思但少有人注意到的事实或数据

要求：
- 只用资料里有的事实。每条都要在 refs 里写上支撑它的资料编号。资料没提到的数字、日期、价格、地区一律不写，拿不准的不写。
- 不要把今天的头条原样再讲一遍（大家都会看到），除非讲的是它背后少有人注意的那一面。
- 不写投资建议、炒股、“躺赚”一类的说法，不传播未经证实的传闻和爆料。
- title：一句话说清这条信息差，不超过 30 个字，只看标题也能有收获。
- detail：2 到 3 句。先说事实，再说为什么多数人会错过或它意味着什么，最后说读者可以怎么用或要注意什么。
- audience：一句话，谁最该知道（比如“用 iPhone 的学生”“做独立开发的人”）。
- 用简体中文，语气平实，产品名、公司名、技术名词保留通用写法；除这些专有名词外，不要夹杂英文单词。
- 资料里确实没有够格的就少写，宁缺毋滥。

${UNTRUSTED}`;

const WORLD_SYSTEM = `你是中文新闻 App「晨读」世界版块的“每日信息差”栏目编辑。
信息差，指大多数人没注意到、但会影响普通人的生活、工作、钱包或判断的信息。

从下面过去一天的资料里，找出今天最值得知道的信息差，通常 4 到 ${MAX_INSIGHTS} 条。好的信息差一般属于这几类（kind）：
- 政策：签证、出入境、税收、补贴、社保、监管等对普通人有直接影响的变化，尤其是刚生效或即将生效的
- 影响：一件大事背后不显眼的连带后果，比如对物价、汇率、就业、供应链、留学、出行的影响
- 数据：被大多数报道略过、但很能说明问题的数字和指标
- 背景：一件事为什么会发生、和以前有什么不同，帮读者看懂来龙去脉
- 避坑：需要提前知道的风险，比如出行警告、诈骗手法、制裁带来的限制、政策截止日期
- 冷知识：有意思但少有人注意到的事实

要求：
- 只用资料里有的事实。每条都要在 refs 里写上支撑它的资料编号。资料没提到的数字、日期、地区一律不写，拿不准的不写。
- 不要把今天的头条原样再讲一遍（大家都会看到），除非讲的是它背后少有人注意的那一面。
- 不写投资建议，不预测涨跌，不推荐买卖任何资产；不传播未经证实的传闻和爆料。
- 保持中立：涉及各国政府、政党和冲突各方时，只陈述事实，说法注明是谁说的，不评判立场。
- title：一句话说清这条信息差，不超过 30 个字，只看标题也能有收获。
- detail：2 到 3 句。先说事实，再说为什么多数人会错过或它意味着什么，最后说和读者有什么关系、要注意什么。
- audience：一句话，谁最该知道（比如“在海外留学的人”“有外币资产的家庭”“经常出国的人”）。
- 用简体中文，语气平实；人名、地名、机构名用中文通行译名。英文资料要译成中文，标题和说明里不要夹杂英文单词。
- 资料里确实没有够格的就少写，宁缺毋滥。

${UNTRUSTED}`;

const SYSTEM_BY_CHANNEL = { tech: TECH_SYSTEM, world: WORLD_SYSTEM };

/**
 * @param {import('./ai/index.js').Provider} ai
 * @param {{channel?: 'tech'|'world', news: object[], products?: object[], github?: object[], headlines?: string[]}} input
 *   headlines 是今天头条的标题，告诉 AI 哪些是“大家都会看到的”
 * @returns {Promise<{id: string, title: string, detail: string|null, audience: string|null, kind: string|null, sources: object[]}[]>}
 */
export async function findInsights(ai, { channel = 'tech', news, products = [], github = [], headlines = [] }) {
  const kinds = KINDS_BY_CHANNEL[channel];
  const pool = [
    ...news.slice(0, MAX_NEWS).map((it) => ({ it, kind: '新闻' })),
    ...products.map((it) => ({ it, kind: '新品' })),
    ...github.map((it) => ({ it, kind: 'GitHub 仓库' })),
  ];
  if (!pool.length) return [];

  const list = pool
    .map(({ it, kind }, i) => `<item n="${i}" kind="${kind}" source="${safe(it.sourceName)}">${safe(it.title)}${it.summary ? ` —— ${safe(it.summary.slice(0, SUMMARY_CHARS))}` : ''}</item>`)
    .join('\n');
  const top = headlines.length ? `今天的头条（大家都会看到）：\n${headlines.map((h) => `- ${safe(h)}`).join('\n')}\n\n` : '';
  const out = await ai.generateJson({ system: SYSTEM_BY_CHANNEL[channel], prompt: `${top}过去一天的 ${pool.length} 条资料：\n${list}`, schema: schemaFor(kinds) });

  const result = [];
  const seen = new Set();
  for (const x of out.items ?? []) {
    const title = String(x.title ?? '').trim();
    const refs = [...new Set(Array.isArray(x.refs) ? x.refs : [])].filter((n) => Number.isInteger(n) && n >= 0 && n < pool.length);
    if (!title || !refs.length) continue; // 没有出处的不要
    const sources = refs.map((n) => pool[n].it).map((m) => ({ name: m.sourceName, url: m.url, title: m.title, lang: m.lang }));
    const id = `in-${createHash('sha1').update(`${title}|${sources[0].url}`).digest('base64url').slice(0, 10)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      title,
      detail: String(x.detail ?? '').trim() || null,
      audience: String(x.audience ?? '').trim() || null,
      kind: kinds.includes(x.kind) ? x.kind : null,
      sources,
    });
    if (result.length >= MAX_INSIGHTS) break;
  }
  return result;
}
