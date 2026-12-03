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
  return readYaml<PhotosConfig>('photos.yaml');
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
