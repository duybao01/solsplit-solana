import test from "node:test";
import assert from "node:assert/strict";
import { clearRatesState, fetchCustomSolanaTokenRate, getLiveMultiCurrencyRates, getToken7dFxHistory } from "../src/rates.mjs";
import { computeBillSplit } from "../src/split-engine.mjs";
import {
  SPL_MEMO_PROGRAM_V2,
  SPL_TOKEN_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  buildLiveSplitBlinkTx,
  buildSystemTransferIx,
  clearSolanaPayRpcState,
  encodeBase58,
  parseLegacyTransaction,
  reconcileFinalizedTransactions,
  verifyGroupSettlement,
  verifySplMintOnChain,
} from "../src/solana-pay.mjs";
import worker from "../src/worker.mjs";

const RECIPIENT = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const PAYER = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

const liveEnv = {
  COINGECKO_API_KEY: process.env.COINGECKO_API_KEY || "",
  COINGECKO_API_TIER: process.env.COINGECKO_API_KEY ? "pro" : "public",
  HELIUS_MAINNET_RPC: process.env.HELIUS_MAINNET_RPC || "",
  SOLANA_MAINNET_RPC: process.env.SOLANA_MAINNET_RPC || "https://solana-rpc.publicnode.com",
};

test("LIVE 1: CoinGecko live multi-currency rates & 7d FX history work with zero hardcoded fallbacks", async () => {
  clearRatesState();
  const [rates, hist] = await Promise.all([
    getLiveMultiCurrencyRates(liveEnv),
    getToken7dFxHistory("solana", "usd", liveEnv),
  ]);
  assert.ok(rates.source.startsWith("coingecko-"), `Expected live CoinGecko source, got ${rates.source}`);
  assert.ok(Number(rates.prices?.solana?.usd) > 0);
  assert.ok(Number(rates.prices?.["usd-coin"]?.vnd) > 10_000);
  assert.ok(hist.source.startsWith("coingecko-"), `Expected live CoinGecko chart source, got ${hist.source}`);
  assert.ok(hist.pointCount >= 10);
  console.log(`# LIVE COINGECKO source=${rates.source} SOL=$${rates.prices.solana.usd} USDC_VND=${rates.prices["usd-coin"].vnd} chartPts=${hist.pointCount}`);
});

test("LIVE long-tail: CoinGecko OnChain BONK pricing and Solana Mainnet mint verification", async () => {
  clearRatesState();
  clearSolanaPayRpcState();
  const mintAddress = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
  const [quote, mint] = await Promise.all([
    fetchCustomSolanaTokenRate(mintAddress, liveEnv),
    verifySplMintOnChain(mintAddress, liveEnv),
  ]);
  assert.equal(mint.mint, mintAddress);
  assert.ok(mint.decimals >= 0 && mint.decimals <= 18);
  assert.ok(Number(quote.priceUsd) > 0, "CoinGecko OnChain must return a live positive USD price");
  assert.ok(Number(quote.rates.VND) > 0);
  console.log(`# LIVE LONG_TAIL mint=${mintAddress} symbol=${quote.symbol} decimals=${mint.decimals} USD=${quote.priceUsd} source=${quote.source}`);
});

test("LIVE 2: 3-member live VND->USDC atomic split conserves atomic units exactly & builds real SPL Token TransferChecked TX on Solana Mainnet", async () => {
  clearSolanaPayRpcState();
  const rates = await getLiveMultiCurrencyRates(liveEnv);
  const split = await computeBillSplit({
    billId: "live-saigon-3p",
    title: "Saigon Pho 3-Way",
    fiatCurrency: "VND",
    totalFiat: 1_000_000,
    tipPct: 0,
    peopleCount: 3,
    tokenSymbol: "USDC",
    recipient: RECIPIENT,
    prices: rates.prices,
  });

  assert.equal(split.members.length, 3);
  const totalAtomicBig = BigInt(split.split.totalAtomic);
  const sumMembers = split.members.reduce((acc, m) => acc + BigInt(m.amountAtomic), 0n);
  assert.equal(sumMembers, totalAtomicBig, "Exact BigInt conservation across 3 members");

  // Build real Solana Mainnet SPL Token TransferChecked TX (checking live USDC mint & recipient ATA on-chain!)
  const member1 = split.members[0];
  const builtSpl = await buildLiveSplitBlinkTx({
    payerBase58: PAYER,
    recipientBase58: RECIPIENT,
    mintBase58: USDC_MINT,
    decimals: 6,
    amountAtomic: BigInt(member1.amountAtomic),
    referenceBase58: member1.reference,
    memoText: `SOLSPLIT_V2|bill=${split.billId}|m=1/3`,
    simulate: false,
    env: liveEnv,
  });
  assert.equal(builtSpl.transferType, "SPL_TOKEN_TRANSFER_CHECKED");
  assert.equal(builtSpl.mint, USDC_MINT);
  assert.equal(builtSpl.decimals, 6);
  const decoded = parseLegacyTransaction(builtSpl.transactionBase64);
  const tcIx = decoded.instructions.find((ix) => ix.programId === SPL_TOKEN_PROGRAM_ID && ix.data[0] === 12);
  assert.ok(tcIx, "Compiled USDC Blink TX MUST contain real SPL Token TransferChecked (opcode 12)");
  const decodedAmt = new DataView(tcIx.data.buffer, tcIx.data.byteOffset).getBigUint64(1, true);
  assert.equal(decodedAmt, BigInt(member1.amountAtomic));
  assert.equal(tcIx.data[9], 6);
  assert.equal(tcIx.accounts[4], member1.reference);
  assert.ok(decoded.instructions.some((ix) => ix.programId === SPL_MEMO_PROGRAM_V2));
  console.log(`# LIVE USDC TRANSFER_CHECKED atomic=${member1.amountAtomic} createRecipientAta=${builtSpl.includesCreateRecipientAta} ixCount=${decoded.instructions.length}`);
});

