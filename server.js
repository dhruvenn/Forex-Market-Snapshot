'use strict';
/*
 * Market Snapshot Live — zero-dependency Node server.
 *
 * Serves the single-page frontend in public/index.html and a small JSON API
 * that proxies Yahoo Finance's public chart endpoint server-side (so the
 * browser never hits CORS issues and upstream calls can be cached briefly).
 *
 * Requires Node >= 18 (built-in fetch). No npm dependencies.
 * Run:  node server.js        (or: npm start)
 * Port: process.env.PORT, default 3000. A local .env file with PORT=... is
 *       also honoured for convenience; real environment variables win.
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

// ---------------------------------------------------------------------------
// Optional .env loading (PORT only in practice). No secrets are needed.
// ---------------------------------------------------------------------------
(function loadDotEnv() {
  try {
    const text = fs.readFileSync(path.join(__dirname, '.env'), 'utf8');
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (m && process.env[m[1]] === undefined) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
      }
    }
  } catch (_) {
    /* no .env file — fine */
  }
})();

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const CACHE_TTL_MS = 10_000; // brief cache so polling clients don't hammer upstream
const UPSTREAM_TIMEOUT_MS = 8_000;

// ---------------------------------------------------------------------------
// Symbol catalog: display pair -> Yahoo Finance symbol candidates.
// The first candidate that returns a sane price wins; fallbacks exist for
// symbols whose spot ticker is unreliable on Yahoo (gold, silver, USD/INR).
// `min`/`max` are sanity bounds used to reject a wrong-scale quote.
// ---------------------------------------------------------------------------
const CATALOG = {
  'XAU/USD':  { yahoo: ['XAUUSD=X', 'GC=F'],   name: 'Gold',            min: 200,   max: 20000 },
  'XAG/USD':  { yahoo: ['XAGUSD=X', 'SI=F'],   name: 'Silver',          min: 1,     max: 1000 },
  'NASDAQ':   { yahoo: ['^NDX'],               name: 'Nasdaq-100',      min: 100,   max: 200000 },
  'S&P 500':  { yahoo: ['^GSPC'],              name: 'S&P 500',         min: 100,   max: 100000 },
  'DOW':      { yahoo: ['^DJI'],               name: 'Dow Jones',       min: 1000,  max: 500000 },
  'NIFTY':    { yahoo: ['^NSEI'],              name: 'NIFTY 50',        min: 1000,  max: 200000 },
  'SENSEX':   { yahoo: ['^BSESN'],             name: 'BSE SENSEX',      min: 1000,  max: 500000 },
  'FTSE 100': { yahoo: ['^FTSE'],              name: 'FTSE 100',        min: 100,   max: 100000 },
  'DAX':      { yahoo: ['^GDAXI'],             name: 'DAX',             min: 100,   max: 200000 },
  'NIKKEI':   { yahoo: ['^N225'],              name: 'Nikkei 225',      min: 1000,  max: 500000 },
  'BTC/USD':  { yahoo: ['BTC-USD'],            name: 'Bitcoin',         min: 100,   max: 10000000 },
  'ETH/USD':  { yahoo: ['ETH-USD'],            name: 'Ethereum',        min: 1,     max: 1000000 },
  'SOL/USD':  { yahoo: ['SOL-USD'],            name: 'Solana',          min: 0.01,  max: 100000 },
  'DOGE/USD': { yahoo: ['DOGE-USD'],           name: 'Dogecoin',        min: 0.0001, max: 1000 },
  'USD/INR':  { yahoo: ['USDINR=X', 'INR=X'],  name: 'US Dollar / Rupee', min: 30,  max: 300 },
  'EUR/USD':  { yahoo: ['EURUSD=X'],           name: 'Euro / Dollar',   min: 0.1,   max: 10 },
  'GBP/USD':  { yahoo: ['GBPUSD=X'],           name: 'Pound / Dollar',  min: 0.1,   max: 10 },
  'USD/JPY':  { yahoo: ['JPY=X'],              name: 'Dollar / Yen',    min: 10,    max: 1000 },
  'AUD/USD':  { yahoo: ['AUDUSD=X'],           name: 'Aussie / Dollar', min: 0.05,  max: 10 },
  'NZD/USD':  { yahoo: ['NZDUSD=X'],           name: 'Kiwi / Dollar',   min: 0.05,  max: 10 },
  'USD/CAD':  { yahoo: ['CAD=X'],              name: 'Dollar / CAD',    min: 0.1,   max: 10 },
  'USD/CHF':  { yahoo: ['CHF=X'],              name: 'Dollar / Franc',  min: 0.05,  max: 10 },
  'EUR/GBP':  { yahoo: ['EURGBP=X'],           name: 'Euro / Pound',    min: 0.05,  max: 10 },
  'EUR/JPY':  { yahoo: ['EURJPY=X'],           name: 'Euro / Yen',      min: 10,    max: 1000 },
  'GBP/JPY':  { yahoo: ['GBPJPY=X'],           name: 'Pound / Yen',     min: 10,    max: 2000 },
  'WTI OIL':  { yahoo: ['CL=F'],               name: 'Crude Oil WTI',   min: 1,     max: 1000 },
  'BRENT':    { yahoo: ['BZ=F'],               name: 'Brent Crude',     min: 1,     max: 1000 },
  'NAT GAS':  { yahoo: ['NG=F'],               name: 'Natural Gas',     min: 0.1,   max: 100 },
  'COPPER':   { yahoo: ['HG=F'],               name: 'Copper',          min: 0.1,   max: 100 },
};

