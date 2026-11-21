'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const lib = require('../src/lib');
const { createServer, SECRET, TOKEN, SITE } = require('./mock-server');

const ENTRY = path.join(__dirname, '..', 'src', 'index.js');

test('todayIn uses the time zone', () => {
  const now = new Date('2026-03-01T02:00:00Z');
  assert.equal(lib.todayIn('UTC', now), '2026-03-01');
  assert.equal(lib.todayIn('America/Los_Angeles', now), '2026-02-28');
  assert.throws(() => lib.todayIn('Not/AZone', now), /Unknown time zone/);
});

test('validDate accepts real dates only', () => {
  assert.ok(lib.validDate('2026-02-28'));
  assert.ok(!lib.validDate('2026-02-30'));
  assert.ok(!lib.validDate('26-02-28'));
});

test('buildText fills placeholders, collapses whitespace and trims a dangling colon', () => {
  const values = { short_sha: 'abc1234', sha: 'abc1234def', message: 'feat: new   pricing', ref_name: 'main' };
  assert.equal(lib.buildText('Deployed {short_sha}: {message}', values), 'Deployed abc1234: feat: new pricing');
  assert.equal(lib.buildText('Deployed {short_sha}: {message}', { ...values, message: '' }), 'Deployed abc1234');
  assert.equal(lib.buildText('{ref_name} {unknown}', values), 'main {unknown}');
  assert.equal(lib.buildText('   ', values), 'Deployed abc1234');
});

test('buildText keeps notes within 280 characters', () => {
  const text = lib.buildText('{message}', { message: 'x'.repeat(400) });
  assert.equal(Array.from(text).length, 280);
  assert.ok(text.endsWith('…'));
});

test('commitContext reads push, workflow_run and deployment payloads', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mr-'));
  const file = path.join(dir, 'event.json');
  const env = { GITHUB_EVENT_PATH: file, GITHUB_SHA: 'fallback000', GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '9' };

  fs.writeFileSync(file, JSON.stringify({ head_commit: { id: 'aaaaaaa111', message: 'fix: checkout\n\nbody' } }));
  let c = lib.commitContext(env);
  assert.equal(c.short_sha, 'aaaaaaa');
  assert.equal(c.message, 'fix: checkout');
  assert.equal(c.run_url, 'https://github.com/o/r/actions/runs/9');

  fs.writeFileSync(file, JSON.stringify({ workflow_run: { head_sha: 'bbbbbbb222', head_commit: { id: 'bbbbbbb222', message: 'feat: x' } } }));
  c = lib.commitContext(env);
  assert.equal(c.sha, 'bbbbbbb222');
  assert.equal(c.message, 'feat: x');

  fs.writeFileSync(file, JSON.stringify({ deployment: { sha: 'ccccccc333', environment: 'production' } }));
  c = lib.commitContext(env);
  assert.equal(c.short_sha, 'ccccccc');
  assert.equal(c.environment, 'production');

  c = lib.commitContext({ GITHUB_SHA: 'ddddddd444' });
  assert.equal(c.short_sha, 'ddddddd');
  assert.equal(c.message, '');
});

test('getBoolean rejects junk', () => {
  assert.equal(lib.getBoolean('dry-run', false, { 'INPUT_DRY-RUN': 'true' }), true);
  assert.equal(lib.getBoolean('dry-run', false, {}), false);
  assert.throws(() => lib.getBoolean('dry-run', false, { 'INPUT_DRY-RUN': 'maybe' }));
});

// --- end to end: run src/index.js as the runner would, against the mock API ---

function listen() {
  const server = createServer();
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

function runAction(inputs, extraEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mr-run-'));
  const output = path.join(dir, 'output');
  const event = path.join(dir, 'event.json');
  fs.writeFileSync(output, '');
  fs.writeFileSync(event, JSON.stringify({ head_commit: { id: '1234567890abcdef', message: 'feat: launch pricing page\n\nDetails' } }));
  const env = {
    PATH: process.env.PATH,
    GITHUB_OUTPUT: output,
    GITHUB_EVENT_PATH: event,
    GITHUB_SHA: '1234567890abcdef',
    GITHUB_REPOSITORY: 'acme/web',
    GITHUB_REF_NAME: 'main',
    ...extraEnv,
  };
  for (const [k, v] of Object.entries(inputs)) env[`INPUT_${k.toUpperCase()}`] = v;
  return new Promise((resolve) => {
    execFile(process.execPath, [ENTRY], { env }, (error, stdout) => {
      const outputs = {};
      const re = /^(\S+)<<(\S+)\n([\s\S]*?)\n\2$/gm;
      for (const m of fs.readFileSync(output, 'utf8').matchAll(re)) outputs[m[1]] = m[3];
      resolve({ code: error ? error.code : 0, stdout, outputs });
    });
  });
}

test('e2e: secret key creates a note', async (t) => {
  const server = await listen();
  t.after(() => server.close());
  const apiUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  const r = await runAction({ 'api-key': SECRET, 'api-url': apiUrl, date: '2026-10-14' });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.outputs['note-id'], 'note_0123456789abcdef01234567');
  assert.equal(r.outputs.date, '2026-10-14');
  assert.equal(r.outputs.text, 'Deployed 1234567: feat: launch pricing page');
  assert.match(r.stdout, /::add-mask::ana_sec_test_key/);
});

test('e2e: account token needs site', async (t) => {
  const server = await listen();
  t.after(() => server.close());
  const apiUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  let r = await runAction({ 'api-key': TOKEN, 'api-url': apiUrl });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /needs the site input/);
  r = await runAction({ 'api-key': TOKEN, 'api-url': apiUrl, site: SITE, text: '{environment} release {short_sha}', environment: 'production' });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.outputs.text, 'production release 1234567');
});

test('e2e: bad key fails, or warns with fail-on-error false', async (t) => {
  const server = await listen();
  t.after(() => server.close());
  const apiUrl = `http://127.0.0.1:${server.address().port}/api/v1`;
  let r = await runAction({ 'api-key': 'ana_sec_wrong', 'api-url': apiUrl });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /::error .*401 unauthorized/);
  r = await runAction({ 'api-key': 'ana_sec_wrong', 'api-url': apiUrl, 'fail-on-error': 'false' });
  assert.equal(r.code, 0);
  assert.match(r.stdout, /::warning .*401/);
  assert.equal(r.outputs['note-id'], '');
});

test('e2e: retries a 503', async (t) => {
  const server = await listen();
  t.after(() => server.close());
  const apiUrl = `http://127.0.0.1:${server.address().port}/api/v1/flaky`;
  const r = await runAction({ 'api-key': SECRET, 'api-url': apiUrl });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.outputs['note-id'], 'note_0123456789abcdef01234567');
});

test('e2e: dry run sends nothing and needs no key', async () => {
  const r = await runAction({ 'dry-run': 'true', 'api-url': 'http://127.0.0.1:9/api/v1', date: '2026-01-02' });
  assert.equal(r.code, 0, r.stdout);
  assert.match(r.stdout, /Dry run/);
  assert.equal(r.outputs.text, 'Deployed 1234567: feat: launch pricing page');
});

test('e2e: missing key fails with guidance', async () => {
  const r = await runAction({});
  assert.equal(r.code, 1);
  assert.match(r.stdout, /api-key" is required/);
});
