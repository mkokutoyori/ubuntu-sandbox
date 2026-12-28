import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

interface Book {
  readonly title: string;
  readonly subtitle: string;
  readonly byline: string;
  readonly footer: string;
  readonly coverNote: string;
  readonly emblem?: string;
  readonly output: string;
  readonly numberedChapters?: boolean;
  readonly mathematics?: boolean;
  readonly chapters: readonly string[];
}

const PAGINATION_TIMEOUT_MS = 900_000;

const bookDirectory = resolve(process.argv[2] ?? '.');
const book = JSON.parse(readFileSync(join(bookDirectory, 'book.json'), 'utf8')) as Book;
const layout = join(dirname(fileURLToPath(import.meta.url)), 'layout');
const pagedjs = join(dirname(createRequire(import.meta.url).resolve('pagedjs')), '..', 'dist', 'paged.polyfill.js');
const work = mkdtempSync(join(tmpdir(), 'tutorial-pdf-'));

const chapterText = (chapter: string): string => {
  const text = readFileSync(join(bookDirectory, chapter), 'utf8');
  const number = Number(/(\d+)-[^/]*$/.exec(chapter)?.[1] ?? 0);
  return book.numberedChapters === true && number > 0 ? text.replace(/^## (?!Annexe )/m, `## ${number}. `) : text;
};
const markdown = book.chapters.map(chapterText).join('\n\n');
writeFileSync(join(work, 'book.md'), markdown);
const emblem = book.emblem === undefined ? '' : readFileSync(join(bookDirectory, book.emblem), 'utf8');

execFileSync('pandoc', [
  '--from', 'markdown+fenced_divs+bracketed_spans+pipe_tables-implicit_figures',
  '--to', 'html5',
  '--lua-filter', join(layout, 'filter.lua'),
  '--template', join(layout, 'template.html'),
  '--highlight-style', 'pygments',
  ...(book.mathematics === true ? ['--mathml'] : []),
  '--metadata', `title=${book.title}`,
  '-V', `subtitle=${book.subtitle}`,
  '-V', `byline=${book.byline}`,
  '-V', `footer=${book.footer}`,
  '-V', `base=${pathToFileURL(bookDirectory).href}/`,
  '-V', `covernote=${book.coverNote}`,
  '-V', `emblem=${emblem}`,
  '-V', `css=${readFileSync(join(layout, 'style.css'), 'utf8')}`,
  '-V', `pagedjs=${pathToFileURL(pagedjs).href}`,
  '--resource-path', bookDirectory,
  '-o', join(work, 'book.html'),
  join(work, 'book.md'),
], { stdio: 'inherit', env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });

const executablePath = process.env.TUTORIAL_PDF_CHROMIUM;
const browser = await chromium.launch(executablePath === undefined ? {} : { executablePath, args: ['--no-sandbox', '--headless'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (error) => console.error(`page error: ${error.message}`));
  await page.goto(pathToFileURL(join(work, 'book.html')).href);
  await page.waitForFunction(() => (window as unknown as { pagedDone?: boolean }).pagedDone === true, null, { timeout: PAGINATION_TIMEOUT_MS, polling: 1000 });
  const pages = await page.evaluate(() => document.querySelectorAll('.pagedjs_page').length);
  await page.pdf({ path: join(bookDirectory, book.output), preferCSSPageSize: true, printBackground: true, outline: true, tagged: true });
  console.log(`${book.output}: ${pages} pages`);
} finally {
  await browser.close();
}
