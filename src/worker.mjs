/**
 * SolSplit v6.1 — Cloudflare Worker Entrypoint.
 * Fail-closed CoinGecko multi-currency FX, exact BigInt atomic-unit group splits,
 * real SPL Token TransferChecked + Solana Pay reference Blinks v2.1.3,
 * and finalized duplicate-proof group settlement tracking (/api/verify-group).
 */

import {
  COINGECKO_ATTRIBUTION,
  OWNERSHIP_DISCLOSURE,
  SUPPORTED_CURRENCIES,
  SUPPORTED_TOKENS,
  UpstreamError,
  getLiveMultiCurrencyRates,
  fetchCustomSolanaTokenRate,
  getToken7dFxHistory,
  parseObservedNumber,
} from "./rates.mjs";
import { buildQrSvg, computeBillSplit, formatAtomicUnits, parsePositiveAtomicBigInt, simplifyGroupDebts } from "./split-engine.mjs";
import {
  SOLANA_MAINNET_CAIP2,
  buildLiveSplitBlinkTx,
  checkRecentPayments,
  fetchTokenAccountRentLamports,
  isValidSolanaAddress,
  parseLegacyTransaction,
  verifyGroupSettlement,
  verifySplMintOnChain,
} from "./solana-pay.mjs";
import { renderSolSplitHtml } from "./ui.mjs";

export const SERVICE_VERSION = "6.1.0";

const ACTIONS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "X-Action-Version": "2.1.3",
  "X-Blockchain-Ids": SOLANA_MAINNET_CAIP2,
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

function errorRes(err, extra = {}) {
  const status = err instanceof UpstreamError && Number.isInteger(err.status) ? err.status : 500;
  const headers = { ...extra };
  const hasRetryAfter = Number.isInteger(err?.retryAfter) && err.retryAfter >= 0;
  if (hasRetryAfter) headers["Retry-After"] = String(err.retryAfter);
  return json(
    {
      error: String(err?.message || err),
      code: err?.code || "INTERNAL_ERROR",
      ...(hasRetryAfter ? { retryAfter: err.retryAfter } : {}),
    },
    status,
    headers
  );
}

// Distinct read-only Mainnet sample wallets strictly for `/api/actions/simulate` when caller omits `payer`
const SIM_SAMPLE_PAYER = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const SIM_SAMPLE_RECIPIENT = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const SAMPLE_PAYER_FUNDING_ERRORS = ["InvalidAccountData", "AccountNotFound", "InsufficientFunds"];

function requireSplitQueryParams(url) {
  const to = url.searchParams.get("to");
  const total = url.searchParams.get("total");
  const people = url.searchParams.get("people");
  const cur = url.searchParams.get("cur");
  const token = url.searchParams.get("token");

  if (!to || !isValidSolanaAddress(to)) {
    throw new UpstreamError("Missing or invalid Solana recipient wallet address (`to` parameter required).", {
      status: 400,
      code: "INVALID_RECIPIENT",
    });
  }
  if (total === null || total.trim() === "") {
    throw new UpstreamError("Missing required `total` bill amount.", { status: 400, code: "INVALID_TOTAL" });
  }
  if (people === null || people.trim() === "") {
    throw new UpstreamError("Missing required `people` count (1-50).", { status: 400, code: "INVALID_PEOPLE" });
  }
  if (!cur || !SUPPORTED_CURRENCIES[cur.trim().toUpperCase()]) {
    throw new UpstreamError(`Missing or unsupported currency \`cur\`. Supported: ${Object.keys(SUPPORTED_CURRENCIES).join(", ")}`, {
      status: 400,
      code: "INVALID_CURRENCY",
    });
  }
  const explicitMint = url.searchParams.get("customMint");
  const customMint = explicitMint || (token && !SUPPORTED_TOKENS[token.trim().toUpperCase()] && isValidSolanaAddress(token.trim()) ? token.trim() : null);
  if ((!token || !SUPPORTED_TOKENS[token.trim().toUpperCase()]) && !customMint) {
    throw new UpstreamError(`Missing or unsupported \`token\`. Supported: ${Object.keys(SUPPORTED_TOKENS).join(", ")}`, {
      status: 400,
      code: "INVALID_TOKEN",
    });
  }

  const lockFields = ["baseMemberAtomic", "rem", "totalAtomic", "priceInFiat"];
  const locked = lockFields.some((key) => url.searchParams.has(key))
    ? Object.fromEntries(lockFields.map((key) => [key, url.searchParams.get(key)]))
    : null;
  return {
    billId: url.searchParams.get("billId"),
    locked,
    title: url.searchParams.get("title") || "Bill Split",
    fiatCurrency: cur.trim().toUpperCase(),
    totalFiat: total,
    tipPct: url.searchParams.get("tip") ?? "0",
    peopleCount: people,
    tokenSymbol: customMint ? "CUSTOM" : token.trim().toUpperCase(),
    customMint,
    recipient: to.trim(),
  };
}

