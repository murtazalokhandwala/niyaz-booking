// Local test server: serves the website and answers /api with the real Code.gs
// running on the emulated Google services.  node tests/server.js [port]
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createBackend } = require('./gas-emulator');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.argv[2] || 8765);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
let backend;
let ogImage = '';
let delayMs = 0;

function reset(body) {
  ogImage = ''; delayMs = 0;
  backend = createBackend({ now: body.now || '2026-12-10T10:00:00-05:00' });
  backend.setup();
  backend.setPin(body.pin || '4821');
  const out = {};
  if (body.settings) backend.call({ action: 'saveSettings', pin: body.pin || '4821', settings: body.settings, slots: body.slots || [] });
  if (body.guests) {
    const r = backend.call({ action: 'addGuests', pin: body.pin || '4821', guests: body.guests });
    r.guests.forEach((g) => { out[g.name] = { id: g.id, token: g.token }; });
  }
  return out;
}
reset({});

function readBody(req) {
  return new Promise((res) => { let s = ''; req.on('data', (c) => (s += c)); req.on('end', () => res(s)); });
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST' && url.pathname === '/api') {
    const body = await readBody(req);
    if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
    const out = backend.callRaw(body);
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(out));
  }
  if (req.method === 'POST' && url.pathname.startsWith('/__')) {
    const body = JSON.parse((await readBody(req)) || '{}');
    let out = {};
    if (url.pathname === '/__reset') out = reset(body);
    if (url.pathname === '/__now') backend.setNow(body.now);
    if (url.pathname === '/__mails') out = backend.mails;
    if (url.pathname === '/__call') out = backend.call(body);
    if (url.pathname === '/__og') ogImage = body.url || '';
    if (url.pathname === '/__delay') delayMs = Number(body.ms) || 0;
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(out));
  }
  if (url.pathname === '/assets/config.js') {
    res.writeHead(200, { 'content-type': 'text/javascript' });
    return res.end("window.NIYAZ_CONFIG = { apiUrl: '/api', siteUrl: '', refreshSeconds: 2 };");
  }
  if ((url.pathname === '/index.html' || url.pathname === '/') && ogImage) {
    res.writeHead(200, { 'content-type': 'text/html' });
    return res.end(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8').replace('https://YOUR-SITE/invite.png', ogImage));
  }
  let file = path.join(ROOT, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, () => console.log('test server on http://localhost:' + PORT));
