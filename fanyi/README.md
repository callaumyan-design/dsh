# 翻译

极简的中英互译网页：输入中文出英文，输入英文出中文；也可以拍照或选图，在本机识别文字后翻译。线上地址 <https://translate.callaum.com/>。

## 文件

- `public/`：网页（纯静态，没有构建步骤）。`_headers` 是 Cloudflare 用的响应头设置
- `functions/api/translate.js`：后端接口，检查访问口令，再调用 DeepSeek（`deepseek-flash`，关闭思考），译文边翻边显示
- `test/`：后端的测试，`npm test` 运行

网页文件是 2027-01-02 从线上取回的，和原版一致；后端源码当时已经丢失，是照着网页的调用方式重写的。

语种按汉字占比判断：占一半及以上译成英文，否则译成中文。`public/app.js` 和后端各有一份同样的规则，要改就两边一起改（有测试检查）。

## 密钥

存在 Cloudflare Pages 项目 `fanyi` 的设置里（Settings → Variables and Secrets），不写进代码：

- `ACCESS_CODE`：访问口令
- `DEEPSEEK_API_KEY`：DeepSeek 接口密钥

**改口令**：在那里换掉 `ACCESS_CODE`，然后**重新部署一次**才会生效。刚部署完的一两分钟里，个别请求可能仍按旧口令检查。

## 部署

Cloudflare Pages 项目 `fanyi` 没有关联 GitHub，推送代码不会自动发布。

- 在自己电脑上：`npm run deploy`（第一次会要求登录 Cloudflare）
- 在 Claude 的云端会话里：`./redeploy.sh`（只更新后端和密钥；改过 `public/` 里的文件就要用上一种）

要退回旧版：Cloudflare 后台 → Workers & Pages → `fanyi` → Deployments，选一个旧版本回滚。
