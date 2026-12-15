import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { promisify } from "node:util";
import {
  OWNERSHIP_DISCLOSURE,
  SUPPORTED_CURRENCIES,
  SUPPORTED_TOKENS,
  clearRatesState,
  fetchCoinGeckoJson,
  fetchCustomSolanaTokenRate,
  getLiveMultiCurrencyRates,
  getToken7dFxHistory,
  parseRetryAfterSeconds,
} from "../src/rates.mjs";
import {
  buildQrSvg,
  buildSolanaPayUri,
  computeBillSplit,
  deriveMemberReference,
  formatAtomicUnits,
  simplifyGroupDebts,
} from "../src/split-engine.mjs";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  SOLANA_MAINNET_CAIP2,
  SOLANA_MAINNET_GENESIS_HASH,
  SOLANA_PRIMARY_RPC,
  SOLANA_FALLBACK_RPC,
  SPL_MEMO_PROGRAM_V2,
  SPL_TOKEN_PROGRAM_ID,
  SPL_TOKEN_2022_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  buildSystemTransferIx,
  buildUnsignedSplitPayTx,
  buildSplTransferCheckedIx,
  clearSolanaPayRpcState,
  computeObservedRecipientCredit,
  deriveAssociatedTokenAddress,
  encodeBase58,
  fetchTokenAccountRentLamports,
  isValidSolanaAddress,
  parseLegacyTransaction,
  reconcileFinalizedTransactions,
  rpcCall,
  verifyGroupSettlement,
  verifySplMintOnChain,
} from "../src/solana-pay.mjs";
import { renderSolSplitHtml } from "../src/ui.mjs";
import worker from "../src/worker.mjs";

const RECIPIENT = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const PAYER = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
const SAMPLE_PRICES = {
  "usd-coin": { usd: 1, vnd: 25000, eur: 0.92, gbp: 0.79, jpy: 150, sgd: 1.34, usd_24h_change: 0.01 },
  tether: { usd: 1, vnd: 25000, eur: 0.92, gbp: 0.79, jpy: 150, sgd: 1.34, usd_24h_change: 0 },
  solana: { usd: 100, vnd: 2500000, eur: 92, gbp: 79, jpy: 15000, sgd: 134, usd_24h_change: 2.5 },
  "jupiter-exchange-solana": { usd: 0.5, vnd: 12500, eur: 0.46, gbp: 0.395, jpy: 75, sgd: 0.67, usd_24h_change: 1.2 },
  bonk: { usd: 0.00002, vnd: 0.5, eur: 0.0000184, gbp: 0.0000158, jpy: 0.003, sgd: 0.0000268, usd_24h_change: -1.1 },
  "pyth-network": { usd: 0.25, vnd: 6250, eur: 0.23, gbp: 0.1975, jpy: 37.5, sgd: 0.335, usd_24h_change: 0.8 },
};

test("1. UI inline JS compiles cleanly and displays CoinGecko attribution + KIT.md ownership disclosure", () => {
  const html = renderSolSplitHtml("https://solsplit-solana.tranduybaocloud2026.workers.dev");
  assert.ok(html.includes(OWNERSHIP_DISCLOSURE));
  assert.ok(html.includes("Data provided by CoinGecko"));
  assert.ok(html.includes("Paid 0/0"));
  const m = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(m && m[1].length > 500);
  assert.doesNotThrow(() => new Function(m[1]), "SolSplit inline JS must compile with zero syntax errors");
});

test("2. computeBillSplit enforces exact BigInt atomic conservation, unique member references, honest per-person savings, and rejects invalid inputs", async () => {
  // 10 USD / 3 people in USDC (6 decimals) -> 10_000_000 atomic -> 3_333_334 + 3_333_333 + 3_333_333 === 10_000_000!
  const split3 = await computeBillSplit({
    billId: "dinner-001",
    title: "Tokyo Ramen",
    fiatCurrency: "USD",
    totalFiat: 10,
    tipPct: 0,
    peopleCount: 3,
    tokenSymbol: "USDC",
    recipient: RECIPIENT,
    prices: SAMPLE_PRICES,
  });

  assert.equal(split3.split.totalAtomic, "10000000");
  assert.equal(split3.split.remainderAtomicUnits, 1);
  assert.equal(split3.members.length, 3);
  assert.equal(split3.members[0].amountAtomic, "3333334");
  assert.equal(split3.members[1].amountAtomic, "3333333");
  assert.equal(split3.members[2].amountAtomic, "3333333");
  const sumAtomic = split3.members.reduce((acc, m) => acc + BigInt(m.amountAtomic), 0n);
  assert.equal(sumAtomic, BigInt(split3.split.totalAtomic), "BigInt sum of all member shares MUST equal totalAtomic exactly");

  // Unique 32-byte Solana Pay reference pubkeys per member
  const refs = new Set(split3.members.map((m) => m.reference));
  assert.equal(refs.size, 3);
  for (const r of refs) assert.equal(isValidSolanaAddress(r), true);
  assert.ok(split3.members[0].solanaPayUri.includes(`reference=${split3.members[0].reference}`));
  assert.ok(split3.members[0].solanaPayUri.includes(`spl-token=${USDC_MINT}`));
  assert.ok(split3.members[0].qrSvg.startsWith("<svg"));

  // Per-person vs group FX savings math on $100 / 4 ($25/person)
  const split4 = await computeBillSplit({
    title: "Saigon Dinner",
    fiatCurrency: "USD",
    totalFiat: 100,
    tipPct: 0,
    peopleCount: 4,
    tokenSymbol: "USDC",
    recipient: RECIPIENT,
    prices: SAMPLE_PRICES,
  });
  assert.equal(split4.savings.perPersonUsd, 25);
  assert.equal(split4.savings.traditionalFeeUsdPerPerson, 1.35); // 25 * 0.042 + 0.30
  assert.equal(split4.savings.perPersonSavingsUsd, 1.35);
  assert.equal(split4.savings.groupSavingsUsd, 5.4);
  assert.ok(split4.savings.perPersonSavingsUsd < split4.savings.groupSavingsUsd);

  // Strict input rejections (ZERO silent fallback to SAMPLE_PAYER or default bill!)
  await assert.rejects(
    computeBillSplit({ fiatCurrency: "USD", totalFiat: 100, peopleCount: 4, tokenSymbol: "USDC", recipient: "not-a-wallet", prices: SAMPLE_PRICES }),
    { status: 400, code: "INVALID_RECIPIENT" }
  );
  await assert.rejects(
    computeBillSplit({ fiatCurrency: "USD", totalFiat: -5, peopleCount: 4, tokenSymbol: "USDC", recipient: RECIPIENT, prices: SAMPLE_PRICES }),
    { status: 400, code: "INVALID_TOTAL" }
  );
  await assert.rejects(
    computeBillSplit({ fiatCurrency: "XYZ", totalFiat: 100, peopleCount: 4, tokenSymbol: "USDC", recipient: RECIPIENT, prices: SAMPLE_PRICES }),
    { status: 400, code: "INVALID_CURRENCY" }
  );
  await assert.rejects(
    computeBillSplit({ fiatCurrency: "USD", totalFiat: 100, peopleCount: 4, tokenSymbol: "USDC", recipient: RECIPIENT, prices: {} }),
    { status: 503, code: "COINGECKO_RATES_UNAVAILABLE" }
  );
});

test("3. Pure-JS Ed25519 ATA derivation & real SPL Token TransferChecked (+ CreateAtaIdempotent + reference) wire encoding", async () => {
  // Known canonical ATA for RECIPIENT + USDC_MINT
  const ata1 = await deriveAssociatedTokenAddress(RECIPIENT, USDC_MINT, SPL_TOKEN_PROGRAM_ID);
  const ata2 = await deriveAssociatedTokenAddress(RECIPIENT, USDC_MINT, SPL_TOKEN_PROGRAM_ID);
  assert.equal(ata1, ata2);
  assert.equal(isValidSolanaAddress(ata1), true);
  assert.notEqual(ata1, RECIPIENT);

  const ref = await deriveMemberReference("bill-test-1", 1);

  // SPL Token TransferChecked + CreateAssociatedTokenAccountIdempotent + SPL Memo v2
  const splTx = await buildUnsignedSplitPayTx({
    payerBase58: PAYER,
    recipientBase58: RECIPIENT,
    mintBase58: USDC_MINT,
    decimals: 6,
    amountAtomic: 3333334n,
    tokenProgramBase58: SPL_TOKEN_PROGRAM_ID,
    createRecipientAta: true,
    referenceBase58: ref,
    recentBlockhashBase58: SYSTEM_PROGRAM_ID,
    memoText: "SOLSPLIT_V2|bill=bill-test-1|m=1/3",
  });
  assert.equal(splTx.transferType, "SPL_TOKEN_TRANSFER_CHECKED");
  assert.equal(splTx.includesSplTransferChecked, true);
  assert.equal(splTx.includesCreateRecipientAta, true);
  assert.equal(splTx.instructionCount, 3);

  // Round-trip decode wire bytes and verify opcodes & accounts!
  const decoded = parseLegacyTransaction(splTx.transactionBase64);
  assert.equal(decoded.accountKeys[0], PAYER);
  assert.equal(decoded.instructions.length, 3);
  assert.equal(decoded.instructions[0].programId, ASSOCIATED_TOKEN_PROGRAM_ID);
  assert.equal(decoded.instructions[0].data[0], 1); // CreateIdempotent
  assert.equal(decoded.instructions[1].programId, SPL_TOKEN_PROGRAM_ID);
  assert.equal(decoded.instructions[1].data[0], 12); // TransferChecked opcode 12
  const decodedAmt = new DataView(decoded.instructions[1].data.buffer, decoded.instructions[1].data.byteOffset).getBigUint64(1, true);
  assert.equal(decodedAmt, 3333334n);
  assert.equal(decoded.instructions[1].data[9], 6); // decimals = 6
  assert.equal(decoded.instructions[1].accounts[4], ref); // reference key attached!
  assert.equal(decoded.instructions[2].programId, SPL_MEMO_PROGRAM_V2);

  // Native SOL Transfer + reference + SPL Memo v2
  const solTx = await buildUnsignedSplitPayTx({
    payerBase58: PAYER,
    recipientBase58: RECIPIENT,
    mintBase58: null,
    decimals: 9,
    amountAtomic: 250_000_000n,
    referenceBase58: ref,
    recentBlockhashBase58: SYSTEM_PROGRAM_ID,
    memoText: "SOLSPLIT_V2|sol-test",
  });
  const decodedSol = parseLegacyTransaction(solTx.transactionBase64);
  assert.equal(decodedSol.instructions[0].programId, SYSTEM_PROGRAM_ID);
  assert.equal(decodedSol.instructions[0].accounts[2], ref);
  assert.equal(decodedSol.instructions[1].programId, SPL_MEMO_PROGRAM_V2);

  // Self-payment rejected
  await assert.rejects(
    buildUnsignedSplitPayTx({
      payerBase58: RECIPIENT,
      recipientBase58: RECIPIENT,
      mintBase58: USDC_MINT,
      decimals: 6,
      amountAtomic: 1000n,
      recentBlockhashBase58: SYSTEM_PROGRAM_ID,
      memoText: "self",
    }),
    { status: 400, code: "SELF_PAYMENT_NOT_ALLOWED" }
  );

  assert.equal(formatAtomicUnits(3333334n, 6), "3.333334");
  assert.equal(formatAtomicUnits(10000000n, 6), "10");
  assert.ok(buildQrSvg(buildSolanaPayUri({ recipient: RECIPIENT, amount: "10", reference: ref })).includes("</svg>"));
});

