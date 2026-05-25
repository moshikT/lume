# Lume

Open-source SEO + GEO + site-speed audit runner. Consumed by the [lume-agent](https://github.com/apps/lume-agent) GitHub App, but works standalone too.

## What this repo is

A small monorepo:

- `packages/core` — config schema, validation, artifact contract.
- `packages/module-seo` — robots/sitemap/meta/structured-data checks.
- `packages/module-geo` — Generative Engine Optimization (LLM-crawler-aware) checks.
- `packages/module-speed` — Lighthouse (lab data) and PSI/CrUX (field data). Defaults to a backend-proxied PSI call when run inside Lume's GitHub Action; falls back to local Lighthouse otherwise.
- `apps/runner` — the `lume` CLI that orchestrates the modules and writes timestamped JSON artifacts to `measurement/artifacts/YYYY-MM-DD/`.
- `.github/actions/lume-audit` — the composite GitHub Action that customer repos call from their workflow.

## What this repo is **not**

This repo is the *runner*. The Lume *platform* (landing page, dashboard, GitHub App webhook handler, fix-generation brain) lives in a separate, private repo. The runner is intentionally small, self-contained, and auditable — you should be able to read the full source here in under an hour and know exactly what it'll run on your repo.

## Using Lume in your repo

Easiest way: install the [lume-agent GitHub App](https://github.com/apps/lume-agent) on a repo. It opens a bootstrap PR that adds `lume.config.json` and a workflow that calls this action.

Manual install (if you want to skip the App):

```yaml
# .github/workflows/lume.yml
name: Lume daily audit
on:
  schedule:
    - cron: '0 13 * * *'
  workflow_dispatch:

permissions:
  contents: write
  pull-requests: write
  id-token: write   # for the backend-proxied speed module

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: moshikT/lume/.github/actions/lume-audit@main
        with:
          config: ./lume.config.json
```

A minimal `lume.config.json`:

```json
{
  "version": 1,
  "client": "my-site",
  "tier": "full-suite",
  "site": {
    "name": "my-site",
    "base": "https://example.com",
    "routes": ["/"],
    "keyRoutes": ["/"]
  },
  "schedule": { "kind": "cron", "expr": "0 13 * * *", "tz": "UTC" }
}
```

## Running locally

```bash
npm install
node apps/runner/src/index.js run --config ./lume.config.json
```

Artifacts land in `./measurement/artifacts/YYYY-MM-DD/`.

## License

MIT.
