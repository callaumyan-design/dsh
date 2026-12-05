#!/usr/bin/env bash
# 把「先找轮子」装进本机的 AI 工具（macOS / Linux）。
#
#   bash install.sh            安装或更新
#   bash install.sh --uninstall  卸载
#
# 会做的事：
#   ~/.reuse-first/                技能本体和搜索脚本
#   ~/.claude/skills/reuse-first/  Claude Code（装了才写）
#   ~/.codex/AGENTS.md             Codex CLI 全局规则（装了才写，只改标记之间的内容）
#   ~/.gemini/GEMINI.md            Gemini CLI 全局规则（同上）
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
HOME_DIR="$HOME/.reuse-first"
SCRIPT_PATH="$HOME_DIR/scripts/search.mjs"
START='<!-- reuse-first:start -->'
END='<!-- reuse-first:end -->'

# 去掉文件里旧的标记块；install 时再追加新的。
strip_block() {
  local file="$1"
  [ -f "$file" ] || return 0
  # 顺带去掉末尾空行，免得每次重装都多一行
  awk -v s="$START" -v e="$END" '
    $0==s {skip=1; next}
    $0==e {skip=0; next}
    skip {next}
    /^[[:space:]]*$/ {blank++; next}
    {while (blank > 0) {print ""; blank--} print}
  ' "$file" > "$file.tmp"
  mv "$file.tmp" "$file"
}

write_block() {
  local file="$1"
  strip_block "$file"
  {
    [ -s "$file" ] && echo
    echo "$START"
    sed "s#{{SEARCH_SCRIPT}}#$SCRIPT_PATH#g" "$HERE/prompt.md"
    echo "$END"
  } >> "$file"
  echo "  ✓ $file"
}

if [ "${1:-}" = "--uninstall" ]; then
  rm -rf "$HOME_DIR" "$HOME/.claude/skills/reuse-first"
  for f in "$HOME/.codex/AGENTS.md" "$HOME/.gemini/GEMINI.md"; do strip_block "$f"; done
  echo "已卸载。"
  exit 0
fi

echo "安装「先找轮子」："
rm -rf "$HOME_DIR"
mkdir -p "$HOME_DIR"
cp -R "$HERE/skill/." "$HOME_DIR/"
echo "  ✓ $HOME_DIR"

if [ -d "$HOME/.claude" ]; then
  mkdir -p "$HOME/.claude/skills"
  rm -rf "$HOME/.claude/skills/reuse-first"
  cp -R "$HERE/skill" "$HOME/.claude/skills/reuse-first"
  echo "  ✓ $HOME/.claude/skills/reuse-first"
fi
if [ -d "$HOME/.codex" ]; then write_block "$HOME/.codex/AGENTS.md"; fi
if [ -d "$HOME/.gemini" ]; then write_block "$HOME/.gemini/GEMINI.md"; fi

cat <<EOF

其他工具需要手动粘贴（内容见 prompt.md）：
  Cursor           设置 → Rules → User Rules
  ChatGPT / Kimi / DeepSeek 网页版  设置里的「自定义指令」或「个性化」
  单个项目          把 prompt.md 的内容加进项目的 AGENTS.md / CLAUDE.md / .github/copilot-instructions.md

试一下搜索脚本：
  node "$SCRIPT_PATH" "markdown to pdf"
EOF
