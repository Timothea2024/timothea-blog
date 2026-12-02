import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { getAllUnifiedPosts, getSiteConfig } from '../lib/site';

export async function GET(context: APIContext) {
  const site = getSiteConfig();
  const { allPosts } = await getAllUnifiedPosts();

  return rss({
    title: site.siteTitle,
    description: site.siteDescription,
    site: context.site ?? 'http://localhost:4321',
    items: allPosts.map((post) => ({
      title: post.displayTitle,
      pubDate: post.date,
      description: post.summary,
      link: post.href,
    })),
    customData: '<language>zh-cn</language>',
  });
}
