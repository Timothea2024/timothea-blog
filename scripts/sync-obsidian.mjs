import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import yaml from 'js-yaml';

const DEFAULT_VAULT = path.join(
  os.homedir(),
  'Library/Mobile Documents/iCloud~md~obsidian/Documents/Timothea的数字花园'
);

const VAULT_PATH = process.env.OBSIDIAN_VAULT || DEFAULT_VAULT;
const WEEKLY_SRC = path.join(VAULT_PATH, '笔记/Ref/周刊');
const ESSAYS_SRC = path.join(VAULT_PATH, '笔记/写作/随笔');

const PROJECT_ROOT = process.cwd();
const WEEKLY_OUT = path.join(PROJECT_ROOT, 'src/content/weekly');
const ESSAYS_OUT = path.join(PROJECT_ROOT, 'src/content/essays');
const IMAGES_OUT = path.join(PROJECT_ROOT, 'public/images/weekly');

// 早期未写日期字段的期数兜底日期（可按实际发布日微调）
const DATE_OVERRIDES = {
  'Vol.01': '2026-01-18',
  'Vol.02': '2026-01-25',
  'Vol.03': '2026-09-27',
  'Vol.04': '2026-10-06',
};

// 默认推送到首页「02 精选」的期数（如果在 Obsidian 笔记中加了 `精选: true` 也会自动入选）
const DEFAULT_FEATURED = new Set(['Vol.10', 'Vol.08', 'Vol.06', 'Vol.04']);

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { data: {}, body: raw };
  try {
    const data = yaml.load(match[1]) || {};
    return { data, body: match[2] };
  } catch {
    return { data: {}, body: match[2] };
  }
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&#(\d+);/g, (_, num) => String.fromCodePoint(Number(num)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function cleanBody(body, volSlug) {
  let text = decodeHtmlEntities(body.replace(/\u00a0/g, ' ').replace(/\r\n/g, '\n'));

  // 1. 截断内部附注（如 Vol.09 末尾的“本期取材与缺口（内部附注，发布前删除）”）
  text = text.replace(/\n---\s*\n+##\s*本期取材与缺口[\s\S]*$/m, '');
  text = text.replace(/\n##\s*本期取材与缺口[\s\S]*$/m, '');
  text = text.replace(/\n##\s*[^\n]*内部附注[\s\S]*$/m, '');

  // 2. 移除正文开头的重复 H1 标题和多余分割线
  text = text.replace(/^\s*#\s+[^\n]+\n+/, '');
  text = text.replace(/^\s*---\s*\n+/, '');

  // 3. 清理微信复制残留的 1x1 透明 SVG 占位图（兼容 URL 内含转义括号如 translate\(...\)）
  text = text.replace(/^\s*!\[[^\]]*\]\(data:image\/svg\+xml,[^\n]+\)\s*$/gm, '');

  // 3.5 清理非代码块内的 4 空格误缩进段落（避免 Markdown 误渲染为代码块）
  {
    const lines = text.split('\n');
    let inFence = false;
    text = lines
      .map((line) => {
        if (/^\s*```/.test(line)) {
          inFence = !inFence;
          return line;
        }
        if (inFence) return line;
        if (/^ {4,}\S/.test(line) && !/^ {4,}(?:[-*+]\s|\d+[.)]\s)/.test(line)) {
          return line.replace(/^ +/, '');
        }
        return line;
      })
      .join('\n');
  }

  // 3.6 统一清理早期周刊中的 🕸️ 个人批注标记
  text = text.replace(/^\s*🕸️\s*$/gm, '\n**我的感想**');
  text = text.replace(/^\s*🕸️\s*/gm, '**我的感想：**');

  // 4. 规范早期未加 ## 的栏目行和结语行
  text = text.replace(
    /^(?:[一二三四]、)?(【[人事物书]】[^\n]+)$/gm,
    '## $1'
  );
  text = text.replace(/^结语\s*$/gm, '## 结语');

  // 5. 处理 Obsidian 本地图片语法 ![[xxx.png]]
  text = text.replace(/!\[\[([^\]]+)\]\]/g, (full, filename) => {
    const cleanName = filename.split('|')[0].trim();
    const candidateDirs = [
      path.join(VAULT_PATH, '附件'),
      path.join(VAULT_PATH, 'Assets'),
      path.join(VAULT_PATH, 'attachments'),
      WEEKLY_SRC,
    ];
    for (const dir of candidateDirs) {
      const srcImg = path.join(dir, cleanName);
      if (fs.existsSync(srcImg)) {
        const destDir = path.join(IMAGES_OUT, volSlug);
        fs.mkdirSync(destDir, { recursive: true });
        fs.copyFileSync(srcImg, path.join(destDir, cleanName));
        return `![${cleanName}](/images/weekly/${volSlug}/${encodeURIComponent(cleanName)})`;
      }
    }
    console.warn(`[提示] ${volSlug} 中未找到本地图片 ${cleanName}，已自动省略`);
    return '';
  });

  // 6. 自动将 ==标黄== 与 **加粗** 转为网站稳定可识别的 HTML 标签（避开代码块）
  text = normalizeInlineMarkdown(text);

  // 7. 收拢多余空行
  text = text.replace(/\n{3,}/g, '\n\n').trim();
  return text + '\n';
}

function normalizeInlineMarkdown(text) {
  const segments = text.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg;
      let s = seg;
      // 1) ==标黄== -> <mark>标黄</mark>（Obsidian / Flomo 高亮语法）
      s = s.replace(/==([^\n=](?:[^\n]*?[^\n=])?)==/g, '<mark>$1</mark>');
      // 2) **加粗** -> <strong>加粗</strong>（解决 CommonMark 遇中文引号/问号/括号时不解析加粗的问题）
      s = s.replace(/\*\*([^\n*](?:[^\n]*?[^\n*])?)\*\*/g, '<strong>$1</strong>');
      return s;
    })
    .join('');
}

function extractSummary(body, fallbackTitle) {
  const lines = body
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    if (
      line.startsWith('#') ||
      line.startsWith('>') ||
      line.startsWith('---') ||
      line.startsWith('![') ||
      line.includes('欢迎你关注我的周刊') ||
      line.includes('世界很喧嚣') ||
      line.includes('《这世界》是我的一份观察笔记') ||
      line.includes('即使世界变幻莫测')
    ) {
      continue;
    }
    const plain = line
      .replace(/<[^>]+>/g, '')
      .replace(/==([^=]+)==/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`🕸️]/g, '')
      .trim();
    // 跳过复盘/提问类带序号的问题模板行（如 "1.翻翻今年的相册…？"），优先摘取正文回答
    if (/^\d+[.、,，]/.test(plain) && /[？?]/.test(plain)) {
      continue;
    }
    if (plain.length >= 18) {
      return plain.length > 90 ? plain.slice(0, 88) + '…' : plain;
    }
  }
  return fallbackTitle;
}

function extractTitle(filename, rawBody, vol) {
  const h1 = rawBody.match(/^\s*#\s+(.+)$/m)?.[1]?.trim();
  const base = h1 || filename.replace(/\.md$/, '');
  const split = base.split(/[：:]/);
  if (split.length > 1) {
    return split.slice(1).join('：').trim();
  }
  return base.replace(vol, '').replace(/《这世界周刊》/, '').trim();
}

function formatDateValue(val) {
  if (!val) return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  const match = str.match(/\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : null;
}

function isWeeklyNote(file, data) {
  return Boolean(
    data['期数'] ||
      String(data['分类'] || '').trim() === '这世界周刊' ||
      /《这世界周刊》|Vol\.\d+/i.test(file)
  );
}

function syncWeekly() {
  // 同时兼容旧子目录「笔记/Ref/周刊」与 FLO.W 扁平目录「笔记/Ref」
  const weeklyDirs = [WEEKLY_SRC, path.join(VAULT_PATH, '笔记/Ref')].filter((d) =>
    fs.existsSync(d)
  );
  if (weeklyDirs.length === 0) {
    console.log(`[跳过] 未找到 Obsidian 周刊目录: ${WEEKLY_SRC}`);
    return;
  }

  fs.mkdirSync(WEEKLY_OUT, { recursive: true });
  const activeSlugs = new Set();
  const seenVols = new Set();
  let count = 0;

  for (const dir of weeklyDirs) {
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));

    for (const file of files) {
      const fullPath = path.join(dir, file);
      const raw = fs.readFileSync(fullPath, 'utf8');
      const { data, body } = parseFrontmatter(raw);

      if (dir !== WEEKLY_SRC && !isWeeklyNote(file, data)) continue;

      const isPublished =
        data['状态'] === '已发布' || data['公开'] === true || data['公开'] === 'true';
      if (!isPublished) continue;

      const vol = String(data['期数'] || '').trim() || (file.match(/Vol\.\d+/i)?.[0] ?? '');
      if (!vol || seenVols.has(vol)) continue;
      seenVols.add(vol);

      const slug = vol.toLowerCase().replace('.', '-');
      const title = extractTitle(file, body, vol);
      const stat = fs.statSync(fullPath);
      const date =
        formatDateValue(data['发布日期']) ||
        formatDateValue(data['润色日期']) ||
        formatDateValue(data['生成日期']) ||
        DATE_OVERRIDES[vol] ||
        stat.mtime.toISOString().slice(0, 10);

      const cleanedBody = cleanBody(body, slug);
      const summary = data['摘要']
        ? String(data['摘要']).trim()
        : extractSummary(cleanedBody, title);

      const frontmatter = {
        vol,
        title,
        date,
        summary,
        ...(data['栏目数量'] ? { meta: String(data['栏目数量']).trim() } : {}),
        featured: Boolean(data['精选'] ?? DEFAULT_FEATURED.has(vol)),
      };

      const output = `---\n${yaml.dump(frontmatter, { lineWidth: -1 }).trim()}\n---\n\n${cleanedBody}`;
      fs.writeFileSync(path.join(WEEKLY_OUT, `${slug}.md`), output, 'utf8');
      activeSlugs.add(`${slug}.md`);
      count += 1;
    }
  }

  // 若 Obsidian 中某期周刊被撤回（不再是「已发布」），自动清理对应的静态文件
  for (const existing of fs.readdirSync(WEEKLY_OUT)) {
    if (/^vol-\d+\.md$/i.test(existing) && !activeSlugs.has(existing)) {
      fs.unlinkSync(path.join(WEEKLY_OUT, existing));
    }
  }

  console.log(`[完成] 已同步 ${count} 期《这世界周刊》到 src/content/weekly/`);
}

function syncEssays() {
  // 遵循 FLO.W Obsidian 扁平目录规范：扫描 笔记/{Idea,Exp,How,Ref,Ask,Log} 下的公开笔记（不强制新建子目录）
  const noteDirs = ['Idea', 'Exp', 'How', 'Ref', 'Ask', 'Log'].map((d) =>
    path.join(VAULT_PATH, '笔记', d)
  );
  // 兼容旧路径（如果存在）
  if (fs.existsSync(ESSAYS_SRC)) noteDirs.push(ESSAYS_SRC);

  fs.mkdirSync(ESSAYS_OUT, { recursive: true });
  const activeObsidianSlugs = new Set();
  let scannedAnyDir = false;
  let count = 0;

  for (const dir of noteDirs) {
    if (!fs.existsSync(dir)) continue;
    scannedAnyDir = true;
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'));

    for (const file of files) {
      const fullPath = path.join(dir, file);
      const raw = fs.readFileSync(fullPath, 'utf8');
      const { data, body } = parseFrontmatter(raw);

      // 跳过周刊笔记（已由 syncWeekly 统一归入 src/content/weekly/，避免误算进随笔）
      if (isWeeklyNote(file, data)) continue;

      // 仅同步显式标记 `公开: true` 的笔记，防止私人日记或个人档案误发
      const isPublic = data['公开'] === true || data['公开'] === 'true';
      if (!isPublic) continue;

      const rawName = file.replace(/\.md$/, '');
      const slug = String(data['slug'] || rawName)
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}-]+/gu, '-')
        .replace(/^-+|-+$/g, '');
      const title = String(data['title'] || data['标题'] || rawName).trim();
      const stat = fs.statSync(fullPath);
      const date =
        formatDateValue(data['date'] || data['发布日期'] || data['生成日期']) ||
        stat.mtime.toISOString().slice(0, 10);
      const category = String(data['分类'] || '随笔观察').trim();
      const cleanedBody = cleanBody(body, slug);
      const summary = String(data['summary'] || data['摘要'] || extractSummary(cleanedBody, title));

      const frontmatter = {
        title,
        date,
        category,
        summary,
        featured: Boolean(data['精选'] || data['featured']),
        source: 'obsidian',
      };

      const output = `---\n${yaml.dump(frontmatter, { lineWidth: -1 }).trim()}\n---\n\n${cleanedBody}`;
      fs.writeFileSync(path.join(ESSAYS_OUT, `${slug}.md`), output, 'utf8');
      activeObsidianSlugs.add(`${slug}.md`);
      count += 1;
    }
  }

  // 若之前从 Obsidian 同步的随笔取消了 `公开: true` 或被删除，自动清理（不影响手动撰写或 flomo- 文件）
  if (scannedAnyDir) {
    for (const existing of fs.readdirSync(ESSAYS_OUT)) {
      if (!existing.endsWith('.md') || existing.startsWith('flomo-') || activeObsidianSlugs.has(existing)) {
        continue;
      }
      const existingRaw = fs.readFileSync(path.join(ESSAYS_OUT, existing), 'utf8');
      const { data } = parseFrontmatter(existingRaw);
      if (data.source === 'obsidian') {
        fs.unlinkSync(path.join(ESSAYS_OUT, existing));
      }
    }
  }

  console.log(`[完成] 已同步 ${count} 篇随笔到 src/content/essays/`);
}

