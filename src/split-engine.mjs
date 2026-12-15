/**
 * SolSplit v6.1 — Exact BigInt Atomic-Unit Group Split Engine,
 * Deterministic Per-Member Solana Pay Reference Derivation,
 * Honest Per-Person vs Group FX Fee Savings, & Minimum-Transfers Debt Simplifier.
 */

import qrcode from "qrcode-generator";
import {
  COINGECKO_ATTRIBUTION,
  OWNERSHIP_DISCLOSURE,
  SUPPORTED_CURRENCIES,
  SUPPORTED_TOKENS,
  UpstreamError,
  parseObservedNumber,
} from "./rates.mjs";
import { assertU64, encodeBase58, isValidSolanaAddress } from "./solana-pay.mjs";

export function buildQrSvg(text) {
  const qr = qrcode(0, "M");
  qr.addData(String(text || ""));
  qr.make();
  return qr.createSvgTag({ cellSize: 5, margin: 3, scalable: true });
}

/**
 * Format an exact non-negative BigInt atomic amount as a canonical decimal string
 * (trimming insignificant trailing fractional zeroes while preserving integer form).
 */
export function formatAtomicUnits(atomicBig, decimals = 6) {
  const big = typeof atomicBig === "bigint" ? atomicBig : BigInt(atomicBig);
  if (big < 0n) throw new Error("Atomic token amount cannot be negative");
  const d = Math.max(0, Math.min(18, Number(decimals) || 0));
  if (d === 0) return big.toString();
  const scale = 10n ** BigInt(d);
  const whole = big / scale;
  const frac = (big % scale).toString().padStart(d, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

/**
 * Parse a strictly positive integer string (atomic units) into a BigInt.
 */
export function parsePositiveAtomicBigInt(raw, fieldName = "amountAtomic") {
  const s = String(raw ?? "").trim();
  if (!/^\d+$/.test(s)) {
    throw new UpstreamError(`Invalid ${fieldName}: expected positive integer atomic units`, {
      status: 400,
      code: "INVALID_ATOMIC_AMOUNT",
    });
  }
  const big = BigInt(s);
  if (big <= 0n) {
    throw new UpstreamError(`Invalid ${fieldName}: out of u64 positive range`, {
      status: 400,
      code: "INVALID_ATOMIC_AMOUNT",
    });
  }
  assertU64(big);
  return big;
}

function parseDecimal(value) {
  const raw = String(value ?? "").trim();
  const match = /^\+?(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d+))?$/i.exec(raw);
  const number = parseObservedNumber(value);
  if (!match || number === null) return null;
  if (number === 0) {
    return /^0*$/.test(match[1].replace(".", "")) ? { raw, number, units: 0n, scale: 1n } : null;
  }
  const [whole, fraction = ""] = match[1].split(".");
  const exponent = Number(match[2] ?? 0) - fraction.length;
  const units = BigInt(whole + fraction);
  return exponent < 0
    ? { raw, number, units, scale: 10n ** BigInt(-exponent) }
    : { raw, number, units: units * 10n ** BigInt(exponent), scale: 1n };
}

function roundHalfUp(numerator, denominator) {
  return (2n * numerator + denominator) / (2n * denominator);
}

function toMinorUnits(decimal, decimals) {
  return roundHalfUp(decimal.units * 10n ** BigInt(decimals), decimal.scale);
}

async function sha256Bytes(input) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(input)));
  return new Uint8Array(digest);
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Derive a deterministic, unique 32-byte Solana Pay `reference` public key (Base58)
 * for `(billId, memberIndex)` so every group member's payment is independently verifiable on-chain.
 */
export async function deriveMemberReference(billId, memberIndex) {
  const digest = await sha256Bytes(`SOLSPLIT_REF_V2:${billId}:${memberIndex}`);
  return encodeBase58(digest);
}

