# Timothea · 这世界

极简静态个人博客（Astro + Tailwind CSS v4），参考 `xiluluke.com` 的编号式布局与阅读质感，设计目标是**日常零改代码维护**。

## 日常怎么维护（基本不碰代码）

1. **发新周刊**：在 Obsidian 的 `笔记/Ref/周刊/` 写好并将 `状态` 设为 `已发布`，回到本项目目录运行：
   ```bash
   npm run sync
   ```
2. **改简介 / 联系方式 / 开关模块**：直接改 `src/data/site.yaml`。
3. **加书架**：直接往 `src/data/shelf.yaml` 末尾追加 4 行。
4. **改唱片墙**：直接改 `src/data/music.yaml`（默认链接到 `https://ilovenanjing.live/`）。
5. **加微信公众号二维码**：把图片存为 `public/images/wechat-qr.png`，再在 `src/data/site.yaml` 把 `wechatQr` 改为 `"/images/wechat-qr.png"`。

## 本地预览

首次运行前确保已安装 Node.js（推荐 Node 20+）：

```bash
npm install
npm run dev
```

打开终端显示的 `http://localhost:4321` 即可预览。

## 免费部署到 Cloudflare Pages

1. 在 GitHub 新建一个仓库，把本目录代码推送上去。
2. 登录 Cloudflare Dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**，选择你的仓库。
3. 构建命令填 `npm run build`，输出目录填 `dist`，点击部署即可。
4. 后续每次写完新文章，只需要执行 `npm run sync && git add . && git commit -m "update" && git push`，Cloudflare 会在约 30 秒内自动上线。