test("4. reconcileFinalizedTransactions verifies 3-member SPL group, blocks duplicate signatures, wrong mint, wrong recipient, underpayment, and failed txs", async () => {
  const ref1 = await deriveMemberReference("trip-42", 1);
  const ref2 = await deriveMemberReference("trip-42", 2);
  const ref3 = await deriveMemberReference("trip-42", 3);

  const members = [
    { memberIndex: 1, label: "Alice", reference: ref1, expectedAtomic: "3333334" },
    { memberIndex: 2, label: "Bob", reference: ref2, expectedAtomic: "3333333" },
    { memberIndex: 3, label: "Carol", reference: ref3, expectedAtomic: "3333333" },
  ];

  const makeSplTx = ({ ref, owner, mint, preAmt, postAmt, err = null }) => {
    const tx = splReceipt({ reference: ref, owner, mint, preAmt, postAmt });
    tx.slot = 481500001;
    tx.blockTime = 1765756800;
    tx.meta.err = err;
    return tx;
  };

  const txs = new Map([
    ["sig1_valid", makeSplTx({ ref: ref1, owner: RECIPIENT, mint: USDC_MINT, preAmt: "1000000", postAmt: "4333334" })], // +3,333,334 exact!
    ["sig2_new_ata", makeSplTx({ ref: ref2, owner: RECIPIENT, mint: USDC_MINT, preAmt: null, postAmt: "3333333" })],   // Newly created ATA (no pre entry) +3,333,333 exact!
    ["sig3_wrong_mint", makeSplTx({ ref: ref3, owner: RECIPIENT, mint: USDT_MINT, preAmt: "0", postAmt: "3333333" })],
    ["sig3_underpaid", makeSplTx({ ref: ref3, owner: RECIPIENT, mint: USDC_MINT, preAmt: "0", postAmt: "3333332" })],
    ["sig3_failed", makeSplTx({ ref: ref3, owner: RECIPIENT, mint: USDC_MINT, preAmt: "0", postAmt: "3333333", err: { InstructionError: [0, "Custom"] } })],
    ["sig3_valid", makeSplTx({ ref: ref3, owner: RECIPIENT, mint: USDC_MINT, preAmt: "0", postAmt: "3333333" })],
  ]);

  // Case A: Member 2 tries to reuse sig1_valid (duplicate) -> REJECTED! Member 3 has wrong mint + underpaid + failed -> UNPAID!
  const partial = reconcileFinalizedTransactions({
    billId: "trip-42",
    recipient: RECIPIENT,
    mint: USDC_MINT,
    decimals: 6,
    members,
    transactionsBySignature: txs,
    candidateSignaturesByMember: new Map([
      [1, ["sig1_valid"]],
      [2, ["sig1_valid"]], // duplicate signature attack!
      [3, ["sig3_wrong_mint", "sig3_underpaid", "sig3_failed"]],
    ]),
  });
  assert.equal(partial.paidCount, 1);
  assert.equal(partial.progressLabel, "Paid 1/3");
  assert.equal(partial.allPaid, false);
  assert.equal(partial.members[1].status, "UNPAID");
  assert.match(partial.members[1].rejectedCandidates[0].reason, /Duplicate transaction signature/);
  assert.equal(partial.members[2].status, "UNPAID");
  assert.equal(partial.members[2].rejectedCandidates.length, 3);

  // Case B: All 3 unique finalized signatures reconcile 10,000,000 atomic units exactly!
  const complete = reconcileFinalizedTransactions({
    billId: "trip-42",
    recipient: RECIPIENT,
    mint: USDC_MINT,
    decimals: 6,
    members,
    transactionsBySignature: txs,
    candidateSignaturesByMember: new Map([
      [1, ["sig1_valid"]],
      [2, ["sig2_new_ata"]],
      [3, ["sig3_wrong_mint", "sig3_valid"]],
    ]),
  });
  assert.equal(complete.paidCount, 3);
  assert.equal(complete.progressLabel, "Paid 3/3");
  assert.equal(complete.allPaid, true);
  assert.equal(complete.paidAtomicTotal, "10000000");
  assert.equal(complete.remainingAtomicTotal, "0");
});

test("5. Fail-closed CoinGecko rates/chart (zero hardcoded fallbacks) + RFC 9110 cooldowns + Worker routes + debt simplifier", async (t) => {
  clearRatesState();
  clearSolanaPayRpcState();

  const debt = simplifyGroupDebts(
    [
      { name: "Alice", paidFiat: 120 },
      { name: "Bob", paidFiat: 45 },
      { name: "Carol", paidFiat: 0 },
      { name: "Dave", paidFiat: 15 },
    ],
    "USD"
  );
  assert.equal(debt.totalFiat, 180);
  assert.equal(debt.fairShareFiat, 45);
  assert.equal(debt.transfers.length, 2);

  let failCg = false;
  let destAtaExists = false;

  t.mock.method(globalThis, "fetch", async (url, init = {}) => {
    const u = String(url);
    if (u.includes("coingecko.com")) {
      if (failCg) return new Response("service unavailable", { status: 503, headers: { "Retry-After": "4" } });
      if (u.includes("/market_chart")) {
        return Response.json({ prices: [[1, 95], [2, 100], [3, 102]] });
      }
      return Response.json(SAMPLE_PRICES);
    }

    const rpcBody = JSON.parse(init.body || "{}");
    if (rpcBody.method === "getGenesisHash") {
      return Response.json({ jsonrpc: "2.0", id: 1, result: SOLANA_MAINNET_GENESIS_HASH });
    }
    if (rpcBody.method === "getAccountInfo") {
      const target = rpcBody.params[0];
      if (target === USDC_MINT) {
        return Response.json({
          jsonrpc: "2.0",
          id: 1,
          result: { value: { owner: SPL_TOKEN_PROGRAM_ID, data: { parsed: { type: "mint", info: { decimals: 6, isInitialized: true, supply: "1000000000" } } } } },
        });
      }
      return Response.json({ jsonrpc: "2.0", id: 1, result: { value: destAtaExists ? { owner: SPL_TOKEN_PROGRAM_ID } : null } });
    }
    if (rpcBody.method === "getMinimumBalanceForRentExemption") {
      assert.deepEqual(rpcBody.params, [165]);
      return Response.json(rpcResponse(rpcBody, 754475));
    }
    if (rpcBody.method === "getLatestBlockhash") {
      return Response.json({ jsonrpc: "2.0", id: 1, result: { value: { blockhash: SYSTEM_PROGRAM_ID, lastValidBlockHeight: 999 } } });
    }
    if (rpcBody.method === "simulateTransaction") {
      return Response.json({ jsonrpc: "2.0", id: 1, result: { value: { err: null, unitsConsumed: 5000, logs: ["Program log: OK"] } } });
    }
    throw new Error(`Unexpected URL: ${u} (${rpcBody.method})`);
  });

  const env = { COINGECKO_API_KEY: "pro-key", COINGECKO_API_TIER: "pro", HELIUS_MAINNET_RPC: "https://rpc.example.test", BUILD_COMMIT: "def5678" };
  const origin = "https://solsplit-solana.tranduybaocloud2026.workers.dev";
  const req = (path, method = "GET", body = undefined) =>
    worker.fetch(
      new Request(`${origin}${path}`, {
        method,
        ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      }),
      env
    );

  // /health & /actions.json
  const h = await (await req("/health")).json();
  assert.equal(h.version, "6.1.0");
  assert.equal(h.failClosed, true);
  assert.equal(h.buildCommit, "def5678");
  assert.equal(h.ownershipDisclosure, OWNERSHIP_DISCLOSURE);
  const act = await req("/actions.json");
  assert.equal(act.headers.get("X-Blockchain-Ids"), SOLANA_MAINNET_CAIP2);

  // Strict 400 when recipient missing or invalid (ZERO silent default!)
  assert.equal((await req("/api/split?cur=USD&total=100&people=4&token=USDC")).status, 400);
  assert.equal((await req("/api/split?cur=USD&total=100&people=4&token=USDC&to=bad")).status, 400);

  // Valid USDC split + Blink GET (honest per-person savings + LinkedAction.type = transaction) + Blink POST (real SPL TransferChecked!)
  const splitPath = `/api/split?title=Dinner&cur=USD&total=100&tip=0&people=4&token=USDC&to=${RECIPIENT}`;
  const splitRes = await (await req(splitPath)).json();
  assert.equal(splitRes.members.length, 4);
  assert.equal(splitRes.split.totalAtomic, "100000000");
  assert.equal(splitRes.savings.ataCreationRentSol, 0.000754475);

  const payUrl = new URL(splitRes.members[0].blinkActionUrl);
  const blinkGet = await (await req(payUrl.pathname + payUrl.search)).json();
  assert.equal(blinkGet.links.actions[0].type, "transaction");
  assert.match(blinkGet.description, /Saves ~\$1\.35 on your share/);
  assert.match(blinkGet.description, /~\$5\.40 across all 4 friends/);
  assert.match(blinkGet.description, /0\.000754475 SOL/);

  const blinkPostRes = await req(payUrl.pathname + payUrl.search, "POST", { account: PAYER });
  assert.equal(blinkPostRes.status, 200);
  const blinkPost = await blinkPostRes.json();
  assert.equal(blinkPost.transferType, "SPL_TOKEN_TRANSFER_CHECKED");
  assert.equal(blinkPost.includesCreateRecipientAta, true);
  assert.equal(blinkPost.ataCreationRentLamports, 754475);
  assert.equal(blinkPost.ataCreationRentSol, 0.000754475);
  assert.equal(blinkPost.ataCreationRentUsd, 0.07545);
  const decoded = parseLegacyTransaction(blinkPost.transaction);
  assert.equal(decoded.instructions.some((ix) => ix.programId === SPL_TOKEN_PROGRAM_ID && ix.data[0] === 12), true);
  const sim = await (await req("/api/actions/simulate" + payUrl.search + "&payer=" + PAYER)).json();
  assert.equal(sim.ok, true);
  assert.equal(sim.ataCreationRentLamports, 754475);
  assert.equal(sim.ataCreationRentSol, 0.000754475);
  destAtaExists = true;
  const existing = await (await req(payUrl.pathname + payUrl.search, "POST", { account: PAYER })).json();
  assert.equal(existing.includesCreateRecipientAta, false);
  assert.equal(existing.ataCreationRentLamports, 0);
  assert.equal(existing.ataCreationRentSol, 0);

  // Fail closed when CoinGecko is down (ZERO hardcoded fallback prices or synthetic flat charts!)
  clearRatesState();
  failCg = true;
  const rFail = await req("/api/rates");
  assert.equal(rFail.status, 503);
  const rChartFail = await req("/api/fx-history?token=SOL&cur=USD");
  assert.ok([429, 503].includes(rChartFail.status));
  await assert.rejects(getLiveMultiCurrencyRates(env), { code: "COINGECKO_RATE_LIMITED" });
  await assert.rejects(getToken7dFxHistory("solana", "usd", env), { code: "COINGECKO_RATE_LIMITED" });
});

const invalidAccountData = { InstructionError: [0, "InvalidAccountData"] };

for (const { name, payer, err, status } of [
  { name: "sample payer with InvalidAccountData", err: invalidAccountData, status: "WIRE_VERIFIED_SAMPLE_PAYER_UNFUNDED" },
  { name: "sample payer with AccountNotFound", err: "AccountNotFound", status: "WIRE_VERIFIED_SAMPLE_PAYER_UNFUNDED" },
  { name: "sample payer with InsufficientFunds", err: { InstructionError: [0, "InsufficientFunds"] }, status: "WIRE_VERIFIED_SAMPLE_PAYER_UNFUNDED" },
  { name: "sample payer with a non-array InstructionError", err: { InstructionError: { "1": "InvalidAccountData" } }, status: "SIMULATION_FAILED" },
  { name: "sample payer with an unrelated error", err: "BlockhashNotFound", status: "SIMULATION_FAILED" },
  { name: "explicit payer with InvalidAccountData", payer: PAYER, err: invalidAccountData, status: "SIMULATION_FAILED" },
  { name: "passing simulation", err: null, status: "SIMULATION_PASS" },
]) {
  test(`GET /api/actions/simulate reports ${name} without masking RPC results`, async (t) => {
    clearRatesState();
    clearSolanaPayRpcState();
    const { mint, decimals } = SUPPORTED_TOKENS.BONK;
    let simulatedPayer;
    t.mock.method(globalThis, "fetch", async (url, init) => {
      if (String(url).includes("coingecko.com")) return Response.json(SAMPLE_PRICES);
      const call = JSON.parse(init.body);
      switch (call.method) {
        case "getGenesisHash":
          return Response.json(rpcResponse(call, SOLANA_MAINNET_GENESIS_HASH));
        case "getAccountInfo":
          return Response.json(rpcResponse(call, {
            value: call.params[0] === mint
              ? { owner: SPL_TOKEN_PROGRAM_ID, data: { parsed: { type: "mint", info: { decimals, isInitialized: true, supply: "1000000000" } } } }
              : { owner: SPL_TOKEN_PROGRAM_ID },
          }));
        case "getLatestBlockhash":
          return Response.json(rpcResponse(call, { value: { blockhash: SYSTEM_PROGRAM_ID } }));
        case "simulateTransaction":
          simulatedPayer = parseLegacyTransaction(call.params[0]).accountKeys[0];
          return Response.json(rpcResponse(call, { value: { err } }));
      }
      assert.fail(`Unexpected RPC method: ${call.method}`);
    });

    const url = new URL("/api/actions/simulate", ORIGIN);
    url.search = new URLSearchParams({ to: RECIPIENT, total: "10", people: "2", cur: "USD", token: "BONK" });
    if (payer !== undefined) url.searchParams.set("payer", payer);
    const response = await worker.fetch(new Request(url), {
      COINGECKO_API_KEY: "pro-key", COINGECKO_API_TIER: "pro", HELIUS_MAINNET_RPC: "https://rpc.example.test",
    });
    const result = await response.json();
    assert.equal(response.status, 200, JSON.stringify(result));
    assert.equal(result.ok, err === null);
    assert.equal(result.wireVerified, true);
    assert.equal(result.usingSamplePayer, payer === undefined);
    assert.equal(result.simulationStatus, status);
    assert.deepEqual(result.mainnetSimulation.simulation.err, err);
    assert.equal(result.mainnetSimulation.simulation.ok, err === null);
    assert.equal(simulatedPayer, payer ?? PAYER);
    if (status === "WIRE_VERIFIED_SAMPLE_PAYER_UNFUNDED") {
      assert.match(result.simulationNote, /read-only sample payer.+\?payer=<WALLET>/);
    } else {
      assert.equal(result.simulationNote, undefined);
    }
  });
}

