---
name: reuse-first
description: 动手写代码、做工具、搭项目之前，先去 GitHub、包管理器和开发者社区找现成的开源项目，找到合适的就直接用或小幅修改，找不到再自己写。Use BEFORE building any new tool, script, app, feature, library, CLI, bot, scraper, converter, UI component or integration from scratch — search GitHub / npm / PyPI / awesome lists for an existing open-source solution and adapt it instead of reinventing the wheel. 触发词：帮我做/写/实现/开发一个……、有没有办法……、build/make/create/implement a ...
---

# 先找轮子，再造轮子

用户提出新需求时，**先花几分钟找现成的开源项目**。成熟项目通常已经处理好了边界情况和兼容问题，在它的基础上小改，比从零写更省 token、bug 也更少。

## 什么时候跳过

下面这些情况不用找，直接做：

- 几十行就能写完的小函数、一次性脚本、改个配置
- 在现有代码库里修 bug、改功能（这时候应该先读现有代码）
- 纯业务逻辑，别人不可能有现成的
- 用户说了「从零写」「不要引入依赖」「我想练手」
- 本次对话里已经找过同类需求

拿不准时，花一次搜索确认一下，成本很低。

## 流程

### 1. 拆关键词

把需求翻成 2–3 组搜索词，**中英文都要**（英文社区项目多得多）。用功能描述，不要用你想好的实现方式。

> 需求「把微信读书的笔记导出成 Markdown」
> → `weread export markdown`、`微信读书 笔记 导出`、`weread notes obsidian`

### 2. 搜索

按顺序找，前面的找到合适的就可以停：

1. **GitHub**：用附带的脚本（见下方），或 `gh search repos "<词>" --sort stars --limit 10`，或网页搜索 `site:github.com <词>`
2. **对应语言的包管理器**：npm、PyPI、crates.io、Go 包（pkg.go.dev）、Homebrew、VS Code 插件市场、浏览器扩展商店
3. **Awesome 清单**：搜 `awesome <领域>`，这些清单是人工筛过的
4. **社区讨论**：Hacker News、Reddit、V2EX、少数派、掘金——搜「<需求> 推荐 / alternative / 开源替代」，能看到真实用户的评价
5. **其他**：AI 模型和数据集看 Hugging Face；国内项目看 Gitee；自托管服务看 awesome-selfhosted

附带的搜索脚本（Node 18+，不用装依赖；有 `GITHUB_TOKEN` 或已登录 `gh` 会自动用，额度更高）：

```bash
node <本技能目录>/scripts/search.mjs "weread export markdown"
node <本技能目录>/scripts/search.mjs "pdf table extract" --lang python --npm
```

它会列出 star 数、最后更新时间、许可证，并标出长期没人维护的、没有许可证的项目。脚本跑不了就用你自己的搜索工具，不要卡在这一步。

### 3. 筛选

逐项看，不合格的直接排除：

| 看什么 | 标准 |
| --- | --- |
| 是否对口 | 能覆盖需求的大部分（≥70%），剩下的能小改补上 |
| 是否还活着 | 最近一年有提交；没有的话至少要功能稳定、issue 里没有大量「用不了」 |
| 许可证 | MIT / Apache-2.0 / BSD / ISC 随便用；GPL / AGPL 要提醒用户（会影响分发方式）；**没有许可证 = 不能合法复用**，只能参考思路 |
| 技术栈 | 和用户现有项目的语言、运行环境合得来 |
| 体量 | 为了一个小功能引入一个巨型框架不划算 |

### 4. 简短汇报

用一个小表格列出最多 3 个候选，给出推荐，然后继续干活：

```
找到 3 个现成项目：

| 项目 | ⭐ | 更新 | 许可证 | 说明 |
| --- | --- | --- | --- | --- |
| owner/repo-a | 4.2k | 2 周前 | MIT | 正好做这个，缺 X 功能 |
| owner/repo-b | 800 | 3 个月前 | Apache-2.0 | 功能全但很重 |
| owner/repo-c | 150 | 3 年前 | 无 | 不维护了、没许可证，只能参考 |

推荐 repo-a，在它基础上加 X（预计改 2 个文件）。
```

- 选择很明显时，说一句推荐就直接开始做
- 涉及 GPL/AGPL、要引入大依赖、或几个候选各有取舍时，先问用户再动手
- **一个都没找到**：一句话说明搜了哪些词、为什么都不合适，然后自己写

### 5. 复用，优先级从高到低

1. **直接当依赖用**：`npm install` / `pip install`，只写胶水代码
2. **调用它的命令行工具或 API**
3. **克隆后小改**：`git clone --depth 1`，只改需要的部分，保持原项目的代码风格，保留 LICENSE 文件，在 README 里注明来源和改了什么
4. **只参考思路**：许可证不允许或者项目太重时，读懂它的关键实现，再自己写精简版

### 省 token 的读法

- 先读 README 和目录结构，不要把整个仓库读一遍
- 用搜索（grep、GitHub 代码搜索）定位到相关的那几个文件，只读它们
- 能用包就别克隆源码；能看文档就别读源码
