# 晨读

每天早上一份要闻，分两个版块：

- **科技**：数码圈、科技圈的大事。来自十几家中英文科技媒体，另有 Product Hunt 今日新品和 GitHub 热榜。
- **世界**：国际政治、经济、市场、冲突与安全、能源与气候、社会大事。来自十几家立场不同的中英文国际媒体。

AI 从过去一天的报道里挑出大事，合并重复报道，写中文标题和摘要；每个版块还有“每日信息差”（大多数人想不到、容易错过的信息）。世界版块的提示词要求保持中立：只陈述事实、各方说法注明是谁说的、说法不一致时都写上、不加评论，也不写投资建议。

可以安装到手机和电脑桌面，离线可读；用通行密钥（面容 / 指纹）登录后，收藏、已读和每个版块关注的门类在设备之间同步；可以开启每日推送，并选择要哪些版块的提醒。

```
news/
  app/       网页应用（PWA），发布在 https://news.callaum.com/（Cloudflare Worker）；科技版块在 #/，世界版块在 #/world
  server/    后端（Azure Functions）：每日抓取与 AI 摘要、登录、同步、推送
```

## 每天发生什么

1. **06:47（北京时间）** 定时任务给每个版块各放一个任务进队列，各自抓取这个版块的来源（`server/src/lib/sources/config.js`，`channel` 字段区分版块）。每个版块单独运行、各有 10 分钟时限；单个来源失败不影响其他来源。
2. **AI 选题**：把过去 36 小时的报道（科技最多 250 条，世界最多 300 条）交给 AI，选出最多 30 件大事，合并报道同一件事的多条新闻，分到这个版块的 7 个门类，按 1–5 分打重要程度。
3. **AI 摘要**：每件事写中文标题和 2–3 句摘要；科技版块的新品和 GitHub 仓库各写一句话定位和简介。
4. **每日信息差**：AI 再看一遍当天全部资料（不只是入选的大事，最多 200 条新闻加新品和 GitHub 仓库），找出 4–8 条大多数人想不到、容易错过但有用的信息。科技版块分机会、工具、政策、影响、避坑、冷知识；世界版块分政策、影响、数据、背景、避坑、冷知识，侧重会影响普通人生活、工作和钱包的变化。每条都必须注明出自哪几条资料，没有出处的丢掉；提示词要求不写资料里没有的数字，不写投资建议和未证实的传闻（`server/src/lib/insights.js`）。
5. 保存这一期，给开启了推送、选了这个版块的设备发通知。

AI 任何一步失败，这一期照常出，显示各媒体的原标题，失败原因记在这一期的 `aiErrors` 里。

## 换用任何 AI

AI 只通过一个接口调用，用哪家由服务器的环境变量决定，不用改代码：

| 变量 | 说明 |
| --- | --- |
| `AI_PROVIDER` | `anthropic`、`openai`、`custom` 或 `none` |
| `AI_MODEL` | 模型名。`anthropic` 默认 `claude-opus-5-5`；`openai` 必填 |
| `AI_API_KEY` | 密钥（`anthropic` 也认 `ANTHROPIC_API_KEY`） |
| `AI_BASE_URL` | 接口地址：`openai` 填兼容接口根地址；`custom` 填你自己服务的完整地址；`anthropic` 可选（走代理时用） |
| `AI_AUTH_HEADER` | 放密钥的请求头，默认 `Authorization: Bearer`；Azure OpenAI 填 `api-key` |
| `AI_JSON_MODE` | `openai` 的 JSON 输出方式：`json_object`（默认）、`json_schema`、`none`（接口不支持时） |
| `AI_MAX_TOKENS` | `openai` 每次最多输出多少 token。不填就用程序里的默认值（16000）；接口上限比这低时要填 |
| `AI_EXTRA_BODY` | `openai` 每次请求额外带上的参数，JSON 对象，用来开关各家特有的功能。比如 DeepSeek 的新模型默认开着思考模式，关掉填 `{"thinking":{"type":"disabled"}}` |

常见配置：

```bash
# Claude
AI_PROVIDER=anthropic  AI_API_KEY=sk-ant-...

# DeepSeek（deepseek-flash 便宜快，deepseek-v4-pro 更强；老名字 deepseek-chat 已过停用日期）
AI_PROVIDER=openai  AI_BASE_URL=https://api.deepseek.com/v1  AI_MODEL=deepseek-flash  AI_API_KEY=sk-...
AI_EXTRA_BODY='{"thinking":{"type":"disabled"}}'  # 关掉思考模式：快，效果和以前的 deepseek-chat 一样

# 通义千问
AI_PROVIDER=openai  AI_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1  AI_MODEL=qwen-plus  AI_API_KEY=sk-...

# Azure OpenAI（地址填到 chat/completions 为止，带 api-version）
AI_PROVIDER=openai  AI_AUTH_HEADER=api-key  AI_API_KEY=...  AI_MODEL=<部署名>
AI_BASE_URL=https://<资源名>.openai.azure.com/openai/deployments/<部署名>/chat/completions?api-version=2024-10-21

# 本机 Ollama
AI_PROVIDER=openai  AI_BASE_URL=http://localhost:11434/v1  AI_MODEL=qwen2.5:14b
```

