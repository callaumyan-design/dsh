# AI 额度重置日历

网址：`/reset/`（在站点首页「我的小工具」里）。

记录 Codex（OpenAI）、Claude（Anthropic）、Antigravity（Google）**临时给所有人重置用量额度**的日子，并预测下一次。每 5 小时、每周固定刷新的那种不算。

## 能看到什么

一面挂历（浅色、深色跟随系统）：大号月份、这个月各家重置了几天、图例，下面是日历本体。手机上可以左右滑动翻月，键盘可以用 PageUp / PageDown。

- **涂色的格子**：那天有一家给所有人重置了额度，整格涂成这家的颜色（不写字，看图例）；几家同一天就斜着分开。只发给少数人的（比如只给 Business 团队）不涂。
- **虚线框**：预测某家那天重置的概率到 30% 以上才标出来（`app.js` 里的 `SHOW_P`）。各家哪天重置很随机，单日概率很少更高，目前只有圣诞前后会出现。
- **点一天**：下面列出这天每次重置的时间、原因、原帖；今天和以后的日子还会列出三家各自的概率。

时间都按北京时间。每条记录的准确时间是从 X 帖子的编号算出来的（编号的高位就是发帖的毫秒时间），不依赖别人抄的日期。

## 预测怎么算

某天的概率 = 1 − exp(−λ × 星期系数 × 特殊日子系数)：

| 部分 | 做法 |
| --- | --- |
| λ（最近的频率） | 历次重置按时间远近加权，半衰期 30 天；加一个“15 天见过 1 次”的先验，样本少时不乱跳 |
| 星期系数 | 这家历史上在星期几宣布得多；平滑得很重，影响很小 |
| 特殊日子 | 产品周年 ×3、感恩节 ×2、圣诞 ×2.5、元旦 ×1.5，写在 `resets.json` 的 `occasions` 里 |

参数是用回测挑的：假装站在过去的每一天，只用以前的数据预测“接下来 7 天会不会有重置”，和实际对照，再和“按平均频率猜”比 Brier 分数。截至 2026-12-10：

| 厂商 | 实际有重置的 7 天比例 | 模型平均给的概率 | 比平均频率准多少 |
| --- | --- | --- | --- |
| Codex | 62% | 53% | 20% |
| Claude | 35% | 37% | 1% |
| Antigravity | 43% | 41% | 9% |

试过但没有用上的：“刚重置完一两天内更容易再来一次”的间隔系数（回测没变准）。结论是能预测“这段时间多不多”，猜不准具体哪一天。特殊日子的倍数是看过历史后定的，回测对它偏乐观。

## 自动更新

`.github/workflows/reset-update.yml` 每天北京时间 09:23 和 21:23 跑一次 `scripts/update.mjs`：

1. 抓下面「数据来源」里那几个追踪站的页面，挑出最近 21 天里还没收录、也没判断过的 X 帖子；
2. 把帖子附近的文字、前后三天已有的记录交给 Claude 判断：是不是一次新的重置、哪一家、发给谁、为什么；
3. 是的话追加到 `site/resets.json`，两家以上追踪站都有的记 `confirmed`，否则记 `reported`；
4. 判断过的帖子（不管结果）都记进 `data/seen.json`，以后不再问。觉得判断错了：在 `resets.json` 里删掉那条（或手动补上），想让 AI 重判就把编号从 `seen.json` 删掉；
5. 新数据先过 `lib.validate` 和 `npm test`，不通过就整个放弃，不会写坏；有新记录才提交到 main 并触发 `reset.yml` 重新发布。

需要仓库 Secrets 里的 `ANTHROPIC_API_KEY`（和热榜周刊共用）。在 Actions 页面可以手动运行，能填往前看多少天。本地试跑：`node scripts/update.mjs --dry-run` 只列出候选，不调 AI、不改文件。

页面放在别处（比如 callaum.com 的副本）时，会先去 `https://callaumyan-design.github.io/dsh/reset/resets.json` 取最新数据，取不到才用自带的那份，所以副本不用跟着重新发布。

## 手动加一条记录

编辑 `site/resets.json` 的 `events`，加一个对象：

```json
{
  "provider": "codex",
  "kind": "reset",
  "scope": "所有付费用户",
  "reason": "一句话原因",
  "source": "https://x.com/thsottiaux/status/2129999999999999999",
  "confidence": "confirmed"
}
```

| 字段 | 说明 |
| --- | --- |
| `provider` | `codex` / `claude` / `antigravity`（`providers` 里的 id） |
| `kind` | `reset` 直接重置；`voucher` 发了一次用户自己领的重置（banked reset、“Reset for free” 按钮之类） |
| `source` | 原帖链接。是 X 帖子时，时间自动从编号算；不是 X 的链接要另写 `at`（ISO 时间，如 `2026-12-12T09:00:00-08:00`） |
| `until` | 可选，只用于 `voucher`：领取截止时间（ISO） |
| `partial` | 可选，`true` 表示只发给一小部分人（比如只给 Business 团队），不计入预测 |
| `confidence` | `confirmed` 有两家以上追踪站或官方确认；`reported` 只有一家记录 |

同一天宣布两次（先预告、后“已生效”）只记一条，或者记两条也行，模型按天去重。改完运行 `npm test` 检查格式，推到 main 后自动发布。`updated` 字段改成当天日期。

要加一家（比如 Grok），在 `providers` 里加一项：`id`、`name`、`company`、`color`、`since`（从哪天开始有完整记录）、`who`、`note`。

## 数据来源

2026-12-10 整理自几个第三方追踪站，互相对照后保留有原帖的记录：
[nextreset.org](https://nextreset.org/)、[codexresets.net](https://codexresets.net/)、[opentherank.com](https://opentherank.com/codex-reset/)、[claude-resets.com](https://claude-resets.com/)、[costgoat.com](https://costgoat.com/resets/claude)、[gemini-resets.com](https://gemini-resets.com/)、[whenaireset.com](https://whenaireset.com/)。

取舍：
- 只出现在某个追踪站日历上、找不到原帖的不收。
- Claude 2026 年 4 月以前没有可靠记录，所以从 2026-04 开始算。
- 一个人账号发的、只给候补名单用户的（2026-11-13 Claude Duet）不收。

## 文件

- `site/index.html`、`site/style.css`：页面
- `site/app.js`：读数据、画日历
- `site/lib.js`：时间换算、预测模型、回测（纯函数，有测试）
- `site/resets.json`：数据
- `scripts/update.mjs`、`scripts/sources.mjs`：自动更新（抓追踪站、问 Claude、写数据）
- `data/seen.json`：自动更新判断过的帖子
- `test/`：`npm test` 运行

本地预览：`npm run preview`，然后打开 <http://localhost:8080/>（页面用了 ES 模块，直接双击打不开）。