test("6. fetchCoinGeckoJson enforces RFC 9110 Retry-After cooldowns per hostname", async (t) => {
  clearRatesState();
  const now = Date.parse("2026-12-14T15:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const futureDate = new Date(now + 6000).toUTCString();
  const stub = t.mock.method(globalThis, "fetch", async (url) => {
    if (String(url).endsWith("/ok")) return Response.json({ live: true });
    if (new URL(url).hostname === "cg1.test") {
      return new Response("limited", { status: 429, headers: { "Retry-After": "4" } });
    }
    return new Response("down", { status: 503, headers: { "Retry-After": futureDate } });
  });

  await assert.rejects(fetchCoinGeckoJson("https://cg1.test/p", {}, { ttlMs: 0 }), { status: 429, retryAfter: 4 });
  await assert.rejects(fetchCoinGeckoJson("https://cg1.test/ok", {}, { ttlMs: 0 }), { status: 429, retryAfter: 4 });
  await assert.rejects(fetchCoinGeckoJson("https://cg2.test/p", {}, { ttlMs: 0 }), { status: 503, retryAfter: 6 });
  t.mock.timers.tick(4000);
  assert.deepEqual((await fetchCoinGeckoJson("https://cg1.test/ok", {}, { ttlMs: 0 })).data, { live: true });
  await assert.rejects(fetchCoinGeckoJson("https://cg2.test/ok", {}, { ttlMs: 0 }), { status: 429, retryAfter: 2 });
  assert.equal(stub.mock.callCount(), 3);
});

const ORIGIN = "https://solsplit.test";
const BILL_INPUT = {
  fiatCurrency: "USD", totalFiat: "10", peopleCount: 3, tokenSymbol: "USDC",
  recipient: RECIPIENT, prices: SAMPLE_PRICES, origin: ORIGIN, includeQr: false,
};
const SPLIT_PARAMS = new URLSearchParams({ cur: "USD", total: "10", people: "3", token: "USDC", to: RECIPIENT, qr: "lazy" });

function requestWorker(path, { body, env = {} } = {}) {
  return worker.fetch(new Request(new URL(path, ORIGIN), body === undefined ? undefined : {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }), env);
}

function setupUi(fetch, search = "") {
  const html = renderSolSplitHtml(ORIGIN);
  const nodes = new Map();
  const makeNode = () => ({
    value: "", innerHTML: "", textContent: "", style: {}, handlers: new Map(),
    addEventListener(event, handler) { this.handlers.set(event, handler); },
    querySelectorAll(selector) {
      if (selector === ".member-tab") {
        return [...this.innerHTML.matchAll(/data-midx="(\d+)"/g)].map(([, index]) => {
          const button = node("member-tab-" + index);
          button.getAttribute = () => index;
          return button;
        });
      }
      if (selector === "button[data-leg-idx]") {
        return [...this.innerHTML.matchAll(/data-leg-idx="(\d+)"/g)].map(([, index]) => {
          const button = node("leg-" + index);
          button.getAttribute = () => index;
          return button;
        });
      }
      return [];
    },
    focus() {},
  });
  function node(id) {
    if (!nodes.has(id)) nodes.set(id, makeNode());
    return nodes.get(id);
  }
  for (const [id, value] of Object.entries({
    "f-title": "Dinner", "f-cur": "USD", "f-total": "10", "f-tip": "0", "f-people": "3",
    "g-p1": "0", "g-p2": "40", "g-p3": "20", "g-p4": "20",
  })) node(id).value = value;
  const initialized = runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], {
    document: { getElementById: node, querySelectorAll: () => [] },
    fetch, location: { search, origin: ORIGIN }, URL, URLSearchParams, TextDecoder, atob,
    AbortController, setTimeout, clearTimeout,
    window: { scrollTo() {} },
  });
  return { html, node, initialized, click: (id) => node(id).handlers.get("click")() };
}

function jsonChart() {
  return Response.json({ points: [], volatilityTier: "low", recommendation: "Stable" });
}

function rpcResponse(call, result) {
  return { jsonrpc: "2.0", id: call.id, result };
}

for (const peopleCount of [3, 13]) {
  test(`UI simulation ignores a late member 1 PASS after member 2 fails (${peopleCount} shares)`, async () => {
    const split = await computeBillSplit({ ...BILL_INPUT, peopleCount });
    const first = Promise.withResolvers();
    const requestedMembers = [];
    const ui = setupUi(async (path) => {
      if (path.startsWith("/api/split?")) return Response.json(split);
      if (path.startsWith("/api/fx-history?")) return jsonChart();
      assert.match(path, /^\/api\/actions\/simulate\?/);
      const member = new URL(path, ORIGIN).searchParams.get("member");
      requestedMembers.push(member);
      return member === "1" ? first.promise : Response.json({ ok: false, error: "Member 2 failed" });
    });
    ui.node("f-to").value = RECIPIENT;
    ui.node("f-people").value = String(peopleCount);
    await ui.click("btn-calc");
    const oldClick = ui.click("btn-blink");
    const output = ui.node("out-sim");
    assert.match(output.innerHTML, /Compiling/);
    if (peopleCount > 12) {
      ui.node("member-select").handlers.get("change")({ target: { value: "2" } });
    } else {
      ui.click("member-tab-2");
    }
    assert.equal(output.innerHTML, "");
    await ui.click("btn-blink");
    assert.deepEqual(requestedMembers, ["1", "2"]);
    const failedOutput = output.innerHTML;
    assert.match(failedOutput, /MAINNET SIMULATION FAILED/);
    assert.match(failedOutput, /Member 2 failed/);
    first.resolve(Response.json({ ok: true }));
    await oldClick;
    assert.equal(output.innerHTML, failedOutput);
  });
}

test("UI simulation invalidates an earlier click for the same member and on split update", async () => {
  const split = await computeBillSplit(BILL_INPUT);
  const pending = [];
  const ui = setupUi(async (path) => {
    if (path.startsWith("/api/split?")) return Response.json(split);
    if (path.startsWith("/api/fx-history?")) return jsonChart();
    assert.match(path, /^\/api\/actions\/simulate\?/);
    const request = Promise.withResolvers();
    pending.push(request);
    return request.promise;
  });
  ui.node("f-to").value = RECIPIENT;
  await ui.click("btn-calc");
  const oldClick = ui.click("btn-blink");
  const newClick = ui.click("btn-blink");
  pending[1].resolve(Response.json({ ok: true }));
  await newClick;
  const output = ui.node("out-sim");
  const passedOutput = output.innerHTML;
  assert.match(passedOutput, /MAINNET SIMULATION PASS/);
  pending[0].reject(new Error("Late network failure"));
  await oldClick;
  assert.equal(output.innerHTML, passedOutput);

  const preUpdateClick = ui.click("btn-blink");
  await ui.click("btn-calc");
  pending[2].resolve(Response.json({ ok: true }));
  await preUpdateClick;
  assert.equal(output.innerHTML, "");
});

test("UI simulation renders escaped errors for non-JSON HTTP 502 and invalid JSON payloads", async () => {
  const split = await computeBillSplit(BILL_INPUT);
  const cases = [
    [new Response("<h1>Bad Gateway</h1>", { status: 502 }), /HTTP 502/],
    [Response.json(null), /Expected a JSON object/],
    [Response.json("not an object"), /Expected a JSON object/],
    [Response.json([], { status: 200 }), /Expected a JSON object/],
    [Response.json({ ok: true, error: "<b>Unavailable</b>" }, { status: 503 }), /HTTP 503.*&lt;b&gt;Unavailable&lt;\/b&gt;/],
  ];
  let nextResponse = 0;
  const ui = setupUi(async (path) => {
    if (path.startsWith("/api/split?")) return Response.json(split);
    if (path.startsWith("/api/fx-history?")) return jsonChart();
    assert.match(path, /^\/api\/actions\/simulate\?/);
    return cases[nextResponse++][0];
  });
  ui.node("f-to").value = RECIPIENT;
  await ui.click("btn-calc");
  for (const [, expected] of cases) {
    await ui.click("btn-blink");
    const { innerHTML } = ui.node("out-sim");
    assert.match(innerHTML, /color:var\(--red\)">MAINNET SIMULATION FAILED/);
    assert.match(innerHTML, expected);
    assert.doesNotMatch(innerHTML, /Compiling|<h1>|<b>/);
  }
});

test("Audit #1 — blank landing page waits for a wallet or an explicit demo click", async () => {
  const requested = [];
  const ui = setupUi(async (path) => {
    requested.push(path);
    if (path.startsWith("/api/fx-history")) return jsonChart();
    return Response.json(await computeBillSplit(BILL_INPUT));
  });
  await ui.initialized;
  assert.match(ui.html, /id="f-to"[^>]*placeholder/);
  assert.doesNotMatch(ui.html, /id="f-to"[^>]*\bvalue=/);
  assert.match(ui.html, /Enter or connect your Solana wallet above to generate payment QRs/);
  assert.match(ui.html, /id="btn-demo-wallet"[^>]*>Try Demo Wallet</);
  assert.equal(ui.node("f-to").value, "");
  assert.deepEqual(requested, []);
  await ui.click("btn-demo-wallet");
  assert.equal(ui.node("f-to").value, RECIPIENT);
  assert.equal(new URL(requested[0], ORIGIN).searchParams.get("to"), RECIPIENT);
});

test("Audit #2 — debt transfer selects the creditor wallet or clears the previous recipient", async () => {
  clearRatesState();
  let entries;
  let splitCalls = 0;
  const ui = setupUi(async (path, options) => {
    if (path === "/api/simplify-group") {
      const body = JSON.parse(options.body);
      entries = body.entries;
      return requestWorker(path, { body });
    }
    if (path.startsWith("/api/fx-history")) return jsonChart();
    splitCalls++;
    return Response.json(await computeBillSplit({ ...BILL_INPUT, recipient: PAYER }));
  });
  assert.equal([...ui.html.matchAll(/id="g-w[1-4]"/g)].length, 4);
  ui.node("f-to").value = RECIPIENT;
  ui.node("g-w1").value = RECIPIENT;
  await ui.click("btn-simplify");
  assert.equal(entries[0].wallet, RECIPIENT);
  assert.equal(entries[1].wallet, "");
  assert.match(ui.node("grp-out").innerHTML, /Alice<\/b> → <b>Bob/);
  ui.click("leg-0");
  assert.equal(ui.node("f-to").value, "");
  assert.match(ui.node("out-fiat").textContent, /Enter or connect/);
  assert.equal(splitCalls, 0);
  ui.node("g-w2").value = PAYER;
  await ui.click("btn-simplify");
  ui.click("leg-0");
  assert.equal(ui.node("f-to").value, PAYER);
  assert.equal(splitCalls, 1);
});

test("Audit #3 — fresh bill IDs use six random bytes and explicit IDs retain references", async (t) => {
  const random = t.mock.method(crypto, "getRandomValues", (() => {
    let next = 1;
    return (bytes) => {
      assert.equal(bytes.length, 6);
      return bytes.fill(next++);
    };
  })());
  const first = await computeBillSplit(BILL_INPUT);
  const second = await computeBillSplit(BILL_INPUT);
  assert.deepEqual([first.billId, second.billId], ["bill-010101010101", "bill-020202020202"]);
  assert.equal(random.mock.callCount(), 2);
  assert.notEqual(first.members[0].reference, second.members[0].reference);
  const fixed = { ...BILL_INPUT, billId: "agreed-bill" };
  const locked = await computeBillSplit(fixed);
  assert.equal(locked.billId, fixed.billId);
  assert.deepEqual(locked.members.map((m) => m.reference),
    (await computeBillSplit(fixed)).members.map((m) => m.reference));
  assert.equal(random.mock.callCount(), 2);
});

test("Audit #4 — a closed recipient SPL account offsets credits to another account", () => {
  const balance = (accountIndex, amount, owner = RECIPIENT, mint = USDC_MINT) => ({
    accountIndex, owner, mint, uiTokenAmount: { amount },
  });
  const tx = { meta: {
    err: null,
    preTokenBalances: [balance(1, "100"), balance(3, "500", PAYER), balance(4, "500", RECIPIENT, USDT_MINT)],
    postTokenBalances: [balance(2, "100")],
  } };
  const read = () => computeObservedRecipientCredit(tx, { recipient: RECIPIENT, mint: USDC_MINT });
  assert.equal(read().ok, false);
  assert.equal(read().observedAtomic, 0n);
  tx.meta.postTokenBalances = [];
  assert.equal(read().observedAtomic, -100n);
  tx.meta.postTokenBalances = [balance(2, "101")];
  assert.equal(read().observedAtomic, 1n);
});

test("Audit #5 — direct RPC calls gate each primary and fallback URL by genesis", async (t) => {
  clearSolanaPayRpcState();
  const primary = "https://rpc.test/primary";
  const fallback = "https://rpc.test/fallback";
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const call = JSON.parse(init.body);
    calls.push([url, call.method]);
    assert.equal(init.redirect, "manual");
    if (call.method === "getGenesisHash") {
      return Response.json(rpcResponse(call, url === primary || url === SOLANA_PRIMARY_RPC
        ? SOLANA_MAINNET_GENESIS_HASH : "different-genesis"));
    }
    return url === primary ? new Response(null, { status: 302, headers: { Location: "https://evil.test/" } }) : Response.json(rpcResponse(call, "verified"));
  });
  const env = { HELIUS_MAINNET_RPC: primary, SOLANA_MAINNET_RPC: fallback };
  assert.equal((await rpcCall("getAccountInfo", [], env)).result, "verified");
  assert.deepEqual(calls, [
    [primary, "getGenesisHash"], [primary, "getAccountInfo"],
    [fallback, "getGenesisHash"], [SOLANA_PRIMARY_RPC, "getGenesisHash"], [SOLANA_PRIMARY_RPC, "getAccountInfo"],
  ]);
  calls.length = 0;
  assert.equal((await rpcCall("getLatestBlockhash", [], env)).result, "verified");
  assert.deepEqual(calls, [[primary, "getLatestBlockhash"], [fallback, "getGenesisHash"], [SOLANA_PRIMARY_RPC, "getLatestBlockhash"]]);
});

