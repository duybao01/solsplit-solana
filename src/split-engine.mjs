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