async function resolveSplitPrices(params, env) {
  if (!params.customMint) return { rates: await getLiveMultiCurrencyRates(env), customToken: null };
  const [mint, quote, rates] = await Promise.all([
    verifySplMintOnChain(params.customMint, env),
    fetchCustomSolanaTokenRate(params.customMint, env),
    getLiveMultiCurrencyRates(env),
  ]);
  const customToken = { ...mint, symbol: quote.symbol, name: quote.name, isStable: false, coingeckoId: "custom-solana-token", beginnerTip: "Live rate from CoinGecko." };
  const row = { usd: quote.priceUsd, usd_24h_change: quote.change24hPct };
  for (const [code, value] of Object.entries(quote.rates)) row[code.toLowerCase()] = value;
  return { rates, customToken, prices: { ...rates.prices, [customToken.coingeckoId]: row } };
}

function resolveMemberSelection(url, split) {
  const rawMember = url.searchParams.get("member");
  let member = split.members[0];
  if (rawMember !== null && rawMember !== "") {
    const idx = parseObservedNumber(rawMember);
    if (idx === null || !Number.isInteger(idx) || idx < 1 || idx > split.members.length) {
      throw new UpstreamError(`Invalid member index: expected integer in [1, ${split.members.length}]`, {
        status: 400,
        code: "INVALID_MEMBER",
      });
    }
    member = split.members[idx - 1];
  }

  const rawRef = url.searchParams.get("reference");
  if (rawRef !== null && rawRef !== "") {
    if (!isValidSolanaAddress(rawRef)) {
      throw new UpstreamError("Invalid Solana Pay `reference` public key", { status: 400, code: "INVALID_REFERENCE" });
    }
  }
  const reference = rawRef?.trim() || member.reference;

  const rawAtomic = url.searchParams.get("amountAtomic");
  const amountAtomicBig = rawAtomic !== null && rawAtomic !== ""
    ? parsePositiveAtomicBigInt(rawAtomic, "amountAtomic")
    : BigInt(member.amountAtomic);

  return {
    member,
    reference,
    amountAtomicBig,
    amountAtomicStr: amountAtomicBig.toString(),
    amountTokenStr: formatAtomicUnits(amountAtomicBig, split.token.decimals),
  };
}

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    const origin = url.origin;
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: ACTIONS_HEADERS });
    }

    try {
      if (path === "/" && request.method === "GET") {
        return new Response(renderSolSplitHtml(origin), {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
        });
      }

      if (path === "/health" && request.method === "GET") {
        return json({
          ok: true,
          service: "solsplit-solana",
          version: SERVICE_VERSION,
          failClosed: true,
          buildCommit: env.BUILD_COMMIT || "dev",
          solanaNetwork: "mainnet-beta",
          caip2: SOLANA_MAINNET_CAIP2,
          rpcProvider: env.HELIUS_MAINNET_RPC ? "helius-mainnet" : "public-mainnet-rpc",
          currencies: Object.keys(SUPPORTED_CURRENCIES),
          tokens: Object.keys(SUPPORTED_TOKENS),
          features: [
            "fail-closed-coingecko-fx",
            "bigint-atomic-unit-conservation",
            "per-member-solana-pay-reference",
            "real-spl-transfer-checked-blinks",
            "finalized-duplicate-proof-group-verifier",
            "group-debt-simplifier",
          ],
          ownershipDisclosure: OWNERSHIP_DISCLOSURE,
          attribution: COINGECKO_ATTRIBUTION,
          ts: new Date().toISOString(),
        });
      }

      if (path === "/api/fx-history" && request.method === "GET") {
        const tokCode = String(url.searchParams.get("token") || "SOL").trim().toUpperCase();
        const coinId = SUPPORTED_TOKENS[tokCode]?.coingeckoId || String(url.searchParams.get("coin") || "");
        const vs = String(url.searchParams.get("cur") || "USD").trim().toLowerCase();
        return json(await getToken7dFxHistory(coinId, vs, env));
      }

      if (path === "/api/simplify-group" && request.method === "POST") {
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          return json({ error: "Expected JSON body with `entries` and `currency`." }, 400);
        }
        const res = simplifyGroupDebts(body.entries, body.currency || "USD");
        if (res.error) return json(res, 400);
        return json({ ...res, attribution: COINGECKO_ATTRIBUTION });
      }

      if (path === "/api/verify-group" && request.method === "POST") {
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== "object" || Array.isArray(body)) {
          return json({ error: "Expected JSON body with `recipient`, `members`, and optional `mint`." }, 400);
        }
        const tokCode = body.tokenSymbol ? String(body.tokenSymbol).trim().toUpperCase() : null;
        const tokMeta = tokCode ? SUPPORTED_TOKENS[tokCode] : null;
        if (tokCode && !tokMeta) {
          return json({ error: `Unsupported tokenSymbol '${tokCode}'` }, 400);
        }
        const mint = body.mint !== undefined ? (body.mint || null) : (tokMeta ? tokMeta.mint : null);
        const decimals = body.decimals !== undefined ? Number(body.decimals) : (tokMeta ? tokMeta.decimals : 6);
        const result = await verifyGroupSettlement({
          billId: body.billId || "bill",
          recipient: body.recipient,
          mint,
          decimals,
          members: body.members,
          env,
        });
        return json({ ...result, attribution: COINGECKO_ATTRIBUTION });
      }

      if (path === "/actions.json") {
        return json(
          { rules: [{ pathPattern: "/api/actions/pay", apiPath: "/api/actions/pay" }] },
          200,
          ACTIONS_HEADERS
        );
      }

      if (path === "/favicon.ico" && request.method === "GET") {
        return new Response(null, { status: 204 });
      }

      if (path === "/icon.svg") {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#14f195"/><stop offset="55%" stop-color="#8dc63f"/><stop offset="100%" stop-color="#9945ff"/></linearGradient></defs><rect width="256" height="256" rx="48" fill="#0b1120"/><rect x="14" y="14" width="228" height="228" rx="38" fill="none" stroke="url(#g)" stroke-width="10"/><text x="128" y="146" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-weight="900" font-size="88" fill="url(#g)">S÷</text><text x="128" y="206" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-weight="700" font-size="22" fill="#e2e8f0">SOLSPLIT PAY</text></svg>`;
        return new Response(svg, { headers: { "Content-Type": "image/svg+xml", ...ACTIONS_HEADERS } });
      }

      if (path === "/api/rates" && request.method === "GET") {
        return json(await getLiveMultiCurrencyRates(env));
      }

      if (path === "/api/token-rate" && request.method === "GET") {
        const mintAddress = url.searchParams.get("mint") || "";
        const [mint, quote] = await Promise.all([
          verifySplMintOnChain(mintAddress, env),
          fetchCustomSolanaTokenRate(mintAddress, env),
        ]);
        return json({ ...mint, symbol: quote.symbol, name: quote.name, priceUsd: quote.priceUsd, rates: quote.rates,
          change24hPct: quote.change24hPct, source: quote.source, checkedAt: quote.checkedAt,
          attribution: COINGECKO_ATTRIBUTION, ownershipDisclosure: OWNERSHIP_DISCLOSURE });
      }

      if (path === "/api/qr" && request.method === "GET") {
        const uri = url.searchParams.get("uri") || "";
        const match = /^solana:([1-9A-HJ-NP-Za-km-z]{32,44})\?/.exec(uri);
        if (uri.length > 2_000 || !match || !isValidSolanaAddress(match[1])) {
          return json({ error: "Expected a valid Solana Pay URI." }, 400);
        }
        return new Response(buildQrSvg(uri), {
          headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "private, max-age=3600" },
        });
      }

      if (path === "/api/split" && request.method === "GET") {
        const params = requireSplitQueryParams(url);
        const pricing = await resolveSplitPrices(params, env);
        const result = await computeBillSplit({
          ...params,
          customToken: pricing.customToken,
          prices: pricing.prices || pricing.rates.prices,
          ataCreationRentLamports: (pricing.customToken?.mint || SUPPORTED_TOKENS[params.tokenSymbol]?.mint)
            ? await fetchTokenAccountRentLamports(env).catch(() => null)
            : null,
          origin,
          includeQr: url.searchParams.get("qr") !== "lazy",
        });
        return json({ ...result, rateSource: pricing.customToken ? "coingecko-onchain+" + pricing.rates.source : pricing.rates.source });
      }

      if (path === "/api/actions/pay") {
        const params = requireSplitQueryParams(url);
        const pricing = await resolveSplitPrices(params, env);
        const split = await computeBillSplit({
          ...params,
          customToken: pricing.customToken,
          prices: pricing.prices || pricing.rates.prices,
          ataCreationRentLamports: request.method === "GET" && (pricing.customToken?.mint || SUPPORTED_TOKENS[params.tokenSymbol]?.mint)
            ? await fetchTokenAccountRentLamports(env).catch(() => null)
            : null,
          origin,
          includeQr: false,
        });
        const sel = resolveMemberSelection(url, split);

        if (request.method === "GET") {
          const perPersonSave = split.savings.perPersonSavingsUsd.toFixed(2);
          const groupSave = split.savings.groupSavingsUsd.toFixed(2);
          const href = new URL(sel.member.blinkActionUrl);
          href.searchParams.set("amountAtomic", sel.amountAtomicStr);
          href.searchParams.set("reference", sel.reference);
          const rent = split.savings.ataCreationRentSol > 0
            ? ` One-time refundable token account rent if the recipient needs an account: ${split.savings.ataCreationRentSol} SOL (~$${split.savings.ataCreationRentUsd.toFixed(5)}).`
            : split.token.mint ? " Refundable token account rent is queried on-chain at signing time." : "";
          return json(
            {
              type: "action",
              icon: `${origin}/icon.svg`,
              title: `SolSplit: ${split.title} — ${sel.member.label} (${sel.amountTokenStr} ${split.token.symbol})`,
              description: `Your share (${sel.member.label} of ${split.split.peopleCount}) is ${split.currency.symbol}${sel.member.fiatAmount.toLocaleString("en-US")} ${split.currency.code} = ${sel.amountTokenStr} ${split.token.symbol} (exact ${sel.amountAtomicStr} atomic units). Saves ~$${perPersonSave} on your share (~$${groupSave} across all ${split.split.peopleCount} friends) vs bank/card FX markups before any token account rent.${rent} Builds an unsigned Solana Mainnet ${split.token.mint ? "SPL Token TransferChecked" : "SOL Transfer"} transaction with your unique payment reference. ${OWNERSHIP_DISCLOSURE} Data provided by CoinGecko.`,
              label: `Pay ${sel.amountTokenStr} ${split.token.symbol}`,
              links: {
                actions: [
                  {
                    type: "transaction",
                    label: `Pay ${sel.member.label} (${sel.amountTokenStr} ${split.token.symbol})`,
                    href: href.toString(),
                  },
                ],
              },
            },
            200,
            ACTIONS_HEADERS
          );
        }

        if (request.method === "POST") {
          const body = await request.json().catch(() => null);
          if (!body || typeof body !== "object" || Array.isArray(body)) {
            return json({ message: "Expected JSON body with Solana payer 'account'" }, 400, ACTIONS_HEADERS);
          }
          const account = String(body.account || "").trim();
          if (!isValidSolanaAddress(account)) {
            return json({ message: "Missing or invalid Solana payer 'account'" }, 400, ACTIONS_HEADERS);
          }
          const memoText = `SOLSPLIT_V2|bill=${split.billId}|m=${sel.member.memberIndex}/${split.split.peopleCount}|tok=${split.token.symbol}|amt=${sel.amountAtomicStr}|ref=${sel.reference.slice(0, 12)}`;
          const built = await buildLiveSplitBlinkTx({
            payerBase58: account,
            recipientBase58: split.payment.recipient,
            mintBase58: split.token.mint,
            decimals: split.token.decimals,
            amountAtomic: sel.amountAtomicBig,
            referenceBase58: sel.reference,
            memoText,
            simulate: false,
            env,
          });
          return json(
            {
              transaction: built.transactionBase64,
              transferType: built.transferType,
              mint: built.mint,
              amountAtomic: built.amountAtomic,
              reference: built.reference,
              destinationAta: built.destinationAta,
              includesCreateRecipientAta: built.includesCreateRecipientAta,
              ataCreationRentLamports: built.ataCreationRentLamports,
              ataCreationRentSol: built.ataCreationRentSol,
              ataCreationRentUsd: Number((built.ataCreationRentSol * pricing.rates.prices.solana.usd).toFixed(5)),
              message: `Unsigned Solana Mainnet ${built.transferType === "SPL_TOKEN_TRANSFER_CHECKED" ? "SPL Token TransferChecked" : "SOL Transfer"} transaction built for ${sel.amountTokenStr} ${split.token.symbol} (${sel.member.label} · "${split.title}"). Sign and submit in your wallet to settle on-chain.`,
            },
            200,
            ACTIONS_HEADERS
          );
        }
      }

      if (path === "/api/actions/simulate" && request.method === "GET") {
        const params = requireSplitQueryParams(url);
        const payerParam = url.searchParams.get("payer");
        const usingSamplePayer = payerParam === null;
        const payer = (payerParam ?? (params.recipient === SIM_SAMPLE_PAYER ? SIM_SAMPLE_RECIPIENT : SIM_SAMPLE_PAYER)).trim();
        if (!isValidSolanaAddress(payer)) {
          throw new UpstreamError("Invalid Solana `payer` address", { status: 400, code: "INVALID_ADDRESS" });
        }
        const rates = await getLiveMultiCurrencyRates(env);
        const split = await computeBillSplit({
          ...params,
          prices: rates.prices,
          origin,
          includeQr: false,
        });
        const sel = resolveMemberSelection(url, split);
        const memoText = `SOLSPLIT_V2|bill=${split.billId}|m=${sel.member.memberIndex}/${split.split.peopleCount}|tok=${split.token.symbol}|amt=${sel.amountAtomicStr}|ref=${sel.reference.slice(0, 12)}`;
        const built = await buildLiveSplitBlinkTx({
          payerBase58: payer,
          recipientBase58: split.payment.recipient,
          mintBase58: split.token.mint,
          decimals: split.token.decimals,
          amountAtomic: sel.amountAtomicBig,
          referenceBase58: sel.reference,
          memoText,
          simulate: true,
          env,
        });
        const decoded = parseLegacyTransaction(built.transactionBase64);
        const wireVerified = true;
        const simulationError = built.simulation?.err;
        const ok = simulationError === null;
        const instructionError = simulationError?.InstructionError;
        const errorKind = Array.isArray(instructionError) ? instructionError[1] : simulationError;
        const samplePayerUnfunded = wireVerified && usingSamplePayer && !ok && SAMPLE_PAYER_FUNDING_ERRORS.includes(errorKind);
        let simulationStatus = "SIMULATION_FAILED";
        if (ok) simulationStatus = "SIMULATION_PASS";
        else if (samplePayerUnfunded) simulationStatus = "WIRE_VERIFIED_SAMPLE_PAYER_UNFUNDED";
        const fundingRequirement = built.mint ? "a funded token account (ATA) and enough SOL for fees" : "enough SOL for the payment and fees";
        return json({
          ok,
          wireVerified,
          usingSamplePayer,
          simulationStatus,
          ...(samplePayerUnfunded && {
            simulationNote: `Transaction wire format verified using a Mainnet blockhash (${built.transferType}). This error can occur when the read-only sample payer lacks ${fundingRequirement}. Pass ?payer=<WALLET> with a funded wallet to simulate its balance.`,
          }),
          billId: split.billId,
          member: sel.member.memberIndex,
          reference: sel.reference,
          transferType: built.transferType,
          ataCreationRentLamports: built.ataCreationRentLamports,
          ataCreationRentSol: built.ataCreationRentSol,
          decodedInstructions: decoded.instructions.map((ix) => ({
            programId: ix.programId,
            accountsCount: ix.accounts.length,
            opcode: ix.data[0] ?? null,
          })),
          splitSummary: split.split,
          solanaPayUri: sel.member.solanaPayUri,
          mainnetSimulation: built,
          ownershipDisclosure: OWNERSHIP_DISCLOSURE,
          attribution: COINGECKO_ATTRIBUTION,
        });
      }

      if (path.startsWith("/api/receipt/") && request.method === "GET") {
        const addr = decodeURIComponent(path.slice("/api/receipt/".length)).trim();
        return json(await checkRecentPayments(addr, env));
      }

      return json(
        {
          error: "Not found",
          endpoints: [
            "/",
            "/health",
            "/actions.json",
            "/api/rates",
            "/api/fx-history",
            "/api/split",
            "/api/simplify-group",
            "/api/verify-group",
            "/api/actions/pay",
            "/api/actions/simulate",
            "/api/receipt/:address",
          ],
        },
        404
      );
    } catch (err) {
      return errorRes(err, path.startsWith("/api/actions/pay") ? ACTIONS_HEADERS : {});
    }
  },
};
