import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchSite } from './fetch-site.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const indexFile = join(here, 'site', 'index.html');
const port = Number(process.env.PORT || 4173);

if (!existsSync(indexFile)) {
  await fetchSite();
}

createServer(async (req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('ok');
    return;
  }

  try {
    const html = await readFile(indexFile, 'utf8');
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
    });
    res.end(html);
  } catch (err) {
    res.writeHead(500, { 'content-type': 'text/plain' });
    res.end(`Failed to load site: ${err.message}`);
  }
}).listen(port, () => {
  console.log(`Exact reference site running at http://localhost:${port}`);
});
