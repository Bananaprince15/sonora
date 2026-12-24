# SONORA — Windows 11 x64 Production Release & Build Guide

This guide covers transferring SONORA from the Linux workspace (`/home/antigravity/sonora`) to a Windows 11 x64 environment and generating verified **NSIS (`.exe`)** and **WiX (`.msi`)** installers.

> **Important Note on Cross-Compilation**: Tauri 2 Windows installers (NSIS `.exe`, WiX `.msi`, WebView2 linkage, WinRT SMTC, and MSVC static SQLite/WASAPI linkage) must be built on a native **Windows 11 x64** host or a **GitHub Actions `windows-latest` runner**. No Windows executable is claimed until generated and verified on Windows.

---

## 1. Windows 11 Production Capabilities Configured

| Capability | Implementation | Status |
|---|---|---|
| **Desktop Framework** | Tauri 2 (`2.13.1`) + WebView2 Evergreen (`downloadBootstrapper` fallback) | Configured |
| **Audio Backend** | `symphonia 0.5.5` (MP3/FLAC/WAV/OGG/M4A/ALAC/AIFF) + `cpal 0.15.3` (**Windows WASAPI**: `F32`, `I16`, `I32`, `U16`) + 10-band biquad DSP | Configured |
| **SQLite Persistence** | `rusqlite 0.32.1` (`bundled` SQLite 3 + FTS5 statically linked via MSVC) stored in `%LOCALAPPDATA%\sonora\sonora.db` | Configured |
| **Local Folder Access** | Native Windows Explorer folder picker (`tauri-plugin-dialog`) + `notify 6` (`ReadDirectoryChangesW` watcher) + Windows path validation | Configured |
| **Background Playback** | Windows System Tray icon + menu (`Show SONORA`, `Play / Pause`, `Next`, `Previous`, `Quit`) + Close-to-Tray interception | Configured |
| **System Media Keys & SMTC** | `souvlaki 0.8` WinRT SMTC bound to main window `HWND` + `tauri-plugin-global-shortcut` (`MediaPlayPause`, `MediaTrackNext`, `MediaTrackPrevious`, `MediaStop`) | Configured |
| **Native Notifications** | `tauri-plugin-notification` (Windows 11 Toast notifications on track change) | Configured |
| **App Icon & Branding** | Multi-resolution `src-tauri/icons/icon.ico` + `StoreLogo.png` + `Square*Logo.png` generated via `tauri icon` | Generated |
| **Installers & Uninstallation** | NSIS `.exe` (`installMode: "both"`, LZMA, Start Menu folder `"SONORA"`, Add/Remove Programs uninstaller) + WiX `.msi` (`en-US`) + audio/playlist file associations | Configured |
| **Automatic Updates** | `tauri-plugin-updater` wired via `updater_check` command + signed release overlay `src-tauri/tauri.windows.release.conf.json` | Ready for Signing Keys |

---

## 2. Transferring SONORA to Windows 11

### Option A — Git Repository (Recommended for GitHub Actions + Local Windows Builds)
1. Commit the workspace in `/home/antigravity/sonora` and push to your GitHub repository.
2. On Windows 11, clone it into a short path without spaces (avoids Windows MAX_PATH issues during MSVC builds):
   ```powershell
   git clone https://github.com/<your-org>/sonora.git C:\dev\sonora
   cd C:\dev\sonora
   ```

### Option B — Clean Transfer Archive (No `node_modules` or Linux `target/`)
A clean transfer archive can be created via `./scripts/export-transfer-bundle.sh` at `/home/antigravity/sonora-win11-transfer.tar.gz`. Copy it to Windows 11 and extract in PowerShell:
```powershell
mkdir C:\dev
tar -xzf sonora-win11-transfer.tar.gz -C C:\dev
cd C:\dev\sonora
```

---

## 3. Building Installers on Windows 11 x64 (Local Machine)

### Prerequisites
1. **Visual Studio 2022 Build Tools** with the **"Desktop development with C++"** workload (MSVC v143 + Windows 11 SDK).
2. **Rustup (MSVC stable toolchain)**:
   ```powershell
   winget install Rustlang.Rustup
   rustup default stable-x86_64-pc-windows-msvc
   ```
3. **Node.js 22 LTS**:
   ```powershell
   winget install OpenJS.NodeJS.LTS
   ```
4. **WebView2 Runtime**: Pre-installed on Windows 11.

### Build Command (Automated Preflight + Tests + NSIS & MSI)
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\windows-preflight.ps1
```
Or run manually:
```powershell
npm ci
npm run typecheck
npm test
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri:build:win
```

### Expected Output Installers
- **NSIS Installer (`.exe`)**: `src-tauri\target\release\bundle\nsis\SONORA_0.1.0_x64-setup.exe`
- **MSI Installer (`.msi`)**: `src-tauri\target\release\bundle\msi\SONORA_0.1.0_x64_en-US.msi`

---

## 4. Building via GitHub Actions (No Local Windows PC Needed)

The workflow [`.github/workflows/windows-release.yml`](../.github/workflows/windows-release.yml) runs on Microsoft's `windows-latest` x64 runner:
1. Push the repository to GitHub.
2. Open **Actions → Windows 11 Release Build (NSIS + MSI) → Run workflow** (or push a version tag such as `git tag v0.1.0 && git push origin v0.1.0`).
3. Download **`sonora-windows-11-x64-installers`** from the workflow run artifacts (containing both `.exe` and `.msi`).

---

## 5. Enabling Signed Automatic Updates & Code Signing (Production Release)

1. **Generate Tauri Updater Keypair** (run once, keep private key strictly in GitHub Secrets):
   ```powershell
   npx tauri signer generate -w %USERPROFILE%\.tauri\sonora.key
   ```
2. Paste the generated public key into `src-tauri/tauri.windows.release.conf.json` (`plugins.updater.pubkey`) and set your release manifest URL (`endpoints`).
3. Add `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to your GitHub Repository Secrets (or PowerShell environment) and build with:
   ```powershell
   npm run tauri:build:win:signed
   ```
4. **Optional Windows Authenticode Code Signing** (eliminates SmartScreen warnings): set `bundle.windows.certificateThumbprint` and `bundle.windows.timestampUrl` (e.g., `http://timestamp.digicert.com`) in `src-tauri/tauri.conf.json`.
