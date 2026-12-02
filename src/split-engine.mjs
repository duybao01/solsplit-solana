/**
 * Consumer Bill-Split Math, Bank-vs-Solana Fee Comparison, Solana Pay URI & Pure-SVG QR Builder.
 */

import qrcode from "qrcode-generator";
import { SUPPORTED_CURRENCIES, SUPPORTED_TOKENS } from "./rates.mjs";
import { isValidSolanaAddress } from "./solana-pay.mjs";

export function buildQrSvg(text) {
  const qr = qrcode(0, "M");
  qr.addData(String(text || ""));
  qr.make();
  // Returns a crisp standalone scalable SVG string with quiet-zone margin
  return qr.createSvgTag({ cellSize: 5, margin: 3, scalable: true });
}

export function buildSolanaPayUri({ recipient, amount, splTokenMint = null, label = "SolSplit", message = "Bill split via SolSplit" }) {
  const params = new URLSearchParams();
  if (Number(amount) > 0) params.set("amount", String(amount));
  if (splTokenMint) params.set("spl-token", splTokenMint);
  if (label) params.set("label", label.slice(0, 60));
  if (message) params.set("message", message.slice(0, 100));
  return `solana:${recipient}?${params.toString()}`;
}

export function computeBillSplit({
  title = "Dinner Split",
  fiatCurrency = "USD",
  totalFiat = 100,
  tipPct = 0,
  peopleCount = 4,
  tokenSymbol = "USDC",
  recipient = "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
  prices = {},
  origin = "https://solsplit-solana.tranduybaocloud2026.workers.dev",
}) {
  const curCode = SUPPORTED_CURRENCIES[String(fiatCurrency || "USD").toUpperCase()] ? String(fiatCurrency).toUpperCase() : "USD";
  const cur = SUPPORTED_CURRENCIES[curCode];
  const tokCode = SUPPORTED_TOKENS[String(tokenSymbol || "USDC").toUpperCase()] ? String(tokenSymbol).toUpperCase() : "USDC";
  const tok = SUPPORTED_TOKENS[tokCode];

  const cleanRecipient = isValidSolanaAddress(recipient) ? recipient.trim() : "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg";
  const baseFiat = Math.max(0.01, Number(totalFiat || 100));
  const tip = Math.max(0, Math.min(50, Number(tipPct || 0)));
  const people = Math.max(1, Math.min(50, Math.round(Number(peopleCount || 1))));

  const tipFiat = Number((baseFiat * (tip / 100)).toFixed(cur.decimals));
  const grandTotalFiat = Number((baseFiat + tipFiat).toFixed(cur.decimals));
  const perPersonFiat = Number((grandTotalFiat / people).toFixed(cur.decimals));

  const cgRow = prices?.[tok.coingeckoId] || {};
  const tokenPriceInFiat = Number(cgRow[curCode.toLowerCase()] || 0);
  const tokenPriceInUsd = Number(cgRow.usd || 0);
  const change24hPct = Number(cgRow.usd_24h_change || 0);
  const solPriceUsd = Number(prices?.solana?.usd || 72.5);

  if (tokenPriceInFiat <= 0) {
    throw new Error(`Missing live price for ${tokCode} in ${curCode}`);
  }

  const perPersonUsd = tokenPriceInUsd > 0 ? Number(((perPersonFiat / tokenPriceInFiat) * tokenPriceInUsd).toFixed(2)) : 0;
  const precision = tokCode === "BONK" ? 0 : tok.isStable ? 2 : 5;
  const perPersonToken = Number((perPersonFiat / tokenPriceInFiat).toFixed(precision));
  const totalToken = Number((grandTotalFiat / tokenPriceInFiat).toFixed(precision));

  // Everyday fee comparison: typical cross-border card/bank FX markup (~4.2% + $0.30) vs Solana 5,000 lamports
  const traditionalFeeUsdPerPerson = Number((perPersonUsd * 0.042 + 0.3).toFixed(2));
  const solanaFeeUsdPerPerson = Number((0.000005 * solPriceUsd).toFixed(5));
  const groupSavingsUsd = Number(Math.max(0, (traditionalFeeUsdPerPerson - solanaFeeUsdPerPerson) * people).toFixed(2));

  const memoMsg = `${title.slice(0, 36)} (${perPersonFiat.toLocaleString("en-US")} ${curCode} / ${people}p)`;
  const solanaPayUri = buildSolanaPayUri({
    recipient: cleanRecipient,
    amount: perPersonToken,
    splTokenMint: tok.mint,
    label: `SolSplit: ${title}`,
    message: memoMsg,
  });

  const qrSvg = buildQrSvg(solanaPayUri);
  const shareParams = new URLSearchParams({
    title,
    cur: curCode,
    total: String(baseFiat),
    tip: String(tip),
    people: String(people),
    token: tokCode,
    to: cleanRecipient,
  });
  const shareUrl = `${origin}/?${shareParams.toString()}`;
  const blinkActionUrl = `${origin}/api/actions/pay?${shareParams.toString()}`;

  return {
    title,
    currency: cur,
    token: {
      symbol: tok.symbol,
      name: tok.name,
      mint: tok.mint,
      isStable: tok.isStable,
      beginnerTip: tok.beginnerTip,
      priceInFiat: tokenPriceInFiat,
      priceInUsd: tokenPriceInUsd,
      change24hPct: Number(change24hPct.toFixed(2)),
    },
    split: {
      baseFiat,
      tipPct: tip,
      tipFiat,
      grandTotalFiat,
      peopleCount: people,
      perPersonFiat,
      perPersonUsd,
      perPersonToken,
      totalToken,
    },
    savings: {
      traditionalFeeUsdPerPerson,
      solanaFeeUsdPerPerson,
      groupSavingsUsd,
    },
    payment: {
      recipient: cleanRecipient,
      recipientValid: isValidSolanaAddress(recipient),
      solanaPayUri,
      qrSvg,
      shareUrl,
      blinkActionUrl,
      dialToPreview: `https://dial.to/?action=solana-action:${encodeURIComponent(blinkActionUrl)}`,
    },
  };
}

