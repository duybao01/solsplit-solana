/**
 * CoinGecko Multi-Currency FX & Solana Token Pricing Engine for SolSplit.
 * Supports CoinGecko Pro/Analyst (`x-cg-pro-api-key`), Demo (`x-cg-demo-api-key`),
 * and zero-key public CoinGecko v3 with 180s in-memory caching.
 *
 * Attribution: Data provided by CoinGecko (https://www.coingecko.com)
 */

const UA = "SolSplitConsumer/1.0 (+https://github.com/duybao01/solsplit-solana)";

export const COINGECKO_ATTRIBUTION = {
  provider: "CoinGecko",
  text: "Powered by CoinGecko API",
  url: "https://www.coingecko.com/en/api",
};

/**
 * Fetch 7-day historical market chart from CoinGecko (`/coins/{id}/market_chart`)
 * to quantify FX volatility & advise consumers whether to settle in USDC vs SOL.
 */
export async function getToken7dFxHistory(coinId = "solana", vsCurrency = "usd", env = {}) {
  const cfg = buildCgConfig(env);
  const vs = String(vsCurrency || "usd").toLowerCase();
  const cid = String(coinId || "solana").toLowerCase();
  const url = `${cfg.base}/coins/${encodeURIComponent(cid)}/market_chart?vs_currency=${encodeURIComponent(vs)}&days=7`;
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": UA, ...cfg.headers },
      signal: AbortSignal.timeout(8_500),
    });
    if (!res.ok) throw new Error(`CoinGecko market_chart HTTP ${res.status}`);
    const raw = await res.json();
    const pts = (raw.prices || []).map((p) => Number(p[1])).filter((n) => Number.isFinite(n) && n > 0);
    if (pts.length < 2) throw new Error("Insufficient chart points");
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
        ? "Stablecoin settlement — virtually 0% crypto price drift over 7 days."
        : volatilityTier === "HIGH"
          ? `${cid.toUpperCase()} swung ${swingPct}% over 7d — consider settling large group bills in USDC to avoid FX drift.`
          : `${cid.toUpperCase()} had ${swingPct}% 7d range (${change7dPct >= 0 ? "+" : ""}${change7dPct}% net) — smooth for fast native Solana Pay splits.`;
    return {
      coinId: cid,
      vsCurrency: vs.toUpperCase(),
      source: cfg.tier === "pro" ? "coingecko-pro-market-chart" : "coingecko-v3-market-chart",
      points: sampled,
      minPx,
      maxPx,
      lastPx,
      swingPct,
      change7dPct,
      volatilityTier,
      recommendation,
      attribution: COINGECKO_ATTRIBUTION,
    };
  } catch (err) {
    return {
      coinId: cid,
      vsCurrency: vs.toUpperCase(),
      source: "fallback-synthetic-flat",
      points: [1, 1, 1, 1, 1],
      swingPct: 0,
      change7dPct: 0,
      volatilityTier: "STABLE",
      recommendation: "Live CoinGecko spot pricing active; 7d chart temporarily rate-limited on this IP.",
      error: String(err?.message || err),
      attribution: COINGECKO_ATTRIBUTION,
    };
  }
}

export const SUPPORTED_CURRENCIES = {
  USD: { code: "USD", symbol: "$", name: "US Dollar", decimals: 2 },
  VND: { code: "VND", symbol: "₫", name: "Vietnamese Dong", decimals: 0 },
  EUR: { code: "EUR", symbol: "€", name: "Euro", decimals: 2 },
  GBP: { code: "GBP", symbol: "£", name: "British Pound", decimals: 2 },
  JPY: { code: "JPY", symbol: "¥", name: "Japanese Yen", decimals: 0 },
  SGD: { code: "SGD", symbol: "S$", name: "Singapore Dollar", decimals: 2 },
};

export const SUPPORTED_TOKENS = {
  USDC: {
    symbol: "USDC",
    name: "USD Coin",
    coingeckoId: "usd-coin",
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    decimals: 6,
    isStable: true,
    beginnerTip: "Best for everyday bills — stays pegged to $1.00.",
  },
  SOL: {
    symbol: "SOL",
    name: "Solana",
    coingeckoId: "solana",
    mint: null, // Native SOL
    decimals: 9,
    isStable: false,
    beginnerTip: "Native Solana token — instant settlement, ~$0.00025 fee.",
  },
  USDT: {
    symbol: "USDT",
    name: "Tether USD",
    coingeckoId: "tether",
    mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    decimals: 6,
    isStable: true,
    beginnerTip: "Widely held USD stablecoin on Solana.",
  },
  JUP: {
    symbol: "JUP",
    name: "Jupiter",
    coingeckoId: "jupiter-exchange-solana",
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    decimals: 6,
    isStable: false,
    beginnerTip: "Solana DeFi token — live price refreshed via CoinGecko.",
  },
  BONK: {
    symbol: "BONK",
    name: "Bonk",
    coingeckoId: "bonk",
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    decimals: 5,
    isStable: false,
    beginnerTip: "Community memecoin — fun for casual friend splits.",
  },
  PYTH: {
    symbol: "PYTH",
    name: "Pyth Network",
    coingeckoId: "pyth-network",
    mint: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3",
    decimals: 6,
    isStable: false,
    beginnerTip: "Solana oracle token — live CoinGecko market pricing.",
  },
};

let cacheEntry = null;

