# SolSplit v6.0 APEX

> **Zero-Jargon Global Bill Split — Compact Shareable `?bill=` Base64 Invite Links, Live CoinGecko Pro 7D FX Volatility Shield, Multi-Payer Debt Simplifier & Solana Pay QR + Blinks**
> Built for **Long Tail: A CoinGecko API Hackathon on Solana (Track: Consumer Apps)**.

[![SolSplit CI](https://github.com/duybao01/solsplit-solana/actions/workflows/ci.yml/badge.svg)](https://github.com/duybao01/solsplit-solana/actions/workflows/ci.yml)
[![Live Consumer App](https://img.shields.io/badge/Live_App-SolSplit_on_Cloudflare-0d9488)](https://solsplit-solana.tranduybaocloud2026.workers.dev)
[![Try Solana Blink](https://img.shields.io/badge/Solana_Blink-dial.to_Preview-9945FF)](https://dial.to/?action=solana-action:https%3A%2F%2Fsolsplit-solana.tranduybaocloud2026.workers.dev%2Fapi%2Factions%2Fpay)
[![Demo Video](https://img.shields.io/badge/Video_Demo-YouTube_1080p_%281:45%29-FF0000?logo=youtube)](https://youtu.be/YoKJlNrI-Mc)
[![Solana Pay & Blinks](https://img.shields.io/badge/Solana_Pay_+_Blinks-v2.1.3_Mainnet_Verified-f97316)](https://solsplit-solana.tranduybaocloud2026.workers.dev/actions.json)
[![Data by CoinGecko](https://img.shields.io/badge/Data_Provided_By-CoinGecko-8DC63F)](https://www.coingecko.com)

![SolSplit v6.0 APEX — Warm-Light Consumer Bill Split, Live Solana Pay QR & 7D FX Shield](screenshots/solsplit-v6-dashboard.png)

**Live Consumer App:** https://solsplit-solana.tranduybaocloud2026.workers.dev · **Demo Video (1080p):** https://youtu.be/YoKJlNrI-Mc

---

## Why SolSplit? (Built So Anyone New to Crypto Can Use It in 5 Seconds)

Splitting dinner, group Airbnb trips, or cross-border freelance bills across friends in Vietnam, Singapore, Europe, Japan, and the US usually means 4%+ card FX markups, confusing bank wire details, or manual calculator math to figure out how much `1,200,000 VND` is in **USDC** or **SOL**.

**SolSplit** removes every trace of crypto friction:
1. Pick a familiar local currency (**USD, VND, EUR, GBP, JPY, SGD**), type the bill amount and number of people (or tap a 1-click preset like *"Saigon Dinner · 1,200,000₫ ÷ 4"*).
2. Choose any supported Solana payout token (**USDC, SOL, USDT, JUP, BONK, PYTH**) with beginner-friendly stability guidance.
3. Instantly get:
   - A **scannable pure-SVG Solana Pay QR Code** (`solana:<address>?amount=...&spl-token=...`) ready for Phantom or Solflare Mobile.
   - A **1-click Shareable Payment Link** (`/?title=...&cur=VND&total=1200000&people=4&token=USDC&to=...`) that preloads the exact receipt for friends.
   - An **executable Solana Action / Blink** (`/api/actions/pay`) to settle directly from chat or social feeds.
   - A **plain-English Solana Mainnet Receipt Checker** showing confirmed arrival and Solscan links.

---

## Live Screenshots

### 1. Multi-Currency Bill Split (`1,200,000 VND ÷ 4 = 11.55 USDC / person`) + Pure-SVG Solana Pay QR & Fee Savings
![SolSplit VND to USDC QR](screenshots/01-solsplit-vnd-qr.png)

### 2. Group Travel Split (`$640 USD + 5% tip ÷ 4` in Native `SOL`)
![SolSplit USD to SOL](screenshots/02-solsplit-usd-sol.png)

### 3. Cross-Border Freelance Invoice (`€250 EUR` settled in `JUP` via Solana Pay & Blinks)
![SolSplit EUR to JUP](screenshots/03-solsplit-eur-jup.png)

---

## How CoinGecko API Is Used

*Live crypto and fiat conversion data provided by [CoinGecko](https://www.coingecko.com).*

`src/rates.mjs` queries CoinGecko API v3 (`GET /api/v3/simple/price?ids=solana,usd-coin,tether,jupiter-exchange-solana,bonk,pyth-network&vs_currencies=usd,vnd,eur,gbp,jpy,sgd&include_24hr_change=true`), supporting **CoinGecko Analyst/Pro (`x-cg-pro-api-key`)**, **Demo (`x-cg-demo-api-key`)**, and public fallback with 180s caching:
- Converts 6 local currencies into exact per-person Solana token amounts in real time.
- Displays live 24h market change context so beginners see why stablecoins (`USDC`/`USDT`) stay fixed while `SOL`/`JUP`/`BONK` fluctuate.
- Calculates exact **Traditional Cross-Border Card FX Fee (~4.2% + $0.30) vs. Solana Network Fee (~$0.00025)** savings using live SOL/USD pricing.

---

## How Solana Is Used

`src/solana-pay.mjs` and `src/split-engine.mjs` integrate directly with Solana Mainnet:
1. **Spec-Compliant Solana Pay Transfer Request URIs & Pure-SVG QR Codes:** Automatically attaches exact SPL mint parameters (`EPjFWdd5...` for USDC, `Es9vMFrz...` for USDT, `JUPyiwrY...` for JUP, `DezXAZ8z...` for BONK, `HZ1JovNi...` for PYTH) or native SOL transfer amounts.
2. **Spec-Compliant Solana Actions / Blinks (`v2.1.3`):** Exposes `/actions.json`, `GET/POST /api/actions/pay`, and `GET /api/actions/simulate`, constructing pure-JS unsigned **SystemProgram Transfer + SPL Memo v2** wire transactions verified live via Solana Mainnet `simulateTransaction` (`err: null`).
3. **Plain-English Mainnet Settlement Verifier (`GET /api/receipt/:address`):** Calls `getBalance` and `getSignaturesForAddress` on Solana Mainnet RPC so non-technical users can verify their friend's payment arrived on-chain.

---

## Run Locally in 30 Seconds

```bash
git clone https://github.com/duybao01/solsplit-solana.git
cd solsplit-solana
npm install
cp .env.example .env
# Optional: add your CoinGecko Hackathon Analyst API key (https://tally.so/r/4arjxO)

# Run unit + live CoinGecko & Solana Mainnet simulation tests
node --test test/solsplit.test.mjs

# Deploy to Cloudflare Workers
npx wrangler secret put COINGECKO_API_KEY
npx wrangler deploy
```

## Built Since December 1, 2026

100% of this project was built fresh from scratch on **December 2, 2026** for the **Consumer Apps** track of *Long Tail: A CoinGecko API Hackathon on Solana*.

## Attribution & License
- Crypto & fiat pricing data provided by **[CoinGecko](https://www.coingecko.com)**.
- Released under the **MIT License**.