test("Audit #6 — exact atomic values above MAX_SAFE_INTEGER and strict u64 wire/API bounds", async (t) => {
  const max = 18446744073709551615n;
  const overflow = { status: 422, code: "AMOUNT_OVERFLOW_U64" };
  const solIx = (lamportsBig) => buildSystemTransferIx({ fromBase58: PAYER, toBase58: RECIPIENT, lamportsBig });
  assert.equal(new DataView(solIx(max).data.buffer).getBigUint64(4, true), max);
  for (const amount of [-1n, max + 1n]) {
    assert.throws(() => solIx(amount), overflow);
    assert.throws(() => buildSplTransferCheckedIx({
      sourceAtaBase58: PAYER, destinationAtaBase58: RECIPIENT, mintBase58: USDC_MINT,
      ownerBase58: PAYER, amountAtomicBig: amount, decimals: 6,
    }), overflow);
  }
  const sol = { ...BILL_INPUT, tokenSymbol: "SOL", peopleCount: 1 };
  const prices = { ...SAMPLE_PRICES, solana: { ...SAMPLE_PRICES.solana, usd: 3 } };
  const precise = await computeBillSplit({ ...sol, prices, totalFiat: "27021597.77" });
  assert.equal(precise.split.totalAtomic, "9007199256666667");
  await assert.rejects(computeBillSplit({ ...sol, prices, totalFiat: "60000000000" }), overflow);

  clearRatesState();
  t.mock.method(globalThis, "fetch", async () => Response.json(prices));
  const query = new URLSearchParams(SPLIT_PARAMS);
  query.set("token", "SOL");
  query.set("total", "60000000000");
  const split = await requestWorker("/api/split?" + query);
  assert.equal(split.status, 422);
  assert.equal((await split.json()).code, overflow.code);
  query.set("total", "10");
  query.set("amountAtomic", String(max + 1n));
  const action = await requestWorker("/api/actions/pay?" + query);
  assert.equal(action.status, 422);
  assert.equal((await action.json()).code, overflow.code);
});

test("Audit #7 — legacy Blink GET and linked POST preserve the displayed atomic amount and reference as rates move", async (t) => {
  clearRatesState();
  clearSolanaPayRpcState();
  let usd = 2;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (new URL(url).hostname === "api.coingecko.com") return Response.json({
      ...SAMPLE_PRICES, solana: { ...SAMPLE_PRICES.solana, usd },
    });
    const call = JSON.parse(init.body);
    if (call.method === "getGenesisHash") return Response.json(rpcResponse(call, SOLANA_MAINNET_GENESIS_HASH));
    assert.equal(call.method, "getLatestBlockhash");
    return Response.json(rpcResponse(call, { value: { blockhash: SYSTEM_PROGRAM_ID } }));
  });
  const lockedAmount = "3333333334";
  const reference = await deriveMemberReference("original-bill", 2);
  const query = new URLSearchParams(SPLIT_PARAMS);
  for (const [key, value] of Object.entries({ token: "SOL", member: "2", amountAtomic: lockedAmount, reference })) query.set(key, value);
  const get = await requestWorker("/api/actions/pay?" + query);
  assert.equal(get.status, 200);
  const card = await get.json();
  assert.match(card.title, /3\.333333334 SOL/);
  assert.match(card.description, /exact 3333333334 atomic units/);
  const href = new URL(card.links.actions[0].href);
  assert.equal(href.searchParams.get("amountAtomic"), lockedAmount);
  assert.equal(href.searchParams.get("reference"), reference);

  clearRatesState();
  usd = 10;
  const post = await requestWorker(href, { body: { account: PAYER } });
  assert.equal(post.status, 200);
  const built = await post.json();
  assert.equal(built.reference, reference);
  assert.equal(built.amountAtomic, lockedAmount);
  const transfer = parseLegacyTransaction(built.transaction).instructions[0];
  assert.ok(transfer.accounts.includes(reference));
  assert.equal(new DataView(transfer.data.buffer, transfer.data.byteOffset, transfer.data.byteLength).getBigUint64(4, true), BigInt(lockedAmount));
});

test("Audit #8 — Retry-After accepts HTTP dates and integer delays based on response time", async (t) => {
  clearRatesState();
  const now = Date.parse("2026-12-14T15:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  assert.equal(parseRetryAfterSeconds("600"), 600);
  assert.equal(parseRetryAfterSeconds("7200"), 7200);
  assert.equal(parseRetryAfterSeconds("0"), 0);
  assert.equal(parseRetryAfterSeconds("1.5"), null);
  assert.equal(parseRetryAfterSeconds("2026-12-14"), null);
  assert.equal(parseRetryAfterSeconds(new Date(now + 600_000).toUTCString(), now), 600);
  assert.equal(parseRetryAfterSeconds(new Date(now + 7_200_000).toUTCString(), now), 7200);
  assert.equal(parseRetryAfterSeconds(new Date(now - 1000).toUTCString(), now), 0);
  assert.equal(parseRetryAfterSeconds(new Date(now + 1000).toUTCString(), now + 1), 1);
  assert.equal(parseRetryAfterSeconds("Monday, 14-Dec-26 15:10:00 GMT", now), 600);
  assert.equal(parseRetryAfterSeconds("Mon Dec 14 15:10:00 2026", now), 600);
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    t.mock.timers.tick(11_000);
    return fetch.mock.callCount() === 0
      ? new Response("", { status: 429, headers: { "Retry-After": "600" } })
      : Response.json({ ready: true });
  });
  await assert.rejects(fetchCoinGeckoJson("https://slow-cg.test/price"), { status: 429, retryAfter: 600 });
  t.mock.timers.tick(599_000);
  await assert.rejects(fetchCoinGeckoJson("https://slow-cg.test/price"), { status: 429, retryAfter: 1 });
  assert.equal(fetch.mock.callCount(), 1);
  t.mock.timers.tick(1000);
  assert.equal((await fetchCoinGeckoJson("https://slow-cg.test/price")).data.ready, true);
});

test("Audit #8 — Worker forwards long and zero Retry-After delays", async (t) => {
  let delay;
  t.mock.method(globalThis, "fetch", async () => new Response("", {
    status: 429, headers: { "Retry-After": String(delay) },
  }));
  for (delay of [0, 7200]) {
    clearRatesState();
    const response = await requestWorker("/api/rates");
    assert.equal(response.status, 429);
    assert.equal(response.headers.get("Retry-After"), String(delay));
    assert.equal((await response.json()).retryAfter, delay);
  }
});

test("Audit #9 — invalid upstream JSON surfaces as a controlled 503 at both rates and chart routes", async (t) => {
  clearRatesState();
  t.mock.method(globalThis, "fetch", async () => new Response("{invalid"));
  for (const [path, expectedCode] of [
    ["/api/rates", "COINGECKO_RATES_UNAVAILABLE"],
    ["/api/fx-history?token=SOL&cur=USD", "COINGECKO_CHART_UNAVAILABLE"],
  ]) {
    const response = await requestWorker(path);
    assert.equal(response.status, 503);
    const failure = await response.json();
    assert.equal(failure.code, expectedCode);
    assert.match(failure.error, /CoinGecko returned invalid JSON/);
  }
});

test("Audit #10 — every token/fiat rate is required to be positive and finite", async (t) => {
  let prices;
  t.mock.method(globalThis, "fetch", async () => Response.json(prices));
  for (const { coingeckoId, symbol } of Object.values(SUPPORTED_TOKENS)) {
    for (const currency of Object.keys(SUPPORTED_CURRENCIES)) {
      clearRatesState();
      prices = structuredClone(SAMPLE_PRICES);
      delete prices[coingeckoId][currency.toLowerCase()];
      const response = await requestWorker("/api/rates");
      assert.equal(response.status, 503, symbol + "/" + currency);
      assert.equal((await response.json()).code, "COINGECKO_RATES_UNAVAILABLE");
    }
  }
  for (const invalid of [0, -1, "Infinity", "NaN"]) {
    clearRatesState();
    prices = structuredClone(SAMPLE_PRICES);
    prices.bonk.sgd = invalid;
    assert.equal((await requestWorker("/api/rates")).status, 503);
  }
});

test("Audit #11 — cleared, nonpositive or invalid bill inputs never trigger a split request", async () => {
  const requested = [];
  const ui = setupUi(async (path) => { requested.push(path); });
  ui.node("f-to").value = RECIPIENT;
  for (const [id, values, message] of [
    ["f-total", ["", "0", "-2"], /positive bill total/],
    ["f-people", ["", "0", "51", "1.5"], /group size from 1 to 50/],
  ]) {
    for (const value of values) {
      ui.node(id).value = value;
      await ui.click("btn-calc");
      assert.match(ui.node("out-fiat").textContent, message);
    }
    ui.node(id).value = "3";
  }
  assert.deepEqual(requested, []);
});

test("Audit #12 — USD rounds 1.005 half up in bill and debt calculations", async () => {
  for (const input of ["1.005", 1.005, "1005e-3"]) {
    const bill = await computeBillSplit({ ...BILL_INPUT, totalFiat: input, peopleCount: 1 });
    assert.equal(bill.split.baseFiat, 1.01);
    assert.equal(bill.split.totalAtomic, "1010000");
    const debt = simplifyGroupDebts([{ name: "Alice", paidFiat: input }, { name: "Bob", paidFiat: 0 }]);
    assert.equal(debt.totalFiat, 1.01);
    assert.equal(debt.balances[0].paidFiat, 1.01);
    assert.equal(debt.transfers[0].amountFiat, 0.50);
  }
});

test("Audit #13 — equal pairs and zero-sum partitions minimize transfers without losing cents or wallets", () => {
  const settle = (paid, currency) => simplifyGroupDebts(paid.map((paidFiat, index) => ({
    name: String(index), paidFiat, wallet: index === 4 ? PAYER : "",
  })), currency);
  const checkBalances = (group) => {
    const balances = new Map(group.balances.map((b) => [b.name, Math.round(b.netFiat * 100)]));
    for (const { from, to, amountFiat } of group.transfers) {
      balances.set(from, balances.get(from) + Math.round(amountFiat * 100));
      balances.set(to, balances.get(to) - Math.round(amountFiat * 100));
    }
    assert.ok([...balances.values()].every((value) => value === 0));
  };
  const paired = settle([2, 3, 5, 20, 18, 12]);
  assert.equal(paired.transfers.length, 4);
  assert.deepEqual(paired.transfers[0], { from: "0", to: "4", toWallet: PAYER, amountFiat: 8, currency: "USD" });
  checkBalances(paired);
  // Two disjoint zero-sum triples with no initially equal debtor/creditor pair: net = [-6, -4, +10] and [-8, -7, +15].
  const partitioned = settle([4, 6, 20, 2, 3, 25]);
  assert.equal(partitioned.transfers.length, 4);
  checkBalances(partitioned);
  const fifteen = settle([931, 951, 1118, 1003, 1009, 988, 1046, 1035, 919, 1056, 1009, 935, 1038, 1053, 909]);
  assert.equal(fifteen.transfers.length, 10);
  checkBalances(fifteen);
  const sixteen = settle([23, 32, 5, 5, 13, 26, 28, 21, 23, 26, 37, 9, 18, 9, 0, 45], "JPY");
  assert.ok(sixteen.balances.every((balance) => balance.netFiat !== 0));
  assert.equal(sixteen.transfers.length, 11);
  checkBalances(sixteen);
  const triples = settle(Array.from({ length: 6 }, () => [999, 998, 1003]).flat());
  assert.equal(triples.transfers.length, 12);
  checkBalances(triples);
  const quads = settle(Array.from({ length: 4 }, () => [991, 995, 1006, 1008]).flat());
  assert.equal(quads.transfers.length, 12);
  checkBalances(quads);
  checkBalances(settle([...Array(13).fill(0), 140]));
});

