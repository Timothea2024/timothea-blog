import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import sitemap from '@astrojs/sitemap';
import fs from 'node:fs';
import yaml from 'js-yaml';

const siteData = yaml.load(
  fs.readFileSync(new URL('./src/data/site.yaml', import.meta.url), 'utf8')
) as { modules?: { music?: boolean } };
const musicEnabled = Boolean(siteData?.modules?.music);

export default defineConfig({
  site: process.env.SITE_URL || 'https://zheshijie.men',
  integrations: [
    sitemap({
      filter: (page) => (musicEnabled ? true : !/\/music\/?$/.test(page)),
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
  markdown: {
    shikiConfig: {
      themes: {
        light: 'github-light',
        dark: 'github-dark',
      },
    },
  },
});