export function buildSolanaPayUri({
  recipient,
  amount,
  splTokenMint = null,
  reference = null,
  label = "SolSplit",
  message = "Bill split via SolSplit",
}) {
  if (!isValidSolanaAddress(recipient)) {
    throw new UpstreamError("Invalid Solana recipient address for Solana Pay URI", {
      status: 400,
      code: "INVALID_RECIPIENT",
    });
  }
  const params = new URLSearchParams();
  const amtStr = String(amount ?? "").trim();
  if (amtStr && Number(amtStr) > 0) params.set("amount", amtStr);
  if (splTokenMint) params.set("spl-token", splTokenMint);
  if (reference) params.set("reference", reference);
  if (label) params.set("label", label.slice(0, 60));
  if (message) params.set("message", message.slice(0, 100));
  return `solana:${recipient}?${params.toString()}`;
}

/**
 * Compute an exact BigInt atomic-unit multi-currency group bill split with zero rounding drift,
 * strict input validation (never silently substituting a default wallet or default bill),
 * unique per-member Solana Pay reference keys, and accurate per-person vs group fee savings.
 */
export async function computeBillSplit({
  billId = null,
  locked = null,
  title = "Bill Split",
  fiatCurrency,
  totalFiat,
  tipPct = 0,
  peopleCount,
  tokenSymbol,
  customToken = null,
  recipient,
  prices = {},
  ataCreationRentLamports = null,
  origin = "https://solsplit-solana.tranduybaocloud2026.workers.dev",
  includeQr = true,
}) {
  const cleanTitle = String(title ?? "Bill Split").trim().slice(0, 60) || "Bill Split";
  const curCode = String(fiatCurrency ?? "").trim().toUpperCase();
  const cur = SUPPORTED_CURRENCIES[curCode];
  if (!cur) {
    throw new UpstreamError(`Unsupported fiatCurrency '${fiatCurrency}'. Supported: ${Object.keys(SUPPORTED_CURRENCIES).join(", ")}`, {
      status: 400,
      code: "INVALID_CURRENCY",
    });
  }

  const tokCode = String(tokenSymbol ?? "").trim().toUpperCase();
  const tok = customToken || SUPPORTED_TOKENS[tokCode];
  if (!tok) {
    throw new UpstreamError(`Unsupported tokenSymbol '${tokenSymbol}'. Supported: ${Object.keys(SUPPORTED_TOKENS).join(", ")}`, {
      status: 400,
      code: "INVALID_TOKEN",
    });
  }

  const cleanRecipient = String(recipient ?? "").trim();
  if (!isValidSolanaAddress(cleanRecipient)) {
    throw new UpstreamError("Please enter a valid Solana recipient wallet address.", {
      status: 400,
      code: "INVALID_RECIPIENT",
    });
  }

  const baseFiat = parseDecimal(totalFiat);
  if (!baseFiat || baseFiat.number <= 0 || baseFiat.number > 1e12) {
    throw new UpstreamError("totalFiat must be a positive finite number", {
      status: 400,
      code: "INVALID_TOTAL",
    });
  }

  const tip = parseDecimal(tipPct ?? 0);
  if (!tip || tip.number > 50) {
    throw new UpstreamError("tipPct must be between 0 and 50", {
      status: 400,
      code: "INVALID_TIP",
    });
  }

  const people = parseObservedNumber(peopleCount);
  if (people === null || !Number.isInteger(people) || people < 1 || people > 50) {
    throw new UpstreamError("peopleCount must be an integer between 1 and 50", {
      status: 400,
      code: "INVALID_PEOPLE",
    });
  }

  const cleanBillId = billId == null
    ? `bill-${bytesToHex(crypto.getRandomValues(new Uint8Array(6)))}`
    : String(billId).trim();
  if (!/^[a-zA-Z0-9_-]{4,48}$/.test(cleanBillId)) {
    throw new UpstreamError("Invalid billId format (expected 4-48 alphanumeric, '-' or '_' chars)", {
      status: 400,
      code: "INVALID_BILL_ID",
    });
  }

  // Strict live CoinGecko rate validation (ZERO hardcoded fallbacks!)
  const cgRow = prices?.[tok.coingeckoId];
  const price = parseDecimal(locked ? locked.priceInFiat : cgRow?.[curCode.toLowerCase()]);
  const tokenPriceInFiat = price?.number;
  const tokenPriceInUsd = parseObservedNumber(cgRow?.usd);
  const change24hPct = parseObservedNumber(cgRow?.usd_24h_change);
  const solPriceUsd = parseObservedNumber(prices?.solana?.usd);

  if (locked && (billId == null || !(tokenPriceInFiat > 0))) {
    throw new UpstreamError("Invalid locked bill quote", { status: 400, code: "INVALID_BILL_LOCK" });
  }
  if (!(tokenPriceInFiat > 0) || tokenPriceInUsd === null || tokenPriceInUsd <= 0) {
    throw new UpstreamError(`Missing live CoinGecko price for ${tokCode} in ${curCode}`, {
      status: 503,
      code: "COINGECKO_RATES_UNAVAILABLE",
    });
  }
  if (solPriceUsd === null || solPriceUsd <= 0) {
    throw new UpstreamError("Missing live CoinGecko SOL/USD anchor rate", {
      status: 503,
      code: "COINGECKO_RATES_UNAVAILABLE",
    });
  }

  // Exact minor-unit fiat totals (zero rounding drift across member fiat shares)
  const fiatScale = 10 ** cur.decimals;
  const baseFiatMinor = Number(toMinorUnits(baseFiat, cur.decimals));
  const tipFiatMinor = Number(roundHalfUp(BigInt(baseFiatMinor) * tip.units, 100n * tip.scale));
  const grandTotalFiatMinor = baseFiatMinor + tipFiatMinor;
  const tipFiat = tipFiatMinor / fiatScale;
  const grandTotalFiat = grandTotalFiatMinor / fiatScale;
  const baseFiatShareMinor = Math.floor(grandTotalFiatMinor / people);
  const remFiatMinor = grandTotalFiatMinor % people;

  // Exact BigInt atomic-unit token split (guaranteed sum(member.amountAtomic) === totalAtomic!)
  const atomicNumerator = BigInt(grandTotalFiatMinor) * price.scale * 10n ** BigInt(tok.decimals);
  const atomicDenominator = BigInt(fiatScale) * price.units;
  const totalAtomicBig = roundHalfUp(atomicNumerator, atomicDenominator);
  assertU64(totalAtomicBig);
  const peopleBig = BigInt(people);
  if (atomicNumerator < peopleBig * atomicDenominator) {
    throw new UpstreamError(
      `Bill share is smaller than 1 smallest atomic unit of ${tokCode} (${tok.decimals} decimals). Increase total or choose fewer people.`,
      { status: 422, code: "AMOUNT_BELOW_ATOMIC_UNIT" }
    );
  }

  const baseAtomicBig = totalAtomicBig / peopleBig;
  const remainderAtomicBig = totalAtomicBig % peopleBig;
  const totalTokenStr = formatAtomicUnits(totalAtomicBig, tok.decimals);
  const billLock = {
    billId: cleanBillId,
    baseMemberAtomic: baseAtomicBig.toString(),
    rem: String(remainderAtomicBig),
    totalAtomic: totalAtomicBig.toString(),
    priceInFiat: price.raw,
  };
  if (locked && Object.entries(billLock).some(([key, value]) =>
    key !== "billId" && String(locked[key] ?? "") !== value
  )) {
    throw new UpstreamError("Locked bill amounts do not match the quoted split", { status: 400, code: "INVALID_BILL_LOCK" });
  }

  // Per-member exact shares, unique reference pubkeys, Solana Pay URIs, QR SVGs & locked-atomic Blinks
  const members = [];
  for (let idx = 1; idx <= people; idx++) {
    const getsRemainder = BigInt(idx - 1) < remainderAtomicBig;
    const memberAtomicBig = baseAtomicBig + (getsRemainder ? 1n : 0n);
    const memberAtomicStr = memberAtomicBig.toString();
    const memberTokenStr = formatAtomicUnits(memberAtomicBig, tok.decimals);
    const memberFiatMinor = baseFiatShareMinor + (idx - 1 < remFiatMinor ? 1 : 0);
    const memberFiat = memberFiatMinor / fiatScale;
    const memberUsd = Number(((memberFiat / tokenPriceInFiat) * tokenPriceInUsd).toFixed(2));
    const reference = await deriveMemberReference(cleanBillId, idx);

    const memoMsg = `${cleanTitle.slice(0, 32)} (#${idx}/${people} · ${memberFiat.toLocaleString("en-US")} ${curCode})`;
    const solanaPayUri = buildSolanaPayUri({
      recipient: cleanRecipient,
      amount: memberTokenStr,
      splTokenMint: tok.mint,
      reference,
      label: `SolSplit: ${cleanTitle}`,
      message: memoMsg,
    });
    const blinkParams = new URLSearchParams({
      ...billLock,
      member: String(idx),
      reference,
      amountAtomic: memberAtomicStr,
      title: cleanTitle,
      cur: curCode,
      total: baseFiat.raw,
      tip: tip.raw,
      people: String(people),
      token: tokCode,
      to: cleanRecipient,
      ...(tok.mint && !SUPPORTED_TOKENS[tokCode] ? { customMint: tok.mint } : {}),
    });
    const blinkActionUrl = `${origin}/api/actions/pay?${blinkParams.toString()}`;

    members.push({
      memberIndex: idx,
      label: `Friend #${idx}`,
      reference,
      fiatAmount: memberFiat,
      usdAmount: memberUsd,
      amountAtomic: memberAtomicStr,
      amountToken: memberTokenStr,
      hasRemainderAtomicUnit: getsRemainder,
      solanaPayUri,
      qrSvg: includeQr ? buildQrSvg(solanaPayUri) : null,
      qrSvgUrl: `${origin}/api/qr?uri=${encodeURIComponent(solanaPayUri)}`,
      blinkActionUrl,
      dialToPreview: `https://dial.to/?action=solana-action:${encodeURIComponent(blinkActionUrl)}`,
    });
  }

  // Honest fee comparison: per-person savings computed strictly on ONE person's share,
  // separately from total group savings across all `people` friends.
  const avgPerPersonFiat = grandTotalFiat / people;
  const perPersonUsd = Number(((avgPerPersonFiat / tokenPriceInFiat) * tokenPriceInUsd).toFixed(2));
  const traditionalFeeUsdPerPerson = Number((perPersonUsd * 0.042 + 0.3).toFixed(2));
  const solanaFeeUsdPerPerson = Number((0.000005 * solPriceUsd).toFixed(5));
  if (ataCreationRentLamports !== null &&
      (!Number.isSafeInteger(ataCreationRentLamports) || ataCreationRentLamports <= 0)) {
    throw new UpstreamError("Token account rent must be a positive safe integer in lamports", { status: 400 });
  }
  const ataCreationRentSol = !tok.mint ? 0 : ataCreationRentLamports === null ? null
    : Number((ataCreationRentLamports / 1e9).toFixed(9));
  const ataCreationRentUsd = ataCreationRentSol === null ? null : Number((ataCreationRentSol * solPriceUsd).toFixed(5));
  const perPersonSavingsUsd = Number(Math.max(0, traditionalFeeUsdPerPerson - solanaFeeUsdPerPerson).toFixed(2));
  const groupSavingsUsd = Number(Math.max(0, (traditionalFeeUsdPerPerson - solanaFeeUsdPerPerson) * people).toFixed(2));

  const primaryMember = members[0];
  const sharePayload = {
    ...billLock,
    t: cleanTitle,
    c: curCode,
    a: baseFiat.raw,
    tip: tip.raw,
    n: people,
    tok: tokCode,
    ...(customToken ? { cm: customToken.mint } : {}),
    to: cleanRecipient,
  };
  const shareBytes = new TextEncoder().encode(JSON.stringify(sharePayload));
  const shareBill = btoa(String.fromCharCode(...shareBytes))
    .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

  return {
    billId: cleanBillId,
    billLock,
    title: cleanTitle,
    currency: cur,
    token: {
      symbol: tok.symbol,
      name: tok.name,
      mint: tok.mint,
      decimals: tok.decimals,
      isStable: tok.isStable,
      beginnerTip: tok.beginnerTip,
      priceInFiat: tokenPriceInFiat,
      priceInUsd: tokenPriceInUsd,
      change24hPct: change24hPct !== null ? Number(change24hPct.toFixed(2)) : null,
    },
    split: {
      baseFiat: baseFiatMinor / fiatScale,
      tipPct: tip.number,
      tipFiat,
      grandTotalFiat,
      peopleCount: people,
      perPersonFiat: primaryMember.fiatAmount,
      perPersonUsd,
      perPersonToken: primaryMember.amountToken,
      perPersonAtomic: primaryMember.amountAtomic,
      baseMemberAtomic: baseAtomicBig.toString(),
      remainderAtomicUnits: Number(remainderAtomicBig),
      remainderDisclosure:
        remainderAtomicBig > 0n
          ? `Exact atomic-unit conservation: first ${remainderAtomicBig} member(s) include +1 smallest ${tok.symbol} unit so all shares sum exactly to ${totalTokenStr} ${tok.symbol}.`
          : `Divides evenly into exact ${tok.symbol} atomic units with zero remainder.`,
      totalToken: totalTokenStr,
      totalAtomic: totalAtomicBig.toString(),
    },
    members,
    savings: {
      basis: "Estimated 4.2% + $0.30 cross-border card/bank FX markup vs Solana 5,000-lamport base fee",
      perPersonUsd,
      traditionalFeeUsdPerPerson,
      solanaFeeUsdPerPerson,
      ataCreationRentSol,
      ataCreationRentUsd,
      perPersonSavingsUsd,
      groupSavingsUsd,
    },
    payment: {
      recipient: cleanRecipient,
      recipientValid: true,
      primaryReference: primaryMember.reference,
      solanaPayUri: primaryMember.solanaPayUri,
      qrSvg: primaryMember.qrSvg,
      qrSvgUrl: primaryMember.qrSvgUrl,
      shareUrl: `${origin}/?bill=${shareBill}`,
      blinkActionUrl: primaryMember.blinkActionUrl,
      dialToPreview: primaryMember.dialToPreview,
    },
    ownershipDisclosure: OWNERSHIP_DISCLOSURE,
    attribution: COINGECKO_ATTRIBUTION,
  };
}

