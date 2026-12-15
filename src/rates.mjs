/**
 * CoinGecko Multi-Currency FX & Solana Token Pricing Engine for SolSplit v6.1.
 * - ZERO hardcoded fallback prices, ZERO synthetic flat charts.
 * - Plain-value short-TTL cache only (zero cross-request Promise sharing).
 * - Per-hostname RFC 9110 Retry-After cooldowns on HTTP 429 / 503.
 *
 * Attribution: Data provided by CoinGecko (https://www.coingecko.com/en/api)
 */

const UA = "SolSplitConsumer/6.1 (+https://github.com/duybao01/solsplit-solana)";

export const COINGECKO_ATTRIBUTION = Object.freeze({
  provider: "CoinGecko",
  text: "Data provided by CoinGecko",
  url: "https://www.coingecko.com/en/api",
});

export const OWNERSHIP_DISCLOSURE =
  "All bill splits, atomic share allocations, fee savings comparisons, and finalized group settlement checks are computed independently by SolSplit, not CoinGecko fields.";

export class UpstreamError extends Error {
  constructor(message, { status = 503, retryAfter = null, code = "UPSTREAM_ERROR", provider = "CoinGecko", authRejected = false } = {}) {
    super(message);
    this.name = "UpstreamError";
    this.status = status;
    this.retryAfter = retryAfter;
    this.code = code;
    this.provider = provider;
    this.authRejected = authRejected;
  }
}

export const SUPPORTED_CURRENCIES = Object.freeze({
  USD: Object.freeze({ code: "USD", symbol: "$", name: "US Dollar", decimals: 2 }),
  VND: Object.freeze({ code: "VND", symbol: "₫", name: "Vietnamese Dong", decimals: 0 }),
  EUR: Object.freeze({ code: "EUR", symbol: "€", name: "Euro", decimals: 2 }),
  GBP: Object.freeze({ code: "GBP", symbol: "£", name: "British Pound", decimals: 2 }),
  JPY: Object.freeze({ code: "JPY", symbol: "¥", name: "Japanese Yen", decimals: 0 }),
  SGD: Object.freeze({ code: "SGD", symbol: "S$", name: "Singapore Dollar", decimals: 2 }),
});

export const SUPPORTED_TOKENS = Object.freeze({
  USDC: Object.freeze({
    symbol: "USDC",
    name: "USD Coin",
    coingeckoId: "usd-coin",
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    decimals: 6,
    isStable: true,
    beginnerTip: "Best for everyday bills — stays pegged near $1.00.",
  }),
  SOL: Object.freeze({
    symbol: "SOL",
    name: "Solana",
    coingeckoId: "solana",
    mint: null,
    decimals: 9,
    isStable: false,
    beginnerTip: "Native Solana token — instant settlement, fraction-of-a-cent network fee.",
  }),
  USDT: Object.freeze({
    symbol: "USDT",
    name: "Tether USD",
    coingeckoId: "tether",
    mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    decimals: 6,
    isStable: true,
    beginnerTip: "Widely held USD stablecoin on Solana.",
  }),
  JUP: Object.freeze({
    symbol: "JUP",
    name: "Jupiter",
    coingeckoId: "jupiter-exchange-solana",
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    decimals: 6,
    isStable: false,
    beginnerTip: "Solana DeFi token — live rate refreshed via CoinGecko.",
  }),
  BONK: Object.freeze({
    symbol: "BONK",
    name: "Bonk",
    coingeckoId: "bonk",
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    decimals: 5,
    isStable: false,
    beginnerTip: "Community token — live rate refreshed via CoinGecko.",
  }),
  PYTH: Object.freeze({
    symbol: "PYTH",
    name: "Pyth Network",
    coingeckoId: "pyth-network",
    mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3",
    decimals: 6,
    isStable: false,
    beginnerTip: "Solana oracle token — live rate refreshed via CoinGecko.",
  }),
});

