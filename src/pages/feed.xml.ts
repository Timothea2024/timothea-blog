import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { absolutizeHtmlUrls, getAllUnifiedPosts, getSiteConfig } from '../lib/site';

export async function GET(context: APIContext) {
  const site = getSiteConfig();
  const { allPosts } = await getAllUnifiedPosts();
  const siteUrl = context.site ?? 'https://zheshijie.men';

  return rss({
    title: site.siteTitle,
    description: site.siteDescription,
    site: siteUrl,
    items: allPosts.map((post) => ({
      title: post.displayTitle,
      pubDate: post.date,
      description: post.summary,
      link: post.href,
      ...(post.html ? { content: absolutizeHtmlUrls(post.html, siteUrl) } : {}),
    })),
    customData: '<language>zh-cn</language>',
  });
}