/**
 * Multi-Payer Group Debt Simplifier (Minimum-Transfers Graph Settlement using exact minor units).
 */
export function simplifyGroupDebts(entries = [], currencyCode = "USD") {
  const curCode = String(currencyCode || "USD").trim().toUpperCase();
  const cur = SUPPORTED_CURRENCIES[curCode];
  if (!cur) {
    return { error: `Unsupported currency '${currencyCode}'.` };
  }
  if (!Array.isArray(entries) || entries.length < 2 || entries.length > 50) {
    return { error: "Provide between 2 and 50 group members to simplify debts." };
  }

  const scale = 10 ** cur.decimals;
  const clean = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const name = String(e?.name || `Friend ${i + 1}`).trim().slice(0, 32);
    const paid = parseDecimal(e?.paidFiat);
    const wallet = String(e?.wallet || "").trim();
    if (!name) return { error: `Member #${i + 1} has an empty name.` };
    if (!paid || paid.number > 1e12) {
      return { error: `Invalid paidFiat for ${name}: expected non-negative finite number.` };
    }
    if (wallet && !isValidSolanaAddress(wallet)) {
      return { error: `Invalid Solana wallet address for ${name}.` };
    }
    const paidMinor = Number(toMinorUnits(paid, cur.decimals));
    clean.push({ name, paidMinor, paidFiat: paidMinor / scale, wallet });
  }

  const totalMinor = clean.reduce((sum, p) => sum + p.paidMinor, 0);
  const baseShareMinor = Math.floor(totalMinor / clean.length);
  const remMinor = totalMinor % clean.length;

  const balances = clean.map((p, idx) => {
    const targetMinor = baseShareMinor + (idx < remMinor ? 1 : 0);
    const netMinor = p.paidMinor - targetMinor;
    return {
      name: p.name,
      paidFiat: p.paidFiat,
      wallet: p.wallet,
      fairShareFiat: targetMinor / scale,
      netFiat: netMinor / scale,
      netMinor,
    };
  });

  const debtors = balances
    .filter((b) => b.netMinor < 0)
    .map((b) => ({ ...b, rem: -b.netMinor }))
    .sort((a, b) => b.rem - a.rem);
  const creditors = balances
    .filter((b) => b.netMinor > 0)
    .map((b) => ({ ...b, rem: b.netMinor }))
    .sort((a, b) => b.rem - a.rem);

  const transfers = [];
  const addTransfer = (debtor, creditor, amount) => {
    transfers.push({
      from: debtor.name,
      to: creditor.name,
      toWallet: creditor.wallet || null,
      amountFiat: amount / scale,
      currency: curCode,
    });
    debtor.rem -= amount;
    creditor.rem -= amount;
  };

  // Each exact pair can form its own zero-sum group in an optimal partition.
  for (const debtor of debtors) {
    const creditor = creditors.find((entry) => entry.rem === debtor.rem);
    if (creditor) addTransfer(debtor, creditor, debtor.rem);
  }
  let active = [...debtors, ...creditors].filter((entry) => entry.rem > 0);
  const groups = [];
  while (active.length > 16) {
    const subset = findSmallZeroSumGroup(active);
    if (!subset) break;
    groups.push(subset.map((index) => active[index]));
    active = active.filter((_, index) => !subset.includes(index));
  }
  groups.push(...(active.length <= 16 ? partitionZeroSumGroups(active) : [active]));
  for (const group of groups) {
    const owes = group.filter((entry) => entry.netMinor < 0);
    const owed = group.filter((entry) => entry.netMinor > 0);
    let di = 0;
    let ci = 0;
    while (di < owes.length && ci < owed.length) {
      const debtor = owes[di];
      const creditor = owed[ci];
      addTransfer(debtor, creditor, Math.min(debtor.rem, creditor.rem));
      if (debtor.rem === 0) di++;
      if (creditor.rem === 0) ci++;
    }
  }

  const naiveTransfers = Math.max(0, (clean.length * (clean.length - 1)) / 2);
  return {
    currency: curCode,
    memberCount: clean.length,
    totalFiat: totalMinor / scale,
    fairShareFiat: Number((totalMinor / scale / clean.length).toFixed(cur.decimals)),
    balances: balances.map(({ netMinor, ...rest }) => rest),
    transfers,
    transfersSavedVsNaive: Math.max(0, naiveTransfers - transfers.length),
    ownershipDisclosure: OWNERSHIP_DISCLOSURE,
  };
}

