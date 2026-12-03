import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { getCollection } from 'astro:content';

export interface SiteConfig {
  name: string;
  siteTitle: string;
  siteDescription: string;
  sinceYear: number;
  avatar?: string;
  avatarGrayscale?: boolean;
  hero: {
    greeting: string;
    paragraphs: string[];
    tagline: string;
  };
  modules: {
    latest: boolean;
    featured: boolean;
    nearby?: boolean;
    music: boolean;
    topics: boolean;
    bookshelf: boolean;
    contact: boolean;
  };
  topics: Array<{
    key: string;
    name: string;
    href: string;
    description: string;
  }>;
  contact: {
    email: string;
    emailNote: string;
    xHandle: string;
    xUrl: string;
    xNote: string;
    githubHandle: string;
    githubUrl: string;
    wechatName: string;
    wechatDesc: string;
    wechatQr: string;
  };
  nav: Array<{ label: string; href: string }>;
}

export interface BookItem {
  title: string;
  author: string;
  year: string;
  category: string;
  note: string;
  cover?: string;
  readingTime?: string;
  status?: string;
  url?: string;
  wereadMatch?: string;
}

export interface MusicTrack {
  title: string;
  duration?: string;
  audio?: string;
}

export interface MusicRecord {
  id: string;
  title: string;
  artist: string;
  year: string;
  accent: string;
  cover: string;
  note?: string;
  url?: string;
  tracks: MusicTrack[];
}

export interface MusicConfig {
  stationUrl?: string;
  stationLabel?: string;
  records: MusicRecord[];
}

export interface UnifiedPost {
  id: string;
  type: 'weekly' | 'essay';
  typeLabel: string;
  vol?: string;
  category?: string;
  title: string;
  displayTitle: string;
  date: Date;
  summary: string;
  meta?: string;
  featured: boolean;
  href: string;
  charCount: number;
}

function readYaml<T>(relativePath: string): T {
  const fullPath = path.join(process.cwd(), 'src', 'data', relativePath);
  const raw = fs.readFileSync(fullPath, 'utf8');
  return yaml.load(raw) as T;
}

export function getSiteConfig(): SiteConfig {
  return readYaml<SiteConfig>('site.yaml');
}

export function getBookshelf(): BookItem[] {
  const data = readYaml<{ books: BookItem[] }>('shelf.yaml');
  return data.books ?? [];
}

export interface PhotoItem {
  src: string;
  date: string;
  location?: string;
  caption: string;
}

export interface PhotosConfig {
  subtitle?: string;
  photos: PhotoItem[];
}

export function getMusicConfig(): MusicConfig {
  return readYaml<MusicConfig>('music.yaml');
}

