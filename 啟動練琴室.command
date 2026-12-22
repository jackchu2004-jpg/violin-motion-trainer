#!/bin/zsh
cd "$(dirname "$0")"
if [ -d "$PWD/.runtime/node/bin" ]; then
  export PATH="$PWD/.runtime/node/bin:$PATH"
fi

echo "=================================================="
echo "🎻 ViolinMotion AI — 小提琴動作捕捉教練"
echo "=================================================="

if ! command -v node >/dev/null 2>&1; then
  echo "❌ 找不到 Node.js 執行環境。"
  echo "   請前往 https://nodejs.org 安裝 Node.js LTS 後再執行一次。"
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "📦 首次啟動，正在安裝相依套件 (npm install)..."
  npm install
fi

if curl -s http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then
  echo "✅ 已偵測到本機 Ollama 服務連線正常"
else
  echo "💡 提示：目前未偵測到啟動中的 Ollama（將自動使用內建離線規則教練）"
  echo "   若要啟用本機 Gemma 4，請另開終端機執行：ollama serve && ollama pull gemma4"
fi

echo ""
echo "🚀 正在啟動練琴室伺服器 (http://localhost:5173) ..."
(sleep 1.5 && open "http://localhost:5173") &
npm run dev
