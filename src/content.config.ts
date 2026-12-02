import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const weekly = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/weekly' }),
  schema: z.object({
    vol: z.string(),
    title: z.string(),
    date: z.coerce.date(),
    summary: z.string(),
    meta: z.string().optional(),
    featured: z.boolean().default(false),
    draft: z.boolean().default(false),
  }),
});

const essays = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/essays' }),
  schema: z.object({
    title: z.string(),
    date: z.coerce.date(),
    category: z.enum(['随笔观察', '阅读与人']).default('随笔观察'),
    summary: z.string(),
    featured: z.boolean().default(false),
    draft: z.boolean().default(false),
  }),
});

export const collections = { weekly, essays };
