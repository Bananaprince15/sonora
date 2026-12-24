<#
.SYNOPSIS
  SONORA Windows 11 x64 Preflight Check & Installer Build Script (NSIS .exe + WiX .msi)
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\windows-preflight.ps1
  powershell -ExecutionPolicy Bypass -File .\scripts\windows-preflight.ps1 -SignedUpdater
#>
param(
  [switch]$SkipTests,
  [switch]$SignedUpdater
)

$ErrorActionPreference = "Stop"

Write-Host "`n=== SONORA Windows 11 x64 Build Preflight ===" -ForegroundColor Cyan

# 1. Verify Node.js 20+
$nodeVer = (node -v).Trim()
Write-Host "Node.js: $nodeVer"

# 2. Verify Rust stable MSVC toolchain
$rustVer = (rustc -V).Trim()
$hostTriple = (rustc -vV | Select-String "host:").ToString().Trim()
Write-Host "Rust:    $rustVer ($hostTriple)"
if ($hostTriple -notmatch "x86_64-pc-windows-msvc") {
  Write-Warning "Active Rust host is not x86_64-pc-windows-msvc. Run: rustup default stable-x86_64-pc-windows-msvc"
}

# 3. Verify MSVC Build Tools (linker)
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
if (Test-Path $vswhere) {
  $vsPath = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
  if ($vsPath) {
    Write-Host "MSVC:    Found at $vsPath"
  } else {
    throw "Visual Studio C++ Build Tools (Desktop development with C++) not found. Install Build Tools for Visual Studio 2022."
  }
} else {
  Write-Warning "vswhere.exe not found — ensure Visual Studio C++ Build Tools are installed."
}

# 4. Verify WebView2 Runtime
$wv2 = Get-ItemProperty -Path "HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" -ErrorAction SilentlyContinue
if ($wv2) {
  Write-Host "WebView2: Installed (v$($wv2.pv))"
} else {
  Write-Warning "WebView2 Evergreen Runtime registry key not detected. Windows 11 normally includes it; NSIS bootstrapper will install it if missing."
}

# 5. Install npm dependencies
Write-Host "`n--- Installing npm dependencies ---" -ForegroundColor Yellow
npm ci

# 6. Run strict typecheck & automated tests
if (-not $SkipTests) {
  Write-Host "`n--- Running TypeScript, Vitest, and Rust tests ---" -ForegroundColor Yellow
  npm run typecheck
  npm test
  cargo test --manifest-path src-tauri/Cargo.toml
}

# 7. Build Windows 11 x64 NSIS (.exe) and WiX MSI (.msi) installers
Write-Host "`n--- Building SONORA Windows 11 x64 Installers (NSIS + MSI) ---" -ForegroundColor Yellow
if ($SignedUpdater) {
  if (-not $env:TAURI_SIGNING_PRIVATE_KEY) {
    throw "TAURI_SIGNING_PRIVATE_KEY environment variable must be set when using -SignedUpdater."
  }
  npm run tauri:build:win:signed
} else {
  npm run tauri:build:win
}

Write-Host "`n=== Build Complete ===" -ForegroundColor Green
Write-Host "NSIS (.exe): src-tauri\target\release\bundle\nsis\"
Write-Host "MSI  (.msi): src-tauri\target\release\bundle\msi\"