const valueCache = new Map();
const hostCooldownUntil = new Map();

export function clearRatesState() {
  valueCache.clear();
  hostCooldownUntil.clear();
}

export function parseObservedNumber(value) {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const HTTP_DATE_MONTHS = new Map([
  ["Jan", 0], ["Feb", 1], ["Mar", 2], ["Apr", 3], ["May", 4], ["Jun", 5],
  ["Jul", 6], ["Aug", 7], ["Sep", 8], ["Oct", 9], ["Nov", 10], ["Dec", 11],
]);
const HTTP_DATE_DAYS = new Map([
  ["Sun", 0], ["Sunday", 0], ["Mon", 1], ["Monday", 1], ["Tue", 2], ["Tuesday", 2],
  ["Wed", 3], ["Wednesday", 3], ["Thu", 4], ["Thursday", 4], ["Fri", 5], ["Friday", 5],
  ["Sat", 6], ["Saturday", 6],
]);

function parseStrictHttpDateMs(weekday, year, monthName, day, hour, minute, second) {
  const month = HTTP_DATE_MONTHS.get(monthName);
  const expectedDay = HTTP_DATE_DAYS.get(weekday);
  if (month === undefined || expectedDay === undefined || hour > 23 || minute > 59 || second > 60) return null;
  if (second === 60 && (hour !== 23 || minute !== 59)) return null;
  const leapMs = second === 60 ? 1000 : 0;
  const ms = Date.UTC(year, month, day, hour, minute, Math.min(second, 59));
  const check = new Date(ms);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month || check.getUTCDate() !== day ||
      check.getUTCDay() !== expectedDay) {
    return null;
  }
  return ms + leapMs;
}

export function parseRetryAfterSeconds(headerValue, nowMs = Date.now()) {
  if (headerValue == null) return null;
  const raw = String(headerValue).trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) {
    const secs = Number(raw);
    return Number.isSafeInteger(secs) ? secs : null;
  }
  const imf = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), (\d{2}) ([A-Z][a-z]{2}) (\d{4}) (\d{2}):(\d{2}):(\d{2}) GMT$/.exec(raw);
  const asc = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) ([A-Z][a-z]{2}) ( \d|\d{2}) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/.exec(raw);
  const rfc850 = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (\d{2})-([A-Z][a-z]{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) GMT$/.exec(raw);
  let dateMs = null;
  if (imf) {
    dateMs = parseStrictHttpDateMs(imf[1], Number(imf[4]), imf[3], Number(imf[2]), Number(imf[5]), Number(imf[6]), Number(imf[7]));
  } else if (asc) {
    dateMs = parseStrictHttpDateMs(asc[1], Number(asc[7]), asc[2], Number(asc[3].trim()), Number(asc[4]), Number(asc[5]), Number(asc[6]));
  } else if (rfc850) {
    const month = HTTP_DATE_MONTHS.get(rfc850[3]);
    if (month === undefined) return null;
    const day = Number(rfc850[2]);
    const hour = Number(rfc850[5]);
    const minute = Number(rfc850[6]);
    const second = Number(rfc850[7]);
    const limit = new Date(nowMs);
    limit.setUTCFullYear(limit.getUTCFullYear() + 50);
    const lastYear = limit.getUTCFullYear();
    let year = lastYear - ((lastYear - Number(rfc850[4]) + 100) % 100);
    const approxMs = Date.UTC(year, month, day, hour, minute, Math.min(second, 59)) + (second === 60 ? 1000 : 0);
    if (approxMs > limit.getTime()) year -= 100;
    dateMs = parseStrictHttpDateMs(rfc850[1], year, rfc850[3], day, hour, minute, second);
  }
  if (Number.isFinite(dateMs)) {
    return Math.max(0, Math.ceil((dateMs - nowMs) / 1000));
  }
  return null;
}

function getCachedValue(key) {
  const hit = valueCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    valueCache.delete(key);
    return null;
  }
  return hit.data;
}

