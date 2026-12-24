// A sound recorder for the game's effects. Runs on this computer only: node tools/recorder/server.mjs [folder]
import { createServer } from 'node:http';
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join, resolve } from 'node:path';

const PORT = Number(process.env.PORT ?? 8900), here = import.meta.dirname;
const folder = resolve(process.argv[2] ?? join(here, '../../sounds'));
mkdirSync(folder, { recursive: true });
const NAME = /^(place|draw|discard|undo|map|slide|break|fix|rocks|gold|fail|coal|turn|point)-([1-9]\d?)\.wav$/;

createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x'), file = /^\/takes\/(.+)$/.exec(pathname)?.[1];
  const send = (status, type, body) => res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
  // Only this page may use the server, not other sites open in the browser.
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host ?? '')) return send(403, 'text/plain', 'No');
  if (req.method !== 'GET' && req.headers.origin !== `http://${req.headers.host}`) return send(403, 'text/plain', 'No');
  try {
    if (pathname === '/') return send(200, 'text/html; charset=utf-8', readFileSync(join(here, 'index.html')));
    if (pathname === '/current.js') return send(200, 'text/javascript', stripTypeScriptTypes(readFileSync(join(here, '../../apps/client/src/sound.ts'), 'utf8')).replace("'./soundFiles'", "'/files.js'"));
    const game = /^\/game\/([a-z]+-\d+\.wav)$/.exec(pathname)?.[1];
    if (game) return send(200, 'audio/wav', readFileSync(join(here, '../../apps/client/public/sounds', game)));
    if (pathname === '/files.js') return send(200, 'text/javascript', stripTypeScriptTypes(readFileSync(join(here, '../../apps/client/src/soundFiles.ts'), 'utf8')));
    if (pathname === '/takes') return send(200, 'application/json', JSON.stringify({ folder, takes: readdirSync(folder).filter((f) => NAME.test(f)) }));
    if (!file || !NAME.test(file)) return send(404, 'text/plain', 'Not found');
    if (req.method === 'GET') return send(200, 'audio/wav', readFileSync(join(folder, file)));
    if (req.method === 'DELETE') { unlinkSync(join(folder, file)); return send(200, 'text/plain', 'ok'); }
    if (req.method === 'PUT') {
      const parts = []; let size = 0;
      req.on('data', (d) => { size += d.length; if (size > 5e6) req.destroy(); else parts.push(d); });
      req.on('end', () => { writeFileSync(join(folder, file), Buffer.concat(parts), { flag: 'wx' }); send(200, 'text/plain', 'ok'); });
      return;
    }
    send(405, 'text/plain', 'No');
  } catch (e) { send(500, 'text/plain', String(e.message)); }
}).listen(PORT, '127.0.0.1', () => console.log(`Recorder: http://127.0.0.1:${PORT}  Saving to: ${folder}`));