/**
 * Multi-Payer Group Debt Simplifier (Minimum-Transfers Graph Settlement).
 * Given a list of `{ name, paidFiat, wallet? }`, computes the exact minimum number
 * of Solana Pay settlement transfers required so every participant ends up even.
 */
export function simplifyGroupDebts(entries = [], currencyCode = "USD") {
  const clean = (Array.isArray(entries) ? entries : [])
    .map((e, i) => ({
      name: String(e?.name || `Friend ${i + 1}`).trim().slice(0, 32),
      paidFiat: Math.max(0, Number(e?.paidFiat || 0)),
      wallet: String(e?.wallet || "").trim(),
    }))
    .filter((e) => e.name.length > 0);

  if (clean.length < 2) {
    return { error: "Provide at least 2 group members to simplify debts." };
  }

  const totalFiat = Number(clean.reduce((a, b) => a + b.paidFiat, 0).toFixed(2));
  const fairShareFiat = Number((totalFiat / clean.length).toFixed(2));
  const balances = clean.map((p) => ({
    ...p,
    netFiat: Number((p.paidFiat - fairShareFiat).toFixed(2)),
  }));

  const debtors = balances.filter((b) => b.netFiat < -0.01).map((b) => ({ ...b, rem: -b.netFiat })).sort((a, b) => b.rem - a.rem);
  const creditors = balances.filter((b) => b.netFiat > 0.01).map((b) => ({ ...b, rem: b.netFiat })).sort((a, b) => b.rem - a.rem);

  const transfers = [];
  let di = 0;
  let ci = 0;
  while (di < debtors.length && ci < creditors.length) {
    const d = debtors[di];
    const c = creditors[ci];
    const amt = Number(Math.min(d.rem, c.rem).toFixed(2));
    if (amt > 0.01) {
      transfers.push({
        from: d.name,
        to: c.name,
        toWallet: c.wallet || null,
        amountFiat: amt,
        currency: String(currencyCode || "USD").toUpperCase(),
      });
    }
    d.rem = Number((d.rem - amt).toFixed(2));
    c.rem = Number((c.rem - amt).toFixed(2));
    if (d.rem <= 0.01) di += 1;
    if (c.rem <= 0.01) ci += 1;
  }

  const naiveTransfers = Math.max(0, (clean.length * (clean.length - 1)) / 2);
  return {
    currency: String(currencyCode || "USD").toUpperCase(),
    memberCount: clean.length,
    totalFiat,
    fairShareFiat,
    balances,
    transfers,
    transfersSavedVsNaive: Math.max(0, naiveTransfers - transfers.length),
  };
}
