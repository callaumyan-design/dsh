# 提示词热榜

网址：`/prompts/`（在站点首页「我的小工具」里）。把公开来源里**热门的、实测过的、很多人在用的** AI 提示词汇总到一个中文页面，每条都标明凭什么上榜、出处在哪。

## 能做什么

- **四种看法**：全部 / 近期热门（近 90 天）/ 实测有效 / 很多人在用；再按写作、编程、学习、工作、生活、图片、视频、技能筛选
- **搜索**：标题、正文、作者都能搜，多个词用空格隔开
- **填空再复制**：自动认出 `[主题]`、`${name:默认值}`、`{{topic}}`、`【主题】` 这类占位符，填好后一键复制
- **我的**：收藏，或者把在小红书、抖音、公众号看到的提示词自己贴进来。只存在浏览器里，换设备时用“复制备份 / 导入备份”

## 数据从哪来

| 来源 | 许可证 | 上榜依据 | 入选标准 |
| --- | --- | --- | --- |
| [AiShort](https://github.com/rockbenben/ChatGPT-Shortcut) | MIT | 累计复制次数 | 至少 1000 次 |
| [nanobanana-trending-prompts](https://github.com/jau123/nanobanana-trending-prompts)（MeiGen.ai） | CC BY 4.0 | X 点赞和浏览 | 至少 400 赞 |
| [awesome-seedance](https://github.com/LearnPrompt/awesome-seedance)（goodcase.ai） | MIT | X 加权互动量、换模型复测 | 复测能复现且 ≥ 70 分的前 130 条，加近 90 天互动量前 100 条 |
| [prompts.chat](https://github.com/f/prompts.chat) | CC0（提示词） | 社区投票 | 至少 3 票 |
| [awesome-gpt-image-2](https://github.com/freestylefly/awesome-gpt-image-2) | MIT | 编辑精选 | 只收标了精选的（没有热度数字） |

对原数据的改动：挑选、去重、分类、补中文标题。提示词正文不改。

**“实测有效”是什么意思**：goodcase.ai 拿原提示词换一个模型重新生成，再打分判定“能复现 / 效果变差 / 失败”。多数只跑过一次，而且目前只有视频和图片类有。文字类提示词没有找到公开的实测数据，只能看用的人多不多。

**怎么排**：各来源的数字含义不同（赞、票、复制次数），不能直接比，所以各来源按自己的名次轮流排。

**不收什么**：成人内容、越狱、换脸、赌博外挂等灰产、以真实人物为对象的写实图片（`lib/select.mjs` 的关键词 + `data/exclude.json` 人工名单）。同一作者在同一来源最多 6 条：有人一口气发了九十多条，票数几乎一样，这种票说明不了什么。

## 覆盖不到的

- **小红书、抖音、公众号**：没有公开接口，平台也不允许抓取。看到好的用“添加提示词”自己存。
- **X**：官方接口收费，所以用的是别人整理好的开源数据。其中图片类的那份停在 2026 年 4 月，“近期热门”因此以视频为主。
- **Reddit**：拒绝未登录的程序访问（403），需要申请官方接口。

## 为什么不直接用现成的

做之前找过一圈。单项都有做得很好的，需要时直接用它们就行：

| 项目 | 强项 | 缺什么 |
| --- | --- | --- |
| [prompts.chat](https://prompts.chat) | 最大的开源提示词社区，可自己部署 | 英文为主，票数普遍很少，看不出哪条好用 |
| [AiShort](https://www.aishort.top/) | 中文、有真实复制次数 | 多是早期的文字提示词，没有近期热点 |
| [MeiGen](https://www.meigen.ai)、[goodcase.ai](https://goodcase.ai) | X 上的热门图片、视频案例，后者有复测 | 只管图片和视频 |
| [PromptHub](https://github.com/legeling/PromptHub)、[AI Gist](https://github.com/yarin-zhang/AI-Gist) | 管理自己的提示词 | 不负责发现热门的 |

没有找到把这些合在一起、并且说清“凭什么说它热门或有效”的，所以做了这个，数据复用上面这些开源项目。

看过但没有用的：[awesome-aiart-pics-prompts](https://github.com/Jermic/awesome-aiart-pics-prompts)（唯一提到含小红书的，但没有许可证）、[awesome-opus5-5-videos](https://github.com/yihui-dev/awesome-opus5-5-videos)（没有热度数字）。

## 更新

`.github/workflows/prompts-update.yml` 每周一 08:47（北京时间）重新取数、检查、提交、发布，也可以在 Actions 里手动运行。不需要 API key，没有费用。

- 某个来源取不到，或者条数突然少了一半，就沿用它上次的数据，页面底部会注明日期
- 新条目没有中文标题时显示原标题；想补就在 `data/titles.json` 里加一行
- 想去掉某条，在 `data/exclude.json` 里写上 id 和原因（id 就是打开那条时网址里 `#` 后面的部分）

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
  lib/sources.mjs      五个来源：怎么取、怎么整理、入选标准
  lib/select.mjs       过滤、去重、限制同一作者、排序
  lib/fetch.mjs        浅克隆指定文件 / 下载网页
  scripts/update.mjs   更新数据
  data/                人工补的中文标题、人工剔除名单
  site/                网页（原样发布）；lib.js 是页面和脚本共用的函数
```
