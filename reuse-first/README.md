# 先找轮子（reuse-first）

让 AI 在你提需求的时候，**先去 GitHub 和社区找现成的开源项目**，找到合适的就直接用或者小改，找不到再自己写，不在重复造轮子上浪费 token。

## 里面有什么

| 文件 | 给谁用 |
| --- | --- |
| `skill/SKILL.md` | 完整流程：什么时候找、去哪找、怎么筛、怎么汇报、怎么复用。Claude Code 的技能格式，Codex、Gemini CLI 等支持 Agent Skills 的工具也能用 |
| `skill/scripts/search.mjs` | 搜索脚本：一次列出 GitHub 仓库（可加 npm 包）的 star、最后更新、许可证，并标出没人维护、没许可证、GPL 的项目 |
| `prompt.md` | 压缩成一段话的通用版本，可以粘贴到任何 AI 的「自定义指令」或规则文件里 |
| `install.sh` / `install.ps1` | 一键装进本机已安装的 AI 工具 |

## 安装

macOS / Linux：

```bash
bash reuse-first/install.sh
```

Windows（PowerShell）：

```powershell
powershell -ExecutionPolicy Bypass -File reuse-first\install.ps1
```

安装脚本会把技能复制到 `~/.reuse-first/`，然后看你装了哪些工具：

| 工具 | 写到哪里 |
| --- | --- |
| Claude Code | `~/.claude/skills/reuse-first/`（按需加载，不占平时的上下文） |
| Codex CLI | `~/.codex/AGENTS.md`（全局规则） |
| Gemini CLI | `~/.gemini/GEMINI.md`（全局规则） |

已有的规则文件不会被覆盖：脚本只改 `<!-- reuse-first:start -->` 和 `<!-- reuse-first:end -->` 之间的内容，重复运行就是更新。加 `--uninstall`（Windows 用 `-Uninstall`）卸载，原文件恢复原样。

### 其他工具手动粘贴 `prompt.md`

| 工具 | 放在哪 |
| --- | --- |
| Cursor | 设置 → Rules → User Rules |
| ChatGPT | 设置 → 个性化 → 自定义指令（「你希望 ChatGPT 如何回应」一栏） |
| Kimi、DeepSeek、豆包等网页版 | 有「自定义指令 / 个性化 / 记忆」的就粘贴进去；没有的，新对话开头贴一次 |
| GitHub Copilot | 项目里的 `.github/copilot-instructions.md` |
| 单个项目（任何工具） | 项目根目录的 `AGENTS.md`（Codex、Cursor、Copilot、Jules 等都会读）或 `CLAUDE.md` |

`prompt.md` 里的 `{{SEARCH_SCRIPT}}` 是搜索脚本的路径，手动粘贴时换成实际路径，或者删掉这半句（AI 会改用 `gh` 或自己的网页搜索）。

## 搜索脚本

需要 Node 18 以上，不用装依赖：

```bash
node ~/.reuse-first/scripts/search.mjs "markdown to pdf"
node ~/.reuse-first/scripts/search.mjs "微信读书 导出" --min-stars 0
node ~/.reuse-first/scripts/search.mjs "pdf table extract" --lang python --npm
```

输出示例：

```
## GitHub：共 4 个结果，列出前 4 个

• WANGXIN-567/weread-book-exporter  (⭐ 1k · 更新 1 个月前 · MIT · Python)
  微信读书无损全书导出工具 — 一键导出 PDF / EPUB / 纯 Markdown 笔记……
  https://github.com/WANGXIN-567/weread-book-exporter

⚠ lbq110/weread-exporter  (⭐ 351 · 更新 5 个月前 · 无许可证 · Python)
  微信读书全本导出工具 — Playwright + Canvas Hook 提取完整书籍内容为 Markdown
  注意：没有许可证，只能参考
  https://github.com/lbq110/weread-exporter
```

不登录时 GitHub 搜索每分钟限 10 次。设置了 `GITHUB_TOKEN` / `GH_TOKEN` 环境变量，或者本机已经 `gh auth login`，脚本会自动带上令牌（每分钟 30 次）。

选项：`--lang <语言>`、`--min-stars <n>`（默认 20）、`--limit <n>`（默认 8）、`--npm`、`--json`。

## 它会让 AI 怎么做

1. **判断要不要找**：几十行能写完的、改现有代码的、纯业务逻辑的、你说了「从零写」的，直接做
2. **拆关键词**：中英文各 2–3 组，描述功能而不是实现方式
3. **搜**：GitHub → 包管理器 → awesome 清单 → HN / Reddit / V2EX 等社区
4. **筛**：是否对口、最近一年有没有维护、许可证能不能用、技术栈合不合、体量合不合适
5. **汇报**：最多 3 个候选的小表格 + 推荐；选择明显就直接做，涉及 GPL、大依赖或有取舍时先问你
6. **复用**：装成依赖 > 调命令行 / API > 克隆小改（保留 LICENSE、注明来源）> 只参考思路；读代码只读相关文件

## 开发

```bash
cd reuse-first
npm test
```
