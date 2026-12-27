# 提示词精选

网址：`/prompts/`（在站点首页「我的小工具」里）。从开源项目和提示词社区里挑出来的 AI 提示词，**每条都写明为什么值得用、怎么用**，填好空一键复制。

## 能做什么

- **精选**：71 条，逐条通读过原文，说不出“为什么值得用”的不收
- **实测有效**：有人拿原提示词换模型重跑过，能复现的视频提示词
- **近期热门**：近 90 天在 X 上互动最多的视频提示词
- **我的**：收藏，或者把在小红书、抖音、公众号看到的自己贴进来。只存在浏览器里，换设备时用“复制备份 / 导入备份”
- **填空再复制**：要填的地方都有中文说明；英文提示词会在开头加一句“请全程用中文回答”，可以取消

## 精选怎么挑的

第一版收了 633 条，按点赞、票数、复制次数排，结果质量一般：热门不等于好用，很多是“扮演某某”加两句话，图片视频里又有大量同质的人物写真。现在改成先读再收。

**收**：说清了步骤、判断标准或输出格式；能避开 AI 的某个常见毛病；换个主题就能用。

**不收**：夹带广告的、残留别人品牌名或写死某个项目的、离开原项目的其他文件就用不了的、看病和心理治疗的、教人绕过 AI 检测的、让 AI 编造经历的，以及成人内容、越狱、换脸、灰产。

**要知道的**：名单和理由由 AI 通读后写成，是主观判断，**没有逐条实测**。页面上也这么写。

**正文是定死的**：精选用的是读过的那一版。来源后来改了，更新脚本只提醒，不自动换。这样“读过”才是真的，也避免有人在上游塞进有害内容。

## 数据从哪来

| 来源 | 许可证 | 用在哪 |
| --- | --- | --- |
| [mattpocock/skills](https://github.com/mattpocock/skills)、[Superpowers](https://github.com/obra/superpowers)、[pm-skills](https://github.com/phuryn/pm-skills)、[Fabric](https://github.com/danielmiessler/Fabric)、[Humanizer-zh](https://github.com/op7418/Humanizer-zh) | MIT | 精选 |
| [yao-open-prompts](https://github.com/yaojingang/yao-open-prompts) | CC BY 4.0 | 精选 |
| [AiShort](https://github.com/rockbenben/ChatGPT-Shortcut) | MIT | 精选，显示累计复制次数 |
| [prompts.chat](https://github.com/f/prompts.chat) | CC0（提示词） | 精选，显示票数 |
| [awesome-gpt-image-2](https://github.com/freestylefly/awesome-gpt-image-2) | MIT | 精选 |
| [nanobanana-trending-prompts](https://github.com/jau123/nanobanana-trending-prompts)（MeiGen.ai） | CC BY 4.0 | 精选，显示 X 点赞；停在 2026 年 4 月，有新数据时会进“近期热门” |
| [awesome-seedance](https://github.com/LearnPrompt/awesome-seedance)（goodcase.ai） | MIT | 精选、实测有效、近期热门 |

对原文的改动：去掉文件头和延伸阅读链接、变量换成可以填的空、去掉对项目内其他文件的引用。每条改了什么写在 `data/picks.json` 的 `edit` 和 `lib/library.mjs` 里。版权声明在 `site/licenses.txt`。

“出自 X 万星项目”说的是整个项目受欢迎，不代表这一条被单独验证过。星标数是 2026-12-27 查的，不自动更新。

**“实测有效”是什么意思**：goodcase.ai 拿原提示词换一个模型重新生成，再打分判定“能复现 / 效果变差 / 失败”。多数只跑过一次，而且只有视频和图片类有。文字类提示词没有找到公开的实测数据。

**自动部分怎么挑**：“实测有效”和“近期热门”各最多 30 条，同一作者最多 3 条，人物写真类最多 6 条，太短的和带推广链接的不要（`lib/select.mjs`）。

## 覆盖不到的

- **小红书、抖音、公众号**：没有公开接口，平台也不允许抓取。看到好的用“添加提示词”自己存。
- **X**：官方接口收费，所以用的是别人整理好的开源数据。
- **Reddit**：拒绝未登录的程序访问（403），需要申请官方接口。

## 相关项目

想自己找更多，这些值得看：[prompts.chat](https://prompts.chat)（最大的开源提示词社区，英文为主）、[AiShort](https://www.aishort.top/)（中文，有复制次数）、[MeiGen](https://www.meigen.ai) 和 [goodcase.ai](https://goodcase.ai)（图片、视频案例）、[PromptHub](https://github.com/legeling/PromptHub) 和 [AI Gist](https://github.com/yarin-zhang/AI-Gist)（管理自己的提示词）。

## 更新

`.github/workflows/prompts-update.yml` 每周一 08:47（北京时间）更新“实测有效”“近期热门”和精选的票数、复制次数，检查、提交、发布，也可以在 Actions 里手动运行。不需要 API key，没有费用。某个来源取不到，或者条数突然少了一半，就沿用它上次的数据。

**改精选名单**：编辑 `data/picks.json`，顺序就是页面顺序，然后 `npm run update`、`npm test`。

```jsonc
{
  "id": "gh-red-team",              // 开源项目用 gh- 开头，自己起；其他来源用网址里 # 后面的部分
  "from": "phuryn/pm-skills/…/SKILL.md", // 只有开源项目要写：仓库 + 文件路径
  "cat": "工作",
  "zh": "给方案挑致命漏洞",
  "why": "为什么值得用（必填）",
  "use": "怎么用（可不填）",
  "input": "你的方案或计划",          // 原文里的 $ARGUMENTS 换成这个空
  "fill": { "PRODUCT": "产品" },     // 其他要填的空：原文里的名字 → 中文说明
  "edit": [["原文", "改成"]]         // 对正文的改动
}
```

来源改了正文、想采用新版：`npm run update -- --refresh`，读一遍 `git diff` 再提交。

## 本地开发

```bash
cd prompts
npm test              # 单元测试 + 检查已生成的数据
npm run update        # 重新取数，写入 site/data/（加 -- --dry-run 只看结果）
npm run preview       # http://localhost:8080/
```

没有依赖，不用 `npm install`。

```
prompts/
  data/picks.json      精选名单：标题、理由、用法、要填的空
  data/                另有：视频的中文标题、人工剔除名单
  lib/library.mjs      开源项目：取哪些文件、怎么清理
  lib/sources.mjs      提示词社区和 X：怎么取、怎么整理
  lib/select.mjs       按名单取精选、按规则挑自动部分
  lib/fetch.mjs        浅克隆指定文件 / 下载网页
  scripts/update.mjs   更新数据
  site/                网页（原样发布）；lib.js 是页面和脚本共用的函数
```
