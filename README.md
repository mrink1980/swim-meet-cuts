# Drop Zone (Home Assistant app)

Formerly "Swim Meet Cuts". The app's internal slug stays `swim_meet_cuts` so existing installs keep their data.

Compares swimmers' best times with CT Age Group and ISCA cuts, and keeps meet timetables from coach emails. It runs on the Home Assistant Pi and is reached over Tailscale.

## Install, option A: local add-on (no GitHub needed)

1. Copy the `swim_meet_cuts` folder into the Pi's `/addons` folder, for example with the Samba share or the "Advanced SSH & Web Terminal" add-on. You should end up with `/addons/swim_meet_cuts/config.yaml`.
2. In Home Assistant, go to **Settings → Add-ons → Add-on Store**, then **⋮ → Check for updates**.
3. **Drop Zone** appears under **Local add-ons**. Open it and click **Install**. The first build takes a few minutes on a Pi 4.
4. Optionally, paste your Claude API key in the **Configuration** tab.
5. Click **Start**, and turn on **Show in sidebar**.

## Install, option B: from a GitHub repo

1. This repo is already set up: `repository.yaml` and `swim_meet_cuts/config.yaml` point at it.
2. In Home Assistant, go to **Add-on Store → ⋮ → Repositories**, add the repo URL, then install **Drop Zone**.
3. To update, bump `version` in `config.yaml` and push. Home Assistant offers the update.

## Run locally for development

```
cd swim_meet_cuts/app
DATA_DIR=./data PORT=8099 ANTHROPIC_API_KEY=sk-ant-... node server.js
```

Open http://localhost:8099. Node 18 or newer, no npm packages.

## Layout

```
repository.yaml              add-on repository info (option B)
swim_meet_cuts/
  config.yaml                add-on manifest: ingress, port 8099, options
  Dockerfile                 node:22-alpine
  DOCS.md                    shown in the add-on's Documentation tab
  translations/en.yaml       option labels
  app/server.js              API + static files + Claude call
  app/seed.json              first-run data: an example meet (no swimmers)
  app/public/index.html      the phone app
```

## API

| Method | Path | |
|---|---|---|
| GET | `api/state` | swimmers, meets, overrides, whether the email reader is on |
| PUT/DELETE | `api/swimmers/:id` | save or remove a swimmer (including best times) |
| PUT/DELETE | `api/meets/:id` | save or remove a meet |
| GET | `api/fast-search?last=Name` | search CT Swimming FAST by last name |
| POST | `api/fast-sync/:id` | pull the linked swimmer's best SCY times from FAST and merge them |
| POST | `api/state-rank/:id` | CT top-50 rank per event this season (FAST Top Times) |
| PUT | `api/overrides` | edited cut times and age-up dates |
| POST | `api/parse-email` | `{text, firstDay}` → meet JSON (needs an API key) |
