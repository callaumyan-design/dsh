# AI 额度重置日历

网址：`/reset/`（在站点首页「我的小工具」里）。

记录 Codex（OpenAI）、Claude（Anthropic）、Antigravity（Google）**临时给所有人重置用量额度**的日子，并预测下一次。每 5 小时、每周固定刷新的那种不算。

## 能看到什么

一面挂历（浅色、深色跟随系统）：大号月份、这个月各家重置了几天、未来 7 天的概率、图例，下面是日历本体。手机上可以左右滑动翻月，键盘可以用 PageUp / PageDown。

- **涂色的格子**：那天有一家给所有人重置了额度，整格涂成这家的颜色（不写字，看图例）；几家同一天就斜着分开。只发给少数人的（比如只给 Business 团队）不涂。
- **虚线框**：官方预告了这天会重置，标 80%（见下面「官方预告」）。没有预告就不标，不在日历上猜单独某一天。
- **未来 7 天会重置**：月份下面一行，三家各自 7 天内至少重置一次的概率。
- **点一天**：下面列出这天每次重置的时间、原因、原帖；以后的日子列出“今天到这天之间会重置”的概率。

时间都按北京时间。每条记录的准确时间是从 X 帖子的编号算出来的（编号的高位就是发帖的毫秒时间），不依赖别人抄的日期。

## 预测怎么算

### 官方预告（Codex）

猜单独某一天基本没用：换了几种模型，单日最多只比“按平均频率猜”准 6%。但 Codex 的人常常提前几小时到一天说“明天下午 4 点前重置”。页面打开时直接读 [nextreset.org](https://nextreset.org/) 的公开数据（`/api/v1/events.json`，允许跨站读取），由 `lib.pendingAnnouncement` 推算是哪天：有明确时间就用，说 today 的按 5 小时后，说 tomorrow 的按 20 小时后；兑现了或过期 12 小时就撤掉。

把 2026-08-15 到 2027-01-01 逐小时重放：标过 27 次，22 次当天兑现（约 80%），25 次误差不超过一天；同期 30 次重置里 19 次事先有预告。推算规则是看着同一段历史定的，所以会偏乐观一点。Antigravity 大多直接重置、很少预告，Claude 没有预告，这两家只有下面的 7 天概率。

### 未来几天的概率

每天的概率先这样算，再合成“几天内至少一次”（`lib.chanceWithin`）。某天的概率 = 1 − exp(−λ × 星期系数 × 特殊日子系数)：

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

试过但没有用上的：“刚重置完一两天内更容易再来一次”的间隔系数（回测没变准）。结论是能预测“这段时间多不多”，猜不准具体哪一天，所以页面只显示几天内的累计概率。7 天概率说多少基本就是多少：Codex 说 83% 的时候实际 84%，说 28% 的时候实际 27%。特殊日子的倍数是看过历史后定的，回测对它偏乐观。

## 自动更新

`.github/workflows/reset-update.yml` 每 3 小时跑一次 `scripts/update.mjs`，不用 AI，也不需要密钥：

1. 抓 [costgoat.com](https://costgoat.com/resets/codex) 和 [whenaireset.com](https://whenaireset.com/openai) 上三家的页面。这两个站给每条记录都标好了类别（重置 / 补发 / 规则调整）、时间和原帖；
2. 往前看 90 天，同一家 12 小时内的算同一次，日历里没有的就追加到 `site/resets.json`：两个站都有的记 `confirmed`，只有一个站有的记 `reported`。只有 whenaireset 标的 BANKED 不收（历史上三次都是补充说明或只给候补名单）；
3. 把 `checked` 改成今天，页面底部显示“最后检查”。超过 3 天没更新，页面会直接提示；
4. 新数据先过 `lib.validate` 和 `npm test`，不通过就整个放弃；有变化才提交到 main 并触发 `reset.yml` 重新发布。

某一家在两个站上都读不到（关站、改版），这次运行会失败变红，不会当成“没有新的重置”。

自动收录的说明文字比较笼统（“节日”“见原帖”），可以直接改 `resets.json`。收错了：从 `resets.json` 删掉，再把原帖链接写进 `scripts/ignore.json`（`{"链接": "为什么不收"}`），不然下次又会收进来。

本地试跑：`node scripts/update.mjs --dry-run` 只列出会新收哪些，不改文件。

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
- `scripts/update.mjs`、`scripts/sources.mjs`：自动更新（抓追踪站、写数据）
- `scripts/ignore.json`：自动更新不要收的原帖
- `test/`：`npm test` 运行

本地预览：`npm run preview`，然后打开 <http://localhost:8080/>（页面用了 ES 模块，直接双击打不开）。
