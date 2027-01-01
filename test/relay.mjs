// A small local relay for testing: npm i --no-save aedes ws, then node test/relay.mjs
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { Aedes } from 'aedes';
import { WebSocketServer, createWebSocketStream } from 'ws';

const root = new URL('..', import.meta.url).pathname;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webp': 'image/webp' };
const aedes = await Aedes.createBroker();
const http = createServer(async (req, res) => {
  const path = normalize(new URL(req.url, 'http://x').pathname);
  try {
    const body = await readFile(join(root, path === '/' ? 'index.html' : path));
    res.writeHead(200, { 'content-type': types[extname(path) || '.html'] ?? 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
new WebSocketServer({ server: http, handleProtocols: () => 'mqtt' }).on('connection', (ws, req) => aedes.handle(createWebSocketStream(ws), req));
http.listen(8090, '127.0.0.1', () => console.log('http://127.0.0.1:8090'));
