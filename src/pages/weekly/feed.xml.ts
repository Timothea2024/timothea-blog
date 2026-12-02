import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { getAllUnifiedPosts, getSiteConfig } from '../../lib/site';

export async function GET(context: APIContext) {
  const site = getSiteConfig();
  const { weeklyPosts } = await getAllUnifiedPosts();

  return rss({
    title: `${site.name} · 这世界周刊`,
    description: '记录今天，连接未来。每周整理遇见的人、事、书、物。',
    site: context.site ?? 'http://localhost:4321',
    items: weeklyPosts.map((post) => ({
      title: post.displayTitle,
      pubDate: post.date,
      description: post.summary,
      link: post.href,
    })),
    customData: '<language>zh-cn</language>',
  });
}
