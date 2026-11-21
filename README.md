# MetricRaven Deploy Marker

[![Test](https://github.com/Dual-Ninja-LLC/metricraven-deploy-action/actions/workflows/test.yml/badge.svg)](https://github.com/Dual-Ninja-LLC/metricraven-deploy-action/actions/workflows/test.yml)

Mark every deploy on your [MetricRaven](https://metricraven.com) charts. Each run adds a
[chart note](https://metricraven.com/docs/chart-notes) such as `Deployed 3f9c2a1: feat: new pricing page`
on today's date, so when traffic, signups or revenue jump or drop you can see which release did it.

- One step, no dependencies, runs on Node 24.
- The note text defaults to the short SHA and the first line of the commit message, and you can change it with placeholders.
- `fail-on-error: false` keeps a MetricRaven problem from ever failing your deploy.
- `dry-run: true` prints the note without sending it.

> Already connected a GitHub repository in MetricRaven? Its commits show on the chart on their own
> ([GitHub commits on your chart](https://metricraven.com/docs/github)). This action is for marking **deploys**:
> the moment a release went live, from any CI, on any branch or environment, including repositories you don't connect.

## Setup

1. In MetricRaven, open **Settings → Tracking & install → Secret keys** and copy your site secret key (`ana_sec_…`).
   An account access token (`mr_…`) from **API** with the **write** scope also works, together with the `site` input.
2. In GitHub, open your repository's **Settings → Secrets and variables → Actions → New repository secret**, name it
   `METRICRAVEN_SECRET_KEY` and paste the key. Never put the key in the workflow file itself.
3. Add the step after your deploy step.

## Usage

### After a deploy on every push to main

```yaml
name: Deploy

on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5

      # ... your build and deploy steps ...

      - name: Mark the deploy on MetricRaven
        uses: Dual-Ninja-LLC/metricraven-deploy-action@v1
        with:
          api-key: ${{ secrets.METRICRAVEN_SECRET_KEY }}
          timezone: America/New_York # your website's reporting time zone
          fail-on-error: false # never block a deploy on analytics
```

### When a separate deploy workflow finishes

```yaml
name: Mark deploy

on:
  workflow_run:
    workflows: [Deploy]
    types: [completed]

jobs:
  mark:
    if: github.event.workflow_run.conclusion == 'success'
    runs-on: ubuntu-latest
    steps:
      - uses: Dual-Ninja-LLC/metricraven-deploy-action@v1
        with:
          api-key: ${{ secrets.METRICRAVEN_SECRET_KEY }}
```

The commit SHA and message come from the run that triggered it.

### When a hosting provider reports a GitHub deployment (for example Vercel)

```yaml
name: Mark deploy

on: deployment_status

jobs:
  mark:
    if: github.event.deployment_status.state == 'success' && github.event.deployment.environment == 'Production'
    runs-on: ubuntu-latest
    steps:
      - uses: Dual-Ninja-LLC/metricraven-deploy-action@v1
        with:
          api-key: ${{ secrets.METRICRAVEN_SECRET_KEY }}
          text: "Deployed {short_sha} to {environment}"
```

`deployment_status` events carry the SHA but not the commit message, so use a text without `{message}` there.

### With an account access token

```yaml
      - uses: Dual-Ninja-LLC/metricraven-deploy-action@v1
        with:
          api-key: ${{ secrets.METRICRAVEN_TOKEN }} # mr_… with the write scope
          site: ana_pub_1a2b3c4d5e6f7a8b # your website ID
```

## Inputs

| Input | Required | Default | Description |
| --- | --- | --- | --- |
| `api-key` | Yes, unless `dry-run` | | Site secret key (`ana_sec_…`), or account access token (`mr_…`) with the write scope. Pass it from a secret. |
| `site` | With an account token | | Website ID (`ana_pub_…`). With a secret key, leave it empty or use the key's own website ID. |
| `text` | No | `Deployed {short_sha}: {message}` | Note text, up to 280 characters (longer text is shortened with `…`). Placeholders below. |
| `date` | No | Today in `timezone` | Note date, `YYYY-MM-DD`, up to tomorrow. |
| `timezone` | No | `UTC` | IANA time zone for the default date. Use your website's reporting time zone so late-evening deploys land on the right day. |
| `environment` | No | From a `deployment` event | Value for `{environment}`, e.g. `production`. |
| `api-url` | No | `https://metricraven.com/api/v1` | API base URL. Change only for testing. |
| `dry-run` | No | `false` | Print the note without calling the API. |
| `fail-on-error` | No | `true` | With `false`, an API error becomes a warning and the step succeeds. |

### Placeholders for `text`

| Placeholder | Value |
| --- | --- |
| `{short_sha}` | First 7 characters of the commit SHA |
| `{sha}` | Full commit SHA |
| `{message}` | First line of the commit message (push and `workflow_run` events) |
| `{ref_name}` | Branch or tag name |
| `{repository}` | `owner/repo` |
| `{actor}` | User who triggered the run |
| `{environment}` | The `environment` input, or the deployment's environment |
| `{run_url}` | Link to this workflow run |

Line breaks and repeated spaces become one space, as on the chart.

## Outputs

| Output | Description |
| --- | --- |
| `note-id` | ID of the created note (empty on a dry run or a tolerated error). |
| `date` | Date the note was placed on. |
| `text` | Final note text. |

## Errors

| Message | Fix |
| --- | --- |
| `401 unauthorized` | The key is wrong or deleted; an account token lacks the write scope or access to that website; or `site` doesn't match the secret key's website. |
| `400 invalid_note` | The date is more than a day ahead, or the text is empty. |
| `409 note_limit` | The website has 1,000 notes. Delete old ones in **Chart notes**. |
| `429` / `5xx` | Retried twice automatically. |

The action uses [`POST /api/v1/notes`](https://metricraven.com/docs/site-api#notes). Notes it adds can be edited
or deleted like any other in MetricRaven's chart notes panel.

## License

[MIT](LICENSE)