const DEFAULT_SYMBOLS = ['XAU/USD', 'NASDAQ', 'BTC/USD', 'USD/INR'];

const RANGES = {
  '1D': { range: '1d', interval: '5m' },
  '1W': { range: '5d', interval: '30m' },
  '1M': { range: '1mo', interval: '1d' },
};

// Resolve a user-supplied symbol to Yahoo candidates.
// - Known catalog pairs use their mapped candidates.
// - "AAA/BBB" forex-style input becomes "AAABBB=X" (e.g. EUR/INR -> EURINR=X).
// - Anything else is treated as a raw Yahoo symbol (AAPL, ^GSPC, RELIANCE.NS).
function resolveSymbol(raw) {
  const symbol = String(raw || '').trim().toUpperCase();
  if (!symbol || symbol.length > 24) return null;
  if (CATALOG[symbol]) return { symbol, name: CATALOG[symbol].name, candidates: CATALOG[symbol].yahoo, min: CATALOG[symbol].min, max: CATALOG[symbol].max };
  const pair = symbol.match(/^([A-Z]{3})\/([A-Z]{3})$/);
  if (pair) {
    return { symbol, name: symbol, candidates: [`${pair[1]}${pair[2]}=X`], min: 0, max: Infinity };
  }
  if (/^[A-Z0-9.^=_-]{1,20}$/.test(symbol)) {
    return { symbol, name: symbol, candidates: [symbol], min: 0, max: Infinity };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Yahoo Finance chart fetch + normalisation
// ---------------------------------------------------------------------------
const cache = new Map(); // key -> { at: ms, value }

async function fetchYahooChart(yahooSymbol, rangeKey) {
  const { range, interval } = RANGES[rangeKey];
  const url =
    'https://query1.finance.yahoo.com/v8/finance/chart/' +
    encodeURIComponent(yahooSymbol) +
    `?range=${range}&interval=${interval}&includePrePost=false`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MarketSnapshotLive/1.0)',
        Accept: 'application/json',
      },
    });
    if (!res.ok) throw new Error(`upstream HTTP ${res.status}`);
    const json = await res.json();
    const result = json && json.chart && json.chart.result && json.chart.result[0];
    if (!result || !result.meta) {
      const desc = json && json.chart && json.chart.error && json.chart.error.description;
      throw new Error(desc || 'no data for symbol');
    }
    return result;
  } finally {
    clearTimeout(timer);
  }
}

