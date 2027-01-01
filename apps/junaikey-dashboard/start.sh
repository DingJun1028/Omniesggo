#!/bin/bash
# JunAiKey Dashboard 快速啟動腳本

set -e

echo "🚀 JunAiKey 萬能系統儀表板"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

cd "$(dirname "$0")"

# 檢查依賴
if ! command -v pnpm &> /dev/null; then
    echo "❌ pnpm 未安裝"
    echo "   執行：npm install -g pnpm@12.16.1"
    exit 1
fi

# 檢查 node_modules
if [ ! -d "../../node_modules" ]; then
    echo "⚠️  檢測到未安裝依賴，開始執行 pnpm install..."
    cd ../..
    pnpm install --prefer-offline
    cd apps/junaikey-dashboard
fi

# 啟動開發伺服器
echo "✅ 啟動開發伺服器..."
echo "   訪問：http://localhost:3000"
echo ""
pnpm dev
