#!/usr/bin/env bash
# 重新部署翻译网页，只更新后端代码、响应头和 Cloudflare 里保存的密钥（比如改了口令之后）。
#
# 在 Claude 的云端会话里用这个：那里的网络代理会替换登录凭证，wrangler 没法上传网页文件。
# 这个脚本不上传网页文件，直接引用线上这一版的；public/ 里的文件改过就会停下来，那时要在自己电脑上运行 npm run deploy。
#
# 需要 node、curl、jq。不在云端会话里时，要设环境变量 CLOUDFLARE_API_TOKEN（权限：Cloudflare Pages 编辑）。
set -euo pipefail
cd "$(dirname "$0")"
SITE=https://translate.callaum.com
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
cf() { curl -sS -m 60 ${CLOUDFLARE_API_TOKEN:+-H "Authorization: Bearer $CLOUDFLARE_API_TOKEN"} "$@"; }

ACCOUNT=${CLOUDFLARE_ACCOUNT_ID:-$(cf https://api.cloudflare.com/client/v4/accounts | jq -er '.result[0].id')}
PROJECT=https://api.cloudflare.com/client/v4/accounts/$ACCOUNT/pages/projects/fanyi

# 线上这一版的文件清单（路径 → 指纹），并确认本地的网页文件和线上一样
LIVE=$(cf "$PROJECT" | jq -er '.result.canonical_deployment.id')
cf "$PROJECT/deployments/$LIVE" | jq -ec '.result.files' > "$TMP/manifest.json"
diff <(jq -r 'keys[]' "$TMP/manifest.json" | sort) <(cd public && find . -type f ! -name _headers | sed 's/^\.//' | sort) \
  || { echo "网页文件有增减，请用 npm run deploy"; exit 1; }
for f in $(jq -r 'keys[]' "$TMP/manifest.json"); do
  curl -sS -m 30 "$SITE${f/#\/index.html//}" | cmp -s - "public$f" || { echo "$f 和线上不一样，请用 npm run deploy"; exit 1; }
done

# 打包后端
npx -y wrangler@4 pages functions build functions --outfile "$TMP/_worker.bundle" --output-routes-path "$TMP/_routes.json" \
  --output-config-path "$TMP/config.json" --compatibility-date 2026-12-17 > "$TMP/build.log" 2>&1 || { cat "$TMP/build.log"; exit 1; }

cf -X POST "$PROJECT/deployments" -F "manifest=<$TMP/manifest.json" -F branch=main \
  -F "_worker.bundle=@$TMP/_worker.bundle" -F "_routes.json=@$TMP/_routes.json" -F "_headers=@public/_headers" \
  -F "functions-filepath-routing-config.json=@$TMP/config.json" > "$TMP/result.json"
jq -e '.success' "$TMP/result.json" > /dev/null || { jq .errors "$TMP/result.json"; exit 1; }
echo "上一版：$LIVE（要退回就用它）"
jq -r '.result | "新版本：\(.id)\n\(.url)\n状态：\(.latest_stage.name) \(.latest_stage.status)"' "$TMP/result.json"
