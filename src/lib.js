'use strict';

const fs = require('node:fs');

const MAX_LENGTH = 280;

/** Reads an action input the way @actions/core does (INPUT_<NAME>, spaces as underscores, upper case). */
function getInput(name, env = process.env) {
  const value = env[`INPUT_${name.replace(/ /g, '_').toUpperCase()}`];
  return typeof value === 'string' ? value.trim() : '';
}

function getBoolean(name, fallback, env = process.env) {
  const value = getInput(name, env).toLowerCase();
  if (!value) return fallback;
  if (['true', 'yes', '1', 'on'].includes(value)) return true;
  if (['false', 'no', '0', 'off'].includes(value)) return false;
  throw new Error(`Input "${name}" must be true or false, got "${value}".`);
}

/** Today's calendar date (YYYY-MM-DD) in an IANA time zone. */
function todayIn(timeZone, now = new Date()) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timeZone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(now);
  } catch {
    throw new Error(`Unknown time zone "${timeZone}". Use an IANA name such as UTC or America/New_York.`);
  }
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** Commit details from the workflow event payload, falling back to GITHUB_SHA. */
function commitContext(env = process.env) {
  let event = {};
  if (env.GITHUB_EVENT_PATH) {
    try {
      event = JSON.parse(fs.readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
    } catch {
      event = {};
    }
  }
  const head =
    event.head_commit ||
    (event.workflow_run && event.workflow_run.head_commit) ||
    null;
  const sha =
    (event.deployment && event.deployment.sha) ||
    (event.workflow_run && event.workflow_run.head_sha) ||
    (head && head.id) ||
    env.GITHUB_SHA ||
    '';
  const message = (head && head.message) || '';
  const environment =
    (event.deployment && event.deployment.environment) || '';
  const server = env.GITHUB_SERVER_URL || 'https://github.com';
  const runUrl =
    env.GITHUB_REPOSITORY && env.GITHUB_RUN_ID
      ? `${server}/${env.GITHUB_REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}`
      : '';
  return {
    sha,
    short_sha: sha.slice(0, 7),
    message: message.split(/\r?\n/)[0].trim(),
    ref_name: env.GITHUB_REF_NAME || '',
    repository: env.GITHUB_REPOSITORY || '',
    actor: env.GITHUB_ACTOR || '',
    environment,
    run_url: runUrl,
  };
}

/** Fills {placeholders}, collapses whitespace like the API does, and fits the 280-character limit. */
function buildText(template, values) {
  let text = template.replace(/\{(\w+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(values, key) ? String(values[key] ?? '') : match,
  );
  text = text
    .replace(/\s+/g, ' ')
    .replace(/:\s*$/, '') // "Deployed abc1234:" when there is no commit message
    .trim();
  if (!text) text = values.short_sha ? `Deployed ${values.short_sha}` : 'Deployed';
  const chars = Array.from(text);
  if (chars.length > MAX_LENGTH) text = `${chars.slice(0, MAX_LENGTH - 1).join('').trimEnd()}…`;
  return text;
}

function notesUrl(apiUrl, site) {
  const url = new URL(`${apiUrl.replace(/\/+$/, '')}/notes`);
  if (site) url.searchParams.set('site', site);
  return url;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** POSTs the note, retrying twice on 429 and 5xx. Returns the created note. */
async function createNote({ apiUrl, apiKey, site, date, text, fetchImpl = fetch, retryDelayMs = 2000 }) {
  const url = notesUrl(apiUrl, site);
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await sleep(retryDelayMs * attempt);
    let res;
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'metricraven-deploy-action/1',
        },
        body: JSON.stringify({ date, text }),
      });
    } catch (err) {
      lastError = new Error(`Could not reach ${url.origin}: ${err.message}`);
      continue;
    }
    const body = await res.json().catch(() => ({}));
    if (res.ok) return body;
    lastError = new Error(describeError(res.status, body));
    if (res.status !== 429 && res.status < 500) break;
  }
  throw lastError;
}

function describeError(status, body) {
  const code = body && body.error ? ` ${body.error}` : '';
  const detail = body && body.message ? `: ${body.message}` : '';
  const hint = {
    401:
      ' Check the api-key secret: use a site secret key (ana_sec_…), or an account token (mr_…) with the write scope plus the site input. With a secret key, site must be empty or the key\'s own website ID.',
    402: ' Your MetricRaven plan does not allow this.',
  }[status];
  return `MetricRaven API returned ${status}${code}${detail}.${hint || ''}`;
}

module.exports = {
  MAX_LENGTH,
  getInput,
  getBoolean,
  todayIn,
  validDate,
  commitContext,
  buildText,
  notesUrl,
  createNote,
  describeError,
};
