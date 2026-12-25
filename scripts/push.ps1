# Push the dashboard to GitHub (Vercel deploys from there).
# Run from VS Code: Terminal > Run Task > "Push dashboard" (or Ctrl+Shift+B).
#
#   -Message "text"   the commit message (the VS Code task passes it in PUSH_MSG)
#   -Check            type-check first; stop if it fails
#
# What it does: stages src/ only, never .env files; shows what is left out;
# commits; brings in anything newer from GitHub first; pushes to main.
param(
  [string]$Message = "",
  [switch]$Check
)

$ErrorActionPreference = "Stop"
if (-not $Message -and $env:PUSH_MSG) { $Message = $env:PUSH_MSG }
Set-Location (Split-Path $PSScriptRoot -Parent)

function Say($text, $color = "Gray") { Write-Host $text -ForegroundColor $color }
function Stop-Push($text) { Say "`n$text" Red; exit 1 }

# 1. On main?
$branch = (git rev-parse --abbrev-ref HEAD).Trim()
if ($branch -ne "main") { Stop-Push "You are on branch '$branch', not main. Switch with: git checkout main" }

# 2. Type check (optional)
if ($Check) {
  Say "Checking the code (TypeScript)..." Cyan
  npx tsc --noEmit -p .
  if ($LASTEXITCODE -ne 0) { Stop-Push "The type check failed: nothing was pushed. Send the errors above to Claude." }
  Say "Type check OK" Green
}

# 3. Stage src/ only
git add src
$staged = @(git diff --cached --name-only)

# Never .env files (they hold secrets)
$secret = $staged | Where-Object { $_ -match '(^|/)\.env' }
if ($secret) {
  git reset -q -- $secret
  Stop-Push "These look like secret files and were taken out again: $($secret -join ', '). Nothing was pushed."
}

# Changes outside src/ are not included: list them
# (this push setup itself, .vscode/ and scripts/push.ps1 / vscode-tasks.json, stays on this computer)
$outside = @(git status --porcelain | Where-Object { $_.Length -gt 3 -and $_.Substring(3) -notmatch '^(src/|\.vscode/|scripts/push\.ps1|scripts/vscode-tasks\.json)' })
if ($outside.Count) {
  Say "`nNot included (outside src/):" Yellow
  $outside | ForEach-Object { Say "  $_" Yellow }
}

# 4. Commit
if ($staged.Count) {
  if (-not $Message.Trim()) { $Message = "Dashboard update " + (Get-Date -Format "yyyy-MM-dd HH:mm") }
  Say "`nCommitting $($staged.Count) file(s):" Cyan
  $staged | ForEach-Object { Say "  $_" }
  git commit -q -m $Message
  if ($LASTEXITCODE -ne 0) { Stop-Push "The commit failed." }
} else {
  Say "`nNo changes in src/ to commit." Yellow
}

# 5. Bring in anything newer on GitHub, then push
git fetch -q origin main
$behind = [int](git rev-list --count HEAD..origin/main)
if ($behind -gt 0) {
  Say "GitHub has $behind newer commit(s): bringing them in first..." Cyan
  git pull -q --rebase origin main
  if ($LASTEXITCODE -ne 0) { Stop-Push "Your changes and GitHub's clash. Nothing was pushed. Run 'git status' and send it to Claude (or 'git rebase --abort' to undo)." }
}
$ahead = [int](git rev-list --count origin/main..HEAD)
if ($ahead -eq 0) { Say "`nNothing to push: GitHub is up to date." Green; exit 0 }

Say "`nPushing $ahead commit(s) to GitHub (main)..." Cyan
git push origin main
if ($LASTEXITCODE -ne 0) { Stop-Push "The push failed (see above)." }
Say "`nPushed. Vercel deploys it in a minute or two: https://data-dashboard-henna-chi.vercel.app" Green