function setCachedValue(key, data, ttlMs) {
  if (valueCache.size > 100) {
    const oldest = valueCache.keys().next().value;
    if (oldest) valueCache.delete(oldest);
  }
  valueCache.set(key, { data, expiresAt: Date.now() + ttlMs });
}

export function buildCgConfig(env = {}) {
  const apiKey = String(env?.COINGECKO_API_KEY || "").trim();
  const rawTier = String(env?.COINGECKO_API_TIER || "").trim().toLowerCase();
  const tier = apiKey ? (rawTier === "demo" ? "demo" : "pro") : "public";
  if (tier === "pro") {
    return { tier, base: "https://pro-api.coingecko.com/api/v3", headers: { "x-cg-pro-api-key": apiKey } };
  }
  if (tier === "demo") {
    return { tier, base: "https://api.coingecko.com/api/v3", headers: { "x-cg-demo-api-key": apiKey } };
  }
  return { tier: "public", base: "https://api.coingecko.com/api/v3", headers: {} };
}

export async function fetchCoinGeckoJson(url, headers = {}, { ttlMs = 60_000 } = {}) {
  const host = new URL(url).hostname;
  const tierTag = headers["x-cg-pro-api-key"] ? "pro" : headers["x-cg-demo-api-key"] ? "demo" : "pub";
  const cacheKey = `${url}|${tierTag}`;

  if (ttlMs > 0) {
    const cached = getCachedValue(cacheKey);
    if (cached !== null) return { data: cached, cached: true };
  }

  const now = Date.now();
  const cooldownUntil = hostCooldownUntil.get(host) || 0;
  if (cooldownUntil > now) {
    const retryAfter = Math.max(1, Math.ceil((cooldownUntil - now) / 1000));
    throw new UpstreamError(`CoinGecko rate-limit cooldown active for ${host} (${retryAfter}s remaining)`, {
      status: 429,
      retryAfter,
      code: "COINGECKO_RATE_LIMITED",
    });
  }

  let res;
  try {
    res = await fetch(url, {
      redirect: "manual",
      headers: { Accept: "application/json", "User-Agent": UA, ...headers },
      signal: AbortSignal.timeout(8_500),
    });
  } catch (err) {
    throw new UpstreamError(`CoinGecko network error (${host}): ${err?.message || err}`, {
      status: 503,
      code: "COINGECKO_RATES_UNAVAILABLE",
    });
  }

  if (res.status >= 300 && res.status < 400) {
    throw new UpstreamError(`CoinGecko returned unexpected HTTP redirect ${res.status} (${host})`, {
      status: 502,
      code: "COINGECKO_REDIRECT_BLOCKED",
    });
  }

  if (res.status === 429 || res.status === 503) {
    const receivedAt = Date.now();
    const retryAfter = parseRetryAfterSeconds(res.headers?.get?.("Retry-After"), receivedAt) ?? (res.status === 429 ? 15 : 5);
    const effectiveUntil = Math.max(hostCooldownUntil.get(host) ?? 0, receivedAt + Math.min(retryAfter, 86_400) * 1000);
    hostCooldownUntil.set(host, effectiveUntil);
    const effectiveRetryAfter = Math.max(retryAfter, Math.ceil((effectiveUntil - receivedAt) / 1000));
    throw new UpstreamError(`CoinGecko HTTP ${res.status} (${host})`, {
      status: res.status,
      retryAfter: effectiveRetryAfter,
      code: res.status === 429 ? "COINGECKO_RATE_LIMITED" : "COINGECKO_RATES_UNAVAILABLE",
    });
  }

  if (!res.ok) {
    throw new UpstreamError(`CoinGecko HTTP ${res.status} (${host})`, {
      status: 503,
      code: "COINGECKO_RATES_UNAVAILABLE",
      authRejected: res.status === 401 || res.status === 403,
    });
  }

  let data;
  try {
    data = await res.json();
  } catch {
    throw new UpstreamError("CoinGecko returned invalid JSON", {
      status: 503,
      code: "COINGECKO_RATES_UNAVAILABLE",
    });
  }
  if (!data || typeof data !== "object") {
    throw new UpstreamError("CoinGecko returned malformed JSON payload", {
      status: 503,
      code: "COINGECKO_RATES_UNAVAILABLE",
    });
  }
  if (ttlMs > 0) setCachedValue(cacheKey, data, ttlMs);
  return { data, cached: false };
}

