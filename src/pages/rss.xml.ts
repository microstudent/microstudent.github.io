import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { excerpt, getActivePosts, isoDate, postUrl, SITE } from '../lib/site';

export async function GET(context: APIContext) {
  const posts = await getActivePosts();
  return rss({
    title: `${SITE.title}的博客`,
    description: SITE.description,
    site: context.site!,
    items: posts.map((p) => ({
      title: p.data.title,
      pubDate: new Date(isoDate(p)),
      description: excerpt(p, 200),
      link: postUrl(p),
      categories: p.data.tags,
    })),
    customData: '<language>zh-CN</language>',
  });
}