test("LIVE 3: Native SOL Split Blink executes cleanly on Solana Mainnet simulateTransaction & group verifier queries live finalized references", async () => {
  const origin = "https://solsplit-solana.tranduybaocloud2026.workers.dev";
  const rates = await getLiveMultiCurrencyRates(liveEnv);
  const split = await computeBillSplit({
    billId: "live-sol-sim",
    title: "Coffee Split",
    fiatCurrency: "USD",
    totalFiat: 0.03,
    tipPct: 0,
    peopleCount: 3,
    tokenSymbol: "SOL",
    recipient: RECIPIENT,
    prices: rates.prices,
    origin,
  });

  // Live Mainnet simulation of small SOL Transfer + reference + SPL Memo v2
  const m1 = split.members[0];
  const simRes = await buildLiveSplitBlinkTx({
    payerBase58: PAYER,
    recipientBase58: RECIPIENT,
    mintBase58: null,
    decimals: 9,
    amountAtomic: 1000n, // 1000 lamports (~$0.0001) so funded sample payer passes simulation cleanly
    referenceBase58: m1.reference,
    memoText: `SOLSPLIT_V2|bill=${split.billId}|m=1/3`,
    simulate: true,
    env: liveEnv,
  });
  const decodedSol = parseLegacyTransaction(simRes.transactionBase64);
  assert.equal(decodedSol.instructions[0].programId, SYSTEM_PROGRAM_ID);
  assert.equal(decodedSol.instructions[0].accounts[2], m1.reference);
  assert.equal(simRes.simulation?.err, null, `Solana Mainnet SOL Transfer simulation must pass, got: ${JSON.stringify(simRes.simulation)}`);
  assert.ok(simRes.simulation.logs.some((l) => l.includes("SOLSPLIT_V2")));

  // Live RPC finalized group check on fresh unused references -> Paid 0/3 cleanly with zero errors
  const liveVerify = await verifyGroupSettlement({
    billId: split.billId,
    recipient: RECIPIENT,
    mint: null,
    decimals: 9,
    members: split.members.map((m) => ({
      memberIndex: m.memberIndex,
      label: m.label,
      reference: m.reference,
      expectedAtomic: m.amountAtomic,
    })),
    env: liveEnv,
  });
  assert.equal(liveVerify.commitment, "finalized");
  assert.equal(liveVerify.progressLabel, "Paid 0/3");

  // Reconcile three offline receipt fixtures using the same member references.
  const txMap = new Map(
    split.members.map((m, idx) => [
      `liveRefSig_${idx + 1}`,
      {
        slot: 481500000 + idx,
        blockTime: 1765756800,
        transaction: { message: {
          accountKeys: [PAYER, RECIPIENT, m.reference, SYSTEM_PROGRAM_ID],
          instructions: [{ programIdIndex: 3, accounts: [0, 1, 2], data: encodeBase58(buildSystemTransferIx({
            fromBase58: PAYER, toBase58: RECIPIENT, lamportsBig: BigInt(m.amountAtomic),
          }).data) }],
        } },
        meta: {
          err: null,
          preBalances: [5_000_000_000, 1_000_000_000, 0, 0],
          postBalances: [5_000_000_000 - Number(m.amountAtomic) - 5000, 1_000_000_000 + Number(m.amountAtomic), 0, 0],
        },
      },
    ])
  );
  const dupAttempt = reconcileFinalizedTransactions({
    billId: split.billId,
    recipient: RECIPIENT,
    mint: null,
    decimals: 9,
    members: split.members.map((m) => ({ memberIndex: m.memberIndex, reference: m.reference, expectedAtomic: m.amountAtomic })),
    transactionsBySignature: txMap,
    candidateSignaturesByMember: new Map([
      [1, ["liveRefSig_1"]],
      [2, ["liveRefSig_1", "liveRefSig_2"]], // liveRefSig_1 MUST be rejected as duplicate, liveRefSig_2 accepted!
      [3, ["liveRefSig_3"]],
    ]),
  });
  assert.equal(dupAttempt.progressLabel, "Paid 3/3");
  assert.equal(dupAttempt.members[1].rejectedCandidates.length, 1);
  assert.match(dupAttempt.members[1].rejectedCandidates[0].reason, /Duplicate transaction signature/);
  assert.equal(dupAttempt.paidAtomicTotal, split.split.totalAtomic);

  // Worker strict 400 on missing/invalid wallet
  const badReq = await worker.fetch(new Request(`${origin}/api/split?cur=USD&total=50&people=2&token=USDC&to=invalid`), liveEnv);
  assert.equal(badReq.status, 400);
  console.log(`# LIVE SOL TRANSFER SIM units=${simRes.simulation.unitsConsumed} liveFinalizedQuery=${liveVerify.progressLabel} syntheticFixtureReconciled=${dupAttempt.progressLabel} syntheticFixtureTotalAtomic=${dupAttempt.paidAtomicTotal}`);
});
