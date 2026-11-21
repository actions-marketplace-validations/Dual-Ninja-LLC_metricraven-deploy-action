'use strict';

// A stand-in for POST /api/v1/notes with the same validation and responses as MetricRaven.
// Usage: node test/mock-server.js [port] [log-file]   (port 0 picks a free one; the chosen port is printed)

const http = require('node:http');
const fs = require('node:fs');

const SECRET = 'ana_sec_test_key';
const TOKEN = 'mr_test_token';
const SITE = 'ana_pub_0123456789abcdef';

function createServer({ log } = {}) {
  let count = 0;
  return http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const url = new URL(req.url, 'http://localhost');
      const send = (status, body) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (log) fs.appendFileSync(log, `${JSON.stringify({ method: req.method, path: url.pathname, search: url.search, auth: req.headers.authorization, body: raw })}\n`);
      if (url.pathname === '/api/v1/flaky/notes' && count++ === 0) return send(503, { error: 'unavailable' });
      if (req.method !== 'POST' || !url.pathname.endsWith('/notes')) return send(404, { error: 'not_found' });

      const auth = req.headers.authorization || '';
      const sites = url.searchParams.getAll('site');
      const bySecret = auth === `Bearer ${SECRET}` && (sites.length === 0 || (sites.length === 1 && sites[0] === SITE));
      const byToken = auth === `Bearer ${TOKEN}` && sites.length === 1 && sites[0] === SITE;
      if (!bySecret && !byToken) return send(401, { error: 'unauthorized' });

      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        body = null;
      }
      const ok =
        body &&
        typeof body.date === 'string' &&
        /^\d{4}-\d{2}-\d{2}$/.test(body.date) &&
        typeof body.text === 'string' &&
        body.text.replace(/\s+/g, ' ').trim().length >= 1 &&
        body.text.replace(/\s+/g, ' ').trim().length <= 280;
      if (!ok) return send(400, { error: 'invalid_note', message: 'Use a date up to tomorrow and 1–280 characters of text.' });
      const now = new Date().toISOString();
      return send(201, { id: 'note_0123456789abcdef01234567', date: body.date, text: body.text.replace(/\s+/g, ' ').trim(), createdAt: now, updatedAt: now });
    });
  });
}

module.exports = { createServer, SECRET, TOKEN, SITE };

if (require.main === module) {
  const port = Number(process.argv[2] || 0);
  const server = createServer({ log: process.argv[3] });
  server.listen(port, '127.0.0.1', () => console.log(server.address().port));
}
