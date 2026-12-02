/**
 * Solana Pay Mainnet RPC Settlement Checker + Pure-JS Atomic SOL Transfer + SPL Memo v2 Blink TX Builder.
 * Zero native dependencies: runs identically in Node 24 and Cloudflare Workers.
 */

export const SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";
export const SPL_MEMO_PROGRAM_V2 = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const SOLANA_PRIMARY_RPC = "https://solana-rpc.publicnode.com";
export const SOLANA_FALLBACK_RPC = "https://api.mainnet-beta.solana.com";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const B58_MAP = new Map([...B58].map((ch, idx) => [ch, idx]));

export function decodeBase58(str) {
  const s = String(str || "").trim();
  if (!s) throw new Error("Empty Base58 string");
  const bytes = [];
  for (const ch of s) {
    const val = B58_MAP.get(ch);
    if (val === undefined) throw new Error(`Invalid Base58 char: ${ch}`);
    let carry = val;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  for (let k = 0; k < s.length && s[k] === "1"; k++) bytes.push(0);
  return new Uint8Array(bytes.reverse());
}

export function isValidSolanaAddress(addr) {
  const s = String(addr || "").trim();
  if (s.length < 32 || s.length > 44) return false;
  try {
    return decodeBase58(s).length === 32;
  } catch {
    return false;
  }
}

function compactU16(val) {
  const out = [];
  let rem = val;
  for (;;) {
    const elem = rem & 0x7f;
    rem >>= 7;
    if (rem === 0) {
      out.push(elem);
      break;
    }
    out.push(elem | 0x80);
  }
  return out;
}

function u32LE(n) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, true);
  return b;
}

function u64LE(big) {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, BigInt(big), true);
  return b;
}

function toBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

/**
 * Build a spec-compliant unsigned Solana wire Transaction containing:
 *   IX 0: SystemProgram.Transfer(payer -> recipient, lamports) (if lamports > 0 and payer != recipient)
 *   IX 1: SPL Memo v2 receipt note (`SOLSPLIT_V1|...`)
 */
export function buildUnsignedSplitPayTx({ payerBase58, recipientBase58, lamports = 0, recentBlockhashBase58, memoText }) {
  const payer = decodeBase58(payerBase58);
  const recipient = decodeBase58(recipientBase58);
  const sysProg = decodeBase58(SYSTEM_PROGRAM_ID);
  const memoProg = decodeBase58(SPL_MEMO_PROGRAM_V2);
  const blockhash = decodeBase58(recentBlockhashBase58);
  if (payer.length !== 32 || recipient.length !== 32 || blockhash.length !== 32) {
    throw new Error("Invalid 32-byte Solana key or blockhash");
  }

  const memoBytes = new TextEncoder().encode(String(memoText || "").slice(0, 320));
  const includeTransfer = BigInt(lamports) > 0n && payerBase58 !== recipientBase58;

  let parts;
  if (includeTransfer) {
    // Accounts: [0: payer (signer, writable), 1: recipient (writable), 2: SystemProgram (ro), 3: MemoProgram (ro)]
    const transferData = new Uint8Array([...u32LE(2), ...u64LE(lamports)]);
    parts = [
      ...compactU16(1),
      ...new Uint8Array(64),
      1, 0, 2, // 1 signer, 0 ro-signed, 2 ro-unsigned
      ...compactU16(4),
      ...payer,
      ...recipient,
      ...sysProg,
      ...memoProg,
      ...blockhash,
      ...compactU16(2), // 2 atomic instructions
      // IX 0: SystemProgram Transfer
      2, // programIdIndex = SystemProgram
      ...compactU16(2),
      0, 1,
      ...compactU16(transferData.length),
      ...transferData,
      // IX 1: SPL Memo v2 Receipt
      3, // programIdIndex = MemoProgram
      ...compactU16(1),
      0,
      ...compactU16(memoBytes.length),
      ...memoBytes,
    ];
  } else {
    // Memo-only receipt attestation (used when token is SPL or zero-value verification)
    parts = [
      ...compactU16(1),
      ...new Uint8Array(64),
      1, 0, 1,
      ...compactU16(2),
      ...payer,
      ...memoProg,
      ...blockhash,
      ...compactU16(1),
      1,
      ...compactU16(1),
      0,
      ...compactU16(memoBytes.length),
      ...memoBytes,
    ];
  }

  const txBytes = new Uint8Array(parts);
  return {
    transactionBase64: toBase64(txBytes),
    byteLength: txBytes.length,
    includesSolTransfer: includeTransfer,
    lamports: Number(lamports),
    memoText: new TextDecoder("utf-8").decode(memoBytes),
  };
}

async function rpcCall(method, params, env = {}) {
  const urls = [env.SOLANA_MAINNET_RPC || SOLANA_PRIMARY_RPC, SOLANA_FALLBACK_RPC];
  let lastErr;
  for (const url of urls) {
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(8_000),
      });
      if (!r.ok) throw new Error(`Solana RPC HTTP ${r.status}`);
      const d = await r.json();
      if (d.error) throw new Error(d.error.message || "RPC error");
      return { result: d.result, rpcUrl: url };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error("Solana RPC unavailable");
}

/**
 * Check recent settled payments to a recipient Solana wallet in plain English for beginners.
 */
export async function checkRecentPayments(recipientBase58, env = {}) {
  if (!isValidSolanaAddress(recipientBase58)) {
    throw new Error("Please enter a valid Solana wallet address.");
  }
  const [bal, sigs] = await Promise.all([
    rpcCall("getBalance", [recipientBase58], env),
    rpcCall("getSignaturesForAddress", [recipientBase58, { limit: 6 }], env),
  ]);
  return {
    wallet: recipientBase58,
    slot: bal.result?.context?.slot ?? null,
    solBalance: Number((Number(bal.result?.value || 0) / 1e9).toFixed(6)),
    recentTransactions: (sigs.result || []).map((s) => ({
      signature: s.signature,
      slot: s.slot,
      status: s.err ? "Failed" : "Confirmed",
      memo: s.memo || null,
      blockTimeIso: s.blockTime ? new Date(s.blockTime * 1000).toISOString() : null,
      explorerUrl: `https://solscan.io/tx/${s.signature}`,
    })),
  };
}

/**
 * Build and optionally simulate our atomic Solana Pay Blink TX on live Solana Mainnet RPC (zero gas!).
 */
export async function buildLiveSplitBlinkTx({ payerBase58, recipientBase58, lamports = 0, memoText, simulate = false, env = {} }) {
  const bh = await rpcCall("getLatestBlockhash", [{ commitment: "finalized" }], env);
  const recentBlockhash = bh.result?.value?.blockhash;
  if (!recentBlockhash) throw new Error("Could not fetch Solana recent blockhash");

  const tx = buildUnsignedSplitPayTx({
    payerBase58,
    recipientBase58,
    lamports,
    recentBlockhashBase58: recentBlockhash,
    memoText,
  });

  let simulation = null;
  if (simulate) {
    const sim = await rpcCall(
      "simulateTransaction",
      [tx.transactionBase64, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true }],
      env
    );
    simulation = {
      err: sim.result?.value?.err ?? null,
      unitsConsumed: sim.result?.value?.unitsConsumed ?? null,
      logs: sim.result?.value?.logs ?? [],
    };
  }

  return {
    network: "solana-mainnet-beta",
    recentBlockhash,
    ...tx,
    simulation,
  };
}
