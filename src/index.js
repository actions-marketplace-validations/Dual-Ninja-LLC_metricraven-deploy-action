'use strict';

const fs = require('node:fs');
const os = require('node:os');
const lib = require('./lib');

function setOutput(name, value) {
  const file = process.env.GITHUB_OUTPUT;
  if (!file) return;
  const delimiter = `mr_${Math.random().toString(36).slice(2)}`;
  fs.appendFileSync(file, `${name}<<${delimiter}${os.EOL}${value}${os.EOL}${delimiter}${os.EOL}`);
}

/** Escapes a workflow command message (https://github.com/actions/toolkit/blob/main/packages/core/src/command.ts). */
const escape = (s) => String(s).replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

async function run() {
  const apiKey = lib.getInput('api-key');
  if (apiKey) console.log(`::add-mask::${apiKey}`);

  const dryRun = lib.getBoolean('dry-run', false);
  const failOnError = lib.getBoolean('fail-on-error', true);
  const site = lib.getInput('site');
  const apiUrl = lib.getInput('api-url') || 'https://metricraven.com/api/v1';
  const timezone = lib.getInput('timezone') || 'UTC';
  const template = lib.getInput('text') || 'Deployed {short_sha}: {message}';

  const date = lib.getInput('date') || lib.todayIn(timezone);
  if (!lib.validDate(date)) throw new Error(`Input "date" must be YYYY-MM-DD, got "${date}".`);

  const context = lib.commitContext();
  const environment = lib.getInput('environment');
  if (environment) context.environment = environment;
  const text = lib.buildText(template, context);

  setOutput('date', date);
  setOutput('text', text);
  console.log(`Chart note for ${date}: ${text}`);

  if (dryRun) {
    console.log(`Dry run: would POST ${lib.notesUrl(apiUrl, site)} (no request sent).`);
    setOutput('note-id', '');
    return;
  }
  if (!apiKey) {
    throw new Error('Input "api-key" is required. Add your MetricRaven secret key as a repository secret and pass it with api-key: ${{ secrets.METRICRAVEN_SECRET_KEY }}.');
  }
  if (apiKey.startsWith('mr_') && !site) {
    throw new Error('An account access token (mr_…) needs the site input set to your website ID (ana_pub_…).');
  }

  try {
    const note = await lib.createNote({ apiUrl, apiKey, site, date, text });
    setOutput('note-id', note.id || '');
    console.log(`Added chart note ${note.id || ''} on ${note.date || date}.`);
  } catch (err) {
    setOutput('note-id', '');
    if (failOnError) throw err;
    console.log(`::warning title=MetricRaven deploy marker::${escape(err.message)}`);
  }
}

run().catch((err) => {
  console.log(`::error title=MetricRaven deploy marker::${escape(err.message)}`);
  process.exitCode = 1;
});
