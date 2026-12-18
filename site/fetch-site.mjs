import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, 'site');
const outFile = join(outDir, 'index.html');

const URL_TO_COPY =
  process.env.SITE_URL || 'https://noble-comet-8085.htmltolink.dev/';
const CACHE_FILE =
  process.env.SITE_CACHE ||
  'C:\\Users\\MURALI\\.local\\share\\opencode\\tool-output\\tool_284677eb20011Mj6cFgc7EzEA2';

function cleanHtml(html) {
  return html
    .replace(/<div id="__htmltolink"[\s\S]*?<\/div>\s*/g, '')
    .replace(
      /<script[^>]*src="https:\/\/static\.cloudflareinsights\.com\/beacon\.min\.js"[\s\S]*?<\/script>\s*/g,
      '',
    );
}

export async function fetchSite() {
  let html = '';
  let source = '';

  try {
    const res = await fetch(URL_TO_COPY, {
      headers: { 'user-agent': 'Mozilla/5.0' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    html = await res.text();
    source = URL_TO_COPY;
  } catch (err) {
    console.warn(`Direct fetch failed (${err.message}); using cached local copy`);
    html = await readFile(CACHE_FILE, 'utf8');
    source = CACHE_FILE;
  }

  if (!html.includes('<div id="root">')) {
    throw new Error('Unexpected page content: <div id="root"> not found');
  }

  const cleaned = cleanHtml(html);
  await mkdir(outDir, { recursive: true });
  await writeFile(outFile, cleaned, 'utf8');
  console.log(`Saved exact site from ${source} -> ${outFile}`);
  return outFile;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  fetchSite().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