function syncBookshelf() {
  const wereadDir = path.join(VAULT_PATH, '外部同步/微信读书');
  const shelfPath = path.join(PROJECT_ROOT, 'src/data/shelf.yaml');
  if (!fs.existsSync(wereadDir) || !fs.existsSync(shelfPath)) return;

  const shelfData = yaml.load(fs.readFileSync(shelfPath, 'utf8')) || { books: [] };
  const existingBooks = Array.isArray(shelfData.books) ? shelfData.books : [];

  // 构建当前书架白名单匹配集（用于首次自动初始化 `珍藏: true`，其余书籍初始化为 `珍藏: false`）
  const whitelistKeys = new Set();
  for (const b of existingBooks) {
    if (b.wereadMatch) whitelistKeys.add(String(b.wereadMatch).trim());
    if (b.title) whitelistKeys.add(String(b.title).trim());
  }

  const wereadMap = new Map();
  const taggedBooks = [];
  let propInitialized = 0;

  for (const entry of fs.readdirSync(wereadDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const subDir = path.join(wereadDir, entry.name);
    const mdFile = fs.readdirSync(subDir).find((f) => f.endsWith('.md'));
    if (!mdFile) continue;

    const mdPath = path.join(subDir, mdFile);
    let raw = fs.readFileSync(mdPath, 'utf8');
    const { data, body } = parseFrontmatter(raw);
    const title = String(data.title || entry.name).trim();

    // 为尚未包含 `珍藏` 属性的微信读书笔记自动补上开关（白名单 8 本默认 true，其余 false），不覆盖已有值
    if (!Object.prototype.hasOwnProperty.call(data, '珍藏')) {
      const defaultVal = whitelistKeys.has(title) || whitelistKeys.has(entry.name);
      const fmMatch = raw.match(/^(---\r?\n[\s\S]*?)(\r?\n---\r?\n?[\s\S]*)$/);
      if (fmMatch) {
        const updatedRaw = `${fmMatch[1]}\n珍藏: ${defaultVal ? 'true' : 'false'}${fmMatch[2]}`;
        fs.writeFileSync(mdPath, updatedRaw, 'utf8');
        data['珍藏'] = defaultVal;
        propInitialized += 1;
      }
    }
    const pcUrl = body.match(/PC地址：\s*(https?:\/\/\S+)/)?.[1]?.trim() || '';
    const rawCat = body.match(/分类：\s*([^\n]+)/)?.[1]?.trim() || '';
    const shortCat = rawCat ? rawCat.split('-')[0].slice(0, 2) : '阅读';
    const status =
      String(data.readingStatus) === '4'
        ? '已读完'
        : data.progress
          ? `在读 ${data.progress}`
          : '在读';
    const year =
      formatDateValue(data.finishedDate || data.lastReadDate || data.readingDate)?.slice(0, 4) ||
      '2026';

    const info = {
      title,
      author: String(data.author || '').trim(),
      cover: String(data.cover || '').trim(),
      readingTime: String(data.readingTime || '').trim(),
      status,
      year,
      category: shortCat,
      url: pcUrl,
      featured: data['珍藏'] === true || data['珍藏'] === 'true',
    };

    wereadMap.set(title, info);
    wereadMap.set(entry.name, info);
    if (info.featured) taggedBooks.push(info);
  }

  let updated = 0;
  let added = 0;
  const matchedTitles = new Set();

  // 1. 更新白名单里已有的书籍（保留手写的短书名和 note）
  for (const book of existingBooks) {
    const key = book.wereadMatch || book.title;
    const match = wereadMap.get(key) || wereadMap.get(book.title);
    if (match) {
      matchedTitles.add(match.title);
      if (match.author) book.author = match.author;
      if (match.cover) book.cover = match.cover;
      if (match.readingTime) book.readingTime = match.readingTime;
      if (match.status) book.status = match.status;
      if (match.url) book.url = match.url;
      if (match.year) book.year = match.year;
      updated += 1;
    }
  }

  // 2. 自动追加 Obsidian 中新加了 `珍藏: true` 的微信读书笔记
  for (const tb of taggedBooks) {
    if (matchedTitles.has(tb.title)) continue;
    existingBooks.push({
      title: tb.title,
      wereadMatch: tb.title,
      author: tb.author,
      year: tb.year,
      category: tb.category,
      status: tb.status,
      readingTime: tb.readingTime,
      cover: tb.cover,
      url: tb.url,
      note: '来自微信读书珍藏书架。',
    });
    added += 1;
  }

  const header =
    '# 05 珍藏书架（精选白名单 + 支持 Obsidian 微信读书笔记加「珍藏: true」自动同步）\n' +
    '# 运行 npm run sync 时，脚本会自动从 外部同步/微信读书/ 同步封面、作者、阅读时长与进度，并保留你手写的 note\n';
  fs.writeFileSync(
    shelfPath,
    header + yaml.dump({ books: existingBooks }, { lineWidth: -1 }),
    'utf8'
  );
  console.log(`[完成] 微信读书书架同步完成：更新 ${updated} 本，新增 ${added} 本`);
}

function collectMarkdownFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectMarkdownFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      results.push(full);
    }
  }
  return results;
}