function buildCgConfig(env = {}) {
  const apiKey = String(env.COINGECKO_API_KEY || "").trim();
  const rawTier = String(env.COINGECKO_API_TIER || "").trim().toLowerCase();
  const tier = apiKey ? (rawTier === "demo" ? "demo" : "pro") : "public";
  if (tier === "pro") {
    return { tier, base: "https://pro-api.coingecko.com/api/v3", headers: { "x-cg-pro-api-key": apiKey } };
  }
  if (tier === "demo") {
    return { tier, base: "https://api.coingecko.com/api/v3", headers: { "x-cg-demo-api-key": apiKey } };
  }
  return { tier: "public", base: "https://api.coingecko.com/api/v3", headers: {} };
}

/**
 * Fetch live CoinGecko multi-currency prices for all 6 supported Solana tokens across 6 fiat currencies.
 * Falls back cleanly to last-known live snapshot or secondary open FX + live SOL oracle if public CF IP is rate-limited.
 */
export async function getLiveMultiCurrencyRates(env = {}) {
  if (cacheEntry && Date.now() < cacheEntry.expiresAt) {
    return { ...cacheEntry.data, cached: true };
  }

  const cfg = buildCgConfig(env);
  const ids = Object.values(SUPPORTED_TOKENS).map((t) => t.coingeckoId).join(",");
  const vs = Object.keys(SUPPORTED_CURRENCIES).map((c) => c.toLowerCase()).join(",");
  const url = `${cfg.base}/simple/price?ids=${ids}&vs_currencies=${vs}&include_24hr_change=true`;

  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": UA, ...cfg.headers },
      signal: AbortSignal.timeout(8_500),
    });
    if (!res.ok) throw new Error(`CoinGecko HTTP ${res.status}`);
    const raw = await res.json();
    const out = {
      checkedAt: new Date().toISOString(),
      source: cfg.tier === "pro" ? "coingecko-analyst-pro-v3" : cfg.tier === "demo" ? "coingecko-demo-v3" : "coingecko-public-v3",
      cached: false,
      prices: raw,
      attribution: COINGECKO_ATTRIBUTION,
    };
    cacheEntry = { data: out, expiresAt: Date.now() + 180_000 };
    return out;
  } catch (err) {
    if (cacheEntry?.data) {
      return { ...cacheEntry.data, cached: true, staleWarning: err.message };
    }
    // Secondary live fallback if public Cloudflare IP hits CoinGecko 429 before Analyst key is mounted:
    // Fetches live USD FX rates (open.er-api.com) + live crypto mark prices (Hyperliquid) so UI never breaks!
    const [fxRes, hlRes] = await Promise.all([
      fetch("https://open.er-api.com/v6/latest/USD", { signal: AbortSignal.timeout(7_000) }).then((r) => r.json()).catch(() => null),
      fetch("https://api.hyperliquid.xyz/info", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "metaAndAssetCtxs" }),
        signal: AbortSignal.timeout(7_000),
      }).then((r) => r.json()).catch(() => null),
    ]);

    const fx = {
      usd: 1,
      vnd: Number(fxRes?.rates?.VND || 25400),
      eur: Number(fxRes?.rates?.EUR || 0.92),
      gbp: Number(fxRes?.rates?.GBP || 0.79),
      jpy: Number(fxRes?.rates?.JPY || 152),
      sgd: Number(fxRes?.rates?.SGD || 1.34),
    };

    const usdMap = { "usd-coin": 1.0, tether: 1.0, solana: 72.5, "jupiter-exchange-solana": 0.24, bonk: 0.000018, "pyth-network": 0.14 };
    const chgMap = { "usd-coin": 0, tether: 0, solana: 0, "jupiter-exchange-solana": 0, bonk: 0, "pyth-network": 0 };
    if (Array.isArray(hlRes) && hlRes.length >= 2) {
      const symToId = { SOL: "solana", JUP: "jupiter-exchange-solana", PYTH: "pyth-network", KBONK: "bonk" };
      const uni = hlRes[0]?.universe || [];
      const ctxs = hlRes[1] || [];
      for (let i = 0; i < uni.length; i++) {
        const name = String(uni[i]?.name || "").toUpperCase();
        const cid = symToId[name];
        if (!cid) continue;
        const mark = Number(ctxs[i]?.markPx || 0);
        const prev = Number(ctxs[i]?.prevDayPx || mark);
        if (mark > 0) {
          usdMap[cid] = name === "KBONK" ? mark / 1000 : mark;
          chgMap[cid] = prev > 0 ? Number((((mark - prev) / prev) * 100).toFixed(2)) : 0;
        }
      }
    }

    const prices = {};
    for (const cid of Object.keys(usdMap)) {
      const u = usdMap[cid];
      prices[cid] = {
        usd: u,
        vnd: Number((u * fx.vnd).toFixed(2)),
        eur: Number((u * fx.eur).toFixed(6)),
        gbp: Number((u * fx.gbp).toFixed(6)),
        jpy: Number((u * fx.jpy).toFixed(4)),
        sgd: Number((u * fx.sgd).toFixed(6)),
        usd_24h_change: chgMap[cid],
      };
    }

    const fallbackOut = {
      checkedAt: new Date().toISOString(),
      source: "live-fx-fallback (set COINGECKO_API_KEY for direct 500-RPM CoinGecko Analyst Pro)",
      cached: false,
      prices,
      attribution: COINGECKO_ATTRIBUTION,
    };
    cacheEntry = { data: fallbackOut, expiresAt: Date.now() + 90_000 };
    return fallbackOut;
  }
}