test("Audit #14 — a 50-member bill selects member 50 and loads that member's own QR", async (t) => {
  clearRatesState();
  t.mock.method(globalThis, "fetch", async () => Response.json(SAMPLE_PRICES));
  const ui = setupUi(async (path) => path.startsWith("/api/fx-history") ? jsonChart() : requestWorker(path));
  ui.node("f-to").value = RECIPIENT;
  ui.node("f-people").value = "50";
  await ui.click("btn-calc");
  assert.equal([...ui.node("member-tabs").innerHTML.matchAll(/<option value=/g)].length, 50);
  ui.node("member-select").handlers.get("change")({ target: { value: 50 } });
  assert.match(ui.node("out-big").textContent, /Friend #50/);
  const qr = new URL(ui.node("out-qr").innerHTML.match(/src="([^"]+)"/)[1]);
  const uri = qr.searchParams.get("uri");
  const billUrl = new URL(ui.node("out-links").innerHTML.match(/href="([^"]+)"/)[1]);
  const action = new URL(billUrl.searchParams.get("action").slice("solana-action:".length));
  assert.equal(action.searchParams.get("member"), "50");
  assert.equal(new URL(uri).searchParams.get("reference"), action.searchParams.get("reference"));
  assert.notEqual(new URL(uri).searchParams.get("reference"), await deriveMemberReference(action.searchParams.get("billId"), 1));
  const svg = await requestWorker(qr);
  assert.equal(svg.status, 200);
  assert.match(svg.headers.get("Content-Type"), /^image\/svg\+xml/);
  assert.equal(await svg.text(), buildQrSvg(uri));
});

test("Audit #15 — hydrating a compact invite keeps the quoted rate, atomic shares and references", async (t) => {
  clearRatesState();
  let usd = 1;
  t.mock.method(globalThis, "fetch", async () => Response.json({ ...SAMPLE_PRICES, "usd-coin": { ...SAMPLE_PRICES["usd-coin"], usd } }));
  const originalQuery = new URLSearchParams(SPLIT_PARAMS);
  originalQuery.set("title", "Phở 🍜");
  const initial = await (await requestWorker("/api/split?" + originalQuery)).json();
  const inviteUrl = new URL(initial.payment.shareUrl);
  const invite = JSON.parse(Buffer.from(inviteUrl.searchParams.get("bill"), "base64url").toString("utf8"));
  assert.deepEqual([invite.billId, invite.baseMemberAtomic, invite.rem, invite.totalAtomic, invite.priceInFiat], [
    initial.billId, "3333333", "1", "10000000", "1",
  ]);
  usd = 2;
  clearRatesState();
  let hydrated;
  const ui = setupUi(async (path) => {
    if (path.startsWith("/api/fx-history")) return jsonChart();
    const response = await requestWorker(path);
    hydrated = await response.clone().json();
    return response;
  }, inviteUrl.search);
  await ui.initialized;
  assert.equal(ui.node("f-title").value, "Phở 🍜");
  assert.equal(hydrated.billId, initial.billId);
  assert.equal(hydrated.token.priceInFiat, 1);
  assert.deepEqual(hydrated.members.map((m) => [m.amountAtomic, m.reference]),
    initial.members.map((m) => [m.amountAtomic, m.reference]));
  assert.match(ui.node("out-remainder").textContent, /3333334 atomic units/);
  assert.ok(ui.node("out-remainder").textContent.includes(initial.members[0].reference));
  const edited = new URLSearchParams(SPLIT_PARAMS);
  for (const key of ["billId", "baseMemberAtomic", "rem", "totalAtomic", "priceInFiat"]) edited.set(key, invite[key]);
  edited.set("totalAtomic", "1");
  const rejected = await requestWorker("/api/split?" + edited);
  assert.equal(rejected.status, 400);
  assert.equal((await rejected.json()).code, "INVALID_BILL_LOCK");
});

function solReceipt(references, amount) {
  const transfer = buildSystemTransferIx({ fromBase58: PAYER, toBase58: RECIPIENT, lamportsBig: BigInt(amount) });
  return {
    transaction: { message: {
      accountKeys: [PAYER, RECIPIENT, SYSTEM_PROGRAM_ID, ...references],
      instructions: [{ programIdIndex: 2, accounts: [0, 1, ...references.map((_, i) => i + 3)], data: encodeBase58(transfer.data) }],
    } },
    meta: { err: null, preBalances: [0, 0, 0, ...references.map(() => 0)], postBalances: [0, amount, 0, ...references.map(() => 0)] },
  };
}

function splReceipt({ reference, owner = RECIPIENT, mint = USDC_MINT, preAmt = "0", postAmt = "5",
  tokenProgram = SPL_TOKEN_PROGRAM_ID, destination = encodeBase58(new Uint8Array(32).fill(8)), unchecked = false }) {
  const source = encodeBase58(new Uint8Array(32).fill(7));
  const transfer = buildSplTransferCheckedIx({
    sourceAtaBase58: source, mintBase58: mint, destAtaBase58: destination, ownerBase58: PAYER,
    amountAtomicBig: BigInt(postAmt) - BigInt(preAmt ?? 0), decimals: 6,
    tokenProgramBase58: tokenProgram, referenceBase58: reference,
  });
  const data = unchecked ? Uint8Array.of(3, ...transfer.data.slice(1, 9)) : transfer.data;
  const balance = (amount) => ({ accountIndex: 2, mint, owner, uiTokenAmount: { amount } });
  return {
    transaction: { message: {
      accountKeys: [source, mint, destination, PAYER, reference, tokenProgram],
      instructions: [{ programIdIndex: 5, accounts: unchecked ? [0, 2, 3, 4] : [0, 1, 2, 3, 4], data: encodeBase58(data) }],
    } },
    meta: { err: null, preTokenBalances: preAmt === null ? [] : [balance(preAmt)], postTokenBalances: [balance(postAmt)] },
  };
}

test("Audit P0 — raw RPC balance integers preserve a 100001-lamport delta", async (t) => {
  clearSolanaPayRpcState();
  const reference = await deriveMemberReference("exact-lamports", 1);
  const signature = encodeBase58(new Uint8Array(64).fill(9));
  const memo = '"preBalances": [9007199254740993] \\ "postBalances": [9007199254840994]';
  const raw = String.raw`{"jsonrpc":"2.0","id":1,"result":{
    "transaction":${JSON.stringify(solReceipt([reference], 100001).transaction)},
    "meta":{"err":null,"preBalances":[0,9007199254740993,0,0],"post\u0042alances":[0,9007199254840994,0,0]},
    "memo":${JSON.stringify(memo)},"unrelated":[42]
  }}`;
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    const call = JSON.parse(init.body);
    if (call.method === "getGenesisHash") return Response.json(rpcResponse(call, SOLANA_MAINNET_GENESIS_HASH));
    assert.equal(call.method, "getTransaction");
    return new Response(raw);
  });
  const { result: receipt } = await rpcCall("getTransaction", [signature]);
  assert.equal(receipt.memo, memo);
  assert.deepEqual(receipt.unrelated, [42]);
  assert.deepEqual(receipt.meta.preBalances, ["0", "9007199254740993", "0", "0"]);
  assert.deepEqual(receipt.meta.postBalances, ["0", "9007199254840994", "0", "0"]);
  assert.equal(computeObservedRecipientCredit(receipt, { recipient: RECIPIENT }).observedAtomic, 100001n);
  assert.equal(computeObservedRecipientCredit(solReceipt([reference], 2 ** 53), { recipient: RECIPIENT }).ok, false);

  const verify = (expectedAtomic) => verifyGroupSettlement({
    members: [{ reference, expectedAtomic, signature }], recipient: RECIPIENT,
  });
  const underpaid = await verify("100002");
  assert.equal(underpaid.progressLabel, "Paid 0/1");
  assert.match(underpaid.members[0].rejectedCandidates[0].reason, /observed 100001 < expected 100002/);
  const paid = await verify("100001");
  assert.equal(paid.progressLabel, "Paid 1/1");
  assert.equal(paid.members[0].settlement.observedAtomic, "100001");
});

test("Audit #16 — augmenting paths match both members independent of candidate signature order", async () => {
  const refs = await Promise.all([1, 2].map((index) => deriveMemberReference("test-matching", index)));
  const members = refs.map((reference, index) => ({ memberIndex: index + 1, reference, expectedAtomic: "5" }));
  const transactionsBySignature = new Map([
    ["A", solReceipt(refs, 5)], ["B", solReceipt([refs[0]], 5)],
  ]);
  for (const order of [["A", "B"], ["B", "A"]]) {
    const result = reconcileFinalizedTransactions({ members, recipient: RECIPIENT, transactionsBySignature,
      candidateSignaturesByMember: new Map([[1, order], [2, ["A"]]]),
    });
    assert.equal(result.progressLabel, "Paid 2/2");
    assert.deepEqual(result.members.map((m) => m.settlement.signature), ["B", "A"]);
  }
});

test("Audit P0 — only a payment instruction can bind the member reference", async () => {
  const reference = await deriveMemberReference("instruction-reference", 1);
  const candidates = (tx, mint = null) => reconcileFinalizedTransactions({
    recipient: RECIPIENT, mint, members: [{ memberIndex: 1, reference, expectedAtomic: "5" }],
    transactionsBySignature: new Map([["receipt", tx]]),
    candidateSignaturesByMember: new Map([[1, ["receipt"]]]),
  });
  const sol = solReceipt([reference], 5);
  const { message } = sol.transaction;
  message.instructions[0].accounts.pop();
  message.accountKeys.push(SPL_MEMO_PROGRAM_V2);
  message.instructions.push({ programIdIndex: 4, accounts: [3], data: encodeBase58(new Uint8Array([65])) });
  const unrelated = candidates(sol);
  assert.equal(unrelated.progressLabel, "Paid 0/1");
  assert.match(unrelated.members[0].rejectedCandidates[0].reason, /Missing payment transfer/);
  message.instructions[0].accounts.push(3);
  assert.equal(candidates(sol).progressLabel, "Paid 1/1");

  for (const unchecked of [false, true]) {
    const spl = splReceipt({ reference, tokenProgram: SPL_TOKEN_2022_PROGRAM_ID, unchecked });
    const { message: splMessage } = spl.transaction;
    const instruction = splMessage.instructions.pop();
    spl.meta.loadedAddresses = { writable: [], readonly: splMessage.accountKeys.splice(4) };
    spl.meta.innerInstructions = [{ index: 0, instructions: [instruction] }];
    assert.equal(candidates(spl, USDC_MINT).progressLabel, "Paid 1/1");
    instruction.accounts.pop();
    assert.equal(candidates(spl, USDC_MINT).progressLabel, "Paid 0/1");
  }

  const parsed = solReceipt([reference], 5);
  parsed.transaction.message.accountKeys = parsed.transaction.message.accountKeys.map((pubkey) => ({ pubkey }));
  parsed.transaction.message.instructions = [{
    programId: SYSTEM_PROGRAM_ID, accounts: [PAYER, RECIPIENT, reference],
    parsed: { type: "transfer", info: { destination: RECIPIENT, source: PAYER, lamports: 5 } },
  }];
  assert.equal(candidates(parsed).progressLabel, "Paid 1/1");
  delete parsed.transaction.message.instructions[0].accounts;
  assert.equal(candidates(parsed).progressLabel, "Paid 0/1");

  const parsedSpl = splReceipt({ reference });
  const { accountKeys, instructions } = parsedSpl.transaction.message;
  const checked = instructions[0];
  parsedSpl.transaction.message.instructions = [{
    programId: accountKeys[checked.programIdIndex],
    accounts: checked.accounts.map((index) => accountKeys[index]),
    parsed: { type: "transferChecked", info: { destination: accountKeys[2], mint: USDC_MINT, tokenAmount: { amount: "5" } } },
  }];
  assert.equal(candidates(parsedSpl, USDC_MINT).progressLabel, "Paid 1/1");
  parsedSpl.transaction.message.instructions[0].parsed.info.tokenAmount.amount = "0";
  assert.equal(candidates(parsedSpl, USDC_MINT).progressLabel, "Paid 0/1");
  parsedSpl.transaction.message.instructions[0].parsed.info.tokenAmount.amount = "5";
  parsedSpl.transaction.message.instructions[0].parsed.info.mint = USDT_MINT;
  assert.equal(candidates(parsedSpl, USDC_MINT).progressLabel, "Paid 0/1");
});

