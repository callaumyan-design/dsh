// 每天的新一期由 GitHub Actions 的“晨读（每天生成）”在北京时间 06:47 生成（主 AI 是 Gemini，而服务器在 Azure 香港，用不了 Gemini）。
// 这里是保底：北京时间 07:30（UTC 23:30）检查每个版块，今天还没有的就用服务器上设置的 AI 生成并推送。
// 也可以通过 POST /api/jobs/run-edition 手动触发（不管今天有没有，都重新生成）。
// 定时和手动都只往队列里放任务（每个版块一条），由队列触发的函数去跑：
// 每个版块各有自己的 10 分钟时限，互不拖累；HTTP 请求也不用等（有 230 秒上限）。
import { app, output } from '@azure/functions';
import { runDaily } from '../lib/runtime.js';
import { CHANNELS } from '../lib/sources/config.js';

const runQueue = output.storageQueue({ queueName: 'run-edition', connection: 'AzureWebJobsStorage' });
const jobs = (channels, trigger) => channels.map((channel) => ({ channel, trigger, requestedAt: new Date().toISOString() }));

app.timer('daily', {
  schedule: '0 30 23 * * *',
  extraOutputs: [runQueue],
  handler: (timer, context) => {
    context.extraOutputs.set(runQueue, jobs(CHANNELS, 'timer'));
  },
});

app.storageQueue('dailyFromQueue', {
  queueName: 'run-edition',
  connection: 'AzureWebJobsStorage',
  handler: async (msg, context) => {
    const job = msg && typeof msg === 'object' ? msg : {};
    const channel = CHANNELS.includes(job.channel) ? job.channel : 'tech';
    const onlyIfMissing = job.trigger === 'timer';
    const summary = await runDaily({ channel, onlyIfMissing, log: { error: (m) => context.error(m), warn: (m) => context.warn(m) } });
    if (summary.skipped) context.log(`[timer] ${channel} ${summary.date} 已经有了，不用补`);
    else context.log(`[${job.trigger ?? 'manual'}] 已生成 ${channel} ${summary.date}：${JSON.stringify(summary)}`);
  },
});

// 手动触发：POST /api/jobs/run-edition?code=<函数密钥>[&channel=tech|world]，不写 channel 就两个版块都生成。
// 密钥在 Azure 门户 → 函数应用 → 应用密钥 里，或用
//   az functionapp keys list -g dsh-news -n dsh-news --query functionKeys.default -o tsv
// 注意：路由不能以 admin/ 开头，那是 Functions 自己的管理接口
app.http('runEdition', {
  route: 'jobs/run-edition',
  methods: ['POST'],
  authLevel: 'function',
  extraOutputs: [runQueue],
  handler: async (request, context) => {
    const asked = request.query.get('channel');
    const channels = asked && asked !== 'all' ? CHANNELS.filter((c) => c === asked) : CHANNELS;
    if (!channels.length) return { status: 400, jsonBody: { error: `不认识的版块：${asked}` } };
    context.extraOutputs.set(runQueue, jobs(channels, 'manual'));
    return { status: 202, jsonBody: { ok: true, channels, message: '已开始生成，几分钟后刷新查看' } };
  },
});