/**
 * Fetch 7-day historical market chart strictly from CoinGecko (`/coins/{id}/market_chart`).
 * Fail-closed: NEVER fabricates synthetic flat `[1,1,1,1,1]` curves on upstream failure.
 */
export async function getToken7dFxHistory(coinId = "solana", vsCurrency = "usd", env = {}) {
  const validCoinIds = new Set(Object.values(SUPPORTED_TOKENS).map((t) => t.coingeckoId));
  const cid = String(coinId || "").trim().toLowerCase();
  const vs = String(vsCurrency || "").trim().toLowerCase();
  if (!validCoinIds.has(cid)) {
    throw new UpstreamError(`Unsupported token coinId: ${cid}`, { status: 400, code: "INVALID_TOKEN" });
  }
  if (!SUPPORTED_CURRENCIES[vs.toUpperCase()]) {
    throw new UpstreamError(`Unsupported fiat currency: ${vs}`, { status: 400, code: "INVALID_CURRENCY" });
  }

  const cfg = buildCgConfig(env);
  const path = `/coins/${encodeURIComponent(cid)}/market_chart?vs_currency=${encodeURIComponent(vs)}&days=7`;
  const primaryUrl = `${cfg.base}${path}`;
  const publicUrl = `https://api.coingecko.com/api/v3${path}`;

  let raw;
  let cached = false;
  let source = cfg.tier === "pro" ? "coingecko-pro-market-chart" : cfg.tier === "demo" ? "coingecko-demo-market-chart" : "coingecko-public-market-chart";

  try {
    const out = await fetchCoinGeckoJson(primaryUrl, cfg.headers, { ttlMs: 180_000 });
    raw = out.data;
    cached = out.cached;
  } catch (err) {
    if (cfg.tier === "pro" && err?.status !== 429) {
      const out = await fetchCoinGeckoJson(publicUrl, {}, { ttlMs: 180_000 });
      raw = out.data;
      cached = out.cached;
      source = "coingecko-public-market-chart";
    } else {
      throw new UpstreamError(`CoinGecko 7-day FX history unavailable: ${err.message}`, {
        status: err?.status === 429 ? 429 : 503,
        retryAfter: err?.retryAfter ?? null,
        code: err?.status === 429 ? "COINGECKO_RATE_LIMITED" : "COINGECKO_CHART_UNAVAILABLE",
      });
    }
  }

  const pts = (Array.isArray(raw?.prices) ? raw.prices : [])
    .map((p) => (Array.isArray(p) ? parseObservedNumber(p[1]) : null))
    .filter((n) => n !== null && n > 0);

  if (pts.length < 2) {
    throw new UpstreamError("CoinGecko returned insufficient 7-day market_chart price points", {
      status: 503,
      code: "COINGECKO_CHART_UNAVAILABLE",
    });
  }

  const sampled = [];
  const step = Math.max(1, Math.floor(pts.length / 28));
  for (let i = 0; i < pts.length; i += step) sampled.push(pts[i]);
  if (sampled[sampled.length - 1] !== pts[pts.length - 1]) sampled.push(pts[pts.length - 1]);

  const minPx = Math.min(...pts);
  const maxPx = Math.max(...pts);
  const firstPx = pts[0];
  const lastPx = pts[pts.length - 1];
  const swingPct = Number((((maxPx - minPx) / minPx) * 100).toFixed(2));
  const change7dPct = Number((((lastPx - firstPx) / firstPx) * 100).toFixed(2));
  const volatilityTier = swingPct < 1.5 ? "STABLE" : swingPct < 8 ? "MODERATE" : "HIGH";
  const recommendation =
    cid === "usd-coin" || cid === "tether"
      ? `Stablecoin settlement — ${swingPct}% 7-day range in ${vs.toUpperCase()}.`
      : volatilityTier === "HIGH"
        ? `${cid.toUpperCase()} swung ${swingPct}% over 7 days — consider settling large group bills in USDC to avoid price drift.`
        : `${cid.toUpperCase()} moved ${change7dPct >= 0 ? "+" : ""}${change7dPct}% over 7 days (${swingPct}% high-low range).`;

  return {
    coinId: cid,
    vsCurrency: vs.toUpperCase(),
    source,
    cached,
    pointCount: pts.length,
    points: sampled,
    minPx,
    maxPx,
    lastPx,
    swingPct,
    change7dPct,
    volatilityTier,
    recommendation,
    ownershipDisclosure: OWNERSHIP_DISCLOSURE,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

/**
 * Fetch live CoinGecko multi-currency prices for all 6 supported Solana tokens across 6 fiat currencies.
 * Strictly fail-closed: ZERO hardcoded fallback USD/FX prices.
 */
export async function getLiveMultiCurrencyRates(env = {}) {
  const cfg = buildCgConfig(env);
  const ids = Object.values(SUPPORTED_TOKENS).map((t) => t.coingeckoId).join(",");
  const vs = Object.keys(SUPPORTED_CURRENCIES).map((c) => c.toLowerCase()).join(",");
  const path = `/simple/price?ids=${ids}&vs_currencies=${vs}&include_24hr_change=true`;
  const primaryUrl = `${cfg.base}${path}`;
  const publicUrl = `https://api.coingecko.com/api/v3${path}`;

  let raw;
  let cached = false;
  let source = cfg.tier === "pro" ? "coingecko-analyst-pro-v3" : cfg.tier === "demo" ? "coingecko-demo-v3" : "coingecko-public-v3";

  try {
    const out = await fetchCoinGeckoJson(primaryUrl, cfg.headers, { ttlMs: 120_000 });
    raw = out.data;
    cached = out.cached;
  } catch (err) {
    if (err?.code === "COINGECKO_REDIRECT_BLOCKED") throw err;
    if ((cfg.tier === "pro" && err?.status !== 429) || (cfg.tier === "demo" && err?.authRejected)) {
      const out = await fetchCoinGeckoJson(publicUrl, {}, { ttlMs: 120_000 });
      raw = out.data;
      cached = out.cached;
      source = "coingecko-public-v3";
    } else {
      throw new UpstreamError(`Live CoinGecko FX rates unavailable: ${err.message}`, {
        status: err?.status === 429 ? 429 : 503,
        retryAfter: err?.retryAfter ?? null,
        code: err?.status === 429 ? "COINGECKO_RATE_LIMITED" : "COINGECKO_RATES_UNAVAILABLE",
      });
    }
  }

  for (const { symbol, coingeckoId } of Object.values(SUPPORTED_TOKENS)) {
    for (const currency of Object.keys(SUPPORTED_CURRENCIES)) {
      const price = parseObservedNumber(raw?.[coingeckoId]?.[currency.toLowerCase()]);
      if (!(price > 0)) {
        throw new UpstreamError(`CoinGecko returned no positive price for ${symbol}/${currency}`, {
          status: 503,
          code: "COINGECKO_RATES_UNAVAILABLE",
        });
      }
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    source,
    cached,
    prices: raw,
    ownershipDisclosure: OWNERSHIP_DISCLOSURE,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

/** Live long-tail Solana pricing from CoinGecko OnChain, with FX from live usd-coin rates. */
export async function fetchCustomSolanaTokenRate(mintAddress, env = {}) {
  const mint = String(mintAddress || "").trim();
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) {
    throw new UpstreamError("Invalid Solana mint address", { status: 400, code: "INVALID_MINT" });
  }
  const cfg = buildCgConfig(env);
  const proBase = "https://pro-api.coingecko.com/api/v3/onchain";
  const publicBase = "https://api.geckoterminal.com/api/v2";
  const tokenPath = `/simple/networks/solana/token_price/${encodeURIComponent(mint)}?include_24hr_change=true`;
  let priceData;
  let source;
  if (cfg.tier === "pro") {
    try {
      priceData = (await fetchCoinGeckoJson(`${proBase}${tokenPath}`, cfg.headers, { ttlMs: 60_000 })).data;
      source = "coingecko-pro-onchain";
    } catch (err) {
      if (!err?.authRejected) throw err;
      priceData = (await fetchCoinGeckoJson(`${publicBase}${tokenPath}`, {}, { ttlMs: 60_000 })).data;
      source = "geckoterminal-public-onchain";
    }
  } else {
    priceData = (await fetchCoinGeckoJson(`${publicBase}${tokenPath}`, {}, { ttlMs: 60_000 })).data;
    source = "geckoterminal-public-onchain";
  }
  const attrs = priceData?.data?.attributes;
  const priceUsd = parseObservedNumber(attrs?.token_prices?.[mint] ?? attrs?.token_price_usd ?? attrs?.price_usd);
  if (!(priceUsd > 0)) throw new UpstreamError("CoinGecko OnChain returned no positive token USD price", { status: 503, code: "COINGECKO_RATES_UNAVAILABLE" });

  let metadata = null;
  try {
    const usePro = source === "coingecko-pro-onchain";
    const metadataBase = usePro ? proBase : publicBase;
    const m = await fetchCoinGeckoJson(`${metadataBase}/networks/solana/tokens/${encodeURIComponent(mint)}`, usePro ? cfg.headers : {}, { ttlMs: 300_000 });
    metadata = m.data?.data?.attributes;
  } catch { /* Identity is explicitly represented by the verified mint when metadata is unavailable. */ }

  const currencies = Object.keys(SUPPORTED_CURRENCIES).map((c) => c.toLowerCase()).join(",");
  const fxPath = `/simple/price?ids=usd-coin&vs_currencies=${currencies}`;
  let fx;
  try {
    fx = (await fetchCoinGeckoJson(`${cfg.base}${fxPath}`, cfg.headers, { ttlMs: 120_000 })).data?.["usd-coin"];
  } catch (err) {
    if (cfg.tier === "public" || !err?.authRejected) throw err;
    fx = (await fetchCoinGeckoJson(`https://api.coingecko.com/api/v3${fxPath}`, {}, { ttlMs: 120_000 })).data?.["usd-coin"];
  }
  const rates = {};
  for (const code of Object.keys(SUPPORTED_CURRENCIES)) {
    const fxRate = code === "USD" ? 1 : parseObservedNumber(fx?.[code.toLowerCase()]);
    if (!(fxRate > 0)) throw new UpstreamError(`Missing live CoinGecko USD/${code} FX rate`, { status: 503, code: "COINGECKO_RATES_UNAVAILABLE" });
    rates[code] = priceUsd * fxRate;
  }
  return {
    mint,
    symbol: String(metadata?.symbol || mint.slice(0, 4) + "…" + mint.slice(-4)).toUpperCase(),
    name: String(metadata?.name || `Verified mint ${mint.slice(0, 4)}…${mint.slice(-4)}`),
    priceUsd,
    rates,
    change24hPct: parseObservedNumber(attrs?.price_change_percentage?.usd ?? attrs?.price_change_percentage?.h24),
    source,
    checkedAt: new Date().toISOString(),
    attribution: COINGECKO_ATTRIBUTION,
    ownershipDisclosure: OWNERSHIP_DISCLOSURE,
  };
}