test("Audit P0 — verify-group rejects JSON numbers before RPC and preserves one-atomic-unit differences", async (t) => {
  clearSolanaPayRpcState();
  const reference = await deriveMemberReference("worker-atomic-string", 1);
  const signature = encodeBase58(new Uint8Array(64).fill(6));
  const fetch = t.mock.method(globalThis, "fetch", async (_url, init) => {
    const call = JSON.parse(init.body);
    if (call.method === "getGenesisHash") return Response.json(rpcResponse(call, SOLANA_MAINNET_GENESIS_HASH));
    assert.equal(call.method, "getTransaction");
    assert.equal(call.params[1].encoding, "json");
    return Response.json(rpcResponse(call, solReceipt([reference], "9007199254740992")));
  });
  const send = (expectedAtomicJson) => worker.fetch(new Request(ORIGIN + "/api/verify-group", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: `{"recipient":"${RECIPIENT}","members":[{"reference":"${reference}","signature":"${signature}","expectedAtomic":${expectedAtomicJson}}]}`,
  }));
  const numeric = await send("9007199254740993");
  assert.equal(numeric.status, 400);
  const error = await numeric.json();
  assert.equal(error.code, "INVALID_AMOUNT");
  assert.equal(error.error, "expectedAtomic must be a decimal integer string");
  assert.equal(fetch.mock.callCount(), 0);
  const string = await send('"9007199254740993"');
  assert.equal(string.status, 200);
  const result = await string.json();
  assert.equal(result.progressLabel, "Paid 0/1");
  assert.match(result.members[0].rejectedCandidates[0].reason, /9007199254740992 < expected 9007199254740993/);
});

test("Audit #17 — overpaid atomic units never offset another member's unpaid share", async () => {
  const refs = await Promise.all([1, 2].map((index) => deriveMemberReference("test-overpayment", index)));
  const members = refs.map((reference, index) => ({ memberIndex: index + 1, reference, expectedAtomic: "5" }));
  const result = reconcileFinalizedTransactions({ members, recipient: RECIPIENT,
    transactionsBySignature: new Map([["A", solReceipt(refs, 10)]]),
    candidateSignaturesByMember: new Map([[1, ["A"]], [2, ["A"]]]),
  });
  assert.equal(result.paidCount, 1);
  assert.equal(result.remainingAtomicTotal, "5");
  assert.equal(result.overpaidAtomicTotal, "5");
  assert.equal(result.paidAtomicTotal, "10");
});

test("Audit #18 — 50-member finalized lookups use four batches, map shuffled IDs and fall back on array rejection", async (t) => {
  clearSolanaPayRpcState();
  const refs = await Promise.all(Array.from({ length: 50 }, (_, i) => deriveMemberReference("test-batches", i + 1)));
  const signatures = refs.map((_, i) => encodeBase58(new Uint8Array(64).fill(i + 1)));
  const members = refs.map((reference, index) => ({ memberIndex: index + 1, reference, expectedAtomic: "5" }));
  const env = { SOLANA_MAINNET_RPC: "https://verified.test/rpc" };
  const calls = [];
  let rejectBatch = false;
  function result(call) {
    if (call.method === "getGenesisHash") return SOLANA_MAINNET_GENESIS_HASH;
    if (call.method === "getSignaturesForAddress") {
      assert.equal(call.params[1].commitment, "finalized");
      assert.equal(call.params[1].limit, 50);
      if (rejectBatch) {
        assert.equal(call.params[0], RECIPIENT);
        return signatures.map((signature) => ({ signature, err: null }));
      }
      return [{ signature: signatures[refs.indexOf(call.params[0])], err: null }];
    }
    assert.equal(call.method, "getTransaction");
    assert.equal(call.params[1].commitment, "finalized");
    assert.equal(call.params[1].encoding, "json");
    return solReceipt([refs[signatures.indexOf(call.params[0])]], 5);
  }
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const call = JSON.parse(init.body);
    calls.push({ url, call });
    if (!Array.isArray(call)) return Response.json(rpcResponse(call, result(call)));
    if (rejectBatch) return new Response(null, { status: 400 });
    return Response.json(call.map((entry) => rpcResponse(entry, result(entry))).reverse());
  });
  const full = await verifyGroupSettlement({ members, recipient: RECIPIENT, env });
  assert.equal(full.progressLabel, "Paid 50/50");
  assert.deepEqual(full.members.map((m) => m.settlement.signature), signatures);
  assert.deepEqual(calls.map(({ call }) => Array.isArray(call) ? [call[0].method, call.length] : [call.method]), [
    ["getGenesisHash"], ["getSignaturesForAddress", 25], ["getSignaturesForAddress", 25],
    ["getTransaction", 25], ["getTransaction", 25],
  ]);
  calls.length = 0;
  rejectBatch = true;
  const fallback = await verifyGroupSettlement({ members, recipient: RECIPIENT, env });
  assert.equal(fallback.progressLabel, "Paid 39/50");
  assert.equal(fallback.historyTruncated, true);
  assert.deepEqual(fallback.members.flatMap((m) => m.settlement ? [m.settlement.signature] : []), signatures.slice(0, 39));
  for (const url of [env.SOLANA_MAINNET_RPC, SOLANA_PRIMARY_RPC, SOLANA_FALLBACK_RPC]) {
    const ownCalls = calls.filter((item) => item.url === url).map((item) => item.call);
    if (url !== env.SOLANA_MAINNET_RPC) assert.equal(ownCalls[0].method, "getGenesisHash");
    assert.ok(ownCalls.some(Array.isArray));
  }
  assert.equal(calls.filter(({ call }) => call.method === "getSignaturesForAddress").length, 1);
  assert.equal(calls.filter(({ call }) => call.method === "getTransaction").length, 39);
  assert.equal(calls.length, 45);
});

test("Audit #18 — older full payment is found across two transaction batches", async (t) => {
  clearSolanaPayRpcState();
  const reference = await deriveMemberReference("older-receipt", 1);
  const signatures = Array.from({ length: 50 }, (_, index) => encodeBase58(new Uint8Array(64).fill(index + 1)));
  const sizes = [];
  t.mock.method(globalThis, "fetch", async (_url, init) => {
    const call = JSON.parse(init.body);
    if (call.method === "getGenesisHash") return Response.json(rpcResponse(call, SOLANA_MAINNET_GENESIS_HASH));
    if (call.method === "getSignaturesForAddress") {
      return Response.json(rpcResponse(call, signatures.slice(0, call.params[1].limit).map((signature) => ({ signature, err: null }))));
    }
    sizes.push(call.length);
    return Response.json(call.map((entry) => {
      assert.equal(entry.method, "getTransaction");
      const amount = entry.params[0] === signatures.at(-1) ? 5 : 4;
      return rpcResponse(entry, solReceipt([reference], amount));
    }));
  });
  const result = await verifyGroupSettlement({ members: [{ reference, expectedAtomic: "5" }], recipient: RECIPIENT });
  assert.equal(result.progressLabel, "Paid 1/1");
  assert.equal(result.members[0].settlement.signature, signatures.at(-1));
  assert.deepEqual(sizes, [25, 25]);
});

test("Audit P1 — non-batching SPL lookup uses the Token-2022 recipient ATA once", async (t) => {
  clearSolanaPayRpcState();
  const refs = await Promise.all(Array.from({ length: 50 }, (_, i) => deriveMemberReference("ata-scan", i + 1)));
  const signature = encodeBase58(new Uint8Array(64).fill(19));
  const destination = await deriveAssociatedTokenAddress(RECIPIENT, USDC_MINT, SPL_TOKEN_2022_PROGRAM_ID);
  const methods = [];
  const fetch = t.mock.method(globalThis, "fetch", async (_url, init) => {
    const call = JSON.parse(init.body);
    if (Array.isArray(call)) return new Response(null, { status: 400 });
    methods.push(call.method);
    if (call.method === "getGenesisHash") return Response.json(rpcResponse(call, SOLANA_MAINNET_GENESIS_HASH));
    if (call.method === "getAccountInfo") {
      assert.equal(call.params[0], USDC_MINT);
      return Response.json(rpcResponse(call, { value: { owner: SPL_TOKEN_2022_PROGRAM_ID } }));
    }
    if (call.method === "getSignaturesForAddress") {
      assert.deepEqual(call.params, [destination, { commitment: "finalized", limit: 50 }]);
      return Response.json(rpcResponse(call, [{ signature, err: null }, { signature, err: null }]));
    }
    assert.deepEqual(call.params, [signature, { encoding: "json", commitment: "finalized", maxSupportedTransactionVersion: 1 }]);
    return Response.json(rpcResponse(call, splReceipt({ reference: refs[49], tokenProgram: SPL_TOKEN_2022_PROGRAM_ID, destination })));
  });
  const result = await verifyGroupSettlement({
    recipient: RECIPIENT, mint: USDC_MINT, members: refs.map((reference) => ({ reference, expectedAtomic: "5" })),
  });
  assert.equal(result.progressLabel, "Paid 1/50");
  assert.equal(result.members[49].settlement.signature, signature);
  assert.deepEqual(methods.filter((method) => method !== "getGenesisHash"), ["getAccountInfo", "getSignaturesForAddress", "getTransaction"]);
  assert.ok(fetch.mock.callCount() <= 45);
});

test("Audit P1 — per-member and group explicit signature caps reject before RPC", async (t) => {
  const refs = await Promise.all([1, 2].map((i) => deriveMemberReference("explicit-signatures", i)));
  const signatures = Array.from({ length: 51 }, (_, i) => encodeBase58(new Uint8Array(64).fill(i + 1)));
  const fetch = t.mock.method(globalThis, "fetch", async () => assert.fail("Invalid request called RPC"));
  for (const groups of [[Array(51).fill(signatures[0])], [signatures.slice(0, 50), signatures.slice(50)]]) {
    const members = groups.map((signatures, index) => ({ reference: refs[index], expectedAtomic: "5", signatures }));
    const response = await requestWorker("/api/verify-group", { body: { recipient: RECIPIENT, members } });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, "TOO_MANY_SIGNATURES");
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("Audit P1 — Solana RPC preserves the highest Retry-After across fallback failures", async (t) => {
  const primary = "https://rate-limited.test/rpc";
  let delays;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.redirect, "manual");
    const call = JSON.parse(init.body);
    if (call.method === "getGenesisHash") return Response.json(rpcResponse(call, SOLANA_MAINNET_GENESIS_HASH));
    const delay = delays.get(url);
    return delay === undefined ? new Response(null, { status: 500 })
      : new Response(null, { status: 429, headers: { "Retry-After": String(delay) } });
  });
  for (const [entries, expected] of [
    [[[primary, 0]], 0],
    [[[primary, 7200]], 7200],
    [[[primary, 3], [SOLANA_PRIMARY_RPC, 7200], [SOLANA_FALLBACK_RPC, 10]], 7200],
  ]) {
    clearSolanaPayRpcState();
    delays = new Map(entries);
    await assert.rejects(rpcCall("getBalance", [RECIPIENT], { SOLANA_MAINNET_RPC: primary }), {
      code: "RPC_RATE_LIMITED", status: 429, retryAfter: expected,
    });
  }
  clearSolanaPayRpcState();
});

test("Group and wallet receipt checks recover from network and invalid JSON errors", async () => {
  const split = await computeBillSplit(BILL_INPUT);
  let fail;
  const ui = setupUi(async (path) => {
    if (path.startsWith("/api/fx-history")) return jsonChart();
    if (path.startsWith("/api/split?")) return Response.json(split);
    assert.ok(path === "/api/verify-group" || path === "/api/receipt/" + RECIPIENT);
    return fail();
  });
  ui.node("f-to").value = RECIPIENT;
  ui.node("chk-addr").value = RECIPIENT;
  await ui.click("btn-calc");

  for (const error of [/Network unavailable/, /JSON/]) {
    fail = async () => {
      if (error.source === "Network unavailable") throw new TypeError("Network unavailable");
      return new Response("invalid JSON");
    };
    const group = ui.click("btn-verify-group");
    assert.equal(ui.node("btn-verify-group").disabled, true);
    await group;
    assert.match(ui.node("grp-members-list").innerHTML, /Verification unavailable/);
    assert.match(ui.node("grp-members-list").innerHTML, error);
    assert.equal(ui.node("btn-verify-group").disabled, false);

    await ui.click("btn-chk");
    assert.match(ui.node("chk-out").textContent, /Receipt check unavailable/);
    assert.match(ui.node("chk-out").textContent, error);
    assert.equal(ui.node("btn-chk").disabled, false);
  }
});

