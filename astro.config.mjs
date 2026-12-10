import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://blog.51kwin.com',
  trailingSlash: 'always',
  integrations: [sitemap()],
  markdown: {
    shikiConfig: {
      themes: { light: 'vitesse-light', dark: 'vitesse-dark' },
      defaultColor: false,
      wrap: false,
    },
  },
  // 旧 Hexo 站的页面，保留入口，跳到新位置
  redirects: {
    '/all-archives': '/archives/',
    '/all-tags': '/tags/',
    '/all-categories': '/tags/',
    '/links': '/about/',
    '/page/2': '/archives/',
    '/tags/rxjava-retrofit': '/tags/rxjava/',
  },
});
