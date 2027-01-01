# CLAUDE.md — Node.js Hosting

This project is built to deploy on Node.js Hosting, a managed Node.js hosting platform. Use this file as context when helping build, debug, or prepare this app for deployment.

## Platform Overview

Node.js Hosting is a managed Node.js PaaS that supports Node.js applications and static sites. Customers upload their project folder through the GoDaddy interface — no Docker, no CI/CD pipelines, no infrastructure config needed. The platform handles SSL, CDN, and server-side compute automatically.

## Deployment Flow

1. Customer uploads their project folder via the Node.js Hosting UI
2. The platform installs dependencies and builds the app
3. The app is deployed to a private preview environment (requires GoDaddy auth to view)
4. Once ready, the customer can publish to production and connect a custom domain

## Requirements

### package.json

Every project must have a valid `package.json` in the root directory with a `start` script. This is how the platform knows how to run the app.

```json
{
  "name": "my-app",
  "version": "1.0.0",
  "scripts": {
    "start": "node server.js"
  },
  "dependencies": {
    "express": "^4.18.0"
  }
}
```

The platform runs `npm install` followed by `npm start` to boot the application.

### Entry Point

The app needs a clear entry point referenced by the `start` script. Common patterns:

- `node server.js`
- `node index.js`
- `node app.js`
- `next start` (for Next.js apps)

### Port Binding

The app must listen on the port provided by the `PORT` environment variable. Do not hardcode a port.

```javascript
const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Server running on port ${port}`);
});
```

### Static Sites

For static sites with no server-side logic, include a simple server that serves the static files:

```javascript
const express = require('express');
const path = require('path');
const app = express();
const port = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'public')));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(port);
```

## Supported Frameworks

Node.js Hosting supports any Node.js application or framework that can run via `npm start`. This includes but is not limited to:

- Express.js
- Next.js
- Fastify
- Nuxt.js
- Remix
- Nest.js
- Hono
- Koa
- Static sites served via a Node.js server

If your framework produces a production build and can start via a `"start"` script, it will work on Node.js Hosting.

## Single Application Per Upload

Node.js Hosting expects a single application per upload. Monorepos and multi-app setups are not supported unless a single `npm start` command at the root boots everything the app needs.

If your project is a monorepo, extract the specific app you want to deploy into its own folder with its own `package.json` and upload that folder instead.

For example, if your repo has a structure like `packages/api` and `packages/web`, upload just `packages/web` as a standalone project with its own complete `package.json` and `start` script.

## Project Structure

The platform is flexible with structure. As long as the root contains a valid `package.json` with a `start` script, the app will deploy. A typical structure looks like:

```
my-app/
├── package.json        # Required — must include "start" script
├── server.js           # Entry point (or index.js, app.js, etc.)
├── public/             # Static assets (if applicable)
│   ├── index.html
│   ├── styles.css
│   └── script.js
├── routes/             # API routes (if applicable)
├── views/              # Templates (if applicable)
├── .env.example        # Document required env vars (do not upload .env)
└── CLAUDE.md           # This file
```

## Environment Variables

- `PORT` is provided automatically by the platform. Always use `process.env.PORT`.
- Any additional environment variables needed by the app can be configured through the Node.js Hosting UI after upload.
- Never commit secrets or `.env` files in the upload folder.

## What the Platform Handles

You do not need to configure or worry about:

- SSL/TLS certificates — provisioned automatically
- CDN — included out of the box
- Process management — the platform manages restarts and uptime
- Server infrastructure — fully managed compute

## Deploying from AI Coding Tools

Many customers build their apps using AI-powered tools like Replit, Lovable, Bolt, Cursor, or Claude. These apps can be deployed on Node.js Hosting, but often need small adjustments before they're ready.

### How to get your code onto Node.js Hosting

1. Export or download your project as a zip from the AI tool
2. Unzip the folder locally
3. Check and fix the common issues below
4. Upload the folder through the Node.js Hosting UI

### Common issues and fixes

**Missing or incomplete `package.json`**
Some AI tools don't generate a complete `package.json`. Make sure yours exists in the root and includes a `"start"` script. If it's missing, create one:

```json
{
  "name": "my-app",
  "version": "1.0.0",
  "scripts": {
    "start": "node server.js"
  },
  "dependencies": {}
}
```

Then run `npm install` locally to generate the correct dependencies.

**Hardcoded ports**
AI tools often hardcode a port like `3000` or `8080`. Replace any hardcoded port with `process.env.PORT`:

```javascript
// Before (common in AI-generated code)
app.listen(3000);

// After (ready for Node.js Hosting)
app.listen(process.env.PORT || 3000);
```

**Dependencies in the wrong place**
AI tools sometimes put production dependencies under `"devDependencies"`. Move anything the app needs at runtime into `"dependencies"`.

**Missing entry point**
Make sure the file referenced in your `"start"` script actually exists. AI tools sometimes generate a `main.js` but the start script points to `index.js`, or vice versa.

**Replit-specific files**
Replit projects often include `.replit` and `replit.nix` config files. These are not needed and can be removed before upload. Focus on having a clean `package.json` with the correct `"start"` script.

**Lovable / Bolt exports**
These tools often export frontend-only apps with no server. If your export doesn't include a server file, add a simple one to serve your static files:

```javascript
const express = require('express');
const path = require('path');
const app = express();
const port = process.env.PORT || 3000;

app.use(express.static(path.join(__dirname, 'dist')));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'dist', 'index.html'));
});

app.listen(port);
```

Make sure to add `express` to your dependencies: `npm install express --save`

### Quick validation

Before uploading, run this locally to confirm everything works:

```bash
npm install
npm start
```

If your app starts and is accessible at `http://localhost:3000` (or whatever port), it's ready for Node.js Hosting.

## Framework Setup Examples

### Express.js
Ensure `express` is in `dependencies` (not `devDependencies`) and the `start` script points to your server file.

### Next.js
Use `next build` as a `build` script and `next start` as the `start` script:

```json
{
  "scripts": {
    "build": "next build",
    "start": "next start"
  }
}
```

Next.js apps work out of the box with server-side rendering, API routes, and static generation.

### Nuxt.js
Similar to Next.js — build then start:

```json
{
  "scripts": {
    "build": "nuxt build",
    "start": "node .output/server/index.mjs"
  }
}
```

### Remix

```json
{
  "scripts": {
    "build": "remix build",
    "start": "remix-serve build"
  }
}
```

### Fastify
Same pattern as Express — bind to `process.env.PORT` and use `0.0.0.0` as the host:

```javascript
fastify.listen({ port: process.env.PORT || 3000, host: '0.0.0.0' });
```

### Nest.js

```json
{
  "scripts": {
    "build": "nest build",
    "start": "node dist/main"
  }
}
```

### Network Connectivity

Only outbound connections on ports 80 (HTTP) and 443 (HTTPS) are allowed from the container. Connections to GoDaddy databases are also supported.

Do not rely on arbitrary outbound ports or external services reachable only on non-standard ports — those connections will be blocked at runtime. Design the app to communicate over HTTP/HTTPS only.

## Database (Managed MySQL)

Node.js Hosting includes a managed MySQL database for every app. The platform provisions the database automatically and injects connection credentials as environment variables — no manual setup required.

### Environment Variables

The following environment variables are available at runtime:

| Variable | Description |
|----------|-------------|
| `DB_HOST` | Database hostname |
| `DB_PORT` | Database port (typically 3306) |
| `DB_NAME` | Database name |
| `DB_USER` | Database username |
| `DB_PASSWORD` | Database password |

These are set automatically by the platform. Do not hardcode database credentials — always read from `process.env`.

### Connecting to the Database

Install the `mysql2` driver:

```bash
npm install mysql2
```

Basic connection example:

```javascript
const mysql = require('mysql2/promise');

async function query(sql, params) {
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || '3306'),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME
  });

  try {
    const [rows] = await connection.execute(sql, params);
    return rows;
  } finally {
    await connection.end();
  }
}
```

### Best Practices

- **Use short-lived connections** — open a connection per request and close it in a `finally` block.
- **Use parameterized queries** — never interpolate user input directly into SQL strings.
- **Preview and publish share the same database** — both environments connect to the same MySQL instance. Plan migrations and schema changes accordingly.
- **Use an ORM if preferred** — `mysql2` works with ORMs like Prisma and Drizzle that support MySQL.

### Importing Data

You can import a `.sql` dump file (up to 100 MB) through the Node.js Hosting UI. The import replaces existing tables, so back up data if needed.

### External Databases

Only the managed MySQL database and GoDaddy-hosted databases are reachable from the container. External databases on arbitrary hosts and non-standard ports (e.g. 3306, 5432) are **not reachable** because the platform only allows outbound traffic on ports 80 (HTTP) and 443 (HTTPS). If your external database is accessible over HTTPS (e.g. PlanetScale, Neon, Turso, Supabase), store the connection URL in Secrets through the Node.js Hosting UI and access it via `process.env.YOUR_SECRET_NAME` in your code.

## Pre-Upload Checklist

Before uploading to Node.js Hosting, verify:

- [ ] `package.json` exists in the root directory
- [ ] `package.json` has a `"start"` script
- [ ] All production dependencies are in `"dependencies"` (not `"devDependencies"`)
- [ ] App listens on `process.env.PORT`
- [ ] No hardcoded ports, secrets, database credentials, or local file paths
- [ ] If using the managed database, `mysql2` is in `"dependencies"` and code reads `DB_*` env vars
- [ ] App runs locally with `npm install && npm start`
- [ ] If using a build step, `"build"` script is defined in `package.json`
- [ ] All outbound connections use HTTP (port 80) or HTTPS (port 443)

## Troubleshooting

### App won't start
- Check that `"start"` script exists in `package.json`
- Make sure the entry point file referenced in `"start"` actually exists
- Verify all dependencies are listed under `"dependencies"`

### Port errors
- Never hardcode a port number — always use `process.env.PORT`
- For frameworks that need a host, bind to `0.0.0.0` not `localhost`

### Missing modules
- Ensure all required packages are in `"dependencies"`, not `"devDependencies"`
- The platform runs `npm install --production` so dev dependencies are not installed

### Build failures
- If the app needs a build step (TypeScript, Next.js, etc.), add a `"build"` script
- Check that build output paths match what the `"start"` script expects

## Getting Help

If you run into issues deploying, reach out through the Node.js Hosting interface or contact GoDaddy support.

---

## Project-Specific Notes (DEAD's Dashboard)

This app is a **Next.js 15 (App Router)** dashboard. The notes below record how it
complies with the platform requirements above so future changes stay compliant.

### Entry point & port
- `main` / `start` → `start.js`, which runs Next.js's own production server
  (`next start`) bound to `0.0.0.0` on `process.env.PORT` (see Port Binding).
- `build` → `node build.js` (wipes `.next`, then `next build`). The platform
  runs the build before `npm start`.

### Critical: build toolchain must live in `dependencies`
The platform installs with `npm install --production`, which **skips
`devDependencies`**. Next.js's build needs TypeScript, Tailwind, and PostCSS, so
these are deliberately kept under `dependencies` (not `devDependencies`):
`typescript`, `@types/node`, `@types/react`, `@types/react-dom`,
`tailwindcss`, `postcss`, `autoprefixer`. Moving them back to `devDependencies`
will break the production build with "Could not find a production build in the
'.next' directory."

ESLint is **not** required at build time — `next.config.ts` sets
`eslint.ignoreDuringBuilds: true`, so `eslint` / `eslint-config-next` may stay in
`devDependencies` (used only by local `npm run lint`).

### Critical: do NOT add `vitest` (or anything pulling in `esbuild`) to package.json
Deploys failed twice on `esbuild`, which `vitest` pulls in via `vite`:
1. Archive extract: `tar: can't create hardlink './node_modules/esbuild/bin/esbuild'
   to './node_modules/@esbuild/linux-x64/bin/esbuild'` — esbuild ships its binary
   as a hardlink the platform's `tar` can't recreate.
2. Fresh install: esbuild's postinstall (`node install.js` → `esbuild --version`)
   dies with `EACCES` because the platform sandbox won't execute the binary.

Fix: **`vitest` is intentionally NOT a dependency.** The test runner is invoked
on demand via `npm test` → `npx --yes vitest@^2 run`, so esbuild never enters the
installed tree (package.json *and* package-lock.json). Running tests needs network
(npx fetches vitest). Do not add `vitest`/`vite`/`esbuild` to dependencies or
devDependencies, and if you regenerate the lockfile, confirm it has zero esbuild
entries: `grep -c esbuild package-lock.json` → `0`.

The committed `.npmrc` (`omit=dev`) is kept as defense-in-depth (keeps the prod
install runtime-only) but is no longer load-bearing for the esbuild issue.

### Deploy logs: stale-`node_modules` cleanup warnings (platform-side, usually benign)
A deploy/preview build may print lines like:

```
WARN airo-sandbox: user-specified path does not exist, skipping path=/git-repo …
WARN airo-sandbox: user-specified path does not exist, skipping path=/node_modules …
rm: can't remove '/alloc/customer-app/<id>/preview/node_modules/next/dist/…': Directory not empty
```

What they are — **all platform-side, not our code**:
- The `airo-sandbox … path does not exist, skipping` lines are the deploy
  sandbox trying to bind-mount paths that aren't present at that stage. Benign
  setup noise.
- The `rm: can't remove … node_modules/next/dist/… Directory not empty` lines
  are the platform cleaning the **previous** deploy's `node_modules` before
  extracting the new one, with a shallow (busybox) `rm` that fails on a
  non-empty tree. The platform runs with `cleanAppDirBeforeExtract: false`, so a
  prior deploy's `node_modules/next/dist` lingers and the naive `rm` can't
  remove it. Same family as the esbuild-hardlink / EXDEV-rename quirks above.

Not our scripts: `build.js`/`start.js` only wipe `.next` via Node's recursive
`fs.rmSync(..., { recursive: true, force: true })` — they never shell out to the
`rm` shown here, and nothing from `node_modules/` or `.next/` is committed
(`.gitignore` covers both; `git ls-files | grep -E '^node_modules/|^\.next/'` is
empty). There is no repo-side fix because the extraction/cleanup step is fully
platform-managed (no Docker/CI config on this host).

These can be **fatal**, not just noise: when the `rm` can't clear the prior
deploy's `node_modules/next/dist`, the new archive extracts on top and you get a
half-old/half-new `next` module, which makes the platform's `next build` (or the
runtime) fail — surfacing as a generic "build failed" even though the code is
fine. Confirmed clean on our side: a fresh `npm install` under `.npmrc`'s
`omit=dev` (exactly the platform's install — no devDependencies, no esbuild)
followed by `node build.js` produces a valid `.next/BUILD_ID`. So when the
platform build fails right after these `rm` lines, the corruption is the cause,
not our code.

Remedy — force a **clean slate** so there's no stale `node_modules` to extract
over (in rough order of reliability):
1. **Delete & recreate the preview environment** (wipes
   `/alloc/customer-app/<id>/preview/` entirely) — most reliable.
2. The Node.js Hosting UI's **clean-redeploy / clear-build-cache** option, if present.
3. **GoDaddy support**: "preview deploy can't clean a stale
   `node_modules/next/dist` (Directory not empty) and the build fails — please
   clear the preview app dir." Re-pushing without clearing usually just hits the
   same un-removable stale dir again.

### Icons (`lucide-react`)
Navigation tabs, primary action buttons, and major section headers use
`lucide-react` SVG icons. The vocabulary lives in `lib/icons.tsx` (one icon per
tab via `TAB_ICONS`, plus named exports for actions/headers) — change icons
there, not at call sites, so one glyph keeps one meaning. `lucide-react` is a
**runtime `dependency`** (not dev) because `.npmrc` has `omit=dev` and the icons
render in the shipped UI. It is pure React components with no postinstall/binary,
so it does **not** add esbuild — keep `grep -c esbuild package-lock.json` at `0`.
Dense inline markers (disaster types, weather overlays, severity dots, trend
arrows, voting, affordances) deliberately stay Unicode glyphs.

**Weather condition glyphs** are the one deliberate exception that lives in its
own module: `lib/weatherIcon.tsx` maps an NWS `shortForecast` string (or an
Open-Meteo WMO code) → one lucide glyph + colour, day/night aware. PURE mappers
(`conditionIconId` / `wmoIconId`, unit-tested) + a `<WeatherIcon>` render helper;
used on the Weather-tab `LocationCard` for the current condition + the next-4
period mini-icons. Same vocabulary discipline (one condition → one glyph), same
lucide dep (esbuild stays `0`).

### The OE delta (`lib/oeDelta.ts` → `/api/oe-delta` → `OeDeltaCard` on Glance)
"What changed in the operational environment since you last looked" — the
north star's own verb, and until this nothing answered it: `warning_daily`,
`force_posture_daily` and `sitrep_status_daily` were each read only by the
feature that writes them. PURE join, no model call, one indexed query per
table, so it is cheap enough to sit at the TOP of Glance — above the morning
brief on purpose (the brief is day-cached prose; this is the live delta).
- Anchored on `surface_state`'s new **`oe`** key, bumped AFTER the delta is
  computed so this visit becomes the next baseline (bumping first would compare
  now with now). No recorded look → compares with **yesterday and says so**
  (`firstLook`) — a delta against an unstated baseline is one the user cannot
  evaluate.
- **NET change, not a log**: level at the last look vs level now, one row per
  subject. Went red and back to amber while away → no row (chronicity carries
  recurrence).
- **No baseline → no direction.** A series that began after the last look is
  reported `new` (only if elevated), never "worse" — that would be a claim
  about a past the app never observed. Same floor as `classifyChronicity`.
- **The baseline is the last OBSERVED day at or before the look** — these
  tables are written lazily, so a recording gap is not a level.
- **Improvements are first-class** (`better` bucket, same weight as `worse`) —
  the first place the app shows an OPENING (review §5.4).
- One series per SITREP **LED**, not per base: the axis is what moved.
- Per-kind ordinals (`rankFor`): posture reuses `SEVERITY_RANK`; LEDs `g<u<a<r`;
  I&W `calm<watch<warning<alert`. An unplaceable level is skipped, not guessed.

### The OE delta compares LEVELS SEEN, not days (2026-11-25, "the posture / SITREP / I&W change section doesn't seem to be doing much")
It almost never showed anything, and that was a bug, not a quiet world.
`computeDelta` compared whole DAYS — a series moved only when a row existed
for a day AFTER the day of the last look — and every Glance visit moved the
look to now. So a second visit the same day compared today with today (never
a change), and the first visit of a day usually ran before today's rows were
written (they are written as the page's own assemblies run). Fixed by storing
what the user SAW: **`level_looks`** (user, surface `oe` | `osint`,
last_look_at, last_levels JSON, baseline_at, baseline JSON) via
`lib/levelLooks.ts` `lookDelta(email, surface, series, {write})`. PURE in
`lib/oeDelta.ts` (tested in `tests/oeLook.test.ts`, which reproduces the old
miss): `levelSnapshot` (each series' latest placeable level),
`rollLook(state, current, now)` — a look ≥ `SESSION_GAP_MS` (1 h) after the
previous one starts a new VISIT whose baseline is what was last seen; a look
inside the gap keeps the visit's baseline, so a reload or a board polling all
morning never wipes what moved — and `deltaAgainstLook` (worse / better / new
against the snapshot; no stored look → `computeDelta`'s "since yesterday").
Writers: the Glance card (`/api/oe-delta`) and the command board's Δ column
(`commandsAssemble.userDelta`, surface `osint`; its `sinceMs` is now the
baseline's time, which the Crisis map's "new since look" lens reads). Readers
that must not move the look pass `write:false` (assistant OE context, Ask).
The card names its anchor ("since your last look 3h ago") and re-reads when
the page returns after 30 min. SITREP rows keep the day's WORST LED, so an
improvement inside a day shows the next day; posture and I&W keep the latest.
`computeDelta` stays for the first look and the tests. No new npm dep.

### Severity vocabulary (`lib/severity.ts`) — one home, one direction
Force-protection severity (`green | unknown | amber | red`) lives in
`lib/severity.ts` (PURE, client-safe, tested) — the same rule as `lib/icons.tsx`:
change it there, not at call sites. Before this, `SEV_RANK` was defined **six
times in two contradictory directions** (`forceProtection` higher-is-worse; the
two components rendering its output lower-is-worse). Each file was
self-consistent so nothing was visibly broken, but any comparison moved across
that boundary was silently backwards, and the two `SEV_DOT` tables even
disagreed on the colour of `unknown`.
- **Direction is HIGHER-IS-WORSE and the ordinals are load-bearing**:
  `green:0 unknown:1 amber:2 red:3`. `forceProtection` multiplies by them
  (`rank * 20`), so moving a value silently rescales every score. A test pins
  them.
- **`unknown` sits ABOVE `green`** — "UNKNOWN is not clear" as an ordering.
- **Components must use the helpers, never the numbers**: `isWorse`,
  `worseOf` (first arg wins a tie, matching the original reducer), `worstOf`
  (empty → `unknown`, never a guessed green), `byWorstFirst` (comparator;
  chain a tie-break with `||`), `asSeverity` (untrusted → never defaults to
  green). This is what removes the direction hazard, not centralising alone.
  Both components previously decoded a numeric "worst" back through a
  hardcoded `["red","amber","unknown","green"][n]` — gone; `worstOf` returns
  the level itself.
- `forceProtection.ts` re-exports the `Severity` type so existing
  `import type { Severity } from "./forceProtection"` sites keep working.
- Display tokens (`SEVERITY_DOT` hex for SVG/inline, `SEVERITY_TEXT`,
  `SEVERITY_BORDER`) live there too. COCOM labels: `AOR_LABELS` and the
  dash-for-unknown `COCOM_LABEL` are both in `lib/aor.ts`.
- **Deliberately NOT unified**: `lib/disasters.ts` (has `orange`),
  `lib/severeWeather.ts` (NWS `Extreme/Severe/Moderate/Minor`) and the
  Household wellbeing tone (`red/amber/calm`) are different vocabularies with
  different level names. Forcing them into one enum would be the opposite
  mistake.

### Weather tab rebuilt (2026-10-06, `docs/REVIEW-2026-10.md` §8 W1–W9, all four decisions as recommended)
- **Weather where you are, on Glance** (`components/glance/WhereYouAre.tsx`
  under the clocks ← `/api/weather/here`): the effective location by the
  clocks' own rule (active TDY › home; `getActiveTrip` on the device day),
  conditions now + today (Open-Meteo), the NEAREST tracked airfield within
  300 km (registry airfields) with its flight category, the TAF turn
  (`getTafOutlook`) and the 30-h model hazard (`fetchLocationHazards`,
  now exported), and home in one muted phrase when away. Cached 10 min
  per user; a dead feed leaves a null and `live` says which — never
  implied clear.
  **Which airfield (2026-11-04, "why does LLBG show up instead of any of my
  hubs?")**: it took the NEAREST tracked field, any role — and a TDY typed
  as a country ("Jordan") geocodes to the country's CENTROID, which sat
  nearer Ben Gurion than the hub at Aqaba. `lib/hereAirfield.ts` (PURE,
  tested in `tests/hereAirfield.test.ts`) `pickHereAirfield(point, fields,
  country)`: your hub › spokes › ★ fields (within `NEAR_KM` 300 or in the
  trip's country, ≤ `COUNTRY_MAX_KM` 1500) › any tracked field in the trip's
  country › the nearest within 300 km; nearest wins inside a tier; nothing in
  range and nothing in the country → no airfield line. `tripCountry` reads
  the trip label's last comma part (else the raw location) and accepts it
  only when it IS a country ("Amman" alone names none). The response carries
  `why` + `whyLabel` ("your hub", "tracked field in Jordan", "nearest
  tracked field") and the strip shows it beside the ICAO (violet for your
  own). The point's weather is still the trip's geocode — a country-level
  TDY reads the centroid's sky; type the city on the trip for a closer read. The brief's `weather` lines (already in the cached
  brief) now render on the OPEN Glance card too (`Briefing.weather`).
- **Tab order**: header (counts + ＋ Place / ＋ Airfield / manage / Refresh)
  → **sources strip** (`WeatherSources.tsx` — one chip per keyless feed,
  what it supplies, ok / down / none-here from THIS render; feeds are not
  user-removable, the strip says so) → **Places** (TDY · home · civil
  points; ✕ on civil cards → `postTrack({kind:"place", remove})`; ＋ →
  `openTrackPicker({kind:"place"})`) → **My airfields by combatant
  command** (`AirfieldsByCommand.tsx`: registry airfields from
  `/api/track`, hub › ★ › spokes › rest, LED + "worst: ICAO — why" per
  COCOM header, quiet commands one line, `hide green`) → **Threats &
  disasters by command** (`ThreatBoard.tsx` rewritten: alerts / tropical
  / hazards / disasters as rows under one COCOM header each, worst first,
  `near …` + source per row; alerts resolve their location LABELS to AORs
  through the tab's `points`) → the map, which **follows the selected
  place OR airfield** → space weather.
- **Airfield cards**: decoded METAR, the **24-h TAF category bar**
  (`tafTimeline` — the SITREP's own), worst category ahead with its
  window, the 30-h hazard (threats route now scans the REGISTRY AIRFIELDS
  too, labelled by ICAO — W6: only home + civil places were scanned),
  **crosswind** for the favoured runway end (`/api/weather/metar?xwind=1`
  → `airfieldRunways` × `runwayWinds`, `StationWx.xwind`), a SITREP door
  (`watch:focus {kind:"sitrep"}`), "map", ✕ → the Track picker. UNKNOWN
  says why in words ("the field may not report at this hour. UNKNOWN is
  not VFR").
- **Cards**: Open-Meteo now returns `daily[7]` (`CurrentConditions.daily`,
  `DailyOutlook`, `forecast_days=7`); a card with no NWS periods renders
  the week from it (W4: the TDY card was the thinnest on the page) and
  every card names its source line.
- **Space weather is one sentence** (`spaceWxSentence` in
  `lib/spaceWeatherOps.ts`, pure, tested): "No impact today. HF, GPS
  approaches and SATCOM normal; 3-day outlook quiet." / "R3 in effect.
  HF radio: …" / UNKNOWN when SWPC is unreachable — with the four impact
  LEDs; the Kp / G / R / S tiles, the impact rows, the outlook and the
  caveat fold under "Kp · G/R/S · history".
- Also fixed on the way: **Email tab popovers were clipped** (bug report
  2026-10-06) — the priority-group `<section>` was `overflow-hidden`; it is
  now `relative` with rounded header/last-row and `has-[[role=menu]]:z-30`
  (the card too), so the priority and Family menus render over the next
  group. No new npm dep (esbuild `0`).

### Weather tab: a weather summary per combatant command (2026-12-06, "a high level summary of weather in the respective combatant command … just high level trends and major issues"; mockup `docs/mockups/weather-cocom-summary.html` → `docs/weather-cocom-summary.png`, option B built)
Under each command header in **My airfields by combatant command**, a strip
(`CommandWxStrip` in `components/weather/AirfieldsByCommand.tsx`) rolled up
from what the section already reads per field — no model call, no new feed.
PURE in `lib/commandWx.ts` (tested in `tests/commandWx.test.ts`):
- `fieldHours` — each field's category per hour for 24 h: hour 0 is the
  METAR, the rest the TAF through `tafTimeline` (the card bar's own read);
  nothing covering an hour → UNKNOWN, never VFR.
- `commandWxSummary(fields, followedCountries, now)` → the band (every
  field per hour, worst first), the trend from the command's weight below
  VFR (MVFR 1 · IFR 2 · LIFR 3) now / at worst / at the end: `worsening`
  (worse, then eases — peak window and the end named), `deteriorating`
  (worse to the end of the TAF; red when it ends IFR or worse),
  `improving` (with "N below VFR again HH–HHZ" when it comes back),
  `quiet`, `steady`, `unknown` (nothing reporting — never quiet); the
  sentence counts fields below VFR; an unreporting field is named
  "UNKNOWN, not VFR".
- `mergeIssues` — one row per kind across the command's fields, with the
  fields, the sources and the union window: thunderstorms, freezing
  precipitation / fog, snow, blowing dust / sand (METAR / TAF codes,
  decoded phrase as fallback), IFR or worse, gusts ≥ `GUST_ISSUE_KT` 30
  (METAR, TAF, model), an amber / red favoured-runway crosswind, model
  temperature extremes. **Red only when observed now** (TS, freezing, a
  heavy +SN / +SS / +DS, IFR / LIFR in the METAR, a red crosswind) **or
  the kind that made a model hazard severe** (gusts ≥ 50, LIFR vis, TS when
  nothing else explains it); a forecast is amber at most.
- **Followed countries** (registry `countries`, posture or ★) in the
  command with no tracked field are NAMED, never forecast (a country-centre
  forecast is the Jordan-centroid mistake), with "＋ track a field"; a
  command with followed countries and no field gets its own line.
**`tafTimeline` fix found on the way**: a TEMPO / PROB folded its category
over the WHOLE base period it overlapped, so a 4-h dust TEMPO in a 24-h VFR
period painted the card bar (and the SITREP's TAF bar, export and
closure-conflict test) IFR for the whole day. The base period is now cut at
each overlay's edges; segments cap at 16. Verified in headless Chromium
with routed fixtures (desktop + phone, no overflow, no errors).
No new npm dep (esbuild `0`).

### Daily snapshot by email — step 1 (2026-12-07, "access to the daily generated information … on a computer that has email access but not Internet access"; mockup `docs/mockups/offline-snapshot.html`)
ONE self-contained HTML file of the dashboard, emailed through the user's
OWN Gmail to a confirmed work address (Outlook), opened offline. Decisions:
HTML only (no PDF); **personal email and family information are never in
it**; in: bottom line, what changed, primer, news threads + top stories,
newsletter summaries, the WORK calendar (today + tomorrow), OSINT
(commands, I&W, events, chokepoints, posture moves / chatter / themes), a
static map, airfields + full SITREPs, lines / demand / crews, weather by
command + threats + space weather, the economy read, light-data and Julian
tables, sources. Send now / Send a test / Download, a one-tap **✉ Send
snapshot** on the Glance header and in ⌘K, and the **automatic daily send**
(step 2, built the same day — see "Daily send" below). Ask-by-email and a
second daily send are parked.
- **Pure** (tested in `tests/snapshotExport.test.ts`): `lib/snapshotExport.ts`
  — `SNAPSHOT_SECTIONS` / `sanitizeSections` (junk or empty → all),
  `SnapshotInput`, `snapshotCounts` (with `postureBlind` / `changesBlind` /
  `alertsBlind` — **a read that did not answer is said, never counted as
  zero**, in the file, the subject and the email body), `snapshotSubject`
  ("DEAD daily · Mon 07 Dec · JD 341 · 2 red · 2 UNKNOWN · 2 changes · 1
  source down · as of 0600Z"), `snapshotFilename`, `renderSnapshotHtml`
  (`<details>` sections + a TOC, `ss-` classes, ZERO JavaScript, zero
  external resources, every string through `esc`, "SNAPSHOT AS OF …Z — NOT
  LIVE"), `snapshotEmailHtml` (the Outlook body: tables and inline styles
  only — no details / grid / flex), `snapshotEmailText`, `confirmEmail`.
  `lib/mime.ts` — `buildMime` (multipart/mixed › alternative, base64 76-col,
  RFC 2047 headers, refuses CR/LF in a header and a bad address),
  `isEmailAddress`, `toBase64Url`. `lib/snapshotMap.ts` — `snapshotMapSvg`
  (Natural Earth borders tinted by posture — unwatched = plain land, not
  green — squares for your fields, dots for events; `fitView`).
- **SITREPs embed without iframes**: `lib/sitrepExport.ts` is split into
  `SITREP_CSS` + `sitrepBodyHtml(p, read)`; `renderSitrepHtml` wraps them.
- **Server** `lib/snapshotAssemble.ts` `assembleSnapshot({email, sections,
  accessToken})` — every surface bounded (`withTimeout`), UNAVAILABLE when
  it does not answer; **no model call**: it reuses reads already made —
  `lib/readMemo.ts` remembers the last Commander's Read per base and the last
  Economic Warfare Read (hooked into `/api/sitrep/read` and
  `/api/markets/brief`), else a deterministic read; the brief is
  `getLatestBriefingFor` (today or yesterday, its schedule / email parts left
  out). The command board is read with **`writeLook: false`**
  (`getCommandBoardBounded` / `userDelta` gained it) — building a snapshot is
  not looking and must not move the OSINT baseline; a pending STUB board
  (no rows, no functional rows, not the quick tier) is UNAVAILABLE, never
  "nothing needs you". Station weather moved into `lib/stationWx.ts`
  (`getStationWx`, the METAR route calls it too).
- **Store** `lib/snapshotStore.ts`: `snapshot_settings` (work address,
  `confirmed_at`, the pending code as SHA-256 of email|address|code only,
  30-min expiry, 5 tries, sections JSON) and `snapshot_sends` (the log,
  newest 60 per user). **A changed address is unconfirmed until its own code
  is typed** — a typo can never send the picture to a stranger; the
  signed-in address itself is refused; a new code at most once a minute.
- **Route** `/api/snapshot`: GET (settings, log, `available`, sending /
  building); GET `?download=1` (the file as an attachment; 202 while it
  builds; a failed build held 60 s); POST `address` · `confirm` · `forget` ·
  `sections` · `test` (a tiny message with an HTML and a text attachment —
  shows what the work mailbox lets through) · `send` (202; builds in the
  BACKGROUND, one per user, coalesced; the outcome lands in the log). Sends
  go through `sendMimeMessage` (Gmail media upload, `gmail.modify` scope),
  refused above 20 MB with "turn off some sections". A built file is reused
  for 10 min.
- **UI** `components/preferences/SnapshotPanel.tsx` in Preferences →
  Connections (address + code, sections saved as you tick, Send now / Send a
  test / ⇩ Download, recent sends); Glance header door "✉ Snapshot" →
  `prefs:open connections`. Verified: the route built a 158 KB file with
  every database surface down (all UNAVAILABLE, no script, no external
  link); the panel driven in headless Chromium at desktop and phone widths
  with a fixture (confirm → test → section toggle, no overflow, no errors).
  Not verified: a real send (no Gmail token in the sandbox) and how the work
  Outlook renders the attachment — "Send a test" is that check.
- **Daily send (step 2, 2026-12-07, "let's do both" — the extension and an
  outside timer — "and a publish button on the site").** The send runs with
  NO browser session, so turning it on (POST `{op:"schedule", enabled, time,
  zone}`) reads the signed-in Google refresh token from THIS request's
  session cookie (`readRefreshToken` in `lib/auth.ts` — `getToken`, secure
  cookie name then plain; the session object never carries it) and stores it
  SEALED (`lib/tokenVault.ts`: JWE, key HKDF-derived from the auth secret for
  this purpose only, bound to the account's email) in
  `snapshot_settings.refresh_enc`. **Turning the send off, or removing the
  address, deletes it** — a credential is never kept unused. The consent
  screen is in Production (confirmed by the operator), so the token does not
  lapse weekly; `invalid_grant` gives the day up with "sign in, then turn the
  daily send off and on" in the log and the panel.
  - **When** (`lib/snapshotSchedule.ts`, PURE, tested in
    `tests/snapshotSchedule.test.ts`): a wall time in a named zone (default
    05:30 UTC = 0530Z; any IANA zone, following its own DST; Z / Zulu / GMT
    read as UTC), the DAY is the zone's calendar day; not due before the
    time; once a day; a failed attempt retried after `AUTO_RETRY_GAP_MS` 10
    min up to `AUTO_MAX_TRIES` 3; more than `LATE_AFTER_MS` 30 min after its
    time the subject carries " · LATE (due 0530Z)"; a missed day is not
    chased into the next.
  - **Who wakes it** (`lib/snapshotScheduler.ts` `runSnapshotSchedule`, one
    pass per ~45 s per process; a due user is CLAIMED by one atomic UPDATE
    (`claimAutoSend`) so no two wakes or processes send twice; the build and
    send run in the background, always fresh): (1) an **in-process timer**
    started from `instrumentation.ts` (first check 2 min after boot, then
    every 5 min — verified firing on the built server); (2) the **capture
    extension's alert poll** — `/api/alerts/check` calls it; (3) an **outside
    timer** — `GET|POST /api/snapshot/tick` with `Authorization: Bearer
    xcap_…` (the capture token) answers counts only and can send nothing that
    is not already due and confirmed; the panel shows the URL to give a free
    cron service.
  - **Middleware fix found on the way**: `lib/auth.config.ts` `authorized`
    redirected EVERY request without a session cookie to /login — including
    the bearer-token routes (x-import, the four captures, alerts/check),
    which worked only because the extension runs in the signed-in browser
    and carries the cookie too. `BEARER_ROUTES` now let a request whose
    header is shaped `Bearer xcap_…` through to those routes and the tick;
    each still verifies the token itself (an unverifiable one is 401; any
    other request still redirects; GET / DELETE on them still need a
    session).
  - `lib/snapshotSend.ts` holds the build / send shared by the route, the
    Glance button and the scheduler (`sendSnapshot(email, token, to, {kind:
    "snapshot"|"auto", subjectSuffix, fresh})`, one per user, logged);
    `snapshot_sends.kind` gains `auto` (shown as "daily" in the log).
  - UI: the panel's **Daily send** block (on/off, time, zone with a
    datalist, the next send in Zulu, the last day's outcome — sent / failed
    try n of 3 / gave up with the reason — and a "What wakes it" fold);
    `lib/snapshotClient.ts` `publishSnapshot()` (Glance **✉ Send snapshot**
    and ⌘K "Send snapshot to work email"): one POST, then polls the log ≤3
    min and toasts the outcome; with no confirmed address it opens
    Preferences → Connections. Verified in headless Chromium with routed
    fixtures. Not verified: a real scheduled send (no database or Google
    token in the sandbox).
No new npm dep (esbuild `0`).

### Docs: running logs and the Append-to command (2026-10-06, `docs/REVIEW-2026-10.md` §9 D1–D6, all four decisions as recommended)
- **A log is a doc of type `log` (📓)** whose body is dated entries —
  `### YYYY-MM-DD — from <source>` + text + a refs line (`_title_ ·
  [source](url) · thread [[label]]`). `lib/docAppend.ts` (PURE, tested):
  `entryMarkdown` / `appendEntry` (append at the END, never rewrite; a
  non-http url is dropped) / `parseEntries` / `latestEntry` (newest DATE,
  not last line) / `entryExcerpt`. The day is the CLIENT's calendar day
  (`todayYmd`) — never guessed server-side.
- **Routes**: `POST /api/documents/:id/append` (snapshot first via
  `appendToDocument`, so an entry is undoable from History; the source
  recorded with `recordExternalLink` so the log shows in the article's /
  email's backlinks); `GET /api/documents/logs` (`listLogs` — type `log`
  with content, reduced to latest-entry excerpt + count); `POST
  /api/documents` is now **idempotent by external link** (D5): a second
  Save-to-Docs of the same article/email returns `{ doc, existing: true }`
  unless `force: true`.
- **The picker** `components/AppendPicker.tsx` (mounted in `TabShell`,
  opens on `docs:append` — `lib/appendClient.ts` `openAppend(payload)`):
  your logs first (most recently appended first — `localStorage
  docs.appendRecents`; titles, aliases, tags searched), other docs, then
  "New log “query”"; the entry is shown as it will land and can be edited;
  one POST; "Open the log". `lastAppendTarget()` powers the one-tap
  "⧉ Append to <last log>" beside a Thesis.
- **Doors**: `components/SelectionChip.tsx` — select ≥12 chars of text
  anywhere outside inputs / the editor / dialogs and a floating "⧉ Append
  to…" chip appears (source = the active tab, url = the nearest link);
  ArticleThesis (append the thesis), NewsCard ⧉, OSINT cluster ⧉, EmailCard
  "⧉ Log", the assistant's replies ("⧉ Append to…" under each), ⌘K "Append
  to a log" (seeds the current selection), and Quick capture's new
  **`append` kind** ("add to my China log: …" → the model names `target`;
  `executePlan` matches a log by title/alias (logs first, then any doc),
  else creates one, and appends with source "capture").
- **Landing** `components/documents/LogsLanding.tsx` replaces "No document
  selected": the logs with their newest entry (open · ⧉ append · ⇩ export),
  ＋ New log (`createLog`); the sidebar has a "📓 Logs" smart view. A
  `docs:changed` window event refreshes the list after an append.
- **Files** (D1–D3): the PDF preview was blocked by OUR OWN CSP —
  `frame-src` had no `'self'` and `frame-ancestors 'none'` applied to the
  inline file response; both are `'self'` now (`next.config.ts`).
  `FilesPanel` rewritten: the WHOLE pane is the drop zone (folders via
  `webkitGetAsEntry`, a `folder` picker), a per-file upload queue with
  retry (serial — the quota is rechecked between files), checkboxes + a
  bulk bar (tag / untag / attach to the open doc or by id / **⇩ .zip** /
  delete) over `POST /api/files/bulk` and `GET /api/files/zip?ids=`
  (JSZip, already a dependency — STORE, duplicate names suffixed), a ⇩ on
  every row; the viewer header has Download / Open (new tab) / Edit /
  Delete as buttons. No new npm dep (esbuild `0`).

### Economy tab fixes (2026-10-06, `docs/REVIEW-2026-10.md` §10 E1–E9, all three decisions as recommended)
Built from the operator's walkthrough ("not sure the items in the country
boxes are working", "how were these chosen, can they be edited", "what is
'actor move'", "chokepoints higher"). The load-bearing pieces:
- **A name is an actor only when the app can PLACE it** (E1):
  `validateActorName` in `lib/economicWarfare.ts` (PURE, tested) accepts a
  curated actor, a catalogue name (`centroidCountryNames` +
  `knownCountryNames` + the curated list), a curated adjective ("chinese")
  or an adjective/compound form of a catalogue name ("Iranian", "Islamic
  Republic of Iran" → Iran, said on the tile as "read as Iran from
  “Iranian”"). Everything else is SKIPPED with a fix: `chokepoint` (the
  name matches a `CHOKEPOINTS` entry — "Hormuz" typed as an AOI country;
  tracked under Chokepoints already), `spelling` (edit distance 1 against
  a short name, 2 against a long one → suggestion, and the editor offers
  "＋ track as Iran"), `unknown`. A bare prefix is deliberately NOT a
  demonym ("Irann" must surface as a typo, not read as Iran).
  `resolveActorRegister(tracked: {name, reason}[], edits)` → `{actors,
  skipped}`; `resolveActors(string[])` is the legacy wrapper. Each actor's
  `reason` names WHERE it is tracked (`AOI “Iran & Hormuz”`, `watched
  country`, `host of OJAQ`, `added in the actor editor`) — the tile shows
  it. Before this a generic actor was built from ANY string and sat at
  Calm forever with a regex that could never match.
- **The register overlay** (E6): `MissionProfile.economy = { exclude[],
  add[] }` (`sanitizeEconomyEdits`, additive, absent on old rows),
  `PATCH /api/mission-profile { economy }` → `patchEconomy` (owner) +
  `resetEconomicWarfareCache()`. Adds come FIRST in the register (explicit
  intent beats the cap); an exclusion removes the tile only — the country
  stays tracked everywhere else, and it is listed under the editor as
  excluded with ↩ restore. `EconomicWarfareBody.skipped` + `.edits` feed
  the **⚙ Actors** editor in `EconomicWarfareBoard` (actors with reason
  and ✕, skipped names with fix/suggestion, excluded with restore, an add
  box, "edit tracking →" `?prefs=mission`); `canEdit` comes from one
  `/api/mission-profile` GET. The tile ✕ is the same PATCH.
- **One author per headline** (E2): `compute()` in
  `lib/economicWarfareAssess.ts` now gathers every actor's GDELT + own
  texts into ONE deduped pool and grades it once with `movesForAll(actors,
  pool)`: every actor the text makes the OBJECT of the measure gets its
  `against` row; of the actors it merely names, `pickAuthor` credits the
  one whose terms sit nearest BEFORE the instrument phrase (else nearest
  after; tie → declaration order) and lists the rest as
  `CoercionMove.mentions` ("also names Iran, China" on the row; the open
  row says "named but not credited"). Before this each actor graded its
  own copy of the same headline and one reopening lit four boards.
  `movesFor(actor, texts)` = `movesForAll([actor], …)`, so the single-actor
  semantics (and tests) are unchanged. `ActorBoard.mentions` = headlines
  in the window that name the actor at all.
- **`reversal` is a fourth `Modality`** (E3) in `lib/chokepointSignals.ts`,
  shared by every grammar that grades mood: `REVERSAL_PHRASES` ("has
  reopened", "traffic has resumed", "lifted the blockade", "tanker was
  released", "sanctions lifted", "mines cleared" …) and `isReversal`;
  `gradeModality` returns it FIRST (a modal must not turn "vows to reopen
  the strait" back into a threat). `MODALITY_FACTOR.reversal = 0`
  everywhere (chokepoint, instrument, cyber), `readActivity` counts it as
  neither act nor threat nor analysis and never makes it the lead,
  `instrumentState` ignores it for the ladder and for own-source
  agreement but names it when it is all there is ("1 reversal reported —
  the measure is being lifted"), `buildTimeline` never plots it,
  `readOfficialNotice` returns null for one, `rankMoves` sorts it last,
  both boards' `MODALITY_CHIP` render it emerald and the row dimmed. The
  old "sanctions lift" class (weight 30 as an ACT) now reads as a
  reversal, which is what it always was.
- **CISA attribution is strict** (E4): `STATE_ACTOR_TERMS` entries split
  into `group` (a named unit / APT / intrusion set — attribution by
  itself) and `state` (the country term, which counts only within ~40
  characters of attribution language: state-sponsored / -backed / -linked /
  -affiliated, nation-state, state|cyber|threat actors, government …,
  intelligence, military, APT n). "Chinese-made routers" names nobody;
  "Chinese state-sponsored actors" names China. `advisoriesNaming` is
  unchanged on top of it (I&W `cyber_pressure`, Regional, Economy all
  read through it).
- **Timeline** (E5): `TimelineDot` carries `modality` / `title` / `source`
  / `moveId`; the strip builds lanes as U.S. · EU/UK · ONE LANE PER ACTOR
  ("Iran — moves") · strait incident · Brent; a threat is drawn hollow and
  dashed; hovering a dot fills a detail line under the strip (date ·
  grade · label · headline · source · open), clicking pins it and opens
  its coercion-board row (`#econ-move-<id>`, scrolled into view).
- **Tiles say why** (E7): driver line = `Shipping active — act: “IRGC
  seized a tanker…”` from `InstrumentSummary.lead` (the strongest own move
  on the driving instrument); learning reads "day N of 14" from
  `ActorBoard.baselineSamples` (the engine's default `minBaselineSamples`);
  a tile with no own move says "named in N headlines, authored none" or
  "no headline names X in the window" — absence of signal, not calm.
- **The read never blanks** (E8): `/api/markets/brief` returns
  `fallbackBrief(ew)` flagged `fallback: true` (the board rendered as
  prose: worst actor, act/threat counts, per-actor board level + drivers +
  latest move, falsifier/affects from the driving instrument, sequences as
  watch items) instead of throwing "Empty read"; cached 10 min not 3 h;
  `EconomicAccessPanel` shows an amber note, does not pin a fallback in the
  client cache, and retries the model ONCE after 30 s (`?refresh=1`).
- **Order on the tab** (E9): Read → **Chokepoints** → actor board → energy
  → regulatory → news.
- **"The model returned an empty read" on every pass (bug report, same
  day)**: the fallback was firing constantly because the model's reply was
  CUT OFF — `max_tokens` was 1024 and eight actor calls (call + falsifier
  + decision line each) need ~1,600–2,400 tokens; the truncated JSON threw
  in `JSON.parse`, the route saw `{}`, and before the fallback this was the
  "Empty read — please retry" of the week before. Two fixes, keep both:
  `MAX_OUTPUT_TOKENS` = 3000 in `/api/markets/brief`, and
  `salvageJsonObject` in `lib/aiJson.ts` (PURE, tested) — repairs a cut-off
  reply by closing the open string and brackets, cutting back to the last
  `,` when that fails — so a reply that overruns the cap still yields the
  actors it finished (`truncated: true`, the panel says an actor or two may
  be missing). A fallback now carries `fallbackReason` (no text / cut off /
  not JSON with the stop reason) and the route logs the first 200 chars of
  an unparseable reply. Any other route that asks the model for a long
  JSON object should parse through `salvageJsonObject`, not bare
  `JSON.parse(extractJsonObject(...))`.
- **"The actor editor doesn't open" (bug report, same day)**: the editor
  rendered BELOW the tile grid — two rows down, off-screen from the ⚙
  button — and the header row could not wrap, so a long live-sensors line
  could push the button past the card's clipped edge. It now opens
  DIRECTLY under the header (above the tiles), scrolls itself into view,
  the button shows ▾/▴ with `aria-expanded`, and the header wraps with the
  sensors line truncated. Verified by driving the real component in a
  throwaway jsdom test (not kept — jsdom/testing-library would pull esbuild
  into the tree).
No new npm dep (esbuild `0`).

### Weather tab cards (`LocationCard` + Open-Meteo enrichment)
The per-location cards fuse two keyless sources: **NWS** (`/api/weather/forecast`,
`/api/weather/alerts`) for the nicely-worded named periods + alerts (US-only), and
**Open-Meteo** (`lib/currentConditions.ts` → `/api/weather/current`, global) for
feels-like / humidity / wind gusts / today's high-low+precip / sunrise-sunset and
a current-conditions fallback. Because Open-Meteo is worldwide, a card shows
current conditions even OCONUS where NWS returns nothing (the card no longer goes
blank — it only shows "unavailable" when BOTH sources are empty). The alert badge
expands in-place to event/headline/window/area. `parseCurrent` is pure + unit-
tested; the fetch is best-effort/fail-safe (null → omit enrichment, never a fake
value). Pure `fetch`, no new dep (esbuild `0`).

### Glance "Global Reach Watch" (de-crowded)
The Glance card fuses six categories — **NEO/evacuation** (State Dept ordered/
authorized departure + recent Level-4), **disasters** (red/near-base/HADR≥50),
**base weather hazards** (Open-Meteo at tracked points/AMC hubs), and the three
"access" degraders read from the cached `/api/force-protection` feed (no new
fetch): **conflict** near a watched base, **GPS/EW** interference, and
**airspace/NOTAM** (runway closures + FIR overflight) — into one ranked list.
The access rows come from `FP_AXES` (one row per elevated conflict/airspace/gps
axis on a `forceWatch` entry); `REACH_CAT_ORDER`/`REACH_CAT_META` drive the chips
+ grouping. NEO scores (ordered 120 / authorized 85) outrank disasters (~≤115) and
weather (≤75), so a wave of evacuations used to evict everything else. Fix
(`GlanceTab.tsx`): each row carries a `cat` (`neo|disaster|weather`); **category
filter chips** (All/NEO/Disasters/Weather, live counts) slice the card, and in the
"All" view any category with **≥3** items collapses to one expandable summary row
(e.g. "5 ordered departures · CENTCOM ×3 · EUCOM · AFRICOM" via `aorBreakdown`),
so disasters & weather always keep slots. Same sources/scoring — presentation
only. Capped to 7 entries in "All", 10 when a chip is selected.

### Crisis map toolbar (decluttered)
The toolbar is a slim single row: **View** (preset dropdown → `viewName`), AOR
chips, **⚙ Layers (N)**, **Legend ▾**, search, Fit/↻/Full, Demand read. View,
Layers, and Legend are **floating popovers** anchored to their buttons
(`relative` wrappers + `top-full`, the toolbar row is `relative z-[20]` so they
overlay the map); an outside-`mousedown` effect closes them (wrappers
`stopPropagation`). The Layers popover holds the grouped toggles; **Mil air** and
**Rings** each get a contextual **⚙** that expands their options inline — Mil air
→ Mobility-only / Tankers (filters the ADS-B feed); Rings → airframe selector +
Max/Light payload (drives the reach-ring radius). Those four used to sit on the
bar full-time. Zero-count layer chips dim (count shown only when >0).

### Crisis tab — one AOR control + COCOM grouping
The map toolbar's AOR control is **chips** (All + the AORs present across
forces/disasters/NEO, from the un-filtered sets so the row is stable), and that
single `aorFilter` drives the **map dots, the Mobility Watch board, AND the ⚠
Watch list** together. With **All** selected, both lists organize under
**collapsible COCOM group headers** (worst-severity dot + count, worst-command
first); selecting one command narrows the whole tab to it (lists go flat).
`ForceWatchBoard` groups its `shown` by `cocom` (keeps the Bases/Countries lens);
the Watch list groups `items` by `it.aor` ("—"/Other for null). AOR chips carry
no counts (they span heterogeneous surfaces — counts live on each group header).

### Crisis watch "All disasters (N)" expander — SUPERSEDED 2026-12-10 (OSINT phase 4: the fold lives in each level's Events section)
The Crisis-map side **⚠ Watch** list is curated to mobility-significance
(`isSignificant` = red severity OR near a watched base OR `hadrScore ≥ 55`, top
events by HADR), so orange/green far-from-base events are intentionally omitted.
Because that confused "why is this on the Weather tab but not the crisis watch",
a collapsible **"All disasters (N)"** row under the Watch list reveals the FULL
AOR-filtered disaster feed — the same `getDisasters()` events the Weather tab's
Global Disaster Watch shows — each clickable to fly the map to it (`DISASTER_GLYPH`
/ `DISASTER_SEV_TEXT`). Both surfaces share one feed; only the Watch list filters.
The map dots already render every disaster with coords — it's the *list* that was
curated. Collapsed by default (`showAllDisasters`). When the feed is long (>8) the
expander gets its own **type + AOR filter chips** (multi-select type, single AOR,
cross-filtered live counts, "showing N of M" + reset) over the FULL coords feed —
independent of the map's global AOR filter, since this is the "browse everything"
surface.

### Map dep (`h3-js`)
`h3-js` is a **runtime `dependency`** used by the Crisis map (OSINT tab) to draw
GPSJam GPS-interference cells as H3 hexagons (`cellToBoundary`). It is pure JS
(emscripten `libh3-browser.js` — no `.node`, no `.wasm`, no postinstall/install
script), so it does **not** add esbuild — keep `grep -c esbuild package-lock.json`
at `0`. It must stay in `dependencies` (not dev) because `.npmrc` has `omit=dev`
and it renders in the shipped UI. The GPSJam upstream JSON key names couldn't be
confirmed from the build sandbox; `app/api/osint/gpsjam/route.ts` parses
defensively — if the GPS layer is empty in production while gpsjam.org has data,
match the real keys there.

### Docs: Compose · Split-at-headings · Templates (`lib/composeDocs.ts`)
Three synthesis-workflow features on the Docs tab, all built on **pure string
math in `lib/composeDocs.ts`** (client-imported — keep it dependency-free and
side-effect-free, same rule as `lib/airfields.ts`; unit-tested in
`tests/composeDocs.test.ts`):
- **Compose** (`ComposeModal.tsx`, opened from the sidebar bulk bar's
  "⧉ Compose"): assemble checked docs into one deliverable — reorder, toggle
  title page / ToC / link-rewrite / metadata / footnotes, preview, then
  **Save as doc** (tagged `synthesis`), **Export .md**, or **Export HTML
  notebook** (`renderNotebookHtml` — a fully self-contained dark-themed page;
  markdown→HTML via the hand-rolled `miniMarkdownToHtml`, which HTML-escapes
  BEFORE transforming, so doc content can't inject markup). `[[links]]`
  between included docs become `#sec-N` anchors; links out become numbered
  footnotes. Anchors are explicit `<a id="sec-N">` tags, not heading slugs.
- **Split at headings** (`DocSplitModal.tsx`, "✂ Split" in the editor header):
  cut one long doc into per-section docs at H1/H2/H3 (`splitAtHeadings`
  ignores headings inside code fences). The master keeps its preamble and
  becomes a `[[wiki-link]]` index (`buildMasterAfterSplit`; unchecked sections
  stay inline); children open with `← part of [[Master]]` so backlinks wire
  themselves. Before rewriting, the client POSTs
  `/api/documents/[id]/versions` → `forceSnapshotVersion` (bypasses the 5-min
  autosave throttle) so the split is always undoable via 📜 History.
- **Templates**: ordinary docs tagged `template` — no schema change. Reachable
  from the sidebar's New ▾ split-button (lists templates, "Save open doc as
  template", one-click seed of `lib/docTemplates.ts` starters) and the editor's
  `/template` slash command (picker inserts the chosen template's body at the
  cursor).
No new npm dep anywhere (esbuild stays `0`).

### Docs: typed links · aliases · unlinked mentions · hover previews
Phase 2 of the synthesis workflow (`lib/linkRelations.ts` + `lib/docMentions.ts`
— both PURE, client-imported, unit-tested):
- **Typed links**: `[[Title | relation: note]]` — relation ∈ supports/
  contradicts/extends/defines/example-of/see-also; an unknown pipe segment is
  a plain note, NEVER an error. **The relation lives in the markdown itself**
  (parsed by `extractWikiLinkRefs`) because `rebuildLinksForDoc` wipes and
  re-derives doc edges from text on every save — DB-only annotations would be
  lost. Stored in new `document_links.relation`/`note` columns (additive);
  one edge per doc pair, typed ref beats plain when both exist. The preview
  renders title + a superscript glyph chip (`RELATION_GLYPHS`/`_CLASSES`);
  Compose/miniMarkdown render just the title (metadata ≠ deliverable prose).
- **Aliases**: `documents.aliases` JSON column (additive). Editor exposes an
  "≈ alias" toggle next to tags. `[[alias]]` resolves in `rebuildLinksForDoc`
  (title match beats alias; JS-side case-insensitive matching because MySQL
  JSON functions are case-sensitive) and in `DocumentsTab.openByTitle` (via
  `/api/documents/titles`, the lightweight id+title+aliases index route).
- **Unlinked mentions** (`findUnlinkedMentions`): scans the open doc for other
  docs' titles/aliases as plain text — word-bounded, case-insensitive, skips
  existing `[[links]]` + code fences, one hit per target doc, names <3 chars
  skipped. Editor panel under backlinks: ⇄ Link (wraps the occurrence in
  `[[ ]]` — SHORT form, alias resolution maps it), Link all (applied
  bottom-up so offsets stay valid), ✕ dismiss (localStorage per doc).
- **Backlinks footer** now shows relation chip + the sentence around the link
  (`getBacklinks` → `BacklinkEntry.linkSnippet`, computed vs the target's
  title AND aliases).
- **Hover previews** (`MarkdownPreview`): hovering a wiki link shows a card —
  target title, this link's relation/note, ~40-word excerpt, tags. Module-
  level caches (5-min title index + per-doc payloads); unresolved titles say
  "click to create".
No new npm dep (esbuild stays `0`).

### Docs: collections · doc types · properties (the organizational spine)
Phase 3 of the synthesis workflow. Three additive `documents` columns:
`collection VARCHAR(64) NULL`, `doc_type VARCHAR(16) DEFAULT 'note'`,
`props JSON NULL`.
- **Collections** are a plain name column — NO join table. Rename = one
  UPDATE (`bulkSetCollection`); "delete" = docs fall back to "No collection".
  Sidebar groups client-side under collapsible headers (named A→Z, ungrouped
  last, pinned float within group; fold state in localStorage). **When no doc
  has a collection the sidebar stays the flat Pinned/other layout** — headers
  only appear once collections exist. Bulk bar "▤ Move" assigns (datalist of
  existing names; empty = clear); the editor has a per-doc picker whose
  "＋ New collection…" input creates by naming. Split children inherit the
  master's collection.
- **Doc types** (`lib/docTypes.ts`, pure): note/theorist/debate/thread/case/
  term/synthesis — one glyph + one colour each, same vocabulary discipline as
  `lib/icons.tsx`. Type badge in the editor tags row; icon on sidebar rows
  (notes stay bare); multi-select filter chips (only types that exist get a
  chip). Typed templates (`docTemplates.ts` now carries `docType` + `props`)
  pre-set both on create-from-template.
- **Properties** (`props` key:value, capped 20×40×200 via `asProps`): edited
  in a ⚙ panel in the editor header; **clicking a value filters the sidebar**
  via a `docs:search` window CustomEvent (no prop drilling). Search grammar
  (`lib/docSearch.ts`, pure, tested): `key:value` tokens split client-side —
  `course:600` → property filter (case-insensitive substring),
  `type:theorist` → type filter, remainder → server FULLTEXT. Export
  frontmatter now emits aliases/type/collection/props (omitted when empty).

### Docs: local graph · lexicon · thread timelines (the payoff layer)
Phase 4 of the synthesis workflow, built on phases 1–3:
- **Local graph** (`DocGraphModal.tsx`, "◉ Graph" in the editor header):
  `/api/documents/graph?id=&depth=1|2` walks `document_links` doc-edges both
  directions (node cap 60) → `layoutGraph` (`lib/docGraph.ts`, PURE, tested)
  places nodes on **deterministic concentric rings** — deliberately NOT
  force-directed (no dependency, no jiggle, same doc → same picture). Node
  ring colour = doc type (`DOC_TYPES[].hex` — raw hex because SVG strokes
  can't take Tailwind classes), edge colour = relation (`RELATION_HEX`),
  dashed = plain link. Click opens, double-click re-centres, ±1/±2 hops,
  labels toggle, hover shows the node's edges in the side rail.
- **Lexicon** (`LexiconPanel.tsx`, third chip on the Docs/Files toggle):
  `/api/documents/lexicon` → `getLexicon()` returns every `doc_type='term'`
  doc with a first-paragraph definition (`termDefinition`, pure, skips
  headings/lists/`← part of` breadcrumbs), link count, and **owner** —
  explicit `props.owner` wins, else the term's most-linked theorist
  neighbour. A–Z jump bar + course chips (from `props.course`).
- **Thread timelines** (`MarkdownPreview` + `parseThreadTrace` in
  `lib/threadTrace.ts`, PURE, tested): in a 🧵 thread doc, the ordered list
  under a "Trace" heading renders as a vertical timeline — numbered stops,
  clickable wiki buttons, relation chips, glosses from the "— suffix".
  Markdown unchanged (Compose/export see a plain list). Docs containing task
  checkboxes render normally — the pre/post split would break
  `data-task-line` offsets, and task toggling wins over the fancy view.
No new npm dep (esbuild stays `0`).

### A trip's label never moves it (2026-11-25, "Spangdahlem (TDY)" at 31.17, 36.94)
The TDY card read "Spangdahlem (TDY)" with Jordan's weather: the trip had been
created as "Jordan" (Nominatim's Jordan point is 31.17 N, 36.94 E) and then
RELABELLED — `PATCH /api/trips` could change dates and the label but never the
location, so the coordinates, the zone and the brief stayed in Jordan under the
new name. Now: PATCH accepts `location`; a changed location is RE-GEOCODED
(422 if it cannot be placed) and `updateTrip({place})` writes location / lat /
lon / feed_key and clears `tz` so `ensureTripTz` looks the zone up again (the
calendar upsert clears `tz` too when the event's coordinates move — compared
FIRST in the SET, because MySQL assigns left to right). `lib/tripLabel.ts`
(PURE, tested): `labelAfterMove` (a label that was only the location follows
it; a typed label stays), `locatedAs` / `tripCardLabel` — the Weather TDY card,
Glance "Where you are" and the Preferences trip list say "located: X" whenever
the label does not name the geocoded place. The trip editor edits Location
(what weather and zone read) and Label (display only) side by side, says when a
save moves the trip, and fires `trips:changed` + `invalidateEffectiveZone()`
(the Weather tab never heard an edit made there). No new npm dep (esbuild `0`).
**Second report (2026-12-06, "I updated my TDY location. The name changed but
the actual location didn't seem to change because the weather doesn't look
right")** — the edit route was already right (a changed Location is located
again), so three other ways it could happen were closed: (1) **Glance "Where
you are" cached per USER for 10 min**, so after any trip edit its immediate
re-read got the old place back — the cache key is now `hereCacheKey(email,
device, trip id + coords + label, home coords)` (`lib/tripPlace.ts`, PURE,
tested in `tests/tripPlace.test.ts`) and the strip also re-reads on
`trips:changed` / `zone:changed`. (2) **An airfield typed as a TDY location
went to Nominatim**, a street-address geocoder that can match any place
sharing the letters: `lib/tripLocate.ts` `locateTripPlace` is now the ONE
door for every writer of a trip's coordinates (the trips route POST / PATCH,
quick capture, the calendar sync) — an ICAO written in CAPITALS, alone or as
the lead token (`icaoToken`: "ETAD", "OJMS – Muwaffaq Salti"; never "Rome"),
resolves through `resolveAirfield` first; anything else geocodes, and the
answer carries what it matched (`display` — Nominatim's `display_name`, kept
on `GeoPoint.display`). (3) **Where a trip landed was never shown**: each row
in the trip editor shows its coordinates (`latLonLabel`), a save says what it
did ("Moved — located at … (49.97°N 6.69°E)" or, for a label-only edit,
"Renamed only — the Location was not changed"; PATCH returns `moved` +
`located`), and when two trips cover today the editor says which one drives
the dashboard (`tripsCovering` — the latest start, `getActiveTrip`'s own
rule) and that the other is not used. No new npm dep (esbuild `0`).
**Same day, "the issue was on the main Weather tab"** — two more, both
fixed: (4) **the map and the lunar card followed a COPY of the selected
card's coordinates** — clicking the TDY card stored `{label, lat, lon}`, so
after the trip moved, the card above showed the new place while the map and
the moon card stayed on the old one. `Sel.placeId` now follows a place card
BY ID (`mapSel` resolves it against the current places each render; a
followed place that is gone falls back to where you are; airfield picks
still copy, they do not move). (5) **A country typed as the location** reads
the country's CENTRE: `countryOnly(location)` in `lib/tripLabel.ts` (tested)
and `locatedAs` now say "the centre of Germany — no city given" whenever the
location is only a country, even when the label contains it ("Spangdahlem,
Germany" over "Germany" used to pass silently). Found on the way, while
driving the Weather tab in headless Chromium: **an error body from
`/api/mission-lines` ({error: "Unauthorized"} after a session expires)
crashed the whole Glance tab** — `LinesStrip` took it as a lines body and
read `.unavailable.length` of undefined; it now accepts only a body with
`lines` (normalising `reads` / `unavailable`) and the outcomes read only one
with `awaiting`. Verified: select the TDY card, move the trip, fire
`trips:changed` → card relabelled, map 31.17 → 49.97, current conditions
fetched for the new point, no page error.

### Morning brief timezone (Auto-by-device, with optional pin)
The brief computes "today", schedule day-labels, and travel weather server-side
against one IANA zone. The client (`lib/briefingPrefetch.ts` +
`components/BriefingModal.tsx` — prefetch, cache-miss, and manual-refresh paths)
sends its **device** zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`) as
`tz` on every `/api/briefing` POST. The route resolves the effective zone from
`prefs.timezoneMode`:
- **`"auto"` (default)** → device `tz` wins (`requestTz → prefs.timezone →
  "America/Chicago"`), so a brief opened on a phone in another zone shows that
  zone's "today" with no setup.
- **`"pinned"`** → `prefs.timezone` overrides the device (`prefs.timezone →
  requestTz → default`), a fixed reference zone for travelers.
The request zone is validity-guarded (`isValidTz`); a bogus value falls through
to the pref. The brief cache key already varies by tz, so flipping zones
regenerates rather than serving a stale day. The mode is set in Preferences →
Profile → Timezone (segmented Auto/Pin toggle; Auto shows the live device zone).
**Event timezones are always honoured**: Google returns timed events as RFC3339
with the offset baked in, so the instant is preserved and merely *formatted* in
the effective zone; all-day events are floating dates taken as-is (no tz drift).
Stored in `user_prefs.timezone_mode` (`VARCHAR(16)`, default `'auto'`).

### Database
- Uses the managed MySQL via `mysql2` (`lib/db.ts`), reading
  `DB_HOST` / `DB_PORT` / `DB_NAME` / `DB_USER` / `DB_PASSWORD` from `process.env`.
- Every table (50+) is created automatically on first connection
  (`CREATE TABLE IF NOT EXISTS`), so no manual schema import is needed.
- All queries are parameterized (`?` placeholders) — never interpolate input.

### Other env vars (set via the Node.js Hosting UI — see `.env.example`)
`NEXTAUTH_URL`, `NEXTAUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
`ANTHROPIC_API_KEY`, `GMAIL_SECONDARY_REDIRECT_URI`, `OWNER_EMAIL`.

Optional feature keys (the feature is simply off when unset, never a hard error):
`AISSTREAM_API_KEY` (live maritime AIS), and ACLED credentials for the Crisis
map's structured-strike layer (`lib/acled.ts`).

ACLED credentials resolve **settings-first, env-override**:
1. **Settings** (preferred): set in Preferences → Sources & feeds → "ACLED
   Strikes". Stored in dedicated `user_prefs.acled_email` / `acled_password`
   columns — deliberately **NOT** part of the `UserPrefs` JSON blob or
   `getUserPrefs()`, so the password never rides along in the `/api/user-prefs`
   GET the browser receives, and a normal prefs Save can't clobber them. They're
   read/written only via `/api/settings/acled` (GET returns email + status, never
   the password; POST verifies then saves; DELETE clears) and the server-only
   accessors in `lib/userPrefs.ts` (`getAcledCredentials` / `saveAcledCredentials`
   / `clearAcledCredentials`).
2. **Env vars** `ACLED_EMAIL` + `ACLED_PASSWORD` OVERRIDE settings when both are
   set (the UI then shows read-only "configured via environment variable").

ACLED uses a Drupal **session-cookie login** (no API key, and NOT OAuth — the
earlier `/oauth/token` password-grant code was wrong and never returned data):
POST `{name,pass}` JSON to `acleddata.com/user/login?_format=json`, which replies
with a session cookie (`Set-Cookie`). We capture that cookie (via undici's
`getSetCookie()`) and send it as the `Cookie` header on
`acleddata.com/api/acled/read` GETs — no bearer token is passed. The session is
cached in-process (12 h; keyed by email, `resetAcledCache()` drops it when creds
change) and re-established on expiry or a 401/403 read. Reads are `limit` 300/type
— under ACLED's 5000/call cap, single page. **ACLED attribution is mandatory** —
the Crisis map renders "Armed Conflict Location &
Event Data Project (ACLED) — acleddata.com" in the sources line + popups; keep it. `lib/acled.ts` is
pure `fetch` (no new npm dep, so `grep -c esbuild package-lock.json` stays `0`).

### Multi-user (crew) — phase 1 shipped, phase 2 pending
The dashboard is now **owner + small crew**: `ALLOWED_EMAILS` (comma-separated,
case-insensitive) admits additional Google accounts alongside `OWNER_EMAIL`
(`lib/allowlist.ts`, pure + tested; checked in the NextAuth `signIn` callback).
The owner remains the admin: diag routes and team-config writes stay
OWNER_EMAIL-gated.

**Phase 1 (shipped)** — crew accounts are SAFE, not yet fully personalized:
- **Per-user personal surfaces** (privacy-leak closure): `briefing_cache`,
  `user_memory` (chat memory + pending exchanges), `surface_state`, and
  `app_ui_state` are keyed by `user_email`. Pre-split rows carry
  `user_email = ''` and are honoured as the OWNER's legacy rows — reads prefer
  the exact-email row and fall back to `''` only for the owner
  (`lib/currentUser.ts`). PK rebuilds run via `KEY_MIGRATIONS` in `lib/db.ts`
  (checked against information_schema, no-ops on fresh installs where the
  CREATE TABLE already has the composite PK).
- **Email/Calendar are inherently per-user** — the Google token lives in each
  session's JWT; the secondary-Gmail token is an httpOnly cookie (per browser).
- **`user_prefs` POST is owner-only** until phase 2: the single shared row is
  team config + the owner's personal prefs, so a crew Save would clobber both.
  Crew gets GET (tabs render off shared config).
- **Per-user AI cost attribution**: `anthropic_usage.user_email` + optional
  `user` on `logCall`; wired on the personal-spend routes (chat, briefing,
  email triage, digest, quick-capture, sitrep read, memory). Shared/background
  calls log '' and report as "shared" in the AI Controls per-user breakdown
  (`AiUsageSummary.byUser`, shown for the last 30 days once >1 identity).

**Phase 2 CORE (shipped)** — the personal/team prefs split:
- `user_personal_prefs (user_email PK, prefs JSON)` holds each crew member's
  PERSONAL overlay. The split lives in `lib/userPrefs.ts`:
  `PERSONAL_PREF_KEYS` (role, priority/deprioritize topics, watchlist, vip/mute
  senders, dismissed VIP suggestions, newsletter sources, disabled news
  sources, local area, theme, timezone+mode) + `pickPersonal` (pure, tested)
  + `sanitizeOverlay` (field-by-field validation; malformed fields DROP, never
  default — absent key = fall through to base).
- **`getUserPrefs(email?)`**: no email (background/shared contexts) or the
  OWNER → the legacy shared row as-is (it carries the owner's personal values
  from the single-user era; the owner has NO overlay row by design). Crew →
  team fields from the shared row + personal fields from APP DEFAULTS (never
  the owner's values) + their overlay.
- **POST /api/user-prefs split**: owner writes the whole shared row (as
  always); crew writes go through `savePersonalPrefs` (personal subset only —
  team fields in their payload are ignored, so a crew Save cannot clobber team
  config). Brief-cache invalidation is scoped: team edit → clear all; personal
  edit → `clearBriefingCacheFor(email)`.
- Per-user prefs are wired into the personally-sensitive routes: user-prefs
  GET/POST, briefing, chat, gmail (vip/mute), newsletters, osint feed
  (watchlist), quick-capture, digest, news-chat. News curation
  (`news_overview_cache`, PK = date) deliberately stays owner-flavored — a
  per-user ctx would make two users' caches fight over one row.

**Phase 2b (BUILT — this note was stale until 2026-10-29)** — `article_prefs`,
`newsletter_prefs`, `saved_items`, `trips` and `contacts` are per user
through `lib/userScope.ts` (`scopeClause` / `pickUserRow`, the legacy-''
rule in one place: the owner reads their rows + the '' legacy rows, crew
read only their own), with the owner backfill and per-user indexes in
`lib/db.ts`. A crew member's TDY does NOT move the owner's zone, Glance
weather or brief. `tests/userScope.test.ts` pins the rule and SCANS `app/`
+ `lib/` for any SQL string touching one of those five tables without
`user_email` / `${sc.clause}` — the build fails on an unscoped query (the
retention prune `DELETE FROM trips WHERE end_date < ?` is the one allowed
global statement). The scan's first run caught the calendar-trip UPDATE
(keyed by an id from a scoped SELECT — safe, now scoped anyway). News
curation (`/api/news/curated`) still reads the OWNER's article prefs by
design (the shared overview cache).

### Secondary Gmail account (the "Add account" OAuth flow)
The Email tab can connect a **second** Google account alongside the NextAuth
primary login. It's a hand-rolled OAuth flow (NOT NextAuth) in
`app/api/auth/gmail-secondary/` with shared helpers in `lib/secondaryOAuth.ts`
and token crypto in `lib/secondaryAuth.ts`. The encrypted token lives in an
httpOnly cookie (`secondary_gmail`), not the DB. Getting this working end-to-end
hit several non-obvious snags — record of what each requires so it isn't
rediscovered:

1. **Callback must be a clean path, no query string.**
   `redirect_uri` = `…/api/auth/gmail-secondary/callback` (its own route), NOT the
   old `…/api/auth/gmail-secondary?step=callback`. Google's authorize endpoint
   rejects some query-string redirect URIs as malformed — which renders on
   desktop as `Error 400: redirect_uri_mismatch` but on **mobile as a bare "400 …
   malformed" page** (same error, stripped rendering — don't be misled into
   thinking it's a mobile-only bug). The primary NextAuth callback works because
   it's already a clean path (`/api/auth/callback/google`).
2. **`redirect_uri` is resolved per-request, env-pinned, normalized.**
   `resolveRedirectUri()` prefers `GMAIL_SECONDARY_REDIRECT_URI` (trimmed —
   a trailing newline from the hosting env UI silently breaks Google's
   byte-for-byte match) but normalizes any value to `${origin}/…/callback`, so a
   legacy `?step=callback` env value is transparently upgraded. If unset it
   derives from the request origin (never a localhost default in prod). It is
   identical across devices, so a working desktop + failing mobile is **never** a
   redirect-URI difference — it's caching or account selection (below).
3. **Register the exact callback in Google Cloud Console** under the OAuth client
   whose ID matches `GOOGLE_CLIENT_ID` (the *same* client primary uses). Verify
   against that client ID specifically — a "duplicate not allowed" message means
   it's already there, but possibly on the wrong client or with a stray trailing
   slash/space that blocks the exact match. Changes can take minutes-to-hours to
   propagate. `GET ?step=debug` (owner-only) returns the exact `redirectUri` the
   flow will send plus `fromEnv`/`clientIdSet`/`clientSecretSet` for diffing
   against the Console without decoding a Google error page.
4. **Redirects are `no-store` + `force-dynamic`, AND the link is uncacheable
   by construction.** Mobile Safari (and sometimes Chrome) caches the
   `initiate`→Google hop and replays a stale authorize URL. The headers only
   stop *re-*caching — a browser that cached the OLD redirect (with the
   rejected `?step=callback` redirect_uri) kept replaying it, which is what
   the phone's bare "400 … malformed" on "Add second Gmail" turned out to be
   (2026-10-04; the desktop, with no stale entry, worked against the SAME
   env-pinned redirect_uri). A cache entry is keyed by the request URL, so
   the UI now links to a clean path no browser has ever requested,
   `/api/auth/gmail-secondary/start`, with a per-tap nonce
   (`lib/secondaryStartLink.ts` — plain href for SSR/no-JS, nonced
   `window.location.assign` on click). The handler is shared
   (`lib/secondaryStart.ts`) with the legacy `?step=initiate`, which still
   works, and the redirect carries `no-store`, `Pragma`, `Expires: 0` and
   `Vary: *`. Do not point the UI back at the query form.
5. **`prompt: "select_account consent"`.** This is an "add a *different* account"
   flow, so `select_account` forces Google's account chooser — otherwise Google
   silently reuses the browser's active session (usually the primary), which is
   why it appeared to work only in incognito (no active session to reuse).
   `consent` stays so we always get a refresh token.
6. **OAuth consent screen / Workspace gates** (Cloud Console → OAuth consent
   screen, and admin.google.com for Workspace accounts): must be **External**
   with the connecting account listed under **Test users**; for a Workspace
   account, the org's **API controls → third-party app access** must allow it (or
   trust the client ID). Restricted scope `gmail.modify` + Testing status means
   **refresh tokens expire after 7 days** → the secondary silently disconnects
   weekly; publish the consent screen to **Production** (bypass the unverified-app
   warning for own accounts) to stop that.

7. **"It switched to my other Gmail instead of adding it" (phones, 2026-10-04) —
   the PRIMARY sign-in must never let Google pick the account.** The secondary
   flow never touches the primary login, but it makes the second account the
   ACTIVE Google session in that browser. The primary sign-in asked for a bare
   `prompt=consent` with no account named, which Google answers with the
   active account — now the secondary. Under the Testing consent screen the
   primary refresh token lapses weekly (item 6), so "Sign in again" came round
   often and each time silently re-established the primary AS the secondary.
   Phones showed it first: a phone's Safari usually holds one Google web
   session (so no chooser ever appeared) and the installed app re-signs-in
   more. Fix, in `lib/primaryHint.ts` (PURE, tested): the sign-in form passes
   `login_hint` + `consent` when it knows the primary — from
   `/login?hint=<email>` (the `SessionExpiredBanner` link carries the expired
   session's own address) or from the device cookie `dead_primary_hint`
   (httpOnly, 1 y, set by `POST /api/auth/primary-hint`, which
   `PrimaryHintSync` in the root layout calls once per load; server-set
   because iOS caps script-written cookies at 7 days, exactly the cadence
   this must outlive) — and otherwise the provider default is now
   `select_account consent`, i.e. the chooser is FORCED. `?hint=none` ("use a
   different account" on the login page) drops the hint deliberately. Two
   guards in the secondary callback close the other ways the symptom
   appeared: a "second" account equal to the primary (case-insensitive) is
   REFUSED (token revoked, `?secondary=same` notice on the Email tab — the
   chooser cannot know which account we already hold), and a callback with
   NO primary session redirects to `/login?error=SecondaryNoSession` instead
   of a bare 401 (the stranded user used to sign in fresh — as the now-active
   second account). `AddAccountButton` shows the primary address beside the
   secondary so a swap or a duplicate is visible, not inferred.

Scopes requested: `gmail.modify` + `calendar.readonly`. `lib/secondaryOAuth.ts`
is `google-auth-library` + `@googleapis/gmail` only (no new esbuild —
`grep -c esbuild package-lock.json` stays `0`).

### Crisis map conflict layer (UCDP, was GDELT GEO)
The Crisis map's "Conflict" layer (`lib/conflictEvents.ts` → `/api/osint/conflict`,
shared with the AI crisis read) is sourced from **UCDP** (Uppsala Conflict Data
Program GED) — keyless, georeferenced. It **replaced GDELT's GEO 2.0 API**, which
was retired (every geo path 404s — confirmed via `/api/osint/crisis-diag`). GDELT
is NOT fully gone: its **DOC 2.0** API still powers the TDY local-news strip
(`lib/localNews.ts`), which is alive. GED row order is **arbitrary** (per UCDP's
docs), so `getConflictPoints` filters recency server-side with the **`StartDate`**
parameter (operates on `date_end`) and pages `Result[]` — it does NOT slice a
page. UCDP ships a **monthly candidate** dataset (`YY.0.M`, e.g. `26.0.4`, ~1-2mo
lag) plus a **yearly** GED (`26.1`, covers through the prior year). Candidates
increment monthly, so `ucdpVersionCandidates()` lists them newest-first (current
month down) then the yearly fallback, and `resolveVersion()` probes + caches
(24h) the first that returns rows. `diagnoseUcdp()` reports the resolved version
+ newest event date so freshness is visible. **UCDP's API now requires a token**
(returns 401 `API token required. Add header: x-ucdp-access-token:` otherwise) —
set `UCDP_API_TOKEN` in the env (`ucdpHeaders()` sends it). **Without a token the
Conflict layer falls back to keyless ReliefWeb** (`reliefWebConflictPoints` — UN
OCHA complex-emergency/conflict/insecurity situations plotted at country centroid
via `primary_country.location`; coarser than UCDP's precise events). Each
`ConflictPoint` carries `src: "ucdp" | "reliefweb"` and the route returns
`source`, so the map badge + popup attribute correctly. ACLED stays the
higher-fidelity layer, but its free tier embargoes data <12 months old (the diag
surfaces this as a `restriction`).

### Crisis map airfields (`lib/airfields.ts` + OurAirports fill)
The Crisis map's **Gateways** layer and the Demand read's access hints come from
two sources:
- `lib/airfields.ts` — curated AMC hubs + C-17/C-130 gateways. It must stay
  **pure data + math**: the haversine is **inlined**, NOT imported from
  `lib/disasters.ts`. This is load-bearing — `CrisisMap.tsx` (a client component)
  imports `GATEWAYS` from here, so re-adding the `disasters` import would drag
  `rss-parser` (and its tree) into the **client bundle**. Keep it dependency-free.
- `lib/ourAirports.ts` — the global "search others" fill. Lazily fetches +
  caches (24 h) the keyless OurAirports CSV
  (`davidmegginson.github.io/ourairports-data/airports.csv`), filtered to
  large/medium airports. Pure `fetch` + a hand CSV split (no new dep → esbuild
  stays `0`). The Demand read (`/api/crisis-read`) uses it only when no curated
  gateway is within ~600 km. Verified in prod: ~5,276 fields.

### Airfield runway capability (`lib/ourAirports.ts` + `runways.csv`)
"Can a heavy actually land here?" — `lib/ourAirports.ts` also lazily loads the
keyless `…/ourairports-data/runways.csv` (24 h cache), keeping the **longest OPEN
runway + surface** per ICAO and classing it **planning-grade**: `C-17` (≥7000 ft
hard), `C-130` (≥3500 ft), else `light` (`classify()`; thresholds are advisory,
not assault minimums). `airfieldCapabilities(idents)` + `capTag()` are the
accessors; `nearestOurAirports` carries `cap`. Surfaced in: the **AMC demand
read** access hints (`[13123ft asph · C-17]`), the **Crisis-map Gateways popups**
(via `/api/airfield-capability?icao=`), reusing the same CSV splitter (esbuild
stays `0`).

### Force Protection weather is anticipatory (TAF)
`assessWeather` scores current METAR **and** a TAF outlook: `getTafOutlook(icaos)`
(`lib/aviationWx.ts`, reuses the Weather tab's `decodeTaf`, 30 min cache) returns
the worst forecast flight category in the next ~18 h. When the forecast drops
below MVFR and worse than what's observed, the weather axis adds an amber
`TAF: IFR forecast by 14Z` signal — which flows into Ground Truth access + the
force read. `ForceContext.aviationTaf` carries it (tests set `aviationTaf: {}`).

### Crisis map reach is planning-grade + tanker filter
`AIRFRAMES` carry **light (ferry) vs max-payload** reach per type (+ C-130J); a
**Max/Light payload** toggle drives the reach rings, all relabeled "planning-grade
— no wind, AR sequencing, or diplomatic routing" so they're not mistaken for
flight planning. A **⛽ Tankers** toggle on the Mil air toolbar filters the ADS-B
layer to refuelers (`lib/aircraftTypes.isTankerType` — KC-46/135/10/30, Il-78,
A330 MRTT, KC-130).

### Crisis map INFORM Risk (`lib/inform.ts` → World Bank Data360, NOT JRC)
The **INFORM Risk** layer (structural country crisis-risk index `INFORM_OVRL`,
0-10) is sourced from the **World Bank Data360** API
(`data360api.worldbank.org/data360/data?DATABASE_ID=DRMKC_INFORM&INDICATOR=INFORM_OVRL`),
NOT the JRC site. Why: the JRC GRI API (`drmkc.jrc.ec.europa.eu`) **resets
datacenter IPs** on its data endpoint (`read ECONNRESET`) — its lightweight
`/workflows/` metadata call succeeds but the Scores call dies mid-response —
almost certainly server-side anti-scraping, not fixable from our side. Data360 is
a CDN-backed, programmatic-access host. Response is OData (`{ value: [...] }`,
rows carry `OBS_VALUE` / `TIME_PERIOD` / `REF_AREA` ISO3 / `REF_AREA_NAME`); we
keep the latest year per country and plot at `countryCentroid(REF_AREA_NAME)`
(loose name match, same as NEO advisories — only crisis-prone centroids plot).
Keyless, pure `fetch` (esbuild `0`). The data360 contract was pinned from the
official `worldbank/data360-mcp` client source.

**INFORM Severity is intentionally NOT implemented**: the Data360/JRC GRI dataset
is Risk-only (0 severity workflows), and Severity is distributed as **Excel on
HDX** — adding it would need an xlsx parser + CKAN discovery. The map has no
Severity toggle. Don't re-add one without wiring that separate source.

### Crisis map: a blank map is a bug, never a quiet world
Three separate ways the map could go empty with nothing said — all now named
on screen, because "the OSINT map isn't displaying" is indistinguishable from
"nothing is happening" to the person reading it.
- **Render exception** — the map composes ~15 feeds and React unmounts a
  throwing subtree, so one malformed row used to blank the whole panel.
  `components/ErrorBoundary.tsx` (the app's first) wraps `CrisisMap` in
  `WatchPane`: it names the failure, prints the message, and retries by
  changing the child `key` (without the key change React reuses the instances
  and re-throws on the same state). Use it for any other composite panel.
- **Refused session** — nearly every layer route gates on the Google
  `accessToken`, so an expired session 401s ALL of them at once, and each
  fetch in `CrisisMap` swallows non-ok (`r.ok ? r.json() : null`). Right for
  one flaky upstream, wrong here. `noteStatus` on the probe fetches raises a
  red "signed out — sign in again" badge, cleared at the top of each refresh
  cycle so re-login clears it.
- **Basemap refusal** — the basemap is the one layer whose failure means
  "there is no map". `lib/basemaps.ts` (PURE data, unit-tested, shared by
  `CrisisMap` and the Regional pane's `IncidentMiniMap` — one list, one fix)
  keeps **two dimensions deliberately separate**: `BasemapStyleId`
  (`dark|satellite|street`) is the user's PICK, persisted cross-device via
  `UI_KEYS.crisisBasemap`; `failedCount` is how many providers in that style's
  chain have been ruled out. Mixing them is how you lose the ability to say
  whether a wrong-looking map is a setting or an outage. A provider that logs
  `TILE_FAIL_LIMIT` tile errors *without ever loading one* is judged to be
  refusing us (ordinary coverage gaps produce errors AND loads) and the chain
  advances, showing a `basemap: <name>` badge. Changing style resets the
  judgement — carrying a previous chain's count would skip the new style's
  first provider untried.
  - Chains: **dark** Esri dark canvas → OSM-darkened · **satellite** Esri world
    imagery → Esri dark → OSM-darkened · **street** Esri street → OSM. Imagery
    degrades to *cartography*, not to a street map — a satellite style falling
    back to streets is surprising.
  - **INVARIANT (test-enforced): every chain has ≥2 entries and ENDS on
    `tile.openstreetmap.org`.** Esri leads all three (real cartography for every
    look, keyless on the legacy MapServer endpoints) but is one vendor; the last
    resort must be the host with no key concept. An earlier draft ended the
    street chain on OpenTopoMap and a test written from this comment caught it.
  - `providerFor` **clamps** rather than indexing past the end — a blank map is
    the outcome this module exists to prevent, so it can never return undefined.
  - Satellite adds `ESRI_REFERENCE_OVERLAY` (place names/boundaries) on top,
    because imagery alone has no labels. It is NOT health-checked and is dropped
    once imagery has fallen back — the cartographic tiles already have labels,
    and drawing both doubles every place name.
  - Esri URLs are `{z}/{y}/{x}` — **row before column**, unlike every other
    entry; getting it backwards yields a map that loads but is transposed.
  - Light providers carry `DARKEN_CLASS` (`.crisis-basemap-darken`, globals.css
    — invert+hue-rotate on the tile pane only; the marker panes are its
    siblings, so marker colours survive). `darken` is a property of the ENTRY,
    not the URL: plain OSM appears twice, darkened inside the dark styles and
    as-is inside street.
  - **Google Maps was considered and declined.** Pulling Google tiles into
    Leaflet (`mt1.google.com/vt/…`) breaches the Maps ToS and gets IP-blocked —
    the CARTO problem with legal exposure added. Maps Platform proper is a
    rewrite of ~55 react-leaflet elements (Google has no `CircleMarker`, no
    `Tooltip`; the radar loop becomes `ImageMapType` overlays) AND makes the
    basemap a metered dependency needing a key plus a billing account. Esri's
    keyless endpoints deliver the same dark-and-satellite look. Revisit only on
    explicit request.

  **CARTO is REMOVED, not demoted, and must not be re-added.**
  `basemaps.cartocdn.com/dark_all` was the primary for both maps. It withdrew
  keyless access and now answers with a nag TILE — an image reading "API key
  required · carto.com" — served as **HTTP 200, content-type `image/png`**.
  That is the worst failure mode a dependency can have: `tileerror` never
  fires, `load` fires happily, and nothing on the client can distinguish that
  graphic from cartography, so the map rendered as broken while reporting
  itself healthy. The `TILE_FAIL_LIMIT` detector only catches providers that
  fail HONESTLY. The generalizable rule: prefer a tile host with **no key
  concept at all** over one whose free tier is a revocable policy — OSM leads
  because it has never had keys and returns a real 403/429 when it wants us to
  stop. `map-diag` keeps a CARTO row as a deliberate **negative control**: it
  reads `status: 200` and healthy, proving a 200 from a tile host means
  nothing.

**`/api/osint/map-diag` (owner-only)** exists because none of this is
verifiable from a dev sandbox: the egress policy blocks every host the map
talks to (tile CDNs, ADS-B mirrors, RainViewer), the same wall that makes DAIP
and travel.state.gov unprobeable. It fetches all of them FROM PRODUCTION and
returns status + a 200-char body snippet per layer, plus `basemapOk` and a
`keyDemands` list that greps the bodies for key/token/unauthorized language —
which is how an upstream's "API key required" gets attributed to a service
instead of being guessed at. Real fetches, never on a page load.

### Crisis map: the combatant commands on the map (2026-11-05, "would you recommend any improvements to give me better awareness of my combatant commands" → "first batch")
The map showed events but never the commands themselves — picking a command
recentred the view and filtered the dots, nothing more. Three changes:
- **Commands layer** (`commands`, its own "Commands" group, ON by default and
  in every preset). `lib/commandOverlay.ts` (PURE, tested in
  `tests/commandOverlay.test.ts`): `featureAor` assigns each Natural Earth
  country to its command BY COUNTRY (the UCP rule — `aorFromCountry` over the
  normalised name, an `ISO3_AOR` table for the spellings the catalogue lacks,
  `NAME_AOR` for the "-99" features Northern Cyprus / Somaliland / Kosovo;
  only Antarctica is unassigned — the test pins it and the seams: Iraq, Syria,
  Israel, Egypt CENTCOM; Turkey, Russia EUCOM; Libya AFRICOM; Puerto Rico and
  Greenland NORTHCOM; Cuba SOUTHCOM). `countryPostures` = worst of the country
  row and every base in it (ISO2 joins the name); `postureFor` → null for a
  country nobody watches (**unwatched is not green** — no tint, a dashed faint
  wash). `countryStyle` = the command's hue (`COMMAND_HUE`, colours the
  severity vocabulary does not use) at 0.07, the posture tint over a watched
  country, everything outside the focused command dimmed. `commandTags`
  builds one tag per command from the COMMAND BOARD'S OWN ROWS (`CommandRow`:
  I&W level + learning, worst posture count, demand arrow ↑ → ↓; "no board" /
  "nothing watched" / "demand —" said, never blank; the border is the worse of
  the I&W tone and the posture tone, all-UNKNOWN reads unknown) — the map
  computes no level of its own. Oceans are NOT drawn: the UCP's maritime
  seams are not in a country file and an invented line would be a claim.
- **Data**: `public/geo/countries-110m.json` — Natural Earth 1:110m admin-0
  (public domain), properties trimmed to name / admin / a2 / a3, coordinates
  rounded to 0.01° (179 KB, 56 KB gzip), fetched once per page and only while
  the layer is on (`loadCountries`). Rendered as a react-leaflet `GeoJSON` in
  its own `Pane` (z 350, under the overlay pane's 400) so the re-key on a
  style change never lifts it over a marker; the tags are `divIcon` markers
  (text escaped) — click a tag to focus that command (`pickAor`), click again
  to clear; click a country for its command, posture and the room door.
- **Popups open the room**: `CrisisMapProps.onOpenRoom` (CommandBoard passes
  `openRoom`) → an "Open room →" button on the country, force-posture, NEO,
  disaster, INFORM, outage, hub, CRF and gateway popups. A country or field
  the board does not hold opens as "not on the board", never an error.
- **Only on-layers fetch**: GPSJam, UKMTO, INFORM, outages and launches each
  fetch in their own effect keyed on the toggle + the 5-min cycle
  (`layerFetch`); turning a layer off clears its source-down mark (an unread
  source is not a down one). Their chips show no count until turned on.
  Conflict, ACLED, NEO, disasters and posture still load always — they feed
  the events list and the force rail.
- `lib/aor.ts`: "puerto rico" / "virgin islands" moved to NORTHCOM (the UCP
  assignment; the chatter place list already said so).
- Attribution line: "Command borders: Natural Earth"; the stale "Basemap:
  CARTO" now reads Esri / OpenStreetMap. Verified in headless Chromium with a
  routed posture feed: 177 country paths, Jordan tinted red and Germany green,
  Brazil's popup "USSOUTHCOM · Not in the posture watch — UNKNOWN, not clear ·
  Open room", a room button opening Jordan's room, only the UKMTO and border
  requests at load with the default layers; map-check all ok. Next batch on
  offer: lines as routes, I&W board areas, chokepoint read markers, MARAD
  regions, a time-window control; sources AWC international SIGMETs, NGA
  navigational warnings, FAA KICZ / EASA conflict zones, NASA FIRMS.
No new npm dep (esbuild `0`).

### Crisis map batch 2: straits, I&W areas, your lines, SIGMETs, nav warnings, an event window (2026-11-05, "press on")
Five layers and one control, each reading something the app already computes
except the two new sources. Helpers are PURE in `lib/mapLayers.ts` (tested in
`tests/mapLayers.test.ts`); none of them sets a level.
- **Straits** (`straits`, Commands group, on by default; fetched only while
  on, from the SAME `/api/markets/chokepoints` the Economy tab reads):
  `straitTone` = reported act (red) › declared threat (amber — MARAD
  advisories count here) › reporting (grey: ≥2 analysis pieces or ≥3 nearby
  events) › quiet (dark: "no reporting — absence of signal, not calm"). The
  ring at `radiusKm` is drawn only for act / threat; the popup carries the
  lead headline, the AIS transit state, the strait's why, the MARAD / UKMTO
  counts and a door to the Economy chokepoint board (`app:navigate markets`).
- **I&W areas** (`iwareas`, on by default): `CbBoard.bbox` (new, optional —
  `commandsAssemble` passes `p.geo.bbox`) → `boardAreas` → a `Rectangle`
  outlined in the board's level (calm grey · watch sky · warning amber · alert
  red), dashed while the board is learning, a bad or missing box skipped; the
  popup opens the board's room. CommandBoard passes `iwBoards` from
  `board.details[*].boards`.
- **My lines** (`routes`, on by default; `/api/mission-lines?read=1`, re-read
  on `lines:changed`): `LineFieldRead.at` / `LineFieldInput.at` are new —
  `lineReadAssemble` keeps the coordinates it already resolved (SITREP slot or
  `resolveAirfield`; 0/0 = not placed). `lineRoutes` draws legs between
  consecutive PLACED fields, each the worse of its two ends; an unplaced field
  is named in the popup and its legs left out (never a guessed position);
  planned lines dashed, execution solid; points open the field's room. A store
  that does not answer marks "Lines" in the source-down badge.
- **SIGMETs** (`sigmets`, Threats group, off by default) — NEW SOURCE: the NWS
  Aviation Weather Center data API, keyless, the host the METAR / TAF reads
  already use: `/api/data/isigmet?format=json` (international, every issuing
  FIR) + `/api/data/airsigmet?format=json` (domestic U.S.; AIRMETs dropped).
  `lib/sigmetParse.ts` (PURE, tested): tolerant field names (both
  endpoints' spellings), times as epoch s / ms / ISO / zone-less (= UTC),
  coordinates as `{lat, lon}`, `[lon, lat]`, a string, or a GeoJSON feature;
  expired rows dropped; a SIGMET with no readable area COUNTED (`noGeometry`),
  never drawn as a guessed box; hazard by code then text — volcanic ash /
  tropical cyclone / radioactive red (they close airspace), convection /
  severe turbulence / severe icing amber, the rest slate. Polygon ≥3 points,
  line 2, point 1.
- **Nav warnings** (`navwarn`, Threats group, off by default) — NEW SOURCE:
  NGA Maritime Safety Information broadcast warnings, keyless
  (`msi.nga.mil/api/publications/broadcast-warn?output=json&status=active`:
  NAVAREA IV / XII, HYDROLANT / HYDROPAC). `lib/navWarnParse.ts` (PURE,
  tested): positions read from the TEXT ("34-30.00N 032-00.00E", "26-12N
  124-41E"); one polygon per "BOUND BY" list — and per LETTERED sub-area
  ("AREAS BOUND BY: A. … B. …", never one ring across both); "WITHIN n MILES
  OF" → a circle; leftovers as ≤6 points; no position → counted (`unplaced`),
  never placed. Only OPERATIONAL classes are drawn (firing, launch debris,
  GNSS, mines / ordnance, security — `DRAWN_CLASSES`); wrecks / unlit lights /
  buoys are counted by class, not drawn. Time windows inside a warning are
  free text — shown verbatim, never parsed.
- `lib/mapHazards.ts` (server): `getSigmets` (10-min cache) and
  `getNavWarnings` (30-min), in-flight deduped, a failed read held 60 s,
  `live:false` + reason = UNKNOWN on the map's badge ("AWC SIGMETs" / "NGA
  warnings"). Routes `/api/osint/sigmets` and `/api/osint/navwarnings`;
  **`?diag=1` (owner-only) on each runs the real fetch from production** and
  returns status, bytes, rows, parsed, the no-geometry / class / unplaced
  counts, five sample lines and `rawFirst` (the first raw row, 1,200 chars).
  **Both hosts are blocked from the sandbox — both contracts are UNVERIFIED**;
  the first diag pins them (a renamed field shows as rows > 0, parsed 0).
- **Event window** (toolbar "Events": 24 h / 72 h / 7 d / 30 d / all,
  default all, remembered per browser in `localStorage crisisMap:window`):
  filters EVENTS by when they happened — conflict points, ACLED strikes,
  UKMTO incidents and the list's kinetic rows — and NEVER standing conditions
  (NEO, storms, hazards, disasters, strait reads). An undated event is always
  kept; the control says "N older hidden · M undated kept" (`windowTally`;
  a date-only stamp counts for its whole day).
- Presets: Standard + straits / I&W areas / lines; HADR + lines; Contested +
  I&W areas / straits / nav warnings; Mobility + lines / straits / SIGMETs;
  Force + I&W areas / straits. The INDOPACOM command tag moved to the
  Celebes Sea so it stays on a world-zoom screen.
- Verified in headless Chromium with routed fixtures for the chokepoints,
  SIGMETs, nav warnings and lines: every layer drew (red act strait with its
  ring, a dark quiet strait, a red volcanic-ash SIGMET, an amber firing area,
  a planned line with a red leg, the board's dashed learning box), the window
  control stored its choice, map-check all ok. A first run crashed Glance —
  the cause was the FIXTURE (a lines body without `unavailable`, which a real
  body always carries), not the app.
- Not built (offered): NASA FIRMS active fires (needs a free key). FAA KICZ
  / EASA conflict zones were built 2026-11-26 — see "Conflict zones" below.
- **First production diags (2026-11-05).** **SIGMETs VERIFIED**: isigmet
  200, 155 rows / 155 parsed / 4 with no geometry; airsigmet 200, 1 row
  (a convective SIGMET). The contract is as pinned — `validTimeFrom/To`
  epoch SECONDS, `coords` as `{lat, lon}` objects, `firName` / `seriesId` /
  `hazard` codes (VA, TC, CONVECTIVE), domestic `altitudeHi1`,
  `movementDir` (degrees) / `movementSpd`, numeric `severity`. Two fixes
  from it: (1) **an international SIGMET may carry ONE point in `coords`
  (the volcano) while the area lives in the text** — Fuego's
  "OBS … N1435 W09102 -N1428 W09052 -…". `textPolygon` (PURE, tested
  against the verbatim row) reads the FIRST dash-joined ICAO position list
  of ≥3 points (N/S DDMM, E/W DDDMM, minutes optional; the forecast area
  that follows is a second list and is not taken; a lone "PSN …" never
  starts a ring) when the row's own coordinates give fewer than three;
  `Sigmet.areaFrom` = `coords` | `text` | null and the popup says "area
  read from the SIGMET text". (2) A numeric `severity` is not a qualifier
  (it read "CONVECTION (5)"); a numeric movement direction prints "250°".
  **NGA nav warnings: HTTP 503 with an F5 "apology_objects" page** — an
  outage or a refusal of the server's address, not yet known which. The
  layer reads "NGA warnings" UNKNOWN on the source-down badge, as built.
  The diag now carries `page` (title + visible text of the HTML,
  `htmlPageSummary`), `variants` (the same URL with a plain client header,
  a `navArea=4` query, and the site's home page — status, JSON or not,
  page summary each) and a `read` line: every request 5xx (home page too)
  = outage or address block; a variant answering JSON = our request is
  what the host refuses. If it is a block, the door is the capture
  extension (the UKMTO pattern), not a header change.
  **The next diag answered it: MAINTENANCE.** Every request — the plain
  header, the `navArea=4` query and the site's home page — got the same
  503 page, "MSI IS CURRENTLY UNDER MAINTENANCE … The Maritime Safety
  Information (MSI) Portal is currently unavailable". An outage on NGA's
  side; not a block, not our query. `isMaintenancePage` (tested against
  the verbatim text) now makes the layer's reason "NGA MSI portal is down
  for maintenance … UNKNOWN until it returns", the diag's `read` says so,
  and a maintenance read is held 5 min (not 60 s) before the next try.
  The JSON contract is still UNVERIFIED — re-run the diag once the portal
  is back.
No new npm dep (esbuild `0`).

### Crisis map: conflict-zone airspace (2026-11-26, "do FAA/EASA conflict-zone layer")
Layer **`czones`** ("Conflict zones", Threats group, off by default, in the
Contested and Mobility presets). Two issuers, never merged into one level:
**FAA** KICZ NOTAMs / SFARs — binding on U.S. operators — and **EASA**
Conflict Zone Information Bulletins — a recommendation to EU operators.
- **`lib/conflictZones.ts` (PURE, tested in `tests/conflictZones.test.ts`)**:
  `parseKiczNotam` (number `A0014/22` — read next to an underscore too; level
  in the FAA's words: PROHIBITED / PROHIBITS → `prohibited`, ADVISORY /
  EXERCISE CAUTION / POTENTIALLY HAZARDOUS → `caution`, else `notice`; FIRs
  from "(OIIX)" / "FIR OIIX" / "<city> FIR" when the words before say FIR or
  the table knows the code — never KICZ / SFAR; altitude "all altitudes" /
  "below FL320" / "FL260 and above" / ranges; a NOTAMC is no zone; **the
  issuer line "UNITED STATES OF AMERICA" is stripped before reading
  countries** — it is never the place), `parseFaaRestrictionsPage` (KICZ
  document links → stubs; level from the label's own words only; a link off
  faa.gov is never kept), `mergeFaaZones` (the NOTAM text wins, a stub fills
  a NOTAM DAIP did not return), `parseCzibListing` (TEXT-based: split at each
  CZIB number — `CZIB-2022-01R14`, `2026-03-R5`; a plain ISO date is never
  one — highest revision per bulletin, title / dates / status from the
  segment, links from `…/czibs/czib-…` anchors on easa.europa.eu),
  `parseCzibPage` (FIRs, countries, "should not operate" → `avoid`, softer →
  `caution`, validity, withdrawn), `czibZone` (withdrawn / superseded /
  expired / past validity → dropped; a page not read reads `avoid`, the
  CZIB's usual wording, and SAYS "recommendation not read"), `placeZone` (FIR
  centroid from `lib/firData` › country centroid for countries no placed FIR
  serves › nothing — **unplaced is counted, never drawn**), `sortZones`.
- **Server** `lib/conflictZonesFetch.ts` → `GET /api/osint/conflict-zones`
  (1-h cache, in-flight deduped, a pass with a dead door held 5 min, the last
  good zones kept when everything fails): **FAA door 1** = DAIP `LOCATION`
  query for `KICZ` (the DoD-CA door the SITREP NOTAMs already use; B)/C)
  times read, an expired NOTAM dropped), **FAA door 2** = the "Prohibitions,
  Restrictions and Notices" page, **EASA** = the CZIB listing (two URLs
  tried) + each active bulletin's page (≤20, 4 at a time, 24-h cache per
  page). `live` = either issuer answered; `faa` / `easa` blocks name each
  door's reason. **ALL contracts UNVERIFIED** (every host is blocked from
  the sandbox): `?diag=1` (owner-only) returns, per door, status / bytes /
  parsed / sample lines and the raw text (`rawFirst` for DAIP, the KICZ
  hrefs and page summary for FAA, the listing's entries + the text segment
  after the first CZIB number, and the first bulletin's parse + excerpt for
  EASA). `parsed: 0` with a 200 → the layout differs; paste the segment.
- **Map**: a CircleMarker per placed point — FAA solid (red prohibited, sky
  advisory, slate notice), EASA dashed amber, larger; AOR-filtered by point;
  popup = id · level + altitude · binding vs recommendation · issued / valid
  · "Pinned at X (FIR / country centroid) — not the airspace boundary" · the
  text as published · source link. Source-down badge "FAA/EASA zones" only
  when NEITHER answered; the Sources line names a single dead issuer and the
  unplaced count. Legend line added. Verified in headless Chromium with a
  routed fixture. Not built: FIR polygons (no keyless boundary source — a
  centroid pin is said as such), I&W / SITREP / alert wiring.
- **First production diag (same day) — three doors VERIFIED**: DAIP
  `LOCATION` + `KICZ` 200, 23 NOTAMs parsed (the shared `group→notams→list`
  envelope, `rawtext`); the FAA page 23 KICZ links; the EASA listing is
  server-rendered, 27 entries with titles and dates (row text: id · status ·
  view · issued · revised · valid-until · title). Fixes from it, all tested:
  (1) an altitude stated only in the coded **Q) line** (`.../000/259/` →
  "SFC–FL259", `qLineAltitude`) is read when the text says none; (2) the
  issuer "United States" / "U.S." is stripped before countries are read on
  the FAA page too (`stripIssuer`); (3) **Caribbean / Latin-American FIRs**
  joined `lib/firData.ts` (MMFO, MMFR, MHCC, MPZL, SKED, SEFG, SVZM, MTEG,
  MKJK, MUFH) — they also serve the Overflight layer and GPS-NOTAM FIR
  matching; (4) a CZIB id written with a SPACE ("2025-01 R3", Sudan) is read
  (never a plain date); a one-line row keeps its title after status / view /
  dates; titles also place by "<city> FIR"; (5) a bulletin naming only a
  body of water ("Persian Gulf and Gulf of Oman") is placed at the region
  (`CZ_REGIONS`, `CzPoint.by: "region"`, popup "middle of the named
  region") — only when no FIR or country placed it, and "Gulf of Oman" is
  never read as Oman; (6) **the bulletin page was read whole** — the site
  menu put Canada / Brazil / Russia / OEJD on a CZIB about Iraq and set a
  wrong issue date. `czibMainContent` reads `<main>` (else `<article>`)
  with nav / header / footer / aside / form and menu-class lists cut out;
  the diag's `easaBulletin` now carries `hasMain`, `mainChars` and the first
  1,500 chars of that content — the bulletin page layout is pinned from the
  next paste (if `hasMain` is false or the excerpt is still menu, refine
  `czibMainContent`).

### Format checks added the same day (run from production, paste back)
- `/api/sitrep/icing-diag?pirep=KDEN` (any ICAO; `&distance=` ≤400 NM,
  `&age=` ≤12 h; defaults 200 / 6): `pirepFieldReport` — every key with how
  many rows carry it, icing read from `icgInt1` vs only the raw /IC group and
  where they disagree, the turbulence keys (`tb…`) and raw /TB count, the
  first verbatim row of each. Use a busy U.S. field.
- UKMTO's packed `location*DDDMMSS`: `dmsCheck` compares it with the decimals
  on the same row — in `/api/osint/ukmto?diag=1` (`api.dms`) and in the
  capture reply, which extension **1.2.14** prints ("DMS vs decimals: N of M
  agree · differ: … · unread: …").
- Fuel NOTAMs: `/api/osint/airspace?diag=fuel` (owner-only, run fresh, no
  cache) → count, groups, rows, codes, five rows verbatim, `rawFirst`;
  `?diag=type&type=<DAIP type>` probes any other query type the same way.
- MOFCOM's main-site path is confirmable only from the extension's run log.
- **Results (same day, first runs on the new build):**
  - **PIREPs VERIFIED** (KDEN, 200 NM / 6 h: 19 rows). Fields as pinned —
    `obsTime` epoch seconds, `lat` / `lon`, `fltLvl` in hundreds of feet,
    `acType`, `rawOb` — plus TWO layers per hazard: `icgInt1/2`,
    `icgType1/2`, `icgBas1/2` / `icgTop1/2` (hundreds of feet) and the same
    `tb…` set with `tbFreq1/2`. Intensities as written ("NEG", "NEGclr",
    "LGT-MOD"). Two changes from it: (1) **icing reads the WORSE of the two
    layers** (a report can carry icing only in layer 2) and that layer's
    base is its altitude for the approach-band test, the flight level only
    when no base is given; (2) **PIREP turbulence is wired** into
    `readTurbulence` (`pireps` input, optional — an older caller says
    nothing): `Pirep.turb` (worse layer, raw `/TB` fallback via
    `rawTurbGroup`), `pirepTurbNear` (60 NM / 3 h, the approach band only —
    cruise chop and NEG never drive): SEV / EXTREME in the band RED
    (observed by an aircraft), MOD AMBER (the card header reads REPORTED,
    the Commander's Read "REPORTED BY A PILOT"), LGT a note; a quiet read
    says "none is not smooth air". Pinned against the verbatim rows in
    `tests/diagFormats.test.ts`.
  - **Fuel NOTAMs**: the envelope is the shared DAIP one (`group: []`,
    count 0 — "active Fuel NOTAMs for Accountability DESC"). The list is
    genuinely empty; the ROW shape stays unverified until DESC issues one.
  - **UKMTO**: production is refused by both hosts (SCCD API 403, page 403),
    as expected — the DMS check can only come from the extension 1.2.14
    capture reply. The store's newest capture was 2026-11-13: the sweep had
    not uploaded UKMTO for 13 days. The diag's reasons are ASCII now.

### Crisis map radar (`lib/` n/a — `/api/osint/radar` + RainViewer tiles)
The optional **Radar** layer (off by default) animates RainViewer precip/
convection. Two CSP facts make it work: the app's `connect-src` (next.config.ts)
does **not** allow `api.rainviewer.com`, so the frame **index** is proxied via
`/api/osint/radar`; the **tiles** load directly from `tilecache.rainviewer.com`
because `img-src https:` allows them. Render note: the loop mounts **all frames
and animates by opacity** (the active frame opaque, the rest at 0) rather than
swapping one TileLayer's `url` — swapping `url` drops the old tiles before the
new load and **blinks**. Keyless, no new dep.
- **"The view dropdown doesn't do anything / I can't toggle the weather
  overlay" (2026-10-27, reproduced in headless Chromium against the build
  with a forged local session)**: the toolbar popovers (View / Layers /
  Legend) closed on a `document` `mousedown` listener, and each wrapper
  carried `onMouseDown={e => e.stopPropagation()}` to keep inside clicks
  from reaching it. **Under the App Router React hydrates the whole
  `document`**, so React's delegated listener and ours sat on the SAME
  node — `stopPropagation` stops the walk to ancestors, not the other
  listeners on the node it is already at — and every mousedown inside a
  menu closed it BEFORE the click landed. The menu opened, the preset or
  chip did nothing. **Outside-click closers decide by containment**
  (`ref.current.contains(e.target)`, the rule DocList / EmailCard / ZonePin
  / TripControls already followed), never by `stopPropagation` on a
  wrapper. The server-state merge from `/api/ui-state` also now yields to a
  click made before it resolved (`userTouched`). Radar: `/api/osint/radar`
  returns `status` + `reason` (8-s timeout) and the map says why when the
  layer is on with nothing to draw — `markSrc("Radar")` joins the
  source-down badge and an amber "radar: no frames — <reason> · blank ≠
  clear" note sits where the loop bar would be; a frame index that answers
  but whose tiles are refused (8 errors before any load, the basemap's own
  test) reads "tiles refused by RainViewer". **RainViewer's free tier
  changed 2026-01-01**: max zoom 7 (the layer sets `maxNativeZoom={7}` so
  deeper zooms upscale instead of requesting a tile the host refuses), 100
  requests per IP per minute, nowcast and satellite withdrawn, the `path`
  used as returned. Neither host is reachable from the sandbox; the
  owner-only `/api/osint/map-diag` probes the index and one tile from
  production — if the note persists there, read that diag first.

### Lazy components render on arrival (`lib/lazyClient.tsx`, 2026-10-27 — found by the browser sweep after the map fix)
The same headless-Chromium harness (the production build, a session
cookie forged with the smoke secret, every tab walked at desktop and phone
widths, every ▾ / ⚙ control clicked) found that **every `next/dynamic(…,
{ ssr: false })` component in the app rendered late or never**: the
Preferences drawer and the Family tab loaded their chunk in ~100 ms and
then did not COMMIT until the shell re-rendered for an unrelated reason —
22 s after the click on a fresh page (the briefing grace timer), never once
the dashboard had settled; a non-lazy modal mounted in 17 ms. React 19.2 /
Next 15.5. On a live dashboard the shell re-renders often enough to mask
it, which is exactly a "the button does nothing" on a quiet day.
- **`lazyClient(load, fallback?)`** does the split by hand: the module is
  imported in an effect and the component goes into STATE, so its arrival
  is an ordinary update React must render; the import runs only in the
  browser (SSR-safe for Leaflet-style modules); the loaded component is
  cached per helper. Used for the Preferences drawer, the Family tab
  (`TabShell`), the Crisis map (`CommandBoard`) and the country mini-map
  (`CountryRoom`). **Do not reintroduce `next/dynamic` for a client-only
  component** without re-running the harness check: open the drawer on a
  fresh page after a 35-s idle and expect it within ~250 ms.
- **A tap is answered at once**: each site carries a fallback (a drawer
  frame reading "Loading preferences…", a Family line, the map's existing
  placeholder) — the old `dynamic()` calls rendered nothing while loading.
- Also from the sweep: the drawer's six section headers carried a fold
  glyph (`▾` / `▸`) over `toggleGroup`, which has been `selectGroup` since
  the sectioned model — a header that pretends to fold. The glyph is gone;
  the header still re-selects (scrolls to top).
- **The harness is `tools/ui-sweep/` (committed 2026-10-27).** Playwright
  is NOT a dependency (esbuild `0`); the scripts `require("playwright")`
  from wherever it is installed on the machine (the build sandbox has it
  preinstalled with Chromium at `/opt/pw-browsers/chromium`; elsewhere
  `npm i -g playwright` + `npx playwright install chromium`). The recipe is
  `session.cjs`: `encode` from `@auth/core/jwt` with `secret: "smoke"`,
  `salt: "authjs.session-token"` and a token carrying `email` = the
  `OWNER_EMAIL` the server was booted with plus a fake `accessToken`, set
  as the `authjs.session-token` cookie on `localhost`; the API routes
  answer 500 without a database and the UI must still stand up. Dispatch
  `app:navigate` / `prefs:open` on `window` to move around. Three probes,
  all against a booted production build (`BASE=http://localhost:<port>`):
  `sweep.cjs` (every tab at desktop and phone widths — ErrorBoundary text,
  horizontal overflow, inert ▾/▴/⚙ controls, page errors; `OUT=<dir>` for
  screenshots; exit 1 on a crash or overflow), `lazy-check.cjs` (opens the
  Preferences drawer and the Family tab on a fresh page after a 35-s idle
  and expects them within 2.5 s — the regression test for the bug above)
  and `map-check.cjs` (the View menu applies a preset and closes, the
  Layers popover keeps its chips, outside clicks close it, the radar note
  appears iff `/api/osint/radar` has 0 frames). Run all three before
  shipping a change to a tab, a popover, a `lazyClient` site or the map.
  Known no-data artefacts in a databaseless sweep: "fold ▴" and
  "★ Must-tracks ▾" read inert because only their glyph changes. **A probe
  never carries a production secret or address** — `SMOKE_SECRET` /
  `SMOKE_EMAIL` are the throwaway values the server was booted with.
  `README.md` in the folder has the run and the reading of findings.

### Crisis map Overflight layer + the DAIP airspace module (`lib/airspace.ts`)
The Crisis-map **Overflight** layer (off by default) and the broader DAIP NOTAM
classes come from `lib/airspace.ts` → `/api/osint/airspace`. **Key contract fact
(confirmed by a live capture, corrects an earlier wrong handover):** DAIP serves
**every** NOTAM query class through **one endpoint** — `POST /daip/mobile/query`
with a JSON body matching its `SearchResult` model (`{type, locs, radius, sort,
acode, lat1/lng1/lat2/lng2, …}`); only the **`type`** field differs and **all**
responses share the identical `group→notams→list` envelope (so `parseDaipNotams`
/ `parseAirspaceGroups` are drop-in for every type). The SPA's `nfir`/`artcc`/
`tfa` paths are just HTML form *fragments* it `.load()`s — **`GET /daip/mobile/
nfir` is NOT a data endpoint (404s).** Confirmed working `type` values: `LOCATION`
(per-base, the original `lib/notams.ts`), `FIR_ARTCC` (enroute/overflight by FIR),
`GPS_WAAS`, `FUEL_NOTAMS`, `MOA`, `ARTCC_TFRS`, `PRESIDENTIAL_TFRS`,
`AREA_BRIEFING` (lat/long box), `EUROPEAN_RVSM`, `FDC_NOTICES`, etc. `locs` and
`locations` are interchangeable; `rawtext` is canonical; **list items carry NO
lat/long** (`mapIt` is just a flag), so map plotting is at the **group level**
(FIR/ICAO → centroid), never per-NOTAM.

- **Network door is shared** — `notams.ts` exports `fetchDaipQuery(payload)`
  (DoD-CA `https`, fail-safe `{configured,raw}`); `airspace.ts` and `getNotams`
  both use it. Production MUST keep the bundled DoD CA (`dodCaBundle()`); the
  system-CA trick is sandbox-probe-only (and the sandbox egress gateway can't even
  TLS-verify DAIP's DoD chain — probe from outside the proxy, see `daip-probe.ps1`).
- **`lib/firData.ts`** is **pure** (country→FIR ICAO + centroid, `resolveFirs()`)
  so the client component can import it without dragging `node:*` in — same rule
  as `lib/airfields.ts`. `lib/airspace.ts` is **server-only** (imports `notams.ts`).
- **Overflight layer** (`CrisisMap.tsx`): `/api/osint/airspace?layer=fir&countries=
  …` fetched for the **watched countries** (from the Forces feed), one CircleMarker
  per FIR at its centroid (size = count, colour = worst alert). `?layer=gps|fuel`
  also work but GPS/Fuel NOTAMs are **system-level / locationless** (no Q-line
  plotting yet) — served by the API but **not** map layers; surface them in a
  panel/Regional if needed. `FUEL_NOTAMS` was **count 0** at capture (plumbing OK).
- Fail-safe like `notams.ts`: `configured:false` (no CA) and `live:false` (fetch
  fail) both mean **UNKNOWN**, never a false "clear". Tested against real captured
  fixtures (`tests/fixtures/daip/`). Pure `fetch`/`https` — esbuild count stays 0.
- **In-process cache** (`cachedDaipQuery`, 10 min, keyed by type+locs e.g.
  `fir:OSTT`): the Overflight layer fans out one call PER FIR every 5-min refresh
  × user, so this is load-bearing for DAIP politeness. Only successful+configured
  results are cached (transient failures retry). `resetAirspaceCache()` clears it.

### Crisis map node flight-category rings (`/api/airfield-weather`)
CRF / hub / gateway markers carry a coloured ring = live **flight category**
(VFR green / MVFR blue / IFR red / LIFR magenta; no ring = UNKNOWN — never imply
a category we lack). This is the third leg of "is this field usable now"
alongside runway capability (OurAirports) and NOTAMs. `/api/airfield-weather?icao=`
batches METAR via `lib/aviationWx.ts getFlightCategories` (NWS AWC, keyless),
chunked to its 12-ICAO cap; `CrisisMap.tsx` fetches the union of CRF+hubs+gateways
when any node layer is on, refreshed on the 5-min cycle, and adds a `Wx:` line to
each node popup. `live:false` (AWC down) → no ring, marked in the source-down strip.

### Crisis map movement layers (Mil air ADS-B + Vessels AIS)
The Crisis map carries the live air+sea movement picture as two toggle layers,
**both off by default** (`components/osint/CrisisMap.tsx`):
- **Mil air** — `/api/osint/aircraft-mil`, a **keyless global** military ADS-B
  feed (community: airplanes.live / adsb.lol). ✈ rotated to track; a mobility-only
  filter (C-17/C-5/C-130/KC-*/A400/An/Il…); AOR filter; and an aircraft↔watch
  correlation that emphasizes aircraft near a watched country/base and shows
  "✈ N within 400 km" in the Force Protection popups. ~30 s refresh.
- **Vessels** — `/api/osint/ships` → `lib/aisStream.ts` (a long-lived server-side
  AISStream **WebSocket** bridge). ▲ rotated to heading; click for name/speed/
  course. **Radius-based (~300 km around home), NOT global** — AIS has no keyless
  global feed like ADS-B, so this is local, and it needs `AISSTREAM_API_KEY`
  (empty layer without it). ~30 s refresh.

The standalone **Aircraft and Maritime OSINT panes were retired** — both are now
layers on this map. Their `AircraftMap.tsx` / `MaritimeMap.tsx` components and the
iframe-provider lists (adsb.fi / VesselFinder / etc.) were deleted. **Don't
delete** `/api/osint/aircraft` (OpenSky) or `/api/osint/ships`: they still feed
the OSINT feed-pane "AOR contacts" strip. OSINT panes are now: **Commands / Feeds / Sources** — see "OSINT tab rebuilt as the command board" below.

### SITREP (OSINT "SITREP" sub-pane — per-base commander's report)
The squadron commander's situation report for 1-4 configured bases (KWRI is
the seeded default). Config: `user_prefs.sitrep_bases` JSON (`SitrepBase`:
icao/label/lat/lon/country/place + optional `artcc`), managed ONLY via
`/api/sitrep/bases` (GET; POST add/remove/artcc — the pane never round-trips
the whole prefs object, and the user-prefs POST **preserves** stored bases
when the field is absent so a Preferences save can't wipe them). Add resolves
ICAO curated-hubs → gateways → OurAirports (`airportByIdent`).
- **Assembler** `lib/sitrep.ts` (server-only, 10-min cache/base):
  one Promise.all over existing sources — AWC METAR raw + decoded categories
  + full TAF (`decodeTaf` periods), NWS point alerts (`aggregateThreats`),
  Open-Meteo current + 3-day outlook, DAIP LOCATION NOTAMs, OurAirports
  runway capability, `getForceProtection` for the single base (composite +
  axes), disasters ≤500 km, GDELT local news filtered by the impact
  vocabulary. **Center NOTAMs**: `base.artcc` (KWRI → ZNY) →
  `getCenterNotams()` in `lib/airspace.ts` — same `FIR_ARTCC` DAIP query +
  cache namespace as Overflight but WITHOUT the `firByCode` gate (US ARTCCs
  aren't in the overflight FIR set).
- **Pure logic** `lib/sitrepSignals.ts` (client-safe, tested): NOTAM display
  buckets (runway/navaid/hours/airspace; amber = closures/fuel-unavailable,
  `fieldClosed` on AD CLSD), `IMPACT_TERMS` news filter (word-bounded),
  `tafTimeline` (24-h category bar; TEMPO/PROB folded by worst category),
  and the wx/ops/threat LED rollups. UNKNOWN discipline everywhere: a dead
  source shows UNKNOWN with the reason, never implied-clear.
- **Commander's Read** `/api/sitrep/read` (POST {icao}): 3-bullet BLUF +
  watch items from the SAME cached payload (claude-sonnet-4-6, gated on the
  `chat` feature, cached 15 min per base+status fingerprint).
- **v2 additions**: `lib/astro.ts` (PURE NOAA-equation sun times + synodic
  moon illumination — planning-grade minute precision, tested on invariants
  not almanac values; polar day/night returns null, never fake times);
  **runway winds** — `airfieldRunways()` (ourAirports keeps per-runway end
  headings from runways.csv in the same 24-h pass) × decoded METAR wind
  (`decodeMetar` — the metar fetch is format=json now, giving windDir) →
  `runwayWinds()` in sitrepSignals (advisory chips: amber ≥20kt cross /
  ≥25 gust, red ≥30; variable wind → no rows); **fuel NOTAMs** (system
  `getFuelNotams()` filtered to the ICAO); **bird/BASH** — NOTAM category
  `bird` gets its own group + a dawn/dusk elevated-activity line derived
  from astro; **daily history** — `sitrep_status_daily` table (worst LED
  per axis per UTC day, `lib/sitrepHistory.ts`) renders a last-7-days strip
  + "worse than yesterday" markers.
- **UI** `SitrepPanel.tsx` (OSINT pane chip "SITREP"): base chips
  (double-click removes), status strip, BLUF, Weather/Ops/Threats/
  Infrastructure cards, inline ARTCC setter, and **⧉ Save to Docs** (dated
  doc tagged `sitrep` + icao). No new npm dep.
- **Infrastructure card (LIVE — contracts pinned from the 2026-07-06 prod
  run of `/api/sitrep/infra-diag`)**: `lib/infraSignals.ts` (PURE parsers,
  tested against the captured samples) + `lib/infra.ts` (server fetchers,
  fail-safe → UNKNOWN). Sources & the non-obvious contract facts:
  - **IODA** (Georgia Tech, keyless): entity code resolved via
    `/v2/entities/query` search (US bases → state region parsed from
    `base.place`, e.g. New Jersey = 4453; else country), then
    `/v2/signals/raw/{type}/{code}`. **`from`/`until` MUST be epoch
    seconds** — relative strings like `now-1d` are silently zeroed
    (`requestParameters` came back `from:0`). Model series (`*-sarima`,
    `*-norm`) are skipped; drop% = latest-vs-baseline medians per raw
    source (bgp / ping-slash24 / merit-nt / gtr). RED needs corroboration
    (2 sources ≥80% or one ≥95); single-source ≥50% is amber.
  - **FAA NAS** (`nasstatus.faa.gov/api/airport-status-information`, XML):
    one national fetch cached 5 min shared across bases; regex-parsed
    Delay_type sections (Ground_Stop_List/Ground_Delay_List/
    Airport_Closure_List/Arrival_Departure_Delay_List). FAA LIDs map to
    OurAirports via `K`+LID for the ≤250 km "nearby" call-outs; nearby
    closure/ground-stop = amber (own-field closure = red). US bases only
    (`nas: null` OCONUS).
  - **USGS gauges** (`waterservices.usgs.gov/nwis/iv`, WaterML): stage
    levels only, informational — flood POSTURE stays with the NWS alerts
    in the Weather card. `noDataValue` (-999999) → null. US only.
  - **Power/comms have NO sensor** — derived from the already-fetched
    GDELT impact news via `splitInfraNews` (the diag's fresh GDELT probe
    429'd: rate budget already spent on local news — do NOT add another
    GDELT call). News can raise the LED to amber, never red; with no
    sensor reporting the LED is UNKNOWN even if news exists.
  `status.infra` = `infraLed(internet, nas, powerNews, commsNews)`; the
  Commander's Read gets INTERNET/FAA NAS/POWER/COMMS lines and the read
  fingerprint includes the infra LED. All keyless, pure fetch (esbuild `0`).
- **v3 (all three approved options)**: (1) **multi-base LED strip** — the base
  chips became status tiles (4 LEDs + driver line + worse-than-yesterday, worst
  axis colours the border; click selects, double-click removes), fed by
  `GET /api/sitrep/summary` → `sitrepSummary(payload)` in `lib/sitrep.ts` (a
  deterministic per-base rollup over the SAME 10-min-cached assembly — no extra
  fan-out after first load; failed assembly → all-UNKNOWN stub, never a missing
  tile). (2) **Morning Brief "⚑ Base SITREP" block** — `BriefingModal` fetches
  the same summary route on open and renders bases with any amber/red (or a
  worse-than-yesterday delta) as full LED blocks; quiet bases collapse to one
  "all green" line. Deliberately NOT baked into the day-cached brief JSON —
  LEDs are fetched live at open so a cached brief never shows stale status,
  and no model tokens are spent (the `line` sentence is deterministic).
  (3) **closure-window timeline** — `closureWindows`/`windowConflicts` in
  `lib/sitrepSignals.ts` (PURE, tested): NOTAM B)/C) ISO times → 48-h bars
  (closure red / U-S amber / fuel-limited sky) grouped per asset
  (`windowLabel` extracts RWY/TWY/NAVAID/Airfield/Fuel), TAF category strip on
  the same axis, and runway-closure × forecast-IFR overlaps called out as
  conflicts. Only window-pattern NOTAMs WITH a parseable time become bars —
  everything else stays a text row (never a guessed bar); open-ended windows
  run to the horizon flagged UFN.
  **A NOTAM's B)/C) times bound how long the NOTICE is valid, NOT when the
  condition is in effect** — construction closures routinely read "SUN TUE WED
  1400-1800, MON 1400-1700" inside a two-month validity span.
  `parseNotamSchedule` / `scheduleOccurrences` (PURE, tested against the real
  A0467/26) expand a published day/hour schedule into one bar PER OCCURRENCE;
  no occurrence inside the horizon means NO bar at all (the NOTAM still shows
  in the text list). Painting the validity span instead drew a solid 48-h
  CLOSED bar and — through `deriveMissionImpact`'s `rwyClose` lookup — a
  PERMANENT single-runway CCIR + PMC for the whole two months: "colour is
  earned" broken in the direction that teaches the commander to stop believing
  the board. When day tokens are present but the times don't parse, the window
  is flagged `indeterminate`, renders as a dashed "SCHED — see NOTAM" outline
  in BOTH the pane and the HTML export, and is excluded from
  `windowConflicts` — an unknown extent cannot assert a weather overlap.
  **A NOTAM is about the asset it names FIRST (2026-10-25, "a closed taxiway
  should not make the airfield NMC — the runway is the primary driver").**
  `lib/notamSubject.ts` (PURE, dependency-free, imported by BOTH the
  server-only categoriser and the client-safe signals, which must not import
  each other): `notamSubject(text)` = airfield (`AD_CLSD_RE`, which refuses a
  taxiway lettered AD) › the earliest of RWY / TWY / NAVAID / APRON tokens.
  ICAO item E) leads with the subject; the runways, aids and hold lines that
  follow PLACE the closed segment. Keyword-first matching read "TWY A CLSD BTN
  TWY B AND ILS HOLD LINE RWY 24" as an APPROACH NOTAM labelled "ILS RWY 24",
  and under forecast IFR `deriveMissionImpact` derived NMC "no usable
  precision approach" from a shut taxiway. Now `categorizeNotam` files a
  taxiway-subject text as `taxiway` (after the explicit "RWY nn CLSD" rank-0
  rule, which still wins), `windowLabel` labels it "TWY A", and in
  `limfac.ts` a taxiway / apron text can never be the `rwyClose` or a NAVAID
  outage — a closed taxiway caps THROUGHPUT at PMC and touches no other
  function. Also tightened: a NAVAID-group item counts as an outage only when
  it says so (`OUTAGE_RE` — U/S, OTS, INOP, CLSD, NOT AUTH, NA, UNUSABLE,
  WITHDRAWN); "GS UNMONITORED" and a RAIM prediction are advisory. Tests pin
  all of it (`tests/limfac.test.ts`, `tests/notams.test.ts`,
  `tests/closureWindows.test.ts`).
  **"Field: CLOSED" is a statement about NOW (2026-10-25, OJAQ read "Field:
  CLOSED (NOTAM)" all day).** `fieldClosed` was a text match — any "AD
  CLSD" NOTAM in the active set painted the field closed for its whole
  validity span, the same mistake the closure timeline fixed for bars: a
  night-hours or construction-schedule closure is in effect for its D)
  hours, not for the two months the notice is valid. `fieldClosureState
  (notams, nowMs)` in `sitrepSignals.ts` (PURE, tested) runs each AD-CLSD
  NOTAM through `closureWindows` and returns `{ now, next, indeterminate }`:
  `now` only when a window covers nowMs or the NOTAM carries NO time at all
  (a standing closure); `next` = the earliest future window as a range
  label; `indeterminate` when a schedule is present but unreadable (reads
  LIMITED, never CLOSED, never clear). `groupNotams(notams, nowMs)` →
  `fieldClosed = closure.now`, `limiting` also true for a scheduled or
  indeterminate closure, and `SitrepPayload.ops.closure` carries the
  object (`ops.runwayCount` from OurAirports beside it). Surfaces say
  "OPEN now — closure scheduled Sun 14:00Z–18:00Z" (summary row, tiles,
  export, Commander's Read). **Same rule in `deriveMissionImpact`**: a
  runway / airfield closure window drives capability only while IN EFFECT;
  a future occurrence inside the 48-h horizon is named on the FMC driver
  ("runway open — RWY closure scheduled –1400Z") and is never today's PMC
  (the old `windows.find` took the first bar, so a closure 20 h out read as
  single-runway ops now). And **the SOLE runway closed is NMC, not
  "single-runway operations"**: "RWY CLSD" with no designator (`windowLabel`
  → "RWY", `parseRunwayClosure` → `["ALL"]`, `categorizeNotam` rank 0) or a
  designated closure where `runwayCount === 1` → Launch & Recovery NMC with
  a `runway_closed` CCIR for the window — OJAQ's A0467/26 reads NMC 1400–
  1800Z Sun/Tue/Wed and FMC with the schedule named the rest of the day.
- **"OJAQ only has one runway, why am I getting this for routine
  construction" (2026-11-02).** An AI surface wrote "RWY 01/19 closure
  begins in ~8 hours — your TDY hub goes single-runway; deconflict inbound
  lift now" about A0467/26 (the MON 1400–1700 construction occurrence).
  Two causes, both fixed: (1) the force-posture AIRSPACE axis
  (`assessAirspace`) turned RED for ANY runway-closure NOTAM in the active
  set — a scheduled closure 8 h off read RED all day — and its signal
  ("RWY … CLSD — starts in 8h") carried no runway count; (2) no model
  prompt was told the count, so the brief / assistant / reads supplied a
  second runway. **`lib/runwayClosure.ts` `runwayClosureRead(n, nowMs,
  runwayCount, label)`** (PURE, tested in `tests/runwayClosure.test.ts`
  against the real A0467/26) is the one judgement: timing from
  `closureWindows` (`now` / `soon` ≤48 h / `later` / `indeterminate` /
  `expired`) × the count — the sole runway (undesignated "RWY CLSD" or a
  count of 1) closed NOW is RED "field closed", one of several is amber
  "N other runway(s) open", an unknown count (0) never assumes a second
  runway; a closure still to come is AMBER for the sole runway and a
  green note for one of several; a schedule whose next occurrence is past
  48 h is a note; a standing closure with no times is in effect.
  `ForceContext.runwayCounts` (OurAirports `airfieldRunways`, bounded 8 s,
  absent = UNKNOWN) feeds it. `deriveMissionImpact` now returns
  **`mission.upcoming`** (`UpcomingClosure`: label, window, hours off, sole,
  count, recurring, routine — `WORKS_RE` for WIP / construction /
  maintenance) and `upcomingClosureLine` is the one sentence ("sole runway
  RWY 01/19 closes 1400–1700Z (in ~8 h; scheduled works, recurring NOTAM)
  — no launch or recovery inside that window, field open outside it");
  it is the FMC driver, the SITREP summary's driver / line (so the brief,
  the assistant and Ask read it) and a NEXT RUNWAY CLOSURE line in the
  Commander's Read, which also gets RUNWAYS AT FIELD and two rules: never
  "single-runway" for a one-runway field, and a scheduled / works closure
  is routine — state the window, ask only when it is not routine or the
  field is closed NOW. An in-effect designated closure with an UNKNOWN
  count is PMC "runway count UNKNOWN", never "single-runway ops".
- **Icing at the field and on approach, and crosswind across 24 h
  (2026-11-17, "I would like to know if icing conditions are expected at or
  on approach to an airfield … add some cross wind analysis")**. Both are
  PURE reads over sources the app already reaches, no model call.
  - **`lib/icingSignals.ts`** (tested in `tests/icingSignals.test.ts`):
    five inputs, each read for what it can honestly say — METAR (`wxRaw`,
    new on `MetarObs`: FZRA / FZDZ / FZFG / PL; and the lowest BKN / OVC /
    VV base whose estimated temperature by the standard lapse rate
    `LAPSE_C_PER_KFT` 1.98 is 0 to −20 °C — cloud the approach descends
    through), TAF (`wxRaw` on `TafPeriod`: FZ / PL codes with their
    window; a TAF has no temperatures, so no FZ code says nothing aloft),
    the MODEL PROFILE (Open-Meteo pressure levels 1000–600 hPa at the
    field: a level 0 to −20 °C with RH ≥ 85 % is `possible`, RH ≥ 95 % and
    ≥ −15 °C `likely`; only levels inside the approach band — field to
    `APPROACH_TOP_AGL_FT` 10,000 ft AGL — count; a layer is bounded by the
    levels that earn its label; WMO 56/57/66/67 = model freezing
    precipitation; freezing level), SIGMETs (the parsed AWC list, hazard
    `icing`, inside the polygon or a vertex within `APPROACH_RADIUS_NM` 30,
    base below the band top) and PIREPs (≤ `PIREP_RADIUS_NM` 60, ≤ 3 h;
    `pirepIntensity` takes the WORSE word of "LGT-MOD"; the raw `/IC` group
    is the fallback). **Colour**: RED only for icing observed or warned —
    METAR freezing rain / drizzle, a SIGMET icing in effect (severe by
    definition), a SEV PIREP in the band; AMBER for freezing fog, ice
    pellets, a cloud deck at icing temperatures, TAF freezing / frozen
    precipitation, a MOD PIREP, a model layer LIKELY inside
    `MODEL_AMBER_HOURS` 12 h, model surface freezing precipitation, a SIGMET
    starting soon; a POSSIBLE layer (or a likely one past 12 h) is a note;
    **UNKNOWN when neither the METAR nor the model answered** — never green.
    Every model line says "(model, planning-grade)"; "no PIREP is not 'no
    icing'" is printed (PIREPs are sparse outside the U.S.).
    `contaminationWindows` (freezing / frozen precipitation observed, in the
    TAF, or modelled) feed the crosswind read.
  - **`lib/crosswind.ts`** (tested in `tests/crosswind.test.ts`): the
    BEST runway end per wind — least crosswind among the ends with a
    headwind (`bestEnd`) — because a field with an aligned runway is not
    limited by its crossing one; `crosswindOutlook` reads every TAF period
    (`windDir` / `windSpeedKt` / `windGustKt` / `windVariable`, new on
    `TafPeriod`), or the model's 10-m wind in knots when the TAF carries
    none (hours merged into runs), over 24 h → rows (dashed = TEMPO / PROB
    risk), the peak and one sentence. Same advisory bands as
    `crosswindFlag` (20 / 30 kt, gust 25 / 35) — never flight-manual
    limits. A variable wind is listed, never computed. **Contamination**:
    a period with ≥ `CONTAM_XWIND_KT` 15 kt crosswind (gust 20) overlapping
    a contamination window reads AMBER ("a contaminated runway cuts the
    usable crosswind"). No runway headings → UNKNOWN.
  - **Server**: `lib/fieldWx.ts` — `getFieldProfile` (Open-Meteo, 36 h
    UTC, knots, 30-min cache per point) and `getPireps` (AWC
    `/api/data/pirep?id=&distance=100&age=3`, 10-min cache; a 204 is "no
    reports"), failures held 2 min and read `live:false`; `getSigmets`
    bounded 12 s. `assembleSitrep` builds `weather.icing` +
    `weather.crosswind` (both optional on the payload) and the weather LED
    is RAISED by an amber / red icing or crosswind read (green / UNKNOWN
    never changes what the METAR and TAF said).
  - **Consumers**: the Weather card's **Icing — field & approach** and
    **Crosswind — best runway, next 24 h** blocks
    (`components/osint/IcingCrosswind.tsx`, a 30-h model-layer strip);
    `sitrepSummary` (tile driver "icing risk" / "xwind 22G31kt", the brief
    line's Icing clause and the best-runway crosswind clause — the old
    any-end rule only for payloads without the outlook); the Commander's
    Read (CROSSWIND NOW / 24H and ICING lines, rules: model lines are
    "conducive / likely", never "icing reported"; judge by the best
    runway; the bands are advisory; the fingerprint carries both levels);
    `deriveMissionImpact` — Launch & Recovery's crosswind exceedance is the
    BEST end's (before, any red end made the field PMC even with an aligned
    runway), METAR freezing precipitation → PMC + CCIR "Freezing
    precipitation observed", a SIGMET icing in effect over the approach →
    All-Weather PMC + CCIR; the HTML export and Save-to-Docs markdown.
    The Weather tab's airfield-card crosswind now uses `bestEnd` too.
    **Crosswind is on the face, not behind a hover (2026-11-20, "I had to
    mouse over to see it")**: the card's Now line reads "RWY 23 · crosswind
    18G28 kt · headwind 3 kt" (TAILWIND in amber), and the 24-h windows are a
    table — window (Z) + change · wind · best RWY · crosswind (its own
    coloured cell, dashed for TEMPO / PROB) · head / tail · "ice /
    contaminated" — instead of chips that packed it into "23 x18G28" and kept
    the wind and head / tail components in a tooltip.
  - **Unverified from the sandbox** (both hosts are blocked): the PIREP JSON
    field names (`obsTime`, `lat` / `lon`, `fltLvl`, `icgInt1`, `icgType1`,
    `rawOb` — read tolerantly, raw `/IC` fallback) and the Open-Meteo
    pressure-level column names. `GET /api/sitrep/icing-diag[?icao=]`
    (owner-only) runs both from production: profile status / hours /
    levels in the first hour; PIREP status / rows / parsed / with icing /
    `rawFirst`. `parsed` 0 with `rows` > 0 means a renamed field. Not
    built: G-AIRMET icing (domestic graphical AIRMETs) and CIP / FIP
    gridded icing products. No new npm dep (esbuild `0`).
  - **Overseas fields (2026-11-18, "make this work for my overseas bases like
    ETAD")**. METAR, TAF, the Open-Meteo profile, OurAirports runways and the
    AWC international SIGMETs were already global; PIREPs are sparse abroad
    and the read says so. Two additions:
    **Military TAF icing groups** — `lib/tafGroups.ts` (PURE, tested in
    `tests/tafGroups.test.ts`): a U.S. military TAF (USAF / Army fields
    abroad) carries `6IchhhT` (Ic 0 trace · 1–3 light · 4–6 moderate · 7–9
    severe, each mixed / rime in cloud / clear in precipitation; hhh base in
    hundreds of ft AGL; t thickness in thousands of ft, 0 = not stated). AWC's
    decoded JSON drops it, so `parseTafHazards(raw, issued, now)` reads the
    RAW TAF: header (TAF [AMD|COR] ICAO DDHHMMZ DDHH/DDHH; day + hour placed
    in the month nearest the issue time, so a month rollover works), change
    groups → windows (FM and BECMG are prevailing and run to the next
    prevailing change — a BECMG from the START of its window; TEMPO / PROBnn
    [TEMPO] are overlays, labelled), RMK ignored, a group whose time cannot be
    placed dropped. `military` = `QNH….INS` or any 6 / 5 group — only then
    does a missing icing group mean "none forecast". `readIcing` takes
    `tafRaw` / `tafIssued`: groups inside 24 h with a base in the approach
    band become TAF drivers — **moderate / severe AMBER, light a note, never
    red** (a TAF is a forecast; red stays observed or warned), severe first,
    "(military icing group 620304)" quoted; a quiet read on a military TAF
    says "the military TAF forecasts no icing group". `IcingRead.tafGroups`,
    `.militaryTaf`; the card's source line reads "TAF (military icing
    groups)"; the Commander's Read is told a [TAF] icing line is the weather
    flight's own forecast (say "forecast", prefer it to the model).
    **SIGMET with no readable area** ("ENTIRE FIR", no coordinates): named
    as a NOTE when its FIR is in the field's region (`firFamily`: the ICAO
    two-letter prefix plus ET↔ED, RO↔RJ, OT↔OB; never for K fields), with
    `unplaced: true` — it never colours and never drives the All-Weather PMC
    (`limfac.ts` skips it). `/api/sitrep/icing-diag?icao=ETAD` now also
    returns the raw TAF, `military` and the groups read from it. No new npm
    dep (esbuild `0`).
  - **Turbulence & wind shear, and a 72-h outlook (2026-11-20, "add the
    turbulence group … a 72 hour weather outlook on the WX section for SITREP
    fields similar to my weather tab")**. Both PURE, no model call, no new
    host.
    **`lib/tafGroups.ts`** now also reads the military turbulence group
    `5BhhhT` (`decodeTurbGroup`: B 0 none · 1 light · 2/3 moderate clear air
    occasional / frequent · 4/5 moderate in cloud · 6–9 severe in the same
    order · X extreme; hhh / t as the icing group) and the low-level wind
    shear group `WShhh/dddffKT` (`decodeShearGroup` — civil AND military
    TAFs; it does not make a TAF "military"); `TafHazards.turbulence` /
    `.shear`, placed in the period they are written in like the icing
    groups. **`lib/turbulence.ts` `readTurbulence`** (tested in
    `tests/turbulence.test.ts`): METAR "WS R23" / "WS ALL RWY"
    (`metarWindShear`) → RED (observed); a SIGMET turbulence or mountain wave
    over / within 30 NM reaching the approach band (`sigmetsNear` — the icing
    geometry, now shared; `sigmetIcing` wraps it) → RED in effect, amber
    starting, a note when unplaced; TAF moderate / severe / extreme groups and
    TAF wind-shear groups inside 24 h → AMBER (a forecast, never red), light a
    note; a gust spread ≥ `GUST_SPREAD_KT` 15 kt in the METAR or a TAF
    period → amber "mechanical turbulence on short final likely"; UNKNOWN
    when neither METAR, TAF nor SIGMET answered; a quiet read on a civil TAF
    says "a civil TAF carries no turbulence forecast — its silence is not
    smooth air". `weather.turbulence` raises the wx LED (amber / red only),
    joins the tile driver ("turbulence risk" / "TURB / SHEAR"), the brief
    line, the Commander's Read (TURBULENCE lines + the rule), the export and
    the markdown, and renders as a third block in `IcingCrosswind`. NOT wired
    into `deriveMissionImpact`. PIREP turbulence was added 2026-11-26 once
    the fields were verified (see "Format checks" under the conflict-zone
    note).
    **`lib/fieldOutlook.ts` `fieldOutlook`** (tested in
    `tests/fieldOutlook.test.ts`): the model profile the SITREP already reads
    (`getFieldProfile`, now `forecast_days=4` with `cloud_cover`,
    `visibility`, `precipitation_probability` — icing and crosswind keep
    their own 30 / 24-h horizons) cut into twelve 6-h Zulu blocks from the
    block holding now: worst WMO code (`wmoSeverity`: thunder › freezing ›
    snow › heavy rain › rain › drizzle › fog › cloud), temperature range,
    the strongest wind with its direction, max gust / precip chance / cloud,
    min visibility, summed precip, the worst TAF category over the block
    where the TAF reaches (base + TEMPO / PROB folded), day / night by solar
    hour for the icon; grouped by Zulu day with hi / lo / max precip.
    **Flags are amber at most** (thunderstorms, freezing precipitation, snow,
    wind ≥ 25 / gusts ≥ 30 kt, model visibility < 3 mi BEYOND the TAF, TAF
    IFR / LIFR) and the outlook never moves the wx LED; no profile → UNKNOWN.
    `weather.outlook72` → `components/osint/FieldOutlookStrip.tsx` (one row
    per Zulu day, four blocks, the Weather tab's icon / temp / precip read
    plus wind kt, vis and the TAF chip; amber border + reasons on hover),
    replacing the old 3-day tiles (still shown for a cached payload without
    it); OUTLOOK 72H line in the Commander's Read (mention only when
    flagged), the export (per-day rows) and the markdown. Verified rendered
    with sample data. No new npm dep (esbuild `0`).
    **Tiles rebuilt (2026-11-24, "improve the graphical weather tiles to give
    me a better understanding of the weather for each time slice")**: the
    four-to-a-row grid could carry only an icon and two numbers in the
    ~280-px half-width card, so the strip is now twelve 104-px tiles grouped
    under their Zulu day in a row that scrolls sideways inside its own box.
    Each tile: time + the TAF category chip ("model" beyond the TAF) · icon
    + the weather in WORDS (`wmoTileWord`: "Light rain", "T-storms", "Fog")
    · temperature hi / lo °F with °C beneath · wind with an arrow pointing
    where it BLOWS TO and the gust (amber near the flag) · precipitation
    chance as a bar + mm · cloud cover as a bar · visibility (amber < 3 mi)
    · the flags as short chips (`flagChip`: TS, FZRA, SN, G34, WIND 27,
    VIS 2.5 — IFR / LIFR not repeated under the TAF chip). Night blocks sit
    on a darker sky. Both helpers PURE and tested; colour rules unchanged
    (amber at most, never moves the LED).
  - **First production diag at ETAD (2026-11-20) — VERIFIED**: the Open-Meteo
    profile answered 96 h × 9 levels; AWC's PIREP query ACCEPTS an overseas
    ICAO (204, no reports — PIREPs are sparse abroad, as the read says); the
    military TAF parsed (`TAF AMD` header, `QNH….INS` → military) and its two
    icing groups landed in their periods (620409 base 10–17Z, 620507 BECMG
    17–21Z — light rime in cloud). One fix from it: with only LIGHT icing (a
    note) the summary read "No icing expected inside 12 h; tAF forecasts light
    rime…" — a contradiction with a mangled "TAF". A note-level lead now reads
    "No moderate or severe icing forecast, warned or likely inside 12 h · TAF
    forecasts light …" (turbulence: "No turbulence or wind shear above light ·
    …"), the lead's text unchanged; pinned against the verbatim TAF in
    `tests/tafGroups.test.ts`. The diag's group lines are ASCII now (the `→`
    and en dash arrived as `â†’` / `â€“`), and it also lists the TAF's
    `turbulence` and `shear` groups and `profile.outlookColumns` (hours
    carrying cloud / visibility / precip chance / weather code / gust — a 0
    means Open-Meteo renamed the column).
- **72-h ops timeline (2026-11-26, "analyzing the next 2-3 days to see
  potential limiting factors … impacts of cold, rain, ice … see if the
  graphical timeline can be enhanced")**. The SITREP had the pieces in
  separate cards and separate horizons (TAF bar 24 h, icing 30 h, crosswind
  24 h, outlook tiles 72 h, closure bars 48 h). They are now one picture:
  hour columns, lanes that say what each hour does to OPERATIONS, and the
  merged **limiting windows** beneath. PURE `lib/opsTimeline.ts` (tested in
  `tests/opsTimeline.test.ts`), no model call, no new host.
  - **Inputs**: the profile the SITREP already reads (`getFieldProfile`,
    now also `dew_point_2m`, `apparent_temperature`, `snowfall` →
    `ProfileHour.dewC / feelsC / snowCm`; the icing diag's `outlookColumns`
    counts them — a 0 means Open-Meteo renamed a column), the decoded TAF
    periods, the military TAF icing groups (`parseTafHazards`, now computed
    once and shared with the turbulence read), the runway ends, and the
    sun's altitude per hour (`lib/moon.ts`) for the day / twilight / night
    shading.
  - **The TAF governs its window**: per hour the base period prevails until
    the next base starts (a BECMG gap is filled by the prior period, never
    left blank), TEMPO / PROB fold in and draw DASHED; beyond the TAF the
    model reads, dashed and labelled "(model)". The sky lane beyond the TAF
    is VISIBILITY only (`IFR vis`) — the model gives no ceiling.
  - **Lanes**: Sky (flight category colours) · Precip (RA / FZRA / SN / PL
    chip) · **Temp** (SVG: air temperature, dotted dew point, below-0 °C
    shading, the 0 °C line and ↓0° / ↑0° crossing markers — the freeze /
    thaw moments) · **Ground ice** (DE/ANTI-ICE for freezing precip, DE-ICE
    for snow ≤ `SNOW_DEICE_C` 2 °C, FZFG, GLAZE for rain at ≤ 0 °C, "near
    0°" for rain ≤ 2 °C, FROST as a note when temp ≤ 0 and the spread ≤
    `FROST_SPREAD_C` 2) · **Runway** (ICE, PL, SNOW with the modelled cm,
    WATER at ≥ `HEAVY_RAIN_MM` 4 mm/h, REFREEZE — below 0 °C within
    `REFREEZE_LOOKBACK_H` 12 h of ≥ 0.2 mm precip) · **Icing aloft** (a
    military TAF icing group wins; model likely = amber inside
    `ICING_AMBER_H` 12 h, else a note) · **Crosswind** (`bestEnd`, the
    advisory bands of `lib/crosswind`; raised to amber at ≥ 15 kt / G20 on a
    contaminated runway) · **Ramp / crew** (lightning, gusts ≥
    `RAMP_GUST_KT` 35 amber, wind chill ≤ −18 °C a note / ≤ −27 °C amber
    "frostbite in ~30 min", feels-like ≥ 32 °C a note / ≥ 40 °C amber) · **NOTAMs** (the closure windows
    folded in by the CLIENT — `notamLane` / `windowsWithNotams`: closure /
    U/S amber, limited a note, an unreadable schedule UNKNOWN "SCHED").
  - **Colour**: a forecast is AMBER at most — red stays observed — except
    the crosswind lane, which keeps `lib/crosswind`'s own bands (tested:
    nothing else on the timeline is ever red). A lane with no input reads
    UNKNOWN with the reason (no runway headings, no profile); no TAF AND no
    profile → `live:false`, UNKNOWN summary. **The timeline never moves the
    wx LED.**
  - **Limiting windows** (`limitingWindows`): every amber / red segment
    across lanes merged where they overlap or touch; ONE factor per lane —
    its worst segment by red › `labelSeverity` (ICE / DE/ANTI-ICE / LIFR ›
    PL / GLAZE / LIGHTNING / MOD ICE › SNOW / DE-ICE / IFR › REFREEZE /
    FZFG / HEAT / WC › WATER / gusts) › duration, with its own span when it
    is not the whole window; factors ordered NOTAM › runway › ground ice ›
    sky › crosswind › icing › ramp › precip (precip dropped when anything
    else explains the window); text "Thu 26 09Z–Fri 27 15Z — Runway:
    freezing rain (TAF) — ice on the runway, braking poor [Thu 15Z–Fri
    11Z]; …". Tap a window to highlight it across every lane; tap a bar for
    its sentence.
  - **Wired**: `SitrepPayload.weather.timeline72` (optional — older cached
    payloads simply have no strip); `components/osint/OpsTimeline.tsx`
    above "Supporting detail" (sitrep / weather sections; scrolls sideways
    inside its own box at phone width); the Commander's Read gets LIMITING
    WINDOW 72H and 0 °C CROSSINGS lines with a rule to name the first one
    or two and their driver (fingerprint carries the window count); the
    HTML export renders it statically (`opsTimelineHtml`, zero JS, inline
    SVG temperature line); Save-to-Docs adds "Limiting windows — next 72 h
    (Z)". Planning-grade; braking / de-ice / wind-chill thresholds are
    advisory, never the AFI or flight-manual numbers. Verified rendered with
    a winter fixture (desktop + phone). No new npm dep (esbuild `0`).
  - **Scrubbing, placement and airfield bands (same day, from
    `docs/mockups/ops-timeline-options.html` — option B + placement 2 + the
    band, as recommended).** Moving the mouse along the lanes (or dragging a
    finger — `touch-action: pan-y`, so a vertical swipe still scrolls) draws a
    hairline across every lane with the **Zulu time on a flag over the axis**
    and the field's local time beside it (`zone` prop =
    `payload.weather.current.timezone`, Open-Meteo's; none → Zulu only). The
    **hour readout** under the lanes (`sliceAt`, PURE, tested) reads EVERY
    lane at that instant: the stamp ("Fri 27 Nov · 0515Z", `zuluStamp`),
    local, in/ago, whether the TAF governs the hour or it is model, inside
    which limiting window and when it clears (else when the next opens), then
    one row per lane (temperature row: air · dew · feels · 0 °C level). A lane
    with nothing there reads "nothing limiting"; a lane UNKNOWN there reads
    UNKNOWN (a lane unknown only past the TAF still reads inside it). Click /
    tap pins; ← → step an hour, Shift + ← → jump to the next change
    (`changePoints`: every bar edge and 0 °C crossing), Esc clears; a window
    in the list puts the cursor on its start. A green line marks now. Bars
    are spans now (the readout replaced tap-a-bar); labels are fitted to real
    pixels (ResizeObserver; full label › `TlSeg.short` › none), so the phone
    shows all 72 h without sideways scrolling (`sm:min-w-[660px]`; the axis
    keeps day names + 12Z on a narrow track). **Placement**: on the SITREP
    tab it renders INSIDE `SitrepMissionImpact` via `afterRead`, between the
    Commander's Read and the capability matrix (the Read says what, the
    timeline shows when); the Weather tab (no mission panel) leads with it.
    **Airfield band** (`windowBand` → `SitrepSummary.band72` → `CbSitrep.
    band72` → `Band72` in `boardBits`): one 5-px 72-h track of the limiting
    windows (weather + NOTAM closures, folded server-side in `sitrepSummary`)
    on every My-airfields card and airfield-register row, windows listed in
    the tooltip; dashed = UNKNOWN; absent on older summaries. **Two fixes from
    the fixture**: TAF freezing precipitation over model air > 2 °C now reads
    "the model has the air at N °C; the TAF and the model disagree, plan on
    the TAF" (was "freezing rain at 6 °C"); NOTAM bars carry `short` "CLSD" /
    "U/S" / "LTD". Verified in headless Chromium against the build (desktop
    mouse scrub + keyboard step, phone tap, no overflow). The portable spec
    for re-implementing this elsewhere is `docs/claude/ops-timeline.CLAUDE.md`.
  - **Overlap fixes from a production screenshot (ETAD, 2026-11-26, "there
    is some overlap here we need to fix").** (1) **Overlapping bars stack**:
    `packRows` (PURE, `lib/opsTimeline.ts`, tested) gives each overlapping bar
    its own row up to `MAX_LANE_ROWS` 3 (a fourth shares the row that frees
    first, unlabelled); the lane grows and its title says "N overlap" — two
    NOTAMs had been drawn on one row with their labels on top of each other.
    The HTML export stacks the same way. (2) **Parking is not a limit**:
    `notamSubject` reads hardstands, hardened aircraft shelters ("HAS'S",
    "HAS 3003" — never the verb "has"), parking and dispersals as `apron`,
    `windowLabel` names them "Parking / HAS" / "Parking", and `notamLane`
    draws a parking closure as a NOTE (`PARKING_LABELS`) — the shelter
    NOTAMs had made a three-day "limiting window" (MOG is the commander's
    LIMFAC to enter). A last-resort label no longer starts with the NOTAM
    number. (3) **The readout reads each NOTAM once**: detail = label +
    verb + "(NOTAM L0076/26)" + the body without its number or a repeat of
    the label; several in effect → `SliceRow.items`, one clamped line each,
    worst first; a long line clamps with "full text ▾". (4) **0 °C markers**
    closer than 30 px merge into "±0°" (times in the tooltip), clamp at the
    edges, and the "0°" level label moves to the side no marker uses. (5)
    **Axis labels step aside** under the cursor's flag. (6) One model level
    reads "icing possible near 900 ft AGL", never "900–900". Verified in
    headless Chromium against the build with an ETAD-shaped fixture (desktop
    + phone, no overflow).
  - **Generation vs launch & recovery (2026-11-27, review: "help me see when
    we may have issues along the day with mission generation … the best and
    worst times"; built all but the mission-lines join, by request).** The
    timeline now answers WHEN, not only what is bad. All PURE in
    `lib/opsTimeline.ts` (tested), one entry point **`planView(t, closures)`**
    → `{ lane, standing, windows, strips, best }`, used by the panel, the
    Commander's Read, the markdown, the HTML export and the airfield band —
    `windowsWithNotams` remains (now also returns `standing`).
    (1) **Standing limits** (`splitStanding`, `STANDING_SHARE` 0.85): one
    limit (same lane, same label) amber / red for ≥ 85 % of the horizon is
    said ONCE ("TACAN U/S — all 72 h", "IFR 70 of 72 h") and its bars are
    removed from the windows and strips — a three-day outage had merged every
    other limit into one 72-h "window". The lanes still draw it.
    `OpsTimeline.standing` is optional (older cached payloads lack it).
    (2) **Two processes** (`Proc`, `LANE_PROC`, `segProc`): GENERATION = de-
    ice, refuelling, loading, maintenance — ground-ice and ramp/crew lanes,
    fuel and parking NOTAMs; LAUNCH & RECOVERY = sky, runway, crosswind,
    icing aloft, runway / airfield / navaid / taxiway NOTAMs, operating hours,
    PPR. Precip is context (its impacts live in the impact lanes). A fuel
    NOTAM (`Fuel LTD`) is now AMBER for generation (was a note); parking
    stays a note. (3) **Hourly strips** (`processStrip`): g clear · a / r
    limited (the labels as `why`) · **u when a lane the process needs is
    UNKNOWN at the hour and nothing else limits it — never clear** (no runway
    headings → the launch strip is UNKNOWN and has no best window, by
    design). (4) **Best windows** (`bestWindows`, `BEST_MIN_H` 3): clear runs,
    longest first (ties: more TAF hours, more daylight, earlier), each with
    TAF/model hours, daylight hours, what ends it and what it follows;
    standing limits are beside every window, never inside the ranking.
    (5) **The planner's flying window** — it changes day to day, so it is set
    PER LOCAL DATE in the panel ("flying window ▾"), resolved with
    `resolveWall` in the field's zone (Zulu, said so, when the zone is
    unknown), saved in this browser only (`localStorage
    opsTl.flyWin.<ICAO>`), drawn violet across every lane and read against
    both strips (`windowVerdict`: "Sat 28 · 0600–1800L — Generation: 0600–
    0900L clear · 0900–1500L Fuel LTD · …"); best windows that overlap it
    carry "your window", the readout says "inside your flying window".
    (6) A **local-time axis row** (the field's midnights and 6-h marks, read
    every half hour so half-hour zones get ticks) under the Zulu axis; local
    ranges on every best / limiting window. (7) **Commander-entered
    LIMFACs** (open, PMC / NMC, `payload.mission.limfacs` source manual) sit
    in the Standing block. (8) **Beyond the TAF** every weather bar and strip
    run is drawn fainter (NOTAMs keep full strength). (9) **Airfield band**
    (`Band72`): newer summaries carry `gen` / `launch` runs + `standing`
    (`windowBand(t, windows, v)`) and draw TWO tracks (G over L, green =
    clear); every band is drawn on the SAME clock (this hour → +72 h, Zulu
    midnight ticks) so register rows line up, hours a summary did not reach
    are hatched, never clear; an amber edge marks a standing limit.
    (10) **Operating hours and PPR NOTAMs** (`lib/sitrepSignals.ts`,
    tested): `operatingHours(text)` reads "AD HR OF OPS / AD OPR HR / AD OPN
    / AD AVBL … <schedule>" (airfield) and "FUEL AVBL / FUEL HR …" (fuel);
    `hoursWindows` draws the COMPLEMENT of the open schedule inside the
    notice's validity (airfield → closure "AD CLSD (hrs)", launch; fuel →
    limited, generation), an unreadable schedule as SCHED, and "PPR" as a
    note; `timelineClosures` = `closureWindows` + `hoursWindows` and is what
    every timeline caller passes. **Hours windows are deliberately NOT in
    `closureWindows`** (so not in mission impact or field-closed state — a
    field that shuts every night is routine, a nightly NMC would be the
    Christmas tree), and `closureWindows` now SKIPS an operating-hours NOTAM
    ("OTHER TIMES CLSD" inside one used to paint the OPEN hours closed). The
    hours forms are the ICAO abbreviations — **UNVERIFIED against live DAIP
    text**. (11) **`DLY` and time-first schedules** in `parseNotamSchedule`
    (global fix): "RWY 05/23 CLSD DLY 2200-0600" used to read as no schedule
    — a closure for the WHOLE validity span — and "TWY B CLSD 2200-0600 DLY"
    / "0800-1600 MON-FRI" now parse too (a GPS validity pair is never a
    schedule). The Commander's Read gets STANDING LIMIT and BEST GENERATION /
    BEST LAUNCH & RECOVERY lines with a rule; the markdown section is
    "Mission generation & launch"; the export draws both strips, the standing
    list and both best lists. Not built: the declared mission lines on the
    strip (the operator deferred it). Verified in headless Chromium against
    the build with a winter ETAD-shaped fixture (desktop + phone, flying
    window entered and stored, no overflow, no errors).
- **The sky lane reads the METAR now and names its driver (2026-12-13,
  ETAD: "It's currently 500 overcast … the sky section only shows MVFR or
  IFR. Can we get better fidelity on what's making it say that").** The
  SPECI read OVC005 (IFR) while the lane's first hour said MVFR — it was
  the TAF's BECMG 1311/1312 BKN020, a change the field had not made yet.
  Four fixes, all tested against the verbatim ETAD TAF / SPECI in
  `tests/opsTimeline.test.ts`:
  (1) **The hour holding now is the METAR** (`TimelineInputs.metar`, fresh
  ≤ `METAR_FRESH_MS` 90 min; passed by `assembleSitrep`); when it differs
  from the TAF for that hour the sentence says so ("the TAF had LIFR for
  this hour — it is running pessimistic / optimistic").
  (2) **A BECMG window is the worse of the period it leaves and the one it
  becomes** until its end (`TafPeriod.becUntil` from AWC's `timeBec`), and
  says "becoming MVFR (BKN020) by 12Z; until then the hour may be either".
  (3) **Every sky bar names what sets the category** (`skyDriver`, PURE):
  the ceiling layer as written ("IFR OVC005", "MVFR BKN020", "LIFR VV001"),
  the visibility in SM when it is the lower one ("IFR 2SM"), both when they
  tie ("IFR BKN009 2SM"), "IFR vis 1.9SM" beyond the TAF (model, no
  ceiling); `short` = the bare category for a narrow bar; the readout reads
  "IFR — ceiling OVC 500 ft (visibility 6+ mi) · METAR 1118Z, observed".
  (4) **`decodeTaf` carries what a group did not restate** — a BECMG /
  TEMPO / PROB with no visibility or no cloud keeps the prevailing period's
  (the TAF's own rule; `TafPeriod.carried` names it, the sentence says so),
  and VERTICAL VISIBILITY is a ceiling in both decoders (`vertVis`: "VV001"
  is a 100-ft ceiling, LIFR — before it read as no ceiling). `TafPeriod`
  gains `ceilingFt` / `visibilityMi` / `sky` ("OVC003", "SCT010 BKN020").
  The carry fixes every TAF consumer (the Weather card bar, the command
  weather strip, the H-hour read): a TEMPO "-SHRA" with no sky read
  UNKNOWN before. Verified rendered with an ETAD-shaped fixture (desktop +
  phone, no overflow). No new npm dep (esbuild `0`).
- **NMC from NOTAMs that do not take the approach (2026-12-13, ETAD: "why is
  the SITREP showing NMC? I don't see the ILS as out").** The all-weather
  fusion called ANY approach-group NOTAM carrying an outage word an outage,
  and one outage × forecast IFR = NMC "no usable precision approach". At
  ETAD three NOTAMs tripped it, none an outage: P7950 "RWY 04 ILS FAR FIELD
  MONITOR OUT OF SERVICE" (the monitor, not the localizer), P8966 "OBST LGT
  OTS ON … RWY 22 ILS GS-MONITOR" (an obstacle light on a mast), V0157 "…
  NOT AUTHORIZED ILS RWY 22 CATII" (CAT II only). `lib/approachNotam.ts`
  (PURE, tested in `tests/approachNotam.test.ts` against the verbatim texts)
  `readApproachNotam` → `outage | restricted | advisory | none`: an obstacle
  lead → none; a monitor out / unmonitored → advisory ("CAT I usable unless
  the NOTAM says otherwise"); CAT II/III NA → restricted; lighting or changed
  minimums → advisory; only then an aid with an outage word is an outage.
  `deriveMissionImpact` counts only outages, names the restrictions on the FMC
  driver, and **an outage on one runway end with another end untouched is PMC,
  not NMC** (`precisionOutageCover` over `ops.runwayEnds`, new from
  OurAirports; absent / unknown ends keep the old conservative NMC; an outage
  naming no runway is every end). Closure windows: `windowKind` draws no U/S
  bar for a non-outage approach NOTAM, `LIGHTING_RE` reads `LIGHT[A-Z]*` /
  `LGT[A-Z]*` / THR / THRESHOLD (W0277 "THRESHOLD LIGHTIS RWY 04" was the
  standing "RWY 04 U/S"), and a hot pit is `Fuel · hot pit` — a generation
  limit (L0080 "AERODROME LOWER HOT PIT … CLOSED" was a standing L&R
  "AERODROME LOWER HOT PI… CLSD"). No new npm dep (esbuild `0`).
- **GPS and fuel NOTAMs on the field (2026-11-04, "add the gps and fuel
  notams")**. DAIP's `GPS_WAAS` list is one system-wide list, so read as a
  list it said nothing about a field — but most rows are FAA GPS-TEST NOTAMs
  that carry their own geometry ("WI A 517NM RADIUS CENTERED AT
  332710N1074618W FL400-UNL, 468NM RADIUS AT FL250 … 353NM RADIUS AT 50FT
  AGL. DLY 0700-1100") or a polygon ("AREA DEFINED AS p TO p … AND BACK TO
  p"). `lib/gpsNotams.ts` (PURE, client-safe, tested in
  `tests/gpsNotams.test.ts` against the real capture) answers per field BY
  GEOMETRY: `parseGpsDisk` (centre + every ring with its floor),
  `parseGpsPolygon` + `insidePolygon`, `gpsNotamsForField(notams, {lat, lon,
  icao, codes}, now)` → rows scoped **approach** (a covering ring with a
  floor ≤ `APPROACH_FLOOR_FT` 4,000 ft — GPS approaches affected), **enroute**
  (covered only higher up — named, never amber), **area** (inside a polygon;
  floor from "ABOVE FLnnn") or **fir** (no geometry: matched by the FIR /
  ARTCC the notice was published under — the field's codes are its ARTCC,
  K-prefixed too, plus `firsForCountry`). **Amber only while IN EFFECT**:
  inside the validity AND inside the daily window ("DLY 0700-1100", wraps
  midnight). FAA domestic NOTAMs carry no B)/C) — their validity is the
  trailing "YYMMDDHHMM-YYMMDDHHMM|PERM" pair (`parseGpsValidity`), which
  `parseAirspaceGroups` now also reads, so they finally EXPIRE (before this
  every domestic GPS NOTAM stayed "active" forever). Satellite outages (PRN n
  U/S, NANUs) are constellation-wide: one "Constellation" line, never amber,
  never a field row (`prnOutages` / `prnLine`). One row per NOTAM id (FAA
  republishes a test under every ARTCC it touches). `AirspaceNotam.loc`
  keeps the DAIP wrapper code (KZAB, MMFR) — the group code alone is "GPS
  NOTAMs" — and the I&W PNT sensor's FIR/country match now reads it too. The
  GPS and fuel queries keep every row (`maxPerGroup` 400 — a test NOTAM cut
  at the 40 cap would be a field wrongly read as clear).
  `SitrepSpectrum.pnt.notams = {live, items, prns, affecting}` (absent on
  older assemblies; `live:false` → "UNKNOWN, not clear"); `spectrumLed`
  takes `gpsNotamCount` (in-effect approach / FIR / surface-area rows) like
  RAIM (amber, and an official NOTAM lifts an UNKNOWN GPSJam PNT to amber);
  `spectrumShort` names it. Surfaces: the Spectrum card (rows via
  `fieldGpsLine`, sky when not amber), the HTML export, the Save-to-Docs
  markdown and the Commander's Read ("GPS NOTAM [IN EFFECT AT APPROACH
  LEVEL]"). **Fuel**: `fuelNotamsForField` matches the wrapper / group /
  the ICAO as a WORD (the old substring test read "KADW" inside "KADWX"),
  dedupes, shows 6 with "+N more"; fuel now also renders in the HTML export
  and the saved markdown (the Ops card and the read already had it). The
  captured FUEL_NOTAMS list was empty (count 0) so the fuel row shape is
  still unverified from production. No new npm dep (esbuild `0`).
- **GPS test areas on the Crisis map (2026-11-04, "draw the GPS test
  areas")** — layer **`gpstests`** ("GPS tests", Threats group, off by
  default, in the Contested preset; the key `gps` is GPSJam). `gpsAreas
  (notams, now)` in `lib/gpsNotams.ts` (PURE, tested) reduces the GPS_WAAS
  list to DRAWABLE areas — a test disk with every ring (largest first) or a
  published polygon (floor from "ABOVE FLnnn"); FIR-only notices and PRN
  outages have no geometry and are never areas; expired dropped; in effect
  first; cap `GPS_AREA_MAX` 60. `approachNm` = the LARGEST ring whose floor
  is ≤ `APPROACH_FLOOR_FT` (the footprint where approaches are affected);
  `next` = the next start (the daily window's next opening, clamped to the
  validity start) when not in effect now. `GET /api/osint/airspace?layer=
  gpsareas` → `{configured, live, areas}` from the SAME 10-min-cached DAIP
  query the SITREP reads (no new DAIP load); the map fetches it only while
  the layer is on, AOR-filtered by centre, `markSrc("DAIP GPS")` on a dead
  or unconfigured read. Drawn with react-leaflet `Circle` (radius NM ×
  1852): faint outer ring, bold approach ring, thin rings between; **solid
  = in effect now, dashed = not**; violet, pink for jamming; the popup lists
  every ring with its level (`ringLevelLabel`), the window / validity /
  next start, every ARTCC it was published under and the NOTAM text.
  **One test, many NOTAM numbers**: the FAA publishes a test under every
  ARTCC it touches, EACH WITH ITS OWN NUMBER (EPG_AZ GPS 26-07 is seven
  NOTAMs, 06/044–06/050), so grouping by id drew the same disk seven times
  — and, found on the way, listed it up to six times on the SITREP and
  counted it seven times into the spectrum LED. `groupGpsNotams` (shared by
  the field read and the areas) groups by test designator + centre +
  validity, keeping every loc and id; a notice with no designator still
  groups by id. Verified in headless Chromium with the fixture's areas
  routed in place of DAIP (6 approach rings, the popup as described).
- **⇩ Export HTML (standalone shareable SITREP)**: `lib/sitrepExport.ts` →
  `renderSitrepHtml(payload, read)` — PURE client-safe string builder
  (tested) that renders the pane's current payload + BLUF into ONE
  self-contained HTML file: **zero JavaScript, zero external resources**
  (locked-down-machine friendly, prints cleanly), big "SNAPSHOT AS OF …Z —
  NOT LIVE" stamp, per-row source tags, same UNKNOWN-≠-clear discipline,
  closure timeline + TAF bar re-rendered as static divs via the same pure
  fns. ALL dynamic text HTML-escaped (`esc()`) — NOTAM/news text is external
  content. Recipients need no login/server/network. A **live** shareable
  viewer (tokenized public read-only route + polling file) was investigated
  and offered but deliberately NOT built — it punches a hole in the
  single-user auth wall; revisit only on explicit request.

### SITREP LIMFAC / Mission-Impact layer (leadership lens)
On top of the raw signals, the SITREP synthesizes a **mission-capability +
LIMFAC** picture for briefing leadership. Pure derivation in `lib/limfac.ts`
(`deriveMissionImpact(payload, manualLimfacs)`, client-safe, unit-tested):
translates the assembled signals into per-function capability (FMC/PMC/NMC/
UNKNOWN) across 7 airfield functions (launch/recovery, all-weather/night,
throughput, fuel, ARFF, C2/comms, force protection), a ranked **LIMFAC
register**, and **CCIR** flags. Discipline: CONSERVATIVE — only field-closed
and the **NAVAID×forecast-weather fusion** ("no usable precision approach in
forecast IFR" — the app already holds both inputs) auto-produce NMC; everything
else caps at PMC. A dead feed → the function is **UNKNOWN, never FMC**.
- **Commander-entered LIMFACs** (human-known: ARFF cat, MHE, manning/crew rest,
  barriers, MOG, contract fuel) live in `sitrep_limfacs` (SHARED per icao,
  attributed to `entered_by`; the whole crew maintains one list). CRUD via
  `/api/sitrep/limfac` (GET list · POST create/status · DELETE); each write
  calls `resetSitrepCache()`. `lib/limfacStore.ts` is server-only; auto LIMFACs
  are NOT stored (recomputed each assembly).
- Wired into `assembleSitrep` → `payload.mission` (derived after the payload
  exists, merging the stored manual LIMFACs). The **Commander's Read** prompt
  is reframed for leadership (mission-capability BLUF → greatest impact →
  projected recovery → **asks**, returns `{bluf,watch,asks}`); fingerprint
  includes `mission.state`.
- UI: `components/osint/SitrepMissionImpact.tsx` renders at the TOP of the pane
  (MC state → CCIR → Commander's Read → capability matrix → LIMFAC register +
  add/resolve form); the raw Weather/Ops/Threats/Infra cards remain below under
  "Supporting detail". The **Export HTML** leads with the same mission block.
  Additive — no existing SITREP feature removed. No new npm dep (esbuild `0`).

### Ground Truth (OSINT "Ground" sub-pane — per-country situation room)
A **sub-pane of OSINT** (not a top-level tab), rendered when the OSINT pane is
`"ground"` (`components/ground/GroundTruthTab.tsx`). A country rail + detail panel
("situation room") for the locations in the **Force Protection watch**.

- **Rail** is built from the *whole* watch list: watched **countries** AND the
  **countries of watched airports/bases** (grouped by country; 🛡 marks a country
  with a pinned airfield). A country watch is the primary posture; otherwise the
  worst base in that country stands in. The rail is **grouped by Combatant
  Command** (`cocomGroups`): collapsible USCENTCOM/USEUCOM/… headers carry the
  command's worst-severity dot + count, groups ordered worst-severity-first,
  countries within by severity; **COCOM filter chips** (All + per-command counts)
  narrow it. Source is the shared `/api/force-protection`
  (same feed as the Crisis Forces layer) — set the watch in Preferences → Force
  Protection (or the Crisis map).
- **Detail** composes: posture/civil/health/**access** reused from the Force
  Protection assessment the client already holds (NOT re-fetched); plus a per-
  country **dossier** (`/api/ground-truth?country=` → `lib/groundTruth.ts`):
  security incidents (ACLED/UCDP, in-country or within ~500 km of centroid) + a
  **mini-map** (`IncidentMiniMap.tsx`, Leaflet, dynamic `ssr:false`, with
  `invalidateSize` for the hidden-mount case) + local news (GDELT via
  `gdeltLocalNews`) merged with the user's **OSINT feeds filtered to country
  mentions** (`lib/rss` `fetchFeed`). Dossier cached 10 min/country.
- **Active conflict reporting banner**: the dossier's lead line (top, above the
  AI SITREP) — the country's recent news scored by `scoreConflictNews()`
  (`lib/conflictNews.ts`, the SAME signal that sets the Force-Protection dot), so
  the dossier explains *why* the posture is red. Red when an escalation phrase is
  present (airstrike/missile/invasion…), amber for lower-intensity conflict news,
  hidden when count 0. Reuses the dossier's already-merged GDELT+OSINT news (no
  new fetch); shows the freshest headline + corroboration count + click-through.
- **AI SITREP** per country: `/api/ground-truth/sitrep` (POST `{country, composite,
  drivers}`) synthesizes the client-passed posture + incidents + news +
  advisory/civil/health. **Gated on the chat AI feature**; cached 15 min; shows an
  "AI is off" message when disabled.
- **Natural disasters** in the dossier: `countryDisasters()` (pure, in
  `groundTruth.ts`) filters the shared `getDisasters()` (GDACS/USGS/ReliefWeb) to
  in-country (name match) or within ~500 km of centroid, sorted in-country-first
  then severity/HADR/proximity. Rendered as a "🌪 Natural disasters" card.
- **Public holidays** via **Nager.Date** (`lib/holidays.ts` → `date.nager.at`,
  keyless): host-nation holidays matter for crews (closed offices/customs/ports,
  reduced ramp/ATC). Kept OUT of the pure `civilCalendar.ts` (that's
  synchronous/widely-imported) — fetched server-side (cached 24 h, current + next
  year), filtered by the pure `upcomingHolidays()` (≤30 days, soonest first), and
  merged into the dossier's civil section (`CountryCivil.holidays`). Needs a
  curated name→ISO2 map (`countryIso2`); unmapped countries just omit the section.
- **State Dept advisory detail** (`lib/stateAdvisoryDetail.ts`): the per-country
  enrichment of the dossier's civil section, layered on TWO sources:
  1. **RSS** (`lib/stateAdvisories.ts` → `travel.state.gov/_res/rss/TAsTWs.xml`,
     already fetched) gives a level (1–4) + departure flags for ~190 countries in
     one keyless call — the always-on **backstop**. Risk-indicator *codes* are NOT
     in the `<category>` tags (those are Threat-Level + a State 2-letter
     Country-Tag, e.g. SY/IZ/IR — not ISO); the danger reasons live only as bolded
     text inside the description CDATA.
  2. **Destination page scrape** (`stateAdvisoryDetail.ts` → slug-based
     `…/travel-advisories/{slug}.html`, e.g. `saudi-arabia.html`) for the ONE
     country the user is viewing in Regional, where the richer signal earns a
     second fetch: overall level + **worst sub-area level** (the "risk bubble"),
     the standardized **indicator pills** ("Terrorism (T)", "Crime (C)"…), the
     one-line **guidance**, the **summary**, and the per-region **Do-Not-Travel**
     breakdown + date issued. Pure `fetch` + regex (no DOM-parser dep → esbuild
     stays `0`), 6 h cache, slug overrides for irregular names (Myanmar→burma,
     South Korea→south-korea, DRC→…), and **fail-safe**: any miss returns null and
     the dossier falls back to the RSS level — never a false "no advisory / safe".
  Wired into `getCountryDossier` (Promise.all) → `CountryCivil` (`worstAreaLevel`/
  `indicators`/`guidance`/`riskAreas`/`advisoryIssued`), rendered in the Regional
  ("Ground Truth") **⚖ Civil / political** card. The detail level/link is
  preferred; RSS supplies departure flags + the backstop level. Parser is
  unit-tested against `tests/fixtures/state/saudi-advisory.html` (sandbox can't
  reach travel.state.gov).
- **Host-nation health** (`lib/whoHealth.ts` → dossier `health` block, rendered as
  the Regional "✚ Host-nation health" card): live WHO **Disease Outbreak News**
  (from `lib/health`, matched in-country) over a structural **WHO GHO** indicator
  strip — UHC service coverage, basic drinking water %, basic sanitation %,
  malaria incidence/endemicity, DTP3 + measles (MCV2) immunization. GHO is the
  keyless **OData** API (`ghoapi.azureedge.net`, same family as INFORM Data360):
  each indicator is fetched ONCE globally and cached 24h (so after the first
  dossier load other countries are cache hits), name→ISO3 via the GHO COUNTRY
  dimension (cached 24h). Pure parsers (`parseIndicatorRows` keeps latest year +
  most-aggregate disaggregation per ISO3; `matchCountryToCode`) are unit-tested;
  posture bands (green/amber/red) are coarse planning thresholds. Malaria absence
  = non-endemic ("none"/green), not unknown. Fail-safe: unresolved → null → the
  card shows just outbreaks (or hides). Server-only; no new dep (esbuild `0`).
- No new npm dep (existing react-leaflet + server-side rss-parser + pure fetch),
  so `grep -c esbuild package-lock.json` stays `0`.

### X capture import (OSINT Social pane — the "dead-x-capture" flow)
X content enters the dashboard through a **user-side capture file, never a
server-side fetch**. Decision (twice confirmed): NO server use of the user's
X credentials and NO server scraping — X's API is paid at any usable tier,
x.com blocks datacenter IPs, and automated credential use risks the account.
The approved path: a **bookmarklet** run in the user's own logged-in browser
copies the posts currently rendered (list/bookmarks/search/profile/timeline)
into a versioned `dead-x-capture` v1 JSON download, which the user uploads on
the Social pane. Pieces:
- `tools/x-capture-bookmarklet.js` — readable, commented source (fix X DOM
  selector churn HERE), hand-minified into `lib/xBookmarklet.ts` (client-safe
  exported string; shown in a copy-button textarea, never an `<a href>` —
  React blocks `javascript:` URLs). **v2 is an accumulating collector**
  (proven necessary by the first real capture: X VIRTUALIZES its timeline —
  posts leave the DOM as they scroll off-screen, so v1's one-shot snapshot
  only ever saw ~5 posts): tap once to start → floating counter collects on
  a 500 ms interval while the user scrolls (deduped by status id, cap 200) →
  tap the counter (or the bookmark again) to download. Also strips the
  "(20) " tab-notification prefix from the source label and reads a list's
  real name from the header h2 when the title is just "List".
- `lib/xImport.ts` — PURE parser/validator (client-safe, unit-tested): format/
  version gate, 200-post + 1000-char caps, only `https` x.com/twitter.com
  status permalinks survive (`sanitizeXUrl` — a crafted file can't smuggle
  arbitrary links), "1.2K"-style metric strings parsed, stable ids (explicit →
  from URL → djb2 hash of handle+text) so re-imports are idempotent.
- `lib/xStore.ts` (server-only) + `x_items` table (post id PK): upsert keyed
  by id, rolling prune (14 days by import time / newest 1000), 60 s in-process
  read cache so the 90 s feed poll doesn't hammer MySQL.
- `POST /api/osint/x-import` (validate+upsert; GET status; DELETE clear) and a
  merge in `/api/osint/feed`: imported posts become kind `social`, feedLabel
  `𝕏 {source.label}` — riding existing clustering/watchlist/triage/trends with
  zero special-casing downstream. The feed route's empty-feeds early-return
  now also checks the X store.
- UI: `components/osint/XImportCard.tsx` on the Social pane (drag-drop + file
  picker, status/source chips, bookmarklet installer, Clear).
Phase 2 (pending real captures): selector fixes against saved x.com HTML the
user uploads — same capture-then-build pattern as DAIP/state.gov. No new npm
dep anywhere (esbuild stays `0`).

**Reader / event capture (generalized browser-capture, same extension).** The
`tools/x-auto-capture/` extension now captures three kinds, all in the user's own
browser (the only place with the session + residential IP):
- **X posts** (the scheduled list sweep, above).
- **Analysis articles** — toolbar-icon click = "capture THIS article" (WSJ/FP/
  Economist etc. the user subscribes to; `article.js` Readability-lite extractor
  → `dead-article` → `/api/capture/article` → `captured_articles`). PURE parser
  `lib/articleCapture.ts` (tested) + `lib/articleStore.ts`. Manual, one-article-
  at-a-time (personal-use, respects paywalled-DB terms — NOT a harvester). WIRED
  INTO I&W corroboration (`gatherUserSourceNews`, 2000-char body slice, source
  "📄") — curated analysis strengthens the escalation/Hormuz indicators.
- **LiveUAMap events** — region maps (iran/israelpalestine/syria/yemen/isis/
  emirates .liveuamap.com) are PUBLIC but block datacenter IPs, so the app can't
  fetch their RSS server-side (403 confirmed). Captured in-browser: `liveuamap.js`
  keys off the event-permalink pattern (`/en/20YY/…`, robust to class churn),
  auto-scrolls the feed → `dead-events` → `/api/capture/events` → `captured_events`
  (14d/1000 rolling). PURE parser `lib/eventCapture.ts` (tested) + `lib/eventStore.ts`.
  The scheduled sweep auto-routes targets by host (x.com → posts, liveuamap.com →
  events). Merged into the OSINT feed (kind "news", label "🗺 region"). DELIBERATELY
  NOT wired into I&W corroboration — LiveUAMap is a firehose of ALL AOR events and
  would re-pin the escalation indicator (the saturation problem `warningRules`
  fixed); revisit only with a strict recency+escalation gate.

All three ingests accept the same per-user bearer token as x-import. No new npm
dep (esbuild stays 0).

**Unattended auto-capture** (`tools/x-auto-capture/`, a Chrome/Edge MV3
extension): the same capture, on a daily `chrome.alarms` schedule, still IN THE
USER'S OWN LOGGED-IN BROWSER — decision unchanged (no server-side X access; the
runner must hold the user's session + residential IP, which Claude/Cowork's cloud
can't). `collector.js` is the bookmarklet logic adapted to auto-scroll and
RETURN the `dead-x-capture` object (injected via `chrome.scripting.executeScript`
`func`, so it must stay self-contained); `background.js` opens a background x.com
tab, injects it, then POSTs to `/api/osint/x-import`. Unattended upload is
authorized by a **per-user bearer token** (NOT a session): `x_upload_tokens`
table stores only the **SHA-256 hash** (plaintext shown once, same discipline as
ACLED creds), managed via `/api/settings/x-token` (GET status · POST generate/
rotate · DELETE revoke) and the `lib/xUploadToken.ts` accessors; the x-import
POST accepts `Authorization: Bearer xcap_…` as an alternative to the interactive
session (the manual Social-pane upload is untouched). UI to generate/copy/revoke
the token lives in the Social pane's `XImportCard` "Auto-capture" panel. Scheduling
only fires while the browser is open (`chrome.alarms` reality); a machine-cron
Playwright-against-your-own-profile variant was offered for always-on. Extension
files are static under `tools/` — outside the Next build, no esbuild.

### Strategic Economics tab (the retooled "Markets" → label "Economy")
The old **Markets** tab (TradingView ticker/overview/econ-calendar + DoD contracts)
was **retooled**, NOT retired, into a mobility-economics board: *global economic
trends affecting **access, basing, and overflight***. The TradingView widgets +
`ContractsPanel`/`/api/markets/contracts` were deleted. New pieces (all keyless):
- `lib/energyPrices.ts` → `/api/markets/energy`: Brent/WTI/natgas/gold via **Yahoo
  Finance** keyless v8 chart API (`query1.finance.yahoo.com/v8/finance/chart/CL=F`
  etc., one call/symbol, 15 min cache). Brent (`BZ=F`) = the jet-fuel/sustainment-
  cost driver. **Stooq was dropped** — it now 404s in the browser and 403s
  server-side (blocks datacenter IPs / bot UAs), so the panel showed all dashes;
  its daily CSV (`q/d/l/?i=d`) survives only as a best-effort fallback. Both are
  fetched with a **browser User-Agent** (the old bot UA was a 403 trigger). Pure
  parsers (`parseYahooChart`/`parseDailyClose`) are unit-tested; `?debug=1`
  (owner-only, `OWNER_EMAIL`) returns per-symbol per-source HTTP status so a blank
  panel shows its real cause. `EnergyQuote` carries `link` (clickable Yahoo quote
  page) + `source`. Fail-safe: unresolved symbol → null → "—", never a fake price.
- `lib/chokepoints.ts`: curated strategic chokepoints (Hormuz, Bab-el-Mandeb, Suez,
  Turkish Straits, Malacca, Taiwan, Panama, Russian overflight) + `scoreChokepoints`
  — a **pure** scorer over the day's news (no new feed). Safe to import client-side.
- `/api/markets/brief` reframed from a generic macro brief to an **Economic Access
  Read** (same `markets_brief` AI gate): fed real energy prices + chokepoint news
  signals + the user's watched countries, it reads fuel cost, sanctions/export
  controls, host-nation stress, and transit/overflight risk. Output shape changed
  (`accessRead`/`fuelLogistics`/`chokepoints`/`basingOverflight`/`watchItems`).
- UI (`MarketsTab` + `EconomicAccessPanel`): energy strip, the AI read, a
  chokepoint watch, and a sanctions/overflight/basing news filter. No new dep.

### Economy: the actor board (`lib/economicWarfare.ts` · `lib/economicWarfareAssess.ts` · `EconomicWarfareBoard`)
The Economy tab's north star changed (2026-09-29) to *understand and predict
when the countries or AORs I track are engaging in economic warfare*
(`docs/REVIEW-ECONOMY.md`). That is an I&W problem whose unit is the ACTOR,
so the tab now leads with one tile per tracked actor and a coercion board,
built on the existing engine rather than a new one:
- **`lib/economicWarfare.ts` (PURE, client-safe, tested)** — the instrument
  grammar (⚓ shipping · ⛽ energy · ⊘ sanctions/export controls · ⇄ trade ·
  ¤ finance · ✈ overflight): PHRASES per class, never single words, graded
  by the SAME `gradeModality` as the chokepoint board (shipping reuses
  `readInterdiction` wholesale so a strait read and an actor read cannot
  disagree). `attribute()` decides BY/AGAINST before a read is credited —
  "US imposes sanctions ON Iran" mentions Iran and matches a sanctions
  phrase, but Iran is the target; the preposition wins over word order. The
  actor register (`resolveActors`) is the tracked countries in declaration
  order (AOIs → watched → base hosts), curated for the actors written about
  by other names (Tehran/IRGC, Kremlin, Beijing/MOFCOM), plus non-state
  actors that join when a trigger country is tracked (Houthis ← Yemen/Saudi/
  Iran/Israel/Egypt), capped at 8. `instrumentState` is the chokepoint
  ladder generalised: wire act → active (confirmed with ≥2 sources or own
  agreement); threat → watching; analysis needs ≥2 pieces; **own-source-only
  caps at watching, even for an act**. `counterPressureState` reads only
  RECENCY of U.S. actions naming the actor — a 40-day-old designation is the
  standing regime, not new pressure.
- **`lib/economicWarfareAssess.ts` (server-only, 10-min cache)** — per
  actor: one topical GDELT query (`gdeltSearch`, the generalised fetch in
  `lib/localNews.ts`; 7d, cached 60 min, actors read SEQUENTIALLY because
  GDELT allows one request per 5 s), the user's own sources through the now-
  exported `gatherUserSourceNews({terms})`, the chokepoint reads at the
  straits the actor is the presumed coercer of (a graded act there is
  credited BY GEOGRAPHY, stated on the board; `chokepointState` incl. AIS
  sets a floor on the shipping state), and the Federal Register for the
  counter-pressure indicator + the U.S. side of the board. Each actor is an
  ordinary `WarningProblemDef` (`actorProblem`: 6 instrument indicators +
  `counter_pressure`, every one with falsifier + provenance) folded through
  `deriveWarning` against its own baseline in **`warning_daily` under
  `econ-<actor>`** — no new table; `oeDeltaAssemble` labels those ids via
  `econProblemLabel` so the OE delta reads "Economic warfare · Iran". Fresh
  actors start in learning mode (held at Watch) by design. Energy prices are
  CORROBORATION on rows, never attributed to an actor.
- **UI** `components/markets/EconomicWarfareBoard.tsx` at the top of
  `MarketsTab` (header reframed "Economic Warfare Watch"): actor tiles
  (level pill, anomaly, trajectory, instrument chips lit only for a graded
  signal, "⇐ U.S." counter-pressure chip, learning note, drivers) and the
  coercion board (actor → target → instrument → grade → evidence → age/
  source; actor + instrument filters; a row opens to matched phrase,
  attribution, corroboration, affects, falsifier). The old boards stay
  below as the evidence.
- **Timeline (D)** `lib/economicTimeline.ts` (PURE, tested): 30 day columns,
  five lanes (`us · foreign · actor · shipping · market`), one dot per DATED
  act/threat/pressure move, chokepoint incident, or Brent day move ≥3%
  (`EnergyQuote.series` — the Yahoo fetch now asks `range=1mo` and
  `parseYahooChart` returns the dated closes; day-over-day maths unchanged).
  Analysis pieces and undated rows are never plotted — a date is never
  guessed. `findSequences` names `retaliation` (pressure → actor move ≤10 d)
  and `counter` (actor move → pressure ≤10 d) per actor; a response dot is
  used once, so one seizure is not retaliation for five designations.
  Rendered as an inline SVG strip (`TimelineStrip`) with the sequences
  listed beneath; colour is the KIND of move, never a level.
- **Leverage map (E)** `lib/leverage.ts` (PURE data, tested): per curated
  actor, `threatens[]` / `weHold[]` with a relative bar, the real number in
  `note`, a `source`, and `asOf` (refresh quarterly). Folded by default,
  slate bars only, labelled "structural · not warning" — it must never feed
  a level (REVIEW-ECONOMY "what not to do"). Keyed by `CURATED_ACTOR_IDS`;
  a generic actor simply has no entry.
- **Foreign counter-measures (F)** `lib/foreignSanctionsParse.ts` (PURE,
  tested on synthetic rows in the documented layouts) + `lib/
  foreignSanctions.ts` (server, 24-h cache, 25-s timeouts, fail-safe): the
  EU FSF full CSV (`;`-delimited, keyed by HEADER NAME — `Entity_LogicalId`
  / `Entity_Regulation_Programme` / `Entity_Regulation_PublicationDate`,
  alias rows deduped per entity+programme, `EU_PROGRAMME_COUNTRY` maps codes
  → the targeted country, UKR → Russia, thematic regimes → null) and the UK
  list (`,`-delimited with quotes; **the FCDO UK Sanctions List** at
  `sanctionslist.fcdo.gov.uk/docs/UK-Sanctions-List.csv` since 2026-10-26 —
  `Unique ID` / `Regime Name` / `Date Designated` dd/mm/yyyy, one row per
  NAME joined on the id, a BOM and a report-date line before the header; the
  OFSI ConList layout `Group ID` / `Regime` / `Listed On` still parses —
  `ColumnSpec` takes alternate header names; `ukRegimeCountry`). **The OFSI
  Consolidated List CLOSED on 28 Jan 2026** (the UK Sanctions List is the
  single UK list); its blob answered HTTP 409 with no body in the 2026-10-26
  production diag — Azure's "public access not permitted", gone for good,
  not stale. `designationWaves` reduces to
  NEW listings per (source, programme) in 45 days; waves naming an actor's
  country join the `counter_pressure` ages, become `against` rows on the
  coercion board (source "EU consolidated list" / "UK sanctions list") and
  the `foreign` timeline lane. **Both URLs are pinned from the publishers'
  pages and UNVERIFIED from the sandbox** (egress blocks both) — `/api/
  markets/economic-warfare?diag=1` (owner-only) fetches from production and
  reports status/bytes/parsed/snippet per source; `parsed: 0` with a 200
  means a renamed column. A dead list is named in `failed` and reads
  UNKNOWN on every surface. PRC MOFCOM has no feed and is deliberately not
  here (browser capture if ever). **VERIFIED from production 2026-11-25**:
  EU 200, 25.5 MB / 44,287 lines in ~9 s, 62 rows inside `KEEP_DAYS`; UK
  (FCDO) 200, 50.5 MB / 58,920 lines in ~2 s, 149 rows; both headers found,
  both streams complete. Because the EU file outruns the board's 8-s wait,
  an expired copy (< 72 h) is now served at once while the refresh runs —
  before, the pass after each daily expiry read both lists UNKNOWN.
- **Read reframe (G)** `/api/markets/brief` (same `markets_brief` gate,
  3-h day cache): the prompt now hands the model the DETERMINISTIC actor
  board (level, anomaly, learning flag, drivers, top moves by/against,
  corroboration) plus the Federal Register and EU/UK waves, and returns
  `{read, actors[{actor, level, boardLevel, call, falsifier,
  decisionLinkage}], fuelLogistics, watchItems}`. The route re-validates
  `level` against the four values and attaches the board's own level so the
  panel (`EconomicAccessPanel`, now titled "Economic Warfare Read") can mark a
  dissent. Client cache key bumped to `markets:brief:v2` so an old-shape
  object cannot render blank. No new dep anywhere (esbuild `0`).
- **Latency rule (the SITREP-read 502, relearned 2026-09-29)**: the first
  Economy read after a deploy answered "Couldn't generate the economic
  read" — the panel's catch-all for a NON-JSON reply, i.e. the platform
  gateway timed the request out while `/api/markets/brief` awaited the full
  cold assembly (eight sequential GDELT queries, the own-source fan-out
  repeated per actor, a 30-s wait on the multi-MB EU CSV). Now:
  `getEconomicWarfare({ maxWaitMs })` serves a warm cache instantly, and on
  a cold one STARTS the assembly in the background and returns what settles
  within the wait — else the last body flagged `pending`, else a `pending`
  stub whose `note` says it is assembling. The route waits 20 s; the board
  polls every 8 s while `pending` (≤12 tries) and fires a window
  `econ:board-ready` event on a real body; `/api/markets/brief` waits 8 s
  and treats `pending` as "unavailable this pass — call UNKNOWN";
  `EconomicAccessPanel` auto-generates only after `econ:board-ready` (45-s
  fallback) and names the HTTP status when a reply is not JSON. Inside
  `compute()`: own sources are gathered ONCE (match-all gate, filtered per
  actor), GDELT per actor is bounded to 8 s, chokepoint reads 15 s, and the
  EU/UK fetch gets 8 s in this pass (its own lib keeps loading and caches
  24 h, so the next pass has it). Any new consumer of the board must pass
  a `maxWaitMs` and handle `pending` — never await the bare assembly from a
  request handler.
- **The read's bodiless 502 (2026-09-30, later)**: "The server answered
  HTTP 502 without a body" from the Economic Warfare Read panel. The route
  gathered energy → Federal Register → actor board ONE AFTER ANOTHER, then
  made an unbounded Sonnet call with the SDK's default retries — a cold
  start outran the gateway. `/api/markets/brief` now runs `generate()` in
  the BACKGROUND (one per day-key in `inflight`, coalesced: a poll, a second
  device or a refresh during a cold start joins it, never a second model
  call), waits `WAIT_MS` = 8 s, and otherwise answers **202
  `{ pending: true }`**; `EconomicAccessPanel.generate` polls every 6 s
  (≤20 tries) showing the server's note. Inside `generate()` the three
  gathers are `Promise.all` with bounded waits (8/10/9 s) and the model call
  carries `{ timeout: 90_000, maxRetries: 1 }`. The 15-s rate limit guards
  STARTING a generation, not joining one (a poll must never 429). A thrown
  generation is held in `lastFailure` for 60 s so polls report the reason
  instead of re-spending; `?refresh=1` retries. Same contract as the board
  and the OE snapshot: never await a model call or a cold fan-out from a
  request handler.
- **The 502 (2026-09-30) and the streaming rule**: the board reported
  "unavailable (HTTP 502)". Two causes, both fixed: (1) the route waited
  20 s for a cold assembly and the platform gateway answers an HTML 502
  before that — the route now waits `8_000` (`DEFAULT_WAIT_MS`) and the
  board's `pending` polling does the rest; (2) `lib/foreignSanctions.ts`
  did `res.text()` on the multi-MB EU list, split it into an array of
  every line and field-split each — enough memory and CPU on the request
  path to fell the process. **CSVs are now STREAMED**: `streamCsv()` reads
  `res.body` chunk by chunk through a `TextDecoder`, feeds one line at a
  time into the line parsers (`euLineParser` / `ukLineParser` in
  `foreignSanctionsParse.ts`, which keep only rows inside `KEEP_DAYS` = 120
  and still dedupe alias rows), yields to the event loop every 2,000
  lines, stops at 120 MB, and treats a body that did not reach its end
  (deadline/cap/read error) as NOT live — the rows are unordered, so a
  partial file cannot claim "no new listings". `parseEuCsv`/`parseUkCsv`
  remain as whole-text wrappers for tests. A THROWN assembly (not merely a
  slow one) now returns `failedStub` — `pending:false`, empty actors, the
  error in `note` — so the board stops polling and prints the reason
  ("UNKNOWN, not calm") instead of spinning; the next call after 60 s
  retries. Any new multi-MB source must go through a streaming parser —
  never `res.text()` a list.
- **Order on the tab (by request, 2026-09-29)**: Economic Warfare Read →
  actor board (tiles · timeline · leverage · coercion board) → energy strip
  → chokepoint strip → regulatory board → news filter. The read sits first
  because it is the answer; it still waits for `econ:board-ready` before its
  first generate, so page order does not change what the model is given.
- **Chokepoint strip** (mockup item 3, done 2026-09-29): `ChokepointBoard`
  is one row of eight tiles (score · short name · lead-class chip · AIS
  chip; `lg:grid-cols-8`, pairs on a phone) and ONE detail panel beneath
  for the selected tile — same data, same route, the evidence layer under
  the actor board instead of a screen of its own.
- **MOFCOM notice capture (the China AOI's official record)** — PRC
  Ministry of Commerce export-control / unreliable-entity / anti-dumping
  notices have no API and the site is hostile to datacenter fetches, so
  they arrive the LiveUAMap way: captured in the user's own browser by the
  `tools/x-auto-capture/` extension. `mofcom.js` (`collectMofcom`) keys off
  the CMS's article-permalink shape (`/article/…/2YYYMMDD….shtml`, the date
  is in the path) and a nearby `YYYY-MM-DD` label — never CSS classes — on
  a list page, and on a single notice also captures the body (so the parser
  sees the controlled items). `background.js` routes `mofcom.gov.cn` targets
  to it and posts `dead-notices` to **`POST /api/capture/notices`** (same
  bearer-or-session auth as x-import). `lib/noticeCapture.ts` (PURE,
  tested) validates: https permalinks only, **every permalink must be on
  the claimed host family** (`NOTICE_HOST_ALLOW` — a crafted file cannot
  smuggle a notice under a ministry's name), date kept only as `YYYY-MM-DD`
  else null (never guessed), body kept only if ≥40 chars. `lib/
  noticeStore.ts` + `captured_notices` (180-day / newest-500 rolling — a
  notice is a standing record, longer than events). **The join to the
  board**: `NOTICE_HOSTS` in `lib/economicWarfare.ts` maps the host family
  to an actor (`mofcom.gov.cn` → `china`); `readOfficialNotice()` grades
  title+body with a CHINESE vocabulary first (稀土/镓/锗/石墨 → trade ·
  mineral control; 不可靠实体清单 → sanctions · unreliable entity list;
  出口管制/两用物项/禁止出口 → sanctions · export control; 反制/制裁 →
  countermeasure; 反倾销/反补贴/关税 → trade · tariff; substring match is
  correct for Chinese) and the English phrase grammar second. **A published
  notice is a reported ACT by the issuer** (the standing a Federal Register
  document has on the U.S. side); one out for comment (征求意见/意见稿/
  "draft for comment") is a declared intent, tiered like a threat. The
  assembler adds each graded notice as a `by` move (source "MOFCOM
  notice", wire-grade evidence, so it can confirm) and a per-actor sensor
  row ("MOFCOM notices" — live if any capture ≤30 d, else "capture the
  announcements page with the extension"). Target list entry:
  `https://bgt.mofcom.gov.cn/wg/` — the official 中国对外经济贸易文告
  bulletin, which republishes every MOFCOM announcement — and/or the main
  site's list (or the English policy-release list, or a single notice's
  permalink). **The first real run (2026-10-26) found `/zwgk/gkzcfb/` is
  404** on the redesigned site, and the collector's only permalink shape
  was the OLD CMS's `/article/…/2YYYMMDD….shtml`; the current CMS (main
  site and bulletin alike) publishes `…/art/20YY/art_<hex>.html`, with
  only the year in the path. `mofcom.js` now matches both shapes
  (`NEW_ARTICLE` / `OLD_ARTICLE`); the date comes from the nearby
  `YYYY-MM-DD` label on the new shape and is left blank when none is near
  — never guessed. The main site's current announcements path is still
  unverified from the sandbox (egress blocks every mofcom host); the
  extension's page diagnostic names a 404 in the run log. Extension files
  are static under `tools/` (no esbuild).

### UKMTO recent incidents (2026-10-12, by request: "add ukmto.org/recent-incidents as a data source")
The Royal Navy's maritime incident log for the Gulf / Red Sea / Gulf of Aden
— the primary record the wires cite. It has the standing of a Federal
Register document or a MOFCOM notice: **a labelled entry is a REPORTED ACT
by the authority whose job it is to record it**, never news about one.
- **`lib/ukmtoParse.ts` (PURE, client-safe, tested in `tests/ukmtoParse.test.ts`)**:
  `htmlToText` → `parseUkmtoText` reads entries from TEXT, never from CSS —
  an entry is `<n>-<yy> - LABEL` followed by labelled fields (`Incident
  Date:` in "10 OCT 2026" / dd/mm/yyyy / ISO, `Incident Time:`, `Source:`,
  optional `Position:`) and the narrative. `parseUkmtoPosition` reads the
  degree-minute spellings UKMTO's own tables use (`26°24'N 056°25'E`,
  `26 ° 24'N`, `26-24N 056-25E`, `2624N 05625E`), degrees-only and a
  decimal pair; prose and `00°00'N 000°00'E` → null. **A position is never
  guessed**: an entry with none but a NAMED water or port (`SEA_AREAS`,
  longest-and-first alias wins, "the Gulf of Oman" is not "the gulf") is
  PLACED at that centroid with `placement: "area"` and every surface says so
  (the map draws it hollow; the event title reads "placed at Gulf of Oman —
  no position in the report"). `gradeUkmto` grades by the page's LABEL first
  (ATTACK → strike act; HIJACK / BOARDING / SEIZURE → seizure act;
  SUSPICIOUS APPROACH → approach act; WARNING → a declared THREAT; a release →
  reversal), then by the narrative with a UKMTO-only vocabulary where single
  words are allowed (official incident descriptions, not newsletters); a
  label and narrative naming nothing interdiction-shaped → null (the entry
  still counts as a georeferenced event). **The news grammar's mood markers
  never re-grade a record** — `ChokepointText.read` carries the pre-graded
  read and `readActivity` uses it as-is ("Vessels may experience…" is
  advice, not analysis). `parseUkmtoCapture` validates a `dead-ukmto`
  capture: host must be `ukmto.org` (`UKMTO_HOST_ALLOW`), a foreign
  `pageUrl` is dropped, text capped at 400 kB.
- **The shared grammar learned UKMTO's phrasing** (`lib/chokepointSignals.ts`):
  a new `approach` class (weight 45 — the earliest kinetic signal, below
  seizure, above escort; labelled on the ChokepointBoard and as "suspicious
  approach / harassment" on the actor board) plus strike / seizure phrases
  the wires quote verbatim ("struck by an unknown projectile", "boarded by",
  "fired upon"). `gradedRead(cls, modality, phrase)` keeps the weights in one
  place.
- **Two doors, because the host's reachability is UNKNOWN** (`lib/ukmto.ts`,
  server-only, 15-min cache, in-flight deduped, never throws): (1) the direct
  fetch of `www.ukmto.org/recent-incidents` (browser UA, 12 s) — **unreachable
  from the sandbox and the fetcher, and a third-party maritime tracker's
  README says UKMTO blocks automated access**, so expect a 403 in production;
  `/api/osint/ukmto?diag=1` (owner-only) runs the real fetch and returns
  status / bytes / parsed / reason / snippet; (2) the browser capture —
  `tools/x-auto-capture/ukmto.js` (`collectUkmto`: scrolls, clicks an obvious
  "load more", returns the page's innerText plus best-effort per-entry
  blocks; `background.js` routes `ukmto.org` targets to it) → `POST
  /api/capture/ukmto` (bearer-or-session, 2 MB cap, owner-only DELETE). Both
  land in **`captured_ukmto` (PK = the UKMTO reference, 180 d / newest 600;
  `lib/ukmtoStore.ts`)** — the upsert never lets a later row without a
  reported position or a date overwrite one that had them — and a read
  merges the live parse with the store (`mergeUkmto`), so yesterday's capture
  is on the board when today's fetch is refused. `UkmtoBody.fetch.live` is
  the direct fetch's truth; `ok` is false only when NEITHER door has anything
  (the map's "source down" badge keys on it).
- **Consumers**: `lib/chokepointReads.ts` joins UKMTO on both axes — placed
  incidents as `GeoEvent`s (source "UKMTO", by distance like UCDP/ACLED) and
  per-strait pre-graded texts (`ukmtoTextsFor`: inside the chokepoint's
  radius, else naming its keywords when unplaced) — so the chokepoint board
  and the I&W chokepoint indicator (`chokepointState`) read it with no
  further wiring; the body carries `sources.ukmto` and a `ukmto {live, count,
  reason, captured}` block the ChokepointBoard header renders as a chip
  (green fetched · sky captured · amber UNKNOWN with the reason and the
  extension hint). The `cpact:` series is recorded when UKMTO's fetch was
  live even if GDELT was not. The Crisis map's **Maritime** layer (on by
  default, in the Standard and Contested presets, AOR-filtered via
  `aorFromCoords`): ⚓ solid for a reported position, hollow for area-placed;
  popup = reference · label · date/time · reported by · position or "placed
  at X — no position in the report" · narrative · the ukmto.org link;
  attribution in the Sources footer. `resetChokepointReadsCache` /
  `resetUkmtoCache` run after every capture so the board follows within a
  poll.
- **Contract unverified against the live page** (same class as DAIP /
  state.gov / MOFCOM): the entry shape is pinned from one verbatim copy of
  an entry (2026-10-11) and UKMTO's own VRA overview tables; the parser is
  text-based so a restyle does not break it, but a page rendered entirely by
  script will parse 0 from the fetch (`reason` says so) and parse fine from
  the capture. First real capture or diag → refine `HEADER` / `takeField` in
  `ukmtoParse.ts`. No new npm dep (esbuild `0`).
- **The first real capture (2026-10-26) was refused by the DATABASE, not the
  parser** — "Capture failed — database unavailable." The collector and
  `parseUkmtoCapture` succeeded on the live page; `upsertUkmto` threw
  `ER_DATA_TOO_LONG`: `takeField` caps every field value at 80 (a PAGE
  cap) while `captured_ukmto.incident_at` is `VARCHAR(24)`, and the page's
  "Incident Time" ran longer. Two rules, keep both: **(1) a parsed row is
  fitted to the table before the INSERT** — `fitUkmtoRow` in `ukmtoParse.ts`
  (PURE, tested) clips every string to `UKMTO_COLUMN_WIDTHS` (the DDL widths,
  stated once), stores a non-finite coordinate as null with its placement
  dropped, keeps the TEXT body whole; the store calls it on every row. Any
  new capture store must do the same against its own DDL (events / notices /
  articles already cap at their widths). **(2) The reply names the CLASS of
  failure** — `lib/dbError.ts` `describeDbError(err)` (PURE, tested):
  `unavailable` (connection refused / lost / access denied → 503) vs
  `rejected` (`ER_DATA_TOO_LONG` / `ER_BAD_NULL_ERROR` / `ER_NO_SUCH_TABLE`…
  with the column or table MySQL named → 500) vs `unknown` (code only). Only
  the code and that subject are repeated — the raw driver message (hosts,
  request ids) stays in the log. All five bearer-ingest routes (ukmto, events,
  notices, article, x-import) answer through it; the extension prints
  `d.error` as-is, so the run log now reads "the database refused the row — a
  value is too long for column 'incident_at'" instead of blaming the host.
- **Extension 1.2.1 — an empty capture says what the tab showed.** When a
  collector returns 0 items `background.js` injects `pageDiag` and appends
  `[page: login wall · N chars · M links · “title”]` (also `bot challenge`,
  `access refused`, `landed on <host/path>` for a redirect, `page rendered no
  text`). Plenty of text and links with 0 items = the markup changed and the
  saved HTML is needed; anything else is the session or the host. The X,
  LiveUAMap and MOFCOM collectors also keep looking for ~12 s before calling a
  page empty (a stuck scroll with ZERO items is "still loading", not "done";
  MOFCOM's list is re-scanned on each wait tick) — the 2026-10-26 run hit
  three empties (an X list, two LiveUAMap regions, MOFCOM) with no way to tell
  a slow render from a dead selector.

### Counterspace & cyber posture as I&W, and "Ask the board" (2026-10-22, `docs/PLAN-SPACE-CYBER-ASK.md`, all four decisions yes)
Built from the Kosmos 2612 / ICEYE-X36 encounter read as an INDICATOR
CHAIN: an April launch (dormant, correctly) → four of the six manoeuvring
in May into an orbit co-planar with a commercial SAR satellite imaging for
Ukraine (positioning — visible ONLY in element-set history, four months
before the wire) → a ~500 m approach 15–19 Oct (active) → LeoLabs and a
Space Force statement (confirmed). **Posture is the standing programme;
warning is the change.** Russia's inspector fleet is years old and never
earns colour by existing; a manoeuvre, a plane match with a DECLARED
asset, a closing range, a corroborated report do. **Intent stays out of
the deterministic layer** — distance, duration, plane, target class and
who said what are recorded; what it means is for the on-tap read.
- **`lib/counterspace.ts` (PURE, client-safe, tested in `tests/counterspace.test.ts`)**:
  `parseGpRows` (Space-Track `gp` / `gp_history` JSON → `ElementSet`;
  rows missing an orbital field are dropped, never guessed);
  `semiMajorAxisKm` / `altitudeKm` / `regimeOf` (leo · meo · geo · heo);
  `raanRateDegPerDay` (J2 node regression — a sun-synchronous orbit drifts
  ~+1°/day); `detectManoeuvres` per regime (`MANOEUVRE_THRESHOLDS`: an
  altitude jump beyond TLE noise + a drag allowance that grows with the
  interval, an inclination step, or a node residual beyond J2 — GEO
  east–west keeping of a km or two is NOT a manoeuvre); `coPlanar`
  (`COPLANAR_LIMITS` 0.5° / 2° / 50 km); `worthSweeping` (same regime,
  inclination within 2°, altitude within 150 km — the pairs the sweep
  pays for); `rangeSweep` (min range over a window at a step, with the
  hours inside 50 / 5 km; null when fewer than half the samples
  propagated); the propagator is INJECTED — `twoBodyPropagator` is for
  tests and a stated fallback only, SGP4 comes from the server. The
  catalogue: `INSPECTOR_FLEET` (Nivelir 2519/2521/2523/2542/2543/2558/
  2576, the 2026 six incl. 2612, Luch/Olymp-K 1 & 2; Shijian-17/21,
  SY-7, TJS-3; `FLEET_AS_OF`, refresh quarterly from the SWF / CSIS annual
  reports) with ids only where well known — **a null id is resolved by
  EXACT satcat name, never a prefix** (COSMOS 2612's debris is not COSMOS
  2612); `DEFAULT_ASSETS_OF_INTEREST` (ICEYE-X, WorldView, SkySat,
  BlackSky, Capella, Umbra, USA 326, WGS, MUOS, AEHF — decision 2) matched
  as OBJECT_NAME prefixes (`assetFor`), `sanitizeAssets` (absent → the
  seed; an explicit empty list is a declaration — every approach then
  caps at watching). The grammar `readCounterspace` (asat 95 › rpo 70 ›
  jamming 55; PHRASES — "close approach", "cat-and-mouse", "same orbital
  plane", "anti-satellite test" — never the fleet's NAMES, a bare mention
  earns nothing), `fleetActorIn` (Kosmos/Luch/Nivelir → RUS; Shijian/
  SJ-/TJS → CHN, for attribution when the sentence names the satellite),
  `hasCorroborator` (LeoLabs / COMSPOC / Slingshot / USSF / USSPACECOM /
  18 SDS / SWF / Langbroek). The ladder `counterspaceState`: nothing
  observed → null (UNKNOWN); fleet on station → dormant; a manoeuvre (surge
  vs the actor's own 90-d cadence noted) or a plane match with a declared
  asset → watching; inside `RANGE_ACTIVE_KM` 50 of a DECLARED asset →
  active (`RANGE_CLOSE_KM` 5 raises confidence; ≥24 h inside 50 km =
  "shadowing"); an approach to an UNDECLARED asset caps at watching; a
  wire act → active, own-source-only caps at watching; active + an
  official statement or a named tracker (with the catalogue agreeing, or
  two corroborated wire acts) → confirmed.
- **`lib/spaceTrack.ts` (server)**: cookie login (`/ajaxauth/login`,
  `SPACETRACK_USER` / `SPACETRACK_PASS`, free account, the ACLED
  pattern), `resolveByName` (one satcat query for the whole pattern set,
  `OBJECT_NAME/~~A,~~B`, PAYLOAD + on orbit, cached a week), `fleetHistory`
  (`gp_history` 35 d for the fleet ids) and `currentSets` (`gp` for the
  assets), both cached 20 h — **≤3 queries per pass against the site's
  30/min · 300/h limits**; unreachable from the sandbox (connect refused)
  and unverified from production — `diagnoseSpaceTrack` rides
  `/api/spectrum?diag=1` (owner-only): `configured` / `login` / a satcat
  probe for COSMOS 2558. Not configured → `live:false` with the reason and
  the indicator runs on reporting alone and SAYS so.
- **`lib/counterspaceAssemble.ts` (server, per actor RUS/CHN, cached 1 h,
  bounded `maxWaitMs`)**: resolves the fleet and the declared assets,
  pulls history + current sets, runs manoeuvres / plane matches / the
  48-h SGP4 sweep (`satellite.js` 7 — pure JS plus an inlined single-file
  wasm, NO install script; `grep -c esbuild package-lock.json` stays `0`)
  for the pairs worth sweeping, and writes the series ONLY from a live
  catalogue: `rpo:<actor>` (manoeuvres detected that day, peak) and
  `prox:<actor>` (closest range to a declared asset, the new **`min`**
  day policy — `sensorStore` keeps `LEAST`). `warmCounterspace()` runs
  from the daily heartbeat so the series accrue on unopened days.
- **The board**: `COUNTERSPACE_ID` = `counterspace_activity` on every board
  whose AOI holds Russia or China (`spectrumIndicators`, weight 0.55,
  falsifier "no inspector within 50 km of a declared asset for 30 d, no
  fleet manoeuvre beyond station-keeping, no counterspace act reported by
  a tracker or USSF in 14 d"). `spectrumSensors` gathers it beside the
  other spectrum sensors: the catalogue read (12 s bound) + a GDELT query
  (`space:<problemId>`, 7 d) + the own-source slice, attributed BY the
  actor (`attribute(text, geo.terms)` or `fleetActorIn`), official
  statements counted by `OFFICIAL_RX`. `lib/spectrum.ts` adds
  `counterspace` (worst read across boards; joins the tile LED only once
  ACTIVE — a watching manoeuvre is a row, not an amber tile) and
  **`postures: ActorPosture[]`** (per actor: the board, the read, the
  catalogue — fleet rows with last manoeuvre / nearest declared asset /
  co-planar partners, `closestKm`, the `prox:` series — and the cyber
  posture line). `lib/alerts.ts` adds `iw-<board>-counterspace-<state>`.
- **Cyber posture** (§3, same pass): `cyberTargetOf(text, aoiCountries,
  allCountries, {actorCountries, vendors})` → `aoi` (an AOI country, a U.S.
  term, a declared vendor — with `DEMONYMS` for the forms a suffix cannot
  derive: Polish, German, Dutch, Swiss…) · `elsewhere` (a named country
  outside the AOI) · `unknown` (no place named — still counts; an act with
  no stated target is not an act against Brazil); `cyberPostureRead` over
  30 d of acts + advisories → `preparation` (a pre-positioning /
  infrastructure-access phrase or a disruptive act against the AOI;
  `isPrepositioning`) › `sustained pressure` (≥2 espionage reports) ›
  `demonstration` (≥2 DDoS / defacement, no intrusion) › `quiet` (live,
  nothing — "absence of reporting, not evidence of calm") / `unknown`
  (feeds dead). `spectrumSensors` grades every attributed act's target;
  **acts against targets outside the AOI are named on the ladder's why and
  never ranked** (`CyberInputs.elsewhere`); the posture read is kept per
  board (`getCyberPosture(problemId)`) for the summary.
- **Surfaces**: `components/osint/PostureCard.tsx` in the country room's
  spectrum section (Russia, China only — a posture card for an actor no
  board watches would be a claim the app never observed): STANDING
  PROGRAMME first (fleet table — object · programme · orbit · last
  manoeuvre · nearest declared asset / co-planar), then WHAT CHANGED (the
  board's read, the proximity rows, the plane matches), the range-trend
  sparkline (log scale, red inside 50 km), the cyber posture line with
  counts, and the `AssetsOfInterestInline` editor folded under "⚙ assets".
  `components/osint/CounterspaceLine.tsx` on the SITREP Spectrum card (one
  row per actor, "board →", ⚙ assets). `useSpectrumSummary()` shares
  `/api/spectrum` through the client cache (5 min; a `pending` body is
  re-asked once). Mission Profile `spectrum.assetsOfInterest` (seeded when
  absent — `sanitizeSpectrum`), `PATCH /api/mission-profile { spectrum }`
  as before.
- **"Ask the board"** (§4): `POST /api/ask { question, model?: "sonnet" |
  "opus" }`. `lib/askResolve.ts` (PURE, tested) places the question —
  countries (names + `ACTOR_ALIASES`: Tehran / IRGC → Iran, Kremlin /
  Putin → Russia, Houthis → Yemen…), commands (`AOR_TERMS`), straits (the
  chokepoints' keywords), boards (by country, by command when no country
  is named, by strait, by label), economy actor ids, the shape
  (`warningShaped` / `wantsProbability` / `wantsIndicators` / `topics`)
  and `unplaced` (capitalised names that matched nothing — said back,
  never guessed); `isWarningShaped` is the client's cheap auto-route.
  `lib/askPack.ts` (server) assembles the EVIDENCE PACK from caches the
  app already keeps, every surface bounded (`within`) and UNAVAILABLE
  stated, in a fixed order so bottom truncation never loses the boards:
  the matched boards in full (every indicator's state / contribution /
  provenance / falsifier / run, lead indicators, the decision-log hit
  rate and open calls) → posture rows → SITREP LEDs → the economy tile +
  the actor's moves → chokepoint reads incl. UKMTO → counterspace + cyber
  posture + PNT + space weather → posture moves → demand horizon + skill
  → alerts → what changed since the user's last look → the user's docs
  (FULLTEXT) and the latest threads. `lib/askFormat.ts` (PURE, tested):
  `renderAskPack` (surface-labelled sections, `ASK_PACK_MAX_CHARS` 60k)
  and **`ASK_SYSTEM`, the answer contract** — BLUF in the board's
  vocabulary · evidence by indicator with the surface in brackets · NOT
  OBSERVED (dormant indicators and dead sensors, never calm) · what would
  change the call (the falsifiers) · confidence (source independence,
  own-source caps, learning mode, the hit rate) — and **no bare
  probability**: a likelihood question gets the doctrinal framing, then
  only if the user insists a BANDED judgement tied to named indicator
  states, and the offer to log it as a decision-log call with a horizon
  so the forecast is scored. The route gates on the `chat` feature, builds
  the pack FIRST so the 15-min cache key is (model · normalised question ·
  evidence fingerprint) — a repeat against an unchanged picture is free —
  rate-limits the MODEL call only (8 s), calls Sonnet 4.6 by default or
  Opus 4.7 on request (`max_tokens` 1400, 120 s, one retry), logs `ask` in
  the ledger (`ROUTE_LABEL_OVERRIDES`), and returns the answer with the
  `surfaces` (label + door) and `unavailable`. **UI**: the assistant's
  header "◉ Board" toggle (remembered per browser) with a Sonnet / Opus
  pick; a warning-shaped question auto-routes with a note saying so;
  the answer carries SURFACE CHIPS (`runDoor`: `app:navigate` then
  `watch:focus` etc.) and names the unplaced; ⌘K "Ask the board" opens the
  assistant with the toggle on (`assistant:open { askBoard: true }`).
- **VERIFIED from production 2026-10-29** (`/api/spectrum?diag=1`):
  `configured: true`, login 200, the satcat probe for COSMOS 2558 answered
  200 with 1 row. Previously unverified: Space-Track reachability from
  production and the satcat `~~` OR form (`diag` shows a 400 if the
  syntax differs); the 2026 fleet names resolve only once Space-Track
  answers. No new npm dep beyond `satellite.js` (esbuild `0`).

### Functional combatant commands on the command board (2026-10-24, "I see the geographic commands but not SPACECOM, CYBERCOM and TRANSCOM")
A geographic row is a WHERE (posture rows, bases, events hang off an
`Aor`); a functional command's AOR is a WHAT — a domain — so it cannot
share the row shape (it would show no bases and read "quiet" forever).
**`lib/functionalCommands.ts` (PURE, client-safe, tested in
`tests/functionalCommands.test.ts`)** builds three rows of DOMAIN-NATIVE
cells from a structural subset of what the commands assembler already
holds (`FcInput`: the spectrum summary, demand outlooks, the crew picture,
the strait reads, SITREP summaries, own fields, alerts):
- **USTRANSCOM** — Demand 7 d (any RISE → amber, the commands named) ·
  Crews (demand rising against thin / critical crews → RED; undeclared
  counts → UNKNOWN "do not assume crews are available"; a stale
  declaration says "last updated Nd ago, confirm") · Straits (a reported
  act → RED, a declared threat → amber, AIS transit named when not
  normal; the overflight pseudo-chokepoint is excluded) · En route (the
  worst LED across the own hub / spokes' SITREP axes with its driver; no
  SITREP slot → UNKNOWN "★ a field to get one").
- **USSPACECOM** — PNT · Space wx (SWPC scales ≥ 3 in effect, else
  "quiet") · Counterspace (the catalogue's "Space-Track not configured"
  reason leads the detail) · Launch — each the worst `ObservedState`
  across boards, naming its board, with the per-board states as detail.
- **USCYBERCOM** — Cyber pressure · Edge (KEV hits on the declared
  vendors + the ransomware count; no vendors → UNKNOWN "not clear") ·
  Outages (an `outage-` alert → RED; none → green ONLY when the cyber
  sensors answered) · Actor posture (preparation / sustained pressure →
  amber; the worst actor's country room is the door).
- Disciplines: **a cell is UNKNOWN when its sensor is dead, pending or
  undeclared — never green**; a pending spectrum summary reads
  "assembling"; the row's `worst` ranks g < u < a < r and `why` names the
  driving cell; **the I&W boards are not duplicated** — a cell reports the
  WORST across boards and names it. USSTRATCOM (no honest open sensor)
  and USSOCOM (a customer of mobility) are deliberately absent and the
  footer says so. MARAD advisories (sealift) and Cloudflare Radar (cyber)
  were built 2026-10-26 — see "MARAD advisories and Cloudflare Radar" below.
- **Server**: `commandsAssemble.gatherShared` gathers `getSpectrumSummary`
  (8 s) and `getChokepointReads` (12 s) beside the rest and keeps the crew
  summary; `Shared.functional` → `CommandsBody.functional` (null on a
  stub); `getFunctionalRowsBounded` serves the Ask pack. **UI**
  `components/osint/FunctionalCommands.tsx` under the geographic section
  (`CommandBoard.openFc`): a row opens in place; cell doors → `openRoom`
  (board / field / country) or `app:navigate` (glance / weather /
  economy); `CrisisMap.domain` turns the row's `FC_MAP_LAYERS` ON (never
  off). **Ask**: `askResolve` gains `functional` (`FUNCTIONAL_TERMS`:
  transcom / AMC / mobility enterprise; spacecom / Space Force; cybercom /
  cyber command) and the pack leads with the named command's rows
  (`functionalText`). No new npm dep (esbuild `0`).

### MARAD advisories and Cloudflare Radar (2026-10-26, "let's explore adding the MARAD and Cloudflare sensor" → "I have an api token")
Two more official-record doors, both the UKMTO pattern (a PURE parser that
pre-grades, a server fetcher that is fail-safe and diag-able, consumers
that already existed). Neither host is reachable from the sandbox
(`maritime.dot.gov`, `api.cloudflare.com`), so both ship with a production
diag and their contracts are pinned from the published feed / API reference.
- **MARAD MSCI advisories** (`lib/maradParse.ts` PURE, tested in
  `tests/maradParse.test.ts`; `lib/marad.ts` server, 1-h cache; `GET
  /api/osint/marad`, `?diag=1` owner-only): the U.S. Maritime
  Administration's standing statement of threat to shipping by region, from
  the site's first-party RSS (`/taxonomy/term/441/feed`, title / link /
  pubDate only). `parseMaradTitle` reads `YYYY-NNN[a-z]?-<Region>-<Topic>`;
  `regionChokepoints` places the region clause on chokepoint ids with
  MARAD's own spellings ("Bab el Mandeb", "Persian Gulf"); `gradeMarad`
  classes the TOPIC (mines › attacks › piracy / seizure › closure ›
  harassment; the generic "Threats to Commercial Vessels by Iran and its
  Proxies" is the `approach` class) and **always as a declared THREAT by
  the authority — never an act**: MARAD records the environment, UKMTO and
  the wires record the incidents. `parseMaradItems` keeps the NEWEST
  advisory per region (a reissue supersedes), validates the permalink
  (`https://www.maritime.dot.gov/msci/…` only), and drops anything older
  than `MARAD_MAX_AGE_DAYS` = 185 (MARAD's own ~6-month auto-expiry is not
  in the feed, so age is the honest proxy). `maradTextsFor(cpId,
  advisories)` hands the strait pre-graded texts (source "MARAD") beside
  `ukmtoTextsFor` in `lib/chokepointReads.ts`, so the ChokepointBoard, the
  I&W chokepoint indicator and the USTRANSCOM Straits cell (a declared
  threat → amber) read it with no further wiring; the body carries
  `sources.marad` and a `marad {live, count, reason}` block the
  ChokepointBoard header renders as a chip (green with the count · amber
  UNKNOWN with the reason). A feed that answers but parses zero titles
  reads `live:false` "check the title shape", never "nothing in effect".
- **Cloudflare Radar** (`lib/radarSignals.ts` PURE, tested in
  `tests/radarSignals.test.ts`; `lib/cloudflareRadar.ts` server, 15-min
  cache, two requests per pass): the second, INDEPENDENT internet-outage
  source beside IODA. Needs **`CLOUDFLARE_RADAR_TOKEN`** (a free account's
  Custom API Token, Account › Radar › Read) sent as a Bearer header — the
  token is read from the env only, never logged, never in a reply or a
  prompt; a 401/403 reads "token refused — check the Radar › Read
  permission". `parseRadarOutages` reads `result.annotations[]`
  (`outage.outageType` scope NATIONWIDE / REGIONAL / NETWORK / PLATFORM,
  `outage.outageCause`, `locationsDetails`, start / null-while-ongoing end,
  https `linkedUrl` only); `parseRadarAnomalies` reads
  `result.trafficAnomalies[]` (LOCATION | AS, VERIFIED | UNVERIFIED).
  **The level rule** (`radarOutageLevel`): an ONGOING NATIONWIDE outage
  whose cause is MILITARY_ACTION / GOVERNMENT_DIRECTED / CYBERATTACK → red;
  any other ongoing annotation or a VERIFIED anomaly → amber; ended inside
  the 7-d window → a note that never colours; an UNVERIFIED anomaly never
  colours. `radarReadsFor(outages, anomalies, iso2[], nowMs)` returns one
  read per country that has anything — ABSENT means nothing, and the CALLER
  decides green (the feed answered) vs UNKNOWN (it did not). Consumers:
  `lib/alerts.ts` adds `outage-cf-<country>` (red for a red read, amber for
  an ongoing nationwide amber; regional / network reads stay on the country
  room) and records `cfout:<iso2>` (day-peak, 3/2/1/0 — registered in
  `sensorKeys.ts`; nothing written when not configured or dead); the
  USCYBERCOM **Outages** cell takes `FcInput.outages` (`FcOutageSources`:
  which of IODA / Radar answered — gathered in `commandsAssemble` beside the
  spectrum summary) and is green only when at least one answered, naming
  the missing one ("Cloudflare Radar not configured" is a detail line,
  never "no outage"); the country room's Digital card
  (`CountryDigital.radar`) lists the country's reads with the write-up link
  or says not configured / unreachable; `/api/spectrum?diag=1` carries a
  `radar` list (configured / status / parsed / sample lines, no token).
  Data is CC BY-NC 4.0 — the card's meta line attributes it. Not built:
  BGP hijack / leak events and the netflows timeseries (the API has them).
- **First production diag (same day)**: MARAD 200, 10 items, 2 advisories
  in effect (Red Sea / Bab el Mandeb → `babelmandeb`, Black Sea →
  `bosphorus`); the Black Sea topic "Military Combat Operations" graded
  NULL — "combat operations" / "combat" joined the strike phrases — and
  the diag now carries `skipped[]` (title + `title shape` / `foreign link`
  / `expired` / `superseded`) so "10 items, 2 parsed" explains itself.
  The second diag then showed what `skipped` was for: every Hormuz
  advisory read `title shape` because MARAD's reissue suffix is
  UPPER-case (`2026-001A`) and the parser accepted only `[a-z]` — fixed,
  and the number is normalised upper. MARAD also spells one region two
  ways across reissues ("Persian Gulf" / "Arabian Gulf"), so
  `maradTextsFor` now keeps ONE advisory per interdiction class per
  strait (the newest) — two standing advisories about the same threat
  are not two declared threats. `/api/spectrum?diag=radar` is the SHORT
  diag (only the Radar rows) — the full body was long enough that a
  paste of it was cut off before the radar list twice.
- **"In effect" comes from the advisory PAGE, not the feed date (2026-10-26,
  fourth diag: 2026-001A parsed at last — and was skipped as `expired`).**
  The feed's pubDate is the Drupal node's CREATION date; a reissue
  ("2026-001A", the thing that keeps an advisory in effect) edits the node
  and leaves the date alone, so the 185-day age proxy called an in-effect
  Hormuz advisory expired. Every MSCI advisory ends with a Cancellation
  paragraph ("This message will automatically expire on 23 March 2027")
  and carries "Date Issued", so `lib/marad.ts` now reads each candidate's
  page (≤10, 8 s each, in parallel; cached 24 h per URL, 1 h on failure)
  through `htmlToText` → `parseMaradPage` (PURE, tested: the expiry is the
  first one after the "Cancellation" heading, else the last on the page —
  so the superseded advisory's expiry in paragraph 1 is never taken; dates
  in MARAD's four spellings; a cancellation is read ONLY in the passive
  voice, because an active reissue says "supersedes and cancels 2025-012")
  → `maradInEffect` (PURE, tested): a stated cancellation wins, then the
  page's expiry (`>= today` is in effect), and only without either does
  the age proxy decide — stated as "age proxy … (page not read)". The
  page's issue date replaces the feed's. `parseMaradItems` is called with
  NO age cap (`Infinity`: superseding by region only). `MaradAdvisory`
  carries `expires` / `expirySource` (`page` | `proxy`), the strait text
  says "expires <date>", `MaradBody.pages {read, of}` and the diag's
  `advisories[]` / `skipped[].note` say which rule decided each row. The
  page layout is UNVERIFIED from the sandbox (same host block as the feed).
  **Fifth diag (same day): `pages.read` 8 of 8; the parser found a stated
  expiry on two OLDER pages ("2025-012: expires 2026-03-26", "2025-006:
  expires 2025-10-06") and an issue date on every page — but the two
  advisories in effect and 2026-001A gave NO expiry, so the proxy decided
  them** (2026-001A: page issued 2026-02-28, 240 d — either genuinely
  expired under MARAD's own six-month rule, or the newer pages phrase the
  expiry in words `EXPIRE_RX` does not know, e.g. "six months from the
  date of issue" with no date). `?diag=1&page=2026-001A` →
  `diagnoseMaradPage` fetches THAT page and returns `maradPageExcerpts`
  (PURE: ±160 chars around expire / cancel / in effect / supersede /
  issued / valid until / remain, overlaps merged) plus `info` — paste it
  and pin the wording in `EXPIRE_RX`; a relative expiry ("N months from
  issue") would be computed from the page's issue date, never guessed.
  **The 2026-001A page, read (2026-10-27): the proxy was RIGHT.** The
  page reads "This alert will automatically expire on March 7th, 2026 …
  Status: Cancelled" — expired in March and cancelled since; there is
  currently NO Hormuz advisory in effect, and the two in-effect rows
  (2026-013 Red Sea, 2026-012 Black Sea) are the honest set. Two parser
  gaps explained why every current page read "no expiry": (1) MARAD
  writes the day with an ORDINAL ("March 7th, 2026", "March 23rd, 2027")
  and `DATE_RX` accepted only a bare day — `ORD` makes the suffix
  optional in both month-day orders; (2) the page carries a labelled
  **`Status:`** field (`STATUS_RX` → `MaradPageInfo.status`, lower-cased:
  cancelled / superseded / rescinded / withdrawn / expired / active / in
  effect / current) — `cancelled` is now the passive-voice sentence OR a
  cancelled-class status, `maradInEffect` treats `status: expired` as
  expired by the page's word (never the proxy's), and the skip note says
  "page: status cancelled". Pinned in `tests/maradParse.test.ts` against
  the diag's verbatim excerpt. The next full diag should show BOTH
  in-effect rows with `expirySource: "page"` and 2026-001A skipped as
  `cancelled`. **It did (sixth MARAD diag, 2026-10-27) — the page
  contract is VERIFIED from production**: 8 of 8 pages read; 2026-013
  (Red Sea / Bab el Mandeb) and 2026-012 (Black Sea) in effect, both
  `expirySource: "page"`, expires 2027-03-22, issued 2026-09-23 (the
  page's date, not the feed's); 2026-001A and five older advisories
  skipped `cancelled` by the page's Status field; 2026-006 / 2026-003
  superseded by the same-region reissues. There is currently NO Hormuz
  advisory in effect. The `Â·` in a pasted diag's `read` strings is the
  paste's Latin-1 rendering, not the data.
- **The Radar diag read "HTTP 400" on both endpoints and nothing else
  (2026-10-26, third diag)** — and a bare status cannot tell the two
  likely causes apart: Cloudflare answers a MALFORMED Authorization header
  (a Global API Key pasted where a token belongs, a stray character) as
  **HTTP 400 code 6003 "Invalid request headers" › 6111 "Invalid format
  for Authorization header"**, not as a 401; an over-limit or misspelt
  query is HTTP 400 too, with the parameter named in the message. So
  `fetchJson` now KEEPS the error body (`{success:false, errors:[{code,
  message, error_chain}]}`, capped 4 kB) and `describeRadarError(status,
  text)` in `radarSignals.ts` (PURE, tested) renders `HTTP 400 — 6003 …
  › 6111 …` and classes it `token` (6003/6111/9109/10000… or 401/403 —
  hint: a Custom API Token with Account › Radar › Read, not the Global API
  Key) · `query` (a 400 naming limit / dateRange / offset / format) ·
  `rate` (429) · `other`. Only codes and messages are kept — never the
  token (Cloudflare never echoes it). `RadarBody.reason` leads with
  "token refused" / "query refused" + the hint; `RadarDiag` carries
  `errorClass` + `hint`. The query was also brought to the shape of the
  Outages doc's own example (`RADAR_QUERY` = `limit=100&offset=0&
  dateRange=7d&format=json`; `format=json` IS in the example, so it was
  never the cause); the `limit` maximum is unpublished and unverifiable
  from the sandbox (developers.cloudflare.com, the Stainless mirror and
  the api-schemas repo are all blocked) — if the next diag's message
  names `limit`, lower it. Re-run `/api/spectrum?diag=radar` after a
  deploy: the `error` line now says which it is.
- **The answer was the credential: 9106 "Authentication failed" on both
  endpoints (fourth Radar diag, same day).** So the query was never at
  fault and the fix is on the Cloudflare side. Two things make the NEXT
  diag conclusive without seeing the token: (1) `radarToken()` goes
  through `normalizeRadarToken` (PURE, tested) — surrounding quotes, a
  `Bearer ` prefix and whitespace are paste defects that turn a good
  token into "Authentication failed"; (2) `diagnoseRadar()` now returns
  `{ token, verify, endpoints }`: `token` is the value's SHAPE only
  (`describeTokenShape`: length; `api-token` = 40 chars of `[A-Za-z0-9_-]`
  vs `global-api-key` = 37 hex chars — told apart by shape alone, never
  by printing a character; the defects stripped), and `verify` calls
  Cloudflare's own `GET /client/v4/user/tokens/verify` with the Bearer —
  a valid token answers 200 with `result.status: "active"`, an invalid one
  answers the same auth error the Radar endpoints do. Reading the diag:
  `looksLike: global-api-key` → the wrong kind of credential (a Custom API
  Token is needed); `verify` 200 `active` + Radar 403 → the token is fine
  but lacks Account › Radar › Read; `verify` refused → the token itself
  (expired, disabled, mistyped, or pasted with a defect `stripped` names).
  **Fifth Radar diag (2026-10-27) — conclusive**: `token.length` 54,
  `looksLike: unknown`, nothing stripped, and `verify` itself answered
  6003 › 6111 "Invalid format for Authorization header". A 54-character
  value is NOT a Cloudflare API Token (exactly 40 chars of `[A-Za-z0-9_-]`)
  and not the Global API Key (37 hex); Cloudflare's Bearer parser refused
  the value's SHAPE before any lookup, so no code change can make it
  work — the env var holds some other credential. `describeTokenShape`
  now also reports `charset` (`token-alphabet` / `hex` / `other` — `other`
  is exactly what earns 6111) and recognises an Origin CA key (`v1.0-…`),
  so the next diag names the wrong kind of value without printing it.
  Remedy: My Profile › API Tokens › Create Token › Custom, permission
  Account › Radar › Read, no IP filter; paste the 40-char value bare.
  **Sixth Radar diag (2026-10-27, after a re-paste): the token was
  TRANSCRIBED, not copied.** Every row read `status: 0` with Node's own
  error — "Cannot convert argument to a ByteString because the character
  at index 27 has a value of 1061" — i.e. the Authorization header held a
  non-Latin-1 character and undici refused to SEND it; the request never
  reached Cloudflare. Code point 1061 is the Cyrillic capital Х, a
  look-alike of Latin X, at position 21 of a 53-character value — a
  keyboard layout, OCR or a text pipeline substituting a homoglyph. The
  diag had classed it `other` / "network or timeout", which was wrong on
  both counts. Now: `firstNonAscii(bare)` (PURE, tested) names the FIRST
  character outside printable ASCII by 1-based position and script
  (`scriptOf`: Cyrillic / Greek / Latin with a diacritic / full-width /
  typographic dash or quote) — never the character; `RadarTokenShape.
  nonAscii` carries it; `isByteStringError` recognises the undici message
  and `fetchJson` classes it `token` with "the value was retyped, not
  copied — re-copy the secret". `normalizeRadarToken` also strips the
  INVISIBLE paste defects (zero-width U+200B–200D / U+2060, the BOM
  U+FEFF, NBSP as whitespace; `stripped: "invisible"`) — a visible
  look-alike letter is deliberately NOT repaired: a secret is never
  guessed, it is reported. The two earlier diags' 54-character value was
  the same class of defect (a `charset: other` character that Cloudflare
  itself refused as 6111). A good diag reads `api-token ·
  token-alphabet · nonAscii: null · verify 200 active`.
  **Seventh Radar diag (2026-10-27): LIVE — and "exactly 40 characters"
  was WRONG.** After a copied paste: `verify` 200 `active`, outages 200 /
  9 parsed, anomalies 200 / 14 parsed — with `token.length` **53** and
  `looksLike: unknown`. A Cloudflare API Token is NOT a fixed 40
  characters (the earlier notes and the hint said so, from memory, and a
  working token disproved it); `describeTokenShape` now reads
  `api-token` for 40–64 characters of the token alphabet, and the
  Global-API-Key (37 hex) and Origin CA (`v1.0-`) shapes are unchanged.
  Do not pin a secret's length from memory again — pin it from a diag
  that verified. The same diag showed every outage row's countries as
  `—`: the parser read `locationsDetails[].code/name` only, and the live
  rows carry their location in some other field or shape. `countriesOf`
  (PURE, tested) now accepts, in order, `locationsDetails`, `locations`,
  `locationDetails` and `location`, each as a string, a string array, an
  object or an object array (`code` / `alpha2` / `location` / `iso2` +
  `name` / `locationName`), keeps only two-letter codes, and prefers a
  row that names the country; and `RadarDiag` carries `rawKeys` (the
  first raw row's field names, ≤40) and `rawLocations` (its fields
  matching location / country / asn, as JSON ≤400 chars, no token) so the
  NEXT diag pins the real shape if the tolerant read still misses. An
  outage with no country still parses (scope, cause, window, link) — it
  is only unplaced, so `radarReadsFor` cannot credit it to a country and
  the USCYBERCOM Outages cell reads it as "the feed answered".
  **Eighth Radar diag (2026-10-27): the raw row shape, pinned.** Outage
  rows carry `locations: []` and `locationsDetails: []` EVEN for the
  Ukrainian / Russian strike annotations, beside fields the SDK's older
  schema never listed — `entities`, `origins`, `originsDetails`,
  `geoIds`, `tags`, `asnsDetails` — which the diag's narrow filter
  (`locat|countr|asn`) did not capture; and an AS-type anomaly has
  `locationDetails: null` with the country under `asnDetails.location`
  (`{asn:"8452", name:"TE-AS", location:{code:"EG", name:"Egypt"}}`).
  `countriesOf` is now a WALK over location-shaped keys only
  (`LOCATION_KEYS`: locations / locationsDetails / origins /
  originsDetails / entities / geoIds / regions — never names,
  descriptions or ASN lists), depth-bounded, reading a string code, a
  `{code|alpha2|iso2, name}` object, arrays of either, and an ISO 3166-2
  geo id (`UA-30` → UA). **A network's registration country is a
  PLACEMENT, not a location**: `asnCountriesOf` reads
  `asnsDetails[].location{s}` only when the annotation named no place,
  `RadarOutage.countriesVia` = `named` | `asn` | null, and
  `radarReadsFor` appends "placed by the network's registration — the
  annotation names no country" to the why (the country room and the
  alert `sub` both render it; a NETWORK outage is never nationwide, so a
  placement cannot raise an alert). `RadarAnomaly.countryVia` =
  `location` | `asn` | null likewise; an ASN-placed anomaly is LISTED on
  the country's read ("verified network anomaly (AS8452) · … · placed by
  the network's registration") but NEVER colours — one ISP is not the
  country's traffic; only a LOCATION anomaly earns amber. The diag's raw
  filter is wide now (`locat|countr|asn|entit|origin|geo|region`, 800
  chars) and the sample lines use ASCII `|` separators — a paste through
  a Latin-1 pipe had turned `·` into `Â·`.
  **Ninth Radar diag (2026-10-27): the location shape, VERBATIM.** A
  regional outage row reads `locations: []`, `locationsDetails: []`,
  `geoIds: ["694422","703883"]` (GeoNames ids — numbers, NOT ISO 3166-2;
  they yield nothing) and **`entities: [{ entityType: "GEOLOCATION",
  entityValue: "694422", entityName: "Sevastopol City, Ukraine",
  entityLocation: "UA" }, …]`** — the walk had reached the array and
  looked for `code`. Now a GEOLOCATION-class entity (`GEO_ENTITY_RX`)
  names the country from `entityLocation` with the name after the last
  comma of `entityName` (a comma-less name IS the country), and the
  subnational names are kept as **`RadarOutage.places`** ("Sevastopol
  City", "Crimea" — the country suffix stripped, the country itself never
  a place, ≤5), rendered in the why ("regional outage · military action
  · Sevastopol City, Crimea · since …"). An ASN-class entity's
  `entityLocation` is a placement and feeds `asnCountriesOf` only. The
  AS-anomaly placement was confirmed on the same diag (EG / VE / HT / IQ
  by ASN, CG by location). Pinned verbatim in `tests/radarSignals.test.ts`.
  **BGP routing + NetFlows traffic (2026-10-27, "build the BGP hijack and
  netflows timeseries you said weren't built")** — the two Radar endpoints
  the first pass left out, on the same token, the same `fetchJson`, the same
  15-min cache discipline. Both contracts are pinned from the published
  reference and UNVERIFIED from the sandbox; each diag row carries
  **`rawFirst`** (the first raw row, whole, ≤1,200 chars) so one paste of
  `/api/spectrum?diag=radar` corrects a renamed field — the outages lesson
  made a rule. `&cc=IR` picks the NetFlows probe country (default UA).
  - **Second ETAD diag (2026-11-25)**: profile 96 h × 9 levels with every
    outlook column filled; PIREP 204 again (none abroad, as the read says);
    three icing groups decoded and placed (621006 base 13–01Z, 620202 BECMG
    06–10Z, 620102 BECMG 10–19Z), no 5-group, no WS group. **The period rule
    stands**: an icing / turbulence group belongs to the prevailing period it
    is written in and ends at the next FM / BECMG that does not repeat it —
    AFMAN 15-124: "omit when no icing is forecast", and a BECMG repeats a
    changed element whole; this TAF agrees (the BKN100 deck carrying 621006 is
    gone in BECMG 2601/2602). The Navy's explicit "none" groups (600000 /
    500000) decode as trace / none, which no read ever lists.
  - **`lib/radarBgp.ts` (PURE, tested in `tests/radarBgp.test.ts`)**:
    `parseBgpHijacks` (`result.events[]` of `/radar/bgp/hijacks/events` —
    `confidence_score` banded by Cloudflare's own ranges `bandOf`: 8–10
    high · 5–7 mid · 1–4 low; `hijacker_asn` / `hijacker_country`;
    `victim_asns` / `victim_countries`; `prefixes`; `min/max_hijack_ts`;
    `on_going_count` > 0 = ongoing; `is_stale`; `tags[].name`; snake_case
    with camelCase fallbacks), `parseBgpLeaks` (`/radar/bgp/leaks/events` —
    `leak_asn`, `countries`, counts, `min/max_ts`, `finished`), both with
    `result.asn_info[]` → `{asn, country, org}` (merged by the server into
    one table — a test that passed only the hijacks' table missed Lumen).
    **The level is earned by confidence AND recency** (`hijackLevel`): a
    HIGH-confidence hijack of a tracked country's prefixes, ongoing or seen
    inside `BGP_RECENT_HOURS` = 24 → red; mid → amber; older → note; LOW
    never colours even when ongoing. `leakLevel`: a leak touching the
    country, ongoing or ≤24 h → amber. `bgpReadsFor(hijacks, leaks,
    asnInfo, iso2[], now)`: the VICTIM read earns the level; a country
    that appears only as the HIJACKER is listed (`hijackerIn`, "origin,
    not victim") and never levels — the read is "against", never "by";
    absent means nothing and the caller decides green vs UNKNOWN.
    `BGP_LEVEL_ORDINAL` 3/2/1 for the `bgp:<iso2>` series (peak).
  - **`lib/radarNetflows.ts` (PURE, tested in `tests/radarNetflows.test.ts`)**:
    `parseNetflows` (`result.serie_0.{timestamps[], values[]}` as strings,
    a named series when `serie_0` is absent, `meta.normalization /
    aggInterval / lastUpdated`; pairs with a junk stamp, a NaN or a value
    < −100 are dropped). **The request asks `normalization=
    PERCENTAGE_CHANGE`**: every value is a percentage against ONE reference
    constant, so v = c·(1+p/100) and a ratio of two samples cancels c.
    `MIN0_MAX` would NOT do — it subtracts the window's minimum (the nightly
    trough) and turns a modest daytime dip into a near-zero ratio (tested:
    a series ending at the 03Z trough reads 100%, not a drop). `trafficRead`
    is **hour-matched**: median of the last `RECENT_HOURS` = 6 samples over
    the median of the SAME hours on the prior days (≤14) — Monday 0300 vs
    0300, never vs the daily mean; median everywhere. `TRAFFIC_DOWN` ≤ 0.6
    → `down`, `TRAFFIC_COLLAPSED` ≤ 0.25 → `collapsed`; fewer than
    `MIN_BASELINE_DAYS` = 3 matched days for every recent hour →
    `learning` (a tally, never a ratio); a last sample older than
    `STALE_HOURS` = 4 → `unknown` "series stale"; no series → `unknown`.
    **A drop never re-levels an annotation** — it is a second KIND of
    evidence beside it. If the first diag's `last values as %change` look
    like 0..1 fractions the API ignored the normalization — switch the
    read to the ratio of raw values, never to MIN0_MAX.
  - **Server (`lib/cloudflareRadar.ts`)**: `getRadarBgp()` (two requests —
    `RADAR_HIJACKS_URL` with `minConfidence=5&per_page=100&sortBy=TIME&
    sortOrder=DESC`, `RADAR_LEAKS_URL` — 15-min cache, in-flight deduped,
    a dead endpoint keeps the last body's rows) → `RadarBgpBody {configured,
    live, hijacks, leaks, asnInfo, reason}`; `getRadarTraffic(iso2[])` —
    ONE request per country (`netflowsUrl`, `dateRange=7d&aggInterval=1h`),
    per-country 15-min cache, parallel, 10 s each, capped at
    `TRAFFIC_MAX_COUNTRIES` = 16 per pass (`skipped` names the rest; well
    inside the 1,200 / 5 min limit) → `RadarTrafficBody {reads: Record<iso2,
    TrafficRead | null>, failed, skipped, live = every asked country
    answered}`; `trackedRadarCodes(prefs)` = ISO2 → name from the same two
    lists the alerts pass reads (`countriesOfInterest` + `forceLocations`
    countries; no ISO code → left out). `resetRadarBgpCache` /
    `resetRadarTrafficCache`.
  - **Consumers**: `lib/alerts.ts` — `bgp:<iso2>` (peak, level ordinal, 0
    when the feed answered and named nothing) and an AMBER alert
    `bgp-<country>` for a RED read only (a routing event, never red at the
    alert level); `nflow:<iso2>` (LAST, ratio ×100 — written only from a
    read that produced a ratio; learning / stale / dead write nothing) and
    an amber alert `traffic-cf-<country>` for a COLLAPSED read. Both keys
    registered in `sensorKeys.ts`. **USCYBERCOM** (`functionalCommands.ts`,
    `FcInput.routing: FcRouting` + `FcInput.traffic: FcTraffic`, gathered
    in `commandsAssemble` beside the outage sources): a fifth cell
    **Routing** (red / amber from the reads, green ONLY when the feed
    answered — "over N countries watched" — UNKNOWN when absent, not
    configured or dead; the lead country's room is the door), and the
    **Outages** cell takes NetFlows as corroboration — a COLLAPSED read in a
    tracked country with no outage alert turns it AMBER ("raw evidence, no
    annotation or IODA alert yet"), `down` reads and "normal in N" are
    detail lines, an outage alert stays RED with the collapse beside it.
    **Country room** `CountryDigital.radar.bgp` (`level` null = nothing;
    the room line says victim / origin / leak counts) and `.traffic` (the
    read; not live → UNKNOWN) → two more rows on the "⌁ Digital &
    spectrum" card (sources "Cloudflare Radar BGP" / "Cloudflare NetFlows").
  - **First production diag of the two (2026-10-27, same day)** — BGP:
    both endpoints 200, 100 events each, the contract as pinned
    (`confidence_score`, `hijacker_country`, `victim_countries`,
    `on_going_count`, `leak_asn`, `countries`, `prefix_count`…). Two
    things the page itself taught: (1) **most hijacks are DOMESTIC** — a
    US network announcing a US prefix (AS22773 → AS11404), an Indian one
    an Indian — misconfiguration or a customer dispute, not routing
    pressure on the country; and **leaks run at ~100 per few hours**,
    nearly all a prefix or two. As first written a tracked United States
    would have read RED every day — the Christmas tree. Now
    `isDomesticHijack(h, victimCountry)` (hijacker registered in the
    victim's own country) is a NOTE whatever the confidence ("domestic —
    likely misconfiguration"), cross-border or hijacker-unknown earns
    the level, and `hijackLevel(h, now, victimCountry)` takes the
    country; a leak earns amber only when recent AND ≥
    `LEAK_SIGNIFICANT_PREFIXES` = 100 prefixes (the class that reroutes a
    country), else "small leak, not a level". (2) The page is the newest
    100 events, which at this rate is a few hours — the diag's last
    sample line says "page covers back to <time>"; the 7-d window is
    wider than the page and the read does not pretend otherwise. If a
    tracked country still runs red daily after this, the next rule is
    the I&W one — a per-country count series against its own trailing
    normal — not a higher confidence bar. `rawFirst` took `asn_info[0]`
    (first array in key order) — it now prefers `events` / `annotations`
    / `trafficAnomalies`. **NetFlows refused `PERCENTAGE_CHANGE`**: HTTP
    400 code 2001 "validation error: normalization is PERCENTAGE_CHANGE.
    Must have 1 comparison series to compare against" — it compares TWO
    series, it is not a reference-constant normalization, and the
    reasoning in the first note was wrong. The fetcher now NEGOTIATES
    (`fetchNetflows`, `NETFLOWS_NORMALIZATIONS` = RAW_VALUES → MIN0_MAX,
    the next tried only on a QUERY-class refusal, the working index
    remembered per process) and `trafficRead` branches on
    `series.normalization`: RAW_VALUES → the ratio read as designed;
    MIN0_MAX / MIN_MAX → **a drop in range units**, `median(matched) −
    median(recent)` where every value is (v − min)/(max − min) over the
    window — `NORM_DROP_DOWN` ≥ 0.35 of the week's whole range below the
    same hours → down, `NORM_DROP_COLLAPSED` ≥ 0.7 with the recent level
    at or under `NORM_FLOOR` 0.1 → collapsed; `ratio` is null and the why
    says "range units not a ratio" (tested: a 20 % daytime dip, which a
    normalized RATIO would read as 60 %, stays normal; the 03Z trough
    stays normal). The classifier also learned the validator's words
    (`validation` / `must have` / `normalization` / `series` → `query`)
    and a 400 WITH a body no longer reads "no error body". The diag's
    NetFlows row goes through the same negotiation and reports "asked X ·
    body says Y · last values: …" — read it: if RAW_VALUES is accepted
    the values are raw counts (large numbers) and the ratio read is live;
    if MIN0_MAX, the values sit in 0..1 and the drop read is live.
  - **Second production diag of the two (2026-10-27): both VERIFIED, two
    contract facts pinned, one order reversed.** The hijack and leak rows
    arrived verbatim in `rawFirst` and matched the parser (`confidence_score`,
    `hijacker_country`, `victim_countries`, `on_going_count`, `is_stale`,
    `tags[{name, score}]`, `leak_asn`, `prefix_count`…); `countries` on a
    leak repeats a code per prefix (`["VN","VN","VN"]`) — `iso2List` dedupes.
    (1) **Every timestamp is ZONE-LESS** (`"2026-10-27T07:15:30.048"`), and
    JavaScript parses such a stamp as LOCAL time — on a process outside UTC
    every "recent" judgement (`BGP_RECENT_HOURS`, the stale guard) would
    shift by the offset. `parseUtc` in `radarNetflows.ts` (PURE, tested; one
    home, imported by `radarBgp.ts`) pins a date-time with no Z / offset to
    UTC and leaves a stamped or date-only value alone. (2) **NetFlows
    accepted `MIN0_MAX` and refused `RAW_VALUES`** (166 points, `aggInterval`
    ONE_HOUR, UA read normal): `NETFLOWS_NORMALIZATIONS` now leads with
    MIN0_MAX — the other order spent one refused request per country on
    every fresh process; RAW_VALUES stays as the fallback and the read still
    branches on what the BODY says. The diag's NetFlows line uses ASCII `|`
    separators like the others (the `Â·` paste artefact). Both sensors are
    verified end to end from production; the next change to either should
    start from a fresh diag, not from these notes. If a tracked country runs
    red daily on routing, the next rule is a per-country count series
    against its own trailing normal — not a higher confidence bar.
  No new npm dep (esbuild `0`).
  **Tenth Radar diag (2026-10-27) confirmed it**: both strike annotations
  read `UA` by name (the "Russian strikes on energy infrastructure" row is
  an outage IN Ukraine — the entity, not the actor, places it), the
  network rows read `US` / `FR` / `RU (placed by ASN)`, the anomalies
  `EG` / `VE` / `HT` / `IQ (placed by ASN)` and `CG` by location. Both
  sensors are verified end to end from production; the next change to
  either should start from a fresh diag, not from these notes.
No new npm dep (esbuild `0`).

### I&W sensor hardening — GPSJam coverage, the OpenSky fallback, the ACLED embargo (2026-10-26, "add the GPS hardening and OpenSky fallback")
Three fixes to sensors the boards already ran, each closing a way a dead
or half-dead feed could read as calm:
- **GPSJam coverage is the denominator** (`lib/gpsjam.ts`
  `parseGpsCsvFull` → `{ elevated, reported }`; `getGpsInterference()`
  carries `reported`, the h3 ids of EVERY cell that reported at all).
  GPSJam is crowd-sourced ADS-B receivers, so "no elevated cells over the
  AOI" could mean no jamming OR no receivers. `spectrumSensors` counts the
  reporting cells inside the bbox as `pntCoverage`, records it as
  **`pntcov:<problemId>`** (peak), and the ladder (`pntState`,
  `PntInputs.coverage`) applies two rules, tested in
  `tests/cyberSpace.test.ts`: **zero reporting cells → the density half is
  UNOBSERVED** (with no NOTAM door open the indicator is UNKNOWN; with one
  the read says "no ADS-B coverage over the AOI — the density half is
  UNKNOWN"); **coverage below `PNT_COVERAGE_COLLAPSE` = 0.5 × the AOI's
  own normal** (after `PNT_LEARNING_SAMPLES` = 7 observed days) caps the
  read at watching, halves its confidence and says "a quiet map may be a
  blind map". **The `pnt:` and `pntcov:` series are keyed on the GPSJam
  file's OWN date** (`magnitudes.pntDate` — GPSJam publishes the prior
  day), not on the day the board ran. **RAIM is wired**: the hubs' DAIP
  LOCATION NOTAMs (`getNotams(hubIcaos)`, ≤6, 12 s) count `gps_raim`
  entries into `raimNotams` — the ladder's third leg, which had always
  been passed `0`.
- **OpenSky is the ADS-B FALLBACK, rationed and capped** (`lib/
  openskySignals.ts` PURE, tested in `tests/openskySignals.test.ts`;
  `lib/opensky.ts` server). When the keyless community mil mirrors
  (airplanes.live / adsb.lol) are both down, `gatherObservations` asks
  OpenSky's anonymous `states/all` for the AOI bbox. A state vector carries
  NO aircraft type, so an aircraft is "military" only by the US ICAO block
  (AE/AF) or a known mil / mobility callsign prefix (`isMilitaryAircraft`
  — now ONE home, shared with `/api/osint/aircraft`), and a fighter counts
  like a C-17. Therefore: the count is judged against the fallback's OWN
  baseline (**`osky:<problemId>`**, peak; `mobility_count` stays NULL that
  day so the community-ADS-B baseline is never polluted), confidence is
  0.35, the state is **capped at watching** on every quadrant, and the
  provenance / health note say "OpenSky FALLBACK … type unknown".
  `DivergenceState.source` = `adsb | opensky`. Rationing: OpenSky's
  anonymous tier is 400 credits/day, a bbox query costs 1–4 by area
  (`bboxCredits`, OpenSky's own table); `OPENSKY_DAILY_BUDGET` = 150 per
  UTC day in-process, 10-min cache per bbox, over budget / 429 → the
  sensor reads dead with the reason. Not built: OpenSky as live
  corroboration while the mirrors answer (the budget would not carry it
  across every board poll); OAuth2 credentials for the registered tier.
- **The ACLED embargo, said out loud.** ACLED's free / basic tier returns
  `data_query_restrictions.date_recency = "12 Months old"` on every read:
  the account cannot see events newer than a year, so the 14-day window
  the app asks for is EMPTY BY CONSTRUCTION — not because the AOI is
  quiet. `lib/acled.ts` now remembers that echo (`acledStatus()` →
  `{ configured, count, restriction, lastReadAt }`, no network), the
  chokepoint body carries `acled { configured, count, restriction }`, and
  the ChokepointBoard header shows an amber **"ACLED embargoed"** chip when
  the account is configured, the read returned 0 and a restriction was
  echoed. The Crisis map's ACLED layer, the country room's incidents and
  the chokepoint events keep working on UCDP / ReliefWeb / UKMTO meanwhile;
  the only remedy is recent-data access from ACLED (a research / partner
  tier), which the diag's `restriction` field already named.
No new npm dep (esbuild `0`).

### Own sources as I&W and posture signals: captured kinetic events, lift chatter (2026-10-27, "stuck at my current tier — can we use the other sources we collect to fill the gaps… tanker and mobility aircraft movements on X are helpful in my feedback loop")
Two gaps closed with sources the app already stores — no new fetch, no
model call, no new npm dep (esbuild `0`). Both carry the own-source
discipline: a capture or a post is the user's OWN source, so chatter-only
or capture-only **caps at watching**, exactly the single-X-post ceiling.
- **Captured kinetic events (`lib/kineticEvents.ts`, PURE, tested in
  `tests/kineticEvents.test.ts`)** — the ACLED-embargo fill. The browser-
  captured LiveUAMap events (`captured_events`) were a feed row and a
  country-room headline, never a POINT. Now: extension **1.2.3**
  (`liveuamap.js`) reads the entry's `data-lat` / `data-lng` (several
  spellings tried; the markup is UNVERIFIED from the sandbox — if every
  event still arrives unplaced, the attribute names are elsewhere in the
  DOM and the saved HTML is needed); `parseEventsCapture` → `coordsOf`
  (finite, in range, never the 0/0 placeholder); `captured_events.lat /
  lon` (additive, COALESCE on upsert so a later capture without a position
  never erases one). `readKinetic(title)` files an ACT by phrase — strike ›
  incoming (sirens / interceptions / launches) › explosion › shelling ›
  clash › drone — through the SHARED `gradeModality` (a threat, an
  analysis piece or a reversal earns nothing). **Placement is said, never
  guessed**: `placeEvent` = reported coordinates › the centroid of the
  country the title names (`countryInTitle`: catalogue names + demonyms /
  capitals / the cities the pages use, longest form wins) › the single
  country of the region page (`REGION_COUNTRIES`; `isis` and
  `israelpalestine` cover several, so an event there with no country in
  the title stays UNPLACED and is dropped). Consumers: the chokepoint reads
  join **reported positions only** (`kineticGeoEvents({reportedOnly})`,
  source "LiveUAMap", `sources.captured`) — a country centroid is hundreds
  of km from any strait; the country room lists `src: "capture"` incidents
  (both placements, the row says "placed at X centroid — no position in
  the capture"); `/api/osint/conflict` merges reported points as
  `src: "liveuamap"` so the Conflict layer draws this week's strikes
  (popup says "your browser capture — single source, unverified"); the I&W
  **conflict-intensity indicator** reads them through
  `warningRules.conflictWithCaptures` (PURE, tested): a live feed at or
  above watching keeps its state (+0.05 confidence at
  `CAPTURE_CORROBORATE_AT` 5); a live DORMANT feed lifts to WATCHING at
  `CAPTURE_WATCH_AT` 5 captured acts in the AOI (bbox for a reported
  position, country list for a placement) and never higher; a DEAD feed
  with ≥5 captures earns watching at 0.35 and the note names the outage;
  below the floor the indicator stays unobserved.
- **Lift chatter (`lib/mobilityChatter.ts`, PURE, tested in
  `tests/mobilityChatter.test.ts`)** — tanker / airlift movement the
  plane-spotting community reports, read from the own-source pool (X
  captures, reader-captured articles; the wires never write "6x KC-135
  out of Mildenhall heading east"). AIRFRAME gate (`KC-135/46/10/130`,
  `C-17/5/130`, `REACH` callsigns, `A400M` / `Voyager` / `MRTT` as ally,
  `Il-76/78` / `Y-20` as Russia / China; the generic "tanker" counts only
  beside an aviation word and never beside a maritime one — a seized oil
  tanker is not a KC-135) + a MOVEMENT phrase. **The AOR is the
  destination**: a named base (the AMC hubs by short name + ICAO, plus
  the fields spotters name — Al Dhafra, PSAB, Azraq, Akrotiri, Souda,
  Kadena, Guam…) after a destination cue; a base after `from / out of /
  departed` is the ORIGIN and places nothing ("heading east" out of
  Mildenhall is not a guess at the Gulf → UNKNOWN); else a region phrase;
  else a country with the mover's own name stripped ("Russian airlift
  into Syria" is CENTCOM). Direction toward / **away** (a return-home
  phrase; placed by the command it leaves) / unclear. A COUNT only when
  stated ("6x", "half a dozen", never the 17 of a C-17). `clusterChatter`
  = one cluster per (command, side, direction); **distinct handles
  corroborate**, one post is a lead. Where it lands: (1) **posture moves**
  gain kind **`lift`** (`chatterToMoves` — placed, not returning; merged
  into the server sweep's rows; `MOVE_LABEL` "lift reported", falsifier
  "ADS-B shows no lift above normal within 72 h or the aircraft are
  reported returning"), and the sweep now also runs the posture grammar
  over X + captured articles (newsletters stay client-side — the merge
  would double count); (2) the **demand horizon** takes `lift` at base 10
  (reporting, under `MOVE_CAP`); (3) the **I&W mobility divergence
  indicator** reads `chatterSurge` (toward the board's command, U.S.
  side, last `CHATTER_SENSOR_HOURS` 72) through
  `warningRules.mobilityWithChatter` (PURE, tested): ADS-B HIGH → +0.1
  confidence, state kept; ADS-B live but not high → ≥2 handles lift a
  DORMANT read to watching (never higher; "reported, not observed"), an
  active early-warning read keeps its state with the note that lift is
  reported en route, one handle is a note; every ADS-B instrument dead →
  watching at 0.35, "reported only" (`sensorId: "chatter"`); the
  OpenSky fallback stays capped at watching / 0.45. `DivergenceState.
  chatter` carries the surge; (4) the **`chatter:<AOR>`** series (peak,
  distinct handles toward the command, 72 h; written by the sweep only
  when there is chatter) so `precedes` can later say whether chatter
  leads the ADS-B surge; (5) **Glance** posture-moves panel: a "✈ Lift
  chatter — your sources" block (`chatterLine`, ≤3 clusters, lead /
  corroborated, the lead post on hover) with the sentence "reported, not
  observed". `gatherUserSourceNews` returns `all` beside the mention-
  gated `items` — a spotter post names a base, not the AOI's terms.
- **Your tracked fields join the place list (2026-10-27, "how does it know
  which bases I care about" — it did not: the grammar was catalogue-bound,
  the AMC hubs plus a hand list, and never read the tracking registry).**
  `OwnPlace {icao, label, aor, own: hub|spoke|null, star}`; `lib/ownPlaces.ts`
  (server, 3-min cache, a failed read → `[]` so the sweep never stops;
  deliberately does NOT import `lib/trackingOps`, which imports `lib/sitrep`,
  so the SITREP assembler can read chatter without a cycle) folds the PURE
  `buildRegistry` into that list; `placesWithOwn(own)` (PURE, tested) puts
  the own fields FIRST, matched by ICAO and by the short label
  (`shortName`: "Muwaffaq Salti AB, Jordan" → "Muwaffaq Salti"), and
  REPLACES a catalogue entry with the same name or ICAO so an AMC hub you
  also track keeps `mine`; the hand list now carries its ICAO (read from
  its forms) so the replacement works both ways. `readChatter(items, now,
  { ownPlaces })`; every post carries `icao` + `mine`, every cluster `icaos`
  + `mine`, and clusters sort mine › corroborated › reports (the Global
  Reach "mine" rule). A return wave FROM your field carries that field's
  ICAO (its SITREP row sees the departure). The posture-moves sweep and the
  I&W mobility sensor both pass the list (4-s bound). **The per-field
  join**: `chatterForIcao(posts, icao, now)` → `FieldChatter` (reports,
  handles, corroborated, tankers / airlift, stated count, inbound vs
  departing, the lead post) and `fieldChatterLine` ("2 reports from 2
  handles naming OJAQ · tankers 2 · up to 3 stated · 1 inbound · 1
  departing · newest 1h ago"); `PostureMovesBody.fieldChatter` keyed by
  ICAO for every own field; `SitrepPayload.ops.liftChatter` is read from
  `getPostureMoves(3_000)` (null when the sweep is cold — never "no
  chatter") and the SITREP Ops card shows a **Chatter** row under the
  ADS-B Lift row (source "your sources", amber when corroborated, "reported,
  not observed"); the Glance chatter lines carry a violet `mine` chip. A
  field the registry cannot place (command UNKNOWN) still matches and the
  post reads UNKNOWN rather than falling through to a region guess.
- **The tuning read (2026-10-28, "yes" to "a check page for the lift
  chatter")**: `GET /api/posture-moves?diag=chatter` (owner-only) →
  `diagnoseChatter()` → `explainChatter(items, now, {ownPlaces})` (PURE,
  tested) over the SAME own-source pool and place list the sweep reads;
  never touches the cache or a series. It returns `lines` (eight summary
  lines to paste), the window (items / in the 14-day window / by source
  kind), matches by command and airframe with ≤10 examples each carrying
  a `note` ("KC-135 ×6 · Mildenhall → Al Udeid · CENTCOM · toward ·
  "landing""), the NEAR MISSES (a type named with no movement phrase; a
  generic "tanker" / "airlifter" refused by the context gate; a match
  with no place → UNKNOWN), the known places named with their
  dest / origin / bare counts, **unknown place phrases** (a capitalised
  phrase or ICAO after a cue that matches no place, region or country —
  the list of fields to add), **designators the grammar does not carry**
  (E-3, RC-135V, P-8 … in every item — the list of types to decide on),
  and the top handles with items vs matched. `readChatter` now runs
  through `readOne`, which also says WHY an item was not chatter.
  **Spotter route notation** fixed on the way: "KDOV → OKAS",
  "ETAR -> OTBH" and an ICAO-dash-ICAO "KDOV-OKAS" read the field BEFORE
  the arrow as the origin (`placeHits`, `ARROW_AFTER` / `ARROW_BEFORE` /
  `ICAO_DASH_*`); before, the first bare ICAO — the origin — became the
  destination and a Dover → Ali Al Salem C-17 read as NORTHCOM. A hyphen in
  prose is not a route (the dash rule needs two ICAO-shaped tokens). Next:
  one paste of the diag → add the unknown fields to the place list and
  decide the designators.
- **First production read of the sweep (2026-10-28, the plain
  `/api/posture-moves` body, 412 own items, 9 own fields): ZERO chatter.**
  The lists feeding the pool are OSINT news handles (HormuzReport,
  PolymarketIntel, EuromaidanPR, casusbellii, EndGameWW3), not plane
  spotters, so lift chatter may be genuinely absent — `?diag=chatter`
  says which (near misses vs nothing named). The same body showed three
  posture-move bugs, fixed: (1) **`aorFromName` matched a token anywhere
  in a word** — "Jerusalem" contains "usa", so a post stripped of
  "Israel" read NORTHCOM; tokens now must START a word (demonyms still
  match: Iranian → iran; "woman" no longer finds Oman). Global — every
  caller of `aorFromName` gets it; tested in `tests/aor.test.ts`.
  (2) **`resolveActor` returned the spans of EVERY actor**, so the AOR
  pass stripped the destination when it was itself an actor ("US deploys
  Patriot system in Israel" lost Israel); only the mover's spans are
  stripped now. (3) **A homecoming read as a deployment** ("USS McFaul
  Returns to Norfolk After 332 Day Deployment" → CENTCOM deploy):
  `HOMECOMING` (returns home / homecoming / returns … after|from …
  deployment) is read first and filed as `withdraw`. **An actor named
  only inside an event title is not the mover (fixed 2026-10-29)**:
  `eventNameSpans` (exported, tested) finds a capitalised run — hyphen-
  joined parts allowed, at most two more words — ending on an event noun
  (Summit / Forum / Talks / Dialogue / Conference / Treaty / Pact / Cup /
  Games …) and masks it from BOTH passes: an alias inside it is never an
  actor ("Africa-France Summit" no longer credits France) and it never
  places the move (the summit's own "Africa" cannot make it AFRICOM; the
  AOR fallback reads the text with events stripped, never the event's
  country). Bounded so a Title-Case headline ("US Deploys Troops To
  Poland Ahead Of NATO Summit") masks "Ahead Of NATO Summit", never the
  mover. Lower-case event names are not recognised (rare in headlines).
- **The tuning read, run (2026-10-28, 403 own items in the window, 400 X
  posts from 20 handles): 0 chatter, 1 near miss, 0 unknown places.**
  The grammar is not what is missing — the POOL is: the lists are news
  and conflict aggregators (FaytuksNetwork, WSJ, visegrad24,
  RapidResponse47, WarMonitor, casusbellii, EuromaidanPR…), and the only
  designators named are fighters / missiles / SAMs (Su-35, S-400, F-16,
  B-52, AGM-183A, PAC-3) — none is lift and none should join the airframe
  list. Lift chatter needs a spotter list in the X capture targets. The
  one near miss was a FALSE match the read caught: the `REACH` callsign
  pattern was case-insensitive, so "reach 61 seats" (an Israeli coalition
  post) read as callsign REACH 61 and only the missing movement phrase
  kept it out. The pattern is capitals-only now (tested).
- **The first spotter post (2026-10-29, after a spotter handle joined the
  lists): 1 match** — @ArmchairAdml, "KC-135/KC-46 ×3 · Yokota → ? ·
  INDOPACOM · toward · departed" — with "Eielson Air Force" and "Alaska" as
  UNKNOWN places: the field the tankers named was missing, so the post had
  no destination and most likely took its command from a bare region word
  ("Pacific"). Fixed: Eielson (PAEI) and the U.S. tanker bases spotters name
  (Fairchild, McConnell, Pease, Seymour Johnson, Grand Forks) plus Brize
  Norton / Istres / Eindhoven join the place list; "alaska" is a NORTHCOM
  token in `lib/aor.ts` and a NORTHCOM region phrase in the grammar (Alaska
  is NORTHCOM under the UCP); J-n (Joint Staff directorates), H-1B and MS-13
  are not designators. The diag's examples now carry 500 characters
  (unknown-place / designator examples 300) so a whole spotter post can be
  read — the INDOPACOM placement of that post is not verified until the
  next diag shows its full text. One handle is a lead, never corroboration.
- **The full post (diag #3, same day)**: "3x KC-46s departed Yokota Air
  Base in Japan to refuel TITAN 29 [the E-4B carrying the SecDef] …
  another refuelling point, likely from Eielson … once back in the U.S."
  — VIP tanker support for a homeward E-4B, not a lift wave. It now read
  NORTHCOM, and the airframes read KC-135/KC-46 although the post names
  only KC-46: both came from the QUOTED post, which the grammar reads
  (`hay` = title + summary) but the example did not show. Two fixes:
  (1) **an origin's country never places a post** — `ORIGIN_CLAUSE`
  strips every "from / out of / departed / leaving … <Place> [Air Base]
  [in <Country> | , <Country>]" before the country fallback in
  `resolveChatterAor` (locally the main text read INDOPACOM by "Japan",
  the qualifier of the origin); with no destination the post is now
  UNKNOWN / unclear, which is what it says. (2) **The diag shows the quote
  separately** — `ChatterExample.quoted` (400 chars) beside `text` (the
  post itself, 500). If the quote says "to Alaska", NORTHCOM by the
  destination rule is right; the next diag shows which.
- **Lift chatter is AMERICAN airlift only (2026-10-29, "just American
  airlift for now")**. `LIFT_SIDES` = `["us"]`: `readChatter` drops a post
  whose lead airframe is allied (A400M, Voyager / MRTT) or adversary
  (Il-76/78, Y-20), so the clusters, `lift` posture moves, the demand
  driver, the I&W mobility rule, the SITREP Chatter row and the
  `chatter:` series all read U.S. lift only. The grammar still READS the
  other sides — `readChatter(items, now, { sides })` returns them, and the
  diag reports them as `foreign` ("other sides — read, not counted as
  lift") with examples. Watched countries' own mobility moves are wanted
  on a surface of their own (the operator: "maybe in a different spot").
- **…built as a different CATEGORY the same day ("or a different
  category · and American tankers should be included")**. U.S. tankers
  (KC-135 / KC-46 / KC-10 / KC-130 and the context-gated generic "tanker")
  always were U.S. lift; the Glance label now says so ("U.S. lift chatter —
  tankers & airlift"). `FOREIGN_SIDES` = `["adversary", "ally"]`;
  `PostureMovesBody.foreignChatter` = `clusterChatter(readChatter(own, now,
  { ownPlaces, sides: FOREIGN_SIDES }))` from the same pool, rendered on
  Glance's Posture moves panel as its own block "Watched-country mobility —
  your sources" (actor chip red for an adversary; "their moves, not U.S.
  lift"). It feeds NOTHING else — no `lift` move, no demand driver, no I&W
  rule, no SITREP row, no series; the diag counts it as its own category.

- **The 2026-11-01 diag (1,385 items in the window — the fair X retention
  working): 5 matches, 4 of them misreads**, each a rule now. (1) **The
  movement phrase must sit within `MOVEMENT_NEAR_CHARS` 150 of a lift
  airframe** (`movementNear` over every airframe span; the earliest NEAR
  phrase wins): "F-16 FIGHTER JETS HAVE REPORTEDLY RETURNED TO SHEMYA … with
  tankers" read as a tanker move into NORTHCOM. A phrase that exists but is
  far from every lift token is the diag's new `farMovement` near miss.
  (2) **"back to" needs a place, home or base after it** — "stabilised back
  to the levels of September" (a fleet summary) read as lift into EUCOM.
  (3) **An exercise post is not lift** (`EXERCISE`, diag `exercise` bucket):
  KC-46s dragging a GLOBAL THUNDER B-52 read NORTHCOM by the bomber's
  "towards Alaska". (4) **AC-, EC- and WC-130 are not airlift** (gunship,
  EW, weather); HC-, MC-, LC-130 and the plain C-130 are; a KC-130 is no
  longer ALSO a C-130. Also: Minot (KMIB), Roosevelt Roads / NRR (TJNR,
  NORTHCOM — Puerto Rico is NORTHCOM under the UCP) and Prestwick (EGPK) join
  the place list; Il-76 / Il-78 accept variant suffixes (IL-76TD, Il-76MD-90A,
  Il-78M) so EMERCOM's SUM9621 reads in the watched-country category. The one
  honest match was @ArmchairAdml's VIP tanker support (KC-46s from Yokota for
  TITAN 29; the quoted "FIST 51-53 positioned to Alaska" places it NORTHCOM
  by the destination rule). Still one handle each — leads, not corroboration.
- **The 2026-11-04 diag (1,946 items): 2 matched, one still a misread.** The
  F-16-to-Shemya post passed the proximity rule because its tail read "with
  tankers airborne" — the generic token and a movement word side by side.
  New rule `COMBAT_TYPE`: when EVERY lift token is generic ("tanker",
  "airlifter") and a combat type (F-15/16/18/22/35, B-1/2/21/52, E-3/7,
  RC-135, Su-/MiG-/J-nn, "fighters", "bombers") is named BEFORE the first
  one, the post is a fighter / bomber move with support — skip `support`,
  the diag's new `nearMiss.support` bucket. A designated tanker (KC-46)
  named anywhere still counts. And PRESENCE joins the movement phrases —
  "spotted operating", "operating in / over / across / near / around / off",
  "on station", "orbiting" — because @HormuzReport's "five KC-46A … and one
  KC-135R have been spotted operating in the region" (the Gulf, CENTCOM) was
  a near miss; the 150-character proximity rule still binds them to a lift
  airframe. The same diag's top 20 handles matched nothing — the pool is
  still news aggregators; a spotter list is what lift chatter needs.
- **The redeployed 2026-11-04 diag (1,946 items, 2 matched): the new rules
  held** — the F-16-to-Shemya post sat in `support`, the GLOBAL THUNDER and
  fleet-census posts in `exercise`, @HormuzReport placed CENTCOM by
  "spotted operating". Three fixes from it: (1) **an unmistakable aviation
  phrase outranks a maritime PLACE word** — @visionergeo's "US AIR FORCE
  TANKER ACTIVITY OVER THE STRAIT OF HORMUZ … aerial refueling aircraft …
  operating over" was refused because "strait" is in `MARITIME_CONTEXT`.
  `STRONG_AVIATION` (Air Force / USAF … tanker, refuelling aircraft, aerial
  refuelling, tanker aircraft, a KC designator) lifts the maritime refusal
  unless a VESSEL word is present (`VESSEL_CONTEXT`: oil / product /
  chemical tanker, LPG, vessel, ship, hull, bulk carrier, ghost fleet…), and
  "refuel(l)ing aircraft" / "aerial refuellers" are generic-tanker tokens so
  the 150-char proximity rule can bind "operating over" to them. The two
  posts now CORROBORATE CENTCOM (two handles). A tanker struck in the strait
  by aircraft still refuses (tested). (2) **Counts add across designated
  types** (`statedCount`): "five KC-46A … and one KC-135R" is six (read
  five); per type the largest stated count, the generic "tanker" only when
  no designated type has a number. (3) The diag's unknown-place phrases stop
  at sentence punctuation and read any script ("Bamako-Sénou", not
  "Benghazi. It" / "Bamako-S"); "Initial" / "local" are stopwords.
- **The diag after the GPS-NOTAM redeploy (2026-11-04, 1,946 items): 3
  matched, all three honest** — @visionergeo + @HormuzReport corroborate
  CENTCOM (the strong-aviation fix held), @ArmchairAdml's VIP tanker
  support reads NORTHCOM. From it: (1) PRESENCE gains "active over / in /
  across / near / around / off / above" — @no_itsmyturn's "USAF refueling
  aircraft active over the Strait of Hormuz" was a no-movement near miss
  and is now the third CENTCOM handle ("active last week" still is not
  movement); (2) Qeshm / Bandar Abbas join the CENTCOM region phrases and
  Bamako / Niamey / Benghazi / Benina / Tripoli / Ouagadougou the AFRICOM
  ones (the EMERCOM Il-76 shuttle, watched-country category); (3) the
  diag's unknown places drop a cue whose next 30 characters hold a region
  phrase ("over the Strait of Hormuz" listed "Strait"), flight levels
  (FL320) and designator fronts ("for Emergency Situations IL-76TD"); (4)
  **`liftHandles`** + a line "handles naming lift airframes (posts ·
  matched)" — the top-20-by-volume list is all news aggregators, so a
  low-volume spotter never showed; this lists every handle whose posts named
  a lift airframe, matched first. The unknown designators were all fighters,
  bombers, drones and missiles — none added.

### Capture extension 1.2.4 — read against the saved sources (2026-10-27, "attached are the html files of common sources I use the browser extension for — let's ensure we are getting the maximum value")
Five saved view-source pages (Foreign Policy, The Economist's world in
brief, the MOFCOM bulletin, UKMTO recent-incidents, an X list) checked
against each collector. What each one taught, and the fix:
- **MOFCOM bulletin (`bgt.mofcom.gov.cn/wg/`)**: the list is RENDERED BY
  SCRIPT — the static page has an empty `.listCon` and a loader
  (`AuthorizedRead/unitbuild.js` → the CMS's `jpaas-publish-server`
  "信息列表" unit); and the page's own sidebar ("关于我们": 办公厅职能,
  内设机构) carries `/gywm/art/2026/art_….html` links that MATCH the
  notice permalink shape. Two bugs at once: those sidebar rows were
  captured as notices, and because they filled the store immediately the
  "wait while empty" loop returned before the real list rendered.
  `mofcom.js` now skips links inside aside / nav / header / footer /
  breadcrumbs and any `/gywm/` path, waits until a list region holds
  article links (up to the budget, 25 s max), then harvests and keeps
  scanning until the count is stable; the capture carries `diag
  {listRegions, listLinks}` for the run log.
- **UKMTO recent-incidents**: a Next.js / Sitecore app whose static HTML
  says "0 reports" with an EMPTY `ul[class*="IncidentList"]` — the
  incidents arrive by a client-side request, which is why the server
  fetch can only ever parse 0 and why a capture taken too early would
  too. `ukmto.js` now waits for list items (or a "N reports" count above
  0, after ≥12 s), scrolls the list panel, opens each collapsed item
  (clicking the first control inside it; a click that navigates is undone
  and stops the pass) so its detail joins the text, takes every list item
  as a block, and records the data requests the page made
  (`performance` resource entries filtered to api / json / incident /
  graphql / sitecore / layout / data / search, static assets excluded)
  as **`apiHints`**, sampling up to four same-origin JSON bodies (1,500
  chars) as `api[]`. The run log prints the hints ("↳ data request: …")
  — the NEXT run names the incident API, and a structured feed with
  positions beats parsing text. The server parser ignores the extra keys.
- **Articles** (`article.js`): Foreign Policy is a plain `<article>` with
  JSON-LD NewsArticle and NO `article:published_time` meta; the
  Economist's world in brief has NO `<article>` — `<main id="content">`
  with a dozen `<h2>` items, a DIGEST that, stored whole, gave the 2,000-
  char corroboration slice the first two items. Now JSON-LD (NewsArticle /
  Article, also inside `@graph`) is read FIRST for headline / date /
  author; `main` is preferred after `article`; chrome blocks (newsletter /
  subscribe / related / promo / paywall / share) are skipped; and a
  digest-shaped page (≥4 headed sections of ≥120 chars holding ≥ half the
  body) returns `sections[]`. Server: `parseArticleCapture` → `{article,
  sections}` with `splitSections` (PURE, tested): at `DIGEST_MIN_SECTIONS`
  3 or more substantial sections each becomes its own draft titled
  "<heading> — <page title>", dated and sourced like the page, id from the
  page URL + a stable heading anchor (a re-capture updates in place); the
  route stores the SECTIONS, never also the whole.
- **X list**: the saved source is the JS shell (nothing renders server-
  side), so the DOM selectors could not be checked from it; `collector.js`
  now also captures a QUOTED post (the second `tweetText` inside a
  `role=link` block, with its author / handle) — the lift chatter is
  often in the quoted part of a comment, and `xImport` already carried
  `quoted`.
- **Run log**: every target line carries the collector's own `diag` note
  and its `apiHints`; `options.js` renders them for a single target too.
- Not built: calling MOFCOM's `jpaas-publish-server` unit API for more
  pages (its request contract is unknown; the first list page is enough
  for a daily sweep) and fetching UKMTO's incident API server-side (the
  host refuses datacenter fetches; the hints are for the capture path).

### UKMTO's structured door — the SCCD API (2026-10-27, from the first 1.2.4 run log)
The run log named the page's data requests: **the incidents come from the
Royal Navy's SCCD** — `https://sccd.royalnavy.mod.uk/api/ukmto/all` (plus
`/ticker` and `/incident/filters`), a cross-origin JSON feed the page's own
script reads, so the ukmto.org HTML can never carry them. Built on it,
contract UNVERIFIED (the sandbox cannot reach the host; neither its
reachability from production nor its record shape is known yet):
- **`lib/ukmtoParse.ts`**: `UKMTO_API_URL`, `UKMTO_API_HOST_ALLOW`
  (`royalnavy.mod.uk`), `apiRecords` (a bare array, a GeoJSON
  FeatureCollection, or the first array under data / incidents / items /
  results / records / value / list / events / all, one level deep),
  `apiRecordToIncident` (fields by the names such feeds use, case-
  insensitive: reference / incidentNumber / title "NNN-YY" / id;
  category / incidentType / type / title; incidentDate / date /
  occurredAt… through `parseUkmtoDate` then `Date.parse`; a time from
  the ISO stamp; source / reportedBy; description / narrative / summary;
  position from numeric lat / lng fields, a nested location object,
  GeoJSON `[lon, lat]`, an ambiguous pair, or a string through
  `parseUkmtoPosition`; else a named sea area → `placement: "area"`). **A
  row with no reference is skipped** — the reference is the store's key.
  `parseUkmtoApi(json)` → `{incidents, records, keys}` (the first record's
  keys for the diag). Tested on synthetic flat and GeoJSON shapes.
- **`lib/ukmto.ts`**: three doors in order — the API (Accept json, Origin
  ukmto.org, 6 MB cap; `door: "api"`), the page (`door: "page"`, which can
  only parse 0 now that we know the HTML carries nothing), the store.
  `UkmtoFetchStatus.door`; `diagnoseUkmto` reports BOTH doors — the API's
  status / bytes / records / parsed / `keys` / snippet / five sample rows
  — so one paste of `/api/osint/ukmto?diag=1` pins the shape (`records`
  > 0 with `parsed` 0 means the reference key is named something the
  reader does not try; add it to `apiRecordToIncident`).
- **The capture carries the body** (extension **1.2.5**, `ukmto.js`): the
  `/api/ukmto/all` request is fetched in the page context (CORS admits
  the page's own origin) and carried WHOLE (≤1.5 MB) as `api[].body`;
  the other data requests are sampled (1,500 chars) and the run log shows
  each hint with its status and first 240 chars. `parseUkmtoCapture`
  reads `api[]` bodies from the allowed host through `parseUkmtoApi`,
  merges them OVER the text parse (positions win; the text fills the
  rest) and reports `fromApi`; the route's body cap is 4 MB and the reply
  carries `fromApi`, which the run log prints ("N rows from the SCCD API
  body"). A foreign host's body is ignored; a non-JSON body leaves the
  text parse standing.
- **The first 1.2.5 run (2026-10-27, 13:35 local) carried the body: 65
  blocks, 40 reports on the page, 40 rows from the SCCD API body.** The
  record shape, as far as the log's 240-char sample showed it:
  `incidentIssuer: "UKMTO"`, **`incidentNumber: 143` (BARE — the year is
  not in it)**, `sitecoreId` (the page anchors each incident as
  `/recent-incidents#<sitecoreId>`, the ticker's own `navigationLink`),
  `utcDateCreated`, **`utcDateOfIncident`**, `pinColour`,
  **`incidentTypeName`** ("Suspicious Activity"…). Three of those were
  not in the reader's name lists, so the 40 API rows were keyed "143"
  (never merging with the text parse's "143-26"), undated and labelled
  INCIDENT. Fixed: a bare number is keyed `<n>-<yy>` with yy from the
  incident's OWN date (UKMTO numbers per year; the current year would
  re-key last December's rows), a bare number with no date is skipped;
  `utcDateOfIncident` / `utcDateCreated` / `dateCreated` join the date
  names; `incidentTypeName` / `typeName` / `incidentCategory` the label
  names; `incidentIssuer` the reported-by fallback; the row's `url` is
  the sitecore anchor when present. Pinned verbatim in
  `tests/ukmtoParse.test.ts`. **Positions are still unverified** — the
  sample was cut before any position field; the reader now also tries
  `incidentLatitude` / `latitudeDecimal` / `decimalLatitude` and the
  `lng` spellings. The capture reply carries **`apiKeys`** (the first
  record's field names), `parsed` and **`placed`** (rows with a REPORTED
  position), and the run log prints them (extension **1.2.6**) — the next
  run says whether positions came through and, if not, names the field.
  The `/ticker` rows (`navigationLink`, `navigationLinkText`, `date`,
  `type`) carry no reference and are skipped, never keyed on the link.
- **The second run (1.2.6, 14:19 local) printed the WHOLE key list** —
  `incidentIssuer, incidentNumber, sitecoreId, utcDateCreated,
  utcDateOfIncident, pinColour, incidentTypeName, incidentTypeLevel,
  locationLatitude, locationLongitude, locationLatitudeDDDMMSS,
  locationLongitudeDDDMMSS, region, place, vesselName, vesselType,
  vesselUnderPirateControl, dateVesselTaken, crewHeld, otherDetails,
  hideFromTicker, extendTickerTime` — and "40 parsed · 0 with a reported
  position", because the reader had never tried `locationLatitude`. Now:
  the decimals `locationLatitude` / `locationLongitude` are read first;
  the packed `location*DDDMMSS` spelling is the fallback through
  `parseUkmtoPosition` then `parseDddmmss` (PURE: `DDMMSS[N]` /
  `DDDMMSS[E]`, sign or hemisphere letter — its layout is still
  UNVERIFIED, a 0/0 decimal pair is treated as absent); the narrative is
  `otherDetails` with `Vessel: <name> (<type>)` and, when
  `vesselUnderPirateControl` is true, "Vessel under pirate control — crew
  held: N" appended so the grammar and the popup see them; `region` /
  `place` name the sea area when the narrative does not (SCCD's `region`
  is the incident filters' vocabulary — "Arabian Sea", "Bab el Mandeb",
  "Central Arabian Gulf"). Pinned in `tests/ukmtoParse.test.ts` with the
  real key list and plausible values. The next run's "N with a reported
  position" is the verification; a 0 there with the keys present means
  the decimals are strings in a form `num()` refuses — paste one row.
- **VERIFIED from production (run of 2026-10-28, 04:27 local)**: the SCCD
  body arrived whole, 40 rows, **40 parsed, 40 with a reported position**
  from `locationLatitude` / `locationLongitude`. The SCCD contract is
  pinned; the next change to it should start from a fresh run log. The
  same run: LiveUAMap `iran` and `centralasia` 33 events each, MOFCOM 15
  notices from the rendered list (its `waitedMs` diag prints the wait
  BUDGET, 25 000, not the time actually waited — cosmetic, fix with the
  next extension change), X lists 4 and 9 posts (still low — the saved list
  page is needed to see why). Whether the LiveUAMap events carried
  coordinates is not in the extension's log; the Sources pane's capture
  card now says "N with a reported position" for map events
  (`getEventStatus().placed`).

### Extension 1.2.7 — X scroll-to-consume, LiveUAMap coordinate diag, gateway retry (2026-10-28, from the 05:56 run log: X lists 6 and 4 posts, LiveUAMap 76 events / 0 placed, MOFCOM "Upload failed (HTTP 503)")
- **X stalled at a handful of posts for two reasons.** (1) The capture ran
  in a BACKGROUND tab, and Chrome pauses rendering there; X's list loads its
  next few posts only as the rendered list reaches the bottom, so a hidden
  tab never asked for more. `background.js` `openCaptureTab` now opens an X
  target in its own small UNFOCUSED window (its only tab is active, so the
  page counts as visible; it does not take the keyboard) and closes the
  window afterwards; other sites keep the background tab; a failed
  `windows.create` falls back to the tab. (2) The loop stopped after ~4 s of
  an unchanged scroll position — shorter than X's next-page fetch.
  `collector.js` now judges progress by NEW POSTS or a taller page, stops
  only after `STALL_MS` 12 s with neither, nudges up a screen every third
  step while stalled, presses an X "Retry", and jumps only to the last
  RENDERED cell after grabbing every rendered card (a virtualized list skips
  nothing). X gets at least `X_MIN_DURATION_MS` 45 s. The capture carries
  `diag {ended, posts, scrolls, nudges, retries, seconds, tab}` — `tab:
  hidden` with few posts names the cause on the run log. The saved list page
  (view-source) is X's empty shell again (`__INITIAL_STATE__` entries
  empty) — posts arrive only by API after load, so selectors cannot be
  checked from a view-source save; a DOM save (DevTools › Elements › copy
  outerHTML of the timeline) would be needed for that.
- **LiveUAMap: 0 positions from 76 events** — the `data-lat`/`data-lng`
  guess is wrong for the live markup. The capture now carries `diag
  {placed, entry, coordAttrs}`: the attribute names on the first event entry
  and three ancestors, and every attribute on the page whose NAME looks like
  a coordinate with its count and a 40-char sample. The next run log names
  the field; then fix `pick()` in `liveuamap.js`. A view-source save of a
  region page would answer it too.
- **MOFCOM "HTTP 503" with no reason** was the host's gateway, not the
  notices route (which always answers JSON with the class of failure). An
  upload answered 502/503/504 with NO JSON body is retried once after
  `UPLOAD_RETRY_MS` 8 s, and the message says "with no body — the host's
  gateway, not the dashboard" (", also on a retry").
- MOFCOM's diag now reports `listAfterMs` (time until the list rendered)
  and `totalMs` instead of the wait BUDGET it printed as `waitedMs`.

### Extension 1.2.8 — X read from its own responses, LiveUAMap map probe (2026-10-28, from the 06:06 run log)
The 1.2.7 run log answered its own questions: X still read `tab hidden`
(a window of our own, unfocused, sits behind the browser and Chrome's
occlusion tracking calls it hidden — rendering paused, 7 and 4 posts), and
LiveUAMap's `coordAttrs` found no coordinate-looking attribute anywhere on
the page (`entry a.recd_img … < div.popup-text`), so positions are not in
the markup at all.
- **X: the timeline RESPONSES, not the drawing.** `tools/x-auto-capture/
  xhook.js` is registered (`chrome.scripting.registerContentScripts`,
  `world: "MAIN"`, `runAt: "document_start"`, `persistAcrossSessions:
  false`) ONLY for the capture target's own path on x.com / twitter.com and
  ONLY while the capture runs (removed in `finally`); it wraps `fetch` and
  `XMLHttpRequest` to keep a COPY of the GraphQL timeline bodies X's own
  code requested (ListLatestTweetsTimeline, HomeTimeline, Bookmarks,
  SearchTimeline, UserTweets…; ≤60 bodies, 8 MB). Nothing is sent to X,
  nothing is changed, no credential is read — the "sends nothing, reads no
  credentials" promise holds. `tools/x-auto-capture/xgraphql.js` (PURE,
  tested from the repo in `tests/xGraphql.test.ts`) walks the JSON for
  objects shaped like a post (`__typename: "Tweet"` + `rest_id` + `legacy`,
  `TweetWithVisibilityResults` unwrapped) without depending on X's exact
  nesting, never descends into a post it took (a quoted / reposted post is
  part of its parent; a repost reads as the original), prefers a long
  post's `note_tweet` text, expands t.co links and drops media links, and
  reads `core.user_results.result.core|legacy.screen_name`.
  `mergeXPosts` puts response posts first (full text, exact time) and
  appends anything only the DOM had. Diag: `drawn N · fromResponses M posts
  in K responses` / `hook saw nothing` / `hook not armed`. Verified in
  headless Chromium against a stand-in page (fetch and XHR both caught, an
  unrelated request ignored); NOT yet against x.com — the next run log is
  the check. The 1.2.7 unfocused window is gone; the option **"Bring the X
  capture to the front"** (`xFront`, default off) opens a FOCUSED window so
  X also renders and loads further batches as it scrolls (it takes the
  keyboard ~45 s per list).
- **LiveUAMap: `probeLiveuamapCoords`** (exported from `liveuamap.js`, run
  with `world: "MAIN"` after the collector) reads the map's JavaScript:
  any page global with `_layers` (Leaflet map / group) → layers with
  `_latlng` whose popup or options name an `/en/20YY/…` permalink; arrays
  and object maps of plain objects with a lat + lng and a permalink string;
  inline-script `"lat":…,"lng":…` pairs (count + sample). Positions are
  joined onto captured events by permalink PATH; an object with coordinates
  and no permalink is counted, never joined. Diag `mapProbe` names the map
  library, markers / objects (linked), joined, the arrays found and the
  script sample — if `joined 0`, that line says where the data is.
- **Uploads:** a bodiless 502/503/504 is retried after 8 s and 30 s
  (`UPLOAD_RETRY_MS`); a final failure asks `/api/alerts/check` whether the
  dashboard answers at all ("this route was refused" vs "dashboard
  unreachable") and names the body size. MOFCOM failed twice this way on
  2026-10-28 (it uploaded fine at 04:27); the notices route answers JSON on
  every path it owns, so a bodiless 503 is the host's — the next log says
  which.

### Extension 1.2.9 — X verified, LiveUAMap joins by id / title, the closing-window race (2026-10-28, from the 06:19 run log)
- **X: VERIFIED from x.com.** With "Bring the X capture to the front" on,
  both lists ended on the post cap: `posts 200 · tab visible · drawn 200 ·
  fromResponses 200 posts in 3 responses`; the Sources card read 445 posts.
  The response hook and `xgraphql.js` work against the live timeline
  (ListLatestTweetsTimeline). 200 is the per-list cap on both ends
  (`maxPosts` in the options, `X_MAX_ITEMS` in `lib/xImport.ts`).
- **LiveUAMap: the probe found the map — 31 Leaflet markers — but no
  marker popup carried a permalink** (`linked 0`; popups are built lazily),
  and the inline script showed map objects keyed by a numeric `id` beside
  `lat` / `lng`. Two more joins, in order after the permalink path: the
  feed entry's `data-id` (`item.eid`, now captured by the collector) against
  a marker's / object's id (`id` / `eid` / `event_id` / `eventId` /
  `venue_id` / `pid`, ≥4 digits), then the event TITLE normalised
  (`textKey`: tags stripped, lower-case, non-alphanumerics collapsed incl.
  Arabic / Cyrillic, first 60 chars, ≥20 to count) against a marker's
  title / name / popup / tooltip text. The probe returns `byId` / `byTitle`
  beside `found`; the run log says `joined N (path · id · title)` and
  `marker options {…} · popup <type> <chars>` — the sample of the first
  marker's options names the field if the joins still read 0. The diag
  `entry` now prefers a feed link outside a popup and counts `withEid`.
  Tested in headless Chromium on a stand-in (two joined by id, one by
  title); NOT yet on liveuamap.com.
- **`No tab with id` on the target after an X list**: the background tab
  was created into the "current" window — the X capture window that was
  closing. `backgroundWindowId()` now names a normal window not in
  `closingWindows` (a closing window is held there 600 ms past
  `windows.remove`), and a target whose tab went away (`No tab with id` /
  `tab was closed` / `Frame with ID`) is retried once in a fresh tab, noted
  "[retried: the first tab went away]".
- MOFCOM uploaded on this run (the 503s were transient, the retry path
  untested in anger).
- **1.2.10, from the 06:26 run log**: centralasia placed 9 of 33 by TITLE;
  iran 0. The log named the shapes: feed entries are `div.event.catN
  [data-link, data-twitpic, data-id, id]` with an `a.comment-link[data-id]`
  (30 of 33 carry an id); the 25 `ids` came from **`fvObjects` — the map's
  standing VENUES** ("Strait of Hormuz", "Kant Air Base", `{svg, id, name,
  lat, lng, …}`), never events, so an id join against them cannot hit; the
  event markers carry only `options.icon` and a 16–28-char popup string.
  The event-id → marker link therefore lives in a page table or on the
  marker's icon: the probe now also scans every page global (and one level
  down) for an OBJECT WHOSE VALUES ARE LEAFLET LAYERS and takes the numeric
  KEY as the event id (`layerMaps` in the diag: "id→marker tables
  name×N"), reads id-shaped numbers (6–10 digits) from a marker's own
  `id`-like props, its icon's inherited options (`className` / `iconUrl` /
  `html`) and its rendered `_icon` element's attributes, and the marker
  sample now shows the popup's text, the icon options, the element
  attributes and the marker's own keys. The collector reports `eidSample`
  so the id formats can be compared on the log. Tested on a stand-in
  (one joined through a table keyed by id, one through an icon class).
- **1.2.11, from the 1:06 PM run log**: iran still read "no id→marker
  table" with a venue popup ("Strait of Hormuz") as the marker sample, and
  `joined 0`; centralasia `joined 10 (title 10)`, which the Sources card
  confirmed ("Map events 81 loaded · 10 with a reported position"). The
  page holds no event-id → position table at all, so the last door is what a
  reader does: **`clickProbeLiveuamap(ids, maxMs)`** (MAIN world, after the
  joins, only for events still unplaced WITH an id, 25-s budget) clicks each
  `div.event[data-id]`, waits 450 ms, and takes the map's newly opened
  `_popup._latlng`, else the map centre when the click re-centred it; a click
  on a link inside an entry is prevented (capture listener), nothing is typed
  or submitted, the popup is closed at the end. Diag: `click probe clicked N
  · popups N · map moved N` and `joined … · click N`. The title join also
  gained a prefix form (the first 40 normalised characters of one must begin
  the other, ≥30 chars). Tested in headless Chromium on a stand-in (two by
  popup, one by re-centre, one no-op; the page never navigated). NOT yet on
  liveuamap.com: if the site's own click handler NAVIGATES (the entry
  carries `data-link`), the probe reads "failed: …" and the events keep the
  title joins only.
- **1.2.12, from the 1:19 PM run log — the click probe WORKS on
  liveuamap.com, by re-centring, not by popup**: iran placed 21 of 33
  (`clicked 26 · popups 0 · map moved 21`), centralasia 29 of 33 (title 10
  + click 19); the Sources card read "81 loaded · 50 with a reported
  position". LiveUAMap answers a click on an entry by re-centring the map
  on the event and never opens a Leaflet popup, so the map centre IS the
  position. Two fixes to that read: (1) before each click the map is
  stepped ~0.4° off its centre (`setView`, no animation), so an event at the
  SAME place as the one before it still registers as a move — the 5 iran
  clicks with no move were most likely that; (2) the centre is read only
  once it stops moving (two equal reads 150 ms apart, ≤2.5 s), never
  mid-pan. The diag carries `e.g. <eid>→lat,lng` (three samples) so a run
  log shows the positions to sanity-check. Tested on a stand-in with an
  animated pan and two consecutive same-place events (both placed exactly).
- **1.2.13, from the 1:32 PM run log**: the sample positions were right
  (iran: Kuwait City, Tehran, the Pentagon; centralasia: Astana, Islamabad,
  Tashkent) but only 13 entries per page were clicked (26 / 20 before) — the
  site's re-centre is ANIMATED, the 1.2.12 settle-wait spent ~2 s per click
  and the 25-s budget ran out (iran 11, centralasia 20; the store kept 50
  because a capture without a position never erases one, and a newer
  position replaces an older one, `COALESCE(VALUES(lat), lat)`). Now, for the
  probe's duration only, the map instance's own `setView` / `flyTo` /
  `panTo` are wrapped to RECORD the place the site's click handler asks for
  and to force `animate:false`; the first recorded place that is not the
  pre-click centre is the event's position (a zoom-only call re-centres on
  the current point and is skipped); the originals are restored in
  `finally` (deleted when they were prototype methods). Popup and settled
  centre stay as fallbacks. The budget scales with the work (5 s + 1.5 s per
  entry, ≤90 s); the diag reads `clicked N · of M · flew to N · popups N ·
  map moved N`. Tested on a stand-in with Leaflet-shaped prototype methods
  and a 2-s flyTo: 3 of 3 exact, a zoom-first handler and a same-place pair
  handled, 4 clicks in 1.8 s, no own properties left behind.
  **VERIFIED on liveuamap.com (run of 2026-10-28, 1:41 PM local)**: iran
  `clicked 30 · of 30 · flew to 30` → placed 30 of 33; centralasia title 10
  + flew to 20 → placed 30 of 33; samples unchanged from the 1.2.12 run
  (the recorded target and the settled centre agree). The 3 unplaced per
  page are the entries with NO `data-id` (`withEid 30`), which the probe
  cannot click to a position — they stay unplaced, never guessed. The
  LiveUAMap placement contract is now pinned; the next change to it should
  start from a fresh run log.



### Declared themes — what your own sources are saying (2026-10-27, "declare certain key words or sentiment that I want to see what the X or other opensource are seeing")
The operator asked for keywords and sentiment over the own sources. Built
as KEYWORDS with COUNTS AND FRAMING, deliberately not a sentiment score —
a model's tone number is a claim about mood the app cannot falsify, and
the single-source discipline would have nothing to cap. A theme is a name
and up to 12 phrases; the read is what the app can state honestly:
- **`lib/themes.ts` (PURE, client-safe, tested in `tests/themes.test.ts`)**:
  `validateThemeDraft` / `normalizePhrases` / `parsePhrasesText` (comma or
  newline list), `themeRegex` / `matchTheme` (phrases regex-escaped,
  word-bounded by the same lookarounds as `hasPhrase` — "Hormuz" is not
  "Hormuzian", "KC-135" is not "KC-135R"), `themeVolume` (today's own-
  source items vs the theme's OWN trailing mean — `learning` below
  `THEME_LEARNING_DAYS` 7 observed days, never a surge while learning;
  `surge` at `THEME_SURGE_FACTOR` 2× the mean with a floor of
  `THEME_SURGE_FLOOR` 3; `quiet` only against a real normal ≥ 1;
  `unobserved` = the pool did not answer → UNKNOWN, not quiet),
  `readThemes(themes, own, {baselines, wires, observed})` → one `ThemeRead`
  per declared theme (reports in `THEME_WINDOW_DAYS` 7, distinct sources /
  `corroborated` ≥ 2, per-day counts, `framing` by the SHARED
  `gradeModality` — act / threat / analysis / reversal, the newest match as
  `lead`, ≤ 20 matches, `wires` = base-feed items naming it or null when
  the wires were not read, `ownOnly`), `themeLine` (says "own sources only
  — reads as watching at most" out loud), `themeLines` (Ask / brief),
  `sortThemeReads` (surge › corroborated › reports).
- **Store + route**: `osint_themes` (id · name · phrases JSON · by_email ·
  updated_at) via `lib/themeStore.ts` (NULL = the store did not answer →
  503 `unavailable`, never "no themes"); `/api/osint/themes` GET (register
  + reads, 202 `pending` on a cold read; `?list=1` the register only), POST
  (`{name, phrases | phrasesText, id?}`, 422 with the validator's sentence,
  `THEME_MAX` 20), DELETE — any allowlisted member, attributed, the
  `mission_lines` model. **`lib/themesAssemble.ts`** (server, 5-min cache,
  in-flight deduped, bounded): the own pool is `gatherUserSourceNews(...).all`
  (X captures, newsletters, captured articles, OSINT feeds — a theme's
  phrases ARE its gate, so the whole pool, not the AOI slice); the wires
  are the base defense / strategic / overview RSS through `fetchFeed`'s
  5-min cache — **no GDELT query** (the 1-per-5-s gate is spent elsewhere)
  and no model call; the **`theme:<id>`** series (`sensorKeys.ts`, peak)
  is written ONLY when the own pool answered, and `getSensorBaseline`
  over 30 prior days is the theme's normal.
- **Surfaces**: `components/osint/ThemesCard.tsx` at the top of OSINT ›
  Feeds (volume chip — SURGE amber · learning sky · UNKNOWN slate, never
  green; "N sources" / "single source"; "own sources only · caps at
  watching"; framing counts; the newest item; a row opens to the phrases,
  a 7-day strip and the matches with the phrase each matched; ＋ Theme /
  ✎ / ✕; an amber "unavailable" chip; polls every 5 min while the pane is
  active); a "◈ Your themes — your sources" block under the lift chatter
  in Glance's Posture moves panel (≤ 3 lines, each a door to OSINT ›
  Feeds; the panel no longer reads empty when only chatter or themes
  exist); an Ask-pack section "OSINT › Feeds › Your themes" labelled NOT a
  sensor and never a level.
- **Disciplines**: a theme never sets a level on its own surfaces; own
  sources only caps at watching and every surface says so; no theme → the
  card's one-paragraph invitation and nothing else changes (the Glance
  block and the Ask section are absent, not empty). Not built: the MOFCOM /
  LiveUAMap captures as part of the pool (they are events and notices, not
  the user's reading).
- **Attached to an I&W board (2026-11-04, "do 5")**: `Theme.boards`
  (problem ids, `normalizeBoards`, ≤ `THEME_MAX_BOARDS` 8;
  `osint_themes.boards JSON`, additive) picked as chips on the theme form
  (✎ → "On I&W boards", the list from `/api/warning`); the row shows "on N
  boards". `assessWarningOnce` reads the themes bounded at 4 s
  (`getThemeReads`) and, for every theme attached to the board, appends one
  indicator through `themeIndicator(read, problemId, now)` (PURE, tested):
  id `theme_<id>`, weight `THEME_INDICATOR_WEIGHT` 0.2, a falsifier ("back
  within its own normal for 7 observed days") and a provenance that says
  it is the operator's judgement, not doctrine. **A surge is WATCHING and
  never higher** (confidence 0.35, 0.5 corroborated); learning / normal /
  quiet are dormant; an unanswered pool is UNOBSERVED (no observation, the
  sensor-health row `live:false` "UNKNOWN, not quiet"). It can lift a calm
  board to watch, never carry one to warning. A save drops the warning
  cache so the board re-reads. Silent for a theme's first week of history.
- **Tuning (2026-11-08, "how the data I am collecting could help me identify
  themes or phrases that need to be added")** — deterministic, no model
  call. `lib/themeTuning.ts` (PURE, tested in `tests/themeTuning.test.ts`)
  over the stored 14-day own pool (`getTuningPool` in `themesAssemble`,
  bounded; a pool that did not answer says so, never "no match"):
  - **Spelling variants** in `phrasePattern` (`lib/themes.ts`): a space or
    hyphen between words is optional ("air base" = "airbase"), a
    letter–digit seam may carry one ("KC-46" = "KC46" = "KC 46"),
    refueling/refuelling, -ise/-ize, defence/defense. Word boundaries hold:
    "KC-135" still never matches "KC-135R".
  - **Exclusions** (`Theme.exclude`, `osint_themes.exclude JSON`, form field
    "Not when"): an occurrence is BLANKED OUT before the phrases match
    (`maskExclusions`), so "tanker" + "oil tanker" still counts "KC-46
    tanker" in the same item. Applied everywhere a theme is read (reads,
    wires, preview, backfill, I&W indicator).
  - **Save-time preview** (`previewPhrases`, POST `/api/osint/themes/tune
    {op:"preview"}`, debounced 600 ms in `ThemeForm`): what the phrase set
    would have caught — total, sources, by kind, per phrase (a 0 is amber),
    kept out by exclusions, three samples.
  - **Backfill** (`backfillSeries` → `replaceSensorSeries`, a new
    sensorStore door that replaces a key's whole series in one
    transaction): a NEW theme, or changed phrases / exclusions, rebuilds
    `theme:<id>` from the stored pool by an hourly sweep of the peak
    trailing-24-h count — so a theme does not sit a week in learning, and
    an edited theme's normal is not the old phrase set's. **Only days every
    source kind carrying ≥ `BACKFILL_KIND_SHARE` 20 % of the theme's
    matches fully reaches** — a day the sources did not cover is not a
    quiet day. Only from an answered pool; the save toast names how far it
    reached. Deleting a theme clears its series and its marks.
  - **Per-phrase stats** (`phraseStats`): hits, sources, "caught by this
    phrase alone", newest; `dead` (no hit with ≥7 days covered) and `noisy`
    (judged right < `NOISY_BELOW` 0.5 once ≥ `PRECISION_MIN_JUDGED` 3 marks)
    with a drop button.
  - **✓ / ✕ on matches** (`theme_feedback`, PK theme + item, shared,
    attributed; `itemKey` is the one id both sides use): a ✕-marked item is
    NOT COUNTED from the next read (`readThemes` `rejected`), is evidence for
    no suggestion, and offers exclusions (`exclusionCandidates` — the matched
    phrase with its neighbouring non-stopword, "oil tanker" / "tanker
    truck") as buttons, never applied on its own.
  - **Suggested phrases** (`suggestPhrases` over `candidateTerms`:
    designators, capitalised runs incl. name particles — "Al Udeid",
    "Strait of Hormuz" — and lower-case bigrams; URLs / handles / stopwords
    dropped): a term earns a row only with ≥ 3 matched items, ≥ 3 of them
    naming it, ≥ 2 sources, ≥ 4× likelier than in the rest of the pool
    (lift = (a/A)/((b+1)/(B+1))), and it must ADD 1 … 2A+5 items the theme
    misses (never swamp it). Every row states its evidence; ties go to the
    longer term; **never** is permanent (`osint_themes.dismissed`).
    **Probably missing**: unmatched items naming two or more of the theme's
    co-terms, with "＋ <term>". Adding a phrase rebuilds the series.
  - UI: `components/osint/ThemeTuning.tsx` in the open theme row
    (replaces the old match list). Not built (offered as a later batch):
    proposing whole NEW themes from clusters in the pool, and per-handle
    weighting. (Whole new themes from the PROFILE were built 2026-11-12 —
    next note.)
- **Proposed themes (2026-11-12, "use my profile to find themes I may be
  interested in automatically")** — deterministic, no model call, never
  creates a theme on its own (a theme writes a series and can ride an I&W
  board, so the crew's tap decides). `lib/themeProposals.ts` (PURE, tested
  in `tests/themeProposals.test.ts`):
  - **Seeds** (`profileSeeds`): one per declared thing — hub / spokes / ★
    fields (ICAO + `fieldShortName`, "Muwaffaq Salti AB, Jordan" →
    "Muwaffaq Salti"), ★ countries and every AOI country (name +
    `COUNTRY_ALIASES`: demonym, capital, the actors written about there —
    IRGC, Kremlin, PLA, Houthis…), each AOI's chokepoints (name +
    `CHOKEPOINTS` keywords), the watchlist and priority topics. A thing
    declared twice is one seed, the stronger origin wins, both labels kept.
    Origin weight (hub 40 › spoke 30 › ★ field 28 › ★ country 25 › AOI
    country 18 (+6 primary) / chokepoint 18 (+4) › watchlist 10 › topic 8)
    only ORDERS.
  - **Evidence** (`proposeThemes`) over the stored 14-day own pool
    (`getTuningPool`): phrases that name nothing are dropped and said
    (`droppedPhrases`); a seed needs ≥ `PROPOSE_MIN_ITEMS` 5 items from ≥
    `PROPOSE_MIN_SOURCES` 2 sources; ≤ `PROPOSE_MAX_ADDS` 3 co-terms (lift ≥
    4, ≥ 3 items, ≥ 2 sources, the suggested-phrase swamp guard) are added
    with their reason; one existing theme catching > `PROPOSE_MAX_OVERLAP`
    50 % of its items drops it ("your theme X already catches N %"). A
    **narrower** proposal per seed: co-terms that mostly appear in the seed's
    context (`b ≤ a`), clustered when ≥ 30 % of a term's items already name
    a member — a theme is an OR of phrases, so a narrower theme must be made
    of terms specific enough to stand alone ("Jordan · Azraq & Tower"). A
    narrower one inside a much broader existing theme (≥ 2× its size) is
    still offered. Two proposals sharing > 80 % of items of similar size →
    only the stronger. Score = weight + open boost (`surface_opens` via
    `openBoosts`, ≤ 20 — interest orders, never admits) + breadth; ≤
    `PROPOSE_MAX` 6 shown; every other seed is listed with WHY it was left
    out (`skipped`).
  - **Server** `lib/themeProposalsAssemble.ts` (per-user 30-min cache keyed
    on a signature of profile `updatedAt`, the seed keys, the register's
    phrases / exclusions and the declined count — any change recomputes at
    once). A register, declined list or pool that does not answer proposes
    NOTHING and says so (never re-offers a declined one by accident); a full
    register (`THEME_MAX`) says so. Star-field labels come from
    `getOwnPlaces`.
  - **Route** `/api/osint/themes/propose`: GET; POST `{op:"track", key}`
    (re-reads the proposal server-side — a stale key is 409 — then the same
    write as ＋ Theme + `backfillThemeSeries`, so it starts with history);
    POST `{op:"dismiss", key}` → `theme_proposal_dismissed` (shared,
    permanent, attributed; keys `seed:<seed>` / `narrow:<seed>:<terms>`).
  - **UI** `components/osint/ProposedThemes.tsx`: a "◇ Proposed themes"
    fold at the top of the Themes card (fold remembered per browser) — name,
    phrases (sky = found in your sources, with the reason on hover), Why,
    dropped phrases, three examples, Track / Edit, then track (opens the
    theme form filled in — `ThemeForm.draft`) / Never; "N declared things
    read · M not proposed — why ▾". Renders nothing when there is nothing
    to say. Verified in headless Chromium with routed fixtures.

### Cue detectors — phase 1: the engine (2026-12-24, "themes have really underperformed … detect when a global tanker bridge is being set or where people see bomber movements … those first OSINT cues"; plan + mockup `docs/mockups/themes-v2.html` → `docs/themes-v2-*.png`, all six decisions as recommended, "Let's go!")
Why themes missed: a theme is an OR of words counted against its own
normal (surge at ≥ 3/day and 2× the mean, 7 days learning), so the first
spotter post ("4x KC-46 departed Pease, filed for Lajes") reads single
source / grey, and the theme goes amber only when aggregators repost it.
No geography, no sensors, framing graded statements not movement. Themes
keep working unchanged (they become "keyword watches" in phase 3); cue
detectors sit beside them. Phases: 1 engine (this), 2 sensor legs (ADS-B
type counts per region, hub series, NOTAMs, routine-rotation matching, a
`cue:` series), 3 UI (cue board on OSINT › Feeds, detector pages, editor),
4 wiring (I&W indicators capped at watching without a sensor, Right Now
driver, push per decision 3, brief / Ask, a map layer), 5 sources + scoring
(author tiers editable, blind spots, suggested handles, hit rates) and the
rest of the pack (ISR orbit, airspace / NOTAM, carrier, drawdown).
- **`lib/cueGrammar.ts` (PURE, tested in `tests/cueGrammar.test.ts`)**: a
  post is WHAT (asset) + DOING (a movement phrase within 150 characters of
  it) + WHERE (destination-first command placement) − NOT, with ROUTINE
  filed apart. The vocabulary is **imported from `lib/mobilityChatter.ts`,
  never copied** (it now exports `AIRFRAMES`, `MOVEMENT`, the aviation /
  maritime / vessel context gates, `EXERCISE`, `COMBAT_TYPE`, `AWAY`,
  `DEST_CUE`, `ORIGIN_CUE`, `REGION_AOR`, `PlaceDef`, `makePlace`,
  `escapeRx`; `statedCount` takes `Pick<AirframeDef, "rx" | "generic">` —
  exports only, lift chatter unchanged). Added here: `BOMBER_ASSETS`
  (B-52 / B-1B / B-2 / B-21, Tu-95 / Tu-160 / Tu-22M, H-6; "BONE" / "BUFF"
  only in capitals; "Bear" only as "Bear bomber" / "Bear-H"; generic
  "bombers" gated on aviation context and refused beside suicide / car
  bomber; a generic that names Russia / China reads as theirs),
  `FIGHTER_ASSETS` (the generic is "fighter jets", never "fighters" —
  "Hezbollah fighters"), callsign families (`callsignRx`: "GOLD" reads GOLD
  51 / GOLD51 / GOLD 51-54, capitals only), `COMMON_NOT` (history, airshow /
  flyover, contract / budget, crash / mishap, retirement — refused with the
  label), routine (exercise + named exercises; announced Bomber Task Force /
  BTF / scheduled rotation; fighter delivery / FMS), bomber moves the shared
  list lacked (redeploy, relocate, disperse, rebase), extra places (bomber
  forward locations and home bases, Lajes, Shannon, Gander, Ørland, Luleå,
  Russian bomber fields, "DG" for Diego Garcia).
  `buildCueSpec(template, config, id, name)` → the four templates:
  **tanker_bridge** (U.S. + ally tankers, groups by chain; "air bridge /
  tanker drag / Coronet" counts with no verb), **bomber** (U.S. /
  adversary / ally, groups by side + destination), **fighter_drag** (needs
  a tanker or a drag word — oceanic, Coronet, trans-Atlantic, ferry),
  **airlift** (U.S. only, like lift chatter). `readItemForCue`: an X post is
  read in the author's OWN words first; only if those do not match is the
  quote read too (`fromQuote`). Each hit carries tokens (asset / move /
  place / count spans for the UI) and `specificity` 0–7. `CueConfig`
  (`sanitizeCueConfig`: callsigns 3–8 capitals, phrases 2–60 chars, ≤ 20
  each) is what a register row adds. `authorTiers` (suggested): spotter ≥ 3
  posts and ≥ 40 % naming a specific aircraft; aggregator ≥ 30 posts and
  < 10 %; else general. `explainCue` / `explainLines` = the tuning read.
- **`lib/cueLadder.ts` (PURE, tested in `tests/cueLadder.test.ts`)**: inside
  `CUE_WINDOW_HOURS` 72 h. **Copies fold** (`foldCopies`): own words ≥ 0.7
  similar to an earlier post by another author, a retweet, or a match only
  through a QUOTE of a post the pool holds — a relay of a post the pool does
  NOT hold stays an original (it is the only evidence). `groupState`:
  routine (every original routine) › unplaced caps at **lead** › sensor
  agrees → **confirmed** › ≥ 2 authors with ≥ 1 non-aggregator →
  **corroborated** › **lead**; a pool that did not answer → **unknown**
  for every detector, never quiet. **Tanker bridge** (`CUE_CHAINS`, data:
  Atlantic → the Gulf / CENTCOM, Pacific → western Pacific / INDOPACOM,
  Indian Ocean → Diego Garcia, Europe → eastern flank): tankers at **≥ 2
  waypoints of one chain** in 72 h; one waypoint is a sighting ("not a
  bridge", quiet); direction from origin → destination pairs, then the
  first-seen times, `AWAY` posts vote home; a westbound wave is
  `returning` and never lights the board; corroborated needs ≥ 2 waypoints
  AND two authors; a bridge's command is the chain's END (the purpose,
  said in the label "→ the Gulf"). Bridge talk naming no waypoint is a lead
  per command, never more. `precursorBoard` = one row per command, one
  cell per template (best non-routine, non-returning state), `kinds` =
  distinct templates at lead or above — breadth, not loudness. `cueLines`
  for prompts later. Sensors arrive in phase 2 as `CueSensorLeg` keyed by
  group key or `bridge:<chainId>`; a sensor can raise, never lower.
- **Store** `osint_cues` (id · template · name · config JSON · enabled ·
  by_email · updated_at) via `lib/cueStore.ts`; `cueRegister` (pure): the
  four built-ins run with NO row; a stored row (edited or `enabled = 0`)
  replaces its built-in; detectors of your own are `cue-<uuid>`.
  **`lib/cuesAssemble.ts`**: own 14-day pool (`getOwnSourcePool().window`)
  + `getOwnPlaces` + the register, 5-min cache, write generation,
  stale-while-revalidate, bounded; no model call, no series yet. A dead
  register still runs the built-ins (`register: null` + note).
  **Route** `/api/osint/cues`: GET (202 pending cold; `?refresh=1`),
  `?diag=1` (owner) → pasteable lines: pool + tiers, per detector fires /
  routine / unplaced / from-a-quote, refusals by reason with NOT labels,
  near misses, unknown places in unplaced fires, top spotters; POST {id?,
  template, name?, config?, enabled?} (any allowlisted member, attributed);
  DELETE switches a built-in off, removes your own.
- Verified: 45 new tests (2,303 total), the build, the route against the
  built server with no database (every detector UNKNOWN, save 503, bad
  input 422), 2,000 posts × 4 detectors in ~120 ms. **Not verified:** the
  real pool — run `/api/osint/cues?diag=1` from production after deploy;
  it names the misreads and unknown places to fix before phase 2. Expect
  few fires until spotter lists are in the capture targets.
No new npm dep (esbuild `0`).

### Cue detectors — phases 2–5: sensors, screens, wiring, sources (2026-12-28, "Proceed with the rest of the phases in sequence")
Built on the phase-1 engine above, all six decisions as recommended. No
model call anywhere in the detection path; no new npm dep (esbuild `0`).
- **Phase 2 — sensor legs** (`lib/cueSensors.ts`, PURE, tested in
  `tests/cueSensors.test.ts`): the shared global mil ADS-B picture
  (`getMilAircraft()` in `lib/warningSensors.ts`, one fetch a minute) is
  classed by type (`milClass`: tanker · bomber · airlift · fighter · isr) and
  side (`milSide`) per command → **`adsb:<class>:<us|ally|adv>:<aor>`**
  day-peak series, and tankers inside each bridge waypoint area
  (`WAYPOINT_AREAS`, centre + radius) → **`cuewp:<chain>-<waypoint>`**. Every
  key a leg reads is recorded each pass from a LIVE feed (an observed 0 is a
  0; a dead feed writes nothing). `judgeCount`: learning below
  `LEARNING_DAYS` 7; agrees at ≥ normal × `SURGE_FACTOR` 1.5 AND ≥ normal +
  a per-class floor (bomber 1, rounded so a bomber where the normal is 0.2
  counts). Legs: `adsbLeg` (dead → "UNKNOWN, not quiet"; not elevated →
  "does not lower the cue"), `hubLeg` (`tanker:` / `mob:` hub series for a
  group that named the field, read first), `bridgeLeg` (above normal at ≥ 2
  waypoints of the chain), record legs for the templates with no ADS-B class
  — `airspaceLegs` (a FAA / EASA conflict-zone notice issued ≤ 7 d placed in
  the command) and `drawdownLegs` (an ordered / authorized departure ≤ 14 d)
  — looked up by `legForGroup`. **A leg can raise a group to confirmed,
  never lower it.** Routine: **known rotations** (`cue_rotations`, yours) and
  **official releases** in the pool (`officialRotations`: a .mil / DVIDS /
  MoD item announcing an arrival / BTF / deployment that names an asset and
  a known place → a rotation for 21 d) mark matching posts routine
  (`applyRotations`; generic "bombers" matches by class). Also stored:
  `cue_author_tiers` (the crew's override), `cue_feedback` (✓ / ✕ per post;
  a ✕ drops the post from that detector's read, `rejected`), and
  **`cue:<detector>:<aor>`** — the detector's best state rank per command per
  day, written only when the pool answered (the scoring series).
  Routes: `/api/osint/cues/settings` (POST op rotation / tier / feedback,
  any allowlisted member, attributed) and `/api/osint/cues/test` (the
  editor's live test — explain + groups over the pool, read-only).
- **Phase 3 — the screens** (`components/osint/EarlyCues.tsx`, lazy, at the
  top of OSINT › Feeds; the themes fold under it as **Keyword watches**,
  `localStorage osint.keywordWatchesOpen`): header (pool, spotters, ADS-B,
  read time, ＋ Detector, ↻); the **precursor board** (command × detector,
  C / 2 / 1 / R / ?, "N of 8" kinds — a ? is no data, never quiet; a cell opens
  the detector at that command); the lit cue rows (confirmed first, routine /
  returning behind a fold); the **detector page** (group table; a group opens
  to the bridge chain diagram, the evidence with highlighted aircraft /
  movement / place / count tokens, ✓ right / ✕ not this, ＋ callsign family
  from a post, the sensor leg, what would change the call
  — `CUE_FALSIFIER`; known rotations on the bomber page); the **template
  gallery** and the slot editor (aircraft words, callsign families, movement
  phrases, exclusions, routine phrases) with the live test (would fire /
  refused by reason / near misses / unknown places). Verified in headless
  Chromium with a fixture built from the real code (desktop + phone, no
  overflow).
- **Phase 4 — wiring** (`lib/cueWiring.ts`, PURE, tested in
  `tests/cueWiring.test.ts`): `litCues` (corroborated+ by default — **a lead
  stays on the cue board**, decision 2); `cueIndicator` → indicator
  **`cue_precursors`** (weight 0.3) on every I&W board with a declared
  command (`warningAssess`, bounded 4 s; absent when the cue read is cold):
  corroborated → **watching** ("own sources only — capped at watching"),
  confirmed by a sensor → **active**, a lead only → dormant, pool down →
  unobserved. `cueAlerts` (decision 3) in `lib/alerts.ts` (kind `cue`): a
  CONFIRMED cue anywhere (amber; red inside your declared commands) or a
  CORROBORATED one in your commands (hub / spokes / ★ via `getOwnPlaces`, the
  boards' commands) — the id carries the state, so a climb is new and a hold
  is not. Right Now's boards block names the first cue (`RnInputs.cues`, from
  `/api/osint/cues?summary=1`, bounded 3 s); the morning brief gets an EARLY
  CUES block and Ask an "OSINT › Feeds › Early cues" section (deterministic
  lines + `cuePatterns`: ≥ 2 kinds in one command). Crisis map layer
  **`cues`** ("Early cues", Commands group, Auto at world + command):
  `/api/osint/cues?map=1` (reads without evidence) → `cueMapFeatures` —
  bridges as lines through reached waypoints (dashed = lead), groups at their
  field (hubs / gateways / your fields) else at the command tag, said so.
- **Phase 5 — the rest of the pack, sources, scoring.** Four more templates
  in `lib/cueGrammar.ts` (all built-in, eight in all; tested in
  `tests/cueTemplates.test.ts`): **ISR orbit** (`ISR_ASSETS` — RC-135 / JAKE /
  HOMER, E-3, E-7, P-8, RQ-4 / FORTE, MQ-4C, MQ-9, U-2, EP-3, E-8; Il-20,
  A-50, KJ-500 adversary; nicknames only beside a type word; ADS-B `isr`
  leg), **Airspace / NOTAM** (airspace / NOTAM / FIR / flights + closed,
  restricted, suspended, rerouted, no-fly; weather, labour action and
  scheduled events refused; conflict-zone record leg), **Carrier / ARG
  move** (carrier strike group, CVN, ARG / MEU, LHA / LHD, "USS <Name>",
  Liaoning / Shandong / Fujian, Kuznetsov + transited, sailed, departed,
  entered; strait / sea places `NAVAL_PLACES`; port visit / homecoming /
  scheduled deployment routine; no open sensor, said), **Drawdown**
  (ordered / authorized departure, embassy, non-emergency staff, nationals,
  airlines + depart, leave, evacuate, suspend, close; holiday closures and
  visa services refused; placed by the country named, "from" included;
  State Department record leg). `lib/cueSources.ts` (PURE, tested in
  `tests/cueSources.test.ts`) → `/api/osint/cues/sources` →
  `components/osint/CueSourcesCard.tsx` at the top of OSINT › Sources:
  `sourceRows` (tier with the override select — "yours ↺" restores the
  suggestion —, posts, specific share, first on a cue now on the board,
  detectors fed, commands covered — from `CueDetectorRead.coverage`, the
  14-day authors per command); `blindSpots` (commands no author fed per
  detector — "blind, not quiet"; nothing said when the pool is down);
  `suggestHandles` (handles your X authors quote or credit — h/t, via, per —
  ≥ 2 mentions, not in the pool; copy, never follow); `scoreCues` over the
  `cue:` series — episodes (consecutive lit days), leads that climbed, and
  `precedes` against I&W level-up days per command (`levelUpDays` from
  `getWarningLevelHistory`) within `CUE_EVENT_LAG_DAYS` 7; tallies below
  `CUE_MIN_SCORED` 5; nothing re-weights on its own.
- **Not built**: a one-tap "convert this keyword watch to a detector"; the
  per-author hit rate over time (first-on counts are for cues on the board
  now); NOTAM / altitude-reservation legs for bridges (no open source);
  GPSJam as an airspace leg. **Not verified**: anything against the real
  pool or real ADS-B in production — run `/api/osint/cues?diag=1` (it now
  prints the ADS-B classes and rotations too) and paste it back.

### Glance date carries the Julian date (2026-10-27, "Tuesday, October 27 (JD)")
`lib/date.ts` `dayOfYear(d, tz?)` / `julianDayLabel` (PURE, tested in
`tests/dayOfYear.test.ts`): the ordinal day of the year on the LOCAL
calendar day of the zone (the device's when none is given) — the three-
digit form a flying schedule prints, not the astronomical Julian Day
Number. The Glance header reads "Tuesday, October 27 (JD 300)".

### Tools tab (2026-10-27, "I often need to convert dates to Julian day or back again … set an H hour and date and easily see what H-72 is")
A tenth tab, `components/tools/ToolsTab.tsx`, hidden-mounted like Weather
(`Tab` union in `TabBar.tsx` — the palette and the phone drawer derive
from `TABS`; `TAB_ICONS.tools = Wrench`; `VALID_TABS` in `TabShell`; the
sweep's `TABS`). **All arithmetic is in the browser** — no route, no model,
no store; the only persistence is this browser's own H-hour
(`localStorage tools.hhour`: anchor ms, offsets, hidden clocks). The maths
is `lib/plannerTools.ts` (PURE, client-safe, tested in
`tests/plannerTools.test.ts`), three vocabularies stated once:
- **Julian** = the ordinal day (001–366), never the astronomical JDN
  (`ymdToJulian` / `julianToYmd` — a day outside 1..daysInYear is null, Feb
  30 is null; `parseJulianInput` reads "300" with a given year, "26300"
  (YYDDD → 20YY), "2026300", "2026-300", "300/2026"; `JulianDate` carries
  `label` "300", `yyddd` "26300", weekday, leap). The card shows today's
  JD in Zulu, on this device and in the effective zone when it differs,
  then date → Julian (with ISO week) and Julian → date (year box for a
  bare number).
- **H-hour**: one anchor, every offset in hours (`DEFAULT_H_OFFSETS` −96 …
  +72; `parseOffsetInput` reads "H-72", "-72", "+36", "2d", "90m",
  "H-1:30"; `hLabel` → "H-72" / "H" / "H+0:30"); `hHourTable` is ascending
  and deduplicated. The anchor is typed as a date + time IN A CHOSEN ZONE
  (`wallToMs`: two passes so DST on that day is honoured; a non-existent
  wall time lands after the gap, a doubled one resolves to the FIRST
  instant — the Zulu DTG beside it is the unambiguous record), or pasted
  as a DTG, or "H = now". The columns are Zulu DTG + the clocks the
  operator already keeps — the Glance clock row (`localStorage
  glance.clocks`, read not edited) plus this device and the effective
  zone, each a toggle; a cell whose calendar day differs from H's in that
  clock is amber; rows already past are dimmed; "⧉ copy table"
  (`hTableText`, padded columns, anchor named) and a countdown
  (`hCountdown`).
- **DTG** `DDHHMM[Z]MONYY` (`inZone(ms, zone)` → wall clock + `dtg`;
  `dtgZulu`; `parseDtg` reads "271930ZOCT26", "271930Z OCT 26", "271930
  OCT 2026" (no letter = Zulu), a letter zone, "+0330"). The zone letter
  (`zoneLetter`) is Z for UTC, A–M east skipping J, N–Y west; a
  half-hour zone has NO letter and is written "+0330"; **J (local) is
  never produced and is refused on read** — the reader cannot know whose
  local. Round-trips through every letter are pinned.
- **Days**: `daysBetween` (signed, whole calendar days), a date + N days,
  `isoWeek`.
- **What H looks like THERE (same day, "tell me about the weather, moon
  illumination and other key considerations")**: a **Where** picker on the
  H-hour card — the places the app already tracks (`/api/track` airfields
  hub › spokes › ★ › rest, home and the active TDY from `/api/user-prefs` /
  `/api/trips`, civil places), stored with the anchor. A place turns on a
  **Light** column in the table (PURE `lightAt` per row, client-side: ☀ day
  · ◐ civil · ◑ nautical · ● night, and ☾ illumination + altitude when the
  moon is up) and the **At H** panel from `GET /api/tools/hhour?at&lat&lon
  &icao&label&country` (10-min cache per place + 10-min step of H; every
  source bounded; the response carries `live` facts per source).
  `lib/hHour.ts` (PURE, tested in `tests/hHour.test.ts`) does the reading:
  `lightAt` (sun state by altitude −0.833 / −6 / −12°, topocentric moon,
  `moonUseful` ≥30°), `nearestLightEvent` ("0:45 before BMNT"),
  `nightDateFor` (the night that CONTAINS H: the date from local noon, the
  day before until noon), `forecastHourAt` (the Open-Meteo hour whose stamp
  begins the hour containing H — `CurrentConditions.hourly` is NEW:
  `parseHourlyForecast` reads temperature / wind / gusts / direction /
  precip probability / weather code / cloud / visibility (metres → statute
  miles) for the 7 days), `wmoWord`, `forecastLine`, `tafAt` (the base
  period covering H plus any TEMPO / PROB overlapping it — the category is
  the WORSE), `windowsAt` (closure / outage windows covering H, every
  indeterminate schedule included), `scaleDayFor` (today's observed max,
  then the dated or index-placed outlook days), and `summarize` → ranked
  `Consideration {tone r › a › u › i › g, text, source}`: closures at H
  (airfield / runway red, taxiway / navaid amber, an unreadable schedule
  amber), TAF at H (IFR / LIFR red, MVFR amber), the forecast hour
  (thunderstorm / gusts ≥35 / vis <1 mi red; gusts ≥25 / vis <3 / snow /
  fog / freezing rain / precip ≥60% amber), the 30-h model hazard, the light
  and the night's budget (info), posture (NOW, said so), host-nation
  holidays on H day (amber — closed offices, customs, reduced ATC / ramp),
  the space-weather day (G / R / S ≥3 amber). **Disciplines**: a dead feed
  reads UNKNOWN by name (DAIP / AWC / Open-Meteo / SWPC / Nager.Date / the
  watch list — `getCountryHolidaysLive` in `lib/holidays.ts` now carries
  liveness, because the old read returned `[]` on failure and would have
  said "no holidays"); H beyond the 7-day forecast or the 3-day space
  outlook says so; H in the past says the NOTAM read is for now; a place
  with no ICAO gets no TAF / NOTAM rows and says why; the place's zone is
  Open-Meteo's, else by longitude and labelled; nothing here is a model
  call. The panel: the ranked list, then Light / Weather / Airfield (METAR
  now, TAF at H, NOTAM windows) / Host nation + space cards; the place's
  own clock joins the table columns once Open-Meteo names its zone.
- **Private mode (2026-10-28, "a safeguard that disables any external
  calls or communication and only does the calculations in the tab without
  a trail")** — `lib/toolsPrivacy.ts` (PURE, tested in
  `tests/toolsPrivacy.test.ts`). The tab has exactly ONE network door,
  `toolsFetch(path, priv)` (every request: places, forecast, TAF, NOTAMs,
  posture, holidays, space weather), and ONE storage door, `saveH(state,
  priv)` (every write); both REFUSE while the switch is on, and **the test
  reads the component's source and fails the suite if `fetch(` or
  `localStorage.setItem(` appears anywhere else**, or if `XMLHttpRequest`
  / `sendBeacon` / `WebSocket` / `EventSource` / `indexedDB` /
  `document.cookie` appear at all — the rule is a build failure, not a
  comment. The effective-zone hook fetches `/api/zone`, so the tab is split
  at the top: `priv ? <PrivateTools>` (the device zone, no hook) `:
  <LiveTools>` (the hook) — pinned by the test too. While private: the
  place is typed as coordinates (`parseLatLon`: a decimal pair or
  degrees-minutes with hemisphere letters, never guessed), the **At H**
  panel is `PrivateAtH` — light, moon and the night's budget computed in
  the browser (the night window placed by longitude, times in Zulu) and
  one UNKNOWN line naming what is NOT READ ("UNKNOWN by choice, never
  clear"); flipping the switch on drops any answer already on screen and
  cancels one in flight (a cached read is still a read); the stored
  anchor is still READ on mount (reading leaves no trail) and a "forget
  stored H-hour" button removes what an earlier session saved; the
  H-hour then lives in React state only — a reload clears it, and the
  copy says so. The flag is in **sessionStorage** (`tools.private`): it
  survives a reload (a reload must not silently fall back to fetching)
  and dies with the tab, so the switch itself leaves no trail. **Scope is
  this tab** — the banner says the rest of the dashboard keeps its own
  polling (observed in the probe: `/api/mission-profile` from Glance
  while the Tools tab was private). Verified in headless Chromium: with
  the switch on, driving the DTG, a typed position and an offset produced
  no `/api/tools/hhour` request and no localStorage change; after a reload
  the switch was still on; flipping it off re-asked for the places.
- **Add-ons (2026-11-04, "do the Tools add-ons")** — `lib/plannerExtras.ts`
  (PURE, tested in `tests/plannerExtras.test.ts`), all arithmetic in the
  browser, private mode unaffected:
  - **Sun-relative offsets** in the H-hour table: type "BMNT-30", "EENT+15",
    "SR+1:00", "SS", "MR", "MS" into the same offset box (`parseSunOffset` —
    a bare number is MINUTES, the OPORD convention; "h" or a colon means
    hours). Each is read against the night that CONTAINS H at the chosen
    place (`lunarNight`, window placed by `zoneForLongitude` — no lookup)
    and lands in time order as an indigo row with its H± beside it; an event
    that does not occur (polar, no moonrise) is a row that SAYS so, never a
    guessed time; no place → "no place chosen". Stored as `HState.sun`; the
    copied table carries them (`hTableText(…, extra)`).
  - **En route card** (`components/tools/ToolsExtras.tsx`): depart-at or
    arrive-by, a time in any clock or a DTG (or "= H"), an ETE typed
    "7:45 / 7.75 / 7h45m / 465m / 0745" (`parseDuration`) or distance ÷
    ground speed (`eteFromDistance`, still air, said so) → depart and
    arrive across every clock, amber on a day roll.
  - **Units card**: distance (NM / SM / km / ft / m), speed (kt / km/h /
    mph / m/s / ft/min), temperature, weight, fuel (lb / K lb / kg / US gal
    / L through a stated density, JP-8 6.7 lb/gal default, editable,
    "planning-grade, the fuel slip governs"), pressure (hPa / mb / inHg) —
    exact factors (`convertUnit`).
  - **Cloud over H's night**: `/api/tools/hhour` returns `cloud` /
    `cloudKnown` (`nightCloud` over the same Open-Meteo read's
    `hourlyCloud`) and the At-H Light card says it; past the 7-day forecast
    or with the feed down it reads UNKNOWN with the reason. Never re-bands
    the night.
  - The new files carry NO network or storage door: `tests/toolsPrivacy`
    now scans `ToolsExtras.tsx` and `toolsUi.tsx` (shared `Card` / `Label`
    / `inputCls`) and fails on any fetch, storage or transport.
  Verified in headless Chromium against the build (private mode, typed
  coordinates for Muwaffaq Salti: EENT 1535Z matches the hand computation).
- **Time zones card (2026-11-04, "convert from Zulu or other time zones
  back and forth … aware of daylight savings time")** — second card on the
  tab, `TimeZoneCard` in `components/tools/ToolsExtras.tsx` (no fetch, no
  storage — the privacy test scans it). A date + time in any zone (or a DTG,
  or "now") → every zone the tab already keeps (Zulu, this device, the
  effective zone, the Glance clocks) plus zones added in the card (state
  only; a zone already shown says so): local date (amber when the calendar
  day differs from Zulu), time with its military letter and abbreviation
  (EDT, CEST), UTC offset, DST / standard / no DST, and the NEXT clock
  change ("Sun 01 Nov 2026 · 02:00 → 01:00 (−1 h, UTC−4 → UTC−5)"). **↺ from
  here** makes a row the source with its wall time filled in — the back
  conversion. DST rules, all PURE and tested (`tests/zoneConvert.test.ts`):
  - `resolveWall(ymd, hhmm, zone)` in `lib/plannerTools.ts` (`wallToMs` is
    now its `.ms`): `ok` · `gap` (the spring-forward hour does not exist —
    read as the instant after the gap, and the card SAYS so in amber) ·
    `doubled` (the fall-back hour happens twice — first by default, a
    1st / 2nd toggle with each one's Zulu time). Never a silent pick.
  - `lib/zoneConvert.ts`: `offsetAt` (one cached `Intl` formatter per zone —
    the change scan calls it ~400× per zone), `dstInfo` (standard = the
    smaller of January's and July's offset, so Sydney reads DST in January),
    `zoneChanges` / `nextZoneChange` (day step + minute bisection, 400-day
    horizon), `zoneChangeLine`, `zoneAbbrev` (en-US then en-GB; a bare
    "GMT+3" is dropped — the offset column says it), `allZones`
    (`Intl.supportedValuesOf`, short fallback), `cityOf`, and
    `resolveZoneInput`: Zulu spellings, an IANA id in any case, a city name,
    a military letter (a FIXED `Etc/GMT∓n` — the Etc sign is inverted — and
    the note says letter zones never change for DST; J refused), and an
    UNAMBIGUOUS abbreviation read as the DST-aware zone ("EST" →
    America/New_York, said so — IANA's own "EST" is a fixed UTC−5, never
    what a planner means). Ambiguous abbreviations (IST, AST, CST-for-China)
    are refused, never guessed. The DST data is the browser's own IANA
    database.
- **Clock changes across a range (same day, "execute 1")** — a fold inside
  the Time zones card (`ClockChanges`): a from / to date (default today → a
  year), all zones in the table or one, merged in time order — local date,
  the clock ("02:00 → 03:00 +1 h"), offset and abbreviation either side, the
  Zulu DTG of the instant, and what it does to the local clock
  (`changeWindowLine`: "02:00–02:59 local does not exist" / "01:00–01:59
  local happens twice"); zones with no DST are named once ("the offset holds
  all year"). With one zone and a **gap against** zone, `offsetGapPeriods`
  lists how the gap between the two clocks moves ("New Jersey is 8 h behind
  Amman · from 08 Mar 07:00Z 7 h · from 01 Nov 06:00Z 8 h") — the weeks two
  clocks change on different days show up as rows. PURE in
  `lib/zoneConvert.ts` (`changesBetween`, `changeTable`, `offsetGapPeriods`,
  `CHANGE_RANGE_MAX_DAYS` 5 years), tested.
No new npm dep (esbuild `0`).

### Lunar illumination windows (2026-10-24, "how much moon darkness and lunar light I have in a day"; mockup `docs/mockups/moon-options.html` → `docs/moon-options.png`, built as recommended: C on top with A folding open beneath)
The unit is the NIGHT'S BUDGET, not the percent: darkness from EENT to
BMNT (nautical twilight, the OPORD light-data convention), the part of it
the moon is UP for, the part it is USEFULLY up for (≥ `MOON_USEFUL_ALT_DEG`
= 30° — a moon on the horizon lights nothing), and the moon-free rest. A
97% moon up past BMNT leaves 0 h moon-free; a 20% moon rising at 0227
leaves nine. The mockup's approximated rise/set said "dark after 0550"
for tonight — the real maths says the moon is up all night. That is why
the maths exists.
- **`lib/moon.ts` (PURE, client-safe, dependency-free, tested in
  `tests/moon.test.ts`)**: Schlyter's low-precision Sun + Moon (the 12
  main lunar perturbations), `crossings` (10-min scan + bisection to a
  minute), `moonPhase` from the Sun–Moon elongation (full 26 Oct 2026 and
  new 9 Nov 2026 pin it), `lunarNight(lat, lon, zone, date)` → `LunarNight`
  (sunset / EENT / BMNT / sunrise, moonrise / moonset between local noons,
  `moonUp` + `moonHigh` intervals inside the dark, `darkH` /
  `moonlitDarkH` / `usefulMoonH` / `moonFreeDarkH`, `daylightH`, band,
  `polar`), `lunarNights`, `lunarWindows` (consecutive nights in one band;
  the best LOW night has the most moon-free dark, the best HIGH night the
  most useful moonlight), `lunarTonightLine`, `hhmmIn(ms, zone)`.
  Disciplines: **polar → nulls and `polar:true`, never invented times**
  (tested on Longyearbyen in June); the day's zone comes from
  `zoneDayStartMs` so the 1 Nov clock change shows in the times and not in
  the budget (tested); sun times agree with `lib/astro.ts` within 4 min
  (tested) — astro.ts stays the SITREP's source. Planning-grade (a minute
  or two), stated on every surface; **cloud cover is not included**.
- **Thresholds** `LunarThresholds {low, high}` default 25 / 60 (Army
  aviation NVG training minimums sit near 23% with the moon ≥ 30° up),
  `sanitizeThresholds` (malformed → defaults), **per browser**
  (`localStorage weather.lunar.thresholds`) — a planning default, not a
  declaration. Night = nautical, fixed.
- **`components/weather/LunarCard.tsx`** under Places on the Weather tab,
  **follows the selected place or airfield** (the map's own rule,
  `mapSel`): tonight's light-data strip (BMNT · sunrise · sunset · EENT ·
  moonrise · moonset · illum · moon-free dark) + one sentence; the next
  HIGH and LOW windows with their best night; a 60-night heat strip
  (underline = window, outline = tonight); "▾ 30-night detail" (remembered)
  opens the month chart (`MonthChart`, exported for the static render
  check: the illumination curve with phase glyphs, HIGH / LOW bands, a
  night column per date — darkness, the moon-up part lit by illumination,
  the ≥30° part solid, ▲ ▼ rise / set, hours LOCAL to the place) and the
  light-data table (7 or all 30). All PURE client-side maths; the only
  network call is one `/api/weather/current` read for the place's IANA
  zone — `CurrentConditions.timezone` is new (Open-Meteo `timezone=auto`,
  kept only when it looks like an IANA id, tested); a dead read falls back
  to the device zone AND SAYS SO on the card.
- **⇩ light data** = `lib/lunarExport.ts` `renderLunarHtml` (PURE, tested
  in `tests/lunarExport.test.ts`): the 30-night table as ONE self-contained
  HTML file for the OPORD annex — zero JavaScript, zero external resources,
  "SNAPSHOT AS OF …Z — COMPUTED, NOT AN ALMANAC", the place label escaped,
  polar rows say POLAR with dashes.
- **Glance**: `/api/weather/here` carries `lunar` (tonight at the effective
  place; zone = Open-Meteo's › the trip's › the device's) and
  `WhereYouAre` renders "☾ 99% · 11.3 h dark · 11.3 h moonlit · 0 h
  moon-free · HIGH ILLUM" with the full line as the tooltip. No model
  call anywhere. No new npm dep (esbuild `0`).
- **Decisions 6 and 8, built 2026-10-26.** (6) **A lunar line on every
  airfield card** (`AirfieldsByCommand` `LunarLine`): "☾ 97% · dark
  1742Z–0441Z · moon up all night · 0 h moon-free", the full sentence as
  the tooltip. PURE, no fetch: the night WINDOW is placed by
  `zoneForLongitude(lon)` (a fixed-offset `Etc/GMT±N` zone — the Etc sign
  is inverted; it knows no DST or borders and is never used for a civil
  clock) so a Japanese field's night is its own night and not polar, and
  every time prints in **Zulu** (`hhmmZ`; `lunarTonightLine(n, fmt)` takes
  the formatter) beside the METAR / TAF times, which are Zulu too. The
  per-card scan is memoised on the hour. (8) **Cloud over the dark hours**
  (`lib/lunarCloud.ts`, PURE, tested in `tests/lunarCloud.test.ts`): the
  same Open-Meteo read that gives the lunar card its zone now carries
  `hourly=cloud_cover` (`CurrentConditions.hourlyCloud`, 7 days of local
  stamps); `nightCloud(night, hourly, zone)` = the mean over the hours
  overlapping EENT→BMNT, classed on the aviation ladder (CLR < 6 · FEW < 31
  · SCT < 56 · BKN < 88 · OVC), with overcast / ≤FEW hours. The card shows
  "Tonight's sky: cloud 85% OVC over the dark hours (model) — moonlight
  attenuated, plan darker than the budget" and a 7-night strip (mean %,
  class, the night's illumination beside it). **A night is never
  re-banded by cloud** — the budget is astronomy (good for a month), cloud
  is a model (good for a week); the overlay says how much of the light
  reaches the ground and the planner decides. No forecast for a night →
  UNKNOWN, never clear. The airfield line deliberately carries no cloud.

### Keeping an assessment from the chat (2026-10-22, "export assessments I like or append them to my working docs")
Every assistant reply — a board answer or an ordinary chat reply — carries
four doors under it (`ChatPanel.tsx`): **⧉ Append to…** (the existing
`openAppend` → `AppendPicker`: a running log or any working doc, the entry
shown before it lands; a board answer passes its question as the source
title), **＋ Save as doc** (one `POST /api/documents`: `docType` note,
tags `assessment` + `ask-the-board` | `assistant`, props `source` / `as of`
/ `model`; fires `docs:changed`; the button becomes "✓ saved · open" →
`app:navigate` docs + `docs:open`, so the same answer is not saved
twice), **⇩ HTML** and **⇩ .md** (`downloadFile` in `lib/exports.ts`).
- **`lib/assessmentExport.ts` (PURE, client-safe, tested in
  `tests/assessmentExport.test.ts`)** builds all three from ONE
  `AssessmentRecord` {question, answer, atISO, source board|assistant,
  model, surfaces, unavailable, unplaced}: `assessmentTitle` ("Assessment —
  <question> (YYYY-MM-DD)", cut on a word, a chat reply with no question
  falls back to its first line), `assessmentFileName`,
  `assessmentMarkdown` (provenance lines → a "Snapshot — not live" quote →
  the answer → **Surfaces read** → **Unavailable that pass** ("UNAVAILABLE,
  not evidence of calm", stated never dropped) → **Not placed**), and
  `renderAssessmentHtml` — the sitrepExport / oeBriefExport discipline:
  ZERO JavaScript, zero external resources, "SNAPSHOT AS OF …Z — NOT LIVE"
  stamp, prints cleanly. The answer is MODEL OUTPUT over external content,
  so the markdown → HTML step is `miniMarkdownToHtml` (escapes BEFORE
  transforming; a `javascript:` link renders as text) and every masthead
  string goes through `esc` (tests assert no `<script`, no http `src`/
  `href`, markup in the question / surfaces / prepared-by escaped).
- **The record is the answer's own provenance**: `AskMeta` now keeps the
  question, the CLEAN answer and the pack's `atISO` (the client-side
  "answered from the board" note is stripped by `stripBoardNote`, never
  exported); a plain chat reply takes the user turn before it as the
  question and the client's clock as the time, and says "the assistant
  (chat context)". The record is not persisted with the thread — after a
  close / reopen a board answer exports in the chat form (question from
  the thread, note stripped), which is honest, not wrong.
No new npm dep (esbuild `0`).

### Cyber & space warning (BUILT 2026-09-30 from `docs/REVIEW-CYBER-SPACE.md`, steps A–G)
Cross-cutting, no tenth tab. Three disciplines hold everywhere and are
test-enforced: **space weather is environment, never an I&W level** — it
earns an LED and an alert and GUARDS PNT attribution (`pntStormGuard`: a
G3+ storm caps the PNT indicator at watching and says so); **KEV × declared
vendors, never the NVD firehose** (no vendors → UNKNOWN, never green);
**passive only** — every input is a published feed or a browser capture,
nothing probes a network. Nothing here is sent to a model: the Mission
Profile `spectrum` block is omitted from `missionSummaryLine` (tested).
- **Pure layer (client-safe, tested in `tests/cyberSpace.test.ts`)**:
  `lib/cyberSignals.ts` (the cyber grammar — classes disruptive › espionage/
  pre-positioning › ransom › DDoS, PHRASES never words, modality by the
  shared `gradeModality`; `stateActorsIn` + `advisoriesNaming` for CISA;
  `parseKev` + `kevHits`; `parseRansomwareVictims` + `victimsRelevant`;
  `parseIodaAlerts` + `outageAlertsFor`), `lib/spaceWeatherOps.ts`
  (`parseNoaaScales` of `noaa-scales.json` incl. the 3-day predicted days
  derived from probabilities, `spaceWeatherImpacts` → HF/GPS/SATCOM/
  radiation rows read against the polar declaration, `spaceWxLed`,
  `pntStormGuard`, `severeScales`), `lib/spaceCatalog.ts` (`SPACE_POWERS`
  China/Russia/Iran/DPRK, `parseLaunches` for Launch Library 2,
  `launchCadence` — cadence not count, `parseSocrates` +
  `usPayloadConjunctions`), `lib/spectrumRules.ts` (the ladders:
  `pntState`, `cyberState` — reuses `instrumentState` so own-source-only
  caps at watching and a CISA advisory is an act with Federal-Register
  standing, `spaceActivityState`, `edgeExposureLed`, `stateLed`).
  `lib/economicWarfare.ts` imports the grammar (not the ladders) for its
  `cyber` instrument, so there is no module cycle: grammar → economy →
  ladders.
- **Server**: `lib/cyberSources.ts` (IODA `/v2/outages/alerts` with EPOCH
  SECONDS, CISA KEV JSON, CISA advisories RSS via `fetchFeed`,
  ransomware.live `/v2/recentvictims`) and `lib/spaceSources.ts` (SWPC
  scales, LL2 previous+upcoming cached 3 h — the free tier is ~15 req/h —
  SOCRATES CSV). All fail-safe `live:false`. `/api/spectrum?diag=1`
  (owner-only) runs all eight fetches from production and returns
  status/bytes/parsed/snippet; `parsed: 0` with a 200 means a renamed
  field. **Verified from production 2026-09-30: 7 of 8 live and parsing**
  (IODA alerts 50/50 named; KEV 1,729; CISA advisories 30; ransomware.live
  100 — its date field is `attackdate`, `country` is ISO2; SWPC scales with
  the `"0"`..`"3"` day keys and string `Scale` values; LL2 previous 100 +
  upcoming 50). **CelesTrak SOCRATES** failed at the connection level on
  2026-09-30 (`fetch failed`, no HTTP status) but **answered 200 on
  2026-10-24: 22.9 MB, ~201k rows, ~20 s to download whole**, and that
  diag exposed two bugs at once. (1) The live header's range column is
  **`TCA_RANGE`** (`NORAD_CAT_ID_1,OBJECT_NAME_1,DSE_1,NORAD_CAT_ID_2,
  OBJECT_NAME_2,DSE_2,TCA,TCA_RANGE,TCA_RELATIVE_SPEED,MAX_PROB,DILUTION`;
  names carry `[+]` payload / `[-]` debris markers) — the parser looked
  for `MIN_RNG`, every row parsed a null range, and `usPayloadConjunctions`
  let nulls THROUGH, so one completed download would have read ACTIVE on
  every space-power board (`spaceActivityState` goes active on any count
  > 0). Now `socratesColumns` knows `TCA_RANGE`, `[±]` markers are
  stripped, and **a null range is UNKNOWN, never close** (tested). (2) The
  fetch did `res.text()` on the whole file — the EU-CSV 502 class, and
  `fetchWithTimeout` bounds only the wait for headers, so the 15-s timeout
  never applied to the body. `streamSocrates()` now reads the body line by
  line (own 12-s deadline, 6 MB cap): the file is SORTED BY MINIMUM RANGE,
  so it stops after 50 consecutive rows past `SOCRATES_CLOSE_KM` = 5 — the
  close approaches are the first few hundred KB. A header with no range
  column reads `live:false` ("rows cannot claim closeness"). The diag's
  SOCRATES row goes through the same reader (`parsed` = rows kept within
  5 km, `note` = rows read and why it stopped); the sensor note names the
  reason when it is not live. `launchCadence` divides
  by the history the LL2 page actually COVERS (oldest launch in the page,
  capped at 90 d), never by the nominal window — the page is the newest 100
  launches of everyone, so a busy quarter fits fewer days. `lib/sensorStore.ts` +
  `sensor_daily (sensor_key, day, value)` generalises `mobility_count`:
  day-peak on duplicate, trailing mean over PRIOR days, a dead sensor
  writes nothing (keys `pnt:<problemId>`, `ransom:<problemId>`).
- **I&W boards**: `spectrumIndicators()` in `warningTaxonomy.ts` adds
  `pnt_denial` + `cyber_pressure` to EVERY board (CENTCOM and templated) and
  `space_activity` only where the AOI holds a space power (`ProblemGeo.
  spacePowers`; `WarningProblemSeed.spaceActivity` is the opt-out from the
  profile). CENTCOM's `airspace_gps_disruption` keeps its id but is
  airspace-only (its sensor never read GPSJam anyway). `lib/spectrumSensors.ts`
  `gatherSpectrumObservations(geo, problemId, baselines, userNews)` runs
  inside `assessWarning` after the classic sensors — it reuses their
  own-source slice (`GatherResult.userNews`, no second fan-out), counts
  GPSJam cells inside the bbox (level-2 twice) + hubs inside a cell,
  filters DAIP `GPS_WAAS` NOTAMs to AOI FIR/country names, grades the
  GDELT cyber query (`cyber:<problemId>`, 7d) + own sources through
  `readCyber` × `attribute()` BY the actor, and writes the two sensor days.
  Templated boards now have 8–9 indicators (tests updated).
- **SITREP**: `SitrepPayload.spectrum` (`pnt` cell level at the field +
  RAIM NOTAMs; `spaceWx` scales/outlook/impacts; `edge` KEV hits on the
  declared vendors) and `status.spectrum` (`spectrumLed`, pure) — a fifth
  LED on the strip, the tiles (SPC), the summary driver (`spectrumShort`,
  pure in `sitrepSignals.ts` so the client and the export can share it —
  NOT in `sitrep.ts`, which is server-only), the Spectrum card, and the
  HTML export card. `deriveMissionImpact` C2/Comms: a HIGH cell, a red
  space-weather row or a KEV in ransomware use → PMC + CCIR; watch-level
  → FMC "(watch)"; all sensors dead → UNKNOWN (tested). `sitrep_status_daily`
  deliberately does NOT record it (history strip unchanged).
- **Mission Profile**: `profile.spectrum` = `{ polarRoutes, satcom,
  edgeVendors[], spaceActivity }` (`sanitizeSpectrum`, `SpectrumEditor` in
  the editor). **`polarRoutes` defaults to FALSE** — this wing's own
  declaration ("we don't fly polar", 2026-09-30), so the S-scale/radiation
  rows read "not declared, not a factor"; flip it in the editor. Team
  config, never derived, never a prompt.
- **Surfaces**: `lib/spectrum.ts` `getSpectrumSummary({maxWaitMs})` →
  `/api/spectrum` (worst PNT/cyber/space read across the cached board
  assessments + space-wx LED + KEV; bounded, `pending` stub) → the Glance
  **Spectrum** tile in `StatusRow` (click → the driving board, else Weather);
  `lib/alerts.ts` adds kind `"spectrum"` with four predicates (`swx-<R3+>`,
  `iw-<problem>-pnt|cyber-<active|confirmed>`, `kev-<cve>`,
  `outage-<country>` for a critical IODA alert in a tracked country);
  Weather `SpaceWeatherCard` reframed as "Space weather → ops" (the route
  now returns `ops` = scales + impacts + severe, and prefers SWPC's observed
  scales — incl. S — over the Kp/flare derivations) plus `SpaceWxThreatRow`
  under the threat board only at a scale ≥3; Regional dossier
  `digital` block + "⌁ Digital & spectrum" card; Economy `cyber` instrument
  (`⌁`, weight 0.6) on every actor board, CISA advisories naming the actor's
  state as `by` acts (source "CISA advisory", wire-grade); Crisis map
  **Outages** (`/api/osint/outages`, IODA at country centroid) and
  **Launches** (`/api/osint/launches`, pads ±7/14 d) layers, off by default;
  News `cyber` category (CISA advisories, The Record, BleepingComputer,
  Krebs — reading only; the sensor reads CISA directly). Step H (Cloudflare
  Radar, NetBlocks capture) remains optional and unbuilt. No new npm dep
  (esbuild `0`).

### Indications & Warning (OSINT "I&W" sub-pane — the sensor→fusion→display spine)
A doctrine-grounded I&W board: warning is about **anomaly & trajectory, not
level** (Grabo). Color is EARNED by the anomaly crossing a pre-registered
threshold — calm by default (anti-"Christmas tree"). It is ONE pipeline
(sensors → scoring → display), not two features; the airlift-demand divergence is
the marquee sensor, not a peer board.
- **Pure engine** `lib/warning.ts` (client-safe, tested): common
  `IndicatorObservation` format → weight-of-evidence `rawScore` → **anomaly =
  rawScore − baseline** (the hero number) → `levelFor` (calm/watch/warning/alert;
  **learning-mode caps at watch** until a real baseline exists, §9.4) +
  `trajectoryFor` + **drivers[]** (top 2-3 movers — the board proposes, the
  analyst disposes; a score with no visible drivers is not shippable). Sensor-
  agnostic: adding a sensor never touches scoring.
- **Taxonomy / provenance register** `lib/warningTaxonomy.ts` (pure data): the
  first watch problem is **CENTCOM · Iran** — 6 indicators (conflict intensity,
  escalatory strike/rhetoric, **airlift mobility divergence**, NEO/departure
  posture, airspace/GPS, Hormuz interdiction). EVERY indicator carries a
  pre-registered **falsifier** and **open-doctrine provenance** (ISW/CSIS/RAND/
  Grabo) + the required **decision-linkage**. Deliberately built from OPEN sources
  — the *structure* of the board, not just the data, is the classification concern
  (§6.1); the dashboard being auth-gated (allowlist) lowers but doesn't remove it.
- **Sensors** `lib/warningSensors.ts` (server-only): normalize feeds THIS REPO
  ALREADY HAS into observations — `conflictEvents`, `conflictNews`/`localNews`
  (GDELT DOC), keyless community mil ADS-B (airplanes.live/adsb.lol, mobility/
  tanker filter × implied-demand → the **divergence** off-diagonal), State Dept
  advisories, DAIP FIR NOTAMs, disasters. Every feed is `withTimeout`-bounded (the
  SITREP-read 502 lesson — a slow feed degrades to "unreachable", never a hang);
  UNKNOWN ≠ clear (unreachable sensor → dormant + flagged in `sensorHealth`).
- **User-source corroboration** (`gatherUserSourceNews`): the escalation + Hormuz
  indicators also read the user's OWN curated sources — imported **X** captures
  (`getXItems`), **newsletters** (`getAllCachedSummaries`), and configured **OSINT
  RSS/Telegram feeds** (`fetchFeed` over `prefs.osintFeeds`) — AOR-mention-gated
  and scored with the same `scoreConflictNews` vocabulary. Anti-noise discipline:
  wire+own-source agreement → **confirmed**; GDELT alone follows its own scale;
  **own-source-ONLY (e.g. a single X post) caps at WATCH** — social raises
  confidence and can trip a watch, never alone confirms. Provenance names which of
  your sources corroborated. Bounded + fail-safe (no new dep; esbuild `0`). NOT
  wired: the configured News-tab RSS sites (redundant with the GDELT base for now).
- **Calibration rules** `lib/warningRules.ts` (PURE, tested): the tunable
  judgments live here, not inline in the sensors. The through-line: **both halves
  of every signal must be baseline- or recency-relative — a permanent condition
  is posture, not warning.** Concretely: (a) Level-4 advisories only signal when
  **NEW** (14-day pubDate gate, same as Glance) — Iran/Iraq/Syria/Yemen are
  permanently L4 and used to pin the NEO indicator + `impliedHigh` true forever;
  (b) conflict intensity bands on a **trailing-90-day** slice (undated ReliefWeb
  situations count as current; 90d not 30d because UCDP candidates lag 1-2mo) —
  the feed's 365-day window saturated the bands; (c) mobility "surge" =
  today's count > **this AOR's own trailing mean ×1.4** (floor mean+2), with a
  deliberately HIGH static fallback (25) while that baseline is forming — Gulf
  hubs always have >4 mobility aircraft, so the old static ≥4 read "surge" on
  ordinary days and pinned the divergence 2×2.
- **Store** `lib/warningStore.ts` + `warning_daily` table (additive): one daily
  rollup row per problem; **baseline = trailing-mean raw_score over prior days**,
  same lazy day-rollup pattern as `sitrep_status_daily`. `mobility_count` column
  (additive migration) keeps the **day-peak** observed mobility count
  (`GREATEST` on dup) → `getMobilityBaseline` feeds rule (c); a dead ADS-B feed
  records NULL, never a fake 0. NO GitHub-Actions cron
  and NO in-repo JSON snapshots (both fight the GoDaddy deploy model) — ingestion
  is lazy-on-request. Cold start: baseline needs ~14 daily samples before it
  trusts itself (learning mode until then).
- **Assembler** `lib/warningAssess.ts` (server-only, 10-min cache) →
  `/api/warning` GET → **`WarningBoard.tsx`** (OSINT pane chip "I&W"). App-native
  slate/amber/red palette, **red reserved strictly for ALERT**. Unofficial-posture
  + ACLED/source attribution footer. No new npm dep (esbuild stays `0`).
- **NOT built (later phases):** additional watch problems; ACLED (uses the
  existing cookie-login lib, NOT OAuth) / OpenSky corroboration / gpsjam cell
  density as first-class sensors; analyst annotation / decision-log surface.

### Network
All outbound calls are HTTPS (443): Anthropic, Google APIs, RSS feeds, Twitter/X
embeds; cyber/space feeds — IODA outage alerts (`api.ioda.inetintel.cc.gatech.edu`),
CISA KEV + advisories (`www.cisa.gov`), ransomware.live (`api.ransomware.live`),
NOAA SWPC scales (`services.swpc.noaa.gov`), Launch Library 2
(`ll.thespacedevs.com`), CelesTrak SOCRATES (`celestrak.org`), Space-Track
(`www.space-track.org`, cookie login with `SPACETRACK_USER` / `SPACETRACK_PASS`
— the inspector-fleet element sets); UKMTO recent
incidents (`www.ukmto.org`, HTML — reported to refuse automated access, so the
browser-capture extension is the reliable door); MARAD MSCI advisories
(`www.maritime.dot.gov`, the taxonomy-term RSS); Cloudflare Radar
(`api.cloudflare.com/client/v4/radar`, Bearer `CLOUDFLARE_RADAR_TOKEN` —
outage annotations + traffic anomalies);
embeds, GDELT (DOC, local news), U.S. State Dept (`travel.state.gov` — the
`TAsTWs.xml` advisory RSS + the per-country `destination/{slug}.html` pages),
UCDP (`ucdpapi.pcr.uu.se`), ACLED
(`acleddata.com`), OurAirports (`davidmegginson.github.io`, airports + runways),
INFORM Risk (`data360api.worldbank.org`), WHO (`who.int` Disease Outbreak News +
`ghoapi.azureedge.net` Global Health Observatory), RainViewer (`api.rainviewer.com` index +
`tilecache.rainviewer.com` tiles), military ADS-B (airplanes.live / adsb.lol),
OpenSky (`opensky-network.org` — the OSINT contacts strip and, rationed, the
I&W mobility sensor's fallback), FAA restrictions page (`www.faa.gov`) and EASA CZIBs (`www.easa.europa.eu`, the Crisis-map conflict-zone layer), NWS Aviation Weather (`aviationweather.gov`,
METAR + TAF; also the node flight-category rings via `/api/airfield-weather`),
Yahoo Finance (`query1.finance.yahoo.com`, energy/commodity quotes; Stooq
`stooq.com` is a best-effort fallback only), Federal Register
(`www.federalregister.gov`, U.S. sanctions/export-control/tariff actions), Nager.Date
(`date.nager.at`, public holidays), IODA
(`api.ioda.inetintel.cc.gatech.edu`, internet connectivity signals), USGS
water services (`waterservices.usgs.gov`, gauge stages), FAA NAS status
(`nasstatus.faa.gov`, ATC programs XML), and DoD DAIP (`www.daip.jcs.mil`, NOTAMs —
needs the bundled DoD CA). The one
**WebSocket** is the AISStream vessel bridge (`wss://stream.aisstream.io`, over
443). The only non-HTTP connection is to the platform's managed MySQL, which is
explicitly allowed.

### Mission Profile (the configuration spine — declare the AO, derive the tracking)
The app's settings converge on **Preferences → Mission Profile**: the user
declares hub+spoke airfields, theaters, and named AOIs; `deriveTracking()`
(`lib/missionProfile.ts` — PURE, client-safe, unit-tested) turns that into the
tracking lists every feature already reads; `applyMissionProfile()`
(`lib/missionProfileApply.ts`, server-only, `/api/mission-profile` POST,
owner-gated) MATERIALIZES them into `user_prefs`. Architecture is
**derive-and-materialize, NOT a storage rewrite** — zero downstream consumers
changed; derived rows carry `mp-*` ids (`AUTO` badges in the Mobility Watch
editors).

Load-bearing contracts (violating these re-opens closed bugs):
- **One channel per concept**: airfields → `forceLocations` + `metarStations` +
  `sitrepBases`; AOI countries → `countriesOfInterest`; chokepoints → watchlist
  terms; primary AOIs → I&W boards. Airfields are deliberately NEVER
  materialized into `trackedLocations` (civil places only) — doing so
  double-marked the Crisis map, made blank OCONUS forecast cards, and
  double-counted bases in the brief. `applyMissionProfile` purges legacy
  `mp-w-*` rows.
- **Deletions stick / manual wins**: exclusion drift compares
  `materializedIds` against what's present; id-less lists use pseudo-ids
  (`mp-m-<ICAO>`, `mp-t-<slug>`). Manual rows win natural-key collisions.
  SITREP picks initialize from the LIVE base set (never auto-default to
  candidates) so Apply can't silently replace the pane-curated set.
- **`prefs.missionSummary`** is COMPUTED read-only by `getUserPrefs` from the
  `mission_profile` column (`missionSummaryLine()`) and appended by
  `buildUserContext` — every AI route gets the declared AO. `saveUserPrefs`
  never writes it.
- Spokes/hub are stored RESOLVED (label+coords via `/api/airfields/resolve`,
  which wraps the shared `lib/resolveAirfield.ts` — same door as SITREP base
  add) so derivation stays pure client-side.
- I&W: `lib/warningProblems.ts` instantiates one templated six-indicator board
  per primary AOI (`problemFromSeed` in `warningTaxonomy.ts`; sensors take a
  `ProblemGeo` — CENTCOM_GEO keeps the legacy hand-tuned Gulf values AND the
  legacy indicator ids for history continuity). Fallback = CENTCOM_IRAN when
  no profile boards exist. Fresh problem ids start in learning mode (empty
  `warning_daily` history) by design.
- Two "home" concepts are DISTINCT on purpose: Home Location (You group,
  residence — forecast/local news/map center) vs the Mission Profile hub
  (own-force airfield — posture/METAR/SITREP). Both editors state this.

### Alerting (`/api/alerts/check` + the capture extension)
Out-of-app alerting with no cron/no push infra: the endpoint returns CURRENT
alert-worthy conditions with **stable ids** (force-protection RED,
life-threatening weather at tracked points, in-effect ordered departures, I&W
warning/alert) — callers dedupe by id, so the server keeps no per-client
watermark. Auth: session OR the capture bearer token. The extension
(`tools/x-auto-capture/background.js`) polls on a `chrome.alarms` cadence
(default 15 min, options-configurable) and raises OS notifications; seen-ids in
`chrome.storage.local`. Transport-agnostic — a future PWA/web-push pass reuses
the endpoint unchanged.

### Team state — crews against demand (`lib/crewState.ts` · `lib/crewStore.ts` · `/api/team/crew`)
The missing half of the north star (REVIEW §2), built to the decision taken
for it: **counts only, per qualification level, no names** — the `crew_state`
table has no name column by design (qual PK, label, total, crew_rest,
on_mission, dnif, other, note, sort, updated_by, updated_at). Availability
is DERIVED (total − outs) in the PURE, tested `deriveAvailability`; a row
whose outs exceed its total is flagged `invalid`, never clamped. **STALE
after 24 h** without an update (oldest row) — the posture line appends
"last updated Nd ago, confirm". `postureOf(fraction)`: ≥0.5 sufficient /
≥0.25 thin / else critical / unknown when nothing declared.
`postureAgainstDemand(summary, outlooks)` joins the squadron-wide
availability to the 7-day demand horizon per command and flags a
**mismatch** only when demand is rising against thin/critical crews — the
sentence the north star asks for ("CENTCOM demand likely to RISE — 2 of 8
crews available (thin) ⚠"). Shared + crew-maintained like `sitrep_limfacs`
(any allowlisted member updates counts, attributed by email; the DO keeps it
current). Surfaces: `CrewStateEditor` under Mission Profile in Preferences
(seed IP/AC/FP/LM rows, edit/remove, who-updated-when, stale banner); a
"Crews" strip + per-AOR line inside the Glance `DemandHorizonCard`; the
assistant's OE snapshot (`crew` block — "no crew counts declared — do not
assume crews are available"); the OE brief export section. Never sent to a
model except as that summary line.

### AIS transit counts at chokepoints (Economy E — `lib/chokepointAis.ts` · `lib/chokepointTransit.ts`)
What ships DO beside what people SAY. `Chokepoint.aisBox` (tight
[latMin, lonMin, latMax, lonMax] over the strait itself — NOT the wide
`radiusKm` used for events; none for the overflight pseudo-chokepoint) is
subscribed by the AISStream bridge on EVERY connection: `aisStream.subscribe`
now sends the home box (if a map asked for one) PLUS all chokepoint boxes in
one subscription, and `ensureChokepointConnection()` opens a chokepoint-only
subscription (never downgrading a live home one) from `getChokepointReads()`
— so counts accrue whenever the Economy tab, I&W sensors or demand horizon
run, not only when the Vessels layer is on. `chokepointAis.ts` keeps per-
chokepoint distinct-MMSI-today + trailing-hour sets and the **minutes
actually listened** (`noteAisListening` on open/close), upserts
`chokepoint_transits_daily (day, chokepoint_id, distinct_mmsi,
observed_minutes)` with GREATEST every ~3 min, and builds the baseline as
mean **distinct-per-observed-hour over prior days with ≥3 h coverage**.
`transitSignal()` (PURE, tested): `unconfigured` → `unknown` until ≥45 min
listened today (a low count from a short listen is not low traffic) →
`learning` until 5 observed days → `normal` / `suppressed` (≤0.6× own
normal) / `elevated` (≥1.6×). Attached at read time as `ChokepointRead.transit`
(the text/event read stays 15-min cached; transit numbers are live) with
`body.ais` status. Consumers: `ChokepointBoard` chip + expanded line;
`warningRules.chokepointState` — **suppressed lifts the text state one step
and adds confidence, never lowers; normal never clears a reported act**;
`demandHorizon` +8 (alone or on top). Limits stated on the board: counts run
only while the server process is up (a deploy resets the in-memory sets; the
DB row keeps the day's high-water mark). Vessels seen in chokepoint boxes
also enter the shared `vessels` map, so the Crisis map's Vessels layer shows
them too. Requires `AISSTREAM_API_KEY` (confirmed set in prod).
**ZERO is a dead feed, not an empty strait (2026-10-26)**: the China tile
read "Taiwan Strait: traffic SUPPRESSED — 0.0 vessels/h vs …" and that
lifted its Shipping instrument to watching — a dead sensor producing a
signal, the inversion of UNKNOWN ≠ clear. Two rules in `transitSignal`,
both tested: (1) `feedSilent` (set by `getChokepointTransits` when the
bridge listened ≥60 min and NO box saw a position in the trailing hour —
a feed-level fact) → every box reads `unknown` "AIS silent … the feed, not
the strait"; (2) a single box with 0 distinct vessels where its own normal
× hours listened ≥ `SILENT_AT_EXPECTED` = 3 (Poisson P(0) ≈ 5 %) → `unknown`
"a dead feed, not suppressed traffic". Below that expectation a zero is
ordinary variance and the ratio rule still applies. `chokepointState`
treats `unknown` as no AIS corroboration, so the ladder is untouched.

### I&W chokepoint indicator = the graded read (Economy D)
The chokepoint indicator on every AOI board (`chokepoint_interdiction`;
CENTCOM's legacy `hormuz_interdiction_signal`) no longer counts GDELT items
containing "clos"/"mine"/"seiz" substrings. `warningSensors` §5 now reads
`getChokepointReads([geo.chokepoint.id])` — the SAME 15-min-cached graded
`readActivity` the Economy tab's `ChokepointBoard` renders (modality act >
threat > analysis + UCDP/ACLED events near the point), so the board and the
indicator cannot disagree about the strait, and the duplicate GDELT query is
gone. `ProblemGeo.chokepoint` gained `id` (CENTCOM_GEO → "hormuz";
`problemFromSeed` → `cp.id`). The state mapping is a PURE rule,
`warningRules.chokepointState` (tested): reported act → active (confirmed
with own-source agreement); declared threat → watching (active with
agreement); analysis alone never passes watching and needs ≥2 pieces;
≥3 kinetic events with no interdiction text → watching; own-source-only caps
at watching; read unavailable → dormant + `health.live=false` (UNKNOWN ≠
clear). User-source corroboration goes through `readInterdiction` (the
interdiction grammar), never a bare mention. Provenance carries the `why`
and the lead headline.

### Economy: U.S. regulatory actions (`lib/federalRegister.ts` · `lib/regulatorySignals.ts`)
The Economy tab's missing data class — the sanctions / export-control /
tariff ACTIONS themselves, not news about them — from the **Federal
Register API** (`www.federalregister.gov/api/v1/documents.json`, keyless
JSON). Four parallel queries over a 45-day window (OFAC · BIS · USTR/ITC/CBP
with a tariff term · presidential documents with a sanctions/tariff term),
merged by document number, 6-h cache (the Register publishes daily), any
failed query named in `failed` and on the panel — an empty list never reads
as "no actions". `lib/regulatorySignals.ts` is PURE + tested: class by the
ISSUING AGENCY first (`AGENCY_CLASS` slugs), title vocabulary only for
ambiguous issuers; `instrumentOf` (Section 232/301, IEEPA, Entity List, SDN,
EAR/ITAR…); `countriesIn` word-bounded + adjective forms, with `-ian`
withheld after a final "r" (Niger ≠ Nigerian); `enrich`/`summarize`/
`regulatoryLines`. Surfaces: `RegulatoryBoard` on the Economy tab (class +
"touches watch" chips, ⚑ on rows naming a watched country) and a
`U.S. REGULATORY ACTIONS` block in the Economic Warfare Read prompt.
**U.S. side ONLY, by construction** — the panel and the prompt both say so;
foreign counter-measures still arrive via news. **Verified from production
2026-10-26**: all four queries 200; OFAC 48 and BIS 8 documents in 45 days,
but the two KEYWORD queries (trade, presidential) answered **0** — the
`conditions[term]` field is an Elasticsearch `simple_query_string` with AND
as the default operator, where **`|` is OR and a bare `OR` is just a word**
(a stopword, dropped), so "tariff OR duties OR …" meant every term at once.
Both terms now use `|`. The site's own search help documents the grammar:
`|` OR, `&` AND, `-`/`!` NOT, `"…"` phrase, `( )` groups, `=word` exact; the
API applies the same `TermPreprocessor`. `/api/markets/regulatory?diag=1`
(owner-only) runs the real queries from production and returns status +
count + snippet per query — a renamed agency slug shows there as a 400, a
broken term as a 0 beside non-zero agency-only queries. No new dep
(esbuild `0`).

### Preferences: sectioned + URL-addressable (`?prefs=<section>`)
`PreferencesDrawer` shows ONE section at a time — `activeGroup` ∈ mission /
you / connections / email / sources / ai — chosen from a **desktop left
rail** (220 px, each entry carries `groupSubtitle` so stale feeds / AI-off
are visible before opening) or the **phone pill row**; the drawer widened
to `lg:max-w-3xl`. The selection is written to the URL as `?prefs=<key>`
(`history.replaceState`, only while open; removed on close) and remembered
in `localStorage["prefs-active-group"]` (URL wins over memory). `TabShell`
reads `?prefs=` on mount → opens the drawer → fires `prefs:focus-group`; the
palette's `prefs:open` uses the same path. So a recommendation card can
deep-link to the setting it changes with a plain `?prefs=sources` href.
Implementation note: the old collapsible model is kept as a DERIVED view
(`openGroups` = exactly one true; `toggleGroup`/`openAndScrollTo` alias
`selectGroup`), so the six existing `<section id="prefs-group-…">` blocks
are untouched except for a `hidden` class when inactive. **The editors are one file each since 2026-11-04** —
`components/preferences/` holds `TagInput`, `NewsletterSourcesEditor`,
`NewsSourcesEditor`, `AIControlPanel`, `MemoryPanel`, `ThemeSelector`,
`HomeLocationEditor`, `AcledCredentialsEditor`, `TripsEditor` (plus the
older `MissionProfileEditor`, `TrackingPanel`, `CrewStateEditor`,
`PushSetupCard`, `SpectrumInline`) and `prefsOptions.ts`
(`LOCAL_FEED_OPTIONS`, `TIMEZONE_OPTIONS`); `PreferencesDrawer.tsx` is the
shell (sections, rail, save — 2,315 → 813 lines). The shell still owns the
form state; moving each section's state slice into its editor is the next
step if the shell grows again. The lazy-check passed after the split.

### I&W analyst annotations (2026-10-27, `lib/annotations.ts` · `lib/annotationStore.ts` · `/api/warning/annotation` · `AnnotationNotes.tsx`)
A dated NOTE on a board or on one indicator — what the analyst knows that
the sensors cannot ("the GPSJam gap is a known receiver outage, not
jamming", "exercise window Tue–Thu; expect lift"). Before this the board
had a decision log (a CALL with a horizon, scored later) and nothing for
the standing context a call is made in; the Ask pack read the sensors and
never the crew. The pieces, each the decision-log pattern:
- **`lib/annotations.ts` (PURE, client-safe, tested in
  `tests/annotations.test.ts`)**: `Annotation {id, problemId,
  indicatorId|null, note, by, createdAt, resolvedAt, resolvedBy}`;
  `validateAnnotationDraft` (a board, an optional string indicator, a note
  of ≥ `ANNOTATION_MIN_LEN` 4 and ≤ `ANNOTATION_MAX_LEN` 500 characters —
  the errors are the sentences the UI shows); `sortAnnotations` (open
  newest first, then resolved by resolution time); `latestOpenByTarget`
  (ONE open note per indicator, the newest, the board's own under
  `BOARD_KEY`); `recentlyResolved` (`ANNOTATION_RECENT_DAYS` 14);
  `annotationLines(entries, label, now, limit)` — the Ask-pack rendering
  (`- [LABEL] "note" — author, 2 d ago`, resolved ones marked, capped).
- **`warning_annotations`** (`lib/db.ts`; id PK, `problem_id`,
  `indicator_id` NULL, `note` TEXT, `by_email`, `created_at`,
  `resolved_at` / `resolved_by`; indexed by problem + time). SHARED per
  problem like `warning_decisions` and `sitrep_limfacs`, attributed by
  email. **Resolve is ONE-WAY and any crew member may do it** (the UPDATE
  requires `resolved_at IS NULL`; a note is a statement about a period,
  and closing it is a shared act); **delete is own-and-open only**. A
  dead store reads **NULL → the route answers 503 `unavailable`** → the
  board shows an amber "unavailable" chip and the Ask pack says "UNAVAILABLE
  this pass" — never "nothing noted" (a standing note on a known outage
  must not vanish on the day the database is down).
- **Route** `GET ?problemId=` · `POST {problemId, indicatorId?, note}` (422
  with the validator's sentence) · `PATCH {id}` (409 if already resolved)
  · `DELETE ?id=` (409 if not yours or resolved); session + email
  required. **UI** (`components/osint/AnnotationNotes.tsx`,
  `useAnnotations(problemId)`): a foldable "Analyst notes" block on every
  `ProblemCard` above the decision log (open count chip, board notes,
  indicator notes under their label, resolved-in-14-days fold, "✎ Add a
  board note"); every `IndicatorRow` carries a violet ✎ marker when it has
  an open note and a `NoteLine` + "✎ note" inside its details. Violet =
  yours, the ownership accent. The add box says it out loud: "shared with
  the crew · never changes a level".
- **Disciplines**: **a note NEVER changes a level, a state or a weight** —
  it is judgement beside the evidence, and the Ask pack labels it so
  ("the crew's own judgement, NOT sensor evidence; an open note is
  current") so the model cannot read it as an observation. Notes are not
  sent to any model but Ask. No sweeper: "open" is `resolved_at IS NULL`,
  "recent" is derived at read time. No new npm dep (esbuild `0`).

### Mission lines (2026-10-27, `docs/PLAN-MISSION-OBJECT.md` — the schema the operator fixed, then built)
The first model of the FLYING: until this every sensor answered "what is
the environment doing" and nothing could say what that meant for
Tuesday's line through OJAQ, because the app had never been told there was
one. The bound was decided BEFORE the design (the plan's §2, answered the
same day): a line is **a Zulu day, one of four airframes (C-17 / C-130 /
KC-135 / KC-46), the fields of interest in order, and planned |
execution — nothing finer**. The operator's words: "I don't want to
actually put real flight data in here. I want to keep it high level." No
label, no note, no crew, no times, no tails, no callsigns, no loads; the
horizon is 4 days, today included.
- **`lib/missionLines.ts` (PURE, client-safe, tested in
  `tests/missionLines.test.ts`)**: `LINE_AIRFRAMES`, `LINE_STATUSES`,
  `LINE_HORIZON_DAYS` 4, `LINE_MAX_FIELDS` 8, `LINE_KEYS` (the ONLY keys a
  line may carry); `validateLineDraft` REFUSES, by name, any extra key
  ("A line holds no “note”"), a token shaped like a callsign (RCH123), a
  tail (07-7177), a time (1400Z) or a load (40PAX) typed as a field, and
  anything that is not four letters or digits — the `/api/family/event`
  rule, at the write boundary, so the record cannot drift finer than the
  decision; `normalizeLineDraft` (upper-case, order kept, a turn keeps its
  repeat), `parseFieldsText`, the Zulu day maths (`todayZulu`,
  `addDaysYmd`, `julianOf`, `lineDayLabel` "Wed 28 Oct · JD 301"),
  `lineLabel` ("C-17 · OJAQ → OTBH" — the only label a line has, derived),
  `linesInHorizon` (a past line is never read), `runwayClassFor` (tankers
  need the heavy class).
- **`lib/lineRead.ts` (PURE, tested in `tests/lineRead.test.ts`)** — the
  join: one line in, one `LineRead` out from readings the app ALREADY
  holds per field — SITREP LEDs + closure state (`closure.now` → RED
  "field CLOSED now"; `next` → AMBER "closure scheduled …";
  `indeterminate` → AMBER LIMITED), force posture (the field's own base
  row, else its HOST COUNTRY's, said as such), the TAF turn (AMBER, only
  for today / tomorrow — the forecast reaches no further), runway
  capability vs the airframe's class (RED, "planning-grade, not an
  assault minimum"). Disciplines: **a line never changes a level** — a
  line through a red field is a red LINE READ, not a redder field;
  **UNKNOWN is a value** — no SITREP slot ("★ the field for one"), a field
  the line names but the read was not given, a dead source family
  (`unavailable`, named on every read) all read `u`, never green; drivers
  rank closure › runway › LED › posture › TAF, worst first; a quiet line
  says "absence of signal, not evidence of calm". `lineReadLines` is the
  prompt / Ask-pack rendering.
- **Store + route**: `mission_lines` (`lib/db.ts`; id · day · airframe ·
  fields JSON · status · updated_by · updated_at — no finer column EXISTS)
  via `lib/missionLineStore.ts` (a dead store reads NULL → 503
  `unavailable`, never "no lines"); `/api/mission-lines` GET (`?read=1` →
  `getLineReads`), POST (422 with the validator's sentence; a field the
  app cannot place through `resolveAirfield` still saves and the reply
  names it `unresolved`), DELETE — any allowlisted member, attributed by
  email (the `crew_state` model). `lib/lineReadAssemble.ts` (server,
  5-min cache, in-flight deduped, every family bounded): lines in the
  horizon × `assembleSitrep` (its 10-min cache) / `getForceProtectionCached`
  / `getTafOutlook(…, 30)` / `airfieldCapabilities`; no new fetch, no
  model call.
- **Surfaces**: **Lines · next 4 days** strip (on Glance until 2026-12-21; now on the **Calendar** tab, under the agenda)
  (`components/glance/LinesStrip.tsx`, under the status row): one row per
  line — LED · day + JD · airframe · the fields each with its own LED ·
  the lead driver · a Planned/Execution toggle · ✕; a row opens to the
  per-field drivers with a door to the field's SITREP (or the Track
  picker for a field without a slot); ＋ Line is a four-control form whose
  live validator is the same PURE one the route runs; an amber
  "unavailable" chip when the store did not answer; `lines:changed`
  re-reads. The **Ask pack** gets a "Glance › Lines (next 4 days)"
  section labelled as the crew's declaration, NOT a sensor; the **Morning
  Brief** prompt gets a YOUR LINES block (name a line only when its read
  is amber / red / UNKNOWN; never invent a time, tail, callsign or load);
  the **OE brief export** gets a Lines table (`OeBriefInput.lines`, null =
  UNAVAILABLE on the page).
- **Lines sit BESIDE the 7-day demand horizon, never inside its score
  (same day, "should lines be part of 7 day demand on glance? Crews and
  lines are deeply related")**. The horizon is a FORECAST of what the world
  may ask and the app scores its own forecasts against observed lift; a
  declared line is the crew's own COMMITMENT, and folding it into the
  score would make a RISE call verify because the app was told, not
  because it sensed. The relationship lives in the crews, the third leg:
  forecast demand × committed lines × available crews.
  - `linesByCommand(reads)` (PURE, `lib/lineRead.ts`): `LineFieldInput.aor`
    (placed by country then coordinates through `classifyAor` in the
    assembler) → `LineRead.commands` (a line through fields in two
    commands is committed into both; UNKNOWN left out) →
    `Record<aor, LineCommandSummary {count, worst, lead, lineIds}>`. **A
    command with no line is ABSENT** — `/api/demand-horizon` adds a
    `lines` key only when something is declared (`getLinesByCommandBounded`
    3 s, null when the store is down), so the card is byte-identical for a
    crew that never uses lines. On the card: an "N lines" chip with the
    worst LED on the command's row, a Lines paragraph in the open row
    ("the forecast is the world's; the lines are yours — beside it, never
    inside the score"), a count in the header line.
  - `postureAgainstDemand(crew, outlooks, labels, declared?: DeclaredLines)`
    gains a FOURTH, optional argument (`{total, byAor}`; absent / null /
    empty → the rule reads exactly as before, tested by deep equality).
    Two more mismatch triggers against thin / critical crews: lines
    declared in the command ("⚠ 2 lines declared against thin crews" —
    rising and lines together are one sentence), and lines exceeding
    AVAILABLE crews, named whatever the posture ("⚠ 7 lines declared
    against 6 available crews"). Squadron totals only — no per-line crew,
    which the operator declined. `PostureLine.linesDeclared`; the headline
    appends "· N lines declared this week". Only `/api/team/crew` passes
    it (the Glance card's crews line); `commandsAssemble` and `oeContext`
    call the three-argument form unchanged.
  - The reverse direction, plan §4's "context, not a driver":
    `LineRead.outlook` = the 7-day outlook of each command the line enters
    (`getDemandHorizonBounded(3 s)` in the assembler, skipped when cold or
    pending), rendered on the open strip row as "entering USCENTCOM —
    demand likely to RISE (7-day outlook, context not a driver)" and on the
    Ask / brief line as "· entering CENTCOM (demand likely to RISE)". It is
    never a `LineDriver` and never moves `worst` (tested).
- **The one-tap outcome and the `line_read_daily` series (2026-11-26, "proceed
  as recommended" — option 1 of three: one-tap outcome › status proxy ›
  skip).** A line can now say how it went: `flew | slipped | cancelled`
  (`LINE_OUTCOMES`). It is the line's VERIFICATION, never part of the draft —
  `LINE_KEYS` still refuses an `outcome` key on POST (tested), and it travels
  only through `PATCH /api/mission-lines {id, outcome}` (any other key 422),
  which `validateOutcome` allows from the line's day (today counts) back
  `OUTCOME_LOOKBACK_DAYS` 14; `null` clears it. Columns `mission_lines.
  outcome / outcome_by / outcome_at` (additive; attributed like every line
  write). **The forecast it scores**: `line_read_daily` (line_id ×
  observed_day PK; line_day, lead_days, worst + worst_rank, the amber / red
  driver KINDS, the lead driver text) written by `lineReadAssemble` from
  `readDayFrom` on every pass **where every source family answered** — a
  dead feed's UNKNOWN must not overwrite the day's real read, because the
  store is day-PEAK (a same-or-worse read replaces, `worst_rank` assigned
  last in the SET). The daily heartbeat now forces a line-read pass after
  the SITREPs so the series accrues on days nobody opens Glance; retention
  `pruneLineReads` (reads of unscored lines 120 d, everything 400 d).
  **Scoring** `lib/lineVerify.ts` (PURE, tested in `tests/lineVerify.test.ts`):
  `lineCall` = the read a line carried into its day from reads with lead 0–3
  days — `flagged` (any amber / red; the earliest lead it was flagged and the
  worst read's lead driver) · `quiet` · `unknown` (every read UNKNOWN — its
  own bucket, never quiet) · `unread` (no record — never scored);
  `verifyLines` → flagged / quiet × went-bad tallies, and past
  `MIN_SCORED_FOR_RATE` 10 judged lines the base rate, **caught** (share of
  bad lines the read flagged), **false alarm** (flagged lines that flew), the
  median days ahead a bad line was first flagged, and per driver KIND the
  bad rate and its lift over the base rate (`MIN_PER_KIND` 5, else
  "forming"). The app scores its OWN reads against the crew's observation —
  annotation only, nothing re-weights. **Surfaces**: `GET /api/mission-lines
  ?outcomes=1` → `getLineOutcomes` (awaiting lines with their call +
  `verify`); the Glance Lines strip's **"How did these go?"** block (one row
  per past line without an outcome: day · line · what it read before the
  day · Flew / Slipped / Cancelled; a tap removes the row) and a folded
  **"How the line reads have done"** line; the Ask pack adds the scoring as
  its own surface (tallies said as tallies). Verified in headless Chromium
  with routed fixtures (the PATCH sent, the row left, the fold opened).
- Not built (plan §6): alerts on a line read, lines as a second
  VERIFICATION target for the demand horizon (the outcomes now exist to do
  it — a flown line counts as lift into each command it enters — once a
  month of them is on record), a per-line map, the command board mark. No
  new npm dep (esbuild `0`).

### Indicator calibration (`lib/indicatorCalibration.ts` — the decision log feeding back)
REVIEW §3.2. `warning_decisions` already records calls against a problem and,
optionally, ONE indicator; once enough are scored the hit rate is per
indicator. `calibrateIndicators(entries)` (PURE, tested) groups scored
entries by `indicatorId` (whole-board calls are excluded — they say nothing
about any one indicator; unscored entries are not evidence), applies the
board's `MIN_SCORED_FOR_RATE` floor PER INDICATOR, and returns a verdict with
its evidence sentence: `downweight` (< `DOWNWEIGHT_BELOW` 0.4), `earning`
(≥ `EARNING_AT` 0.7), else `forming`. Ambiguous outcomes are reported, never
counted either way. Returned as `calibration` on `GET /api/warning/decision`
and rendered inside `DecisionLog.tsx`: proposals always visible ("N to
re-weight" chip on the header), the full table folded. **Nothing re-weights
automatically** — taxonomy weights are untouched; the board proposes, the
analyst disposes, same rule as the watchlist drop suggestions.

### Open-tracking beyond news (`surface_opens` · `lib/openSignal.ts` · `/api/opens`)
REVIEW §3.3. `article_prefs` recorded news opens and nothing else did. Now
opening a **SITREP base**, an **I&W board** or a **Regional country** fires
one fire-and-forget POST (`lib/noteOpenClient.ts`, throttled 60 s per item
per page, `keepalive`) into `surface_opens` — per user, counts only, no
legacy `''` rows (the table postdates the multi-user split, so reads are an
exact-email match). The surfaces are exactly the palette's entity kinds
(`base` / `board` / `country`) so a row keys straight to a palette id.
`lib/openSignal.ts` (PURE, tested): `openBoosts` = recency-decayed opens
(half-life 30 d) × 4 points, **capped at 20 — below the smallest positive
token score (30)**, so a boost reorders matches but can never manufacture
one; the same boosts order the empty-query **"You open these"** group
(`CommandGroup "recent"`), after navigation/actions. The palette is the
first and only consumer; hooks live in `WatchPane` (strip clicks +
`watch:focus`) and `GroundTruthTab` (rail click + `regional:select`).

### "Watch" renamed (REVIEW §4.2 — labels only)
The Crisis map's curated disaster list is **⚠ Significant disasters**; the
force-protection board and its two Preferences sections are **Force posture**
(was "Mobility Watch"). **Watchlist** (search terms) and the I&W **watch**
level keep their names. Identifiers were NOT renamed (`forceWatch`,
`ForceWatchBoard.tsx`, `isSignificant`) — older notes above still say
"Mobility Watch" when they mean the Force posture board.

### Glance world clocks (`lib/worldClocks.ts` · `components/glance/WorldClocks.tsx`)
A clock row under the Glance greeting, above the status row: **New Jersey
(America/New_York) · Moscow · Tehran · Amman · Beijing (Asia/Shanghai) ·
Zulu** by default (`DEFAULT_CLOCKS`), **always rendered west→east by CURRENT UTC offset** (`renderClocks` sorts by `utcOffsetMinutes` — DST moves and user-added zones slot in by themselves; ties keep declared order; an invalid zone goes last). Design = the "big digits" option the
user picked from `docs/mockups/clocks.html` (rendered to
`docs/clocks-options.png`): one tile per zone, UTC offset above, the time as
the largest numerals on the page, label + weekday/☀☾ BELOW the time; night
tiles recede, Zulu glows emerald with a `Z` suffix, the device's own zone
gets a sky border. Grid is RESPONSIVE — `grid-cols-3 sm:grid-cols-4 lg:grid-cols-6` for the six defaults (a forced six-up grid overflowed the digits on a phone); digits step 24→26→30 px with the breakpoints; tiles are `min-w-0 overflow-hidden`. PURE + tested: `renderClock(nowMs, def,
deviceTz)` derives everything with Intl from ONE instant (time, weekday,
`dayOffset` ±1 vs the device's calendar day, day/night by local hour,
`utcOffset` incl. half-hours like Tehran's UTC+3:30; an invalid zone renders
`--:--` and `valid:false`, never throws). Client-only render (same hydration
rule as the greeting), ticks on the minute boundary so all clocks flip
together. "edit" adds/removes zones (datalist of common IANA ids, validated
via `isValidTz`) and persists per browser in `localStorage["glance.clocks"]`
— not cross-device on purpose (trivial, and the default set is the point).

### The clock wall on OSINT too (2027-01-01, "I want the clock wall from the glance page to be at the top of the OSINT page too")
`WorldClocks` is mounted at the top of the OSINT tab, above its header, as
well as on Glance — the same tiles, YOU / HOME tags and auto TDY tile, and
the same per-browser list (`localStorage glance.clocks`). Both tabs stay
mounted, so a `persist` / auto-TDY toggle fires a window `clocks:changed`
event and every mounted wall re-reads the list (an edit on OSINT shows on
Glance at once). The zone datalist id comes from `useId()` so two walls
never share one. Verified in headless Chromium (desktop + phone, above the
OSINT header, no overflow, an add on OSINT visible on Glance).

### Glance clocks carry the part of the day (`phaseForHour` · `DAY_PHASE_ICONS`)
Each clock tile shows where in the local day that place is, two ways: a
lucide glyph in the top-right corner (Sun / Moon / Sunrise / Sunset from
`lib/icons.tsx DAY_PHASE_ICONS`) and the tile's **sky** — day on neutral
slate, night receding into indigo-black, dawn and dusk warming the top edge —
plus the word under the weekday. `phaseForHour(hour)` (PURE, tested) bands
the clock hour: night 20–04, dawn 05–06, day 07–17, dusk 18–19. Deliberately
by hour, not by sunrise tables: the question is "their day or their night",
and a planning-grade band is what a glance can read. `isNight` is now
`phase === "night"`. Zulu's emerald and the device zone's sky border keep
priority over the phase border; the sky still shows the phase underneath.
The Morning Brief section moved to sit **directly under the clocks** (still
a collapsible), ahead of the status row, by request.

### Glance layout pass (from `docs/mockups/glance-proposed.html`, approved 2026-09-29)
Five changes, all presentation: (1) the header's since-you-looked chips
(new stories / priority email / signals) are GONE — they duplicated the
status tiles; `newStories`/`newEmails`/`osintSignals` still feed the radar
metrics. (2) The brief card has two states. **FOLDED** it is one line on
desktop (`line-clamp-1`, two on a phone via `line-clamp-2`) with the
generated time, a "▸ N points" toggle and the Full brief / Digest buttons,
so the status row never moves. **OPEN (the default)** it is a real
overview: the full headline untruncated, then **Key developments** (≤5)
and **Suggested focus** (≤4) side by side on desktop; schedule / stories /
trends / connections stay in the modal. The first cut of this pass made
the folded one-liner the whole card (headline + ≤3 focus bullets behind a
toggle), which the user read as "my brief is just 2 lines now" — the
model was still writing the full brief; only the Glance rendering had
shrunk. Fold state is `localStorage["glance.briefOpen.v2"]` — the key was
bumped so a fold remembered against the old one-liner does not hide the
new overview. (3) A
**Tasks tile** (violet, the ownership accent) in `StatusRow`: `tasks={{due,
overdue, asks}}` from Glance's `dueTasks`/`overdueTaskCount` and the email
rows in `urgent`; overdue turns it red; click → Calendar. (4) The Posture
tile no longer says "changed today" — the Δ card beneath lists every
change. (5) **Needs You Now** was lifted out of the two-column body to sit
directly under the OE delta, above the demand horizon: what moved → what
needs your hand → where demand is going → the wider picture. The status
grid is `grid-cols-2 sm:grid-cols-4 lg:grid-cols-[repeat(auto-fit,
minmax(140px,1fr))]` so seven or eight tiles share the row on desktop and
pair up on a phone. Order on Glance is now: header → clocks → brief →
StatusRow → OeDeltaCard → Needs You Now → DemandHorizonCard → Global Reach
→ two-column body (Breaking, Today, Tomorrow, …). `hero.html` mirrors it.
**Current order (2026-11-25, by request):** header → clocks → where you
are → brief → Today / Tomorrow → RIGHT NOW (StatusRow) → **On your radar**
(moved out of the body's right rail to sit directly under the status row,
full width, its counts in a 1/2/3-column grid) → OeDeltaCard → Needs You
Now → DemandHorizonCard → Global Reach → body (one column now the rail is
gone: posture moves, breaking, …) → **Lines** → **Alerts on this device**
(both moved to the end — used least). `hero.html` was not re-rendered.
**Superseded 2026-12-21** (Glance redesign phase 1, below): On your radar,
OeDeltaCard (What moved), DemandHorizonCard and Lines are off Glance. Order
now: header → clocks → where you are → brief → Today / Tomorrow → RIGHT NOW
→ Needs You Now → Global Reach → posture moves → breaking → Alerts on this
device.

### Glance walkthrough fixes (2026-10-05, `docs/REVIEW-2026-10.md` G1–G15)
Built from the operator's first-startup user story. The load-bearing pieces:
- **One zone rule** — `lib/effectiveZone.ts` (PURE, tested): `resolveZone`
  = pinned › **active trip** › device › saved pref › default. A declared TDY
  is a stronger statement of "where I am" than a laptop clock that was never
  changed (a 10:00 Amman event read "3:00 AM"). `/api/zone` (device zone in,
  effective zone + source + label + trip out; `ensureTripTz` fills the
  never-populated `trips.tz` from Open-Meteo `timezone=auto`, once, written
  back) → `lib/zoneClient.ts` (`useEffectiveZone` hook, `zoneForRequests()`
  for the brief POSTs, 10-min client cache). Glance Today/Tomorrow bucket in
  that zone (`ymdInZone` / `zoneDayStartMs` / `zoneDayEndMs`) and **every
  time carries its zone label**; the row tooltip gives the device time too
  when the zones differ. `/api/briefing` resolves the SAME rule (trip
  resolved before the cache check because it decides the day) and the
  prefetch + modal send the effective zone, so the rail, the cache key and
  the prose agree.
- **Zulu is always the far-left clock** (`isZulu`, any UTC spelling); the
  rest stay west→east.
- **Today / Tomorrow moved under the Brief** (two-up grid, zone note in the
  Today header) — they sat at the bottom of the rail.
- **Status row** (`StatusRow.tsx`): labelled "RIGHT NOW"; each feed fetched
  by its own `useFeed` (a slow route holds only its tile; `pending` demand /
  spectrum re-asked at 10 s up to 3×); order Posture · Bases · I&W · Spectrum
  · Demand · **Alerts** · Tasks · Family; Tasks/Family tooltips list the
  items (`tasks.items` / `askItems`, family lapsed+dueSoon with days); the
  Posture tile lands on `postureTarget()` (`lib/postureTarget.ts`, PURE,
  tested: escalated-today RED › non-chronic RED › RED base › worst) via
  `regional:select`; Spectrum names the board it opens.
- **`watch:focus {kind:"iw", id}` now lands on THAT board**: `WatchPane`
  keeps `iwFocus` and `WarningBoard` takes `focusProblemId` (scroll +
  4-s sky ring on `#iw-board-<id>`, `onFocused` clears).
- **`/api/demand-horizon` is bounded** (`getDemandHorizonBounded(8 s)` →
  settled body, else last body `pending`, else stub; skill within 4 s) —
  the tile sat on "loading" because the route awaited the bare fan-out.
- **High-priority email lives in "Your actions"** (violet, under the tasks)
  — it is yours to answer, not world state; the world list is weather /
  disasters / posture / OSINT only.
- **Brief force line says the direction**: "(ESCALATED from GREEN
  yesterday)" / "(EASED from RED yesterday)" via `isWorse`.
- **Markets block on Glance CUT** (`marketsWatchlist` prop gone from
  GlanceTab/TabShell; the pref and its editor remain for the Economy tab).
- `lib/exports.ts` schedule heading is "Schedule — today & tomorrow" (the
  section always carried both).
- **Global Reach "mine"** (G9): rows whose text names the declared hub /
  spokes (label, ICAO, country — `/api/mission-profile`, 10-min client
  cache) or the active TDY label get +200 and a violet `mine` chip, and are
  never folded into a category group.
- **OE brief opens in a tab** (G13): `lib/oeBriefViewer.ts` (PURE, tested)
  wraps the zero-JS render in a toolbar — Download HTML (the CLEAN file,
  carried as a JSON literal so the saved file is byte-identical and still
  script-free), Print / save as PDF, Close; hidden in print. The tab is
  opened INSIDE the click (popup blockers) and filled when the snapshot
  lands; refused → plain download. `oeBriefExport.ts` layout: masthead AO
  as a compact list (`splitMissionSummary`), stale note explained, BLUF one
  line, alerts grouped by family (`alertKindOf`, from the title — rows carry
  no kind), board drivers as bullets. `missionSummaryLine` now reads
  "Declared AO —" (role-neutral; it is also the AI context line).
- **Posture moves** (G11): `lib/postureMoves.ts` (PURE, tested) reads
  articles + newsletter bullets for force MOVEMENT — deploy / surge /
  mobilize / reposition / exercise / withdraw — PHRASES behind a force-noun
  gate (a software "deploys" never matches), actor by proximity (the named
  force nearest BEFORE the phrase; `US` is matched case-sensitively so the
  pronoun never is), AOR from region phrases then country names with the
  mover's own name stripped ("Russia deploys bombers to Venezuela" →
  SOUTHCOM), one row per (kind, actor, AOR) with distinct-source
  corroboration and a falsifier per kind. `lib/postureMovesAssemble.ts`
  (server, 15-min cache, bounded `getPostureMoves(maxWaitMs)` → `pending`)
  sweeps the defense/strategic/overview RSS + one GDELT query →
  `/api/posture-moves`; Glance's **Posture moves** panel (above Breaking)
  merges that with the client's own reading (`mergePostureMoves`). Demand
  horizon: `DemandInput.moves` → source `move` (base deploy/surge 14,
  mobilize 12, reposition 8, exercise 4, withdraw −8; ally ×0.6 / other
  ×0.5; single source ×0.6; decay 1 / 0.6 / 0.25 at 2 / 7 / 14 d;
  `MOVE_CAP` 30 per AOR) — reporting can never dominate observation.

### News tab rebuilt (2026-10-05, `docs/REVIEW-2026-10.md` §2 N1–N11, all four decisions yes)
- **Two views, Threads first.** `NewsShell` views are `threads` (landing) and
  `read`. The Read view stays hidden-mounted so the feed loads (Threads
  needs the articles). **Cost rule**: `/api/threads` is still day-cached by
  article hash, and now capped at `THREADS_MAX_GENERATIONS` = 3 model calls
  per day (`thread_sessions.generations`, additive column; `saveSession`
  increments on upsert) — past the cap the day's last session is served
  with `capped:true` and the header says "day's last read". `?refresh=1`
  (↻ Regenerate) is the only way past it. The response also carries
  `previous` (the most recent session before today, `getPreviousSession`).
- **History folded in** (`ThreadHistoryPanel.tsx` DELETED): `MovingRail.tsx`
  (labels 7/14/30/60 d → `movingGroups`: sustained → rising → re-emerging →
  steady → fading, each with run + sparkline; past days; search),
  `LabelDrawer.tsx` (label timeline / search results), and the cards'
  trajectory. `/api/thread-history` is unchanged.
- **`lib/threadTrajectory.ts` (PURE, tested)**: `threadRun` ("3rd day" /
  "new today" / "back after 18 d" — never a guessed run), `sparkCells`
  (14 calendar days, null = no session), `threadDiff` (sources added /
  dropped, trend move, vs the previous session's same-label thread),
  `throughLineDiff` (new / moved / unchanged / dropped), `splitAmc` (an
  explicit `amc` field wins; else the LAST sentence naming mobility is
  lifted out of the summary), `threadDoors` (board label words ≥ 4 letters
  excluding command names; chokepoint keywords; cap 3), `movingGroups`,
  `threadDocMarkdown` (Latest section replaced; the Trace list gains ONE
  stop per date — re-saving a day replaces its stop; `parseThreadTrace`
  reads it back). `NewsThread.amc` is new (prompt field + `threads.amc`
  column, additive); older rows fall back to `splitAmc`.
- **Thread actions** (`lib/threadActions.ts`, client fetch helpers): Ask
  (seeds `assistant:open`), Save to Docs (`/api/documents/titles` → PATCH
  the existing "Thread: LABEL" doc or POST a `thread`-typed one), Follow
  (`/api/osint/watchlist-suggestions` add/remove — owner-only route; the
  watchlist already pins ⚑ and feeds Glance/alerts), door chips (board →
  `watch:focus {kind:"iw"}`; chokepoint → Economy tab).
- **ONE assistant** (`NewsChatPanel.tsx` + `/api/news-chat` DELETED;
  `ChatRail` no longer used on News). `/api/chat` accepts `threads`; on a
  `news*` surface it takes 40 articles with summaries + 30 newsletters +
  the threads block, and the cacheable identity gained the analyst's lines
  (explain / connect / strategic context / remember more-less-of). Plumbing:
  `NewsShell.onThreadsChange` → `TabShell` → `FloatingAssistant` →
  `ChatPanel.threads` → body. `NewsAssistantCard` on the rail seeds it. The
  `news_chat` AI-feature key is left in place (harmless; ledger history).
- **Read view**: `lib/newsLanes.ts` (PURE, tested) — `laneFor` = depth by
  `DEPTH_SOURCES` or body ≥ 900 chars › now (curated-critical ids) › rest;
  `groupMovers` (rising by velocity, new by count, fading); `threadForArticle`.
  `NewsFeed` renders two lanes + "Everything else" folded; category tabs are
  chips (secondary filter); `TrendStrip` is grouped and a chip FILTERS the
  lanes (`onPick`); `NewsCard` shows the thread badge. Curation now runs
  regardless of the chip (it feeds the "now" lane); `onCuratedChange` reports
  the ids up for the Threads view's lane tags.
- **Newsletter queue** (`lib/newsletterQueue.ts`, PURE, tested): per-source
  counts, oldest age, **Catch me up** (= `digest:open`), **Clear queue**
  (= hide all, the digest has read them), and by default only EARNED rows
  (`queueReason`: watchlist hit › thread match on the label's words ≥ 3
  letters minus a stoplist › kept pin) with the reason chip; "show all"
  reveals the routine rest. The never-opened-series prompt moved to the
  footer ("review ▾").
- **N11**: `/api/briefing` gets a RISING THREADS block from
  `getLatestSession()` (today or yesterday); Glance's Breaking & critical
  panel leads with a "🧵 Rising threads" row (sessions, 2 d).

### "Thread analysis failed" (2026-10-25) — the Threads read is background + fallback, and model-JSON parsing is one enforced door
The News landing view showed "Thread analysis failed" from time to time.
Analysis of `/api/threads` found four ways the same box appeared, all
of which collapsed into one catch-all that logged the detail where nobody
reads it:
1. **The reply was cut off.** `max_tokens` was 4,096; eight threads with a
   600-char summary, a 300-char headline and an AMC line run 2,500–3,500
   tokens and a verbose day overran it. The route parsed with bare
   `JSON.parse(extractJsonObject(raw))`, which THREW on the missing tail —
   the exact failure `salvageJsonObject` was written for three weeks
   earlier, applied to one route while the rule lived only in prose.
2. **A transient API failure** (529 overloaded, 429, a connection reset, the
   300-s SDK timeout) after its one retry.
3. **The handler awaited a 60–120 s Opus call on the request path** — the
   pattern every other long read had already been moved off (the bounded-
   wait / `pending` contract) — so any gateway or connection limit turned
   a running read into an error the browser could only call "failed".
4. **No fallback**: the day's earlier read and yesterday's session were in
   the database and the view showed a red box instead of either.
What changed — keep all of it:
- **`lib/aiJson.ts` `parseModelJson(raw)` is THE door** for a model reply
  that should be one JSON object: fences stripped, a cut-off reply repaired
  (`salvageJsonObject`) with `truncated: true`, and `ModelJsonError`
  (`empty` / `not-json`) THROWN when nothing object-shaped survives — so a
  caller that gates success on a parsed reply (the Family digest marks mail
  read only after one) keeps that guarantee. All seven call sites use it
  (threads, digest, news/curated, sitrep/read, gmail/convert, family,
  household). **`tests/modelJsonDiscipline.test.ts` scans `app/`, `lib/`
  and `components/` and FAILS the suite on any bare
  `JSON.parse(extractJsonObject(`** — the rule is a build failure now, not
  advice.
- **`lib/modelFailure.ts` `classifyModelFailure(err)`** (PURE, tested) names
  the CLASS of a failed model call — timeout · overloaded · rate-limited ·
  api-error · network · cut-off · not-json · empty — in one sentence safe
  to show (never the raw message, which carries request ids and hosts), with
  `transient`. Use it in every model route's catch so "it happens from time
  to time" is attributable.
- **`lib/threadsParse.ts` `parseThreadsReply(raw, validIds)`** (PURE,
  tested in `tests/threadsParse.test.ts`): the shape rules out of the route
  (labels upper-cased, unknown trend → stable, foreign ids dropped, id-less
  threads removed) over `parseModelJson`; a reply cut mid-array keeps the
  threads it finished. `MAX_OUTPUT_TOKENS` = 6000.
- **`/api/threads` follows the latency rule**: the generation runs in the
  BACKGROUND keyed by the article hash and coalesced (`inflight`), the
  request waits `WAIT_MS` = 20 s and otherwise answers **202 `{ pending }`**;
  `saveSession` persists the result when it lands so the next poll takes it
  from the day's cache even if the browser that started it is gone. A thrown
  generation is held in `lastFailure` for 60 s (polls get the reason, not a
  re-spend; ↻ Regenerate retries at once). **The read never blanks**: a
  failure answers the day's last read, else yesterday's, flagged
  `fallback` + `fallbackReason` (+ `fallbackDate`), 200 — only with no read
  at all does it answer 500, and then with the reason. A reply that parsed
  to zero threads is treated as a failure (never cached as an empty day).
  `truncated: true` rides a repaired read.
- **`NewsShell.fetchThreads` polls** (8 s, ≤20) on 202 showing the server's
  note under the skeleton, names the HTTP status when a reply is not JSON
  (the gateway), and after a fallback retries ONCE past the 60-s hold.
  `ThreadsView` shows amber "last good read · <date> — fresh read failed:
  <reason>" and "partial read — a thread or two may be missing" badges.
No new npm dep (esbuild `0`).

### "axios.com is set but never shows up or gets marked read" (2026-11-02) — newsletters: bounded fetch, named failures, batched writes
`/api/newsletters` fired EVERY rule × account search at once (rules ×
accounts × up to 8 `messages.get`), past Gmail's per-user rate limit, and
each search's error was swallowed by `.catch(() => [])` — so a refused
source read as "no mail this week": not shown, not marked read, nothing
said. A high-volume sender (Axios) is the likeliest to land in the refused
part of the burst. Fixes, keep all of them:
- **Bounded fan-out**: `runLimited` (`lib/concurrency.ts`, PURE, tested —
  order kept, ≤`limit` in flight) at `FETCH_CONCURRENCY` 3, and one retry
  after 1.5 s on a rate limit (`lib/gmailErrors.ts` `gmailFailure` /
  `isGmailRateLimit`, PURE, tested: 429 OR a 403 whose reason is
  rateLimitExceeded / userRateLimitExceeded / quotaExceeded — Gmail uses
  both; only the class and Gmail's reason word are repeated, never the
  message).
- **A refused source is NAMED**: every response carries `failed: [{source,
  label, account, reason}]`; `NewsletterSection` renders it amber ("Not
  read this pass: AXIOS — Gmail rate limit … UNKNOWN, not "no mail"") above
  the queue, or alone when the queue is empty. Its mail stays unread in
  Gmail and is retried on the next load.
- **Mark-read is one `batchModify` per account** (`markAsReadBatch` in
  `lib/gmail.ts`, chunks of 1,000, returns the ids that failed);
  `markAsRead` (the per-id path other features use) now runs 10 at a time
  instead of all at once. Emails are de-duplicated by id across rules.
- **Summaries are batched** (6 per call, 2 calls in flight, 2,048 tokens,
  90-s timeout, one retry) and parsed through **`parseModelArray`**
  (`lib/aiJson.ts`, the array twin of `parseModelJson`: a cut-off array
  keeps the items it finished; never throws). Before, one call summarised
  everything and a reply cut off by `max_tokens` threw in a bare
  `JSON.parse`, blanking every summary — and since only summaries WITH
  bullets are cached, the whole set was re-sent on every load. Returned ids
  are validated against the batch.
- **`GET /api/newsletters?diag=1` (owner-only)** runs each enabled rule's
  query per account WITHOUT summarising or marking: query, count, unread,
  three sample (from, subject, date, unread); a rule with 0 in 7 days also
  gets a 30-day probe and a bare-word probe (`from:<word>`) that shows the
  real sending addresses — a rule value that does not match the From line
  shows there. It also reports the 12-rule cap and whether the second
  account is connected (its mail is read only on a browser holding the
  secondary cookie).
- **Mark-read failures are named (same day, "Axios still shows 3 unread")**:
  the batch was fire-and-forget and a refused batch vanished. It now starts
  with the fetch and is awaited before the reply; `unmarked: [{account,
  count}]` rides every response and `NewsletterSection` shows "Gmail refused
  to mark N in the 2nd account read — left unread there". The 2026-11-04
  diag's unread Axios / War.gov rows were most likely NOT a refusal: the
  second account's mail is read and marked only on a browser that holds the
  secondary cookie (the phone does not) — the next load on that browser
  marks them, and if it does not, the new line says so.
- Reminder: the Read queue shows only EARNED rows (watchlist / thread /
  kept) by default — a routine newsletter that WAS read and marked is
  behind "show all N ▾", and in the digest.
No new npm dep (esbuild `0`).

### Newsletters reviewed by topic (2026-12-18, "I get a lot of individual newsletters — can we make my review more efficient?"; mockup `docs/mockups/newsletter-review.html` → `docs/newsletter-review.png`, option A built, topic view default)
The News › Read queue now has a **Topic / Day / Issue** switch (Issue = the
old one-row-per-newsletter list, with "show all" and "≡ bullets"); the
choice follows the user (`UI_KEYS.newsletterView`, localStorage `nl-view`).
No model call — the summaries the newsletter route already writes.
- **`lib/newsletterGroups.ts` (PURE, tested in `tests/newsletterGroups.test.ts`)**:
  the unit is the BULLET. `topicForBullet` files each one under the first
  watchlist term it names (`namesTerm`: word-start bounded, demonym / plural /
  possessive endings allowed — "Iranian", "China's"; never "Tirana"), else
  the first thread (`matchesThread`, `queueReason`'s own rule), else — when
  the bullet names nothing — the topic its ISSUE'S SUBJECT names (`via:
  "subject"`, shown), else **Everything else**. A bullet naming two terms is
  filed ONCE under the first in watchlist order with the rest as `also`
  (decision 2). `groupByTopic` orders watchlist → threads → Everything else,
  newest point first; bullets of DIFFERENT issues saying the same thing merge
  (`sameStory`: ≥ `DUP_THRESHOLD` 0.6 of the shorter bullet's meaningful
  words, ≥ 4 of them) into one point "×N issues"; a bullet-less issue is one
  point keyed `<id>#s`. `groupByDay` buckets issues by the calendar day in the
  effective zone (TDY aware), newest first, "Today · …" / "Yesterday · …",
  undated last.
- **Seen state** (`bulletKey` = `<issueId>#<index>`; `UI_KEYS.newsletterSeen`
  + localStorage `nl-seen`, pruned to issues still in the list): Done on a
  topic / day, ✓ or `x` on a point marks its keys seen; **an issue leaves the
  queue only when EVERY one of its bullets is seen** (`issueFullySeen`,
  decision 3) — it is then hidden exactly like × (synced through
  `newsletter_prefs`), unless kept ★. A 20-s **Undo** strip reverses the last
  action (seen keys and any issue that left). Restoring a removed issue in the
  Issue view clears its seen keys. Done on an OPEN group sends the "opened"
  feedback for its issues (once per session per issue) — without it every
  series would read as never-opened and the quiet-series prompt would offer
  to hide them all; a folded Everything else sends nothing.
- **UI** `components/news/NewsletterReview.tsx`: topic groups with bullets
  open, the topic word highlighted, each point's source line (badge · subject
  · age) and ☆ save (`/api/saved`, type `newsletter-bullet`) / ↗ Gmail;
  Everything else folds by default and, opened, lists its points under their
  issue. Day view: one block per day with every issue's bullets and its topic
  chips (routine marked), "✓ Done with this day". Keyboard in the Topic view
  (only while News › Read is on screen, never in an input or dialog): j / k
  move, x point seen, X topic done, s save, o open, Enter fold. Verified in
  headless Chromium against the build with a routed fixture (grouping, merge,
  also, folds, save, Done / Undo, issues leaving only when fully read, day
  view, persistence, a seen set from another device, phone width).
No new npm dep (esbuild `0`).

### Calendar tab rebuilt (2026-10-05, `docs/REVIEW-2026-10.md` §3 C1–C9, all three decisions yes)
The tab is a container, `components/calendar/CalendarTab.tsx`, that OWNS
tasks, contacts, family dates, trips, dismissals and the mail-dates feed,
and hands them to a controlled `CalendarPanel` (left) and a controlled
`KeepInTouchPanel` + `TasksPanel` rail (right, `lg:w-80 xl:w-96`, no
collapse — `CalendarRail.tsx` is deleted; the groups fold instead, Later
and No date closed by default). `TabShell` renders `CalendarTab` and keeps
`onTasksLoaded` so Glance's task counts are unchanged.
- **Don't miss** (`lib/calendarDontMiss.ts`, PURE, tested): ONE list across
  the three sources that each kept their own overdue state — family
  deadlines (late / due today, `handled` excluded), tasks (late / today /
  within 7 d), keep-in-touch (never / overdue / due). Sorted late → today →
  week, most-late first; each row carries its source and its own actions
  (family: ✓ done = `PATCH /api/family {state:"done"}` for deadlines, else
  open Family; snooze 7 d; task: done / tomorrow; people: contacted /
  schedule a check-in tomorrow 09:00). `todayCounts` feeds the Today strip
  chips. **Past-due family items LEAVE the agenda** — a calendar that opens
  on last Thursday reads as broken.
- **Agenda starts today** and family rows are **deduplicated at render**
  (`dedupeFamilyDates`: same date + kind + title-token overlap ≥
  `MERGE_OVERLAP` 0.6 → one row, "×N mentions", shortest title, late/soon
  tone beats handled). The STORE keeps every extraction on purpose (its key
  is message + title, so one deadline in three newsletters is three rows
  and each can be marked done by its own source). Family horizon on the
  agenda is `AGENDA_FAMILY_HORIZON_DAYS` = 45; rows render as a dashed
  violet register with the kind glyph and a "Family →" door.
- **Dates in your mail** (`lib/mailDates.ts`, PURE, tested): the email
  triage's Haiku call returns ONE more field, `dates` (max 3 per email:
  `when` ONLY for an unambiguous calendar date, `whenText`, `what`) — the
  Family-proposals trick, same call, never a second call. **Never a guessed
  date**: `normalizeMailDates` keeps `when` only as `yyyy-mm-dd` or
  `…Thh:mm`; a relative phrase (even one the model put IN `when`) survives
  with `when: null` and renders "Open email", never "＋ Event"; past and
  >400-d dates are dropped. Cached beside the classification
  (`email_classification_cache.dates JSON`, additive) so a cached triage
  carries its dates. Panel actions: ＋ Event (`POST /api/gmail/convert`
  mode create with `eventPlanFor` — all-day for a bare date, 30 min for a
  timed one — and `plan.timeZone` = the effective zone; the route takes a
  valid `plan.timeZone` over the pref), ＋ Task (`POST /api/tasks`, notes
  "From: subject"), Open email, ✕ dismiss (UI state
  `calendar.mailDatesDismissed`, cross-device). The panel reads the Email
  tab's already-loaded mail via `clientCache.peek("gmail:emails")` — it
  never fetches Gmail itself.
- **Effective zone everywhere** (C6): the agenda buckets days with
  `ymdInZone` in `useEffectiveZone()`'s zone; every timed event shows its
  zone label and the device time in the tooltip when they differ; the Today
  strip names the zone and its source (pinned / trip / device).
- **Today strip** (C7): zone, TDY chip, up to 3 of today's events, counts
  (overdue tasks / family due / check-ins). **TDY chips** (C9,
  `tripChipFor` → "TDY · Amman — day 5 of 9") on the day headers inside a
  trip, from `/api/trips`.
- **"Could not add the event" (bug report 2026-10-07)**: `/api/gmail/convert`
  wrote the event with the token of the mailbox the email came from — the
  SECONDARY account's token is `gmail.modify` + `calendar.readonly` and can
  never insert an event or a task — and its secondary-cookie decrypt sat
  outside every try block, so a stale cookie escaped as a bare 500 (HTML
  from the platform) that the client could only call "Could not add the
  event". Now: writes (events AND tasks) always use the signed-in
  account's token, the mailbox token is used only to READ the email in
  plan mode (`readToken`, which catches), the whole handler is wrapped so
  nothing escapes as a non-JSON reply, errors carry Google's own reason
  (`googleReason` — "Insufficient Permission", "Invalid start time"), the
  client sends `accountEmail` so the backlink still names the right
  mailbox, and the toast names the HTTP status when the reply is not JSON
  (a sign-in redirect reads as 401 / redirected → "sign in again").
- Mockup: `docs/mockups/calendar-proposed.html` → `docs/calendar.png`. No
  new npm dep (esbuild `0`).

### Email tab rebuilt (2026-10-06, `docs/REVIEW-2026-10.md` §4 E1–E7, all three decisions yes)
The tab's job is the SIFT (action items → Low: verify and clear → Medium →
High), so the list is **always grouped High → Medium → Low** (`EmailTab`),
each group header carrying its own "✓ Mark N read"; the chips carry counts
and a **⚑ Kept** filter; Low rows render COMPACT (`EmailCard compact` —
checkbox · sender · subject · why · age · badge · ✓) and open to the full
card on tap; the checkbox SELECTS and the row OPENS; the account dot shows
only when a second account is connected. Keyboard triage: j/k · x · e ·
h · 1/2/3 · Enter · Esc (gated on `body[data-tab="email"]`, ignored in
inputs).
- **Per-email override + Keep** (`email_prefs`, per user, 90-day rolling;
  `lib/emailPrefs.ts` server-only; `POST /api/gmail/prefs`). The priority
  badge is a menu: High / Medium / Low for THIS email (it moves now), clear
  the override, or **Always High / Always Low from this sender** (the
  existing `/api/user-prefs/append` door — `muteSenders` finally has a
  caller). The route applies the override AFTER the cache lookup and the
  VIP/mute rules: the user's own call wins over everything.
  `EmailMessage` carries `priorityModel` (the model's call after VIP/mute —
  what a correction is measured against), `prioritySet`, `keep`,
  `whySource`, `why`.
- **Keep holds at BOTH ends**: the client drops kept ids from group
  buttons, select-all and the bulk bar (per-row ✓ is disabled on a kept
  email), AND `/api/gmail/mark-read` refuses kept ids for that user
  (`keptIds`) — the `/api/family/event` rule: a shortcut that bypasses the
  UI must not clear a kept email. Keep is the app's flag, NOT a Gmail star
  (decision 1). Kept rows sort first in their group.
- **Why** (`whyLine`, pure): the triage's Haiku call returns ONE more field,
  `why` (≤12 words naming the rule that fired), cached beside the
  classification (`email_classification_cache.why`, additive). VIP / mute /
  override name themselves ("Always High — VIP sender · …", "you set High
  (model said Low) · …"); no hit reads "not triaged — AI off or the call
  failed", never a silent Low.
- **Learning** (`lib/emailLearning.ts`, PURE, tested; `GET /api/gmail/rules`
  read-only): (a) `suggestSenderRules` — the same sender corrected the SAME
  direction ≥ `RULE_MIN_CORRECTIONS` 3 times in 30 d → "Always High/Low?";
  both-ways earns nothing; ≥3 distinct addresses on one non-free-mail
  domain lift to a domain rule; anything covered by vip/mute or dismissed
  (`rule:<kind>:<sender>` keys in `dismissedVipSuggestions`) is skipped —
  every row states its evidence, dismissal is permanent. (b)
  `correctionExamples` — the 15 most recent corrections ride into the
  classifier as a SECOND system block, deliberately OUTSIDE `promptHash`
  (decision 2): a correction shapes only emails not yet classified and never
  re-classifies the cached inbox. (c) the **"How priority is decided"**
  strip above the inbox: role, topic/VIP/muted counts, corrections in 30 d
  (▲/▼), "what the model reads" fold (`RULES_TEXT`), "Rules ⚙" →
  `prefs:open` "email"; the Suggested-VIPs rows (reply mining) live in the
  same strip. **Cleared-without-opening is a WEAK
  signal (2026-11-04, "execute 2")**: the Email tab remembers this session's
  opened ids (expanded here, or "open in Gmail" — `onOpened`) and every
  mark-read POST carries `meta {id: {sender, priorityModel, opened}}`; the
  route records ONLY the ids Gmail marked into `email_clears` (per user,
  45-day prune on write; a write failure never fails the mark-read).
  `suggestFromClears` (PURE, tested): a sender whose emails the model called
  Medium / High was cleared unopened ≥ `CLEAR_MIN_UNOPENED` 6 times over ≥
  `CLEAR_MIN_DAYS` 3 days in 30 d, with NONE opened, earns an "Always Low?"
  row marked **weak** with its evidence; one open, a promotion, mute / VIP,
  a correction-based proposal for the same sender, or the shared
  `rule:low:<sender>` dismissal key suppress it. It never reaches the
  classifier's examples (explicit corrections only) and nothing is demoted
  automatically.
- **Mark-read reports failures** (E5): `markAsRead` returns the ids Gmail
  REFUSED; the route answers `{ok, done, kept, failed}` and refreshes the
  secondary token (`getValidSecondaryToken` + cookie write-back — an expired
  token used to pass `decryptToken` and then fail every modify while the
  route said ok); the client removes only `done`, toasts `failed` ("left in
  place") and the kept count. Other `markAsRead` callers (newsletters,
  family, household) are fire-and-forget and unaffected.
- **Action items** (E6): extraction cached PER MESSAGE
  (`email_action_cache`, 14 d; an empty list is cached too) so one new
  arrival sends only itself to Opus; rows are validated against the input
  ids; the rate limit guards the MODEL call, not a replay. Ticked state and
  "in Tasks / in Docs" persist cross-device in UI state
  (`email.actionsDone` / `email.actionsAdded`, keyed by `actionKey(emailId,
  action)` — a djb2 of the normalised text, stable across refreshes).
- Mockup: `docs/mockups/email-proposed.html` → `docs/email.png`. No new
  npm dep (esbuild `0`).
- **"I have to retry several times to read and mark all my emails read"
  (2026-11-09).** Four causes, all fixed: (1) **the inbox read held the
  newest 25 unread per account** — "mark all read" cleared those 25 and the
  next 25 waited for a refresh. `getUnreadEmails` now pages to
  `UNREAD_FETCH_MAX` 100 per account and returns `{emails, total, failed}`
  (`total` = Gmail's `resultSizeEstimate`); the response carries
  `unread[account] {loaded, total, failed, error}`, the header reads "N
  unread of ~T", and a successful mark-read RE-READS the inbox at once when
  Gmail holds more than was loaded. (2) **One refused `messages.get`
  emptied the whole account** (`Promise.all` rejected → the route's catch
  returned `[]`): bodies are fetched 6 at a time (`runLimited`), each
  retried once on a rate limit; a message still refused is counted
  (`failed`) and named in amber, and a failed inbox read is named
  (`gmailFailure` reason), never an empty inbox. (3) **Mark-read sent one
  `messages.modify` per id** — `markAsRead` now goes through
  `lib/gmailMark.ts` `markReadWithFallback` (PURE, tested in
  `tests/gmailMark.test.ts`): ONE `batchModify` per ≤1,000 ids; on a rate
  limit the batch is retried once after 1.2 s; only a refused batch falls
  back to one-by-one (4 at a time, each retried once on a rate limit); an
  auth refusal fails the chunk without retries; the ids still refused are
  returned and the client leaves them in place. `/api/gmail/mark-read`
  accepts up to 500 ids. Newsletters, Family and Household get the batch
  path too (they call `markAsRead`). (4) **The classifier was one Haiku
  call over every uncached email** — with 100 emails the reply overran
  `max_tokens`, the bare `JSON.parse` threw and EVERY email read "not
  triaged" and was re-sent on the next load. Now batches of
  `CLASSIFY_BATCH` 25, four in flight, each `{timeout: 60 s, maxRetries:
  1}`, parsed through `parseModelArray` (a cut-off reply keeps what it
  finished), ids validated against the batch, each batch cached as it
  lands; a failed batch leaves only its own emails untriaged.

### Family tab rebuilt (2026-10-06, `docs/REVIEW-2026-10.md` §5 F1–F9, all three decisions yes)
`FamilyTab` now reads: attention line → Needs you → kids (left) / While you
are away + Coverage (right) → proposals → folded discovery. The pieces,
each a pure join unless it says otherwise:
- **Needs you** (F1, F2): `dedupeDeadlines` (PURE, in `familyDeadlines.ts`)
  merges rows at RENDER — same person, same due date (or both undated),
  same handled-ness, title-token overlap ≥ `DEADLINE_MERGE_OVERLAP` 0.6 →
  one row with `mergedIds` / "×N newsletters"; Done / Not mine / Set date /
  snooze apply to every merged id. The STORE still keeps every extraction
  (its key is message + title by design). `splitHandled` sends done and
  dismissed rows into ONE folded line ("5 done this fortnight — show ·
  undo"); the header count is open rows only; every write is followed by a
  QUIET reload (`?silent=1`) so the rollup catches up without bumping the
  visit.
- **Set date** (F3): `PATCH /api/family {id, dueIso}` (yyyy-mm-dd or null)
  → `setDeadlineDue` writes `due_source = 'user'` (additive column), and
  BOTH the upsert SQL (`CASE WHEN due_source='user'`) and `mergeDeadlines`
  (`prev.dueSource === "user"` keeps `prev.dueISO`, even null) refuse to let
  an extraction overwrite it. The Later button is one menu: the dates the
  email itself names as chips (`lib/datesInText.ts`, PURE, tested —
  explicit month-day / day-month / m/d / ISO forms only, year resolved
  into [-60 d, +365 d] leaning forward; relative phrases are NOT
  recognised, by design), a date input, the snoozes. Nothing is assigned
  automatically — the chip is the operator's tap. Undated rows whose text
  names a date say so inline and count in the attention line.
- **Running brief per person** (F4): `family_person_brief` (user, person,
  summary, whats_new, source_ids, updated_at; `lib/familyBriefStore.ts`).
  `assembleFamilyDigest` hands the model each person's PREVIOUS BRIEF and
  marks each message `isNew` (not in any brief's `source_ids` — a set
  difference, never a guess); the prompt says UPDATE, not rewrite, and
  returns `whatsNew` separately (rendered as the highlighted sentence).
  `FamilyPersonDigest` gained `whatsNew`, `updatedAt`, `newMail`, `stale`;
  `upcoming[]` carries `sourceId`. A failed model call returns the stored
  briefs marked `stale` (`briefFailed: true`) instead of blank cards.
  **Cost rule**: past the 15-min cache the model runs ONLY when the message
  id set changed — one `listMessageIds` call decides (`sameSet` against
  `FamilyDigest.mailIds`); `?refresh=1` still forces. `GET /api/family?
  check=1` → `countNewFamilyMail` (ids only, no bodies, no model) is what
  the tab polls every 10 min while open and visible (and on becoming
  visible); only `newMail > 0` triggers a re-read. "New since your last
  visit" anchors on `surface_state` surface **`family`** (added to
  `Surface`), bumped AFTER the read and only on a plain open (not on
  `refresh` or `silent`) — `isNewSince(firstSeen, lastVisitMs)` for
  deadlines, `newMail` per person from the briefs.
- **While you are away** (F6): `lib/familyAway.ts` (PURE, tested):
  `pickTrip` = the trip you are on, else the next one — a past trip never
  matches (the old block matched every stored trip); `awayList` splits
  `happened` (dated items inside the trip whose date has passed, handled
  included, 14-day lookback) from `ahead` (unhandled, from today); `awayText`
  is the copy-as-a-list text. The route returns `away` (the old
  `tripConflicts` field is gone from `/api/family`; `/api/family/week` and
  the brief still use `findTripConflicts`). The trip is named ONCE in the
  header with day N of M.
- **Events per person** (F7): the kid card lists `digest.events` for that
  person with ＋ Add / "on calendar ✓" / the not-guessed line; events with
  no person sit on the Household card. The separate "Dates found" card is
  retired.
- **Proposals** (F8): `SenderMention` carries `sourceSubject` /
  `sourceDate` / `sourceFrom` (filled by the assembler from the mail it
  read); the prompt asks for the SENTENCE around the mention, never a bare
  link; `ProposalsCard` renders "In “subject” (sender · date): “sentence”",
  what tracking will read, and an "open the email" link.
- **Orientation** (F5, F9): the attention line (need you · undated-but-
  named · land while away · to file ↓ · updated N min ago · new since your
  last visit · checks every 10 min); a person with nothing this fortnight
  says so with the last handled item; `SenderDiscoveryCard` takes
  `exclude` — Household excludes `school`/`activity`, School excludes
  `biller` — so a scan row lands on the pane that owns it.
- Mockup: `docs/mockups/family-proposed.html` → `docs/family-proposed.png`.
  No new npm dep (esbuild `0`).

### Glance redesign — phase 1: clear the decks (2026-12-21, from the operator's section-by-section review; mockup + plan `docs/mockups/glance-v2.html` → `docs/glance-v2.png`, all six decisions as recommended)
The goal set for Glance: **the big picture at a glance, and cue where to
look for more** — every block says in words what it is telling you and
names its door. Phases: 1 removals + fixes (this note), 2 Right Now as five
plain questions with word badges (LOOK NOW · WATCH · KNOWN · CLEAR · NO
DATA; LOOK NOW only inside the declared AO), 3 top of the page (YOU / HOME
clock tags + an automatic TDY clock tile, Here / Home cards, brief never
stuck + "since this brief" + area tags in the same model call + focus →
task, schedule column beside the brief with an open-day design), 4 lower
half (Needs you pills, posture-move theater strip, breaking why-chips,
On your radar reframed as "Your watchlist today"), 5 verify.
- **Off Glance**: On your radar (counts already on the tab badges; its
  `glance:radar:baseline` localStorage key is now unused), the What moved
  card (`OeDeltaCard.tsx` deleted), the 7-day demand card
  (`DemandHorizonCard.tsx` deleted; the Demand tile left StatusRow; demand
  stays on OSINT › Commands and still feeds the primer and the brief),
  Lines (`LinesStrip` now on the **Calendar** tab under the agenda; the
  brief, Ask and the assistant still read lines).
- **The OE look still moves**: GET `/api/oe-delta` is what records "your
  last look" for surface `oe`, so Glance keeps a headless request (once per
  visit, again after 30 min away). Phase 2's Right Now reads it.
- **Crew counts** (`CrewStateEditor`) are back in Preferences › Mission
  under the Mission Profile; the USTRANSCOM Crews cell's text says so and
  the demand / crews cells carry no door (Glance no longer holds them).
- **Date rollover**: the greeting and date tick on the minute boundary
  (`msToNextMinute` in `lib/date.ts`, tested) and on returning to the tab
  — a tab left open read "Thursday, December 17" on Saturday the 19th.
- **"Went dark" is its own direction** (`lib/oeDelta.ts`): a series that
  moves TO UNKNOWN (posture `unknown`, SITREP `u`) is `dark` —
  `OeDelta.dark`, "N went dark" in the line, reason "was amber, now
  UNKNOWN — the source stopped answering" — never better or worse. Three of
  the review's six "improved" rows were threat feeds going amber → unknown.
  A feed coming back is still compared by level. The assistant context and
  the Ask pack name dark series; the command board's per-row delta leaves
  them out. Tested in `tests/oeLook.test.ts`.
- **Posture-move grammar** (`lib/postureMoves.ts`, pinned by the review's
  verbatim headlines in `tests/postureMoves.test.ts`): `setAsideReason`
  sets aside awards / citations ("… Receives Presidential Unit Citation for
  Middle East Deployment"), weekly fleet trackers and commentary (an
  "Opinion:"-style title or an opinion outlet — War on the Rocks, Lawfare,
  National Interest, Foreign Affairs, 19FortyFive, Small Wars Journal, MWI,
  TNSR, Strategy Bridge, RealClearDefense — "Stretched Thin: …" had been a
  U.S. surge driving INDOPACOM demand to RISE); a homecoming "after a
  patrol / cruise / underway period" is a return; `USS` / `USNS` name the
  U.S. as mover and, with MEU / ARG / strike group, pass the force-noun
  gate; a new kind **`workup`** ("pre-deployment workup": integration
  training, COMPTUEX, group sail, certification exercise) is read before
  `deploy` unless a deploy VERB is present — the earliest cue of a
  deployment weeks out (demand base +6, falsifier "no deployment within 6
  weeks").
- **Routine NOTAMs are not access limits** (`routineNotamReason` in
  `lib/notamSubject.ts`, tested against the four verbatim Global-reach
  rows): obstacles and obstruction lights, markings / shoulders /
  windcones, REIL / edge / taxiway / threshold lighting are counted in one
  note on the force-protection airspace axis ("3 routine NOTAMs … — not an
  access limit") and never colour it; approach lighting, PAPI / VASI, a
  closure or an aid outage still do. This changes the posture board's
  airspace axis everywhere, not only Glance.
Verified against the build in headless Chromium: the four sections gone,
Right Now / posture moves / breaking still there, the look request made,
today's date in the header, Lines on Calendar, the crew editor in
Preferences › Mission, no page errors. No new npm dep (esbuild `0`).

### Glance redesign — phase 2: Right Now as five questions (2026-12-21, "let's do it"; `docs/mockups/glance-v2.html` page 3)
The eight colour-only StatusRow tiles are gone (`StatusRow.tsx` deleted):
"I see lots of colors, but the wording doesn't cue me what I am looking
at". **`lib/rightNow.ts`** (PURE, client-safe, tested in
`tests/rightNow.test.ts` with the review's Dec 19 capture as the fixture)
builds five blocks, each a plain question with a WORD badge, the answer by
name, a why sentence that opens with what changed and when, up to three
runners-up, and a named door:
- **Warning boards** — "Is a crisis building?" (`/api/warning`, drivers
  named) · **My airfields** — "Can my fields operate?" (SITREP summaries,
  worst LED with its axis in words) · **Access & crises** — "Could access
  close?" (Glance's Global-reach items with the `mine` flag) · **GPS ·
  cyber · space** — "Is the signal environment degraded?"
  (`/api/spectrum`, worded: "GPS interference active · Iran") · **Watched
  places** — "Is anywhere I watch dangerous?" (every posture row, green
  included, with chronicity streaks and the "you haven't opened X" gap).
- **One badge rule** (`badgeFor(tone, changedUp, inAO)`): each block has a
  HIGH level (board ≥ warning, field red, place red, access red, spectrum
  red). **LOOK NOW** = high AND up since your last look AND inside your AO;
  **KNOWN** = high, already high at the last look (age in the why);
  **WATCH** = elevated below high, or high outside the AO (Belarus ordered
  departure, not watched); **CLEAR** = all answered, nothing elevated
  ("absence of signal, not evidence of calm"); **NO DATA** = worst is
  UNKNOWN (a field whose lights are all `u`); **READING** while a feed has
  not answered — never clear. Boards, fields and places are in the AO by
  construction; an access item only when it names your hub / spokes / TDY.
- **"Since your last look"**: the OE look (`/api/oe-delta` — RightNow now
  owns that request; it MOVES the look, so it is asked once per visit and
  again after 30 min) for boards / fields / places; for access items and
  the spectrum lead, a per-browser remembered set (`localStorage
  glance.rightnow.seen`, `rollSeen` — the OE look's one-hour session rule;
  no look recorded → nothing claims to be new).
- **Layout** (`components/glance/RightNow.tsx`): header with "N would page
  you ▾" (the alerts list as a menu — the Alerts tile's replacement), the
  summary line ("2 need a look now · 2 to watch · 1 known and unchanged")
  with the legend, the blocks ordered LOOK NOW first then the fixed order
  (5 across on xl, 3 / 2 / 1 narrower), "Better since your look" + "went
  dark" from the delta, and a one-line **Yours** strip (overdue / due
  tasks, mail asks, family past due — the Tasks and Family tiles'
  replacement; the items themselves are in Needs you). On a phone only
  LOOK NOW blocks keep their why and runners-up.
- **Global Reach Watch** is no longer a standing section: the Access
  block's door opens it in place directly under Right Now
  (`#glance-access`, "close ▴").
Verified in headless Chromium against the build with the capture routed
as fixtures (badges, summary, order, better / dark, Yours, pager, the
Access door, the boards door, phone width, no page errors). No new npm
dep (esbuild `0`).

### Glance redesign — phase 3: the top of the page (2026-12-21, "Yes"; `docs/mockups/glance-v2.html` pages 1–2)
Order now: header → clocks → Here / Home → **brief | schedule side by side**
(`lg:grid-cols-[1.75fr_1fr]`) → Right Now → … The old Today / Tomorrow
panels are gone (the schedule column replaces them); the Rising-threads row
moved from Breaking & critical into the brief's footer.
- **Clocks** (`lib/worldClocks.ts`, tested): `clocksWithContext(defs, {youTz,
  homeTz, trip, autoTdy}, now)` tags the tile you are living on **YOU** (the
  trip's zone while a TDY is active, else the effective zone) and the home
  location's zone **HOME** (sky / violet chips + borders; at home one tile reads
  YOU · HOME; Zulu never tagged). Matching is the same id first, then
  `sameClock` (same offset now AND in six months — Berlin = Paris, not New
  York = Bogotá), so a Jordan TDY tags Amman, not Moscow. While a trip is
  active and no clock keeps its time, a tile is ADDED (`auto`, label
  `shortClockLabel`, "added for your TDY · ends with the trip") — switch in
  "edit clocks" (`localStorage glance.clocks.autoTdy`). A tile whose date
  differs from YOURS shows the date ("Sun 20", amber), read against the YOU
  zone. `/api/zone` now returns `home {zone, label}` (Open-Meteo
  `lookupTimezone` on the home coords, bounded 3 s). Up to 8 tiles stay one row.
- **Here / Home** (`WhereYouAre.tsx`, wording PURE in `lib/hereHome.ts`,
  tested): HERE (sky, wide) — temp, sky, the field's category **with its
  driver** (`categoryDriver`: the lower class of ceiling / visibility, both on
  a tie), when it changes (`tafNextChange`: the TAF's PREVAILING periods, a
  TEMPO is not a change — "IFR until ~15Z, then MVFR"), sunset, the moon ONLY
  when illumination is HIGH or LOW, the next host-nation holiday within 10 d
  (`getCountryHolidaysLive` on the trip's country; a dead feed says UNKNOWN).
  HOME (violet, narrow, only while away) — temp, sky, KWRI category, local
  time, and NWS alerts at home (`inNwsCoverage` decides whether to ask; a dead
  feed reads "UNKNOWN", never "no alerts"). `/api/weather/here` gained
  `airfield.driver / change`, `here.country / holiday / holidays /
  holidayLive`, `home.alerts`; both Glance readers share ONE request through
  `sharedGet(hereUrl())`.
- **The brief is never stuck** (`components/glance/BriefCard.tsx`, rules in
  `lib/briefExtras.ts`, tested). `/api/briefing` POST follows the latency rule
  now: the generation runs in the BACKGROUND, the request waits `WAIT_MS` 20 s,
  else answers **202 `{pending, startedAt}`**; a coalesced second request is
  bounded the same way; a failed generation is held 60 s (`briefFailure`, the
  reason from `classifyModelFailure`) and `?refresh=1` passes the hold. NEW
  `GET /api/briefing?tz=` (reads only — never starts a generation): today's
  brief, else `{pending, startedAt, failed, latest}` with the newest OLDER
  brief (`getLatestBriefingFor`). The reply is parsed through
  `parseModelJson` (the bare `JSON.parse(extractJsonObject)` slipped past the
  discipline scan because it was split over two lines). `lib/briefingPrefetch.ts`
  holds ONE shared state (`idle | writing | failed | ready`, `subscribeBrief`,
  `checkBriefStatus` on mount, `watchBrief` polls every 10 s ≤ 7 min,
  `retryBriefing` = refresh=1); the modal waits on the same poll for a 202.
  The card: header "written 09:02 (6 h ago) · 40 articles · 12 newsletters ·
  9 OSINT signals" (times in the effective zone); writing → "today's still
  writing · N m", and after `WRITING_FALLBACK_MS` 3 min — or on a failure (red
  border, the reason, ↻ Retry) — the older brief stays on screen marked
  **YESTERDAY / EARLIER / OLDER** (`olderLabel`).
- **Since this brief** (dashed amber line): the alerts first seen AFTER the
  brief was written (`sinceBrief`, red first, ≤3, "see Right Now ↓"). The
  times come from the NEW `alert_first_seen` table (`lib/alertFirstSeen.ts`):
  every alerts pass INSERTs each id's first sighting (`computeAlerts` →
  `AlertItem.firstSeenMs`, bounded 3 s); the store's FIRST batch is written as
  0 ("there before we looked"), so a deploy never claims old alerts are new;
  rows kept 30 d after last seen.
- **Where-to-look tags**: the brief prompt asks one more field in the SAME
  call, `keyAreas` (iw · posture · airfield · weather · cyber · space · economy
  · news, one per key development); `normalizeAreas` maps aliases, nulls an
  invented word (no tag, never a guess); each tag opens its tab (`AREA_TAB`).
  Briefs cached before this carry none. **Focus → task**: ＋ task POSTs
  `focusTaskTitle(focus)` to `/api/tasks`; "✓ in tasks" when `focusIsTask`
  finds it among your tasks (case / punctuation ignored).
- **Schedule column** (`ScheduleColumn` in GlanceTab, PURE in
  `lib/scheduleWeek.ts`, tested — `eventCoversLocalDate` moved there): Today
  and Tomorrow in the effective zone; an empty day is "Open day."; both empty
  merge into "Open both days. Next: Thu 24 Dec · 09:00 Staff sync (in 3
  days)"; **This week** = host-nation holidays (from the Here read) and the
  TDY's last day when inside 7 days; a **7-day strip** (a dot per event, amber
  for a holiday, sky for the TDY end). Rendered after mount (the server would
  draw its own day — React #418 in the first check run).
Verified in headless Chromium against the build with routed fixtures (24
checks: tags, the auto tile, Here / Home text, the three brief states, Since
this brief, tags opening OSINT, ＋ task POSTed, rising threads, schedule
beside the brief, phone no overflow, no page errors); the phase-2 check,
lazy-check and the sweep clean. Not verified: the live Opus reply's
`keyAreas` field and the first-seen store against a real database. No new
npm dep (esbuild `0`).

### Glance redesign — phase 4: the lower half (2026-12-21, "Proceed"; `docs/mockups/glance-v2.html` page 2, blocks 6–9)
Order below Right Now: **Needs you** → **Posture moves** → **Breaking &
critical | Your watchlist today** (side by side on `lg`) → Alerts on this
device. Global Reach still opens in place from Right Now's Access block.
- **Needs you** (`components/glance/NeedsYou.tsx`, rules PURE in
  `lib/needsYou.ts`, tested): ONLY your items — tasks overdue / due today
  ("was due 2026-12-16 · 5 d late"), mail the triage called High (the same
  sender + subject merged into one row "×2", the triage's `why` on the sub
  line, age chip "4 D" or NEW since your last visit), family deadlines past
  due / due this week from `/api/family/week` (owner only; trip conflicts
  named). The weather / disaster / posture / OSINT rows the old list mixed
  in are gone — they are Right Now's. **Pills** All · Overdue · Tasks · Mail
  · Family with counts and a red dot where something is overdue; the pick is
  remembered per browser (`localStorage glance.needsYou.pill`) and falls back
  to All when it holds nothing. All / Overdue group by kind with a header
  ("Tasks · 2 overdue · 1 today", "Mail · 3 asking for you", "Family · 1 past
  due · 1 this week"). Actions: ✓ / ⏭ tmrw on a task, **✓ read** on a mail
  row (`/api/gmail/mark-read` with EVERY merged id; a kept mail says "⚑ kept"
  and has no button — the route refuses kept ids anyway), open on family.
- **Posture moves** (`PostureMovesPanel.tsx`, rules PURE in
  `lib/postureTheater.ts`, tested): a **theater strip** — ALL, every command
  with a move or a watched posture row (fixed order; a watched command with
  nothing reads "quiet"), UNPLACED when a move has no command — each cell
  "➜ N" into / "⬅ N" out, a precursor (workup, exercise) counted apart
  ("1 workup"); a tap filters the list. **Type tags** ➜ DEPLOY · ➜ SURGE · ➜
  MOBILIZE · ⇄ REPOSITION · ◇ EXERCISE · ⟲ WORKUP (with "a deployment usually
  follows in weeks") · ⬅ RETURN · ✈ LIFT; corroboration in words, **"N
  SOURCES"** or **"LEAD · 1"**; falsifier on hover. **U.S. lift chatter is in
  the same list** (`postureRows`: the moves' own `lift` rows dropped, the
  chatter clusters used — "3× KC-46 returning from Yokota · reported, not
  observed"). The footer: the chatter lead tallies, watched-country mobility
  folded, and **"Not counted: N headlines that only looked like moves (an
  award citation, an opinion piece)"** with the titles folded — from
  `setAsideItems` in `lib/postureMoves.ts` (an item with a force noun and a
  move-looking word that `setAsideReason` set aside), returned by
  `/api/posture-moves` as `setAside` (≤8) and merged with the client's own
  read of its articles + newsletter bullets by title. **Themes left Glance**
  (they live on OSINT › Feeds; the `/api/osint/themes` fetch is gone).
- **Breaking & critical**: each headline carries a **why chip**
  (`lib/breakingWhy.ts`, PURE, tested) — the first that holds: your field
  (hub / spokes / TDY name; a 4-letter ICAO only in capitals) › a watch term
  › today's news thread holding the article id (`/api/thread-history`
  sessions now keep `articleIds`) › the curation's critical call with its
  category › "latest" when there is no curation. ✦ Thesis is the small
  inline button in the meta row; a written thesis shows under the headline
  and is **remembered per browser** (`ArticleThesis`: `localStorage
  news.thesis.v1`, 80 entries, 21 days, restored after mount) — on every
  surface that uses ArticleThesis.
- **Your watchlist today** (`WatchlistToday.tsx`, rules PURE in
  `lib/watchlistToday.ts`, tested; `GET /api/watchlist/today`, 2-min per-user
  cache, no model call, no new fetch): per watch term, today's count from the
  trend store's `watch` series (`signal_daily_counts`, the news + OSINT
  recorder) against **its own 14-day mean** — today is a partial UTC day, so
  it is judged against the normal scaled to the part of the day gone (never
  below a quarter): **×N RISING** at ≥2× that and ≥3, **NEW** with no
  history, **LEARNING** under 3 days seen, else **STEADY** — never "fading".
  Where the last 24 h of hits came from ("news 6 · OSINT 3 · X 2") is read
  from the items: the news articles this page holds plus the route's hits in
  the own-source pool (`getOwnSourcePool().window`, bounded 4 s, kinds by
  source prefix). The newest hit is quoted. A term with nothing in 30 days
  reads **QUIET 30 D**, or **0 · SPELLING?** when a word one or two edits
  away caught ≥2 in the same reading (`spellingHint`: "Tawain" → "Taiwan")
  with **watch "Taiwan" instead** (owner: `/api/osint/watchlist-suggestions`
  add then remove; crew are told to use Preferences). Steady / learning /
  quiet terms fold into one line ("2 steady or quiet · china 24 · Cuba 0").
  A dead series or pool is said ("counts against normal are UNKNOWN" / "only
  news is counted"), never "no hits". Term matching here is word-bounded
  (`hitsTerm`: "Iran" is not "Tirana"); the RECORDER still counts by
  substring (`watchTermsIn`), so a short term's series can run high — not
  changed here.
Verified in headless Chromium against the build with routed fixtures (37
checks: pills, groups, merged mail ✓ read posting both ids, the pill kept
over a reload, no world rows, the theater strip and its filter, lift row,
set-aside line, themes gone, the four why chips, RISING / SPELLING / fold,
the term fix, side-by-side layout, phone without overflow, no page errors);
the phase-2 and phase-3 checks, lazy-check and the sweep re-run. No new npm
dep (esbuild `0`).

### Glance redesign — phase 5: whole-page verification (2026-12-21, "Start Phase 5")
One headless check over the whole page with every phase's fixtures at once
(Right Now, the top of the page, the lower half), at 1440×900 and 390×844.
What it found and what changed:
- **Right Now was below the fold.** Its summary sat at y≈830 and the five
  blocks started at y≈895 — the badges, the reason the section exists, were
  off the first screen. Now: the summary sentence sits IN the header row
  ("RIGHT NOW · 2 need a look now · 2 to watch · 1 known and unchanged · your
  last look 18 h ago · pager"; the old subtitle is its tooltip); each block's
  badge sits top-right beside its label instead of on its own line; the badge
  legend moved UNDER the blocks (`data-rn-legend`, hidden on a phone) and
  every badge carries its meaning as a tooltip (`BADGE_MEANS`); the brief's
  meta line is shorter ("written 10:41 · 6 h ago · 40 articles · 12
  newsletters · 9 OSINT") so the brief's buttons stop wrapping to a second
  row; the page's section gap is `space-y-5`. Result at 1440×900: summary at
  y 768, every badge and answer on the first screen (answer bottom 887).
- **A Leaflet crash** on fast tab changes: Leaflet 1.9 runs
  `_onZoomTransitionEnd` on a bare 250-ms timeout, and a map removed inside
  that window threw "reading '_leaflet_pos'". `lib/leafletGuard.ts` wraps
  `L.Map.prototype.remove` once per page (clear `_animatingZoom`, `stop()`,
  then remove), imported by both map components (`CrisisMap`,
  `IncidentMiniMap`). **A new Leaflet map component imports it too.**
- Verified with no failures: every door on the page lands on its tab or target
  (the five Right Now blocks, Access opening Global Reach in place, the brief's
  area tags and rising threads, the schedule strip, Here / Home, a Needs-you
  row, posture → OSINT, Breaking → News, watchlist → News, the pager), no
  clipped sentence in Right Now, every clipped line elsewhere carries its full
  text on hover, no horizontal scroll at 390 px, no page errors (two runs);
  the phase 2 / 3 / 4 checks, lazy-check, map-check and the sweep clean;
  2,249 unit tests; esbuild `0`. No new npm dep.

### Glance hero = live status row (`components/glance/StatusRow.tsx`) — SUPERSEDED 2026-12-21 (Right Now, above)
The Glance hero is a row of six live tiles — **Posture · Bases · I&W ·
Demand · 7d · Alerts · Family** — each deep-linking to the surface that owns
it (Regional / Watch › SITREP via `watch:focus` / Watch › I&W / the demand
card `#glance-demand` / Watch / Family). Colour is EARNED: red/amber only
when a surface actually is; UNKNOWN is its own tone, never folded into
green; "…" while loading. Posture + Bases come from data Glance already
holds; I&W, demand, alerts, family/week are fetched by the row (all
deterministic, server-cached, no model call; 5-min poll). Family is owner-
only — the route answers `empty` for crew and the tile doesn't render. The
Morning Brief is DEMOTED to a collapsible below the OE delta + demand
horizon (headline always visible, focus bullets fold, state in
`localStorage["glance.briefOpen"]`); the old per-base SITREP LED strip on
Glance is gone (Bases tile summarises; the Watch pane keeps the strip).
Order on Glance: header → StatusRow → OeDeltaCard → DemandHorizonCard →
brief → Global Reach Watch → …

### One-page OE brief export (`lib/oeBriefExport.ts` · `/api/oe-brief`)
"⇩ OE brief" in the Glance header (and the palette's "Export OE brief")
downloads ONE self-contained HTML file — **zero JavaScript, zero external
resources**, prints to a page — rendered IN THE BROWSER by the PURE, tested
`renderOeBriefHtml()` from `/api/oe-brief` (the SAME `OeSnapshot` the
assistant reads, waited up to 12 s because an export is deliberate, plus
`listOpenDecisions()` and the mission summary; reading does NOT bump the
`oe` last-seen — exporting is not looking). Sections: masthead with
"SNAPSHOT AS OF …Z — NOT LIVE" + prepared-by, BLUF chips (reds, UNKNOWNs,
boards at warning/alert, rising commands, changes, alerts), what changed,
active alerts, demand-horizon table, posture table (greens counted not
listed), SITREP LEDs, I&W boards, open decision-log calls (DUE rows
highlighted, board named via `OeBoardRow.problemId`), sources/unofficial
footer. Same disciplines as `sitrepExport.ts` (reuses its `esc()`):
UNAVAILABLE is rendered, never dropped; every dynamic string escaped
(tests assert no `<script`, no `http` src/href, markup in drivers escaped).

### 7-day demand horizon (`lib/demandHorizon.ts` · `lib/demandAssemble.ts`)
The forecast the north star names ("predicting the needs of my forces"),
**deterministic, no model call**: one outlook per combatant command —
demand likely to RISE / HOLD / FALL over 7 days — from sensors the board
already runs. `demandHorizon()` is PURE + tested; `getDemandHorizon()`
(server, 10-min cache) feeds `/api/demand-horizon`, the Glance
`DemandHorizonCard` (under the OE delta; per-row expand lists every driver
with its signed weight), and the assistant's OE snapshot. Rules that are
load-bearing: **trajectory over level** (I&W deteriorating WATCH > improving
WARNING; posture escalated-today > chronic red — a permanent condition is
posture, not warning); **recency decays** (HADR disasters ×0.5 after 7d,
×0.2 after 14d red-only; ordered departure ≤14d = +28, older = "standing"
+6); **learning-mode boards capped** at +12; **disasters capped** at +45 per
AOR; **FALL is a real answer** (improving boards go negative); **confidence =
count of independent sources** with |delta| ≥ 8 (≥3 high), never score size.
Thresholds `RISE_AT` +25 / `FALL_AT` −15. Every watched AOR gets a row; a
quiet one says "absence of signal, not evidence of calm" and the body's
`sources` names which sensor families answered. Board AOR = bbox centre via
`aorFromCoords`; chokepoint AOR from its coordinates.
Two extractions made for it, keep them shared: `lib/forceProtectionCached.ts`
(THE single memo over the ~15-feed `getForceProtection` fan-out — signature-
keyed, 10 min, in-flight dedupe; the route, alerts, OE context and horizon
all go through it — never call `getForceProtection` directly from a new
caller) and `lib/chokepointReads.ts` (`getChokepointReads(ids?)`, 15-min
cache, was inline in `/api/markets/chokepoints`).

### Assistant OE context (`lib/oeContext.ts` · `lib/oeContextFormat.ts`)
The floating assistant (`/api/chat`) now carries the dashboard's OWN computed
picture in its per-turn dynamic block: force posture (worst-first, greens
counted not listed, chronicity + escalated tags), base SITREP LEDs (+ worse-
than-yesterday), I&W boards (level/anomaly/trajectory/drivers, learning
flag), active alerts (`computeAlerts`), "what changed since YOUR last look"
(`computeDelta` over `buildOeSeries()` — extracted from `/api/oe-delta` into
`lib/oeDeltaAssemble.ts`; the assistant reads WITHOUT bumping the `oe`
last-seen), and I&W calls due for scoring. Format is PURE + tested
(`renderOeContext`, capped at `OE_CONTEXT_MAX_CHARS`): UNKNOWN/UNAVAILABLE
is stated, never dropped; every section names its surface ("OSINT › Watch ›
I&W") so the answer can send the user there; the block is stamped with a
snapshot time. **Latency rule**: `getOeSnapshot(maxWaitMs=2500)` serves the
5-min in-process cache instantly; when cold it starts the gather in the
background and the turn takes what settled within the wait (rest =
UNAVAILABLE, older snapshot = STALE) — a chat turn never blocks on the
force-protection fan-out. The client sends `surface` (TabShell mirrors the
active tab onto `<body data-tab>`) so "this" has a referent. The system
identity broadened from "scheduling assistant" to scheduler + ops analyst;
action-block grammar unchanged. Adds ~600-900 input tokens per turn.

### ⌘K command palette (`lib/commandPalette.ts` · `components/CommandPalette.tsx`)
⌘K / Ctrl+K (was quick capture — capture is now an entry INSIDE it) opens a
palette from which every surface is reachable by name: tabs, the four OSINT
panes, SITREP bases, I&W boards, Regional countries, family members, docs,
Preferences sections, and the actions (brief, digest, capture, assistant,
push-alert setup) + "Search docs for …" as a trailing full-text fallback.
Ranking is PURE + tested (`rankCommands`: every token must match — AND;
exact label > prefix > word-start > mid-word > scattered subsequence; an
exact multi-word label beats a keyword hit; keywords weigh 0.7, hints 0.8).
Entity lists come from endpoints that already exist (`/documents/titles`,
`/sitrep/bases`, `/warning`, `/force-protection`, `/family/roster` — 403 for
crew is silently absent), fetched on FIRST OPEN and refreshed after 5 min —
never on page load, no model call. Selection dispatches window events; the
palette holds no tab state. **Door-in events added for it** (keep them when
refactoring a tab): `docs:open` (id, DocumentsTab), `watch:focus`
({kind:"sitrep"|"iw", id}, WatchPane — registered regardless of `armed`),
`regional:select` (country, GroundTruthTab — parked in a ref until the rail
has the country, so the default-select can't overwrite it), `family:focus`
(person id; FamilyTab mounts on open, so the palette ALSO parks the id in
`sessionStorage["family.focus"]` which the tab consumes on mount),
`prefs:open` (group key → TabShell opens the drawer then fires
`prefs:focus-group`, which PreferencesDrawer answers with `openAndScrollTo`),
`capture:open` / `brief:open` / `digest:open` (TabShell), and the existing
`app:navigate` / `osint:set-pane` / `docs:search` / `assistant:open`.
Header gets a ⌕ ⌘K button; the phone drawer gets a full-width "Go to…".

### Installable app + web push (`lib/alerts.ts` · `lib/pushDispatch.ts` · `public/sw.js`)
The alert computation was lifted out of the route into **`lib/alerts.ts`**
(`computeAlerts()`, 5-min cache, same four predicates) so the push dispatcher
reads it without an HTTP hop. **How pushes fire — there is no cron on this
host**: every `/api/alerts/check` hit ALSO runs `dispatchPush()` (rate-limited
to one pass per 4 min), which compares the current list against EVERY
subscription's own `seen_ids` watermark (`push_subscriptions` table; the
server keeps no global one) and sends the difference as ONE notification per
device (`lib/pushSelect.ts`, PURE, tested: never re-notify an id still in
effect, forget it once it clears so its return is news, cap the set). What
drives those hits: the capture extension's poll, an open dashboard tab
(`components/AlertHeartbeat.tsx` — 10-min, visible-only, armed only when the
account has ≥1 push device), and an installed Chromium PWA's `periodicsync`.
If nothing polls, nothing is sent — the setup card says so.
- `public/sw.js` handles **push + notificationclick + periodicsync ONLY — no
  fetch handler, no caching.** A stale dashboard that looks current is worse
  than a login page; do not add offline caching.
- `public/manifest.webmanifest` + `icon-192/512/512-maskable/apple-touch-icon/
  badge-96.png` (rendered from `app/icon.svg` by headless Chromium; re-render
  if the SVG changes) + `app/layout.tsx` metadata (`manifest`, `appleWebApp`,
  `icons`). iOS only permits web push from a Home-Screen-installed page.
- VAPID keys from env (`VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT`,
  `.env.example`; generate with `npx web-push generate-vapid-keys`). Unset →
  feature off, `/api/push/subscribe` GET reports `configured:false`.
- `/api/push/subscribe` GET (configured + public key + device count) · POST
  (store this browser's subscription under the signed-in user, optional test
  push) · DELETE. Per-user — crew get their own devices' alerts. 404/410 from
  the push service drops the row.
- UI: `components/preferences/PushSetupCard.tsx` under Watchlist in
  Preferences → Profile. State is read from the browser each time (permission
  + existing subscription), never assumed from localStorage.
- `web-push` is a **runtime `dependency`** (pure JS: asn1.js/http_ece/jws —
  no postinstall, no native build; the lockfile's three `hasInstallScript`
  entries are the pre-existing fsevents/sharp/unrs-resolver). esbuild stays `0`.

### Morning Brief inputs are gated (the thin-brief fix, 2026-09-30)
The brief is day-cached, so WHATEVER the first `/api/briefing` POST carries
is the day's brief. After the August spend cut the OSINT feed loaded only
while its tab was open, and newsletters ride Gmail and often land after the
first articles — so the first POST went out with no OSINT signals and no
newsletter bullets, the model wrote a short brief, and it was cached all
day. Three parts, keep all three:
- **`OSINTTab` loads the feed ONCE at mount** whatever tab is showing
  (`/api/osint/feed` is RSS/capture merging, no model call). Triage (the
  paid step), the situation line and polling stay `active`-gated, so the
  brief sees the deterministic half of the signals (watchlist hits +
  corroborated clusters) until the tab is opened. `onFeedLoaded` reports
  the first settle up.
- **`TabShell` gates `prefetchBriefing` on four readiness flags** —
  `calendarReady` (12-s grace), `newslettersReady` (set by
  `onNewslettersChange`), `osintReady` (set by `onFeedLoaded`), the latter
  two with a 25-s grace so a dead Gmail/feed never blocks the brief — and
  fires after a 1.5-s settle so the child effects that report
  `osintTop`/`newsletters` land before the POST (child effects run before
  the parent's in the same commit).
- **Bounded upgrades** (`lib/briefingUpgrade.ts`, PURE, tested, shared
  by client and server): a cached brief carrying `inputs` with ZERO
  newsletters, ZERO OSINT signals **or ZERO articles** regenerates when a
  later request brings them (some → more never upgrades a brief WITH
  sections; a brief with no `inputs` never upgrades). The day is capped at
  `MAX_GENERATIONS` = 3 model calls via a `generations` count stamped on the
  cached object (the legacy `upgraded:true` reads as 2). `briefingPrefetch`
  re-asks 16 s after its last POST (past the 15-s rate limit); the route
  applies the same rule before spending.
- **The headline-only brief (2026-10-04).** The Glance card showed one
  sentence ("State ordered departure in effect for Jordan …") all day. The
  modal's fallback path had POSTed the moment it opened on a phone, before
  the news feed had loaded — ZERO articles and (the modal never sent them)
  no OSINT signals. The model built a headline from the force-posture line,
  every section came back empty, the empty-brief guard passed because the
  headline existed, and articles were not in the upgrade rule, so nothing
  replaced it. Three fixes, keep all three: (1) `BriefingModal` WAITS for
  articles up to `NEWS_WAIT_MS` = 20 s ("Waiting for today's news to
  load…") before posting, and sends `osint` like the prefetch does
  (`osintTop` prop from `TabShell`); (2) the route refuses to CACHE a
  sectionless brief (`isSectionless` — no key developments, stories or
  focus) when articles were supplied — that shape is the salvage of a
  truncated reply, answered 502 "incomplete — please retry"; with zero
  articles it is an honest stopgap and IS cached; (3) a cached sectionless
  brief upgrades whenever more articles exist than it was built from, under
  the same generation cap.

### Morning Brief cross-device cache
`briefing_cache` PK is **(date, user_email, tz)** — zone-briefs coexist per
day, so devices in different timezones (Auto mode, traveling) don't ping-pong
regenerate. Reads are tz-scoped; `generatedAtMs`/`generatedTz` are baked INTO
the cached briefing object so every path shows "generated H:MM · Zone". The
"Your day" block (tasks + keep-in-touch) and Base SITREP LEDs are fetched live
at modal open, deliberately never baked into the cached AI text.
KEY_MIGRATIONS entries carry a per-entry marker `column` (the runner checks
`pkIncludes(table, column)`).

### README screenshots (`docs/` + `docs/mockups/`)
`hero.png` was re-rendered 2026-10-02 from `hero.html` (clock row, the OPEN brief overview with key developments + suggested focus, seven-tile status row, OE delta with the attention line, demand horizon with the Crews strip and the Verified footer); the shot is 1600×1560 now that the brief is open and the demand card sits below Needs You Now. The Chromium in the build sandbox lives at `/opt/pw-browsers/chromium`; `render.sh` needs `CHROME=` pointed at it (it is not on PATH).

The README hero/feature PNGs are **illustrative renders** built from mockup
HTML in `docs/mockups/` (same design tokens as the app; the README says so).
Regenerate after UI changes with `sh docs/mockups/render.sh` (needs Chromium;
`CHROME=<path>` override). Keep shots in sync when a pictured surface changes
materially. No Playwright/npm involved — plain headless-Chromium screenshots.

### Tracking: one Track command (2026-10-06, `docs/REVIEW-2026-10.md` §7 — "the settings are clunky")
What the app tracks still lives in the same four lists (`forceLocations`,
`countriesOfInterest`, `metarStations`, `sitrepBases`, plus `mustTrack` and
`trackedLocations` for civil places) — no storage migration — but there is
now ONE view of them and ONE command that changes them, and the three
drawer editors that each held a stale copy of one list are gone.
- **Pure** (`lib/trackingRegistry.ts`, tested in `tests/trackingRegistry.test.ts`):
  `buildRegistry(prefs, profile)` folds the lists into one `AirfieldRecord`
  per ICAO (roles posture / metar / sitrep / star, own-force `hub|spoke`,
  `auto` = an `mp-` id) and one `CountryRecord` per country (posture / ★,
  the declaring AOI), labels the exclusions (`describeExclusions`), and
  writes the `summary` line. `planTrack(prefs, profile, req)` computes the
  next state of EVERY list for one request — a manual row gets a `tr-` id;
  removing an AUTO row records its `mp-` exclusion so Apply will not bring
  it back; tracking an excluded thing lifts the exclusion; ★ on an airfield
  re-runs `sitrepBasesForStars` (hub first) and NAMES what it displaced; a
  full list is a `warning` with the thing not added, never a silent drop of
  something else; `undo` is the exact inverse request. `planRestore` lifts
  one exclusion and puts the row back now. Country strings are normalised
  at every boundary by **`lib/countryNames.ts`** (`normalizeCountryName`:
  ISO2 → name, feed aliases → one spelling; `sameCountry`) — before this a
  base whose country was "JO" never joined its "Jordan" posture row.
- **Apply is pure too** (`lib/missionApplyPlan.ts` `planApply`): the same
  drift → exclusions, manual-wins merge and caps as before, returned as
  `next` lists + a `diff` (adds / drops per list, SITREP from → to,
  `drifted`, `empty`). **`materializedIds` is now exactly the derived ids
  WRITTEN** — the old apply recorded everything the derivation produced,
  so a derived base a manual row already held was "missing" at the next
  apply and silently excluded forever (test: "a manual row holding the key
  is not recorded as materialized"). `applyMissionProfile(raw, picks,
  { dryRun })` returns the diff without writing; the editor's Apply is now
  **preview → confirm**, and the declaration **autosaves** (debounced PUT,
  owner, after load — "Save declaration" is gone).
- **Server** `lib/trackingOps.ts` → **`/api/track`**: GET = registry +
  `canEdit`; GET `?q=` = candidates (exact ICAO through `resolveAirfield`,
  the curated catalogue by name/ICAO/country, what is already tracked, the
  country name pool; places are geocoded by the CLIENT via
  `/api/osint/geocode`); POST `{op:"track", kind, …, roles}` /
  `{op:"restore", id}`, owner-gated. An airfield request may carry ONLY an
  ICAO — `buildTrackRequest` resolves coordinates from the registry or the
  shared resolver, so every button sends the same one-liner. A successful
  write drops the commands / force-protection / SITREP / brief caches.
- **UI**: `components/TrackPicker.tsx` (mounted in `TabShell`, opens on
  `track:open` with a `TrackPrefill` — `lib/trackClient.ts`
  `openTrackPicker`): search → candidate → role checkboxes (defaults for a
  new field: posture + METAR; SITREP and ★ are deliberate) → one POST →
  result lines + **Undo**. `components/preferences/TrackingPanel.tsx`
  ("What you track", Preferences → Mission, above the profile editor): the
  summary strip, ＋ Track…, airfields with per-role chips + hub/spoke/AUTO
  badges + ✕, countries with posture/★ + ✕, civil places, and an
  **Excluded from Apply** fold with Restore. Track buttons: every Crisis-map
  node/posture/NEO popup, the situation-room "not in the posture watch"
  line, the command board's `unwatched · track` and no-field rows and empty
  states, the Force posture board's empty states, Glance reach rows naming
  an unwatched country, and ⌘K "Track a country or airfield".
- **Routes fixed on the way**: `/api/user-prefs` POST now PRESERVES
  `forceLocations` / `countriesOfInterest` / `metarStations` /
  `trackedLocations` when absent (the drawer no longer sends the first
  three) and the drawer re-reads the row on EVERY open (it loaded once per
  session and saved its stale copy over edits made elsewhere);
  `/api/sitrep/bases` POST is owner-gated (it wrote the shared row for any
  crew member); `CrisisMap` read `localLat`/`trackedLocations` off the
  `{ prefs }` envelope, so the Tracked layer and the home marker were
  always empty. `resolveAirfield` and the prefs sanitisers normalise the
  country. No new npm dep (esbuild `0`).

### OSINT tab rebuilt as the command board (2026-10-06, `docs/REVIEW-2026-10.md` §6, all four decisions as recommended)
`OSINTTab.tsx` pane model is now `"commands" | "feeds" | "sources"`. **Watch
and Regional retired INTO Commands** (`WatchPane.tsx`, `GroundTruthTab.tsx`
and `ConvergenceCard.tsx` are deleted); every legacy `osint:set-pane` id
(`watch`/`regional`/`crisis`/`sitrep`/`iw`/`ground`) lands on Commands and
the follow-up `watch:focus` / `regional:select` event picks the level. The
interactive prototype the design was approved from is
`docs/mockups/osint-prototype.html`.
- **One page, one hierarchy** (`components/osint/CommandBoard.tsx`,
  hidden-mounted like the old Watch pane; arms on first activation): **Where
  to look first** (the primer) → **My airfields** (hub · spokes · ★ fields,
  five LEDs each, a SITREP one click from anywhere) → **Combatant commands**
  (one row per AOR: I&W · posture · bases · demand 7 d · events · Δ since
  look, with a WHY; ★ first then worst; quiet commands fold into one "N
  other commands" line — present, never hidden) → **the picture** (the
  Crisis map + its events list). A command row drills IN PLACE: its boards
  (compact cards; the full `WarningBoard only=[id]` inline on tap) → its
  countries (★ first, then worst; posture, chronicity, driver, pinned
  field's LEDs, Δ, events) → a country opens its **situation room**
  (`components/ground/CountryRoom.tsx` — the Regional dossier extracted into
  a component that fetches `/api/ground-truth` + the AI SITREP on mount) and
  its airfields → a ★/hub/spoke field opens the full `SitrepPanel single`
  (no duplicate LED strip, no add-base control); a non-SITREP field says
  "★ to get a SITREP" and the tap stars it. A breadcrumb replaces the
  subtitle while drilled; "collapse all" closes every level.
- **The rollup is PURE** (`lib/commandBoard.ts`, tested): `commandBoard(input)`
  → `rows` (one `CommandRow` per AOR with `why`, `quiet`, `score`) +
  `details` (boards / `CountryRow[]` / `FieldRow[]` / events / deltas per
  AOR) + `myFields`. Disciplines: UNKNOWN counted and named, never folded
  into green; a ★ country with no posture row is present and flagged
  `unwatched` (★ ORDERS AND PINS, never adds tracking); `escalatedToday` =
  composite changed AND got worse. **The primer is PURE** (`lib/primer.ts`,
  tested): tiers 1–7 — posture escalated today to RED › board at ALERT › an
  airfield worse than yesterday with a RED LED (or a ★/own field at amber) ›
  board at WARNING and deteriorating › demand RISE against thin crews ›
  convergence breadth ≥3 › I&W calls due — ★ breaks ties inside a tier; a
  standing (chronic) red is NOT a tier; every item carries a `door`
  (`→ CENTCOM › Jordan › OJAQ`) that `CommandBoard.go()` opens exactly; the
  footer names quiet commands ("absence of signal, not evidence of calm")
  and every source that is down. Cap `PRIMER_MAX` = 6.
- **Server** `lib/commandsAssemble.ts` → `GET /api/commands?since=`: the
  SHARED gather (posture via `forceProtectionCached`, SITREP summaries per
  base with `sitrepStub` on failure, boards with `ProblemGeo.aor`, demand,
  alerts given an AOR by their id, events = significant disasters +
  departure advisories + top UCDP points, convergence via the new
  `lib/convergenceAssemble.ts` (the route now calls it too), calls due,
  crew mismatch) is cached 5 min; the PER-USER delta (`buildOeSeries` ×
  `surface_state.osint`) is layered on per request. **Latency rule**: the
  route answers 202 `pending` within 8 s on a cold assembly and the board
  polls (≤12 × 8 s); the client passes back the first response's `sinceMs`
  so the delta keeps its anchor after the tab bumps its own last-seen. A
  thrown assembly returns a stub with `error` for 60 s. **`✦ Read (AI)`**
  = `POST /api/commands/read`, on tap only (sonnet over the DETERMINISTIC
  rows + primer, cached 15 min per fingerprint, `commands_read` in the
  ledger).
- **`ProblemGeo.aor` is DECLARED** (`CENTCOM_GEO` → CENTCOM; `problemFromSeed`
  → the AOI's `aor`); `demandAssemble` and `demandVerifyAssemble` read it
  instead of the bbox centre (O1). `WarningProblemSeed.ownHubs` (hub +
  spokes from `deriveTracking`) leads a board's `hubs` inside the bbox, then
  AMC hubs, then gateways (O6). `SitrepSummary` carries `country` + `aor`
  and `worse` now compares all five LEDs (infra/spectrum null on older rows
  = unobserved, never green) (O6).
- **Must-tracks** (`MissionProfile.mustTrack = { aors[], countries[],
  icaos[] }`, `sanitizeMustTrack` / `toggleMustTrack` / `isStarCountry`,
  tested): the board's ★ taps and the Mission Profile editor's new
  `MustTrackEditor` write the same field — `PATCH /api/mission-profile
  { mustTrack }` (owner) → `patchMustTrack`, which also keeps the SITREP base
  set in step via the PURE `sitrepBasesForStars` (hub first, ★ ICAOs in
  declaration order, then the current set, cap **`SITREP_MAX` = 6**; an
  unknown ★ ICAO is resolved through `resolveAirfield`, one that resolves
  nowhere still stars but gets no slot). `/api/sitrep/bases` and the Apply
  picks use the same constant. `deriveTracking` orders SITREP candidates
  hub › ★ › spokes › AOI picks. `missionSummaryLine` appends the
  must-tracks (the AI context sees them).
- **The map follows the board** (`CrisisMap` props `boardAor`, `starAors`,
  `myFields`, `sinceMs`): opening a command sets the AOR filter (map dots,
  force rail, events list) until a chip overrides ("follow the board"
  restores; a reload with nothing open keeps the remembered chip); every
  ★ command always has a chip (O6); the list is **⚠ Significant events**
  (it never was only disasters) with lenses **near my airfields** (own + ★
  fields, ≤600 km) and **new since look** (events with a time after the
  user's last look — undated rows never claim NEW), and a `new` marker per
  row. `ReactivationCard` ("Back on the board") stays, under the primer;
  convergence feeds the primer instead of a card.
- Doors in (keep when refactoring): `watch:focus {kind:"sitrep"|"iw", id}`
  and `regional:select <country>` are handled by `CommandBoard` (registered
  regardless of `armed`; a request that arrives before the data lands is
  parked and applied when it does). The palette's base/board/country entries
  and Glance's tiles dispatch to Commands.
- **Add / remove / hub·spoke from the board (2026-10-07, "I wish it were
  easy to add and remove airfields right from the airfields tab and the
  country list … and update if a location is a hub or spoke")**. Every
  write goes through the ONE Track door — no board-local state:
  - **＋ Track…** on the My airfields header (`openTrackPicker({kind:
    "airfield"})`) and **＋ Track in <country>** on each country's
    Airfields header (search prefilled with the country). The strip now
    renders for the owner even with NO own-force field, with the empty
    state saying "＋ Track… then mark it hub or spoke".
  - **✕** on every airfield card / row (`untrackAirfieldBody` — all four
    roles off; a hub/spoke loses its role ON THE SAME WRITE via op `role`
    + `then`, so the strip and the lists cannot disagree) and on a
    country row that is in the posture watch or ★ (`untrackCountryBody`).
    A field present only because its country's fields are tracked has no
    country-level ✕ (nothing to remove). The AUTO-row rule is unchanged:
    removing an `mp-` row records its exclusion (the change line says so);
    Restore lives in Preferences → Mission → Excluded from Apply.
  - **hub / spoke switch** (`RoleSwitch`, on My-airfields cards and on
    every airfield row under a country): the lit chip is the current role,
    tapping it again clears the role. PURE rule `setOwnForceRole(profile,
    field, role)` in `lib/missionProfile.ts` (tested): ONE hub —
    promoting a field demotes the previous hub to a SPOKE, never out of
    the declaration (a warning names it when the spokes are full or the
    old `homeIcao` is uncurated and unresolvable); a field is never in
    both lists; demoting the hub to spoke leaves no hub and says so;
    assigning a role lifts that field's `mp-b-`/`mp-m-` exclusions;
    `undo` is the exact ordered sequence of role ops. Server
    `applyOwnForceOps(ops, then?)` in `lib/trackingOps.ts` (POST
    `/api/track {op:"role", ops:[{icao, role}], then?}`, owner-gated):
    resolves the field (profile → registry → `resolveAirfield`), ENSURES
    an own-force field is tracked (posture + METAR added only if missing —
    "spoke but unwatched" is a contradiction), keeps the SITREP set
    hub-first through `sitrepBasesForStars` (the ★-tap rule), runs the
    optional `then` request on the same in-memory state, saves once, and
    drops the commands / posture / SITREP / brief caches. The response is
    the ordinary `{changes, warnings, undo}`; `undo` is `{op:"role", ops,
    then}` so one tap reverses the whole write.
  - **Undo strip**: the board shows the server's `undo` for the last
    write in a sky strip above My airfields for 20 s (`postTrack` already
    toasts the change lines). The board now reloads on `tracking:changed`
    (it only listened to `force-locations:changed` before, so a Track from
    the picker or the Weather tab did not refresh the rows). Crew see the
    rows read-only (`canEdit` from `/api/commands`); the ★ keeps its toast.
  - The Mission Profile editor is unaffected (it re-reads on open); a role
    set here shows there as the hub/spoke declaration, and Apply derives
    from it as before.
- **Several hubs, more slots, and a stop-tracking control that cannot be
  mistaken for close (2026-11-24, "the stop tracking button … is really
  easy to confuse with the close window button" · "I want to be able to
  add multiple hubs and spokes and want more than 4 airfield slots")**.
  - **Hubs**: `MissionProfile.moreHubs` (additive, absent on older rows)
    holds hubs beyond the PRIMARY (`homeIcao` / `home`, which every older
    reader still sees as "the hub"). `allHubs(profile)` / `hubIcaos(profile)`
    in `lib/missionProfile.ts` are the ONE reader — never ask `home` alone
    whether a field is one of your hubs. `MAX_HUBS` 6 (primary included),
    `MAX_SPOKES` 8 → 12; the sanitizer drops a hub listed twice and a spoke
    that is also a hub (the hub wins). `setOwnForceRole` (tested): making a
    field a hub ADDS it — nothing is demoted any more; the first hub
    declared becomes the primary; removing the primary promotes the next
    hub; `{ primary: true }` (also on `OwnForceOp`, passed through
    `/api/track {op:"role"}`) puts a hub first, the old primary staying a
    hub; undo of a removed primary carries `primary: true`, so it comes
    back as the primary. Every hub derives as "Own force — hub", every hub
    takes a SITREP candidacy and a slot first (`sitrepBasesForStars` takes
    a list), the registry / command board / Glance "mine" / theme seeds /
    summary line read all hubs. Editor: "Hub · primary" input, more hubs as
    chips (↑ primary, ✕), one ICAO box with "add hub" / "add spoke".
  - **Slots**: `SITREP_MAX` 6 → **12** (hubs first, then ★). Each base is a
    full SITREP assembly; GDELT local news runs through the one 5.2-s gate,
    so on a cold start the later bases read their local-news line stale /
    UNKNOWN for a pass — said, never guessed.
  - **Stop tracking**: `Untrack` (`boardBits.tsx`) is a TRASH glyph
    (`StopTrackIcon` = lucide `Trash2` in `lib/icons.tsx`), never an ✕, and
    takes TWO taps — the first arms it ("remove?" in red, disarms after 4 s,
    on pointer-leave or Esc), the second removes (Undo still offered). In
    the room drawer it is the labelled form ("Stop tracking" → "Confirm —
    stop tracking ETAD"), and the drawer's close button reads "✕ Close"
    with "nothing is removed" in its tooltip.
- **Back on the board — dismiss (same day)**: `ReactivationCard.dismiss`
  dropped the row before checking the response, so a crew member (the
  POST is owner-only — the key lands in the shared prefs row) saw the row
  vanish and return on the next load. It now checks `res.ok`, names the
  reason (owner only / HTTP n) and leaves the row.
No new npm dep (esbuild `0`).

### The room (2026-10-07, `docs/REVIEW-2026-10.md` §11 C + A′ + C′ + R4, all three decisions as recommended)
Built from `osint_v1.pdf` ("the country under a command doesn't look
elegant … airfields are nested too deep"). A country, an airfield or a
board is a PAGE in ONE drawer; the command rows drill to boards + countries
only; every tracked airfield has a register of its own by command.
- **`lib/room.ts` (PURE, tested)**: `RoomRef {kind: country|field|board,
  id}`; `parseRoomParam` / `roomParam` (`?room=country:Germany`,
  `field:ETAR`, `board:mp-x` — the ICAO upper-cased); `doorRoom(door)`
  (icao › problemId › country); `roomSiblings` (countries in board order,
  the command's fields, boards) for ‹ ›; `roomAor`; `fieldWorst` (worst
  of SITREP LEDs or posture; UNKNOWN is its own value); `airfieldsByCommand`
  (one group per command, worst first, UNKNOWN last, hub › ★ › spoke › rest
  inside). `findField` / `findCountry` / `allFields` search the board's
  rows AND the ★-only pinned strip (a ★ ICAO with no posture row is still
  a page).
- **`components/osint/RoomDrawer.tsx`** *(RETIRED 2026-12-10, OSINT phase 2 — the same content is now `RoomBody.tsx`, inline in the level panel; see "OSINT reorganization … phase 2")*: fixed right drawer (62 % wide on
  desktop, full width on a phone) with a scrim; header = breadcrumb
  (command › country › field), ‹ › through `roomSiblings`, **⇥ pin** (xl
  only — the board becomes `xl:grid-cols-[minmax(0,1fr)_minmax(520px,46%)]`
  and the drawer a sticky right column; remembered in `localStorage
  commands.roomPinned`), ✕. Keys: Esc closes, ← → are the siblings
  (ignored in inputs). Pages: **country** = `CountryRoom` with
  `section` (overview / incidents / news / civil / health / spectrum —
  `hideHeader`, kept mounted across tabs so the dossier fetch runs once)
  plus an **Airfields** tab the drawer renders itself (`FieldTile`s with
  LEDs, hub/spoke switch, ✕, ＋ Track in <country>); **field** =
  `SitrepPanel single` with `section` (sitrep / weather / ops / threats /
  infra / spectrum / history), a field with no SITREP slot shows "★ Get a
  SITREP" and the tap stars it; **board** = `WarningBoard only={[id]}`.
  The drawer renders only while the OSINT pane is active and data has
  landed.
- **`components/osint/CommandAirfields.tsx`** (A′, between the commands
  and the picture): chips per command (All / per-AOR counts), **hide
  green** (`localStorage commands.afHideGreen`, the hidden ICAOs named in
  one line), ＋ Track…, a header per command with its worst field and
  driver, rows = ★ · ICAO · role badge · country · driver · five LEDs ·
  posture · hub/spoke switch + ✕ · Δ yesterday · →; a row opens the
  field's page. My airfields stays as the pinned shortlist above it.
- **`CommandBoard` rewired**: `openRoom(ref)` is the ONE door (notes the
  open for `surface_opens`, writes `?room=` with `history.replaceState`;
  `closeRoom` removes it); `go(door)` → `doorRoom`; `watch:focus` /
  `regional:select` / the palette / the primer / the My-airfields cards /
  country rows / field chips / board cards / the airfield register all
  land in the room (the Crisis-map popups still carry Track buttons only —
  they do not open the room). A `?room=` on load is parked
  until the data lands (`TabShell` also lands a `?room=` on OSINT ›
  commands). **The map follows the room** (`boardAor = room's command ??
  open command`). Untracking the field whose page is open closes the
  room. `components/osint/boardBits.tsx` holds the shared bits (`Leds`,
  `Dot`, `Star` — a span, so it nests inside a row button — `RoleSwitch`,
  `Untrack`, `EditOps`).
- **R4 — country codes on the country list**: `commandsAssemble` passes
  every posture / SITREP / own-field country through
  `normalizeCountryName` (`sitrepSummary` / `sitrepStub` too), so "DE" and
  "IQ" join their "Germany" / "Iraq" rows instead of listing beside them.
- **Combatant command is assigned by COUNTRY first (the Weather-tab bug,
  same day: US fields under "—", Erbil under USEUCOM)**. Two causes, both
  in the classifier path, both fixed: (1) `aorFromCoords` puts everything
  above 36°N between the Atlantic and Iran in EUCOM — Erbil is 36.2°N, so
  northern Iraq and north-east Syria read EUCOM by latitude while the
  Unified Command Plan assigns by country; (2) `buildRegistry` listed
  METAR-only stations (the Weather tab's own list) at 0/0 with no country,
  which rendered as "—". Now `classifyAor` = `aorFromCountry` (EXACT
  whole-name match — "Robins AFB, Georgia" is not the Caucasus) › coords
  (0/0 is "no coordinates", never the Gulf of Guinea) › the substring match
  on free text as the last resort; `trackingRegistry` passes the country
  everywhere; `getTrackingRegistry` runs `fillCoords`, which resolves
  coordinate-less stations through `resolveAirfield` (process cache) and
  reclassifies them. `tests/aor.test.ts` pins Erbil → CENTCOM. NOT built:
  a per-airfield manual command override — add one only if a field still
  lands wrong after this (it would be a `Record<icao, Aor>` on the Mission
  Profile, read by the registry and the assembler).
No new npm dep (esbuild `0`).

### OSINT reorganization — option A, phase 1: one place (2026-12-10, "I want to understand the OSINT page from a high level summary and drill down to combatant command, then to country, then to airfield or area" → option A chosen, detailed mockup `docs/mockups/osint-option-a.html` → "go with the recommendation, then start phase 1")
The plan (in the mockup's Build-plan tab) is five phases: (1) one selection,
(2) the level panel replaces the room drawer, (3) the map follows the place
with auto layers by level, (4) events grouped by place + the posture rail's
content into the lists, (5) phone + polish. Decisions taken: areas are
STRAITS and I&W BOARDS now, conflict-zone airspace later (pinned at a FIR
centre — a page would promise more than the data has); the "Your airfields"
shortcut strip stays and must scale (worst first, hubs, ★, then "+N ▾"
grouped by command, sideways scroll on a phone, own-force + ★ only); the map
is a narrow sticky column at the airfield level on desktop; "Auto · by level"
is the default layer view. The mockup's "Nothing lost" tab maps all 66 map /
SITREP / board features to their new home — check it before removing
anything in phases 2–5.
**Phase 1 (built)** — before this three things each held a piece of "where am
I": the drilled command row (`openAor`), the room drawer (`room`), and the
Crisis map's own command chips (`aorFilter`, "follow the board", remembered
per user in `crisisMap.aor`) — so the map could show EUCOM while the table had
CENTCOM open (the 10 Dec export did exactly that).
- **`lib/osintPlace.ts` (PURE, tested in `tests/osintPlace.test.ts`)**:
  `Place {aor, country, leaf: {kind: field | board | strait, id} | null}`.
  `parseAtParam` / `atParam` — the URL is **`?at=CENTCOM/Jordan/OJAQ`**
  (`CENTCOM/board:mp-iran`, `CENTCOM/strait:hormuz`, `field:OJAQ`); reading is
  forgiving (any case, the US prefix, a bare ICAO after a country, encoded
  segments); `placeFromRoomParam` keeps the old `?room=country:Germany` link
  working. `resolvePlace(board, p)` fills what a partial place leaves to the
  board — **a field's command and country come from the board's own row,
  never from the link**; a board takes the command that lists it; a country
  takes the board's spelling; a command alone is a place even when quiet; a
  strait needs its command (the board lists no straits yet). `placeFromDoor`
  (primer door → place, deepest level), `placeRoom` (the room the drawer
  shows: field › board › country; a strait has no room yet), `upPlace`,
  `placeLevel`, `samePlace`, `placeCrumbs`.
- **`CommandBoard`**: ONE `place` state; `openAor` and `room` are derived from
  it, and every way in goes through `setPlace` (writes `?at=`, drops the old
  `?room=`, notes the open): a command row (`setOpenAor`), a room door
  (`openRoom` → resolved place), the drawer's close (back to the command),
  primer doors, `watch:focus` / `regional:select` / a pasted link (parked as a
  partial place until the board lands — "not on the board" only once the
  board is neither pending nor the quick tier). **Breadcrumb bar** at the top
  of the board (`nav[aria-label="Where you are on the OSINT board"]`): every
  level a door, "as of", ↻, and "✦ Read this world" at the world (the
  primer's Read button moved here). The command / room / map now cannot
  disagree. `openFc` (functional commands) was still its own state — domains
  joined the place in phase 2.
- **`RoomDrawer`** took `crumbs` + `onGo` and showed the SAME breadcrumb (the
  scrim covered the board's bar). Retired in phase 2 — there is no scrim.
- **`CrisisMap`**: `aorFilter` is DERIVED from `boardAor` — the map keeps no
  command selection; a chip, a command tag or "My AO" calls `onPickAor`, which
  moves the board's place. "Follow the board" and the per-user `crisisMap.aor`
  UI key are gone (the URL holds the place).
- **`TabShell`** lands `?at=` (and the old `?room=`) on OSINT › Commands.
- Verified in headless Chromium against the build with a routed
  `/api/commands` fixture: 28 checks (row, map chip, country, primer door,
  drawer crumbs, Esc, `watch:focus`, `regional:select`, pasted `?at=` in
  lower case, the old `?room=`, phone width, no page errors); map-check,
  lazy-check and the sweep clean. No new npm dep (esbuild `0`).

### OSINT reorganization — phase 2: the level panel replaces the room drawer (2026-12-10, "start phase 2")
The board no longer opens anything OVER itself: the panel IS the page for
the place, and the map sits beside it.
- **Layout** (`CommandBoard`): breadcrumb → undo strip → a two-column grid on
  `xl` — the LEVEL PANEL (`[data-level]`) left, the map column right
  (`xl:sticky xl:top-2`, its own scroll, `CrisisMap column`). Columns
  `1.1fr / 1fr`; at the AIRFIELD level `1fr / 360px` (the SITREP wide, the map
  narrow) and the breadcrumb's **⇄ wide map** flips it to `360px / 1fr` (the
  SITREP stays left, narrow); leaving the airfield level resets it; a width
  change dispatches a window `resize` so Leaflet re-measures. Below `xl` the
  map follows the panel (phone map-on-top is phase 5).
- **Pages by level**:
  - **world**: Where to look first (the primer, unchanged) · Back on the
    board · **Your airfields** (`shortcutStrip`, see below) · Combatant
    commands (`CommandRowLink` — one compact line of numbers + its why; a
    row is a door to the command, no in-place drill; quiet ones fold;
    ★ Must-tracks panel unchanged) · Functional commands (a row opens the
    DOMAIN) · **All airfields** (the register, folded,
    `localStorage commands.allAirfieldsOpen`) · the sources line.
  - **command**: `CommandHeader` (★, why, six tiles: I&W · posture · bases ·
    demand 7 d · events · Δ since your look) · **Needs you here** (the
    world primer filtered to `door.aor` — same order, never re-ranked;
    "absence of signal, not evidence of calm" when none) · I&W boards ·
    Countries (`CountryRowView`, compact) · Airfields (`CommandAirfields
    aor=` — no chips, that command only) · **Straits** (`straitsIn`) ·
    **Events** (`EventsList`: the board's `detail.events`, first 10, a
    country on the board is a door) · Δ line.
  - **country / airfield / I&W board**: `components/osint/RoomBody.tsx` —
    the drawer's title line, tabs and body, inline, with a sibling bar
    (‹ › and "N of M in the command"). `RoomDrawer.tsx` is deleted; the pin
    (`commands.roomPinned`) is gone.
  - **strait**: `ChokepointBoard focusId=<id>` — the Economy board's own read
    for that one strait (score, UKMTO / MARAD / ACLED chips, AIS, lead,
    incidents) with "all N chokepoints on Economy →" (`app:navigate
    markets`); an id not on the read says UNKNOWN, not quiet.
  - **domain**: the one `FunctionalCommands` row, open; its collapse goes to
    the world.
- **Keys** (board-wide, only while the pane is active; ignored in inputs,
  inside `.leaflet-container`, with a modifier, or while an `aria-modal`
  dialog is open): **Esc** = `upPlace` (airfield → country → command →
  world; area / domain → command / world); **← →** walk `roomSiblings` for
  a room and `straitsIn(aor)` for a strait. A new place scrolls the
  breadcrumb into view when it was scrolled away.
- **`lib/osintPlace.ts` additions (PURE, tested)**: a **domain** is a leaf
  (`{kind: "domain", id: "TRANSCOM"}`, no command) — `?at=TRANSCOM` (also
  `USTRANSCOM`, `domain:spacecom`), level `domain`, crumbs "World ›
  USTRANSCOM", up = the world; `asDomain`, `domainPlace`. **Straits are
  placed by the country that holds them** (`STRAIT_AOR`: Hormuz /
  Bab-el-Mandeb / Suez CENTCOM, Bosphorus / Russian overflight EUCOM,
  Malacca / Taiwan INDOPACOM, Panama SOUTHCOM — coordinates only for an
  unlisted id); `straitAor`, `straitsIn`, `straitName`; a strait link
  without its command now resolves to the declared one, an unknown strait
  is not a place. **`shortcutStrip(fields, cap = 8)`** / `shortcutOrder`:
  worst first (red › amber › UNKNOWN › green), then hub › ★ › spoke ›
  rest, then ICAO; the overflow grouped by command (worst group first)
  behind "+N more ▾". The strip is own-force + ★ only (`board.myFields`),
  scrolls sideways on a phone and wraps on a wide screen; its cards are
  shortcuts (open / ★) — hub·spoke and untrack live on the airfield page
  and the register.
- **Container queries**: the register (`CommandAirfields`) and the country
  rows switch to their many-column grid by the PANEL's width
  (`[@container_panel_(min-width:720px)]:…`, `containerType: inline-size`
  on a wrapper — Tailwind 3.4 compiles arbitrary `@container` variants),
  not the screen's: beside the map the panel is half a screen. Never put
  `container-type` on an element that holds `position: fixed` UI — layout
  containment makes it their containing block.
- `CrisisMap column`: the force rail stacks UNDER the map (`max-h-[46vh]`),
  the map is `xl:h-[56vh]`, and the glyph legend starts FOLDED (it covered
  half the narrower map; phase 3 moves it inline).
- Verified in headless Chromium against the build with the phase-1 fixture
  plus functional rows and a routed chokepoint read: 53 checks (every level,
  the swap, Esc / ← →, the map chip, primer doors, `watch:focus`, pasted
  `?at=strait:hormuz` / `?at=uscybercom` / the old `?room=`, phone width at
  three levels with no overflow, no page errors); map-check, lazy-check and
  the sweep clean (only the known no-data artefacts). Next: phase 3 (map
  auto-layers by level, fit to the place, the legend inline, the toolbar
  above the map, the AOR chips and Demand read retired). No new npm dep
  (esbuild `0`).

### OSINT reorganization — phase 3: the map follows the place (2026-12-10, "start phase 3")
The map no longer keeps any notion of where you are: the board's place sets
what it draws and where it looks.
- **`lib/mapLevel.ts` (PURE, tested in `tests/mapLevel.test.ts`)**:
  `MapLayerKey` / `MAP_LAYER_KEYS` (the map's 34 layers — `CrisisMap`'s
  `LayerKey` is now this type); `autoLayers(place)` — the layers per level:
  world = commands, straits, I&W areas, NEO, forces, labels; command adds
  conflict, ACLED, maritime, disasters, tropical + cone, hazards, hubs, lines;
  country adds GPS, GPS tests, overflight, conflict zones, gateways; airfield
  = the local picture (SIGMETs, nav warnings, radar, conflict zones, GPS,
  overflight, hazards, lines…, no straits); strait = maritime, nav warnings,
  conflict, conflict zones; board = I&W areas, conflict, GPS, NEO, forces;
  domain = commands + `FC_MAP_LAYERS[d]` + `DOMAIN_EXTRA` (TRANSCOM straits /
  lines / forces, SPACECOM GPS tests). `mergeLayers` (your toggles over the
  level's), `toggleOverride` (a toggle back to the level's value is no
  override at all, so the next level can move that layer), `sanitizeOverrides`,
  `autoName`. Extents: `WORLD_BOUNDS`, hand-set `COMMAND_BOUNDS` (the UCP
  areas, not the bbox of every point), a country's own geometry box
  (`geometryBounds` — the largest ring when a country spans the antimeridian)
  with `COUNTRY_MIN_SPAN` 7°, ~16°×11° around a field, ~12°×9° around a strait,
  a board's bbox; `levelBounds(place, ctx)` falls back field → country →
  command → world — never a guessed point.
- **`CrisisMap`**: props `place`, `fieldAt`, `refreshTick`, `onSearch`. The
  View menu leads with **Auto · by level** (the default; the button reads
  "Auto · country +2" with your toggle count; "↺ reset my toggles"); a preset
  still PINS a set (`manual`, the old `crisisMap.layers` key) and survives a
  level change. Your Auto toggles are their own cross-device key
  **`crisisMap.autoLayers`**; a chip says `auto` (on by level) or `yours`. A
  saved view of "View" (the old build's unset label) reads as Auto. **At the
  world, Auto draws a strait only at act / threat and an I&W box only at
  warning / alert** — the world view is the commands and what needs a look.
  `BoundsFitter` fits `levelBounds` when the extent CHANGES (a new place, the
  country geometry landing) or Fit is pressed — a data refresh never moves a
  map you panned. The country box is matched through `normalizeCountryName`
  against the Natural Earth names the Commands layer already loads.
- **Toolbar cleanup**: the AOR chips are gone (the breadcrumb is the one
  control); the Legend popover is gone — an **inline legend** (top-right of
  the map) names what is drawn (six, then "+N · key ▾") and folds open the
  full glyph key; the Demand read and its panel moved to the board's
  breadcrumb bar ("✦ Demand read" at the world and command levels, the read in
  a strip under it); the map's ↻ moved to the breadcrumb (one refresh for
  the board AND the map's feeds, via `refreshTick`); Fit refits the place.
  **Search selects the level** (`onSearch` in `CommandBoard`): a command name
  (CENTCOM / USCENTCOM), an ICAO the board holds, or a country on the board
  opens that place; anything else flies to an AMC hub as before. The View and
  Layers popovers carry `aria-expanded` and close on Esc — the popover takes
  the key (`preventDefault`, capture phase) so the board does not also go up a
  level. The domain effect (turning a functional command's layers on) runs
  only in a pinned preset — in Auto the domain IS the place. `AOR_VIEW` and
  the fit-to-every-event `Fitter` are gone.
- **Superseded notes**: "Crisis map toolbar (decluttered)" (Legend popover,
  Demand read on the bar) and "Crisis tab — one AOR control" (the AOR chips)
  describe the pre-phase-3 toolbar.
- `tools/ui-sweep/map-check.cjs` now also checks: the map opens in Auto, the
  inline legend exists, Auto returns from the menu, a toggle in Auto reads
  `yours`, and ↺ reset clears it. Verified in headless Chromium against the
  build with the phase-1 fixture: per-level layer sets, the CENTCOM fit
  (its tag in view, NORTHCOM / INDOPACOM not), search to country / ICAO /
  command, a pinned preset across a level change, the legend fold, the board ↻
  re-reading the map's feeds; the phase-2 check (53), map-check, lazy-check
  and the sweep clean (known artefacts only). **Deferred to phase 4** (by
  design — they belong with events grouped by place): click-a-marker = pick
  the place, linked hover between list and map, event clusters. No new npm
  dep (esbuild `0`).

### OSINT reorganization — phase 4: events by place, the posture rail into the lists (2026-12-10, "start phase 4")
The map no longer carries a list or a rail of its own: what it knows goes to
the level panel, grouped the way the board reads — by place.
- **`lib/eventGroups.ts` (PURE, tested in `tests/eventGroups.test.ts`)**:
  `EventRow` (the map's events — strike / kinetic / disaster / hazard / NEO /
  tropical / maritime — with the `country` the SOURCE names and the `dyad`);
  `EventScope` (world · command · country · point · box) and `inScope` — a
  named country decides whatever the distance; an unnamed event joins a
  country only within `COUNTRY_NEAR_KM` 500 of its centre, never with no
  centre; 0/0 is not a position; a box may cross the antimeridian. Lenses
  (`applyLens` / `lensCounts`: near my airfields ≤ `NEAR_MY_KM` 600, new
  since your look — an undated event never claims new). `groupByPlace`:
  one group per named country, the rest one "Unplaced · <AOR>" group;
  worst tone first, a placed group before an unplaced one of the same tone,
  never alphabetical. `mergeDyads`: kinetic / strike rows sharing a dyad
  (UCDP dyad, ACLED actors) are ONE line "×N same actors" — the same story
  told N times is not N stories. `gridClusters` / `clusterCellDeg` (6° at
  zoom ≤2, 3° at 3, 1.5° at 4, none from 5) for the map.
- **`CrisisMap`** hands its events up (`onEvents` → `MapEvents {rows,
  allDisasters, fetchedAt, loading, windowNote}`) and renders NO list:
  the "⚠ Significant events" box, its AOR groups and the "All disasters (N)"
  expander are gone from under the map; an **"About these sources"** fold
  keeps the attribution line (ACLED's is mandatory) and the posture feeds'
  health dots. **Conflict and ACLED rows feed the list whatever the layer
  toggles say** (they load always; the list is the picture, the toggles are
  what is drawn); UKMTO joins as `maritime` rows while its layer is on (by
  level at a command, a strait and an airfield). **An event's command is its
  COUNTRY's** (`eventAor` → `classifyAor`), coordinates only when no country
  is named — the check caught Aleppo (36.2 °N) filed under EUCOM by latitude
  and dropped from CENTCOM. Conflict and ACLED points **cluster** at low
  zoom (a ringed count; click fits the cluster).
- **Click = pick** (`onPick: (MapPick) => boolean`): a country polygon, a
  strait marker and an I&W board box open their place — only one the board
  holds (`onMapPick` in `CommandBoard`: `findCountry` / `straitAor` / the
  board's own boards / `findField`); anything else keeps its popup (a
  country nobody watches still shows posture UNKNOWN + Track). Straits and
  boxes carry a Tooltip with the read when they pick. Hubs / CRF / gateways
  keep their popups with "Open room →".
- **Linked hover**: an Events row → a dashed sky ring at the event
  (`hoverEvent`); a Countries row → the country outlined (`hoverCountry`,
  matched through `normalizeCountryName` on the Natural Earth names); a row's
  title flies the map there (`focusEvent`); a marker clicked on the map
  marks and scrolls its row (`onSelectEvent`). Cleared when the place
  changes (a row unmounts without a mouseleave).
- **`components/osint/EventsPanel.tsx`** — the Events section of EVERY level
  (world · command · country · airfield within 600 km of the field, else the
  country · strait within its `radiusKm` · board inside its bbox; not on a
  domain page): header with red / total / places, the lenses, the window
  tally and "as of"; groups of ≤5 lines (+N more), 8 groups then "more
  places"; a group header opens the country when the board holds it; "All
  disasters in the feed here (N)" folds open with type chips (the Weather
  tab's glyph vocabulary, moved here). The command page's old `EventsList`
  (the board's `detail.events`) is gone — the map's rows replace it.
- **The posture rail is retired** (`ForceWatchBoard.tsx` deleted): its
  chronicity / ▲ escalated chips were already on the command's country
  rows; its per-axis signals and links are **`components/osint/
  PostureAxes.tsx`** on the country page's Overview ("🛡 Force posture — by
  axis", the country watch and the pinned base; a dead feed reads UNKNOWN,
  not clear); its **✦ Mobility read** (`/api/force-read`) is on the
  breadcrumb at the world, a command and a country, sharing one read strip
  with ✦ Demand read; its feed dots are in "About these sources". The
  "✈ N within 400 km" aircraft line stays in the posture popups.
- **Superseded notes**: "Crisis watch “All disasters (N)” expander" and the
  ForceWatchBoard parts of "Crisis tab — one AOR control + COCOM grouping"
  describe the pre-phase-4 map.
- Verified in headless Chromium against the build with the phase-1 board
  fixture plus routed conflict / disaster / chokepoint / posture feeds: 28
  checks (grouping by place, the dyad merge, red first, the hover ring and
  outline, clusters at world zoom, the country's / board box's / command's
  own events, Aleppo under CENTCOM, a board box and the Hormuz marker opening
  their pages, the posture axes with a dead feed as UNKNOWN, phone width with
  no overflow, no page errors); the phase-2 (53) and phase-3 checks,
  map-check, lazy-check and the sweep clean (known artefacts only). Next:
  phase 5 (phone: the map on top; Back on the board → Feeds; stale text).
  No new npm dep (esbuild `0`).

### OSINT reorganization — phase 5: the phone, Back on the board → Feeds, stale text (2026-12-10, "keep going")
The last phase of option A. Nothing new is computed; the board reads on a phone
and the leftovers of the old layout are gone.
- **Phone / tablet (below `xl`)**: the board is a flex column with the MAP
  COLUMN FIRST (`order-1`, the panel `order-2`; `xl:order-none` restores the
  side-by-side grid). The map is a **300-px strip** on a phone,
  `sm:h-[46vh]` on a tablet, unchanged at `xl` (`CrisisMap column` height
  classes). **"hide map ▴ / show map ▾"** (`data-map-fold`, `xl:hidden`) folds
  it, remembered per browser in `localStorage commands.mapFolded`; unfolding
  dispatches a window `resize` so Leaflet re-measures the once-hidden box.
- **The levels above, one line each** (`levelBands(crumbs, board, primer)` in
  `lib/osintPlace.ts`, PURE, tested): at the top of the level panel, `xl:hidden`
  (`data-level-bands`), one button per level ABOVE the current one — World
  ("N to look at — <first primer item>" / "nothing to drill into first"),
  the command (its row's `why`, border = its worst posture), the country
  (worst · chronicity · driver; "not in the posture watch — UNKNOWN, not
  clear" for an unwatched one). Each is a door back to that level. No board
  yet → "assembling"; a level the board does not hold → "not on the board" —
  never quiet. Desktop keeps the breadcrumb only.
- **Back on the board → OSINT › Feeds** (`ReactivationCard`, lazy, under the
  Themes card): it is memory — saved items and docs that just became live —
  not the current picture, so it no longer sits under the primer.
- **Stale text removed**: the OSINT header subtitle is per pane ("world ›
  command › country › airfield or area · the map follows" / "N feeds · N
  items" / "captures · live feeds · watchlist" — it said "live aircraft &
  maritime", panes retired months ago); the Feeds empty states pointed at
  "Preferences → OSINT Feeds" and its Test button / 💡 Suggested feeds, all
  deleted in the 2026-10-07 settings move — they now open the Sources pane;
  the Sources feed editor no longer claims a per-feed Test in Preferences;
  "★ commands always have a map chip" (the chips left in phase 3) is gone
  from the Must-tracks note and the Mission Profile editor.
- Keyboard (Esc up a level, ← → siblings) shipped in phase 2.
- Verified in headless Chromium against the build: 21 phase-5 checks (the
  map strip above the panel at 390 px, no horizontal overflow at the world
  and airfield levels, three bands at an airfield, a band opening its level,
  the fold and its memory, the desktop column unchanged, Back on the board
  on Feeds and not on Commands, the subtitles, no stale Preferences text, no
  page errors); the phase 2 / 3 / 4 checks, map-check, lazy-check and the
  sweep clean (known artefacts only); 2,111 unit tests. No new npm dep
  (esbuild `0`).

### OSINT design gaps closed after the revamp (2026-12-10, "Take a look at these screenshots and compare it to the plan" → "yes to all four")
The post-revamp screenshots against `docs/mockups/osint-option-a.html` showed
the structure had landed but four bugs, a pinned old map view, a panel-first
layout and a missing world summary made the page noisier than designed. Four
steps, decisions taken: move a pinned view to Auto once (with undo), "Your
airfields" as a chip row on every level, a narrow panel with a full-height
map, one "✦ Read this ‹level›" button.
- **Step 1 — the bugs.**
  - **Events merged on the PLACE, not the actors.** UCDP's `ConflictPoint.title`
    is the ACTOR PAIR ("Government of Yemen vs …") and `name` is the PLACE
    (`where_coordinates`); the map keyed the dyad on `name`, so "×5 same actors"
    only grouped events at one place. `conflictRowFields(c, now)` in
    `lib/eventGroups.ts` (PURE, tested against the real layout) builds the row;
    a capture or a ReliefWeb situation carries no dyad. The phase-4 browser
    fixture had the two fields swapped — that is how it passed.
  - **Colour is earned by age** (`conflictTone`): red only ≤
    `EVENT_RED_DAYS` 7 and fatal or large (UCDP best ≥ 1 / ≥
    `EVENT_LARGE_FATALITIES` 10; ACLED fatalities; a UKMTO act); amber ≤
    `EVENT_AMBER_DAYS` 30 (a LiveUAMap capture is never red on its own);
    older or undated → the new **`slate`** tone (in the list, grey, its age
    said — `ageLabel` "3 d ago" / "8 wk ago"); a grey place sorts after
    coloured ones. Before this all 61 world events read red.
  - **The event window defaults to 30 d** (`WINDOW_KEY`
    `crisisMap:window.v2`, so a stored "all" that was only the old default
    does not stick); the Events header says "window 30 d · N older hidden
    (UCDP publishes 1–2 months late)" with a **show all** door
    (`MapEvents.windowLabel` / `showAll`).
  - **Shapes across the date line** (SIGMETs, nav warnings, GPS test
    polygons, tropical cones / tracks, your lines, reach rings,
    great-circle lines) go through `unwrapPath` (`lib/mapLayers.ts`, PURE,
    tested) — consecutive points never more than 180° apart, so Leaflet
    draws the short way instead of a band across the world.
  - **The map re-measures its own box** (`SizeWatcher`: ResizeObserver +
    `beforeprint` → `invalidateSize`) — a column that changed width (the
    board layout, the phone fold, printing) left part of the map without
    tiles (the grey right third of the print).
  - Verified in headless Chromium against the build (13 checks: the 30-day
    window and its line, show all, the grey row and its age, ×3 on the real
    layout, a date-line SIGMET under half the map's width, tiles after a
    widening); phase 2–5 checks, map-check, lazy-check and the sweep clean;
    2,120 unit tests.
- **Step 2 — the map gets its space and Auto.**
  - **Layout**: at the world, command and country levels the panel is a fixed
    **440 px** and the map takes the rest (`xl:grid-cols-[440px_minmax(0,1fr)]`),
    sticky and nearly the full viewport tall (`xl:h-[calc(100dvh-12rem)]`); the
    airfield level keeps its wide-SITREP / narrow-map split and ⇄ swap. The
    primer rows put the door on their own line so they read at 440 px.
  - **A pinned old view moves to Auto ONCE** (`UI_KEYS.crisisAutoMigrated`,
    cross-device): a stored preset (anything but "View" / "Auto") is NOT
    restored on the first load after this build; an amber notice
    (`data-auto-moved`) says the map now follows the level, with "↶ Back to
    <view>" and ✕. Once recorded, a view pinned later is restored as before.
  - **The map refits when its box changes a lot** (`SizeWatcher`: > 15 % in
    either dimension → `fitBounds` of the level's extent) — the world was fitted
    into the first, smaller box and sat small in a corner. **Fractional zoom**
    (`zoomSnap` 0.25, `zoomDelta` 0.5) so a fit fills the box instead of
    snapping down a whole zoom step.
  - **Command tags**: anchors moved over water (`COMMAND_TAG_ANCHOR`) and,
    below zoom 2.5, a tag is the name and a tone dot only (the full line —
    I&W · posture · demand — is the hover title at every zoom, and the tag at
    closer zooms); `width:max-content` so the frame wraps the text.
  - **Your fields as diamonds** (own-force + ★, from `board.myFields` with
    `worst` / `role` / `star`): filled by worst LED (UNKNOWN slate, never
    green), a blue edge for a hub, white when it is the place; click opens the
    field; the posture layer no longer draws a second marker for them.
  - **50 / 150 nm rings** around the field at the airfield level (dashed,
    labelled). **Short place labels** (`shortPlace`: before the first comma,
    ≤ 28 chars) on tracked places.
  - Verified in headless Chromium (`s2`: migration + undo, no re-migration,
    panel 440 / map 770 × 806, six tags with no overlap, diamonds, a diamond
    opening its field, both rings, no page errors); steps 1 / phases 2–5,
    map-check, lazy-check and the sweep clean; 2,120 unit tests.
- **Step 3 — the high-level summary.**
  - **World header** (`data-world-header`): one deterministic sentence from
    the board's own rows and the primer's first item (`worldSummary` in
    `lib/osintPlace.ts`, PURE, tested — "2 of 6 commands need a look —
    CENTCOM, EUCOM. Lead: Yemen escalated to RED today. 4 quiet — absence of
    signal, not calm."; UNKNOWN posture is named, never calm; nothing watched
    says so) and "since your last look (3h ago): N worse · M better across K
    commands (…)" or "nothing moved". No model call.
  - **Your airfields is a chip row on EVERY level** (`data-field-chips`, under
    the breadcrumb): own-force + ★ fields in `shortcutOrder` (worst first),
    ★ · ICAO · role · LEDs, the current field highlighted (`aria-current`),
    ＋ Track… for the owner, sideways scroll. The world-page cards
    (`FieldCard`, `commands.mineOpen`) are gone; the 72-h bands stay in the
    All-airfields register.
  - **One "✦ Read this ‹level›" button** (`data-level-read-btn`) replaces ✦
    Demand read, ✦ Mobility read and ✦ Read this world: world → `/api/
    commands/read`; command → `/api/crisis-read?aor=` + `/api/force-read?aor=`
    in parallel (both routes now take `aor`: every line kept only when its
    command is that one — an event's command from its COUNTRY first — the
    prompt says it is scoped, caches keyed per command; a command with
    nothing watched reads "UNKNOWN, not clear", no model call); country /
    airfield → the read is ALREADY on the page (the AI SITREP /
    the Commander's Read, `data-level-read`), so the button fires
    `osint:level-read` (RoomBody brings the overview / sitrep tab forward)
    and scrolls to it with a ring — no second call. Board / strait / domain
    have no read. The answer renders under the breadcrumb
    (`data-level-read-out`, Demand and Mobility as two parts) and is dropped
    when the place changes.
  - **Primer**: each row carries its level tag (`primerLevelTag`: Airfield ·
    Area · Country · Command) and the list folds after `PRIMER_SHOWN` 4
    ("N more ▾" naming the rest).
  - Verified in headless Chromium (`s3`: the sentence, the delta, chips at
    world / command / airfield with the current one lit, a chip opening its
    field, the one button per level, the world read landing, the command read
    calling both routes with `aor=CENTCOM`, the airfield read making no
    request, no page errors, phone no overflow); earlier checks updated for
    the retired buttons and cards, all clean; map-check, lazy-check, the sweep
    (known artefacts); 2,125 unit tests.
- **Step 4 — tidy rows and pages.**
  - **Command rows are ★ · one status dot · name · I&W pill · why**
    (`CommandRowLink`, `data-cmd-row`): the posture dot string, the demand
    label and the "11 ✱ · 0 NEO · 0 ●" counts are gone (they live on the
    command page). The dot is the row's tone (red / amber), else its posture
    (UNKNOWN when something is watched and nothing answered), slate when
    nothing is watched.
  - **The command header names what moved** (`data-cmd-delta`): "Since your
    last look (3h ago): Yemen posture amber → red · OJAQ wx a → g" from the
    board's own `CbDelta`s (red when worse, emerald when better, sky when
    new; six then "+N more"; "nothing moved here" otherwise). The Δ tile and
    the trailing Δ line are gone.
  - **Related places** (`relatedPlaces` in `lib/osintPlace.ts`, PURE, tested;
    `RelatedSection`, `data-related`): a COUNTRY → "Areas touching it" (the
    I&W boards whose box holds its centre, the straits it borders); a BOARD →
    "Countries in the box" (countries on the board whose centre is inside);
    a STRAIT → "Touches" (`STRAIT_COUNTRIES` — geography stated once; a
    country the board does not hold is named "not on the board", never a
    door). A country with no centroid joins no box (never guessed). Not on
    the world, command or airfield pages.
  - **Clusters open in Events**: a conflict / ACLED cluster on the map opens
    a popup (`data-cluster-popup`) — "Zoom in" or **"Open in Events →"**,
    which selects the cluster's first row in the level panel's list and
    scrolls it into view (the list groups the same events by place).
  - Verified in headless Chromium (`s4`: the row's single dot and no counts,
    the header delta naming both moves, Yemen → Iran board + Bab-el-Mandeb, the
    strait page touching Yemen (door) / Djibouti / Eritrea (named, no door),
    the board's countries in its box, a cluster → Open in Events marking the
    row, no page errors, phone no overflow); every earlier check, map-check,
    lazy-check and the sweep clean; 2,130 unit tests. **The four gap steps
    are done.**

### OSINT page loads in tiers; the SITREP first (2026-11-24, "the entire page is useless until the whole thing loads … at least enhance how quickly the SITREP section loads")
The command board was all-or-nothing: `/api/commands` waited 8 s for the
shared gather (posture for every base, every I&W board, demand, events,
alerts, convergence, up to 12 SITREP assemblies, then the functional
sources) and answered an EMPTY stub until it landed, and the room — so the
SITREP — could not open without the board. Now:
- **The route answers in ~2.5 s** (`DEFAULT_WAIT_MS` 2_500): the full board
  if it settled; else the previous picture flagged `pending` (stale-while-
  revalidate — the footer's "as of" and the note "showing the picture from
  HH:MMZ — refreshing…" say how old); else the **quick tier**
  (`CommandsBody.partial`, always `pending`): `quickParts()` reads the prefs
  and the Mission Profile and each SITREP base's summary within
  `QUICK_SITREP_MS` 1.5 s (the same assemblies the full gather is running —
  deduped in `lib/sitrep`; Glance's `/api/sitrep/summary` at page load
  usually has them warm), and `quickBodyFrom` runs the pure `commandBoard`
  with every team surface null → My airfields + the field rows under their
  commands, enough for the room (`tests/commandQuick.test.ts`). The quick
  tier is built WHILE the full assembly gets its wait. A base still
  assembling is `sitrepPendingStub` ("assembling — UNKNOWN until it
  lands"), never "assembly failed" (the summary route uses it too).
- **The client** (`CommandBoard`): a `partial` body renders My airfields,
  the room and the airfield register ("N so far"; posture "assembling…",
  never "not watched"), and says "assembling" where the primer, the command
  rows and the functional rows go — absent is not quiet. A partial body
  NEVER replaces a whole board already held. Polls every 5 s (was 8), up to
  ~3 min.
- **One SITREP assembly is faster** (`assembleSitrepOnce`): the two source
  groups, the ARTCC NOTAMs and the posture-moves read start AT ONCE (the
  second group never depended on the first — a cold base was the SUM of the
  two slowest reads). The four slow, non-weather reads — `disasters`,
  single-base `force posture`, `local news` (GDELT gate), `infrastructure` —
  are bounded at `SLOW_READ_MS` 12 s; past it the read is named in
  `payload.partial`, reads UNKNOWN on its card ("not read in time this pass
  — UNKNOWN, not clear"; `threats.newsLive: false` → "not read … UNKNOWN,
  not quiet", in the pane AND the HTML export — an empty list from a dead
  read never reads "nothing impact-relevant"), and the payload is cached
  only `PARTIAL_TTL_MS` 30 s so the next read, its sources now in their own
  caches, is whole. METAR / TAF / NOTAMs / runways are not bounded here
  (their own fetch timeouts) — they are what a SITREP is for.
- **The room's SITREP** (`SitrepPanel single`) no longer asks
  `/api/sitrep/summary` (the tile strip is hidden there; it started every
  base's assembly and competed with the one field opened), shows "Still
  reading X — shown as UNKNOWN for now" on a partial payload, and re-reads
  quietly after `PARTIAL_REFILL_MS` 35 s, at most twice per base per visit.
- Verified in headless Chromium against the build with a routed quick-tier
  body: My airfields, the "assembling" lines and the register rendered, a
  field card opened the room and fired exactly one `/api/sitrep?icao=`, no
  summary request, no page errors. Not measured: real cold-start times in
  production (every upstream is blocked from the sandbox).
No new npm dep (esbuild `0`).

### Load-time review (2026-11-24, "review the entire app and look for potential enhancements to load times")
Measured, not guessed: the build's first-load JS (`.next/app-build-manifest.json`,
gzipped), a throwaway source-map build for per-module sizes (the config was
reverted), every request the built app fires in headless Chromium in its first
14 s, and two read-only audits of the ~40 routes that answer at page load. Keep
the RULES:
- **First load 238 → 199 KB gzip; the page chunk 126 → 84 KB.** Glance
  statically imported the OE-brief exporter, which dragged in the SITREP
  exporter, SITREP signals, METAR/TAF decoders, the GPS-NOTAM parser and the
  field outlook — now `import()`ed inside the ⇩ OE brief click, in parallel
  with the snapshot fetch (the viewer tab is still opened inside the click).
  `chatterLine` moved to `lib/chatterLine.ts` (re-exported from
  `mobilityChatter`) so Glance no longer carries the 50 KB chatter grammar.
  The OSINT Sources pane and Themes card, the Glance push-setup fold
  (mounted only once opened) and the crew-count editor are `lazyClient`.
  **A component that renders only behind a fold, a pane or a click belongs
  behind `lazyClient`; a lib used only on a click is `import()`ed there.**
- **One request per resource at mount** — `lib/sharedGet.ts` (`sharedGet(url,
  {fresh, reuseMs 5 s})`, never rejects; `{ok, status, body}`): the theme,
  the shell, the news feed and the OSINT tab read `/api/user-prefs` (was 4
  requests), `fetchUiState` (5 readers, was 4 requests at load — values this
  page wrote since are laid over the shared read) and the status row + demand
  card share `/api/demand-horizon`. A reader that re-reads on a "changed"
  event passes `fresh: true`. API requests in the first 14 s: 52–55 → 43.
- **The Google token refresh is shared** (`lib/sharedRefresh.ts`, tested):
  route handlers cannot rewrite the session cookie, so after the hour every
  request of the first page load refreshed with Google on its own. One
  in-flight refresh per refresh token, the result reused until 5 min before
  it expires, a failure never cached, 8-s timeout on the token call.
- **Stale-while-revalidate is the default for a bounded getter**: an expired
  answer in memory is returned AT ONCE flagged `pending` while the refresh
  runs — `getDemandHorizonBounded`, `getSpectrumSummary`, `getPostureMoves`,
  `getThemeReads` (a write still clears it), `assessWarningStale` (the
  `/api/warning` route), `computeAlertsBounded`, `getForceProtectionCached`
  (same watch list, < 30 min), `getDisasters` (< 30 min). Before, each
  expiry made the next page load wait out the whole bound (8–12 s) with a
  usable answer sitting in memory.
- **Fixed unbounded request paths**: `/api/team/crew` awaited the whole cold
  demand assembly (now `getDemandHorizonBounded(3 s)`, `demandPending` in
  the body; its crew-day snapshot is written once per process day, not per
  GET); `getLineReads({maxWaitMs})` accepted the bound and never applied it
  (~19 s cold) — now stale-serve, else the bound, else the declared lines
  with no reads flagged `pending` (202; the Glance strip re-asks every 5 s,
  ≤8; the brief, Ask, the OE brief and the line-count readers treat a
  pending read as UNAVAILABLE, never "no lines"); `/api/alerts/check`
  awaited every stage unbounded (now 10 s, `pending` placeholder answers
  202 and **never drives push dispatch** — an empty list would make devices
  forget their seen ids; the Alerts tile keeps "…" on a pending empty list).
- **Caches where there were none**: `getDisasters` (5 upstream fetches per
  call, called by every SITREP base) — 10 min, one fetch in flight, empty
  read 60 s; `getMissionProfile` — one shared query for 30 s, dropped by its
  only writer `saveMissionProfile`, callers get a `structuredClone`;
  `/api/trends` — 5 min; State advisories — one fetch in flight, a failure
  held 60 s.
- **Off the page-load path**: the weekly-digest prefetch (a Sonnet call on a
  fresh process) fires 45 s after mount, not at it; the daily heartbeat's
  FIRST pass on a fresh process starts 60 s after the call that triggered it
  (it ran the demand horizon, a SITREP per base and the counterspace sweep
  alongside the first page load); `/api/news` no longer awaits the calendar
  trip sync (fire-and-forget; the stored trip answers), reads the trip in
  parallel with the feeds and bounds the trip strip's GDELT read at 3 s;
  `/api/osint/feed`'s four store reads run in parallel.
- **Built 2026-11-25 (the two that held the morning brief):**
  - **`/api/newsletters` lists ids first, then reads the summary cache, and
    fetches full bodies ONLY for misses** (`listMessageIds` per rule ×
    account, then `fetchNewsletterBodies(token, ids)` in `lib/gmail.ts` — 6
    at a time, one retry on a rate limit, refused ids returned and named in
    `failed` as "N messages not fetched — left unread"). Summaries run in a
    BACKGROUND job per (user × second account × app-header): the GET waits
    `WAIT_MS` 6 s, else answers **202** with what is already summarised,
    `pending: true`, `pendingCount`; a poll JOINS the running job (no second
    listing, no second model call); a finished job's answer is reused 30 s;
    `?refresh=1` (sent only on the FIRST request of a manual refresh) starts
    a new one. Mark-read: cache hits at once, misses only once their body
    was fetched, and **never when summaries are switched off** (unread mail
    must not vanish unseen — the old route marked it). `NewsletterSection`
    polls every 6 s (≤20), shows "summarising N new…", and reports to the
    brief / pins the client cache only the FINISHED set (the brief's
    newsletter gate has its own 25-s grace and the bounded upgrade).
    `fetchNewsletterEmails` (list + full) stays for Family / Household / the
    diag.
  - **`/api/gmail` classifies in the background** (job per user × prompt
    hash): waits 6 s, else **202** with the misses as `whySource: "pending"`
    ("triaging… — the model's call lands in a moment", never "not
    triaged"); polls join; the job awaits its cache writes before reading
    done; a finished job's answers count as cached (so a dead cache table
    does not re-send them each poll) and the ids it could NOT classify are
    held 60 s ("not triaged", no re-spend while the model is down).
    `EmailTab` polls every 5 s (≤24) and publishes to the shared cache
    (Glance, Calendar) only the settled list. **The declared AO is OUT of the
    triage hash**: `buildUserContext({...prefs, missionSummary: undefined})`
    keys the cache; the AO rides as a second system block beside the
    corrections — a ★ / hub / spoke edit no longer re-triages the whole
    inbox (the deploy re-triages it once, the hash changed).
- **Built 2026-11-25 (the rest of the list):**
  - **Gmail burst**: a parsed inbox message is cached **6 h**, not 10 min
    (`MESSAGE_TTL_MS` in `lib/gmail.ts`; a message's content never changes
    and the unread LIST, fetched every load, decides what is still unread),
    keyed by account + mailbox + id, capped at 2,000 entries. VIP
    suggestions (`lib/replySignals.ts`) are **stale-while-revalidate**: an
    expired list answers at once and the sent-mail scan reruns in the
    background, one per account; only a mailbox with no stored list waits.
    The scan's concurrency 10 → 6 (it shares the quota with the inbox and
    the newsletter listing). Not done: the inbox read in `metadata` format —
    the classifier and the expanded card need the body.
  - **Calendar**: `getUpcomingEvents` goes through **`lib/keyedMemo.ts`**
    (`createKeyedMemo`, PURE, tested in `tests/keyedMemo.test.ts`: TTL,
    one in-flight call per key, failures never kept, `forget()` bumps a
    generation so a read in flight during a write is not kept) — 60 s per
    account; `createEvent` / `updateEvent` / `deleteEvent` call
    `forgetUpcomingEvents()`; each Google call carries a 10-s timeout; the
    calendar-trip sync passes the account email so a page load reads the
    calendars once.
  - **Digest**: `digest_cache` (one row per user, the UTC day, the JSON) —
    the in-memory map is the fast path, the row the one a fresh process
    reads before paying; both best-effort; the Sonnet call is bounded
    (90 s, one retry).
  - **DB pool** 10 → **16** (`DB_POOL_SIZE` overrides, clamped 4–40; not
    higher because preview and production share one MySQL instance),
    `maxIdle` 4, 60-s idle timeout, keep-alive, 10-s connect timeout.
  - **Counterspace sweep yields** (`setImmediate`) between inspector–asset
    pairs — one 48-h sweep is ~5,800 SGP4 propagations of synchronous maths.
  - `/api/newsletters` survives a dead prefs table (no hide / keep this
    pass) instead of a bare 500.
No new npm dep (esbuild `0`).

### Review 2026-10-28 (loose ends · bugs · performance · coherence) — what changed and the rules it left behind
Four parallel reviews after the October feature run (≈45 commits, 206
files), each finding confirmed by reading the code path before it was
fixed. Keep the RULE, not just the patch:
- **Loose ends.** Orphans deleted: `ChatRail`, `MetarPanel`,
  `MapAOIControls`, `EventCard`, the drawer's feed-tester panel, and the
  routes `/api/osint/test-feed`, `/api/documents/backlinks`,
  `/api/osint/convergence` (the primer reads `lib/convergenceAssemble.ts`
  directly). ~20 dead exports removed (`topOpened`, `isAisConnected`,
  `extractWikiLinks`, `recentUsageRows`, `MoreIcon`, `LEVEL_RANK`, …).
  **The CSP is narrowed to what the app loads**: self, Windy (frame),
  Google fonts, the Google OAuth hosts — TradingView, Twitter and the
  retired aircraft/maritime iframe hosts are gone. Re-adding a third-party
  script or frame means adding its host here deliberately. **The three
  prunes now run** (`pruneOldUsage` 90 d, `pruneOldTrips` a year after
  end, `pruneHouseholdBills` 500 d) from the 6-hourly heartbeat — they were
  written with their tables and never called. `.env.example` documents
  `DB_*`, `AUTH_URL`, `DOD_CA_PEM`/`DOD_CA_PATH` and no longer carries a
  real address (it remains in git history).
- **One LED rollup order** — `LED_SEVERITY` / `worstLedOf` in
  `lib/levelTokens.ts`: green < UNKNOWN < amber < red, empty → UNKNOWN. The
  Weather tab's COCOM header read GREEN for one green field among UNKNOWN
  ones (a reducer starting at "u" ranked green above it). New rollups use
  it; "worse than yesterday" still skips an UNKNOWN yesterday instead.
- **Ask the board follows the latency rule**: the pack's surfaces gather
  IN PARALLEL (fixed order kept), POST starts one background job per (user
  × model × question) and answers 202 `{ pending, ticket }` after 20 s;
  the client polls `GET /api/ask?ticket=` (user-scoped, 10-min jobs, a
  finished job is handed over for 2 min on a re-ask). **The answer cache
  key carries the user** — the pack holds per-user deltas and docs, so a
  crew member was served the owner's cached answer.
- **Alerts run their stages at once** (force · weather · advisories ·
  boards · spectrum · outages/Radar/BGP/NetFlows · UKMTO · lines),
  concatenated in a fixed order; the four outage reads start together.
  New predicates: `ukmto-<strait>-<day>` (a UKMTO-reported ACT ≤72 h at a
  strait a board watches, amber) and `line-<id>-<day>` (a declared line
  reading RED today or tomorrow, amber, kind `line`). The NetFlows collapse
  alert was unreachable under MIN0_MAX (a `ratio == null` guard ran first):
  the alert reads the STATE, and a range-unit drop records under its own
  key **`nflowdrop:`** so the two units never mix. `bgp-` / `traffic-cf-`
  alerts are now placed on a command row.
- **A dead own-source pool is UNOBSERVED.** `getOwnSourcePool()` (memo
  60 s, four doors in parallel) reports `answered`; themes read
  `ownAnswered` only when a door answered (the gatherer never returns null,
  so a fully dead pool read "quiet" and wrote 0s into every baseline).
- **In-flight dedupe on the heavy passes**: `assessWarning` (per board) and
  `assembleSitrep` (per base) — every caller of a cold board or base now
  shares one pass; `resetWarningCache` / `resetSitrepCache` drop the
  in-flight map too. **Writes bump a generation** in the line-read and
  theme assemblers, so a read that started before a save is never cached
  over it. Line reads assemble at their own 8-s family wait whatever the
  caller's bound, and a read with a dead family is kept 60 s, not 5 min.
  Concurrent shared-prefs reads share one query (`getTeamPrefs`, in-flight
  only, each caller gets a `structuredClone`) — never a TTL, because
  several routes write the row and read it back at once.
- **Shared caches where a single slot thrashed**: TAFs are cached per ICAO
  (`getTafReports`, 30 min — the outlook and the H-hour planner read the
  same reports; only misses are fetched); DAIP LOCATION NOTAMs keep their
  RAW answer per ICAO for 10 min (time state re-judged each read);
  Space-Track's satcat / history / current caches are keyed maps (the RUS
  and CHN passes evicted each other and re-queried hourly) with one login
  at a time; an empty resolved fleet reads not-live (never an observed
  calm `rpo:` day); the global mil ADS-B picture is fetched once a minute
  for all boards; UKMTO's store cache honours its limit; failed Radar /
  BGP / MARAD reads are held 60 s; a failed OurAirports load 5 min; a
  failed digest 5 min with one generation per user at a time.
- **Nothing polls a hidden window, nothing heavy mounts unopened.** The
  command board's 5-min poll and Glance's seven polls (and WhereYouAre,
  ThemesCard) run only while visible and catch up on return (Glance:
  `useVisibleTick`); the OSINT contacts strip polls every 5 min, not 60 s
  (each OpenSky bbox spends the IP's anonymous credits the I&W fallback
  shares). **Weather and Tools mount on first activation** (`seenTabs` in
  TabShell) — no Windy embed, forecasts or H-hour read for a tab nobody
  opened; Email's Sonnet action extraction waits for the Email tab.
- **Time**: `wallToMs` picks between the offsets a day either side —
  the doubled fall-back hour resolves to the FIRST instant, a spring-gap
  time to the instant after the gap — and `localIsoToMs` (the H-hour
  forecast hour, the lunar cloud) goes through it, so a DST day is right
  for every hour. SCCD's zone-less stamps parse as UTC (`parseUtc`). The
  H-hour holiday check uses H's LOCAL day (`localYmd`). Past
  `NOTAM_HORIZON_H` (7 d) a quiet NOTAM read is UNKNOWN "not published
  yet", never "no closure at H". `lunarNight` names **polar night**
  (`polarNight`, the budget over the whole window) apart from polar day.
- **Smaller correctness**: UKMTO's decimal regex keeps a leading minus;
  every open analyst note is listed (UNION with the newest resolved); the
  line validator refuses a day outside today…+3 Zulu when given a clock;
  the Routing cell is UNKNOWN with nothing tracked; ThemesCard shows its
  invitation only when the store answered with none; the radar fetch
  ignores its own abort and drops stale frames on an empty index; lift
  chatter reads a region phrase by its cue (an origin region never places
  a post); ToolsTab treats a different place as a stale read; LunarCard
  falls back to the longitude zone, not the device's.
- **Coherence joins built**: declared lines reach every crew-posture caller
  (`getDeclaredLinesBounded` — the primer and the assistant now see "lines
  against thin crews"); the Demand card re-reads on `lines:changed`; a RED
  functional-command cell with a placeable door joins primer tier 4 (`fc:`
  keys); the SITREP Lift row shows tankers beside airlift (the `tanker:`
  series had no reader); LinesStrip's no-slot door is `openTrackPicker`;
  the fleet catalogue date shows on the Posture card; ▸ fold glyphs became
  ▾/▴ and the lunar chart's moonrise/set use ↑/↓ (▲ means worse).
- **Closed 2026-10-29**: the assistant OE context carries the lines, and
  the five unread series have readers — see "Close-out 2026-10-29" below.
- **Found, NOT built (open)**: lines do not feed the Tools Where picker (a
  line carries no coordinates). Closed 2026-11-04 (see "Housekeeping
  2026-11-04"): the duplicate rank tables, `withTimeout` and haversine
  copies, and the cold-start schema pass.
No new npm dep (esbuild `0`).

### Housekeeping 2026-11-04 (no behaviour change, lower drift risk)
- **One `withTimeout`** — `lib/withTimeout.ts` (null on timeout OR
  rejection; eight copies in sensors, assemblers and two routes replaced).
  **One haversine** — `lib/geoMath.ts` (dependency-free so
  `lib/airfields.ts` stays client-safe; `chokepointSignals`, `disasters`
  and `hereAirfield` re-export it for existing importers).
- **One rank per vocabulary**: LED ranks read `LED_SEVERITY`, force-posture
  ranks `SEVERITY_RANK`, I&W levels the new `IW_LEVEL_RANK` (all in
  `lib/levelTokens.ts` / `lib/severity.ts`, higher is worse). `lib/room.ts`
  keeps worst-FIRST ordinals but DERIVES them (3 − rank) so the direction
  cannot drift. Left alone on purpose: disaster (`orange`), H-hour tone
  (`i`), ThreatBoard tone — different vocabularies.
- **Cold start**: `lib/db.ts` stores a fingerprint of the whole schema
  definition (CREATE statements, column / key migrations, secondary
  indexes, the owner whose backfill is part of it) in `schema_meta`; when
  it matches AND every table exists, the ~150-statement pass is skipped —
  three queries instead. Any schema edit changes the fingerprint and the
  next boot runs the full idempotent pass and re-stamps it. **Edit a table
  only through `SCHEMA_STATEMENTS` / `COLUMN_MIGRATIONS` / `KEY_MIGRATIONS`
  / `SECONDARY_INDEXES`** — an ALTER run by hand outside them is invisible
  to the fingerprint.
- **Preferences drawer split** into one file per editor (see the
  Preferences note).
- **Newsletter check page probes subject rules too**
  (`lib/newsletterProbes.ts`, PURE, tested): a subject rule that finds
  nothing in 7 days gets `last30d` (the exact phrase), `looseWords` (every
  word in the subject, any order — a reworded subject) and `anywhere` (the
  phrase anywhere in the message — a masthead whose subject changed);
  sender rules keep `last30d` + `bareWord`. The diag's note says how to
  read each.

### Review 2026-12-21 (security · bugs · performance, everything since 0ef2ce5)
Four read-only reviews over the ~360 files changed since the October review,
each finding checked against the code before it was fixed. Keep the RULE:
- **Security.** (1) A removed crew account keeps NOTHING: the daily-snapshot
  scheduler checks the allowlist before each send and `revokeAutoSend` turns
  the send off and deletes the sealed refresh token; `verifyXUploadToken`
  deletes a capture token whose owner is no longer allowed; an owner may
  revoke anyone's capture token (`DELETE /api/settings/x-token?email=`).
  (2) **A changed snapshot address drops the stored sending permission**
  (`setPendingAddress` clears `auto_enabled` / `refresh_enc` when the address
  differs), and the confirm code claims a try atomically (`code_tries < max`
  in the UPDATE — two parallel guesses can no longer both spend one try).
  (3) **`newsletter_cache` is per user** (`user_email`, additive column +
  index, read through `scopeClause`): the snapshot, the newsletters route and
  "Your watchlist today" read only the caller's own summaries (crew get no
  ✉ pool items on the watchlist); the shared I&W / themes pool reads the
  owner's (no email = owner). (4) The H-hour cache is bounded (200, expired
  swept first) and a hit carries the CALLER's label. (5) `Object.hasOwn` on
  every lookup keyed by a request value (`AOR_LABELS[aor]` read `toString`
  as a command). (6) A theme POST with an unknown `id` is a NEW theme
  (it skipped `THEME_MAX`). Not changed: crew writing themes (by design), the
  themes samples showing owner newsletter subjects to crew (shared team
  pool), body caps applied after a chunked body is read (L6).
- **NOTAMs.** "AD CLSD … MON-FRI 0600-1600" is a CLOSURE, never operating
  hours (`AD_CLOSED_RE` in `operatingHours`); a schedule with "EXC SAT SUN" /
  "EXC HOL" is UNREADABLE (`parseNotamSchedule` → `[]`, never read without
  its exception — "EXC EMERG" exempts traffic and is ignored); "ILS RWY 22
  U/S" is an outage even when the text also says CAT II/III or monitor
  (`AID_ITSELF_OUT_RE`, checked before the monitor / CAT rules).
- **Series and caches.** A line-read pass where ANY slotted SITREP timed out
  is a dead SITREP family (`sources.sitrep` false) — its UNKNOWN never
  reaches the day-peak `line_read_daily`. `resetSitrepCache` bumps a
  generation so an assembly in flight cannot cache its pre-write payload, and
  the expiry runs from when the payload is ready. Alert first-seen: every
  sighting in the store's first 30 min is "there before we looked"
  (`__seed__` marker row) — a partial first pass cannot make the next pass's
  alerts "new since the brief". A failed newsletters job is held 60 s
  (`?refresh=1` passes it). SIGMETs are `live` only when BOTH AWC feeds
  answered; the icing / turbulence reads use whatever SIGMETs arrived either
  way (live decides only whether "none" may be claimed).
- **Snapshot calendar = the WORK calendar**: the account's own primary
  calendar only (shared family / subscribed calendars left out), days in the
  EFFECTIVE zone (active TDY wins), a multi-day event listed on each day it
  covers (`eventsOn`).
- **Ops timeline**: a STANDING RED limit stays in the hourly strips
  (`splitStanding().stripRest`) — a runway closed all 72 h no longer leaves
  the launch strip green with a "best window"; standing AMBER limits still
  leave the strips and every standing limit still leaves the windows.
- **Trips**: a location change is compared EXACTLY — "etad" → "ETAD" moves
  the trip (an ICAO in capitals resolves as an airfield, lower case geocodes).
- **Client.** The brief GET says `regenerating` / `refreshFailed` when today's
  row exists but a refresh is running or failed (the card no longer reads
  ready mid-refresh); a failed newsletters read is NAMED, never an empty
  queue; Glance's pending-SITREP poll reads a ref (stale closure); the ops
  timeline's Esc is taken only when it had something to clear; the command
  board applies only its newest load and keeps polling after a gateway
  error; a door taken live is `forgetDoor`-ed so a remount cannot replay it,
  and the board takes the NEWEST of `watch:focus` / `regional:select`
  (`takeNewestDoor`); a failed prefs / watchlist read no longer resets the
  theme or clears the ⚑ chips; the Lines strip keeps one retry chain and
  shows the lines after 8 tries; the snapshot send polls until its own log
  row lands; a duplicate clock is ignored.
- **Performance.** Linked hover is an external store (`lib/hoverStore.ts`):
  rows write, only the map's `HoverMarks` overlay subscribes — hovering no
  longer re-renders the board and the Crisis map. EventsPanel memoises on the
  scope's VALUE. Ops-timeline lanes are `memo` and the scrub updates once per
  frame. Glance's 4-s cache tick re-renders only when `clientCache.version()`
  moved. Crisis-map layers keep their data for the cycle when the level turns
  them off and on (`layerSeen`). Theme proposals: lift before the regex
  test, compiled phrase sets cached, `hitsOf` memoised, one computation per
  user + signature in flight; `candidateTerms` is memoised by text (8,000).
  `termRegex` compiled once per term. Bounded: the SITREP-read cache (expired
  swept past 200), the brief's day-keyed maps, the snapshot builds. Retention:
  `pruneDailySeries` (sensor_daily + indicator_daily, 400 d) from the
  heartbeat. The CommandBoard pending poll stops while the window is hidden.
- Not changed: a possible second automatic snapshot send if Gmail accepted
  the message but `finishAutoSend` could not write (retry after 10 min); a
  fresh automatic send joining a manual build started seconds earlier;
  `precisionOutageCover` naming the other runway end without knowing it has a
  precision approach (it reads PMC "not reported out" and says confirm it).
Verified: tsc, 2,258 tests, the build, esbuild `0`; the Glance phase-5 page
check, the OSINT gap checks s2–s4 (s1's "red" count fails only because its
fixture's events are now older than 7 days), map-check, lazy-check, the
sweep (no findings) and a new hover check (ring on row hover, cleared on
leave). No new npm dep.

### First-load split (2026-10-28, "press with the lazy load")
The dashboard page's first-load JS went from **423 KB gzip (1,557 KB raw)
to 231 KB gzip (795 KB raw)**; the page chunk from 306 → 117 KB gzip
(measured from `.next/app-build-manifest.json`, `/layout` + `/page` JS,
gzipped). Every split uses `lazyClient` (never `next/dynamic` — see "Lazy
components render on arrival"):
- **Mount on FIRST open, stay mounted** (`seenTabs` in TabShell): Economy
  (Markets), Docs, Weather, Tools. **Mount at load, code as its own chunk**:
  Calendar (the brief waits on its events) and Email (Glance reads the
  triage) — their chunks arrive right after hydration.
- **Dialogs mount on first open** (`seenDialogs`): the Morning Brief, Quick
  capture, the ⌘K palette — every effect in them is `open`-gated, so a late
  mount changes nothing. The assistant's `ChatPanel` loads with the first
  open of the floating assistant (the launcher is all the first paint
  needs). The command board is lazy inside the OSINT tab.
- **Doors into a late tab are parked** — `lib/doorBuffer.ts` (tested):
  TabShell installs a window listener for `docs:open`, `docs:search`,
  `watch:focus`, `regional:select` and keeps the newest of each for 15 s;
  `DocumentsTab`, `DocList` and `CommandBoard` take it on mount. Without it
  a palette / chat / Append door fired 60–120 ms after `app:navigate` would
  open an empty tab, because the tab's chunk was still in flight. **A new
  door event into a lazily mounted surface must be added to that list and
  taken on mount.**
- Still in the first chunk by need: Glance, News (its articles feed the
  brief), the OSINT tab shell (its feed loads at mount for the brief), the
  Track and Append pickers and the selection chip (they listen for doors at
  all times), the framework.
- `tools/ui-sweep/lazy-check.cjs` now also checks, on one page after a
  35-s idle: the docs door before mount (the editor must fetch the parked
  id), the five lazy tabs, the assistant panel and the palette, each within
  2.5 s. Run it after touching TabShell, a `lazyClient` site or a door.

### Code review 2026-10-07 (security · correctness · performance · UI) — what changed and the rules it left behind
Five parallel reviews over the whole tree (140 routes, 108 components, 248
libs), each finding confirmed by reading the code path before it was fixed.
The fixes, grouped by the rule they enforce — keep the rule, not just the
patch:
- **Security.** (1) Uploaded files are served inline ONLY for types a
  browser renders without executing (`INLINE_TYPES` in
  `/api/files/[id]/inline`: png/jpeg/gif/webp/bmp, pdf, plain/csv/json) —
  everything else is `attachment` + `nosniff` + a sandboxing CSP on the
  response. An uploaded `.html`/`.svg` opened in a tab ran as the signed-in
  user on the app origin (any crew member → owner-gated routes). (2) The
  allowlist is re-checked in the **`jwt` callback on every turn**, not only
  at sign-in — a 30-day JWT kept a removed address working; refusing drops
  the Google token so every route 401s. (3) **`lib/safeFetch.ts`** is the
  one door for a USER-SUPPLIED URL (OSINT feeds, the feed tester,
  `lib/rss.ts`): the hostname is resolved and every address must be public
  (`isPrivateAddress` — loopback, RFC1918, link-local, CGNAT, this-net,
  multicast, IPv4-mapped v6 in either spelling; tested), then `redirect:
  "manual"` with every hop re-validated. `isSafeHostname` (the string
  check) stays as the first gate; it never saw a name that RESOLVES to
  loopback or a 302 to one. (4) Owner-gated now: ACLED credential writes
  (+ the env email only to the owner), DELETE on the four shared capture
  corpora (x-import, articles, events, notices), `crisis-diag`, the
  secondary-Gmail `?step=debug`. (5) Error replies are generic (the
  message stays in the server log) on sitrep/read, spectrum,
  economic-warfare, family/household, family/roster,
  watchlist-suggestions. (6) The bearer-ingest routes refuse on
  `content-length` BEFORE reading the body. (7) `/api/newsletters` marks
  mail read only for the app's own fetch (`x-dead-client: 1` header) — a
  state change behind a GET must not be reachable by a link. (8) Feed
  links are kept only when `http(s)` (`lib/rss.ts` `httpLink`, the feed
  route `httpOnly`). (9) The production CSP has **no `unsafe-eval`** (the
  TradingView widgets that needed it are gone; dev keeps it for Next).
- **Correctness (server).** `dismissed_watch_suggestions` was READ but
  never WRITTEN by `saveUserPrefs` — every dismissal (watchlist
  suggestions, Back on the board, family proposals) returned on the next
  load; fixed in the INSERT/UPDATE. `warning_daily.mobility_count`: a NULL
  (dead ADS-B) second write became `GREATEST(0,0)=0` — a fake quiet day in
  the baseline; the upsert is a CASE that keeps NULL as NULL. Household
  bill upserts `COALESCE` amount / due so a partial model pass never erases
  history. Memory consolidation touches `last_updated` on a no-op result
  (every later turn re-ran Haiku over a stable memory). Quick-capture and
  email→event compute "today" in the USER'S zone (`longDateInTz` /
  `todayInTz`), not the server's UTC day. Nominatim non-2xx is never
  cached as "no such place". `gdeltSearchLive` / `gdeltLocalNewsLive`
  carry liveness and the chokepoint `cpact:` series is written only from a
  live read (a dead sensor writes nothing). The SITREP's single-base
  `getForceProtection(…, { record: false })` writes no posture row for a
  field outside the watch; the brief and force-read go through
  `getForceProtectionCached`. `actDaysFor` is keyed by the id set. A
  failed AWC fetch serves last-good METAR flagged `live:false`, never live.
- **Correctness (client).** The command board never replaces a real board
  with a pending / failed EMPTY stub (the "everything blanks and
  regenerates after a change" report — the server now also keeps the last
  body as STALE in `resetCommandsCache` instead of nulling it); door
  events (`watch:focus`, `regional:select`) are applied immediately when
  the board is already loaded (`doorTick`), not on the next poll; one poll
  timer, cleared on unmount. The Economy tab takes `active` and nothing
  there fires while it is hidden (a Sonnet read used to run on every page
  load). `SitrepPanel` carries a load sequence so a slow base cannot land
  under the next base's header. Mission Profile autosave keeps an edit
  made during an in-flight save dirty (`editSerial`). The assistant shows a
  non-OK `/api/chat` reply as an error bubble. Preferences Save no longer
  sends `trackedLocations` (a place tracked while the drawer was open was
  deleted on Save). ⌘K inside the Docs editor does not open the palette.
  `watchlist:changed` has a listener. ⌘K → family member scrolls once the
  card exists. A pending Docs autosave is flushed (`keepalive`) when the
  doc changes under the editor. The situation-room mini-map memoises its
  points so a parent re-render does not re-fit over the user's pan.
- **Performance / cost.** `lib/claude.ts`: `timeout: 180_000, maxRetries:
  1` for every call site (the SDK default was 10 min and two retries).
  **The first cut was 60 s and that was wrong** (2026-10-12: "Request
  timed out" twice in a row, the Threads read failing): Opus writing 4,096
  tokens over forty articles takes 60–120 s, so the brief and the Threads
  analysis were cut off and retried once into the same wall. The ceiling
  has to clear the longest HONEST call; the two Opus long-form routes
  (`/api/threads`, `/api/briefing`) pass 300 s explicitly, short on-tap
  reads pass less. The gateway's own ~30-s 502 is a separate matter the
  bounded-wait / `pending` pattern handles — a server-side generation
  keeps running past it and the next poll takes the cache. GDELT goes
  through ONE process-wide gate (`paced`, 5.2 s apart; a caller that would
  wait >20 s is answered stale with `live:false`) with a 5-min negative
  cache — eight callers, several `Promise.all` fan-outs, against a 1-per-5-s
  limit. Bounded now: `/api/sitrep/summary` (8 s per base → stub flagged
  `pending`, 202; Glance keeps the last real LEDs and re-asks), `/api/
  warning` (12 s per board → `pending`), `computeAlerts` boards in parallel
  and bounded. Per-ICAO METAR cache (only the misses go to AWC; the old
  single slot keyed by the whole set almost never hit). OurAirports fetches
  are bounded (30 s). `getWeatherThreats` memo lives in the lib (route,
  alerts and brief share it). `StatusRow` feeds and the Crisis map's polls
  run only while their pane is active AND the window is visible (an
  open-but-hidden desktop kept every fan-out warm 24/7). Glance memoises
  the posture-move scan; CalendarTab's 5-s tick keeps a stable empty
  array. `PreferencesDrawer` and `FamilyTab` are lazy (`lazyClient` since
  2026-10-27 — see "Lazy components render on arrival") and the
  drawer mounts only while open (`?prefs=` is written to the URL BEFORE
  opening so the on-demand drawer lands on the section). Email action
  extraction uses Sonnet, not Opus.
- **UI consistency** (see `docs/REVIEW-2026-10.md` §13 for the audit):
  `lib/levelTokens.ts` is the ONE home for the I&W level pill, the LED
  classes/hex and the flight-category hex (three byte-identical
  `LEVEL_PILL` copies and six LED tables are gone); `lib/relTime.ts` is
  the one "5m ago" (thirteen private helpers were); `SEVERITY_BG` joins
  `lib/severity.ts`; `CloseIcon` / `ExternalLinkIcon` / `MoreIcon` join
  `lib/icons.tsx` and every modal header close is the same `w-7 h-7`
  button with `aria-label`; selection is SKY everywhere (emerald is ok /
  nav, violet is yours, amber/red are earned); `↗` means trajectory only
  (external links carry the icon), `▲` is "worse", `▾/▴` are the only
  fold glyphs, `↶` undo, `↻` refresh, `⇩` export, `＋` add; UNKNOWN never
  defaults to green or renders as nothing; section labels are
  `text-[10px] … text-slate-400` (cards) / `text-xs … text-slate-300`
  (panes) — no 8.5 px slate-600 labels; hover-only controls are visible
  on touch.
- **Settings audit** (`docs/REVIEW-2026-10.md` §12): the drawer keeps
  declaration · identity · connections · AI controls; every list a page
  shows should be edited on that page. Recommended cuts (dead markets
  watchlist, duplicate tracked-locations and OSINT-feeds editors) and
  moves (crew counts → Glance, trips → Calendar, timezone pin → the zone
  label, home → Weather, news/newsletter sources → News, spectrum
  declaration → SITREP/Weather, push → Alerts tile, iCal → Calendar).
  Not built yet — analysis only.
No new npm dep (esbuild `0`).

### Settings moved inline (2026-10-07, `docs/REVIEW-2026-10.md` §12, built as recommended)
The rule: **if a page shows the list, that page edits it.** Preferences
keeps the declaration (Mission Profile), identity (role, topics, VIP /
muted registers, theme), connections and secrets, and AI controls. Every
move below leaves a one-line pointer in the drawer where the editor was.
- **Cuts.** `TrackedLocationsEditor`, `OsintFeedsEditor` and
  `MarketsWatchlistEditor` are deleted from `PreferencesDrawer` (−660
  lines). Places are edited on the Weather tab and under Mission → What you
  track; feeds on OSINT → Sources (the only editor now); the markets
  watchlist had NO consumer since the Markets → Economy retool — the
  `marketsWatchlist` pref is still read/written by the full POST for
  compatibility but nothing renders it.
- **`POST /api/user-prefs/patch`** (any allowlisted user, own values) is
  the door for the PERSONAL scalars an inline control changes on its own:
  `timezone`, `timezoneMode`, `localCity`, `localLat`, `localLon`
  (`PATCHABLE_SCALARS` + `patchPrefScalars` in `lib/userPrefs.ts`). The
  owner's values are UPDATEd column-wise on the shared row; crew go through
  their overlay. **Never send a partial body to the full `/api/user-prefs`
  POST** — it rebuilds the whole row from its body (role → "", timezone →
  the default), which is why this route exists. Drops the user's brief
  cache (day-cached per zone).
- **Zone pin = the zone label** (`components/ZonePin.tsx`, on the Glance
  Today panel and the Calendar Today strip): pin the zone shown, pin this
  device's zone, or unpin and follow the device (an active TDY still
  wins). `invalidateEffectiveZone()` in `lib/zoneClient.ts` drops the
  cached zone and fires `zone:changed`, which `useEffectiveZone` follows.
- **TDY on the Calendar** (`components/calendar/TripControls.tsx`): ＋ TDY
  on the Today strip (location + dates → `POST /api/trips`, geocoded
  server-side as before); every TDY chip (strip and day headers) is a menu
  — end today (`PATCH endDate`) / remove (`DELETE`); the Weather TDY
  card's ✕ ends it today. All announce `trips:changed` (CalendarTab and
  WeatherTab re-read) + `dashboard-cache-cleared` and invalidate the zone.
  Dates / notes / the full list stay in the drawer's `TripsEditor`.
- **Home = the Track picker's `home` mode** (`openTrackPicker({ kind:
  "home" })`, from "⌂ set home / change home" on the Weather Places header
  and the empty state): the same geocoded search, but the pick POSTs
  `localCity/Lat/Lon` to the patch route — personal, not owner-gated —
  and `announceTrackingChanged()` so the home card, the map marker and the
  brief follow. The local-news area dropdown (`localFeedKey`) stays in
  Preferences → You.
- **Crew counts on Glance** (superseded 2026-12-21: back in Preferences ›
  Mission, under the Mission Profile, since the demand card left Glance): `CrewStateEditor` renders under the Demand
  horizon's Crews line ("edit counts ▾" / "declare counts ▾"); every save
  fires `crew:changed` and the card re-reads `/api/team/crew`. The drawer
  no longer mounts the editor.
- **News sources on the News tab** (`lib/newsSourceToggle.ts`, PURE,
  tested): a "Sources · N of M on" fold beside the category chips (one chip
  per source from `sourceStats` ∪ the disabled list — a muted source is
  skipped before fetch and would otherwise vanish from the stats and never
  be un-mutable here), a ✕ on a card's source badge, and ⊘ "stop
  summarising" on a newsletter queue row (which DISABLES the rule —
  `enabled:false` — rather than deleting what the user typed; `add`
  re-enables). All through `/api/user-prefs/append`, which gained
  `op: "add" | "remove"` and the two fields; crew writes go through their
  overlay (both are personal prefs). Fixed on the way: `NewsFeed` only
  re-curated on `dashboard-cache-cleared` and never re-fetched, so a
  source disabled in the drawer stayed on screen until a manual refresh.
- **Spectrum declaration on the cards** (`components/preferences/
  SpectrumInline.tsx`; `PATCH /api/mission-profile { spectrum }` →
  `patchSpectrum`, owner-gated, resets the SITREP / spectrum / commands
  caches): `EdgeVendorsInline` on the SITREP Spectrum card's KEV row (and
  folded under "⚙ vendors" once vendors exist), `PolarRoutesInline` on the
  Weather space card's radiation row. One `GET /api/mission-profile` per
  page (module cache); a `spectrum:changed` event keeps siblings in step.
  `satcom` / `spaceActivity` are accepted by the PATCH but stay in the
  Mission Profile editor. A vendor change re-kicks the Commander's Read
  (its fingerprint includes the spectrum LED) — one Sonnet call, same as
  the ARTCC setter.
- **Push setup** is a fold under the Glance status row ("📲 Alerts on
  this device"); **⇩ subscribe** (the iCal URL) is a popover in the
  Calendar "Upcoming" header (`components/calendar/CalendarSubscription.tsx`,
  shared with the drawer's Connections section).
No new npm dep (esbuild `0`).

### OSINT tab consolidation (9 chips → Watch / Regional / Feeds / Sources) — SUPERSEDED 2026-10-06
**Historical.** Watch and Regional retired into the command board above;
the hidden-mount contract, the feed-at-mount rule and the legacy
`osint:set-pane` ids described here still hold, now on `CommandBoard`.
`OSINTTab.tsx` pane model WAS `"watch" | "regional" | "feeds" | "sources"` plus a
`feedKind` subfilter (`all|social|telegram|news` — the old four feed "panes"
were always ONE list with a client filter; they are chips INSIDE Feeds now).
- **Watch** (`WatchPane.tsx`, default pane) = I&W strip (one card per warning
  problem, `/api/warning`, 10-min poll; full `WarningBoard` expands inline) →
  SITREP LED strip (`/api/sitrep/summary`, 5-min poll; full `SitrepPanel`
  expands inline via its `focusIcao` prop) → `CrisisMap`. The pane is
  **hidden-mounted** in OSINTTab (CSS `hidden`, not conditional render) so
  pane-hopping doesn't unmount the map and re-fire its ~15 source fetches;
  WatchPane arms itself lazily on first activation (all tabs mount at app
  load — the map must not fetch before OSINT is first opened), and OSINTTab
  dispatches a window `resize` on reveal because Leaflet measures a hidden
  container as 0×0.
- **Regional** = `GroundTruthTab`, rail grouped by the DECLARATION: Mission
  Profile AOIs first (declaration order, headers carry the AOI's I&W level
  from `/api/warning` via problem id `mp-<aoi.id>`), then Own force (hub/spoke
  countries), then leftover countries by COCOM. Filter chips carry group keys.
- Deep-link compat: `osint:set-pane` accepts BOTH the new ids and every legacy
  id (`crisis`/`sitrep`/`iw` → watch; `ground` → regional;
  `all`/`social`/`telegram`/`news` → feeds + feedKind). Glance dispatchers
  unchanged.

### AI spend discipline (what may call the model, and when)
An August 2026 spend audit found the ledger healthy ($1.73/day) but two
structural leaks worth keeping closed. The rules that came out of it:

- **Nothing pays on page load.** The Threads analysis (Opus over ~40 articles,
  ~$0.42/call — the single most expensive call in the app) used to pre-fetch in
  the background from `NewsShell` the moment articles arrived, so every load or
  reload of the dashboard spent Opus tokens on an analysis nobody had opened.
  It now runs when the **Threads view is actually open** (an effect keyed on
  `viewMode`, which also covers Refresh-while-on-the-view). Same rule as
  `crisis-read` / `force-read`, which have always been click handlers.
- **`/api/threads` is day-cached like the briefing.** `thread_sessions.article_hash`
  (additive column) stores a hash of the article ids + user context;
  `getTodaySession(hash)` replays the stored session when the set is unchanged,
  so switching views repeatedly is free and only a genuinely moved feed pays.
  `?refresh=1` forces a fresh read (the "↻ Regenerate" affordance). The 15 s
  rate limit moved to AFTER the cache check — a free replay must never 429.
- **Background tabs don't poll paid surfaces.** The OSINT feed poll is gated on
  the tab being `active` AND `document.visibilityState === "visible"`, because
  every feed refresh re-runs the triage effect, which costs tokens on any item
  it hasn't classified. Triage itself is `active`-gated too. A hidden tab stops
  entirely and catches up via the focus/visibilitychange handler.
- **Every model call is attributed.** All 22 `logCall` sites now pass
  `user: normEmail(session.user?.email)`. Before this, ~85% of 30-day spend
  logged as `shared`, which made "who spent this" unanswerable. Keep the field
  on any new call site — the AI Controls per-user breakdown is the forensic
  tool, and it's only as good as its coverage.
- **The ledger is the source of truth.** `anthropic_usage` records route, model,
  tokens, and cost for every call; Preferences → AI Controls → "Show today's
  breakdown" reads it. If that total ever diverges materially from the Anthropic
  Console, the key is being used outside this app — rotate it. Route names that
  don't match an `AiFeature` key need a `ROUTE_LABEL_OVERRIDES` entry or they
  render as raw slugs in that breakdown.

### Family tab (school + household — "never miss something important")
A top-level tab whose unit is the **deadline, not the email**. An inbox
already shows unread mail; what it cannot show is that a school's exclusion
notice was one sentence inside a newsletter about spirit week. Pieces:

- **The roster is the query.** `lib/familyProfile.ts` (PURE, client-safe,
  tested) holds people + watched senders; `gmailQueryFor()` turns them into
  `from:(...) newer_than:14d`. An empty roster reads NOTHING — scoping the
  Gmail search (rather than fetching all mail and classifying) is what keeps
  the feature cheap and stops it touching mail the user never named. A bare
  domain matches at and below itself (`oakwood.org` also catches
  `mail.oakwood.org`); an address pattern matches only that mailbox.
- **Stored in its own column.** `user_prefs.family_profile` (additive), via
  `lib/familyStore.ts` + `/api/family/roster` — deliberately NOT in the
  UserPrefs JSON blob, same discipline as ACLED creds and `sitrep_bases`: a
  Preferences save must not clobber it, and it must not ride along in the
  `/api/user-prefs` GET every tab makes. It names the user's children and
  their schools, the most sensitive data in the app.
- **One model call** (`lib/family.ts`, sonnet, 15-min cache keyed on message
  ids + roster) returns deadlines, per-person summaries, the household
  paragraph and the extracted dates together — three views of one reading
  pass; splitting them would triple cost for no extra signal. Deadlines carry
  `buried: true` when the obligation sat inside a longer newsletter, and the
  UI says so out loud.
- **NEVER a guessed date** (`lib/familyDates.ts`, PURE, tested) — the closure
  timeline's rule applied to email. The prompt forbids resolving "next
  Friday"/"the 15th"; anything unanchored comes back `needsConfirm` and the
  UI offers "open the email", not "add". `normalizeProposed` also unanchors an
  absurd date (>400d out) and flags a relative phrase EVEN IF the model also
  supplied a date — in that case the date IS the guess.
- **The write boundary re-checks.** `/api/family/event` refuses any payload
  whose `startISO` is not explicitly anchored (422). The guard must hold at
  the server, not just in the UI. Nothing else in the feature writes; this
  route is the human's tap. Uses the existing `calendar.events` scope and
  `createEvent` — no re-consent needed.
- **Mounted only when opened** in `TabShell` (conditional render, NOT the
  hidden-mount used for OSINT): the digest reads Gmail and calls the model, so
  an always-mounted pane would spend on every app load. Same rule as the
  Threads pre-fetch removal.
- Gated on the `family_digest` AI feature. A model failure returns the
  coverage line with empty summaries — the tab says the summary is
  unavailable rather than implying a quiet week.
- Mockup: `docs/mockups/family.html` → `docs/family.png`.

### Family → Household pane (bills, documents, wellbeing)
A second pane inside the Family tab, organised around one claim: **the things
that hurt you are the ones with no alarm attached.** Autopay reminds itself, a
manual bill does not; a subscription renews silently; a passport expires with
no notice; and a bill that STOPS arriving raises nothing at all.

- **Division of labour is the load-bearing decision.** The model extracts
  FACTS from bill text (amount in cents, printed due date, account tail, a
  one-clause note the statement itself gives). Every JUDGEMENT — late,
  unusual, how much runway — is computed in `lib/householdSignals.ts` (PURE,
  tested). Cadence arithmetic must not be asked of a model that will
  occasionally be confidently wrong, and the silence watch in particular
  ACCUSES a biller of not writing, so it has to be right.
- **Silence watch needs memory**, which a single fetch cannot provide, so
  `household_bills` (message_id PK → idempotent re-reads) records every
  sighting. `silenceWatch()` requires **three** prior sightings before it will
  claim anything: with fewer, "quarterly" and "stopped six months ago" are
  indistinguishable. Irregular billers never appear — no expected cadence, no
  violation. Slack is generous (10/21/45 days) because one late statement is
  normal and a false alarm teaches the user to ignore the panel.
- **`amountDelta` returns null below three prior samples** — the learning-mode
  rule from I&W. A "+300%" from one prior month is noise dressed as a finding.
  `AMOUNT_ALERT_PCT` (15%) keeps seasonal swing quiet. Extracted amounts are
  range-guarded (<$100k) so one bad parse can't poison the trailing average.
- **Documents are DECLARED, not extracted** (`family_profile.documents`) — a
  passport expiry never arrives by email, so there is nothing to read and
  inferring one would invent a date. `leadDays` is what makes the runway
  honest: sorting and colour follow the ACTIONABLE date, so a passport needing
  6-month validity goes red months before it expires.
- Billers/documents live in the existing `family_profile` JSON column;
  `billerQueryFor()` is a SEPARATE Gmail query (90d, vs the school pane's 14d)
  so the school digest never reads financial mail and vice versa.
- Owner-only, like the school digest and more so: it reports amounts and
  account tails. Accounts are masked to four digits at render (`maskAccount`)
  and never stored; amounts are kept only to compare a bill to its own past.
- **Degrades to the deterministic half.** If the model call fails, cadence and
  document runway still compute, so the pane reports those rather than going
  blank — and the AI-off banner says exactly that.
- Household is NOT rendered until its chip is selected (own Gmail query + model
  call); the school body became a `schoolBody()` branch rather than early
  returns, because those skipped the header and would strand a user with a
  failed school digest and no way to reach Household. The roster is fetched
  independently of either digest so the editor stays reachable when one fails.
- Mockup: `docs/mockups/household.html` → `docs/household.png`.

### Family: fewer things to type (proposals · auto cadence · weekly scan · label seeding)
Built because declaring everything by hand was the tab's biggest cost. Four
pieces; the first two cost nothing new in privacy or model spend.
- **Proposals mined from mail already read** (`lib/familyProposals.ts`, PURE,
  tested). Both digests already put declared senders' bodies in front of the
  model; `PROPOSALS_PROMPT` (appended to BOTH system prompts so they stay in
  step — **same call, no second call**) asks for `mentions` (other
  organisations the mail names: a portal, a club, a clinic, an insurer) and
  `documents` (things with a PRINTED expiry/renewal date). `normalizeSender
  Mentions` re-validates category against the roster vocabulary, collapses an
  address to its domain, drops free-mail hosts / already-declared / dismissed,
  merges by domain counting distinct sightings; a name with no visible domain
  survives as a name-only row (informational, cannot be accepted by tap).
  `normalizeDocumentProposals` **drops any row without an explicit ISO date**
  (a document row IS a date — "never a guessed date" with more force), drops
  past dates and declared duplicates, and attaches the type-default lead.
  Carried as `proposals` on `FamilyDigest`/`HouseholdDigest`; rendered by
  `ProposalsCard` on both panes (Track → the existing `PUT /api/family/
  discover`, now also `{kind:"document", label, expiresISO, leadDays}`;
  Never → `DELETE ?key=mention:…|doc:…`, sharing `dismissed_watch_
  suggestions` with sender discovery's `sender:` namespace so a domain
  declined in one place is declined in both). Accept/dismiss reset both
  digest caches so the row leaves on the next read.
- **Cadence is learned, not asked.** `BillCadence` gained **`auto`** (the
  sanitizer default for a missing/malformed value — never a guessed
  `monthly` that would arm the silence watch on a stranger; discovery-
  accepted billers start `auto` too). `billHistory.effectiveCadence(biller,
  samples)`: declared wins as-is; `auto` → the CONFIDENT `observedCadence`
  (same 4-sighting / 60%-in-band bar) → `observed`, else `forming` (null →
  the assembler substitutes `irregular`, so the watch makes no claim).
  `household.ts` resolves every biller before `silenceWatch` and returns
  `cadences[billerId] = {cadence, source, label}` for the row chips
  ("monthly ·obs") and the silence-watch line. `observedCadence.disagrees` is
  false for `auto` (nothing to disagree with). `coverage.noCadenceYet` now
  counts `forming` billers.
- **Lead days default by type.** `defaultLeadDays(label)` — passport 183,
  visa 90, licence/registration/insurance/policy/permit/ID 30, else 0 —
  applied through `resolveLeadDays(doc)` in `documentRunway` AND
  `familyCalendar` (declared `leadDays` always wins). The roster editor
  shows "(default N)" in the placeholder and on rows; the field is typed only
  to override. A test that relied on a passport having NO lead now uses a
  label with no default.
- **Weekly automatic discovery** — the one item that loosens a boundary, on
  the user's explicit say-so. `FamilyProfile.autoDiscover` (default true;
  roster checkbox). `SenderDiscoveryCard` runs the SAME POST on mount when
  `localStorage["family.discover.lastAuto"]` is older than 7 days, stamping
  BEFORE the request so the two mounted cards (School + Household) cannot
  both fire and a failure does not retry every open. Still headers-only,
  still a deliberate POST from the user's session; the route comment and the
  senderDiscovery.ts preamble say "on demand" — read that as "never on a
  poll or a digest". The School pane's card mounts inside the folded
  `<details>` precisely so the weekly scan runs without the disclosure open.
- **Seed from a Gmail label.** `GET /api/family/discover?labels=1` lists the
  user's own labels (`gmail.listUserLabels`, type `user` only, names only);
  `POST {label}` runs `labelQuery` (the label + 365 d + the usual `-from:`
  exclusion) through `discoverSenders` with `minSightings:1` and
  `fallbackCategory:"other"` — the user's own filing is the evidence, so a
  sender with no category-shaped subject is still proposed (marked `close`,
  reason "in your “X” label"). The ordinary scan never sets a fallback:
  there, volume without a phrase earns nothing. **Track all** accepts every
  row with the category shown (sequential PUTs; failures stay for retry).
- Considered and NOT built: seeding people/activities from calendar events
  (too speculative — a recurring "practice" event names nobody's sender),
  and any widening of BODY reading past declared senders.

### Email → "File under Family" (`lib/familyLabels.ts` · `/api/gmail/label` · `lib/familyRosterOps.ts`)
The seamless way to seed the Family roster: on any email card (the ♥-folder
button) or the bulk bar's "File under Family…" select, pick a bucket and ONE
tap does two things — applies the Gmail label (`Family/School`,
`Family/Activities`, `Family/Bills`, `Family/Medical`, `Family/Travel`,
`Family/Admin`; created on first use, parent `Family` first, via
`gmail.ensureLabel` — names compare case-insensitively because Gmail refuses
a case-variant duplicate) and, **owner only**, tracks each sender's domain in
the matching roster bucket through `trackSenders()` (the shared write:
billers start `auto`, duplicates are never written twice, both digest caches
reset). Free-mail domains are labelled but never tracked (that is a person).
The client sends ids + From lines it already holds; the route reads nothing.
`familyLabels.ts` is PURE and is the one place the label names live —
`categoryForLabel` lets "Seed from label" pre-select the bucket for a
`Family/*` label. Works on both accounts (secondary via the cookie token).

### Family digests mark mail read — after success, with exceptions (`lib/familyMarkRead.ts`)
Neither Family digest touched read state before 2026-10-04; the Newsletters
route always had, by marking every fetched email read at FETCH time, before
summarising. The Family tab's promise is "we read this so you don't have
to", so both digests now mark read too, with three differences from that
precedent, each load-bearing and tested (`tests/familyMarkRead.test.ts`):
- **Only after the model pass SUCCEEDED.** `messagesToMarkRead()` is PURE and
  takes an explicit `ok`; it never infers success from an empty result. The
  school digest calls it after the parse lands (inside the `try`, so the
  `catch` marks nothing); the household digest gates on `Facts.ok`, which
  `extractFacts` sets true only on a parsed reply. A disabled AI feature
  returns before either point. A failed digest therefore leaves every inbox
  badge in place — the last safety net against the buried obligation the tab
  exists to catch.
- **Mail the board could not finish with stays UNREAD.** `keep` = an undated
  deadline's source, an event with `needsConfirm`, and every account-jeopardy
  hit (declined payment, final notice). Those findings say "open the email";
  clearing the badge on them would be a small lie. Household also touches only
  ATTRIBUTED mail — a message the biller query returned from an undeclared
  sender was never read by the model.
- **`FamilyProfile.markRead`** (default true, sanitizer honours only a literal
  `false`) is the roster switch, next to the weekly-discovery checkbox.
**Do NOT add `is:unread` to the Gmail queries** — the silence watch, cadence
learning and 14-day deadline persistence all re-read mail already seen, and
marking read is safe for them only because the queries ignore read state.
Uses the existing `gmail.modify` scope via `markAsRead` (fire-and-forget,
same token that fetched). No new dep.

### Family/Household learning layer (six surfaces)
A survey for "what should the Family tab learn / capture" found a **serious hole
first**: `gmailQueryFor` scopes the school digest to `newer_than:14d` and
`lib/family.ts` cached its output for 15 minutes with **nothing persisted**. So a
form due in six weeks, mentioned once, showed on the board and silently vanished
about a fortnight later *while still being due* — the buried-obligation failure
this tab exists to prevent, reintroduced at the cache boundary. Everything else
here depends on that being fixed, because a deadline the app forgets cannot be
learned from. All six are PURE joins, no model call.

- **Persisted deadlines** (`lib/familyDeadlines.ts` + `family_deadlines` + PATCH
  on `/api/family`). The pane renders the STORED record, not the extraction.
  **An undated deadline can never lapse** — `familyDates` refuses to resolve
  "next Friday", so calling one overdue would invent the date it declined to
  guess. **LAPSED is derived** from `due_iso` vs today, never stored: no sweeper
  job, and no row rotting into the wrong state on a day the app wasn't opened.
  A re-extraction never resets lifecycle state and never overwrites a date with
  null (the SQL enforces both: `COALESCE(due_iso)`, and `state`/`state_at`/
  `first_seen` are absent from the UPDATE clause). **Lapsed stays visible**,
  sorted first, until cleared — deliberately uncomfortable. `deadlineKey` is
  (source message + normalised title): title alone duplicates on rewording,
  message alone merges two obligations in one newsletter.
- **Trip conflicts** (`lib/familyTripConflict.ts`): trips × dated obligations,
  two things held side by side and never compared. Only ANCHORED dates conflict
  (events with `needsConfirm` are excluded — that flag means the date is a
  guess). **The end date is the day you get back**, so it reports `returns`, not
  `away`; claiming someone can't do a thing they can is how a warning surface
  loses credibility. A malformed/inverted window matches nothing, never
  everything.
- **Account jeopardy** (`lib/accountJeopardy.ts`): declined payments, lapses,
  final notices — deterministic, BEFORE the model call, so it survives an AI
  outage. **PHRASES ONLY, never single words** (every bill says "payment"), and
  **suppressors run first and win outright** because billers advertise the thing
  they aren't doing ("avoid a late fee", "no past due balance"). One finding per
  message, the worst one. An empty block is never "all clear".
- **Bill history reads** (`lib/billHistory.ts`): `household_bills` was only ever
  asked "did it arrive?" and "is THIS one unusual?" — never read ALONG the
  series. `observedCadence` flags where reality contradicts the declared
  cadence, which is load-bearing because the declaration is what lets the
  silence watch tell "quarterly" from "stopped". `amountCreep` catches
  compounding rises no single step was big enough to flag, and requires *most
  steps to be increases* so a single jump (already reported by `amountDelta`)
  isn't double-counted. Naming a cadence needs `CADENCE_CONSISTENCY` of gaps
  inside the band, **not just the median** — a test caught that 8/12/60/140-day
  gaps have a median of 36 and were being called "monthly", which would have
  produced a confident wrong correction and broken the silence watch. Median
  everywhere, never mean.
- **Sender discovery** (`lib/senderDiscovery.ts` + POST `/api/family/discover`):
  the ONE search that looks outside the declared roster, because you cannot be
  reminded of a bill you forgot you had. **Its boundaries are the feature** —
  POST only (no page load, poll or digest; a prefetch can't trigger it);
  **headers only, enforced by `fetchMessageHeaders`'s Gmail `format:"metadata"`
  allow-list** so the API never returns a body and the pure module literally
  cannot see content; `discoveryQuery` is subject-shaped, window-clamped and
  `-from:` excludes everything declared; nothing is stored but the user's
  answer. Earned by billing/school-shaped SUBJECT phrases not volume, ≥2
  sightings, free mail hosts excluded (that's a person), word-bounded so
  `billingsgazette.com` isn't a biller.
- **Expected documents** (`lib/expectedDocs.ts` + `family_profile.expectations`):
  the silence watch generalised past billers — a W-2 or report card is expected
  ONCE by a date with no cadence. **"Missing" requires the date to have passed**
  (a W-2 absent on 3 January is January, not a problem). **A dead search must
  not accuse**: with no mail observed every row is `unknown`, never `overdue` —
  the inverse of "UNKNOWN is not clear", and it matters more here because a
  false missing sends the user chasing a document they already have. The match
  phrase is DECLARED, never inferred.
- **Boundary that holds across all six**: the roster is the query. Only sender
  discovery looks wider, once, on a button, at headers. If a signal can't be
  seen from declared senders, the answer is for the user to declare another
  sender — not for the app to read the whole mailbox.

### Sign-in works without client JavaScript
`signIn()` from `next-auth/react` is a CLIENT call — it fetches
`/api/auth/csrf`, then POSTs to `/api/auth/signin/google`. On a locked-down
machine where script execution is filtered (or that csrf fetch is blocked) the
click produces **literally nothing**, which is how it presents: "the Login with
Google button does not work" while `accounts.google.com` itself loads fine.
Reachability of Google is therefore NOT the diagnostic — if Google loads and
the button is inert, the fault is our client JS, not the network.

- `components/GoogleSignInForm.tsx` is a **Server Action inside a plain
  `<form>`** using the server `signIn` exported from `lib/auth.ts`. Next.js
  progressively enhances it: with JS it posts in the background, without JS the
  browser submits natively and the server issues the redirect. Everything after
  that is ordinary top-level navigation, which a restricted browser does not
  interfere with.
- It is passed into `LoginPanel` as `signInSlot` (children) because LoginPanel
  is `"use client"` and cannot import a Server Action module itself. The old
  client button survives only as the fallback when no slot is supplied.
- The in-app re-auth prompts (SessionExpiredBanner, NewsFeed, EmailTab,
  calendar SignInButton) are now plain `<a href="/login">` anchors. As client
  `signIn()` calls they failed the same way, but worse — the user was already
  stranded mid-session with a button that did nothing.
- A device-pairing / RFC-8628 flow was designed for the case where
  accounts.google.com is genuinely unreachable, and deliberately NOT built:
  Google turned out to be reachable. If it is ever needed, note the real cost
  is not the pairing itself but that ~60 routes gate on `session?.accessToken`
  (the Google token), so a tokenless session 401s everywhere until "needs a
  session" is split from "needs Google".

### Watchlist recommendations (the trend layer, finally consumed)
`signal_daily_counts` is written by SIX sources (OSINT feed, News, Threads
labels, conflict events, ACLED, severe weather) and `getTrendMovers()` already
classifies every term `new/rising/fading/steady` — but until now only
`/api/trends` and six lines of the brief prompt read any of it. The watchlist
recommendations close that gap with **no model call and no new fetch**: one
indexed aggregate over data the app already collects.

- `lib/watchlistSuggest.ts` (PURE, tested) takes movers + watchlist +
  dismissals → `{ add, drop }`, each row carrying its evidence string.
- **ADD**: `new`/`rising` movers of kind topic/region/aor, ≥5 mentions, term
  ≥4 chars. `label` kind is excluded on purpose — thread labels are editorial
  groupings the model coined ("IRAN WAR"), not search terms. `isCovered()`
  suppresses a candidate when the watchlist already contains it OR a substring
  of it: watching "Hormuz" catches "Strait of Hormuz", so proposing the longer
  form is noise.
- **DROP is the half nobody asks for.** A watchlist only ever grows, and every
  dead term costs attention on every screen that renders it — the same
  Christmas-tree failure the I&W board's "colour is earned" rule prevents.
  Only `watch`-kind movers qualify (those counts come from `watchTermsIn()`,
  i.e. times YOUR list actually matched), and a term with **no mover row at
  all is never proposed for removal** — absence of data is indistinguishable
  from a term added yesterday.
- Dismissals persist in `user_prefs.dismissed_watch_suggestions` (additive
  column, mirrors `dismissed_vip_suggestions`). Two namespaces in one column:
  a bare term = "never suggest adding this", `drop:term` = "stop telling me to
  remove it". Accepting a removal auto-dismisses its drop suggestion.
- `/api/osint/watchlist-suggestions` GET computes; POST takes
  `add`/`remove`/`dismiss`. POST is owner-only because `saveUserPrefs` writes
  the shared team row. UI card sits at the top of the OSINT **Sources** pane
  and renders nothing when there is nothing to say.
- Design rule for any future suggestion surface: **every row states its
  evidence, and dismissal is permanent.** A recommendation without a reason is
  a nag; one that returns after being declined teaches the user to ignore the
  panel.

### Trend learning (record → baseline → verify) — BUILT 2026-09-30, six phases
`docs/PLAN-TREND-LEARNING.md` is the design; this is the maintenance record.
The audit behind it: the app wrote eleven daily series and read nearly all
of them for ONE day, and made three forward claims (demand horizon, TAF
weather axis, I&W trajectory) it never scored. Everything below is a pure
join over data the app already collects — no model call, no new fetch, no
new dependency, no cron. Disciplines that hold everywhere and are tested:
**observed days, never calendar days**; **learning floors before any claim**
(a tally below the floor, never a rate); **a dead sensor writes nothing**;
**trend reads annotate — only the engines set a level**; **the app scores
its OWN forecasts only, never the analyst's decision-log calls**;
**verification is three-valued** (right / wrong / ambiguous, and ambiguous
stays visible).
- **A — foundation.** `lib/series.ts` (PURE): `slope` per OBSERVED step (a
  gap is not a plateau), `direction` (±5% of mean), `runLength`, `highWater`
  (7 prior points), `flatBaseline`/`weekdayBaseline`/`bestBaseline` (four
  of that weekday before it counts), `shareOfObserved`, `precedes` (lead/lag,
  3 events), `verdict` (tally→rate at `minScored`). `lib/sensorKeys.ts`
  registers EVERY `sensor_daily` key with its day policy (`peak` for counts
  and severities, `last` for states and prices); `sensorStore` REFUSES an
  unregistered key — add the prefix there before recording anything.
  `warningRules.mobilityObservedHigh` prefers the same-weekday baseline
  (`MobilityBaseline.weekdayMean/weekdaySamples`, from `getMobilityBaseline`)
  and `mobilityBaselineNote` names which was used. **The daily heartbeat**
  (`lib/dailyHeartbeat.ts`, `touchDailySeries()` from `/api/alerts/check`,
  once per 6 h per process, background, each step bounded 60 s) runs demand
  horizon, SITREP per base, energy, spectrum and the crew snapshot so the
  series accrue on days nobody opens the dashboard — the capture extension's
  15-min poll is what drives it. Records nothing itself; add recorders inside
  assemblers, never here.
- **B — forecast verification.** `demand_horizon_daily` (LAST policy) is
  written at the end of every `demandAssemble` pass; `lib/demandVerify.ts`
  (PURE) scores an outlook once its window closes against observed AOR lift
  (`warning_daily.mobility_count`, max across the AOR's boards) and posture
  composites (`force_posture_daily`) — disasters/NEO are NOT stored history
  so they are not proxies, and the label says so. HOLD calls are scored but
  reported per direction; drivers are credited only on RISE/FALL calls
  (`bySource` hit rates → which sensor families predict demand); floor
  `MIN_SCORED_FOR_SKILL` = 5. `lib/demandVerifyAssemble.ts` (30-min cache) →
  `skill` on `/api/demand-horizon` (bounded 4 s), the "Verified" footer on
  `DemandHorizonCard`, `demandSkill` on the OE snapshot and brief export.
  TAF: the SITREP records `fc:<icao>` / `taf:<icao>` (category ordinals,
  day-peak); `lib/tafVerify.ts` pairs them (hit / over / UNDER-forecast, warn
  at 20% over `TAF_MIN_PAIRED` = 10 days) → Weather card, export, and a
  caveat (never a downgrade) on the all-weather capability row.
- **C — I&W depth.** `indicator_daily` (per indicator per day with `live`)
  written in `warningAssess` beside the composite; `lib/leadIndicators.ts`
  (PURE): for each level-up in the board's history, which indicators stepped
  up in the prior `LEAD_WINDOW_DAYS` = 5 observed days (3 level-ups before
  any claim); `WarningAssessmentPlus.history` (14-cell sparkline + run) and
  `.lead`. `ProblemGeo.hubs[].icao` names hubs; `mob:`/`tanker:` per hub
  recorded only when ADS-B answered; the SITREP Ops "Lift" row (`liftRead`)
  appears for a base that is a hub on a board, and the Crisis-map hub /
  CRF / gateway popups carry the same line (`lift` rides the
  `/api/airfield-weather` response — one query, no new fetch). `cpact:<id>` records 1/0 per
  strait per day; `ChokepointTransit` carries `history`/`direction`/
  `suppressedDays`; `ChokepointRead.transitLead` = `precedes(suppressed,
  acts, 3)`; `chokepointState` adds +0.05 confidence when the strait's own
  lead rate ≥ `TRANSIT_LEAD_TRUSTED` — the STATE is never changed by it.
- **D — base and team tempo.** `notam:`/`rwyclose:`/`xwind:` per base
  (only from a live source) → `lib/baseTempo.ts` (PURE) → `payload.tempo`
  (IFR days this month vs last, NOTAM direction, closure/crosswind shares;
  nothing below 4 points). `sitrep_status_daily` gained nullable `infra` and
  `spectrum` columns (older rows are UNOBSERVED on those axes, never green)
  and the OE delta reads them. `crew_state_daily` (LAST) written on every
  edit, on the crew GET and by the heartbeat; `lib/crewTrend.ts` (PURE) →
  availability series, direction, thin run, and the join to
  `demand_horizon_daily` ("demand rose against thin crews N of M obs
  days"). `limfac:<icao>:<fn>` = 1 on PMC/NMC days (nothing on UNKNOWN) →
  `classifyChronicity` per function (`mission.chronicity`) and
  `timeToResolve` from the manual register (`mission.resolution`, 3
  resolved before a median). `ManualLimfac.updatedAt` is now selected.
- **E — the wider series.** `swx:G|R|S` (peak scale), `kev:<vendor>`
  (added that day), `outage:<country>` (worst IODA level, 0 when the feed
  answered and named nothing) → `lib/spectrumTrend.ts` (PURE) →
  `SpectrumSummary.trend` (G-scale share, KEV cadence vs own normal after
  14 prior days, one direction): the Glance tile's ↗/↘, the Weather card's
  history line, the SITREP Spectrum "Cadence" line. `px:<symbol>` closes
  (LAST, keyed by quote date; the request path records only today's close,
  and the month-long backfill is `backfillEnergyCloses()` from the heartbeat,
  once per process day — never on a request) → `EnergyQuote.baseline` vs the
  90-day mean after
  `ENERGY_BASELINE_MIN_DAYS` = 20; `timeline.lag` = strait acts (Hormuz /
  Bab-el-Mandeb `cpact:`) preceding Brent ≥3% day-moves. Trends:
  `rollingHigh` (this week above every prior 7-day window in 90 d, only
  after `HIGH_MIN_WEEKS` = 5) → `TrendMover.high90` (opt-in
  `getTrendMovers({highWater:true})`; ◆ on the strip; ≤2 notes in the brief
  prompt); `signal_pair_daily` (watch×topic, region×topic, ≤15 per item,
  90 d) → `newPairs` (≥3 this week, none in the prior 60 d) → strip chips
  and a `pair` convergence kind that can JOIN a row but never make one.
- **F — attention vs signal.** `lib/attentionGaps.ts` (PURE): `surface_opens`
  × the OE delta's level series → subjects that stepped up in the last 14
  days, still hold that level, and that THIS user last opened before the
  step (or never). Improvements never produce a gap; a base's LEDs collapse
  to one row; cap 3, worst first, never-opened before stale. Returned as
  `attention` on `/api/oe-delta` (per user), rendered as one muted line in
  `OeDeltaCard` with door-in jumps; never pushed, never in the shared brief.
- Cold start: every series begins empty on deploy. Weekday baselines need
  four weeks; demand skill needs 5 scored outlooks (so ≥12 days); lead
  indicators need 3 level-ups; TAF needs 10 paired days; KEV cadence 14
  prior days; energy baseline 20 days; 90-day highs 5 weeks. Until then the
  surfaces show tallies and "forming", never a number.

### The learning layer (four surfaces that read the app's own history)
A survey for "where could the app learn from me / show me a connection I
couldn't see" found the same shape as the watchlist recommendations: data the
app already writes and nobody reads. **All four are PURE joins — no model call,
no new fetch** (the AI-spend rule: nothing pays for a derived insight).

- **Chronic vs acute** (`lib/chronicity.ts`, tested). `force_posture_daily` and
  `sitrep_status_daily` were read for a ONE-DAY delta only, so "amber twelve of
  the last fourteen days" and "amber since this morning" rendered identically.
  Returns `new|recurring|chronic|improving|quiet|unknown`; `ForceAssessment`
  carries `chronicity`. Two load-bearing rules: **ratios are against days
  OBSERVED, never calendar days** (these tables are written lazily, only on
  days the app was opened — "2 of 14" would under-report a chronic problem on
  exactly the week you were away), and "the previous day" means the previous
  OBSERVED day so a recording gap cannot read as a recovery. Below
  `MIN_OBSERVED` it returns `unknown` and says how little history it has.
  `UNKNOWN` severity is NOT elevated — a dead feed must not accumulate into a
  chronic claim. Rendered as a muted chip on Mobility Watch (CHRONIC is quieter
  than NEW on purpose) and as the full sentence in Regional.
- **Reactivation** (`lib/reactivation.ts` → `/api/osint/reactivations` →
  `ReactivationCard` on Watch). Closes the `saved_items` gap: a save is the
  strongest signal the user produces and fed NOTHING, while `article_prefs`
  (clicks) feeds news sort, the digest and trends. Joins saved items + doc
  titles/**aliases only** (a title is a statement of subject; a body mentions
  everything) against trend movers, non-calm I&W boards and disasters.
  **Dormancy IS the feature** — an interest must be 14+ days old, or the card
  is just your saved list again. Matching is word-bounded via lookarounds
  ("Hormuz" hits "Strait of Hormuz." not "Hormuzian"), ≥4 chars, terms
  regex-escaped before compiling, plus a small stoplist of vocabulary every doc
  in a mobility corpus contains. Dismissal is per **interest+term** (muting one
  term doesn't mute the item forever), stored as a third prefixed namespace in
  `dismissed_watch_suggestions` — no migration.
- **Convergence** (`lib/convergence.ts` → `lib/convergenceAssemble.ts` → the
  command board's primer; the route and `ConvergenceCard` are retired). The Crisis map's convergence strip sees only map
  layers and groups by AOR (a whole COCOM); this spans feeds / I&W / disasters /
  posture / base status and groups by SUBJECT. **Convergence means DISTINCT
  KINDS** — three disaster alerts in one country is one story told three times,
  the single-source trap behind "own-source-only caps at WATCH"; only the
  strongest signal per kind is kept so a chatty surface can't inflate a row.
  **Breadth beats intensity** in ranking (a loud single source is already
  visible on its own pane; weights only break ties). `canonicalSubject` joins
  the different names surfaces give one place ("Iran (Islamic Republic of)" vs
  "Iran") and **iterates to a fixed point** — a test caught stacked prefixes
  ("The Republic of Iraq") surviving a single pass. Its pattern list stays
  deliberately small: over-eager normalising merges distinct places, a worse
  failure than a missed join. No dismiss control — it is derived live from
  current conditions, not a recommendation.
- **I&W decision log** (`lib/decisionLog.ts` pure + `lib/decisionStore.ts` +
  `/api/warning/decision` + `DecisionLog.tsx` inline on each problem card, and
  the new `warning_decisions` table — SHARED per problem like `sitrep_limfacs`,
  attributed by `by_email`). `warningTaxonomy.ts` already required a
  pre-registered **falsifier** per indicator, but nothing recorded a call or
  checked one, so the falsifiers were decoration. An entry is call +
  expectation + horizon (7/14/30); at the horizon the board reopens it and asks
  you to score right/wrong/ambiguous. Disciplines: **the app never scores for
  you** — it only reopens; **scoring is ONE-WAY** (the UPDATE requires
  `outcome IS NULL`, because a re-scoreable entry is one you can quietly make
  yourself right about, and same for delete-while-open-only);
  **ambiguous is first-class but stays VISIBLE** — excluded from the hit-rate
  ratio yet reported separately, because a log that is mostly ambiguous means
  the expectations aren't sharp enough and that IS the finding; and **below
  `MIN_SCORED_FOR_RATE` decided entries there is no percentage**, only a tally
  (two-for-three is not 67% skill). `validateDraft` runs in the UI *and* at the
  route — an expectation under 8 chars is rejected because an unscoreable entry
  makes the hit rate look better-founded than it is.
- Also added: **`app:navigate`** window event in `TabShell` (validated against
  `VALID_TABS`) — the missing cross-tab primitive. Glance gets `onNavigate` as
  a prop because it is a direct child; anything nested deeper (a card inside
  OSINT → WatchPane) would need it drilled three levels for one link.

### Close-out 2026-10-29 (per-user check · event-title actors · lines in the assistant · five series read)
- **Per-user satellite tables** were already built; the stale "Phase 2b NOT
  built" note is corrected above and `tests/userScope.test.ts` now fails
  the build on an unscoped query against trips / contacts / saved_items /
  article_prefs / newsletter_prefs.
- **Posture moves**: a country inside an event title is neither the mover
  nor the placement (`eventNameSpans` — see the posture-moves notes).
- **The assistant's OE context carries the declared lines**
  (`OeSnapshot.lines`, gathered in `lib/oeContext.ts` from the same
  `getLineReads` Glance and Ask use, ≤6 rows through `lineReadLines`,
  bounded 10 s). Rendered after Team state as the crew's declaration —
  "NOT a sensor; a line never changes a level; never invent a time, tail,
  callsign or load"; `lines: null` (store or read did not answer) says
  "UNAVAILABLE this turn — do not assume there are none"; zero lines says
  none declared; an older snapshot without the field says nothing.
  `OE_CONTEXT_MAX_CHARS` 3200 → 3800 so the rules line is not cut. The
  snapshot is shared and cached 5 min, so a line saved mid-chat reaches
  the assistant within that window.
- **Readers for five series that were written and never read**
  (`lib/seriesReads.ts`, PURE, tested in `tests/seriesReads.test.ts`):
  - `outage:<country>` (IODA), `cfout:<iso2>` (Radar outages),
    `bgp:<iso2>` (Radar routing) → `elevatedHistory(source, series,
    today, 2)`: `classifyChronicity` over the trailing 30 OBSERVED days,
    elevated = amber (2) or worse on each series' own ordinal, judged at
    the newest observed day (a record older than 3 d says "last observed
    N d ago" instead of reading as today); nothing on record → null (no
    history yet, never quiet). `CountryDigital.history` → a "History ·
    30 d" block under the country room's ⌁ Digital & spectrum card
    (chronic amber; quiet muted). Only tracked countries have history —
    the alerts pass writes these series for the tracked set.
  - `swx:R` / `swx:S` → `scaleShare(series, today, 1, "R"|"S")`;
    `SpectrumTrend.rShare/sShare`, named on the Glance Spectrum tooltip
    line only when a day is on record; the Weather space card's History
    line shows G and R always, S when polar routes are declared or a
    radiation day is on record.
  - `chatter:<AOR>` → `chatterLeadRead(chatter, lift, today)`: lift =
    the command's observed ADS-B lift (max day-peak `mobility_count`
    across its boards — the demand verifier's proxy); surges by
    `surgeDays` = the I&W rule (×`MOBILITY_SURGE_FACTOR`, floor mean+2)
    over ≥7 PRIOR observed days; `precedes` within `CHATTER_LEAD_DAYS` 3
    (a tally below three surges, never a rate); and the false-alarm
    count — chatter days whose 3-day window has CLOSED with lift observed
    in it and no surge (a window with no ADS-B record is ambiguous, never
    a miss). `PostureMovesBody.chatterLead` (per command with chatter on
    record, bounded 6 s, absent on failure) → one muted line per shown
    command under Glance's U.S. lift-chatter block. Annotation only — it
    changes no level, driver or weight; if chatter earns a lead rate it
    is the analyst's call whether to trust it more.
No new npm dep (esbuild `0`).
- **SOCRATES, first live day (diag 2026-10-29: 200, 6.3 MB read, "55399
  rows read · 5000 within 5 km · byte cap")** — two faults surfaced the
  moment CelesTrak answered, both fixed: (1) SOCRATES lists ONLY approaches
  within 5 km, so the stream's "stop past `SOCRATES_CLOSE_KM` = 5" never
  fired; the read ran to the 6 MB cap and the 5,000-row kept cap could
  drop sub-kilometre rows. `SOCRATES_CLOSE_KM` is now 1 — the range the
  indicator USES — so the sorted file stops early again; `SOC_MAX_KEPT`
  20,000 and the note says "kept cap … reached" if it is ever hit (ASCII
  `|` separators in the note now). (2) `usPayloadConjunctions` counted ANY
  U.S. military payload inside 1 km of anything — a GPS satellite passing
  a Starlink or ASAT debris would have lit `space_activity` ACTIVE on every
  space-power board (it had never fired only because SOCRATES was down).
  Now `usPayloadConjunctions(all, actors, maxRangeKm = 1)` needs BOTH a
  U.S. military payload AND a SATELLITE of the board's own space power
  (`SPACE_POWER_PAYLOAD` per ISO3 — Cosmos / Luch / GLONASS…, Shijian /
  Yaogan / TJS / Beidou…, Noor / Khayyam…, Kwangmyongsong…; names, since
  SOCRATES has no owner column). Debris and rocket bodies never count:
  `Conjunction.payload1/2` carry SOCRATES' own "[+]"/"[-]" markers, and
  with no marker a DEB / R/B name is excluded. The observation's
  provenance names the closest pair, range and TCA. Tested in
  `tests/cyberSpace.test.ts`.
- **The chatter diag of 2026-10-29 was the OLD build**: its lines lacked
  the "watched-country mobility" row and still read KC-135 + NORTHCOM for
  the @ArmchairAdml post; the same text through the current code reads
  KC-46 ×3 · Yokota → ? · UNKNOWN · unclear (no destination stated).
  Production needs a redeploy to carry 6c2dbf3 onward.
- **The X pool held one day, not fourteen (2026-10-31 chatter diag: 0
  matched, and the 28 Oct @ArmchairAdml post was GONE — not even
  unplaced).** `getXItems` read the newest 400 posts and the store kept the
  newest 1,000 overall; two news lists capture ~200 posts each per sweep,
  so the 14-day chatter and theme windows held about one day of X and a
  quiet spotter was crowded out by WSJ and the aggregators. Now:
  (1) **retention is fair by handle** — `lib/xRetention.ts` `fairKeep`
  (PURE, tested in `tests/xRetention.test.ts`): 14 days, `X_STORE_TOTAL`
  5,000, and every handle keeps its newest `X_PER_HANDLE_FLOOR` 25 posts
  whatever the loud handles do (the floors may take the store past the
  cap — that is the point); the prune in `importXCapture` deletes the rest
  in 500-id chunks. (2) **Two slices from one cached read**: `getXItems(
  limit = 400)` = the newest posts, for readers with NO time window of
  their own (the OSINT feed — whose triage costs tokens per new item —,
  the country room, the I&W escalation corroboration, whose
  `scoreConflictNews` would otherwise let two-week-old posts corroborate
  today); `getXItemsWindow()` = every stored post, for readers that window
  by date themselves. `OwnSourcePool.window` / `gatherUserSourceNews().
  window` carry it to the I&W lift-chatter read and the themes pass; the
  posture-moves sweep and the chatter diag read it directly. The pool's X
  items now carry the QUOTED post in `summary` (the sweep already did;
  the I&W chatter read did not). Theme counts were undercounted the same
  way — their 7-day reports and `theme:` series were about one day of X
  until this; baselines learned before 2026-10-31 run low.
