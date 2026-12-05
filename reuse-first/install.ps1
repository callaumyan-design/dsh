# 把「先找轮子」装进本机的 AI 工具（Windows）。
#
#   powershell -ExecutionPolicy Bypass -File install.ps1             安装或更新
#   powershell -ExecutionPolicy Bypass -File install.ps1 -Uninstall  卸载
#
# 会做的事：
#   %USERPROFILE%\.reuse-first\                技能本体和搜索脚本
#   %USERPROFILE%\.claude\skills\reuse-first\  Claude Code（装了才写）
#   %USERPROFILE%\.codex\AGENTS.md             Codex CLI 全局规则（装了才写，只改标记之间的内容）
#   %USERPROFILE%\.gemini\GEMINI.md            Gemini CLI 全局规则（同上）
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'

$Here = $PSScriptRoot
$HomeDir = Join-Path $HOME '.reuse-first'
$ScriptPath = (Join-Path $HomeDir 'scripts\search.mjs') -replace '\\', '/'
$Start = '<!-- reuse-first:start -->'
$End = '<!-- reuse-first:end -->'
$Utf8 = New-Object System.Text.UTF8Encoding $false
$Targets = @((Join-Path $HOME '.codex\AGENTS.md'), (Join-Path $HOME '.gemini\GEMINI.md'))
$ClaudeSkill = Join-Path $HOME '.claude\skills\reuse-first'

function Remove-Block($File) {
  if (-not (Test-Path $File)) { return }
  $text = [IO.File]::ReadAllText($File, $Utf8)
  $pattern = '(\r?\n)*' + [regex]::Escape($Start) + '[\s\S]*?' + [regex]::Escape($End) + '\r?\n?'
  $new = [regex]::Replace($text, $pattern, '').TrimEnd()
  if ($new) { $new += "`n" }
  [IO.File]::WriteAllText($File, $new, $Utf8)
}

function Write-Block($File) {
  Remove-Block $File
  $prompt = [IO.File]::ReadAllText((Join-Path $Here 'prompt.md'), $Utf8).Replace('{{SEARCH_SCRIPT}}', $ScriptPath)
  $old = if (Test-Path $File) { [IO.File]::ReadAllText($File, $Utf8).TrimEnd() } else { '' }
  $sep = if ($old) { "`n`n" } else { '' }
  [IO.File]::WriteAllText($File, "$old$sep$Start`n$($prompt.TrimEnd())`n$End`n", $Utf8)
  Write-Host "  √ $File"
}

if ($Uninstall) {
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $HomeDir, $ClaudeSkill
  foreach ($f in $Targets) { Remove-Block $f }
  Write-Host '已卸载。'
  exit 0
}

Write-Host '安装「先找轮子」：'
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $HomeDir
Copy-Item -Recurse (Join-Path $Here 'skill') $HomeDir
Write-Host "  √ $HomeDir"

if (Test-Path (Join-Path $HOME '.claude')) {
  New-Item -ItemType Directory -Force (Split-Path $ClaudeSkill) | Out-Null
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $ClaudeSkill
  Copy-Item -Recurse (Join-Path $Here 'skill') $ClaudeSkill
  Write-Host "  √ $ClaudeSkill"
}
foreach ($f in $Targets) {
  if (Test-Path (Split-Path $f)) { Write-Block $f }
}

Write-Host @"

其他工具需要手动粘贴（内容见 prompt.md）：
  Cursor           设置 → Rules → User Rules
  ChatGPT / Kimi / DeepSeek 网页版  设置里的「自定义指令」或「个性化」
  单个项目          把 prompt.md 的内容加进项目的 AGENTS.md / CLAUDE.md / .github/copilot-instructions.md

试一下搜索脚本：
  node "$ScriptPath" "markdown to pdf"
"@
