#!/usr/bin/env bash
# 重新生成 site/vendor 和 site/fonts。只有升级库、或者界面里用了新的汉字时才需要跑。
#   需要 node、python3，以及 pip install fonttools brotli
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
npm init -y > /dev/null
npm i --ignore-scripts --silent three@0.187.0 cannon-es@0.20.0 \
  @fontsource/ma-shan-zheng@5 @fontsource/noto-serif-sc@5 @fontsource/noto-sans-sc@5 \
  @fontsource/bodoni-moda@5 @fontsource/outfit@5 @fontsource/archivo@5
npm i --silent esbuild@0.28.2

# 只打包用到的部分
names="$(grep -rhoE 'THREE\.[A-Z][A-Za-z0-9]+' "$here"/site/*.js "$here"/site/machines/*.js | sort -u | sed 's/THREE\.//' | paste -sd, -)"
echo "export { $names } from 'three';" > three-entry.js
npx esbuild three-entry.js --bundle --minify --format=esm --legal-comments=inline --outfile="$here/site/vendor/three.js"
echo "export { World, Body, Plane, Box, ConvexPolyhedron, Vec3, Material, ContactMaterial } from 'cannon-es';" > cannon-entry.js
npx esbuild cannon-entry.js --bundle --minify --format=esm --banner:js='/* cannon-es 0.20.0, MIT License, https://github.com/pmndrs/cannon-es */' --outfile="$here/site/vendor/cannon-es.js"

# 字体只留用到的字
ui="$(cat "$here"/site/index.html "$here"/site/*.js | python3 -c 'import sys; print("".join(sorted({c for c in sys.stdin.read() if ord(c) > 0x2e7f})))')"
ascii=' !"#$%&()*+,-./0123456789:;=?ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz–—·×“”…'
cut() { pyftsubset "node_modules/@fontsource/$1" --text="$2" --flavor=woff2 --layout-features='*' --output-file="$here/site/fonts/$3"; }
cut noto-sans-sc/files/noto-sans-sc-chinese-simplified-500-normal.woff2 "$ui$ascii" sans.woff2
cut noto-serif-sc/files/noto-serif-sc-chinese-simplified-900-normal.woff2 "$ui$ascii" song.woff2
cut ma-shan-zheng/files/ma-shan-zheng-chinese-simplified-400-normal.woff2 "〇一二三四五六七八九十百千偶得" brush.woff2
cut bodoni-moda/files/bodoni-moda-latin-800-normal.woff2 "0123456789" bodoni.woff2
cut outfit/files/outfit-latin-700-normal.woff2 "0123456789" outfit.woff2
cut archivo/files/archivo-latin-900-normal.woff2 "0123456789" archivo.woff2
ls -la "$here/site/vendor" "$here/site/fonts"