export function getPhotosConfig(): PhotosConfig {
  const yamlConfig = readYaml<PhotosConfig>('photos.yaml');
  const nearbyDir = path.join(process.cwd(), 'public', 'images', 'nearby');
  if (!fs.existsSync(nearbyDir)) {
    return yamlConfig;
  }

  const realImageRe = /\.(jpe?g|png|webp|avif|gif)$/i;
  const realFiles = fs
    .readdirSync(nearbyDir)
    .filter((f) => realImageRe.test(f) && !f.startsWith('.'));

  // 只要 public/images/nearby/ 里放了真实照片，就自动扫描展示，无需手动编辑 photos.yaml
  if (realFiles.length === 0) {
    return yamlConfig;
  }

  // 如果 photos.yaml 里对某张照片补充了说明，按文件名或路径合并保留
  const metaBySrc = new Map<string, PhotoItem>();
  for (const item of yamlConfig.photos ?? []) {
    metaBySrc.set(item.src, item);
    metaBySrc.set(path.basename(item.src), item);
  }

  const autoPhotos: Array<PhotoItem & { _sortKey: number }> = realFiles.map((file) => {
    const fullPath = path.join(nearbyDir, file);
    const stat = fs.statSync(fullPath);
    const src = `/images/nearby/${encodeURIComponent(file)}`;
    const override = metaBySrc.get(src) || metaBySrc.get(`/images/nearby/${file}`) || metaBySrc.get(file);

    // 优先从文件名提取日期（如 2026-11-24 或 20261124），否则使用文件时间
    const baseName = file.replace(/\.[^.]+$/, '');
    const dashDate = baseName.match(/(\d{4})[-._](\d{2})[-._](\d{2})/);
    const compactDate = baseName.match(/(20\d{2})(\d{2})(\d{2})/);
    const d = stat.birthtimeMs > 0 ? new Date(stat.birthtimeMs) : new Date(stat.mtimeMs);
    const inferredDate = dashDate
      ? `${dashDate[1]}.${dashDate[2]}.${dashDate[3]}`
      : compactDate
        ? `${compactDate[1]}.${compactDate[2]}.${compactDate[3]}`
        : formatDate(d);

    // 如果文件名本身是中文或有意义的短语（非 IMG_1234 / UUID 等相机默认编号），自动当作短注
    const cleanedName = baseName
      .replace(/(20\d{2})[-._]?(\d{2})[-._]?(\d{2})[-._\s]*/, '')
      .trim();
    const looksLikeCameraId =
      !cleanedName ||
      /^(img|dsc|pxl|mmexport|wx_camera|wechatimg|screenshot|photo|image|pic|微信图片)[-_\s0-9a-f]*$/i.test(cleanedName) ||
      /^[0-9a-f-]{16,}$/i.test(cleanedName);
    const inferredCaption = looksLikeCameraId ? '' : cleanedName;

    return {
      src,
      date: override?.date || inferredDate,
      location: override?.location || '',
      caption: override?.caption ?? inferredCaption,
      _sortKey: stat.mtimeMs,
    };
  });

  autoPhotos.sort((a, b) => b._sortKey - a._sortKey);

  return {
    subtitle: yamlConfig.subtitle,
    photos: autoPhotos.map(({ _sortKey, ...rest }) => rest),
  };
}

export function countChars(text: string): number {
  const cleaned = text
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[.*?\]\(.*?\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*_`~\-\s]/g, '');
  return cleaned.length;
}

export function formatDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}.${m}.${d}`;
}

export function formatShortDate(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${m}.${d}`;
}

export function formatWordCount(chars: number): string {
  if (chars >= 10000) {
    return `${(chars / 10000).toFixed(1)} 万字`;
  }
  return `${chars.toLocaleString('zh-CN')} 字`;
}

export async function getAllUnifiedPosts() {
  const [weeklyEntries, essayEntries] = await Promise.all([
    getCollection('weekly', ({ data }) => !data.draft),
    getCollection('essays', ({ data }) => !data.draft),
  ]);

  const weeklyPosts: UnifiedPost[] = weeklyEntries.map((entry) => ({
    id: entry.id,
    type: 'weekly',
    typeLabel: '周刊',
    vol: entry.data.vol,
    category: '这世界周刊',
    title: entry.data.title,
    displayTitle: `${entry.data.vol} · ${entry.data.title}`,
    date: entry.data.date,
    summary: entry.data.summary,
    meta: entry.data.meta,
    featured: entry.data.featured,
    href: `/weekly/${entry.id}`,
    charCount: countChars(entry.body ?? ''),
  }));

  const essayPosts: UnifiedPost[] = essayEntries.map((entry) => ({
    id: entry.id,
    type: 'essay',
    typeLabel: entry.data.category,
    category: entry.data.category,
    title: entry.data.title,
    displayTitle: entry.data.title,
    date: entry.data.date,
    summary: entry.data.summary,
    featured: entry.data.featured,
    href: `/essays/${entry.id}`,
    charCount: countChars(entry.body ?? ''),
  }));

  const allPosts = [...weeklyPosts, ...essayPosts].sort(
    (a, b) => b.date.getTime() - a.date.getTime()
  );

  const totalChars = allPosts.reduce((sum, p) => sum + p.charCount, 0);
  const latestDate = allPosts[0]?.date ?? new Date();

  return {
    allPosts,
    weeklyPosts: weeklyPosts.sort((a, b) => b.date.getTime() - a.date.getTime()),
    essayPosts: essayPosts.sort((a, b) => b.date.getTime() - a.date.getTime()),
    featuredPosts: allPosts.filter((p) => p.featured).slice(0, 4),
    totalPosts: allPosts.length,
    totalChars,
    latestDate,
  };
}