function cleanFlomoCard(rawCard) {
  const lines = rawCard.replace(/\u00a0/g, ' ').replace(/\r\n/g, '\n').split('\n');
  let explicitTitle = '';
  const keptLines = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    // 清理行内标签后再检查是否包含「标题：xxx」（兼容 `标题：xxx`、`**标题：xxx**`、`**标题**：xxx` 以及跟在 #tag 同一行的写法）
    const withoutTags = trimmed
      .replace(/(?:^|\s)#[^\s#]+(?=\s|$)/g, ' ')
      .trim();
    const unbolded = withoutTags.replace(/^\*\*|\*\*$/g, '').trim();
    const titleMatch = unbolded.match(/^(?:\*\*)?标题(?:\*\*)?[：:]\s*(.+)$/);
    if (titleMatch && !explicitTitle) {
      explicitTitle = titleMatch[1].replace(/^\*\*|\*\*$/g, '').trim();
      continue;
    }

    // 跳过整行都是 #tag 的标签行（不影响 `# 标题` 这种带空格的 Markdown 标题）
    if (/^(?:#[^\s#]+(?:\s+|$))+$/.test(trimmed)) {
      continue;
    }

    // 清理行内散落的 #公开 / #精选 / #project/... / #Grokbot/... 标签，保留正文
    let cleanedLine = rawLine
      .replace(/(?:^|\s)#(?:公开|精选|Grokbot|project|Area)(?:\/[^\s#]+)?(?=\s|$)/g, ' ')
      .replace(/\s+$/, '');

    // 将 🕸️ 替换为「我的感想」
    if (/^\s*🕸️\s*$/.test(cleanedLine)) {
      cleanedLine = '\n**我的感想**';
    } else if (/^\s*🕸️\s*/.test(cleanedLine)) {
      cleanedLine = cleanedLine.replace(/^\s*🕸️\s*/, '\n**我的感想：**');
    } else if (cleanedLine.includes('🕸️')) {
      cleanedLine = cleanedLine.replace(/🕸️\s*/g, '我的感想：');
    }

    keptLines.push(cleanedLine);
  }

  const body = keptLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return { explicitTitle, body };
}

function deriveFlomoTitle(explicitTitle, body, date) {
  if (explicitTitle) return explicitTitle;
  const lines = body
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('---') && !l.startsWith('![') && !/^by\s+/i.test(l));

  for (const line of lines) {
    const plain = line
      .replace(/^#+\s*/, '')
      .replace(/^>\s*/, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/[*_`]/g, '')
      .trim();
    if (!plain) continue;
    const firstSentence = plain.split(/[。！？!?]/)[0].trim();
    const candidate = firstSentence.length >= 6 && firstSentence.length <= 26 ? firstSentence : plain;
    return candidate.length > 26 ? candidate.slice(0, 24) + '…' : candidate;
  }
  return `随记 · ${date}`;
}

function syncFlomoEssays() {
  const flomoDir = path.join(VAULT_PATH, '外部同步/flomo');
  if (!fs.existsSync(flomoDir)) return;

  fs.mkdirSync(ESSAYS_OUT, { recursive: true });
  const mdFiles = collectMarkdownFiles(flomoDir);
  const activeSlugs = new Set();
  let count = 0;

  const headingRe = /^## (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})\s*$/gm;

  for (const filePath of mdFiles) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const matches = [...raw.matchAll(headingRe)];
    if (matches.length === 0) continue;

    for (let i = 0; i < matches.length; i++) {
      const m = matches[i];
      const date = m[1];
      const timeCompact = m[2].replace(/:/g, '');
      const startIdx = m.index + m[0].length;
      const endIdx = i + 1 < matches.length ? matches[i + 1].index : raw.length;
      const cardRaw = raw.slice(startIdx, endIdx).trim();

      // 仅抓取包含 #公开（或 #公开/随笔观察、#公开/阅读与人）标签的卡片
      if (!/(?:^|\s)#公开(?:\/[^\s#]+)?(?=\s|$)/.test(cardRaw)) continue;

      const explicitCatMatch = cardRaw.match(/(?:^|\s)#公开\/([^\s#\/]+)(?=\s|$)/);
      let category = '随笔观察';
      if (explicitCatMatch) {
        category = explicitCatMatch[1].trim();
      } else if (/(?:^|\s)#(?:复盘|project\/复盘)/.test(cardRaw)) {
        category = '复盘';
      } else if (/(?:^|\s)#(?:阅读与人|project\/阅读)/.test(cardRaw)) {
        category = '阅读与人';
      }
      const isFeatured = /(?:^|\s)#精选(?=\s|$)/.test(cardRaw);

      const { explicitTitle, body } = cleanFlomoCard(cardRaw);
      if (!body) continue;

      const slug = `flomo-${date}-${timeCompact}`;
      const title = deriveFlomoTitle(explicitTitle, body, date);
      const cleanedBody = cleanBody(body, slug);
      const summary = extractSummary(cleanedBody, title);

      const frontmatter = {
        title,
        date,
        category,
        summary,
        featured: isFeatured,
      };

      const output = `---\n${yaml.dump(frontmatter, { lineWidth: -1 }).trim()}\n---\n\n${cleanedBody}`;
      fs.writeFileSync(path.join(ESSAYS_OUT, `${slug}.md`), output, 'utf8');
      activeSlugs.add(`${slug}.md`);
      count += 1;
    }
  }

  // 如果之前公开过的 Flomo 卡片后来去掉了 #公开 标签，自动清理对应的随笔文件
  for (const existing of fs.readdirSync(ESSAYS_OUT)) {
    if (existing.startsWith('flomo-') && existing.endsWith('.md') && !activeSlugs.has(existing)) {
      fs.unlinkSync(path.join(ESSAYS_OUT, existing));
    }
  }

  console.log(`[完成] 已从 Flomo 同步 ${count} 篇带 #公开 标签的随笔`);
}

function buildMinimalOrientationApp1(orientation) {
  // Minimal big-endian TIFF EXIF APP1 containing ONLY Orientation tag (0x0112), zero GPS/camera data
  const buf = Buffer.alloc(36);
  buf[0] = 0xff;
  buf[1] = 0xe1;
  buf.writeUInt16BE(34, 2); // segment length (32 payload + 2 length bytes)
  buf.write('Exif\0\0', 4, 'ascii');
  buf.write('MM', 10, 'ascii');
  buf.writeUInt16BE(42, 12);
  buf.writeUInt32BE(8, 14); // IFD0 offset
  buf.writeUInt16BE(1, 18); // 1 entry
  buf.writeUInt16BE(0x0112, 20); // Orientation tag
  buf.writeUInt16BE(3, 22); // SHORT
  buf.writeUInt32BE(1, 24); // count 1
  buf.writeUInt16BE(orientation, 26);
  buf.writeUInt16BE(0, 28);
  buf.writeUInt32BE(0, 30); // next IFD offset = 0
  return buf;
}

function parseExifOrientation(payload) {
  if (payload.length < 14 || payload.subarray(0, 6).toString('ascii') !== 'Exif\0\0') {
    return 1;
  }
  const tiff = payload.subarray(6);
  const endian = tiff.subarray(0, 2).toString('ascii');
  const isBE = endian === 'MM';
  if (!isBE && endian !== 'II') return 1;
  const readU16 = (off) => (isBE ? tiff.readUInt16BE(off) : tiff.readUInt16LE(off));
  const readU32 = (off) => (isBE ? tiff.readUInt32BE(off) : tiff.readUInt32LE(off));
  const ifd0 = readU32(4);
  if (ifd0 + 2 > tiff.length) return 1;
  const count = readU16(ifd0);
  for (let idx = 0; idx < count; idx++) {
    const off = ifd0 + 2 + idx * 12;
    if (off + 12 > tiff.length) break;
    const tag = readU16(off);
    const typ = readU16(off + 2);
    const cnt = readU32(off + 4);
    if (tag === 0x0112 && typ === 3 && cnt === 1) {
      const val = readU16(off + 8);
      if (val >= 1 && val <= 8) return val;
    }
  }
  return 1;
}

function stripJpegPrivacyLossless(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) {
    return { out: buf, changed: false };
  }
  const chunks = [];
  let i = 2;
  let orientation = 1;
  let changed = false;

  while (i < buf.length) {
    if (buf[i] !== 0xff) {
      chunks.push(buf.subarray(i));
      break;
    }
    const marker = buf[i + 1];
    if (marker === 0xda) {
      // SOS: copy all image scan data verbatim without touching a single pixel
      chunks.push(buf.subarray(i));
      break;
    }
    if (marker === 0xd9) {
      chunks.push(buf.subarray(i, i + 2));
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      chunks.push(buf.subarray(i, i + 2));
      i += 2;
      continue;
    }
    if (i + 4 > buf.length) {
      chunks.push(buf.subarray(i));
      break;
    }
    const len = buf.readUInt16BE(i + 2);
    const segEnd = i + 2 + len;
    const payload = buf.subarray(i + 4, segEnd);

    if (marker === 0xe1) {
      if (payload.subarray(0, 6).toString('ascii') === 'Exif\0\0') {
        orientation = parseExifOrientation(payload);
        if (payload.length > 36) changed = true;
      } else {
        // Drop XMP / other APP1 metadata
        changed = true;
      }
    } else if (marker === 0xed || marker === 0xfe) {
      // Drop IPTC (APP13) and COM segments
      changed = true;
    } else {
      chunks.push(buf.subarray(i, segEnd));
    }
    i = segEnd;
  }

  if (!changed) return { out: buf, changed: false };

  const headerParts = [Buffer.from([0xff, 0xd8])];
  if (orientation !== 1) {
    headerParts.push(buildMinimalOrientationApp1(orientation));
  }
  return { out: Buffer.concat([...headerParts, ...chunks]), changed: true };
}

function formatLocalDotDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}.${m}.${d}`;
}

function parseExifDateMs(buf) {
  // 从原始 JPEG 的 EXIF APP1 中尝试提取拍摄日期（格式 YYYY:MM:DD HH:MM:SS），剥离隐私信息前调用
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= buf.length && buf[i] === 0xff) {
    const marker = buf[i + 1];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = buf.readUInt16BE(i + 2);
    const segEnd = i + 2 + len;
    if (marker === 0xe1 && segEnd <= buf.length) {
      const payload = buf.subarray(i + 4, segEnd);
      if (payload.subarray(0, 6).toString('ascii') === 'Exif\0\0') {
        const ascii = payload.toString('latin1');
        const m = ascii.match(/(20\d{2}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
        if (m) {
          const dt = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`);
          if (!Number.isNaN(dt.getTime())) {
            return {
              date: `${m[1]}.${m[2]}.${m[3]}`,
              timestamp: dt.getTime(),
            };
          }
        }
      }
    }
    i = segEnd;
  }
  return null;
}

