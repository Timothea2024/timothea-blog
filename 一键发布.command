#!/bin/bash
set -e

cd "$(dirname "$0")"

# 加载常见 Node 环境路径（Homebrew / nvm / fnm / Volta）
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$HOME/.fnm/current/bin:$PATH"
if [ -s "$HOME/.nvm/nvm.sh" ]; then
  export NVM_DIR="$HOME/.nvm"
  # shellcheck disable=SC1091
  . "$NVM_DIR/nvm.sh"
fi

echo "========================================"
echo "  Timothea · 这世界 — 一键同步与发布"
echo "========================================"
echo ""

if ! command -v npm >/dev/null 2>&1; then
  echo "[错误] 未找到 npm，请确认本机已安装 Node.js。"
  read -r -p "按回车键退出..."
  exit 1
fi

echo "[1/3] 正在从 Obsidian 同步周刊、随笔与微信读书书架..."
npm run sync
echo ""

if [ -z "$(git status --porcelain)" ]; then
  echo "[提示] 没有检测到新的文章或内容改动，无需重复发布。"
  echo ""
  read -r -p "按回车键关闭窗口..."
  exit 0
fi

echo "[2/3] 检测到以下变更，正在提交："
git status --short
echo ""

NOW="$(date '+%Y-%m-%d %H:%M')"
git add .
git commit -m "update: publish $NOW"
echo ""

echo "[3/3] 正在推送到 GitHub（Cloudflare 将在 1 分钟内自动更新线上网站）..."
git push
echo ""
echo "========================================"
echo "  发布完成！约 1 分钟后刷新 https://zheshijie.men 查看"
echo "========================================"
echo ""
read -r -p "按回车键关闭窗口..."
