<#
  patch.ps1 — Apply RTL fix to the Claude Code extension in VS Code / Cursor (Windows)

  Fixes Hebrew, Arabic and Persian text rendering in the Claude Code chat panel.
  Patches webview/index.css directly — no admin rights needed, original is backed up.

  Usage:
    powershell -ExecutionPolicy Bypass -File .\patch.ps1           # apply
    powershell -ExecutionPolicy Bypass -File .\patch.ps1 -Status   # check status
    powershell -ExecutionPolicy Bypass -File .\patch.ps1 -Restore  # undo
    powershell -ExecutionPolicy Bypass -File .\patch.ps1 -Watch    # auto-reapply after updates
#>
param(
  [switch]$Restore,
  [switch]$Status,
  [switch]$Watch
)
$ErrorActionPreference = 'Stop'

$ScriptDir  = Split-Path -Parent $MyInvocation.MyCommand.Path
$RtlCss     = Join-Path $ScriptDir 'rtl.css'
$ThemeCss   = Join-Path $ScriptDir 'theme.css'
$EnhanceJs  = Join-Path $ScriptDir 'enhance.js'
$Marker     = 'claude-rtl-payload-v1'

function Find-ExtensionDirs {
  $roots = @(
    (Join-Path $env:USERPROFILE '.cursor\extensions'),
    (Join-Path $env:USERPROFILE '.vscode\extensions')
  )
  $found = @()
  foreach ($root in $roots) {
    if (-not (Test-Path $root)) { continue }
    $dirs = Get-ChildItem -Path $root -Directory -Filter 'anthropic.claude-code-*' -ErrorAction SilentlyContinue
    foreach ($d in $dirs) {
      $css = Join-Path $d.FullName 'webview\index.css'
      if (Test-Path $css) { $found += $d.FullName }
    }
  }
  return $found
}

function Show-Status {
  $dirs = Find-ExtensionDirs
  if ($dirs.Count -eq 0) { Write-Host '[claude-rtl] Claude Code extension not found.' -ForegroundColor Yellow; return }
  foreach ($dir in $dirs) {
    $css     = Join-Path $dir 'webview\index.css'
    $patched = (Get-Content $css -Raw -Encoding UTF8) -match $Marker
    $label   = Split-Path $dir -Leaf
    if ($patched) { Write-Host "[claude-rtl] PATCHED  : $label" -ForegroundColor Green }
    else          { Write-Host "[claude-rtl] original : $label" -ForegroundColor Cyan  }
  }
}

function Apply-Patch {
  $dirs = Find-ExtensionDirs
  if ($dirs.Count -eq 0) {
    Write-Host '[claude-rtl] ERROR: Claude Code not found. Install it from the marketplace first.' -ForegroundColor Red
    exit 1
  }
  # Build CSS block (rtl.css + theme.css)
  $cssBlock = "`n/* $Marker */`n"
  $cssBlock += Get-Content $RtlCss   -Raw -Encoding UTF8
  if (Test-Path $ThemeCss) { $cssBlock += "`n" + (Get-Content $ThemeCss -Raw -Encoding UTF8) }
  $cssBlock += "`n/* end-$Marker */`n"

  # Build JS block (enhance.js)
  $jsBlock = ''
  if (Test-Path $EnhanceJs) {
    $jsBlock = "`n/* $Marker */`n" + (Get-Content $EnhanceJs -Raw -Encoding UTF8) + "`n/* end-$Marker */`n"
  }

  foreach ($dir in $dirs) {
    $css   = Join-Path $dir 'webview\index.css'
    $js    = Join-Path $dir 'webview\index.js'
    $bakCss = $css + '.crtl-bak'
    $bakJs  = $js  + '.crtl-bak'
    $label = Split-Path $dir -Leaf

    # Patch CSS
    $cssSrc = Get-Content $css -Raw -Encoding UTF8
    if ($cssSrc -match $Marker) {
      Write-Host "[claude-rtl] CSS already patched: $label" -ForegroundColor Green
    } else {
      if (-not (Test-Path $bakCss)) { Copy-Item $css $bakCss; Write-Host "[claude-rtl] CSS backed up : $label" -ForegroundColor DarkGray }
      Set-Content -Path $css -Value ($cssSrc + $cssBlock) -Encoding UTF8 -NoNewline
      Write-Host "[claude-rtl] CSS applied   : $label" -ForegroundColor Green
    }

    # Patch JS
    if ($jsBlock -and (Test-Path $js)) {
      $jsSrc = Get-Content $js -Raw -Encoding UTF8
      if ($jsSrc -match $Marker) {
        Write-Host "[claude-rtl] JS  already patched: $label" -ForegroundColor Green
      } else {
        if (-not (Test-Path $bakJs)) { Copy-Item $js $bakJs; Write-Host "[claude-rtl] JS  backed up : $label" -ForegroundColor DarkGray }
        Set-Content -Path $js -Value ($jsBlock + $jsSrc) -Encoding UTF8 -NoNewline
        Write-Host "[claude-rtl] JS  applied   : $label" -ForegroundColor Green
      }
    }
  }
  Write-Host ''
  Write-Host '[claude-rtl] Done! Reload: Ctrl+Shift+P -> Developer: Reload Window' -ForegroundColor Cyan
}

function Restore-Originals {
  $dirs = Find-ExtensionDirs
  foreach ($dir in $dirs) {
    $label  = Split-Path $dir -Leaf
    $css    = Join-Path $dir 'webview\index.css'
    $js     = Join-Path $dir 'webview\index.js'
    $bakCss = $css + '.crtl-bak'
    $bakJs  = $js  + '.crtl-bak'
    foreach ($pair in @(@($css, $bakCss), @($js, $bakJs))) {
      $f = $pair[0]; $b = $pair[1]
      if (Test-Path $b) {
        Copy-Item $b $f -Force; Remove-Item $b
        Write-Host "[claude-rtl] restored: $(Split-Path $f -Leaf) in $label" -ForegroundColor Cyan
      }
    }
  }
  Write-Host '[claude-rtl] Done. Reload VS Code / Cursor.' -ForegroundColor Cyan
}

function Start-Watcher {
  Write-Host '[claude-rtl] Watching for Claude Code updates... (Ctrl+C to stop)' -ForegroundColor Cyan
  $roots = @((Join-Path $env:USERPROFILE '.cursor\extensions'), (Join-Path $env:USERPROFILE '.vscode\extensions'))
  foreach ($root in $roots) {
    if (-not (Test-Path $root)) { continue }
    $w = New-Object System.IO.FileSystemWatcher
    $w.Path = $root; $w.Filter = '*.css'; $w.IncludeSubdirectories = $true; $w.EnableRaisingEvents = $true
    Register-ObjectEvent $w Changed -Action {
      $f = $Event.SourceEventArgs.FullPath
      if ($f -match 'anthropic\.claude-code' -and $f -match 'index\.css$') {
        if (-not ((Get-Content $f -Raw -Encoding UTF8) -match 'claude-rtl-payload-v1')) {
          Write-Host "[claude-rtl] Update detected, reapplying..." -ForegroundColor Yellow
          & "$using:ScriptDir\patch.ps1"
        }
      }
    } | Out-Null
  }
  try { while ($true) { Start-Sleep -Seconds 5 } } finally {}
}

if ($Status)  { Show-Status;       exit 0 }
if ($Restore) { Restore-Originals; exit 0 }
if ($Watch)   { Start-Watcher;     exit 0 }
Apply-Patch
