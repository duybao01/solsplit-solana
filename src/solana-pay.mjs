/**
 * SolSplit v6.1 — Pure-JS Ed25519 ATA Derivation, Real SPL Token TransferChecked
 * + Idempotent ATA Creation + Solana Pay Reference Wire Compiler,
 * and Finalized Duplicate-Proof Group Settlement Verifier.
 * Zero native dependencies: runs identically in Node 22/24 and Cloudflare Workers.
 */

import { OWNERSHIP_DISCLOSURE, UpstreamError, parseRetryAfterSeconds } from "./rates.mjs";

export const SYSTEM_PROGRAM_ID = "11111111111111111111111111111111";
export const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const SPL_TOKEN_2022_PROGRAM_ID = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
export const ASSOCIATED_TOKEN_PROGRAM_ID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
export const SPL_MEMO_PROGRAM_V2 = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const SOLANA_MAINNET_GENESIS_HASH = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
export const SOLANA_MAINNET_CAIP2 = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";
export const SOLANA_PRIMARY_RPC = "https://solana-rpc.publicnode.com";
export const SOLANA_FALLBACK_RPC = "https://api.mainnet-beta.solana.com";
const MAX_EXPLICIT_SIGNATURES = 40;

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const B58_MAP = new Map([...B58].map((ch, idx) => [ch, idx]));

// Pure-JS Ed25519 curve check GF(2^255 - 19) for zero-dependency Solana PDA / ATA derivation
const ED25519_P = (1n << 255n) - 19n;
const modP = (a) => ((a % ED25519_P) + ED25519_P) % ED25519_P;
function powModP(a, e) {
  let r = 1n;
  let x = modP(a);
  let exp = e;
  while (exp > 0n) {
    if (exp & 1n) r = (r * x) % ED25519_P;
    x = (x * x) % ED25519_P;
    exp >>= 1n;
  }
  return r;
}
const ED25519_D = modP(-121665n * powModP(121666n, ED25519_P - 2n));

function isOnEd25519Curve(u8) {
  let y = 0n;
  for (let i = 31; i >= 0; i--) {
    y = (y << 8n) | BigInt(i === 31 ? u8[i] & 0x7f : u8[i]);
  }
  if (y >= ED25519_P) return false;
  const y2 = (y * y) % ED25519_P;
  const u = modP(y2 - 1n);
  const v = modP(ED25519_D * y2 + 1n);
  if (v === 0n) return false;
  const x2 = modP(u * powModP(v, ED25519_P - 2n));
  if (x2 === 0n) return (u8[31] & 0x80) === 0;
  return powModP(x2, (ED25519_P - 1n) >> 1n) === 1n;
}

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

export function encodeBase58(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let num = 0n;
  for (const b of u8) num = (num << 8n) + BigInt(b);
  let out = "";
  while (num > 0n) {
    out = B58[Number(num % 58n)] + out;
    num /= 58n;
  }
  for (const b of u8) {
    if (b === 0) out = "1" + out;
    else break;
  }
  return out || "1";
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

export function isValidSolanaSignature(sig) {
  const s = String(sig || "").trim();
  if (s.length < 64 || s.length > 96) return false;
  try {
    return decodeBase58(s).length === 64;
  } catch {
    return false;
  }
}

export async function deriveAssociatedTokenAddress(ownerBase58, mintBase58, tokenProgramBase58 = SPL_TOKEN_PROGRAM_ID) {
  const owner = decodeBase58(ownerBase58);
  const tokenProg = decodeBase58(tokenProgramBase58);
  const mint = decodeBase58(mintBase58);
  const ataProg = decodeBase58(ASSOCIATED_TOKEN_PROGRAM_ID);
  const marker = new TextEncoder().encode("ProgramDerivedAddress");

  for (let nonce = 255; nonce >= 0; nonce--) {
    const buf = new Uint8Array(owner.length + tokenProg.length + mint.length + 1 + ataProg.length + marker.length);
    let off = 0;
    buf.set(owner, off); off += owner.length;
    buf.set(tokenProg, off); off += tokenProg.length;
    buf.set(mint, off); off += mint.length;
    buf[off++] = nonce;
    buf.set(ataProg, off); off += ataProg.length;
    buf.set(marker, off);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
    if (!isOnEd25519Curve(hash)) return encodeBase58(hash);
  }
  throw new Error("Unable to derive Associated Token Account PDA");
}

function encodeCompactU16(val) {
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

function decodeCompactU16(u8, offset) {
  let val = 0;
  let shift = 0;
  let pos = offset;
  for (;;) {
    if (pos >= u8.length) throw new Error("Truncated compact-u16");
    const byte = u8[pos++];
    val |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) break;
    shift += 7;
  }
  return { value: val, nextOffset: pos };
}

function u32LE(n) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, true);
  return b;
}

export function assertU64(big) {
  if (big < 0n || big > 18446744073709551615n) {
    throw new UpstreamError("Atomic amount is outside the u64 range", {
      status: 422,
      code: "AMOUNT_OVERFLOW_U64",
    });
  }
}

function u64LE(big) {
  const value = BigInt(big);
  assertU64(value);
  const b = new Uint8Array(8);
  new DataView(b.buffer).setBigUint64(0, value, true);
  return b;
}

function toBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromBase64(b64) {
  const bin = atob(String(b64 || ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Compile any set of Solana instructions into a spec-compliant unsigned legacy wire transaction.
 */
export function compileLegacyTransaction({ feePayerBase58, recentBlockhashBase58, instructions }) {
  if (!isValidSolanaAddress(feePayerBase58)) {
    throw new UpstreamError("Invalid feePayer address", { status: 400, code: "INVALID_ADDRESS" });
  }
  const blockhash = decodeBase58(recentBlockhashBase58);
  if (blockhash.length !== 32) {
    throw new UpstreamError("Invalid recentBlockhash", { status: 503, code: "INVALID_BLOCKHASH" });
  }
  if (!Array.isArray(instructions) || instructions.length === 0) {
    throw new Error("Transaction must include at least one instruction");
  }

  const metaByKey = new Map();
  const upsert = (pubkey, isSigner, isWritable) => {
    const prev = metaByKey.get(pubkey);
    if (prev) {
      prev.isSigner = prev.isSigner || isSigner;
      prev.isWritable = prev.isWritable || isWritable;
    } else {
      metaByKey.set(pubkey, { pubkey, isSigner, isWritable });
    }
  };

  upsert(feePayerBase58, true, true);
  for (const ix of instructions) {
    for (const k of ix.keys || []) {
      upsert(k.pubkey, Boolean(k.isSigner), Boolean(k.isWritable));
    }
    upsert(ix.programId, false, false);
  }

  const writableSigners = [metaByKey.get(feePayerBase58)];
  const readonlySigners = [];
  const writableUnsigned = [];
  const readonlyUnsigned = [];

  for (const meta of metaByKey.values()) {
    if (meta.pubkey === feePayerBase58) continue;
    if (meta.isSigner && meta.isWritable) writableSigners.push(meta);
    else if (meta.isSigner) readonlySigners.push(meta);
    else if (meta.isWritable) writableUnsigned.push(meta);
    else readonlyUnsigned.push(meta);
  }

  const orderedAccounts = [...writableSigners, ...readonlySigners, ...writableUnsigned, ...readonlyUnsigned];
  const indexByKey = new Map(orderedAccounts.map((a, idx) => [a.pubkey, idx]));

  const numRequiredSignatures = writableSigners.length + readonlySigners.length;
  const numReadonlySignedAccounts = readonlySigners.length;
  const numReadonlyUnsignedAccounts = readonlyUnsigned.length;

  const parts = [
    ...encodeCompactU16(numRequiredSignatures),
    ...new Uint8Array(numRequiredSignatures * 64),
    numRequiredSignatures,
    numReadonlySignedAccounts,
    numReadonlyUnsignedAccounts,
    ...encodeCompactU16(orderedAccounts.length),
  ];

  for (const a of orderedAccounts) {
    const raw = decodeBase58(a.pubkey);
    if (raw.length !== 32) throw new Error(`Invalid account key length: ${a.pubkey}`);
    parts.push(...raw);
  }
  parts.push(...blockhash);
  parts.push(...encodeCompactU16(instructions.length));

  for (const ix of instructions) {
    const progIdx = indexByKey.get(ix.programId);
    const keyIndices = (ix.keys || []).map((k) => indexByKey.get(k.pubkey));
    const data = ix.data instanceof Uint8Array ? ix.data : new Uint8Array(ix.data || []);
    parts.push(
      progIdx,
      ...encodeCompactU16(keyIndices.length),
      ...keyIndices,
      ...encodeCompactU16(data.length),
      ...data
    );
  }

  const txBytes = new Uint8Array(parts);
  return {
    transactionBase64: toBase64(txBytes),
    byteLength: txBytes.length,
    accountKeys: orderedAccounts.map((a) => a.pubkey),
    instructionCount: instructions.length,
  };
}

/**
 * Decode a base64 legacy Solana wire transaction back into structured accountKeys & instructions
 * for deterministic wire verification of SystemProgram.Transfer, ATA CreateIdempotent,
 * SPL Token TransferChecked, Solana Pay reference keys, and SPL Memo v2.
 */
export function parseLegacyTransaction(txBase64) {
  const u8 = fromBase64(txBase64);
  let off = 0;
  const sigCount = decodeCompactU16(u8, off);
  off = sigCount.nextOffset + sigCount.value * 64;

  const header = {
    numRequiredSignatures: u8[off++],
    numReadonlySignedAccounts: u8[off++],
    numReadonlyUnsignedAccounts: u8[off++],
  };

  const keyCount = decodeCompactU16(u8, off);
  off = keyCount.nextOffset;
  const accountKeys = [];
  for (let i = 0; i < keyCount.value; i++) {
    accountKeys.push(encodeBase58(u8.slice(off, off + 32)));
    off += 32;
  }

  const recentBlockhash = encodeBase58(u8.slice(off, off + 32));
  off += 32;

  const ixCount = decodeCompactU16(u8, off);
  off = ixCount.nextOffset;
  const instructions = [];
  for (let i = 0; i < ixCount.value; i++) {
    const programIdIndex = u8[off++];
    const accLen = decodeCompactU16(u8, off);
    off = accLen.nextOffset;
    const accounts = [];
    for (let j = 0; j < accLen.value; j++) {
      accounts.push(accountKeys[u8[off++]]);
    }
    const dataLen = decodeCompactU16(u8, off);
    off = dataLen.nextOffset;
    const data = u8.slice(off, off + dataLen.value);
    off += dataLen.value;
    instructions.push({
      programId: accountKeys[programIdIndex],
      accounts,
      data,
    });
  }

  return { header, accountKeys, recentBlockhash, instructions };
}

export function buildSystemTransferIx({ fromBase58, toBase58, lamportsBig, referenceBase58 = null }) {
  const keys = [
    { pubkey: fromBase58, isSigner: true, isWritable: true },
    { pubkey: toBase58, isSigner: false, isWritable: true },
  ];
  if (referenceBase58) keys.push({ pubkey: referenceBase58, isSigner: false, isWritable: false });
  return {
    programId: SYSTEM_PROGRAM_ID,
    keys,
    data: new Uint8Array([...u32LE(2), ...u64LE(lamportsBig)]),
  };
}

export function buildCreateAtaIdempotentIx({
  payerBase58,
  ataBase58,
  ownerBase58,
  mintBase58,
  tokenProgramBase58 = SPL_TOKEN_PROGRAM_ID,
}) {
  return {
    programId: ASSOCIATED_TOKEN_PROGRAM_ID,
    keys: [
      { pubkey: payerBase58, isSigner: true, isWritable: true },
      { pubkey: ataBase58, isSigner: false, isWritable: true },
      { pubkey: ownerBase58, isSigner: false, isWritable: false },
      { pubkey: mintBase58, isSigner: false, isWritable: false },
      { pubkey: SYSTEM_PROGRAM_ID, isSigner: false, isWritable: false },
      { pubkey: tokenProgramBase58, isSigner: false, isWritable: false },
    ],
    data: new Uint8Array([1]), // CreateIdempotent
  };
}

export function buildSplTransferCheckedIx({
  sourceAtaBase58,
  mintBase58,
  destAtaBase58,
  ownerBase58,
  amountAtomicBig,
  decimals,
  tokenProgramBase58 = SPL_TOKEN_PROGRAM_ID,
  referenceBase58 = null,
}) {
  const keys = [
    { pubkey: sourceAtaBase58, isSigner: false, isWritable: true },
    { pubkey: mintBase58, isSigner: false, isWritable: false },
    { pubkey: destAtaBase58, isSigner: false, isWritable: true },
    { pubkey: ownerBase58, isSigner: true, isWritable: false },
  ];
  if (referenceBase58) keys.push({ pubkey: referenceBase58, isSigner: false, isWritable: false });
  return {
    programId: tokenProgramBase58,
    keys,
    data: new Uint8Array([12, ...u64LE(amountAtomicBig), Number(decimals) & 0xff]), // TransferChecked (opcode 12)
  };
}

export function buildMemoIx({ signerBase58, memoText }) {
  const memoBytes = new TextEncoder().encode(String(memoText || "").slice(0, 320));
  return {
    programId: SPL_MEMO_PROGRAM_V2,
    keys: [{ pubkey: signerBase58, isSigner: true, isWritable: false }],
    data: memoBytes,
  };
}

/**
 * Pure synchronous/async transaction builder for BOTH Native SOL Transfer and SPL Token TransferChecked.
 * NEVER falls back to Memo-only for SPL tokens!
 */
export async function buildUnsignedSplitPayTx({
  payerBase58,
  recipientBase58,
  mintBase58 = null,
  decimals = 9,
  amountAtomic,
  tokenProgramBase58 = SPL_TOKEN_PROGRAM_ID,
  createRecipientAta = false,
  referenceBase58 = null,
  recentBlockhashBase58,
  memoText,
}) {
  if (!isValidSolanaAddress(payerBase58) || !isValidSolanaAddress(recipientBase58)) {
    throw new UpstreamError("Invalid Solana payer or recipient address", { status: 400, code: "INVALID_ADDRESS" });
  }
  if (payerBase58 === recipientBase58) {
    throw new UpstreamError("Payer wallet cannot be the same as the recipient wallet.", {
      status: 400,
      code: "SELF_PAYMENT_NOT_ALLOWED",
    });
  }
  if (referenceBase58 && !isValidSolanaAddress(referenceBase58)) {
    throw new UpstreamError("Invalid Solana Pay reference pubkey", { status: 400, code: "INVALID_REFERENCE" });
  }
  const atomicBig = BigInt(amountAtomic ?? 0);
  assertU64(atomicBig);
  if (atomicBig <= 0n) {
    throw new UpstreamError("Transfer amountAtomic must be > 0", { status: 400, code: "INVALID_AMOUNT" });
  }

  const instructions = [];
  let transferType;
  let sourceAta = null;
  let destinationAta = null;

  if (!mintBase58) {
    transferType = "SYSTEM_SOL_TRANSFER";
    instructions.push(
      buildSystemTransferIx({
        fromBase58: payerBase58,
        toBase58: recipientBase58,
        lamportsBig: atomicBig,
        referenceBase58,
      })
    );
  } else {
    if (!isValidSolanaAddress(mintBase58)) {
      throw new UpstreamError("Invalid SPL token mint address", { status: 400, code: "INVALID_MINT" });
    }
    transferType = "SPL_TOKEN_TRANSFER_CHECKED";
    sourceAta = await deriveAssociatedTokenAddress(payerBase58, mintBase58, tokenProgramBase58);
    destinationAta = await deriveAssociatedTokenAddress(recipientBase58, mintBase58, tokenProgramBase58);
    if (createRecipientAta) {
      instructions.push(
        buildCreateAtaIdempotentIx({
          payerBase58,
          ataBase58: destinationAta,
          ownerBase58: recipientBase58,
          mintBase58,
          tokenProgramBase58,
        })
      );
    }
    instructions.push(
      buildSplTransferCheckedIx({
        sourceAtaBase58: sourceAta,
        mintBase58,
        destAtaBase58: destinationAta,
        ownerBase58: payerBase58,
        amountAtomicBig: atomicBig,
        decimals,
        tokenProgramBase58,
        referenceBase58,
      })
    );
  }

  const memoIx = buildMemoIx({ signerBase58: payerBase58, memoText });
  instructions.push(memoIx);

  const compiled = compileLegacyTransaction({
    feePayerBase58: payerBase58,
    recentBlockhashBase58,
    instructions,
  });

  return {
    ...compiled,
    transferType,
    mint: mintBase58,
    tokenProgram: mintBase58 ? tokenProgramBase58 : SYSTEM_PROGRAM_ID,
    decimals: Number(decimals),
    amountAtomic: atomicBig.toString(),
    reference: referenceBase58,
    sourceAta,
    destinationAta,
    includesCreateRecipientAta: Boolean(mintBase58 && createRecipientAta),
    includesSolTransfer: !mintBase58,
    includesSplTransferChecked: Boolean(mintBase58),
    memoText: new TextDecoder("utf-8").decode(memoIx.data),
  };
}

// --- Solana Mainnet RPC Client (Per-Hostname Cooldowns + Genesis Verification) ---

const rpcCooldownUntil = new Map();
const verifiedGenesisByRpc = new Map();
let tokenAccountRent = null;

export function clearSolanaPayState() {
  rpcCooldownUntil.clear();
  verifiedGenesisByRpc.clear();
  tokenAccountRent = null;
}
export { clearSolanaPayState as clearSolanaPayRpcState };

export function resolveMainnetRpcUrls(env = {}) {
  const candidates = [
    env?.HELIUS_MAINNET_RPC,
    env?.SOLANA_MAINNET_RPC,
    SOLANA_PRIMARY_RPC,
    SOLANA_FALLBACK_RPC,
  ]
    .map((u) => String(u || "").trim())
    .filter((u) => /^https?:\/\//i.test(u));
  return [...new Set(candidates)];
}

function rpcError(message, status = 503, code = "RPC_UNAVAILABLE", retryAfter = null) {
  return new UpstreamError(message, { status, code, retryAfter, provider: "SolanaRPC" });
}

// Match whole JSON strings first, including escaped quotes. Only a balance
// property followed by a flat integer array can introduce a replacement.
function preserveLamportBalances(rawText) {
  const strings = /"(?:[^"\\]|\\.)*"/g;
  const arrayStart = /\s*:\s*(?=\[)/y;
  const balanceArray = /\[(?:\s*(?:0|[1-9]\d*|"\d+")(?:\s*,\s*(?:0|[1-9]\d*|"\d+"))*)?\s*\]/y;
  const parts = [];
  let copied = 0;
  for (const key of rawText.matchAll(strings)) {
    arrayStart.lastIndex = key.index + key[0].length;
    if (!arrayStart.test(rawText)) continue;
    const name = JSON.parse(key[0]);
    if (name !== "preBalances" && name !== "postBalances") continue;
    const start = arrayStart.lastIndex;
    balanceArray.lastIndex = start;
    const array = balanceArray.exec(rawText);
    if (!array) continue;
    parts.push(rawText.slice(copied, start), array[0].replace(/"\d+"|\d+/g, (value) =>
      value.startsWith('"') ? value : '"' + value + '"'));
    copied = balanceArray.lastIndex;
  }
  return parts.length ? parts.join("") + rawText.slice(copied) : rawText;
}

async function postRpc(url, payload, budget) {
  const host = new URL(url).hostname;
  const cooldown = (rpcCooldownUntil.get(host) ?? 0) - Date.now();
  if (cooldown > 0) {
    const retryAfter = Math.ceil(cooldown / 1000);
    throw rpcError(`Solana RPC cooldown active for ${host} (${retryAfter}s remaining)`, 429, "RPC_RATE_LIMITED", retryAfter);
  }
  if (budget?.remaining === 0) {
    throw rpcError("Solana RPC request budget exhausted during settlement verification", 503, "RPC_REQUEST_BUDGET_EXHAUSTED");
  }
  if (budget) budget.remaining--;
  const res = await fetch(url, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(12_000),
  });
  if (res.status >= 300 && res.status < 400) {
    throw rpcError(`Solana RPC returned unexpected HTTP redirect ${res.status} (${host})`, 502, "RPC_REDIRECT_BLOCKED");
  }
  if (res.status === 429 || res.status === 503) {
    const receivedAt = Date.now();
    const retryAfter = parseRetryAfterSeconds(res.headers.get("Retry-After"), receivedAt) ?? (res.status === 429 ? 10 : 5);
    const effectiveUntil = Math.max(rpcCooldownUntil.get(host) ?? 0, receivedAt + Math.min(retryAfter, 86_400) * 1000);
    rpcCooldownUntil.set(host, effectiveUntil);
    const effectiveRetryAfter = Math.max(retryAfter, Math.ceil((effectiveUntil - receivedAt) / 1000));
    throw rpcError(`Solana RPC HTTP ${res.status} (${host})`, res.status,
      res.status === 429 ? "RPC_RATE_LIMITED" : "RPC_UNAVAILABLE", effectiveRetryAfter);
  }
  if (!res.ok) {
    const rejectsBatch = Array.isArray(payload) && [400, 405, 413, 415, 422, 501].includes(res.status);
    throw rpcError(`Solana RPC HTTP ${res.status} (${host})`, 503, rejectsBatch ? "RPC_BATCH_UNSUPPORTED" : "RPC_UNAVAILABLE");
  }
  try {
    const rawText = await res.text();
    return JSON.parse(preserveLamportBalances(rawText));
  } catch {
    throw rpcError(`Solana RPC returned invalid JSON (${host})`);
  }
}

function readRpcResult(response, method) {
  if (response?.error) {
    throw rpcError(`Solana RPC ${method}: ${response.error.message || JSON.stringify(response.error)}`, 502, "RPC_METHOD_ERROR");
  }
  if (!response || !Object.hasOwn(response, "result")) {
    throw rpcError(`Solana RPC ${method} returned no result`);
  }
  return response.result;
}

async function verifyRpcGenesis(url, budget) {
  if ((verifiedGenesisByRpc.get(url) ?? 0) > Date.now()) return SOLANA_MAINNET_GENESIS_HASH;
  const method = "getGenesisHash";
  const response = await postRpc(url, { jsonrpc: "2.0", id: 1, method, params: [] }, budget);
  const genesisHash = readRpcResult(response, method);
  if (genesisHash !== SOLANA_MAINNET_GENESIS_HASH) {
    throw rpcError("Unexpected Solana genesis hash; Mainnet required", 503, "WRONG_SOLANA_NETWORK");
  }
  verifiedGenesisByRpc.set(url, Date.now() + 600_000);
  return genesisHash;
}

export async function rpcCall(method, params = [], env = {}, { batch = false, budget, reserveForSingles = 0 } = {}) {
  let lastErr;
  let batchRejection;
  let rateLimitErr;
  for (const url of resolveMainnetRpcUrls(env)) {
    if (batchRejection && reserveForSingles) {
      const genesisCost = (verifiedGenesisByRpc.get(url) ?? 0) > Date.now() ? 0 : 1;
      if (budget.remaining < reserveForSingles + genesisCost + 1) break;
    }
    try {
      const genesisHash = await verifyRpcGenesis(url, budget);
      if (method === "getGenesisHash") return { result: genesisHash, rpcUrl: url };
      if (!batch) {
        const response = await postRpc(url, { jsonrpc: "2.0", id: 1, method, params }, budget);
        return { result: readRpcResult(response, method), rpcUrl: url };
      }

      const calls = params.map((item, index) => ({ jsonrpc: "2.0", id: index + 1, method, params: item }));
      const response = await postRpc(url, calls, budget);
      if (!Array.isArray(response) || (response.length > 0 && response.every((item) =>
        [-32600, -32601].includes(item?.error?.code)
      ))) {
        throw rpcError("Solana RPC rejected the JSON-RPC batch", 503, "RPC_BATCH_UNSUPPORTED");
      }
      const byId = new Map(response.map((item) => [item?.id, item]));
      if (response.length !== byId.size || byId.size !== calls.length || calls.some(({ id }) => !byId.has(id))) {
        throw rpcError("Solana RPC returned incomplete or duplicate batch response IDs");
      }
      return { result: calls.map(({ id }) => readRpcResult(byId.get(id), method)), rpcUrl: url };
    } catch (err) {
      if (err?.code === "RPC_REQUEST_BUDGET_EXHAUSTED") throw rateLimitErr || err;
      if (err?.code === "RPC_BATCH_UNSUPPORTED") batchRejection = err;
      if (err?.code === "RPC_RATE_LIMITED" && (!rateLimitErr || err.retryAfter > rateLimitErr.retryAfter)) {
        rateLimitErr = err;
      }
      lastErr = err instanceof UpstreamError ? err : rpcError("Could not reach Solana RPC");
    }
  }
  throw rateLimitErr || batchRejection || lastErr || rpcError("Solana Mainnet RPC unavailable");
}

export async function assertSolanaMainnet(env = {}) {
  const { result: genesisHash, rpcUrl } = await rpcCall("getGenesisHash", [], env);
  return { genesisHash, rpcUrl };
}

/** Fetch and fail-closed validate a transferable SPL mint from Solana Mainnet. */
export async function verifySplMintOnChain(mintAddress, env = {}) {
  if (!isValidSolanaAddress(mintAddress)) throw new UpstreamError("Invalid Solana mint address", { status: 400, code: "INVALID_MINT" });
  const { result: account } = await rpcCall("getAccountInfo", [mintAddress, { encoding: "jsonParsed", commitment: "confirmed" }], env);
  const info = account?.value;
  if (!info || ![SPL_TOKEN_PROGRAM_ID, SPL_TOKEN_2022_PROGRAM_ID].includes(info.owner)) {
    throw new UpstreamError("Mint account is missing or not owned by a supported SPL token program", { status: 400, code: "INVALID_MINT" });
  }
  const parsed = info.data?.parsed;
  const mint = parsed?.info;
  if (parsed?.type !== "mint" || mint?.isInitialized !== true || !Number.isInteger(mint?.decimals) || mint.decimals < 0 || mint.decimals > 18 || !/^\d+$/.test(String(mint?.supply)) || BigInt(mint.supply) <= 0n) {
    throw new UpstreamError("On-chain account is not a valid initialized mint", { status: 400, code: "INVALID_MINT" });
  }
  if (info.owner === SPL_TOKEN_2022_PROGRAM_ID) {
    const extensions = mint.extensions;
    if (!Array.isArray(extensions) && info.space !== 82) throw new UpstreamError("Token-2022 extensions are unavailable or malformed; mint is not approved for exact bill settlement", { status: 400, code: "UNSUPPORTED_TOKEN_EXTENSION" });
    // Only metadata extensions are accepted; unknown and transfer-affecting
    // extensions fail closed.
    const metadataOnlyExtensions = new Set(["metadatapointer", "tokenmetadata", "grouppointer", "groupmemberpointer", "tokengroup", "tokengroupmember"]);
    for (const ext of extensions || []) {
      const type = String(ext?.extension ?? ext?.type ?? "").trim().toLowerCase().replace(/[-_\s]/g, "");
      if (!type) throw new UpstreamError("Token-2022 extension data is malformed", { status: 400, code: "UNSUPPORTED_TOKEN_EXTENSION" });
      if (!metadataOnlyExtensions.has(type)) {
        throw new UpstreamError(`Token-2022 ${type} extension is not approved for exact bill settlement`, { status: 400, code: "UNSUPPORTED_TOKEN_EXTENSION" });
      }
    }
  }
  return { mint: mintAddress, symbol: null, name: null, decimals: mint.decimals, supply: String(mint.supply), tokenProgram: info.owner };
}

export async function fetchTokenAccountRentLamports(env = {}) {
  if (tokenAccountRent && tokenAccountRent.expiresAt > Date.now()) return tokenAccountRent.lamports;
  const { result } = await rpcCall("getMinimumBalanceForRentExemption", [165], env);
  if (!Number.isSafeInteger(result) || result <= 0) {
    throw rpcError("Solana RPC returned invalid token account rent", 502, "INVALID_TOKEN_ACCOUNT_RENT");
  }
  tokenAccountRent = { lamports: result, expiresAt: Date.now() + 600_000 };
  return result;
}

async function rpcBatch(method, params, env, options, {
  requireBatch = false,
  minimumResults = params.length,
  preserveSingles = false,
} = {}) {
  if (requireBatch && options.batchRejection) throw options.batchRejection;
  const results = [];
  for (let offset = 0; offset < params.length; offset += 25) {
    if (options.budget.remaining === 0 && results.length >= minimumResults) break;
    const chunk = params.slice(offset, offset + 25);
    if (chunk.length > 1 && !options.batchRejection) {
      try {
        const { result } = await rpcCall(method, chunk, env, {
          batch: true,
          budget: options.budget,
          reserveForSingles: preserveSingles ? minimumResults - results.length : 0,
        });
        results.push(...result);
        continue;
      } catch (err) {
        if (err.code === "RPC_REQUEST_BUDGET_EXHAUSTED" && results.length >= minimumResults) return results;
        if (err.code !== "RPC_BATCH_UNSUPPORTED") throw err;
        options.batchRejection = err;
        if (requireBatch) throw err;
      }
    }
    for (const item of chunk) {
      if (options.budget.remaining === 0 && results.length >= minimumResults) return results;
      try {
        const { result } = await rpcCall(method, item, env, { budget: options.budget });
        results.push(result);
      } catch (err) {
        if (err.code === "RPC_REQUEST_BUDGET_EXHAUSTED" && results.length >= minimumResults) return results;
        throw err;
      }
    }
  }
  return results;
}

/**
 * Build (and optionally simulate) a real Solana Mainnet Blink TX:
 * - Native SOL: SystemProgram.Transfer + reference + SPL Memo v2
 * - SPL Token (USDC/USDT/JUP/BONK/PYTH): on-chain mint check + ATA check + optional CreateAtaIdempotent + real SPL TransferChecked + reference + SPL Memo v2
 */
export async function buildLiveSplitBlinkTx({
  payerBase58,
  recipientBase58,
  mintBase58 = null,
  decimals = 9,
  amountAtomic,
  referenceBase58 = null,
  memoText,
  simulate = false,
  env = {},
}) {
  if (!isValidSolanaAddress(payerBase58) || !isValidSolanaAddress(recipientBase58)) {
    throw new UpstreamError("Invalid Solana payer or recipient address", { status: 400, code: "INVALID_ADDRESS" });
  }
  if (payerBase58 === recipientBase58) {
    throw new UpstreamError("Payer wallet cannot be the same as the recipient wallet.", {
      status: 400,
      code: "SELF_PAYMENT_NOT_ALLOWED",
    });
  }

  const { genesisHash } = await assertSolanaMainnet(env);

  let tokenProgramBase58 = SPL_TOKEN_PROGRAM_ID;
  let resolvedDecimals = Number(decimals);
  let createRecipientAta = false;

  if (mintBase58) {
    const verifiedMint = await verifySplMintOnChain(mintBase58, env);
    tokenProgramBase58 = verifiedMint.tokenProgram;
    resolvedDecimals = verifiedMint.decimals;

    const destAta = await deriveAssociatedTokenAddress(recipientBase58, mintBase58, tokenProgramBase58);
    const destInfo = await rpcCall(
      "getAccountInfo",
      [destAta, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }],
      env
    );
    createRecipientAta = !destInfo.result?.value;
  }

  const ataCreationRentLamports = createRecipientAta ? await fetchTokenAccountRentLamports(env) : 0;
  const bh = await rpcCall("getLatestBlockhash", [{ commitment: "finalized" }], env);
  const recentBlockhash = bh.result?.value?.blockhash;
  if (!recentBlockhash) {
    throw new UpstreamError("Could not fetch Solana Mainnet recent blockhash", { status: 503, provider: "SolanaRPC" });
  }

  const tx = await buildUnsignedSplitPayTx({
    payerBase58,
    recipientBase58,
    mintBase58,
    decimals: resolvedDecimals,
    amountAtomic,
    tokenProgramBase58,
    createRecipientAta,
    referenceBase58,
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
    const val = sim.result?.value;
    if (!val || typeof val !== "object" || !Object.hasOwn(val, "err")) {
      throw new UpstreamError("Solana Mainnet simulateTransaction returned malformed response (missing value.err)", {
        status: 503,
        code: "SIMULATION_MALFORMED",
        provider: "SolanaRPC",
      });
    }
    simulation = {
      ok: val.err === null,
      err: val.err,
      unitsConsumed: val.unitsConsumed ?? null,
      logs: Array.isArray(val.logs) ? val.logs : [],
    };
  }

  return {
    network: "solana-mainnet-beta",
    caip2: SOLANA_MAINNET_CAIP2,
    genesisHash,
    recentBlockhash,
    lastValidBlockHeight: bh.result?.value?.lastValidBlockHeight ?? null,
    ...tx,
    ataCreationRentLamports,
    ataCreationRentSol: Number((ataCreationRentLamports / 1e9).toFixed(9)),
    simulation,
  };
}

/**
 * Resolve account indices in the order used by compiled Solana instructions.
 */
function extractTransactionAccountKeys(tx) {
  const staticKeys = (tx?.transaction?.message?.accountKeys || []).map((k) =>
    typeof k === "string" ? k : String(k?.pubkey || "")
  );
  const loadedWritable = tx?.meta?.loadedAddresses?.writable || [];
  const loadedReadonly = tx?.meta?.loadedAddresses?.readonly || [];
  return [...staticKeys, ...loadedWritable, ...loadedReadonly];
}

function referencedTransferAmount(tx, { recipient, mint, reference }) {
  const keys = extractTransactionAccountKeys(tx);
  if (!keys.includes(reference)) return null;
  const instructions = [
    ...(tx.transaction.message.instructions ?? []),
    ...(tx.meta?.innerInstructions ?? []).flatMap((group) => group.instructions),
  ];
  const tokenDestinations = new Set(mint ? [
    ...(tx.meta?.preTokenBalances ?? []),
    ...(tx.meta?.postTokenBalances ?? []),
  ].filter((balance) => balance.owner === recipient && balance.mint === mint)
    .map((balance) => keys[balance.accountIndex]).filter(Boolean) : []);

  let total = null;
  for (const ix of instructions) {
    if (!Array.isArray(ix?.accounts)) continue;
    const programId = keys[ix.programIdIndex] ?? ix.programId;
    if (mint ? programId !== SPL_TOKEN_PROGRAM_ID && programId !== SPL_TOKEN_2022_PROGRAM_ID
      : programId !== SYSTEM_PROGRAM_ID) continue;
    const accounts = ix.accounts.map((account) => Number.isInteger(account) ? keys[account] : account);

    let checked = false;
    let amount;
    if (ix.parsed) {
      const { type, info } = ix.parsed;
      checked = Boolean(mint) && type === "transferChecked";
      if (type !== "transfer" && !checked) continue;
      if (info?.destination !== accounts[checked ? 2 : 1] || (checked && info?.mint !== mint)) continue;
      const raw = mint ? (checked ? info?.tokenAmount?.amount : info?.amount) : info?.lamports;
      if (!(typeof raw === "string" ? /^\d+$/.test(raw) : Number.isSafeInteger(raw) && raw >= 0)) continue;
      amount = BigInt(raw);
      if (amount > 0xffffffffffffffffn) continue;
    } else {
      let data;
      try {
        data = decodeBase58(ix.data);
      } catch {
        continue;
      }
      const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
      if (!mint) {
        if (data.length !== 12 || view.getUint32(0, true) !== 2) continue;
        amount = view.getBigUint64(4, true);
      } else {
        checked = data[0] === 12;
        if (!(checked ? data.length === 10 : data[0] === 3 && data.length === 9)) continue;
        amount = view.getBigUint64(1, true);
      }
    }

    const mandatoryCount = mint ? (checked ? 4 : 3) : 2;
    const mandatory = accounts.slice(0, mandatoryCount);
    if (mandatory.includes(reference) || !mandatory.every(Boolean) || !accounts.slice(mandatoryCount).includes(reference)) continue;
    const destination = accounts[checked ? 2 : 1];
    if (mint ? !tokenDestinations.has(destination) || (checked && accounts[1] !== mint) : destination !== recipient) continue;
    total = (total ?? 0n) + amount;
  }
  return total;
}

/**
 * Compute exact BigInt atomic amount credited to `recipient` for native SOL (`mint === null`)
 * or a specific SPL `mint` from a finalized transaction's pre/post balances.
 */
export function computeObservedRecipientCredit(tx, { recipient, mint = null }) {
  const meta = tx?.meta;
  if (!meta || meta.err !== null) return { ok: false, reason: "Transaction failed on-chain (meta.err !== null)", observedAtomic: 0n };

  if (!mint) {
    const keys = extractTransactionAccountKeys(tx);
    const idx = keys.indexOf(recipient);
    if (idx < 0) return { ok: false, reason: "Recipient address not present in transaction accounts", observedAtomic: 0n };
    const pre = meta.preBalances?.[idx];
    const post = meta.postBalances?.[idx];
    const isLamportBalance = (value) => typeof value === "string"
      ? /^\d+$/.test(value)
      : Number.isSafeInteger(value) && value >= 0;
    if (!isLamportBalance(pre) || !isLamportBalance(post)) {
      return { ok: false, reason: "Missing or inexact SOL lamport balance", observedAtomic: 0n };
    }
    const delta = BigInt(post) - BigInt(pre);
    if (delta <= 0n) return { ok: false, reason: "Recipient received zero or negative net SOL lamports", observedAtomic: delta };
    return { ok: true, reason: null, observedAtomic: delta };
  }

  const matchingBalances = (balances) => new Map((balances || [])
    .filter((b) => b?.owner === recipient && b?.mint === mint)
    .map((b) => [b.accountIndex, BigInt(b?.uiTokenAmount?.amount ?? "0")]));
  const pre = matchingBalances(meta.preTokenBalances);
  const post = matchingBalances(meta.postTokenBalances);
  const accounts = new Set([...pre.keys(), ...post.keys()]);
  let totalDelta = 0n;
  for (const account of accounts) {
    totalDelta += (post.get(account) ?? 0n) - (pre.get(account) ?? 0n);
  }
  if (!accounts.size) {
    return { ok: false, reason: `No SPL token balance change found for recipient ${recipient} and mint ${mint}`, observedAtomic: 0n };
  }
  if (totalDelta <= 0n) {
    return { ok: false, reason: "Recipient SPL token net balance delta is <= 0", observedAtomic: totalDelta };
  }
  return { ok: true, reason: null, observedAtomic: totalDelta };
}

/**
 * Pure deterministic group settlement reconciler over finalized transactions.
 * Enforces:
 *   1. `meta.err === null`
 *   2. Duplicate-signature lock (1 signature can NEVER settle 2 members!)
 *   3. Member's unique Solana Pay `reference` key present on the payment transfer
 *   4. Exact `recipient` + exact `mint` + `observedAtomic >= expectedAtomic` (BigInt)
 */
export function reconcileFinalizedTransactions({
  billId = "bill",
  recipient,
  mint = null,
  decimals = 6,
  members = [],
  transactionsBySignature = new Map(),
  candidateSignaturesByMember = new Map(),
}) {
  const evidenceBySignature = new Map();
  const candidatesByMember = members.map((member) => {
    const expected = BigInt(member.expectedAtomic);
    const signatures = [...new Set(candidateSignaturesByMember.get(member.memberIndex) || [])].sort();
    return signatures.map((signature) => {
      if (!evidenceBySignature.has(signature)) {
        const tx = transactionsBySignature.get(signature);
        evidenceBySignature.set(signature, tx ? {
          tx,
          credit: computeObservedRecipientCredit(tx, { recipient, mint }),
        } : null);
      }
      const evidence = evidenceBySignature.get(signature);
      let reason = null;
      let observedAtomic = 0n;
      if (!evidence) {
        reason = "Transaction not found at finalized commitment";
      } else if (evidence.tx.meta?.err !== null) {
        reason = "Transaction failed on-chain (meta.err !== null)";
      } else {
        const referencedAtomic = referencedTransferAmount(evidence.tx, { recipient, mint, reference: member.reference });
        if (referencedAtomic === null) {
          reason = `Missing payment transfer carrying member Solana Pay reference (${member.reference})`;
        } else if (!evidence.credit.ok) {
          reason = evidence.credit.reason;
        } else {
          const netAtomic = evidence.credit.observedAtomic;
          observedAtomic = netAtomic < referencedAtomic ? netAtomic : referencedAtomic;
          if (observedAtomic < expected) {
            reason = `Underpaid: observed ${observedAtomic} < expected ${expected} atomic units`;
          }
        }
      }
      return { signature, reason, observedAtomic };
    });
  });

  const ownerBySignature = new Map();
  const matchedByMember = new Map();
  function augment(index, visited) {
    for (const candidate of candidatesByMember[index]) {
      const { signature, reason } = candidate;
      if (reason || visited.has(signature)) continue;
      visited.add(signature);
      const owner = ownerBySignature.get(signature);
      if (owner === undefined || augment(owner, visited)) {
        ownerBySignature.set(signature, index);
        matchedByMember.set(index, candidate);
        return true;
      }
    }
    return false;
  }
  members.forEach((_, index) => augment(index, new Set()));

  const paidCount = matchedByMember.size;
  let expectedAtomicTotal = 0n;
  let paidAtomicTotal = 0n;
  let remainingAtomic = 0n;
  let overpaidAtomicTotal = 0n;
  const reconciledMembers = members.map((member, index) => {
    const expected = BigInt(member.expectedAtomic);
    expectedAtomicTotal += expected;
    const match = matchedByMember.get(index);
    let settlement = null;
    if (match) {
      const { signature, observedAtomic } = match;
      const { tx } = evidenceBySignature.get(signature);
      const overpaidAtomic = observedAtomic - expected;
      paidAtomicTotal += observedAtomic;
      overpaidAtomicTotal += overpaidAtomic;
      settlement = {
        signature,
        slot: tx.slot ?? null,
        blockTimeIso: tx.blockTime ? new Date(tx.blockTime * 1000).toISOString() : null,
        observedAtomic: observedAtomic.toString(),
        overpaidAtomic: overpaidAtomic.toString(),
        explorerUrl: `https://solscan.io/tx/${signature}`,
      };
    } else {
      remainingAtomic += expected;
    }
    const rejectedCandidates = candidatesByMember[index].flatMap((candidate) => {
      const owner = ownerBySignature.get(candidate.signature);
      const reason = owner !== undefined && owner !== index
        ? "Duplicate transaction signature already credited to another member"
        : candidate.reason;
      return reason ? [{ signature: candidate.signature, reason }] : [];
    });
    return {
      memberIndex: member.memberIndex,
      label: member.label || `Friend #${member.memberIndex}`,
      reference: member.reference,
      expectedAtomic: expected.toString(),
      status: settlement ? "PAID" : "UNPAID",
      settlement,
      rejectedCandidates,
    };
  });

  return {
    billId,
    recipient,
    mint,
    decimals: Number(decimals),
    commitment: "finalized",
    paidCount,
    totalMembers: members.length,
    progressLabel: `Paid ${paidCount}/${members.length}`,
    allPaid: members.length > 0 && paidCount === members.length,
    expectedAtomicTotal: expectedAtomicTotal.toString(),
    paidAtomicTotal: paidAtomicTotal.toString(),
    remainingAtomicTotal: remainingAtomic.toString(),
    overpaidAtomicTotal: overpaidAtomicTotal.toString(),
    members: reconciledMembers,
    ownershipDisclosure: OWNERSHIP_DISCLOSURE,
  };
}

/**
 * Live finalized group settlement checker on Solana Mainnet RPC.
 * Looks up finalized signatures by each member's unique Solana Pay `reference` key
 * (or inspects explicitly supplied signatures) and enforces exact mint, recipient,
 * atomic amount, and duplicate-signature rejection.
 */
export async function verifyGroupSettlement({
  billId = "bill",
  recipient,
  mint = null,
  decimals = 6,
  members = [],
  env = {},
}) {
  if (!isValidSolanaAddress(recipient)) {
    throw new UpstreamError("Invalid Solana recipient address", { status: 400, code: "INVALID_RECIPIENT" });
  }
  if (mint !== null && mint !== "" && !isValidSolanaAddress(mint)) {
    throw new UpstreamError("Invalid SPL token mint address", { status: 400, code: "INVALID_MINT" });
  }
  if (!Array.isArray(members) || members.length === 0 || members.length > 50) {
    throw new UpstreamError("Provide 1-50 members with reference and expectedAtomic", { status: 400, code: "INVALID_MEMBERS" });
  }

  const tooManySignatures = () => new UpstreamError(`Provide at most ${MAX_EXPLICIT_SIGNATURES} signatures per member and ${MAX_EXPLICIT_SIGNATURES} unique explicit signatures per group`, {
    status: 400, code: "TOO_MANY_SIGNATURES",
  });
  const normalizedMembers = members.map((m, idx) => {
    const memberIndex = Number.isInteger(m?.memberIndex) ? m.memberIndex : idx + 1;
    const reference = String(m?.reference || "").trim();
    if (typeof m?.expectedAtomic !== "string") {
      throw new UpstreamError("expectedAtomic must be a decimal integer string", { status: 400, code: "INVALID_AMOUNT" });
    }
    const expectedStr = m.expectedAtomic.trim();
    if (!isValidSolanaAddress(reference)) {
      throw new UpstreamError(`Member #${memberIndex} has invalid Solana reference pubkey`, { status: 400, code: "INVALID_REFERENCE" });
    }
    if (!/^\d+$/.test(expectedStr) || BigInt(expectedStr) <= 0n) {
      throw new UpstreamError(`Member #${memberIndex} has invalid expectedAtomic`, { status: 400, code: "INVALID_AMOUNT" });
    }
    const explicitSigs = Array.isArray(m?.signatures)
      ? m.signatures
      : m?.signature
        ? [m.signature]
        : [];
    if (explicitSigs.length > MAX_EXPLICIT_SIGNATURES) throw tooManySignatures();
    for (const s of explicitSigs) {
      if (!isValidSolanaSignature(s)) {
        throw new UpstreamError(`Member #${memberIndex} has invalid Solana transaction signature`, { status: 400, code: "INVALID_SIGNATURE" });
      }
    }
    return {
      memberIndex,
      label: String(m?.label || `Friend #${memberIndex}`).slice(0, 32),
      reference,
      expectedAtomic: expectedStr,
      explicitSigs,
    };
  });

  if (new Set(normalizedMembers.map((m) => m.memberIndex)).size !== normalizedMembers.length) {
    throw new UpstreamError("Member indices must be unique", { status: 400, code: "INVALID_MEMBERS" });
  }
  const explicitSignatures = new Set(normalizedMembers.flatMap((m) => m.explicitSigs));
  if (explicitSignatures.size > MAX_EXPLICIT_SIGNATURES) throw tooManySignatures();

  const options = { budget: { remaining: 45 } };
  const fetchTransactions = (signatures, batchOptions) => rpcBatch("getTransaction", signatures.map((sig) =>
    [sig, { encoding: "json", commitment: "finalized", maxSupportedTransactionVersion: 1 }]
  ), env, options, batchOptions);
  // Check every supplied receipt before spending the remaining budget on discovery.
  const explicit = [...explicitSignatures];
  const explicitTransactions = await fetchTransactions(explicit, { preserveSingles: true });
  const transactionsBySignature = new Map(explicit.map((sig, index) => [sig, explicitTransactions[index]]));
  const lookupMembers = normalizedMembers.filter((m) => m.explicitSigs.length === 0);
  const signatureQuery = { commitment: "finalized", limit: 50 };
  const finalizedSignatures = (items) => {
    if (!Array.isArray(items)) throw rpcError("Solana RPC returned a malformed signature list");
    return items.filter((item) => item?.err === null && isValidSolanaSignature(item.signature))
      .map((item) => item.signature);
  };
  const candidateSignaturesByMember = new Map(normalizedMembers.map((m) => [m.memberIndex, m.explicitSigs]));
  let sharedSignatures = [];
  let historyTruncated = false;
  try {
    try {
      const signatureLists = await rpcBatch("getSignaturesForAddress", lookupMembers.map((m) =>
        [m.reference, signatureQuery]
      ), env, options, { requireBatch: lookupMembers.length > 10 });
      lookupMembers.forEach((m, index) => {
        candidateSignaturesByMember.set(m.memberIndex, finalizedSignatures(signatureLists[index]));
      });
    } catch (err) {
      if (err.code !== "RPC_BATCH_UNSUPPORTED") throw err;
      let target = recipient;
      if (mint) {
        const { result } = await rpcCall("getAccountInfo", [mint, {
          commitment: "finalized", encoding: "base64", dataSlice: { offset: 0, length: 0 },
        }], env, options);
        const tokenProgram = result?.value?.owner;
        if (tokenProgram !== SPL_TOKEN_PROGRAM_ID && tokenProgram !== SPL_TOKEN_2022_PROGRAM_ID) {
          throw new UpstreamError("SPL mint not found on Solana Mainnet", { status: 422, code: "INVALID_MINT" });
        }
        target = await deriveAssociatedTokenAddress(recipient, mint, tokenProgram);
      }
      const { result } = await rpcCall("getSignaturesForAddress", [target, signatureQuery], env, options);
      sharedSignatures = [...new Set(finalizedSignatures(result))];
    }
  } catch (err) {
    if (!explicit.length || err.code !== "RPC_REQUEST_BUDGET_EXHAUSTED") throw err;
    historyTruncated = true;
  }
  const discoveredSignatures = lookupMembers.flatMap((m) => candidateSignaturesByMember.get(m.memberIndex));
  const uniqueSignatures = [...new Set([...sharedSignatures, ...discoveredSignatures])]
    .filter((sig) => !explicitSignatures.has(sig));
  const transactions = await fetchTransactions(uniqueSignatures, { minimumResults: 0 });
  transactions.forEach((tx, index) => transactionsBySignature.set(uniqueSignatures[index], tx));
  historyTruncated ||= transactions.length < uniqueSignatures.length;
  if (historyTruncated) {
    for (const member of lookupMembers) {
      const signatures = candidateSignaturesByMember.get(member.memberIndex);
      candidateSignaturesByMember.set(member.memberIndex, signatures.filter((sig) => transactionsBySignature.has(sig)));
    }
  }
  if (sharedSignatures.length) {
    const sharedReceipts = sharedSignatures.filter((sig) => transactionsBySignature.get(sig));
    for (const member of lookupMembers) {
      candidateSignaturesByMember.set(member.memberIndex, sharedReceipts.filter((sig) =>
        referencedTransferAmount(transactionsBySignature.get(sig), { recipient, mint: mint || null, reference: member.reference }) !== null
      ));
    }
  }

  const settlement = reconcileFinalizedTransactions({
    billId,
    recipient,
    mint: mint || null,
    decimals,
    members: normalizedMembers,
    transactionsBySignature,
    candidateSignaturesByMember,
  });
  if (historyTruncated) settlement.historyTruncated = true;
  return settlement;
}

/**
 * Check recent finalized transactions for a recipient Solana wallet in plain English.
 */
export async function checkRecentPayments(recipientBase58, env = {}) {
  if (!isValidSolanaAddress(recipientBase58)) {
    throw new UpstreamError("Please enter a valid Solana wallet address.", { status: 400, code: "INVALID_ADDRESS" });
  }
  const [bal, sigs] = await Promise.all([
    rpcCall("getBalance", [recipientBase58, { commitment: "finalized" }], env),
    rpcCall("getSignaturesForAddress", [recipientBase58, { limit: 6, commitment: "finalized" }], env),
  ]);
  const balance = bal.result?.value;
  if (typeof balance !== "number" || !Number.isSafeInteger(balance) || balance < 0 || !Array.isArray(sigs.result)) {
    throw rpcError("Solana RPC returned malformed wallet receipt response", 503, "RPC_UNAVAILABLE");
  }
  return {
    wallet: recipientBase58,
    commitment: "finalized",
    slot: bal.result?.context?.slot ?? null,
    solBalance: Number((balance / 1e9).toFixed(6)),
    recentTransactions: sigs.result.map((s) => ({
      signature: s.signature,
      slot: s.slot,
      status: s.err ? "Failed" : "Finalized",
      memo: s.memo || null,
      blockTimeIso: s.blockTime ? new Date(s.blockTime * 1000).toISOString() : null,
      explorerUrl: `https://solscan.io/tx/${s.signature}`,
    })),
    ownershipDisclosure: OWNERSHIP_DISCLOSURE,
  };
}
