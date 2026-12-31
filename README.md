# KubeCon Scheduler

An offline-capable PWA for the KubeCon + CloudNativeCon Europe 2027 (Barcelona) schedule. It filters on every facet at once, keeps your place when you open a session, and keeps a starred agenda that syncs across your own devices. See [DESIGN.md](DESIGN.md) for the design and [docs/data-source.md](docs/data-source.md) for where the data comes from.

## Run it

```sh
npm install
npm run scrape                     # live: Sessionize API -> app/public/schedule.json
# or, offline, from the committed KubeCon NA 2026 fixture (needs that event's file):
EVENT_CONFIG=events/kccncna2026.json node scraper/src/cli.ts app/public/schedule.json --fixture scraper/fixtures/sessionize-all-2026-11-10.json.gz
npm run dev                        # http://localhost:5173 (no sync without the server)
```

Production build plus the server, with a fake user for `/api`:

```sh
npm run build
AUTH=header DEV_USER=me SEED_SCHEDULE=dist/app/schedule.json npm start   # http://localhost:8080
```

If you scraped the 2026 fixture, also set `EVENT_CONFIG=events/kccncna2026.json` on the server: it ignores a
schedule from any event but its own.

Add `?now=2027-03-16T10:05:00%2B01:00` to any URL to pin the clock for Now and Hide past (`%2B` is the `+` of
the offset; a bare `+` in a URL means a space).

## Test

```sh
npm run typecheck
npm test                 # scraper, filters, stars, server (vitest)
npm run test:e2e         # list/detail/scroll, filters in the URL, stars (Playwright, dev server, 2026 fixture)
# offline + sync, against the built app. Start the server with EVENT_CONFIG=events/kccncna2026.json and the
# 2026 fixture first: see the header of e2e/offline.spec.ts
PROD_URL=http://localhost:8080 npx playwright test e2e/offline.spec.ts
# token mode (invite links): see the header of e2e/token.spec.ts
```

## Server configuration

| Variable | Default | |
| --- | --- | --- |
| `PORT` | `8080` | |
| `DATA_DIR` | `data` | `schedule.json`, `schedule.last-good.json`, `stars/<user>.json`, `tokens.json` |
| `STATIC_DIR` | `dist/app` | The built PWA |
| `EVENT_CONFIG` | `events/kccnceu2027.json` | The event to serve. `events/kccncna2026.json` is also included |
| `SEED_SCHEDULE` | unset | A schedule file to use when `DATA_DIR` has none yet. Must be for the same event; the image doesn't include one |
| `AUTH` | `token` | `token`: sync with invite tokens from `server/src/admin.ts`; `/api/*` is off. `header`: also trust `USER_HEADER` on `/api/*` (only behind forward-auth) |
| `PUBLIC_URL` | unset | Lets `admin.ts invite` print a full invite link |
| `USER_HEADER` | `Remote-User` | `AUTH=header` only. Set by Authelia forward-auth on `/api/*` |
| `SCRAPE` | on | `off` disables the timer (every 30 min on event days, daily otherwise; every 5 min while there is no schedule) |
| `DEV_USER` | unset | `AUTH=header`, local only: accept `/api` calls without the header |

Endpoints: `GET /schedule.json` (public; ETag; gzip); `GET /app-config.json` (sync mode, for the app); `GET`/`PUT /api/stars?event=` (last-writer-wins merge by `updatedAt`); `GET /api/me`; `GET /api/login?return=`; `POST /api/device-token`; `POST /api/refresh`; `GET /api/status`; `GET`/`PUT /sync/stars` (bearer device token); `GET /healthz`.

## Deploy

Pick one. All of them run the same app; they differ in where stars are kept.

| Option | Sync across devices | You need | Guide |
| --- | --- | --- | --- |
| **Docker Compose** | Yes, invite links | A machine with Docker and a hostname | [deploy/compose](deploy/compose/README.md) |
| **Fly.io** | Yes, invite links | A Fly account (a few dollars a month) | [deploy/fly](deploy/fly/README.md) |
| **GitHub Pages** | No, stars stay on each device | A fork of this repo | below |
| **Vercel** | No, stars stay on each device | A fork and a Vercel account (free plan) | [deploy/vercel](deploy/vercel/README.md) |
| **Kubernetes** | Yes, your SSO (Authelia) or invite links | A cluster | [deploy/overlays](deploy/overlays/README.md) |

The image is `ghcr.io/runlevel-six/kubecon-scheduler`, multi-arch, built by GitHub Actions on every
push to `main` (tag `main`) and release (tags like `v0.5.0`). `latest` always points at the most
recent release.

**Sync and sign-in.** By default (`AUTH=token`) nobody signs in: you create an invite per person with
`node server/src/admin.ts invite <name>`, and opening the link signs that device in. That is safe on any
host. `AUTH=header` instead trusts a `Remote-User` header from a forward-auth proxy such as Authelia, and
is only safe when that proxy is the only way to reach the server; the Kubernetes base uses it.

**GitHub Pages (no server).** Fork the repo, then in the fork: Settings > Pages > Source: **GitHub
Actions**; Settings > Secrets and variables > Actions > Variables: add `PAGES` = `on`; then run the
**pages** workflow. It scrapes the schedule, builds the app and publishes it, and re-runs hourly to pick
up schedule changes. Everything works offline and stars are saved in each browser, but they don't sync.

## Another event

The app shows one event at a time, chosen by an event file. The default is `events/kccnceu2027.json`
(KubeCon + CloudNativeCon Europe 2027); `events/kccncna2026.json` (North America 2026) can still be selected
with `EVENT_CONFIG=events/kccncna2026.json`.

For another LF event on Sessionize:

1. Copy `events/kccnceu2027.json` and change the id, name, time zone, dates, schedule URL and Sessionize API
   code. [docs/data-source.md](docs/data-source.md#finding-a-future-events-api-code-and-colours) shows where
   to find the API code and the colours.
2. Check `facetGroups` against the feed's `categories`: titles change between events and must match exactly.
   The scraper logs a warning naming any group it can't find. `venueLabel` names the filter made from the
   first part of the room name (default "Venue").
3. Point the scraper (`EVENT_CONFIG=events/your-event.json npm run scrape`) and the server
   (`EVENT_CONFIG=events/your-event.json`) at it. To make it the default, change the path in
   `server/src/main.ts`, `scraper/src/cli.ts` and the `Dockerfile`.

Stars are kept per event id, so the previous event's stars stay stored under its own id. The image has no
seed schedule: the server scrapes on start, and retries every 5 minutes until it has a schedule.