test("A stalled group verification times out and can be retried", async (t) => {
  const split = await computeBillSplit(BILL_INPUT);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let stalledSignal;
  const ui = setupUi(async (path, options) => {
    if (path.startsWith("/api/fx-history")) return jsonChart();
    if (path.startsWith("/api/split?")) return Response.json(split);
    assert.equal(path, "/api/verify-group");
    if (stalledSignal) return Response.json({ members: [] });
    stalledSignal = options.signal;
    return new Promise((_, reject) => {
      stalledSignal.addEventListener("abort", () => reject(stalledSignal.reason), { once: true });
    });
  });
  ui.node("f-to").value = RECIPIENT;
  await ui.click("btn-calc");

  const verification = ui.click("btn-verify-group");
  assert.equal(ui.node("btn-verify-group").disabled, true);
  t.mock.timers.tick(14_999);
  assert.equal(stalledSignal.aborted, false);
  t.mock.timers.tick(1);
  await verification;
  assert.equal(stalledSignal.aborted, true);
  assert.match(ui.node("grp-members-list").innerHTML, /Verification unavailable: Request timed out after 15 seconds/);
  assert.equal(ui.node("btn-verify-group").disabled, false);

  await ui.click("btn-verify-group");
  assert.equal(ui.node("grp-progress-badge").textContent, "Paid 0/3");
  assert.doesNotMatch(ui.node("grp-members-list").innerHTML, /timed out/);
  assert.equal(ui.node("btn-verify-group").disabled, false);
});

test("GET /favicon.ico returns an empty 204", async () => {
  const response = await requestWorker("/favicon.ico");
  assert.equal(response.status, 204);
  assert.equal(await response.text(), "");
});

test("Audit #19 — stale split and verification responses cannot overwrite a newer bill", async () => {
  const bill = (billId) => computeBillSplit({ ...BILL_INPUT, billId, title: billId });
  const [a, b] = await Promise.all([bill("Bill-A"), bill("Bill-B")]);
  const pending = new Map();
  const ui = setupUi(async (path, options) => {
    if (path.startsWith("/api/fx-history")) return jsonChart();
    const key = options ? "verify-" + JSON.parse(options.body).billId : new URL(path, ORIGIN).searchParams.get("title");
    return new Promise((resolve) => pending.set(key, resolve));
  });
  ui.node("f-to").value = RECIPIENT;
  ui.node("f-title").value = a.billId;
  const staleSplit = ui.click("btn-calc");
  ui.node("f-title").value = b.billId;
  const newSplit = ui.click("btn-calc");
  pending.get(b.billId)(Response.json(b));
  await newSplit;
  pending.get(a.billId)(Response.json(a));
  await staleSplit;
  assert.ok(ui.node("out-remainder").textContent.includes(b.members[0].reference));

  ui.node("f-title").value = a.billId;
  const loadA = ui.click("btn-calc");
  pending.get(a.billId)(Response.json(a));
  await loadA;
  const oldVerify = ui.click("btn-verify-group");
  ui.node("f-title").value = b.billId;
  const loadB = ui.click("btn-calc");
  pending.get(b.billId)(Response.json(b));
  await loadB;
  const newVerify = ui.click("btn-verify-group");
  pending.get("verify-Bill-A")(Response.json({ error: "Old request failed" }, { status: 503 }));
  await oldVerify;
  assert.equal(ui.node("btn-verify-group").disabled, true);
  assert.doesNotMatch(ui.node("grp-members-list").innerHTML, /Old request failed/);
  pending.get("verify-Bill-B")(Response.json({ members: [{
    memberIndex: 2, status: "PAID", settlement: { explorerUrl: "https://solscan.io/tx/example" },
  }], historyTruncated: true }));
  await newVerify;
  assert.equal(ui.node("grp-progress-badge").textContent, "Paid 1/3");
  assert.match(ui.node("grp-members-list").innerHTML, /RPC request limit prevented checking all recent transactions/);
  assert.equal(ui.node("btn-verify-group").disabled, false);
});

test("Audit #19 — repeat calculation retains identity until the split form changes", async (t) => {
  let next = 1;
  let usd = 1;
  t.mock.method(crypto, "getRandomValues", (bytes) => bytes.fill(next++));
  t.mock.method(globalThis, "fetch", async () => Response.json({ ...SAMPLE_PRICES, "usd-coin": { ...SAMPLE_PRICES["usd-coin"], usd } }));
  clearRatesState();
  const identities = [];
  const ui = setupUi(async (path) => {
    if (path.startsWith("/api/fx-history")) return jsonChart();
    const query = new URL(path, ORIGIN).searchParams;
    const response = await requestWorker(path);
    const split = await response.clone().json();
    assert.equal(response.status, 200);
    identities.push({ requested: query.get("billId"), billId: split.billId, lock: split.billLock,
      refs: split.members.map((member) => member.reference), amounts: split.members.map((member) => member.amountAtomic) });
    return response;
  });
  ui.node("f-to").value = RECIPIENT;
  await ui.click("btn-calc");
  usd = 2;
  clearRatesState();
  await ui.click("btn-calc");
  assert.deepEqual(identities[1], { ...identities[0], requested: identities[0].billId });

  const title = ui.node("f-title");
  for (const value of ["Changed", "Dinner"]) {
    title.value = value;
    title.handlers.get("input")();
  }
  await ui.click("btn-calc");
  assert.equal(identities[2].requested, null);
  assert.notDeepEqual(identities[2].refs, identities[0].refs);
  assert.equal(identities[2].lock.priceInFiat, "2");
  assert.notDeepEqual(identities[2].amounts, identities[0].amounts);
  title.value = "Different submission";
  await ui.click("btn-calc");
  assert.equal(identities[3].requested, null);
  assert.notDeepEqual(identities[3].refs, identities[2].refs);
});

test("Audit #19 — newer simplification controls the wallet and group edits invalidate pending results", async () => {
  const pending = [];
  const ui = setupUi(async (path, options) => {
    if (path === "/api/simplify-group") {
      const { entries, currency } = JSON.parse(options.body);
      return new Promise((resolve) => pending.push(() => resolve(Response.json(simplifyGroupDebts(entries, currency)))));
    }
    if (path.startsWith("/api/fx-history")) return jsonChart();
    return Response.json(await computeBillSplit(BILL_INPUT));
  });
  const wallet = ui.node("g-w2");
  wallet.value = RECIPIENT;
  const older = ui.click("btn-simplify");
  wallet.value = PAYER;
  const newer = ui.click("btn-simplify");
  pending[1]();
  await newer;
  pending[0]();
  await older;
  const load = ui.node("leg-0").handlers.get("click");
  load();
  assert.equal(ui.node("f-to").value, PAYER);

  for (const id of ["g-p1", "g-p2", "g-p3", "g-p4", "g-w1", "g-w2", "g-w3", "g-w4", "f-cur"]) {
    const stale = ui.click("btn-simplify");
    ui.node(id).handlers.get("input")();
    pending.at(-1)();
    await stale;
    assert.equal(ui.node("grp-out").innerHTML, "", id);
  }
});

test("Audit #20 — SPL split and UI disclose injected refundable ATA rent or its unavailability", async () => {
  const prices = { ...SAMPLE_PRICES, solana: { ...SAMPLE_PRICES.solana, usd: 200 } };
  for (const tokenSymbol of Object.keys(SUPPORTED_TOKENS)) {
    const split = await computeBillSplit({ ...BILL_INPUT, tokenSymbol, prices, ataCreationRentLamports: 754475 });
    assert.equal(split.savings.ataCreationRentSol, tokenSymbol === "SOL" ? 0 : 0.000754475);
    assert.equal(split.savings.ataCreationRentUsd, tokenSymbol === "SOL" ? 0 : 0.15090);
  }
  let split = await computeBillSplit({ ...BILL_INPUT, prices, ataCreationRentLamports: 754475 });
  const ui = setupUi(async (path) => path.startsWith("/api/fx-history") ? jsonChart() : Response.json(split));
  ui.node("f-to").value = RECIPIENT;
  await ui.click("btn-calc");
  assert.match(ui.node("out-savings").innerHTML, /one-time refundable rent/);
  assert.match(ui.node("out-savings").innerHTML, /0\.000754475 SOL \(~\$0\.15090\)/);
  assert.match(ui.node("out-savings").innerHTML, /first-payment cost including rent: <b>~\$0\.15190/);
  split = await computeBillSplit({ ...BILL_INPUT, prices });
  assert.equal(split.savings.ataCreationRentSol, null);
  assert.equal(split.savings.ataCreationRentUsd, null);
  await ui.click("btn-calc");
  assert.match(ui.node("out-savings").innerHTML, /queried live on-chain at signing time/);
});

test("Audit #20 — Mainnet rent cache expires, resets and rejects invalid RPC data", async (t) => {
  clearSolanaPayRpcState();
  clearRatesState();
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  let rent = 754475;
  let quotes = 0;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    if (new URL(url).hostname === "api.coingecko.com") return Response.json(SAMPLE_PRICES);
    const call = JSON.parse(init.body);
    if (call.method === "getGenesisHash") return Response.json(rpcResponse(call, SOLANA_MAINNET_GENESIS_HASH));
    if (call.method === "getAccountInfo") {
      return Response.json(rpcResponse(call, { value: call.params[0] === USDC_MINT
        ? { owner: SPL_TOKEN_PROGRAM_ID, data: { parsed: { type: "mint", info: { decimals: 6, isInitialized: true, supply: "1000000000" } } } }
        : null }));
    }
    assert.equal(call.method, "getMinimumBalanceForRentExemption");
    assert.deepEqual(call.params, [165]);
    quotes++;
    return Response.json(rpcResponse(call, rent));
  });
  assert.equal(await fetchTokenAccountRentLamports(), 754475);
  rent = 999999;
  t.mock.timers.tick(599_999);
  assert.equal(await fetchTokenAccountRentLamports(), 754475);
  assert.equal(quotes, 1);
  t.mock.timers.tick(1);
  assert.equal(await fetchTokenAccountRentLamports(), 999999);
  assert.equal(quotes, 2);

  clearSolanaPayRpcState();
  rent = 0;
  await assert.rejects(fetchTokenAccountRentLamports(), { code: "INVALID_TOKEN_ACCOUNT_RENT" });
  assert.equal(quotes, 3);
  const split = await (await requestWorker("/api/split?" + SPLIT_PARAMS)).json();
  assert.equal(split.savings.ataCreationRentSol, null);
  assert.equal(split.savings.ataCreationRentUsd, null);
  const actionUrl = split.members[0].blinkActionUrl;
  const card = await (await requestWorker(actionUrl)).json();
  assert.match(card.description, /rent is queried on-chain at signing time/);
  const sign = await requestWorker(actionUrl, { body: { account: PAYER } });
  assert.equal(sign.status, 502);
  assert.equal((await sign.json()).code, "INVALID_TOKEN_ACCOUNT_RENT");
});

