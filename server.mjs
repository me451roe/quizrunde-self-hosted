import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { mkdirSync, readFileSync, writeFileSync, renameSync, readdirSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve } from './site.mjs';
import { loadAssets } from './asset-files.mjs';
import { openStore } from './sqlite-store.mjs';
import { identityRoutes, settings } from './identity.mjs';

const port = Number(process.env.PORT || 3000);
const config = settings(process.env, port);
const dataDirectory = resolve(process.env.QUIZ_DATA_DIRECTORY || './data');
mkdirSync(dataDirectory, { recursive: true });
const store = openStore(resolve(dataDirectory, 'quiz.sqlite'));
const mediaDirectory = resolve(dataDirectory, 'media');
mkdirSync(mediaDirectory, { recursive: true });
const bucket = {
  async put(id, body, metadata) {
    const path = resolve(mediaDirectory, id);
    writeFileSync(path + '.tmp', body, { mode: 0o600 }); renameSync(path + '.tmp', path);
    writeFileSync(path + '.json', JSON.stringify(metadata), { mode: 0o600 });
  },
  async get(id) {
    try { return { body: readFileSync(resolve(mediaDirectory, id)), ...JSON.parse(readFileSync(resolve(mediaDirectory, id + '.json'), 'utf8')) }; }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  },
};
const assets = loadAssets(process.env.QUIZ_BRAND_LOGO_FILE);
config.BUCKET = bucket;
config.identity = identityRoutes(config, store);
const backupDirectory = resolve(dataDirectory, 'backups');
mkdirSync(backupDirectory, { recursive: true });
let backupRunning;
function makeBackup() {
  if (backupRunning) return backupRunning;
  const name = 'quiz-' + new Date().toISOString().replaceAll(':', '-') + '.sqlite';
  backupRunning = store.backup(resolve(backupDirectory, name)).then(() => {
    const names = readdirSync(backupDirectory).filter(n => /^quiz-.*\.sqlite$/.test(n)).sort();
    for (const old of names.slice(0, -12)) unlinkSync(resolve(backupDirectory, old));
  }).catch(error => { console.error('backup_failed', { message: error.message }); }).finally(() => { backupRunning = null; });
  return backupRunning;
}
await makeBackup();
setInterval(makeBackup, 6 * 60 * 60 * 1000).unref();
const server = createServer(async (incoming, outgoing) => {
  try {
    if (incoming.url === '/healthz' && incoming.method === 'GET') {
      outgoing.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      outgoing.end(JSON.stringify({ status: 'ok' }));
      return;
    }
    if (!incoming.url?.startsWith('/') || incoming.url.startsWith('//') || incoming.url.startsWith('/\\')) {
      outgoing.writeHead(400).end();
      return;
    }
    const url = new URL(config.origin + incoming.url);
    const headers = new Headers(incoming.headers);
    if (url.pathname === '/mcp' && headers.get('host') !== new URL(config.origin).host) {
      outgoing.writeHead(403).end();
      return;
    }
    const body = !['GET', 'HEAD'].includes(incoming.method);
    const request = new Request(url, { method: incoming.method, headers,
      ...(body ? { body: Readable.toWeb(incoming), duplex: 'half' } : {}) });
    const response = await serve(request, store, assets, config, incoming.socket.remoteAddress);
    const responseHeaders = Object.fromEntries(response.headers);
    const cookies = response.headers.getSetCookie();
    if (cookies.length) responseHeaders['set-cookie'] = cookies;
    outgoing.writeHead(response.status, responseHeaders);
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing); else outgoing.end();
  } catch (error) {
    console.error('request_failed', { message: error.message });
    if (!outgoing.headersSent) outgoing.writeHead(500, { 'content-type': 'application/json' });
    outgoing.end(JSON.stringify({ error: 'The request could not be completed.' }));
  }
});
server.requestTimeout = 15000;
server.headersTimeout = 10000;
// Keep backend sockets alive longer than Traefik's default 90-second idle
// timeout, avoiding a race when the proxy reuses a recently closed socket.
server.keepAliveTimeout = 125000;
server.keepAliveTimeoutBuffer = 5000;
server.maxRequestsPerSocket = 0;
server.listen(port, process.env.BIND || '0.0.0.0', () => console.log(JSON.stringify({ event: 'ready', port: server.address().port, database: store.integrity() })));
function shutdown() {
  server.close(async () => { if (backupRunning) await backupRunning; store.checkpoint(); store.close(); process.exit(0); });
  server.closeIdleConnections();
  setTimeout(() => process.exit(1), 12000).unref();
}
process.once('SIGTERM', shutdown); process.once('SIGINT', shutdown);