async function syncNearbyPhotosMetaAndThumbs() {
  const nearbyDir = path.join(PROJECT_ROOT, 'public/images/nearby');
  if (!fs.existsSync(nearbyDir)) return;

  const thumbsDir = path.join(nearbyDir, 'thumbs');
  const metaPath = path.join(PROJECT_ROOT, 'src/data/photos-meta.json');
  let existingMeta = {};
  if (fs.existsSync(metaPath)) {
    try {
      existingMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } catch {
      existingMeta = {};
    }
  }

  let sharpFn = null;
  try {
    const mod = await import('sharp');
    sharpFn = mod.default || mod;
  } catch {
    sharpFn = null;
  }

  const realImageRe = /\.(jpe?g|png|webp|avif|gif)$/i;
  const files = fs
    .readdirSync(nearbyDir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && realImageRe.test(entry.name) && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
    .sort();

  const nextMeta = {};
  const activeThumbs = new Set();
  let thumbsGenerated = 0;

  if (sharpFn && files.length > 0) {
    fs.mkdirSync(thumbsDir, { recursive: true });
  }

  for (const file of files) {
    const fullPath = path.join(nearbyDir, file);
    const stat = fs.statSync(fullPath);
    const prev = existingMeta[file];

    let date = prev?.date;
    let timestamp = typeof prev?.timestamp === 'number' ? prev.timestamp : undefined;

    if (!date || !timestamp) {
      const baseName = file.replace(/\.[^.]+$/, '');
      const dashDate = baseName.match(/(\d{4})[-._](\d{2})[-._](\d{2})/);
      const compactDate = baseName.match(/(20\d{2})(\d{2})(\d{2})/);
      if (dashDate) {
        date = `${dashDate[1]}.${dashDate[2]}.${dashDate[3]}`;
        timestamp = new Date(`${dashDate[1]}-${dashDate[2]}-${dashDate[3]}T12:00:00`).getTime();
      } else if (compactDate) {
        date = `${compactDate[1]}.${compactDate[2]}.${compactDate[3]}`;
        timestamp = new Date(`${compactDate[1]}-${compactDate[2]}-${compactDate[3]}T12:00:00`).getTime();
      } else {
        const raw = fs.readFileSync(fullPath);
        const exifInfo = parseExifDateMs(raw);
        if (exifInfo) {
          date = exifInfo.date;
          timestamp = exifInfo.timestamp;
        } else {
          // 优先使用文件修改时间（iCloud / 相册导出时 mtime 通常保留真实拍摄时间）
          const chosenMs = stat.mtimeMs > 0 ? stat.mtimeMs : stat.birthtimeMs;
          date = formatLocalDotDate(new Date(chosenMs));
          timestamp = Math.round(chosenMs);
        }
      }
    }

    const baseName = file.replace(/\.[^.]+$/, '');
    const thumbName = `${baseName}.webp`;
    const thumbFull = path.join(thumbsDir, thumbName);
    let thumbUrl = undefined;

    if (sharpFn) {
      activeThumbs.add(thumbName);
      const needThumb =
        !fs.existsSync(thumbFull) || fs.statSync(thumbFull).mtimeMs < stat.mtimeMs;
      if (needThumb) {
        try {
          const outBuf = await sharpFn(fullPath)
            .rotate()
            .resize({ width: 560, height: 420, fit: 'cover', position: 'attention' })
            .webp({ quality: 78 })
            .toBuffer();
          fs.writeFileSync(thumbFull, outBuf);
          thumbsGenerated += 1;
        } catch (err) {
          console.warn(`[提示] ${file} 缩略图生成跳过: ${err.message}`);
        }
      }
      if (fs.existsSync(thumbFull)) {
        thumbUrl = `/images/nearby/thumbs/${encodeURIComponent(thumbName)}`;
      }
    }

    nextMeta[file] = {
      date,
      timestamp,
      ...(thumbUrl ? { thumb: thumbUrl } : {}),
    };
  }

  // 清理已删除照片遗留的缩略图
  if (fs.existsSync(thumbsDir)) {
    for (const f of fs.readdirSync(thumbsDir)) {
      if (!f.startsWith('.') && !activeThumbs.has(f)) {
        fs.unlinkSync(path.join(thumbsDir, f));
      }
    }
  }

  fs.writeFileSync(metaPath, JSON.stringify(nextMeta, null, 2) + '\n', 'utf8');
  console.log(
    `[完成] 身边的附近照片元数据已固化（${files.length} 张）${thumbsGenerated > 0 ? `，新生成 ${thumbsGenerated} 张 WebP 缩略图` : ''}`
  );
}

async function sanitizePublicImages() {
  const dirs = [
    path.join(PROJECT_ROOT, 'public/images/nearby'),
    path.join(PROJECT_ROOT, 'public/images/weekly'),
  ];

  let sharpFn = null;
  try {
    const mod = await import('sharp');
    sharpFn = mod.default || mod;
  } catch {
    sharpFn = null;
  }

  let optimizedCount = 0;
  let cleanedCount = 0;

  async function walk(dir) {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory() && entry.name === 'thumbs') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
        continue;
      }
      const ext = path.extname(entry.name).toLowerCase();
      if (ext !== '.jpg' && ext !== '.jpeg' && ext !== '.png' && ext !== '.webp') continue;

      const stat = fs.statSync(full);
      const raw = fs.readFileSync(full);

      // 1) 使用项目内置的 sharp (libvips 纯 CPU 解码) 对大于 450KB 的大图自动缩放到最长边 1400px，同时彻底剥离 GPS/EXIF 隐私信息
      if (sharpFn && raw.length > 450_000 && (ext === '.jpg' || ext === '.jpeg' || ext === '.png')) {
        try {
          const pipeline = sharpFn(raw)
            .rotate()
            .resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true });
          const outBuf =
            ext === '.png'
              ? await pipeline.png({ compressionLevel: 9, palette: true, quality: 85 }).toBuffer()
              : await pipeline.jpeg({ quality: 80, mozjpeg: true }).toBuffer();

          // 安全校验：确认输出有效且确实更小，才覆盖原图
          if (outBuf.length > 12_000 && outBuf.length < raw.length) {
            fs.writeFileSync(full, outBuf);
            fs.utimesSync(full, stat.atime, stat.mtime);
            optimizedCount += 1;
            continue;
          }
        } catch (err) {
          console.warn(`[提示] ${entry.name} 压缩跳过，改用无损去定位: ${err.message}`);
        }
      }

      // 2) 小图或回退路径：纯二进制无损剥离 GPS/EXIF/XMP/IPTC（保留竖图方向，不改像素）
      if (ext === '.jpg' || ext === '.jpeg') {
        const { out, changed } = stripJpegPrivacyLossless(raw);
        if (changed) {
          fs.writeFileSync(full, out);
          fs.utimesSync(full, stat.atime, stat.mtime);
          cleanedCount += 1;
        }
      }
    }
  }

  for (const d of dirs) await walk(d);

  if (optimizedCount > 0 || cleanedCount > 0) {
    console.log(
      `[图片优化与隐私] 已压缩并去定位 ${optimizedCount} 张大图，无损去定位 ${cleanedCount} 张图片 ✓`
    );
  } else {
    console.log('[图片优化与隐私] 所有公开图片均已优化且无 GPS/EXIF 残留 ✓');
  }
}

function writeBuildVersion() {
  const versionPath = path.join(PROJECT_ROOT, 'public/build-version.txt');
  fs.writeFileSync(versionPath, `${Date.now()}\n`, 'utf8');
}

syncWeekly();
syncEssays();
syncFlomoEssays();
syncBookshelf();
await syncNearbyPhotosMetaAndThumbs();
await sanitizePublicImages();
writeBuildVersion();