**自定义接口**（`AI_PROVIDER=custom`）：服务器把 `{ "system", "prompt", "schema", "maxTokens" }` POST 到 `AI_BASE_URL`，你的服务返回符合 `schema` 的 JSON（或 `{ "result": ... }`）。可以在里面接任何 AI、做缓存或人工审核。

改服务器上的 AI 设置用 GitHub Actions 里的“晨读（设置 AI）”工作流：密钥放在仓库的 Secrets → Actions 里（`NEWS_AI_API_KEY`），其余几项运行时填。它会先用新设置试调一次 AI，不能用就不改；改完马上给每个版块各生成一期，检查 AI 是否正常。

新增一种接口：在 `server/src/lib/ai/` 写一个返回 `{ name, model, generateJson() }` 的函数，并在 `index.js` 里登记。

## 服务器配置

| 变量 | 说明 |
| --- | --- |
| `AzureWebJobsStorage` | 存储账户连接字符串（Functions 自带）。每期新闻存 Blob，账号与同步数据存 Table |
| `APP_ORIGINS` | 允许访问的网页来源，逗号分隔，如 `https://callaumyan-design.github.io` |
| `RP_ID` | 通行密钥绑定的域名，即网页所在域名，如 `callaumyan-design.github.io` |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | 推送通知的密钥对（`npx web-push generate-vapid-keys` 生成） |

手动生成：`POST /api/jobs/run-edition?code=<函数密钥>`，默认两个版块都生成，加 `&channel=tech` 或 `&channel=world` 只生成一个。函数密钥在 Azure 门户 → 函数应用 `dsh-news` → 应用密钥，或运行 `az functionapp keys list -g dsh-news -n dsh-news --query functionKeys.default -o tsv`。

> 通行密钥绑定在网页所在的域名上。以后把网页换到别的域名，已有的通行密钥会失效，需要重新注册。

App 的后端地址写在 `app/.env.production`：

```
VITE_API_BASE=https://<应用名>.azurewebsites.net/api/v1
```

发布 App：在 `news/app` 运行 `npm run build && node deploy-cloudflare.mjs`，会上传名为 `news` 的 Worker 并绑定 `news.callaum.com`。
仓库的 Actions Secrets 里有 `CLOUDFLARE_API_TOKEN`（权限：Workers Scripts 编辑、Workers Routes 编辑）时，推到 main 会自动发布；没有时只测试构建。

## 线上部署

| 部分 | 位置 |
| --- | --- |
| App | Cloudflare Worker `news`，域名 `news.callaum.com`，起始页（callaum.com）底部有入口 |
| 服务器 | Azure 资源组 `dsh-news`（东亚）：函数应用 `dsh-news`（Flex Consumption）、存储账户、Application Insights |
| 自动部署 | `.github/workflows/news-server.yml` 用托管身份 `dsh-news-deploy` 通过 OIDC 登录 Azure，不保存密钥 |

换 AI：Azure 门户 → 函数应用 `dsh-news` → 设置 → 环境变量，按上面“换用任何 AI”的表格改，保存后立即生效（下次生成时用）。

## 接口一览

以下路径都在 `/api/v1` 下。每期相关的接口是科技版块的；世界版块在前面加 `/world`，如 `/world/editions/latest`。

公开：`GET /editions/latest`、`GET /editions`、`GET /editions/{日期}`、`GET /push/key`、`POST /push/subscribe`、`POST /push/unsubscribe`
登录：`POST /auth/register/options|verify`、`POST /auth/login/options|verify`、`POST /auth/logout`
需登录：`GET /me`、`PUT /me/prefs`、`POST /me/read`、`GET|PUT|DELETE /me/bookmarks[/{id}]`

## 本地开发

```bash
cd news/server && npm install
npm test                                  # 单元测试
AZURITE=1 npm test                        # 另开终端先运行 npx azurite --inMemoryPersistence
node scripts/dev-server.js                # 本地接口（内存存储 + 示例数据），http://localhost:7071/api/v1
AI_PROVIDER=... node scripts/run-once.js  # 抓一次真实新闻，结果写到 edition-<日期>.json

cd news/app && npm install
VITE_API_BASE=http://localhost:7071/api/v1 npm run dev
```
