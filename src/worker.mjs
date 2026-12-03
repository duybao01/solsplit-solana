/**
 * SolSplit — Cloudflare Worker Entrypoint.
 * Live multi-currency bill split, CoinGecko FX rates, pure-SVG Solana Pay QR,
 * spec-compliant Solana Actions / Blinks v2.1.3 (/api/actions/pay), and Mainnet receipt checker.
 */

import { COINGECKO_ATTRIBUTION, SUPPORTED_CURRENCIES, SUPPORTED_TOKENS, getLiveMultiCurrencyRates, getToken7dFxHistory } from "./rates.mjs";
import { computeBillSplit, simplifyGroupDebts } from "./split-engine.mjs";
import { buildLiveSplitBlinkTx, checkRecentPayments, isValidSolanaAddress } from "./solana-pay.mjs";
import { renderSolSplitHtml } from "./ui.mjs";

const ACTIONS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "X-Action-Version": "2.1.3",
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
};

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS, ...extra },
  });
}

const SAMPLE_PAYER = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = url.origin;
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: ACTIONS_HEADERS });
    }

    try {
      if (path === "/" && request.method === "GET") {
        return new Response(renderSolSplitHtml(origin), {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
        });
      }

      if (path === "/health") {
        return json({
          ok: true,
          service: "solsplit-solana",
          version: "6.0.0",
          currencies: Object.keys(SUPPORTED_CURRENCIES),
          tokens: Object.keys(SUPPORTED_TOKENS),
          features: ["coingecko-multicurrency-fx", "coingecko-7d-volatility-shield", "compact-base64-shareable-bill-links", "group-debt-simplifier-1click-qr", "solana-pay-qr", "solana-blinks-v2.1.3", "phantom-wallet-connect"],
          attribution: COINGECKO_ATTRIBUTION,
          ts: new Date().toISOString(),
        });
      }

      if (path === "/api/fx-history" && request.method === "GET") {
        const tokCode = String(url.searchParams.get("token") || "SOL").toUpperCase();
        const coinId = SUPPORTED_TOKENS[tokCode]?.coingeckoId || String(url.searchParams.get("coin") || "solana");
        const vs = String(url.searchParams.get("cur") || "USD").toLowerCase();
        return json(await getToken7dFxHistory(coinId, vs, env));
      }

      if (path === "/api/simplify-group" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const res = simplifyGroupDebts(body?.entries || [], body?.currency || "USD");
        if (res.error) return json(res, 400);
        return json({ ...res, attribution: COINGECKO_ATTRIBUTION });
      }

      if (path === "/actions.json") {
        return json(
          { rules: [{ pathPattern: "/api/actions/pay", apiPath: "/api/actions/pay" }] },
          200,
          ACTIONS_HEADERS
        );
      }

      if (path === "/icon.svg") {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#14f195"/><stop offset="55%" stop-color="#8dc63f"/><stop offset="100%" stop-color="#9945ff"/></linearGradient></defs><rect width="256" height="256" rx="48" fill="#0b1120"/><rect x="14" y="14" width="228" height="228" rx="38" fill="none" stroke="url(#g)" stroke-width="10"/><text x="128" y="146" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-weight="900" font-size="88" fill="url(#g)">S÷</text><text x="128" y="206" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-weight="700" font-size="22" fill="#e2e8f0">SOLSPLIT PAY</text></svg>`;
        return new Response(svg, { headers: { "Content-Type": "image/svg+xml", ...ACTIONS_HEADERS } });
      }

      if (path === "/api/rates" && request.method === "GET") {
        return json(await getLiveMultiCurrencyRates(env));
      }

      if (path === "/api/split" && request.method === "GET") {
        const rates = await getLiveMultiCurrencyRates(env);
        const result = computeBillSplit({
          title: url.searchParams.get("title") || "Bill Split",
          fiatCurrency: url.searchParams.get("cur") || "USD",
          totalFiat: Number(url.searchParams.get("total") || 100),
          tipPct: Number(url.searchParams.get("tip") || 0),
          peopleCount: Number(url.searchParams.get("people") || 4),
          tokenSymbol: url.searchParams.get("token") || "USDC",
          recipient: url.searchParams.get("to") || SAMPLE_PAYER,
          prices: rates.prices,
          origin,
        });
        return json({ ...result, rateSource: rates.source, attribution: COINGECKO_ATTRIBUTION });
      }

      if (path === "/api/actions/pay") {
        const rates = await getLiveMultiCurrencyRates(env);
        const split = computeBillSplit({
          title: url.searchParams.get("title") || "Bill Split",
          fiatCurrency: url.searchParams.get("cur") || "USD",
          totalFiat: Number(url.searchParams.get("total") || 100),
          tipPct: Number(url.searchParams.get("tip") || 0),
          peopleCount: Number(url.searchParams.get("people") || 4),
          tokenSymbol: url.searchParams.get("token") || "SOL",
          recipient: url.searchParams.get("to") || SAMPLE_PAYER,
          prices: rates.prices,
          origin,
        });

        if (request.method === "GET") {
          return json(
            {
              type: "action",
              icon: `${origin}/icon.svg`,
              title: `SolSplit: ${split.title} (${split.split.perPersonToken} ${split.token.symbol})`,
              description: `Your share is ${split.currency.symbol}${split.split.perPersonFiat.toLocaleString("en-US")} ${split.currency.code} (${split.split.perPersonToken} ${split.token.symbol}). Live prices provided by CoinGecko. Saves ~$${split.savings.groupSavingsUsd.toFixed(2)} vs traditional bank/card FX fees!`,
              label: `Pay ${split.split.perPersonToken} ${split.token.symbol}`,
              links: {
                actions: [
                  {
                    label: `Pay Share (${split.split.perPersonToken} ${split.token.symbol})`,
                    href: split.payment.blinkActionUrl,
                  },
                ],
              },
            },
            200,
            ACTIONS_HEADERS
          );
        }

        if (request.method === "POST") {
          const body = await request.json().catch(() => ({}));
          const account = String(body?.account || "").trim();
          if (!isValidSolanaAddress(account)) {
            return json({ message: "Missing or invalid Solana payer account" }, 400, ACTIONS_HEADERS);
          }
          const lamports =
            split.token.symbol === "SOL"
              ? Math.max(1000, Math.round(split.split.perPersonToken * 1e9))
              : 0;
          const memoText = `SOLSPLIT_V1|bill=${split.title.slice(0, 32)}|share=${split.split.perPersonFiat}_${split.currency.code}|tok=${split.split.perPersonToken}_${split.token.symbol}|src=CoinGecko`;
          const built = await buildLiveSplitBlinkTx({
            payerBase58: account,
            recipientBase58: split.payment.recipient,
            lamports,
            memoText,
            simulate: false,
            env,
          });
          return json(
            {
              transaction: built.transactionBase64,
              message: `Settle your share (${split.split.perPersonToken} ${split.token.symbol}) for "${split.title}" on Solana.`,
            },
            200,
            ACTIONS_HEADERS
          );
        }
      }

      if (path === "/api/actions/simulate" && request.method === "GET") {
        const rates = await getLiveMultiCurrencyRates(env);
        const split = computeBillSplit({
          title: url.searchParams.get("title") || "Bill Split",
          fiatCurrency: url.searchParams.get("cur") || "VND",
          totalFiat: Number(url.searchParams.get("total") || 1200000),
          peopleCount: Number(url.searchParams.get("people") || 4),
          tokenSymbol: url.searchParams.get("token") || "USDC",
          recipient: url.searchParams.get("to") || SAMPLE_PAYER,
          prices: rates.prices,
          origin,
        });
        const memoText = `SOLSPLIT_V1|bill=${split.title.slice(0, 32)}|share=${split.split.perPersonFiat}_${split.currency.code}|tok=${split.split.perPersonToken}_${split.token.symbol}|src=CoinGecko`;
        const built = await buildLiveSplitBlinkTx({
          payerBase58: SAMPLE_PAYER,
          recipientBase58: split.payment.recipient,
          lamports: 0,
          memoText,
          simulate: true,
          env,
        });
        return json({
          ok: built.simulation?.err === null,
          splitSummary: split.split,
          solanaPayUri: split.payment.solanaPayUri,
          mainnetSimulation: built,
          attribution: COINGECKO_ATTRIBUTION,
        });
      }

      if (path.startsWith("/api/receipt/") && request.method === "GET") {
        const addr = decodeURIComponent(path.slice("/api/receipt/".length)).trim();
        return json(await checkRecentPayments(addr, env));
      }

      return json({ error: "Not found" }, 404);
    } catch (err) {
      return json({ error: String(err?.message || err) }, 500);
    }
  },
};