test("Audit #21 — deploy rejects dirty trees and manual live CI validates deployed commit and version", async (t) => {
  const project = new URL("../", import.meta.url);
  const pkg = JSON.parse(readFileSync(new URL("package.json", project), "utf8"));
  const root = mkdtempSync(join(tmpdir(), "solsplit-deploy-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const exec = promisify(execFile);
  const git = async (...args) => (await exec("git", args, { cwd: root })).stdout.trim();
  await git("init", "--quiet");
  writeFileSync(join(root, "tracked"), "baseline");
  await git("add", "tracked");
  await git("-c", "user.name=Test", "-c", "user.email=test@example.test", "commit", "--quiet", "--no-gpg-sign", "-m", "baseline");
  const sha = await git("rev-parse", "--short", "HEAD");
  const fullSha = await git("rev-parse", "HEAD");
  const runDeploy = () => exec("sh", ["-c", "npx() { printf '%s\\n' \"$@\"; }; " + pkg.scripts.deploy], { cwd: root });
  const clean = await runDeploy();
  assert.equal(clean.stdout.trim(), ["wrangler", "deploy", "--var", "BUILD_COMMIT:" + sha].join("\n"));
  writeFileSync(join(root, "tracked"), "modified");
  await assert.rejects(runDeploy(), { code: 1, stdout: "", stderr: /git working tree is dirty/ });

  const ci = readFileSync(new URL(".github/workflows/ci.yml", project), "utf8");
  assert.match(ci, /^  live:\n    if: github\.event_name == 'workflow_dispatch'$/m);
  assert.doesNotMatch(ci.split(/^  live:/m)[0], /fetch\(/);
  const script = ci.match(/node -e '\n([\s\S]+?)\n\s+'\s*$/)[1];
  const runCi = async (version, buildCommit, expected = "", githubSha = fullSha) => {
    const output = [];
    await runInNewContext(script, {
      require(name) {
        if (name === "./package.json") return pkg;
        assert.equal(name, "node:assert/strict");
        return assert;
      },
      fetch: async (url) => url.endsWith("/health")
        ? Response.json({ ok: true, version, buildCommit, failClosed: true, solanaNetwork: "mainnet-beta" })
        : new Response("", { headers: { "x-action-version": "2.1.3", "x-blockchain-ids": SOLANA_MAINNET_CAIP2 } }),
      process: { env: { GITHUB_SHA: githubSha, EXPECTED_BUILD_COMMIT: expected } },
      console: { log: (...args) => output.push(args.join(" ")) },
    });
    return output.join("\n");
  };
  const passed = await runCi(pkg.version, fullSha);
  assert.equal(passed, "LIVE_CI_OK " + pkg.version + " " + fullSha);
  const shortPassed = await runCi(pkg.version, sha);
  assert.equal(shortPassed, "LIVE_CI_OK " + pkg.version + " " + sha);
  for (const bad of [["0.0.0", fullSha], [pkg.version, "dev"], [pkg.version, undefined],
    [pkg.version, sha.slice(0, 6)], [pkg.version, "abcd", "abcdef0"], [pkg.version, "abcdef0", "abcd"]]) {
    await assert.rejects(runCi(...bad), { code: "ERR_ASSERTION" });
  }
  const expectedSha = "7108058c960a1fae3d2b1c0e9f8a7b6c5d4e3f20";
  await assert.rejects(runCi(pkg.version, "deadbeef", "", expectedSha), {
    code: "ERR_ASSERTION", message: /Live build commit deadbeef does not match expected 7108058/,
  });
  await runCi(pkg.version, expectedSha, "7108058", "deadbeef");
});

test("Custom mint pricing fails closed, blocks redirects, and derives six currencies from live USD Coin FX", async (t) => {
  clearRatesState();
  const mint = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
  const requested = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requested.push([String(url), init.redirect]);
    if (String(url).includes("/simple/networks/solana/token_price/")) {
      return Response.json({ data: { attributes: { token_prices: { [mint]: "0.00002" }, price_change_percentage: { usd: "2.5" } } } });
    }
    if (String(url).includes("/networks/solana/tokens/")) return Response.json({ data: { attributes: { symbol: "BONK", name: "Bonk" } } });
    if (String(url).includes("/simple/price?ids=usd-coin")) return Response.json({ "usd-coin": { vnd: 25000, eur: 0.92, gbp: 0.79, jpy: 150, sgd: 1.34 } });
    throw new Error("Unexpected URL " + url);
  });
  const quote = await fetchCustomSolanaTokenRate(mint);
  assert.equal(quote.priceUsd, 0.00002);
  assert.equal(quote.symbol, "BONK");
  assert.equal(quote.rates.VND, 0.5);
  assert.ok(Math.abs(quote.rates.EUR - 0.0000184) < 1e-15);
  assert.equal(quote.ownershipDisclosure, OWNERSHIP_DISCLOSURE);
  assert.ok(requested.every(([, redirect]) => redirect === "manual"));

  t.mock.reset();
  clearRatesState();
  t.mock.method(globalThis, "fetch", async (url) => String(url).includes("pro-api.coingecko.com")
    ? Response.json({ data: { attributes: { token_prices: {} } } })
    : Response.json({ "usd-coin": { vnd: 1, eur: 1, gbp: 1, jpy: 1, sgd: 1 } }));
  await assert.rejects(fetchCustomSolanaTokenRate(mint, { COINGECKO_API_KEY: "test", COINGECKO_API_TIER: "pro" }), { code: "COINGECKO_RATES_UNAVAILABLE" });
});

test("CoinGecko 401/403 falls back to unauthenticated GeckoTerminal and public FX", async (t) => {
  const mint = SUPPORTED_TOKENS.BONK.mint;
  let status;
  let publicStatus;
  const fetch = t.mock.method(globalThis, "fetch", async (url, { headers, redirect }) => {
    const { hostname, pathname } = new URL(url);
    assert.equal(redirect, "manual");
    if (headers["x-cg-pro-api-key"] || headers["x-cg-demo-api-key"]) {
      assert.equal(hostname, headers["x-cg-pro-api-key"] ? "pro-api.coingecko.com" : "api.coingecko.com");
      return new Response(null, { status });
    }
    if (publicStatus) return new Response(null, { status: publicStatus });
    if (hostname === "api.geckoterminal.com") {
      return Response.json({ data: { attributes: pathname.includes("/token_price/")
        ? { token_prices: { [mint]: "0.00002" } }
        : { symbol: "BONK", name: "Bonk" } } });
    }
    assert.equal(hostname, "api.coingecko.com");
    assert.equal(pathname, "/api/v3/simple/price");
    return Response.json(SAMPLE_PRICES);
  });

  for (const tier of ["pro", "demo"]) {
    const env = { COINGECKO_API_KEY: "test", COINGECKO_API_TIER: tier };
    for (status of [401, 403]) {
      clearRatesState();
      const quote = await fetchCustomSolanaTokenRate(mint, env);
      assert.equal(quote.source, "geckoterminal-public-onchain");
      assert.equal(quote.symbol, "BONK");
      assert.equal(quote.rates.VND, 0.00002 * SAMPLE_PRICES["usd-coin"].vnd);
      assert.equal((await getLiveMultiCurrencyRates(env)).source, "coingecko-public-v3");
    }
  }

  const env = { COINGECKO_API_KEY: "test" };
  clearRatesState();
  publicStatus = 503;
  await assert.rejects(fetchCustomSolanaTokenRate(mint, env), { status: 503 });
  await assert.rejects(getLiveMultiCurrencyRates(env), { status: 503 });

  clearRatesState();
  status = 302;
  const before = fetch.mock.callCount();
  await assert.rejects(getLiveMultiCurrencyRates(env), { code: "COINGECKO_REDIRECT_BLOCKED" });
  assert.equal(fetch.mock.callCount(), before + 1);
  clearRatesState();
});

test("Custom token pricing blocks upstream redirects and reports the longest overlapping Retry-After", async (t) => {
  clearRatesState();
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    calls++;
    if (String(url).includes("pro-api.coingecko.com")) return new Response("", { status: 302, headers: { Location: "https://attacker.invalid/" } });
    return new Response("", { status: 200 });
  });
  await assert.rejects(fetchCustomSolanaTokenRate("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", { COINGECKO_API_KEY: "x" }), { code: "COINGECKO_REDIRECT_BLOCKED" });
  assert.equal(calls, 1);

  t.mock.reset();
  clearRatesState();
  t.mock.method(globalThis, "fetch", async (url) => new Response("", { status: 429, headers: { "Retry-After": String(String(url).endsWith("long") ? 60 : 5) } }));
  const errors = await Promise.allSettled([
    fetchCoinGeckoJson("https://shared-cooldown.test/long", {}, { ttlMs: 0 }),
    fetchCoinGeckoJson("https://shared-cooldown.test/short", {}, { ttlMs: 0 }),
  ]);
  assert.deepEqual(errors.map((x) => x.status), ["rejected", "rejected"]);
  assert.equal(Math.max(...errors.map((x) => x.reason.retryAfter)), 60);
});

test("On-chain mint verifier accepts classic and clean Token-2022 mints and blocks unsafe extensions", async (t) => {
  const mintAddress = USDC_MINT;
  for (const [owner, space, extensions, expected] of [
    [SPL_TOKEN_PROGRAM_ID, 82, undefined, true],
    [SPL_TOKEN_2022_PROGRAM_ID, 82, [], true],
    [SPL_TOKEN_2022_PROGRAM_ID, 355, [{ extension: "pausableConfig", state: { paused: true } }], false],
    [SPL_TOKEN_2022_PROGRAM_ID, 355, [{ extension: "nonTransferable" }], false],
    [SPL_TOKEN_2022_PROGRAM_ID, 355, [{ extension: "transferFeeConfig" }], false],
    [SPL_TOKEN_2022_PROGRAM_ID, 355, [{ extension: "transfer_fee_config" }], false],
    [SPL_TOKEN_2022_PROGRAM_ID, 355, [{ extension: "futureUnknownExtension" }], false],
    [SPL_TOKEN_2022_PROGRAM_ID, 355, [{ extension: "pausableConfig", state: { paused: false } }], false],
    [SPL_TOKEN_2022_PROGRAM_ID, 355, [{ extension: "metadataPointer" }], true],
    [SPL_TOKEN_2022_PROGRAM_ID, 355, undefined, false],
  ]) {
    clearSolanaPayRpcState();
    t.mock.method(globalThis, "fetch", async (_url, init) => {
      const call = JSON.parse(init.body);
      if (call.method === "getGenesisHash") return Response.json(rpcResponse(call, SOLANA_MAINNET_GENESIS_HASH));
      assert.equal(call.method, "getAccountInfo");
      return Response.json(rpcResponse(call, { value: { owner, space, data: { parsed: { type: "mint", info: { isInitialized: true, decimals: 7, supply: "12345", ...(extensions ? { extensions } : {}) } } } } }));
    });
    if (expected) {
      const verified = await verifySplMintOnChain(mintAddress);
      assert.equal(verified.decimals, 7);
      assert.equal(verified.tokenProgram, owner);
    } else await assert.rejects(verifySplMintOnChain(mintAddress));
    t.mock.reset();
  }
});

test("Custom mint splits conserve BigInt atomic units and compile TransferChecked with verified decimals/program", async () => {
  const customToken = { mint: USDC_MINT, symbol: "LONG", name: "Long Tail", decimals: 7, isStable: false, coingeckoId: "custom-solana-token" };
  const prices = { ...SAMPLE_PRICES, "custom-solana-token": { usd: 0.25, vnd: 6250, eur: 0.23, gbp: 0.1975, jpy: 37.5, sgd: 0.335 } };
  const split = await computeBillSplit({ ...BILL_INPUT, tokenSymbol: "CUSTOM", customToken, prices, totalFiat: "10", peopleCount: 3 });
  assert.equal(split.members.reduce((n, m) => n + BigInt(m.amountAtomic), 0n), BigInt(split.split.totalAtomic));
  assert.equal(new URL(split.members[0].blinkActionUrl).searchParams.get("customMint"), USDC_MINT);
  const actionParams = new URL(split.members[0].blinkActionUrl).searchParams;
  assert.equal(actionParams.get("billId"), split.billId);
  assert.equal(actionParams.get("baseMemberAtomic"), split.billLock.baseMemberAtomic);
  assert.equal(actionParams.get("rem"), split.billLock.rem);
  assert.equal(actionParams.get("totalAtomic"), split.billLock.totalAtomic);
  assert.equal(actionParams.get("priceInFiat"), String(split.token.priceInFiat));
  const built = await buildUnsignedSplitPayTx({
    payerBase58: PAYER, recipientBase58: RECIPIENT, mintBase58: USDC_MINT,
    decimals: customToken.decimals, tokenProgramBase58: SPL_TOKEN_2022_PROGRAM_ID,
    amountAtomic: BigInt(split.members[0].amountAtomic), referenceBase58: split.members[0].reference,
    recentBlockhashBase58: SYSTEM_PROGRAM_ID, memoText: "custom token payment",
  });
  const checked = parseLegacyTransaction(built.transactionBase64).instructions.find((ix) => ix.programId === SPL_TOKEN_2022_PROGRAM_ID && ix.data[0] === 12);
  assert.ok(checked);
  assert.equal(checked.data[9], 7);
});

test("GET /api/token-rate returns verified mint metadata and live custom token rates", async (t) => {
  clearRatesState();
  clearSolanaPayRpcState();
  const mintAddress = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const u = String(url);
    if (u.includes("api.geckoterminal.com") && u.includes("token_price")) return Response.json({ data: { attributes: { token_prices: { [mintAddress]: "0.00002" } } } });
    if (u.includes("api.geckoterminal.com") && u.includes("/tokens/")) return Response.json({ data: { attributes: { symbol: "BONK", name: "Bonk" } } });
    if (u.includes("api.coingecko.com") && u.includes("simple/price")) return Response.json(new URL(u).searchParams.get("ids") === "usd-coin"
      ? { "usd-coin": { vnd: 25000, eur: 0.92, gbp: 0.79, jpy: 150, sgd: 1.34 } }
      : SAMPLE_PRICES);
    const call = JSON.parse(init.body);
    if (call.method === "getGenesisHash") return Response.json(rpcResponse(call, SOLANA_MAINNET_GENESIS_HASH));
    if (call.method === "getAccountInfo") return Response.json(rpcResponse(call, { value: { owner: SPL_TOKEN_PROGRAM_ID, data: { parsed: { type: "mint", info: { decimals: 5, isInitialized: true, supply: "10" } } } } }));
    if (call.method === "getMinimumBalanceForRentExemption") return Response.json(rpcResponse(call, 754475));
    throw new Error("Unexpected RPC method " + call.method);
  });
  const response = await requestWorker("/api/token-rate?mint=" + mintAddress);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.mint, mintAddress);
  assert.equal(body.symbol, "BONK");
  assert.equal(body.decimals, 5);
  assert.equal(body.tokenProgram, SPL_TOKEN_PROGRAM_ID);
  assert.equal(body.rates.VND, 0.5);
  assert.equal(body.ownershipDisclosure, OWNERSHIP_DISCLOSURE);
  const split = await requestWorker(`/api/split?cur=USD&total=10&people=3&token=${mintAddress}&to=${RECIPIENT}&qr=lazy`);
  assert.equal(split.status, 200, await split.clone().text());
  const splitBody = await split.json();
  assert.equal(splitBody.token.mint, mintAddress);
  assert.equal(splitBody.token.decimals, 5);
  assert.equal(splitBody.members.reduce((sum, member) => sum + BigInt(member.amountAtomic), 0n), BigInt(splitBody.split.totalAtomic));
});
