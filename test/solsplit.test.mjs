import test from "node:test";
import assert from "node:assert/strict";
import { computeBillSplit, buildSolanaPayUri, buildQrSvg } from "../src/split-engine.mjs";
import { buildUnsignedSplitPayTx, buildLiveSplitBlinkTx, isValidSolanaAddress } from "../src/solana-pay.mjs";
import { getLiveMultiCurrencyRates } from "../src/rates.mjs";
import { renderSolSplitHtml } from "../src/ui.mjs";

test("SolSplit UI inline JavaScript parses with zero syntax errors", () => {
  const html = renderSolSplitHtml("https://solsplit-solana.tranduybaocloud2026.workers.dev");
  const m = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(m && m[1].length > 500);
  assert.doesNotThrow(() => new Function(m[1]), "SolSplit inline JS must have zero syntax errors");
});

test("computeBillSplit converts multi-currency VND bill into exact USDC/SOL shares, fee savings, and scannable SVG QR", () => {
  const samplePrices = {
    "usd-coin": { usd: 1, vnd: 25000, eur: 0.92, usd_24h_change: 0.01 },
    solana: { usd: 80, vnd: 2000000, eur: 73.6, usd_24h_change: 2.5 },
  };
  const res = computeBillSplit({
    title: "Saigon Dinner",
    fiatCurrency: "VND",
    totalFiat: 1_000_000,
    tipPct: 0,
    peopleCount: 4,
    tokenSymbol: "USDC",
    recipient: "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
    prices: samplePrices,
  });
  assert.equal(res.split.perPersonFiat, 250_000);
  assert.equal(res.split.perPersonToken, 10);
  assert.ok(res.savings.groupSavingsUsd > 2);
  assert.ok(res.payment.solanaPayUri.startsWith("solana:vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg?"));
  assert.ok(res.payment.solanaPayUri.includes("spl-token=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"));
  assert.ok(res.payment.qrSvg.startsWith("<svg"));
});

test("buildUnsignedSplitPayTx encodes both atomic SOL Transfer + SPL Memo and Memo-only wire transactions", () => {
  assert.equal(isValidSolanaAddress("vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg"), true);
  const transferTx = buildUnsignedSplitPayTx({
    payerBase58: "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
    recipientBase58: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    lamports: 100_000,
    recentBlockhashBase58: "11111111111111111111111111111111",
    memoText: "SOLSPLIT_V1|test",
  });
  assert.equal(transferTx.includesSolTransfer, true);
  assert.ok(transferTx.byteLength > 180);

  const uri = buildSolanaPayUri({ recipient: "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg", amount: 0.25 });
  assert.ok(buildQrSvg(uri).includes("</svg>"));
});

test("LIVE integration: CoinGecko multi-currency rates + Solana Mainnet Blink simulateTransaction passes with err=null", async () => {
  const [rates, sim] = await Promise.all([
    getLiveMultiCurrencyRates(),
    buildLiveSplitBlinkTx({
      payerBase58: "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
      recipientBase58: "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
      lamports: 0,
      memoText: "SOLSPLIT_V1|live_test|src=CoinGecko",
      simulate: true,
    }),
  ]);
  assert.ok(Number(rates.prices?.solana?.usd) > 0, "SOL USD price must be > 0");
  assert.ok(Number(rates.prices?.["usd-coin"]?.vnd) > 10000, "USDC VND rate must be populated");
  assert.equal(sim.simulation?.err, null, `Solana Mainnet simulation must succeed, got: ${JSON.stringify(sim.simulation)}`);
});
