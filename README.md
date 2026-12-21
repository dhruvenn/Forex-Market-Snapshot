# Market Snapshot Live

A clean, minimal live market dashboard — gold, Nasdaq, Bitcoin, USD/INR by
default, with charts, price alerts, and an editable watchlist. It comes in
two editions: a **static GitHub Pages edition** (`docs/`, live at
https://dhruvenn.github.io/Forex-Market-Snapshot/) that fetches data
directly from your browser, and a **zero-dependency Node.js edition**: a
small built-in-`http` server proxies Yahoo Finance server-side, and the
frontend is a single HTML file with inline CSS/JS. No build step, no npm
install, no API keys.

![status](https://img.shields.io/badge/node-%3E%3D18-brightgreen) ![deps](https://img.shields.io/badge/dependencies-none-blue)

## Features

- **Default watchlist:** XAU/USD, NASDAQ, BTC/USD, USD/INR
- **Real mini chart per pair** (canvas line + area fill, min/max labels) with
  **1D / 1W / 1M** timeframe switch
- **Add / remove pairs** from a built-in catalog of 29 instruments (forex
  majors, silver, ETH/SOL/DOGE, NIFTY, SENSEX, S&P 500, Dow, FTSE, DAX,
  Nikkei, oil, copper, …) plus **custom symbols** (e.g. `EUR/INR`, `AAPL`,
  `RELIANCE.NS`, `^GSPC`) validated against the live feed before adding
- **Pin & reorder** cards (★ pin to top, ↑/↓ move); watchlist, pins, alerts
  and theme persist in `localStorage`
- **Exact data timestamp in IST** with a ticking “age” counter, plus a
  per-card data time — so you always know how fresh the numbers are
- **Refresh button** that forces a fresh upstream fetch (bypasses the cache)
- **Auto-fetch every 15 seconds**, paused while the tab is hidden, refreshed
  immediately when you return to the tab
- **Price alerts** (above/below) that fire as an on-page toast and, with
  permission, a browser notification — while the page is open
- **Day range bar** (low → high with current-price marker), day change and
  change %, and an **Open/Closed badge** per instrument
- **Dark mode toggle** (remembers your choice, defaults to your OS setting)
  and a **fullscreen button** for leaving it open on a second screen
- Minimal white-card design with red/green accents; responsive on mobile
  and desktop
- **Full chart view (📈 Chart on any card)** — DegenView-style candlesticks
  from biquote OHLC (verified intervals **1m / 5m / 15m / 30m / 1h / 4h /
  1D**), crosshair with OHLC + tick-volume readout, last-price line, and
  toggleable **EMA 20/50, SMA 50/200, RSI(14), MACD and tick-volume** panes.
  Symbol search inside the chart (press `/`, Esc closes), custom symbols
  validated live, and a horizontal-line drawing tool persisted per symbol.
  INR pairs chart as a labelled daily-reference line (no intraday candles).
  Our own vanilla-JS/canvas implementation — no code copied from DegenView.
- **DegenView companion panel** — links to the free, open-source (GPL-3.0)
  DegenView desktop charting app (download, website, docs, repo), a
  copy-my-watchlist button for rebuilding your list there, and a note on its
  optional local MCP server. This page is the anywhere snapshot; DegenView
  is the full charting desk on your own machine.

## Live on GitHub Pages (no server needed)

**https://dhruvenn.github.io/Forex-Market-Snapshot/**

The `docs/` folder is a fully static edition of the dashboard that runs on
GitHub Pages — open the link from anywhere, no installation. A GitHub Actions
workflow (`.github/workflows/pages.yml`) redeploys it automatically on every
push to `main` (and can be run manually from the Actions tab).

How the static edition differs from the Node version below:

- **Data is fetched directly by your browser** from CORS-enabled public APIs,
  so there is no server and nothing to host: live pairs come from
  [biquote.io](https://biquote.io) (indicative CFD quotes, polled every
  5 seconds, with OHLC charts per pair).
- **USD/INR (and other INR pairs) show a daily reference rate**, clearly
  labelled "Daily ref" on the card — the price comes from
  [open.er-api.com](https://open.er-api.com) and the history chart from
  [Frankfurter](https://frankfurter.dev). It updates once a day, so it will
  differ slightly from a live broker tick. (The live feed's USDINR quote is
  wrong-scale, which is why it is not used for INR pairs.)
- **NASDAQ is the US Tech 100 CFD** (`USTEC` on the feed), not the cash index.
- Custom symbols must exist on the biquote feed (forex pairs, indices, crypto)
  or be an INR cross (e.g. `EUR/INR`); individual stocks are only available
  in the Node version.
- Everything else works the same: 1D/1W/1M charts, add/remove/pin/reorder,
  exact IST data timestamp with ticking age, Refresh button, alerts while
  the page is open, dark mode and fullscreen. The watchlist is stored in
  your browser under a Pages-specific key.

To publish your own copy: fork/push this repo, then either let the workflow
turn Pages on (`enablement: true` in `configure-pages`) or set
**Settings → Pages → Build and deployment → Source: GitHub Actions**. The
site appears at `https://YOUR-USERNAME.github.io/YOUR-REPO/`.

## Run it locally

You need **Node.js 18 or newer** (for built-in `fetch`). Check with
`node --version`. There is nothing to install.

```bash
git clone https://github.com/YOUR-USERNAME/market-snapshot-live.git
cd market-snapshot-live
npm start          # same as: node server.js
```

Then open **http://localhost:3000** in your browser.

To use a different port:

```bash
PORT=8080 npm start
# or: cp .env.example .env   and edit PORT inside .env
```

Stop the server with `Ctrl+C`.

## Project structure

```
market-snapshot-live/
├── server.js          # Zero-dependency Node server (see below)
├── package.json       # Name, start script, Node >=18 engine. No dependencies.
├── public/
│   └── index.html     # Node-edition frontend: markup + inline CSS + inline JS
├── docs/
│   ├── index.html     # Static GitHub Pages edition (browser fetches APIs directly)
│   └── .nojekyll      # Serve files as-is, no Jekyll processing
├── .github/workflows/
│   └── pages.yml      # Deploys docs/ to GitHub Pages on push to main
├── README.md          # This file
├── .env.example       # Example env file (PORT only — no secrets needed)
└── .gitignore         # node_modules, .env, logs, OS/editor noise
```

- **`server.js`** — serves `public/index.html` at `/` and the JSON API
  (below). Fetches Yahoo Finance's public chart endpoint server-side so the
  browser avoids CORS problems, maps display pairs to Yahoo symbols
  (e.g. `USD/INR → USDINR=X`, `NASDAQ → ^NDX`, `BTC/USD → BTC-USD`, gold
  tries spot `XAUUSD=X` then falls back to COMEX futures `GC=F`), sanity-checks
  prices so a wrong-scale quote is rejected in favour of a fallback, and
  caches each symbol/range for 10 seconds so polling clients don't hammer
  the upstream. Reads `PORT` (default `3000`) from the environment or a
  local `.env` file.
- **`public/index.html`** — the whole UI. Renders the cards and canvas
  charts, polls `/api/quotes` every 15 s (paused when the tab is hidden),
  handles add/remove/pin/reorder, alerts, dark mode and fullscreen, and
  stores your watchlist/alerts/theme in `localStorage`. No frameworks, no
  external assets — it works fully offline except for the data itself.
- **`package.json`** — just metadata plus `"start": "node server.js"`, which
  is also what most hosting platforms run automatically.
- **`.env.example`** — copy to `.env` if you want a local `PORT` override.
  Never commit a real `.env` (it's in `.gitignore`).
- **`.gitignore`** — keeps `node_modules/`, `.env`, logs and editor files
  out of git.

## API

```
GET /api/quotes?symbols=XAU/USD,NASDAQ,BTC/USD,USD/INR&range=1D
GET /api/catalog
GET /healthz
```

- `symbols` — comma-separated display pairs or raw Yahoo symbols (max 30).
  Defaults to the four default pairs.
- `range` — `1D`, `1W` or `1M` (chart series resolution changes accordingly).
- `force=1` — bypass the 10-second server cache (the Refresh button uses this).

Response (one entry per symbol; failures come back as `{symbol, error}`
without failing the whole request — HTTP 502 only if *every* symbol fails):

```json
{
  "range": "1D",
  "fetchedAt": "2026-12-21T07:40:00.000Z",
  "quotes": [
    {
      "symbol": "USD/INR",
      "name": "US Dollar / Rupee",
      "sourceSymbol": "USDINR=X",
      "price": 92.38,
      "change": 0.04,
      "changePct": 0.04,
      "prevClose": 92.34,
      "dayHigh": 92.45,
      "dayLow": 92.30,
      "currency": "INR",
      "marketOpen": true,
      "dataTimestamp": "2026-12-21T07:39:12.000Z",
      "series": [{ "t": 1797840000000, "p": 92.31 }]
    }
  ]
}
```

## Push this to GitHub

### 1. Create the empty repository on GitHub

1. Go to [github.com/new](https://github.com/new) (sign in if asked).
2. Repository name: `market-snapshot-live` (or anything you like).
3. Choose **Public** or **Private**.
4. **Do not** tick “Add a README file”, “.gitignore” or “Choose a license” —
   this folder already contains them, and an empty repo avoids merge
   conflicts on the first push.
5. Click **Create repository** and leave the page open; you'll need the
   repo URL it shows.

### 2. Initialise git in this folder and make the first commit

In a terminal, from inside this project folder:

```bash
cd market-snapshot-live

# One-time only, if git doesn't know who you are yet:
git config --global user.name "Your Name"
git config --global user.email "you@example.com"

git init
git add .
git status        # sanity check: server.js, public/index.html, README.md, …
git commit -m "Market Snapshot Live: zero-dependency Node dashboard"
git branch -M main
```

### 3. Connect the GitHub repo and push

Using HTTPS (GitHub will ask you to sign in / use a personal access token):

```bash
git remote add origin https://github.com/YOUR-USERNAME/market-snapshot-live.git
git push -u origin main
```

Or using SSH (if you've added an SSH key to GitHub):

```bash
git remote add origin git@github.com:YOUR-USERNAME/market-snapshot-live.git
git push -u origin main
```

Replace `YOUR-USERNAME` with your GitHub username (and the repo name if you
chose a different one). Refresh the GitHub page — your files should be there.

### 4. Everyday workflow after that

```bash
git add .
git commit -m "Describe what changed"
git push
```

And on another machine: `git clone https://github.com/YOUR-USERNAME/market-snapshot-live.git`,
then `cd market-snapshot-live && npm start`.

## Deploy it online

> **GitHub Pages runs the static edition** (`docs/`, see the Pages section
> above) — it fetches data directly from the browser, so no server is
> needed. The Node edition in this section is the alternative if you want
> the Yahoo-backed `/api/quotes` proxy and stock symbols. All of these
> deploy straight from your GitHub repo:

- **Render** — New → Web Service → connect the repo. Build command: *(leave
  empty / `npm install` is harmless)*. Start command: `npm start`.
- **Railway** — New Project → Deploy from GitHub repo. It detects Node and
  runs `npm start` automatically.
- **Fly.io** — `fly launch` in this folder, then `fly deploy`.
- **Vercel / similar** — possible, but this is a long-running server rather
  than serverless functions; Render/Railway/Fly are the smoother fit.

Whichever host you use, it will inject a **`PORT`** environment variable —
the server already reads it, so don't hard-code a port in production. No
other environment variables, API keys or secrets are required.

## Data source & limitations

- Prices come from **Yahoo Finance's public chart endpoint**, fetched
  server-side. It needs no API key, but it is an unofficial endpoint:
  quotes can be **delayed** (often ~15 minutes for indices, near-live for
  crypto/forex) and Yahoo may rate-limit or change it without notice. The
  IST timestamp + age counter on the page always shows how old the data
  actually is.
- Gold/silver try the spot ticker first and fall back to COMEX futures
  (`GC=F` / `SI=F`), which can differ slightly from spot. NASDAQ is the
  Nasdaq-100 index (`^NDX`), not a CFD.
- The Open/Closed badge uses Yahoo's market state when available and
  otherwise infers from the freshness of the last trade — treat it as
  approximate, especially around holidays.
- **Alerts only fire while the page is open** in a browser tab. There is no
  background/push notification service.
- Your watchlist, pins, alerts and theme live in your browser's
  `localStorage` — they don't sync between devices.
- This is an indicative dashboard, **not financial advice** and not a
  trading terminal. Verify prices with your broker before acting on them.

## License

MIT — do what you like with it.