function normalise(resolved, yahooSymbol, result, rangeKey) {
  const meta = result.meta || {};
  const timestamps = Array.isArray(result.timestamp) ? result.timestamp : [];
  const quote = (result.indicators && result.indicators.quote && result.indicators.quote[0]) || {};
  const closes = Array.isArray(quote.close) ? quote.close : [];

  const series = [];
  for (let i = 0; i < timestamps.length; i += 1) {
    const c = closes[i];
    if (typeof c === 'number' && Number.isFinite(c)) {
      series.push({ t: timestamps[i] * 1000, p: c });
    }
  }

  const price =
    typeof meta.regularMarketPrice === 'number' && Number.isFinite(meta.regularMarketPrice)
      ? meta.regularMarketPrice
      : series.length
        ? series[series.length - 1].p
        : null;
  if (price === null) throw new Error('no price in upstream response');

  const prevClose =
    typeof meta.chartPreviousClose === 'number' && meta.chartPreviousClose > 0
      ? meta.chartPreviousClose
      : typeof meta.previousClose === 'number' && meta.previousClose > 0
        ? meta.previousClose
        : series.length
          ? series[0].p
          : price;

  const change = price - prevClose;
  const changePct = prevClose ? (change / prevClose) * 100 : 0;

  let dayHigh = typeof meta.regularMarketDayHigh === 'number' ? meta.regularMarketDayHigh : null;
  let dayLow = typeof meta.regularMarketDayLow === 'number' ? meta.regularMarketDayLow : null;
  if ((dayHigh === null || dayLow === null) && series.length) {
    const prices = series.map((s) => s.p);
    if (dayHigh === null) dayHigh = Math.max(...prices);
    if (dayLow === null) dayLow = Math.min(...prices);
  }

  const dataTimeMs =
    typeof meta.regularMarketTime === 'number'
      ? meta.regularMarketTime * 1000
      : series.length
        ? series[series.length - 1].t
        : Date.now();

  // Open/closed-ish: trust Yahoo's marketState when present, otherwise infer
  // from how fresh the last trade timestamp is.
  let marketOpen;
  if (typeof meta.marketState === 'string') {
    marketOpen = meta.marketState === 'REGULAR';
  } else {
    marketOpen = Date.now() - dataTimeMs < 20 * 60 * 1000;
  }

  return {
    symbol: resolved.symbol,
    name: resolved.name,
    sourceSymbol: yahooSymbol,
    range: rangeKey,
    price,
    change,
    changePct,
    prevClose,
    dayHigh,
    dayLow,
    currency: meta.currency || null,
    exchange: meta.exchangeName || null,
    marketOpen,
    dataTimestamp: new Date(dataTimeMs).toISOString(),
    series,
  };
}

async function getQuote(resolved, rangeKey, force) {
  const cacheKey = `${resolved.symbol}|${rangeKey}`;
  const hit = cache.get(cacheKey);
  if (!force && hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  let lastError = null;
  for (const candidate of resolved.candidates) {
    try {
      const result = await fetchYahooChart(candidate, rangeKey);
      const quote = normalise(resolved, candidate, result, rangeKey);
      if (quote.price < resolved.min || quote.price > resolved.max) {
        throw new Error(`price ${quote.price} outside sane range for ${resolved.symbol}`);
      }
      cache.set(cacheKey, { at: Date.now(), value: quote });
      return quote;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('upstream fetch failed');
}

// ---------------------------------------------------------------------------
// HTTP server
// ---------------------------------------------------------------------------
const indexHtmlPath = path.join(__dirname, 'public', 'index.html');

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  });
  res.end(payload);
}

async function handleQuotes(req, res, url) {
  const rangeKey = (url.searchParams.get('range') || '1D').toUpperCase();
  if (!RANGES[rangeKey]) {
    return sendJson(res, 400, { error: `Invalid range "${rangeKey}". Use 1D, 1W or 1M.` });
  }

  const rawSymbols = (url.searchParams.get('symbols') || DEFAULT_SYMBOLS.join(','))
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 30);

  if (!rawSymbols.length) {
    return sendJson(res, 400, { error: 'Provide at least one symbol, e.g. ?symbols=XAU/USD,BTC/USD' });
  }

  const fetchedAt = new Date().toISOString();
  const quotes = await Promise.all(
    rawSymbols.map(async (raw) => {
      const resolved = resolveSymbol(raw);
      if (!resolved) return { symbol: raw.toUpperCase(), error: 'Invalid symbol format' };
      try {
        return await getQuote(resolved, rangeKey, url.searchParams.get('force') === '1');
      } catch (err) {
        return { symbol: resolved.symbol, error: `Could not fetch live data (${err.message})` };
      }
    }),
  );

  const okCount = quotes.filter((q) => !q.error).length;
  return sendJson(res, okCount ? 200 : 502, {
    range: rangeKey,
    fetchedAt,
    quotes,
    ...(okCount ? {} : { error: 'Upstream data source unavailable for all requested symbols' }),
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (req.method !== 'GET') return sendJson(res, 405, { error: 'Method not allowed' });

    if (url.pathname === '/' || url.pathname === '/index.html') {
      const html = await fs.promises.readFile(indexHtmlPath);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': html.length,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end(html);
    }

    if (url.pathname === '/api/quotes') return await handleQuotes(req, res, url);

    if (url.pathname === '/api/catalog') {
      return sendJson(res, 200, {
        defaults: DEFAULT_SYMBOLS,
        catalog: Object.entries(CATALOG).map(([symbol, v]) => ({ symbol, name: v.name })),
      });
    }

    if (url.pathname === '/healthz') return sendJson(res, 200, { ok: true });

    if (url.pathname === '/favicon.ico') {
      res.writeHead(204);
      return res.end();
    }

    return sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    return sendJson(res, 500, { error: `Server error: ${err.message}` });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Market Snapshot Live running at http://localhost:${PORT}`);
});