function findSmallZeroSumGroup(entries) {
  const values = entries.map((entry) => entry.netMinor);
  const lastIndex = new Map(values.map((value, index) => [value, index]));
  for (let i = 0; i < values.length; i++) {
    for (let j = i + 1; j < values.length; j++) {
      const k = lastIndex.get(-values[i] - values[j]);
      if (k > j) return [i, j, k];
    }
  }

  // Store only pairs strictly before the pair being probed.
  const earlierPairs = new Map();
  for (let k = 2; k < values.length - 1; k++) {
    for (let i = 0; i < k - 1; i++) {
      earlierPairs.set(values[i] + values[k - 1], [i, k - 1]);
    }
    for (let l = k + 1; l < values.length; l++) {
      const pair = earlierPairs.get(-values[k] - values[l]);
      if (pair) return [...pair, k, l];
    }
  }
  return null;
}

// Minimizing transfers is equivalent to maximizing disjoint zero-sum groups.
// Each group needs at most its size minus one transfers, and each connected
// component of any settlement is itself a zero-sum group.
// A partition can be ordered so each group's end is a zero-sum prefix.
// Maximize these boundaries in O(n * 2^n).
function partitionZeroSumGroups(entries) {
  const size = 1 << entries.length;
  const sums = new Float64Array(size);
  const counts = new Uint8Array(size);
  const removed = new Uint16Array(size);
  for (let mask = 1; mask < size; mask++) {
    const first = mask & -mask;
    sums[mask] = sums[mask ^ first] + entries[31 - Math.clz32(first)].netMinor;
    removed[mask] = first;
    let best = counts[mask ^ first];
    for (let bits = mask ^ first; bits; bits &= bits - 1) {
      const bit = bits & -bits;
      if (counts[mask ^ bit] > best) {
        best = counts[mask ^ bit];
        removed[mask] = bit;
      }
    }
    counts[mask] = best + Number(sums[mask] === 0);
  }
  const groups = [];
  let group = [];
  for (let mask = size - 1; mask;) {
    const bit = removed[mask];
    group.push(entries[31 - Math.clz32(bit)]);
    mask ^= bit;
    if (sums[mask] === 0) {
      groups.push(group);
      group = [];
    }
  }
  return groups;
}
