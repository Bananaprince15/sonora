#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="/home/antigravity/sonora"
OUT_ARCHIVE="/home/antigravity/sonora-win11-transfer.tar.gz"

tar -czf "$OUT_ARCHIVE" \
  --exclude='sonora/node_modules' \
  --exclude='sonora/dist' \
  --exclude='sonora/src-tauri/target' \
  --exclude='sonora/.git' \
  --exclude='sonora/*.db' \
  --exclude='sonora/*.db-wal' \
  --exclude='sonora/*.db-shm' \
  -C /home/antigravity sonora

ls -lh "$OUT_ARCHIVE"
