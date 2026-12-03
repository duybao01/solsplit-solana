/**
 * Beginner-friendly, zero-jargon Consumer Web UI for SolSplit.
 * Built for the CoinGecko Long Tail Hackathon — Track: Consumer Apps.
 */

export function renderSolSplitHtml(origin = "") {
  const safeOrigin = String(origin || "").replace(/\/$/, "");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>SolSplit v6.0 APEX — Split Any Global Bill in Seconds with CoinGecko FX &amp; Solana Pay</title>
  <style>
    :root {
      --bg: #fdfaf5;
      --card: #ffffff;
      --soft: #f5f0e8;
      --border: #e6dfd5;
      --text: #18181b;
      --muted: #64748b;
      --mint: #0d9488;
      --coral: #f97316;
      --cg: #4d7c0f;
      --purple: #7c3aed;
      --sky: #0284c7;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background:
        radial-gradient(circle at 88% 0%, rgba(249,115,22,0.09) 0%, transparent 40%),
        radial-gradient(circle at 12% 10%, rgba(13,148,136,0.09) 0%, transparent 42%),
        var(--bg);
      color: var(--text);
      line-height: 1.5;
      font-variant-numeric: tabular-nums;
    }
    a { color: var(--mint); text-decoration: none; font-weight: 700; }
    a:hover { text-decoration: underline; }
    .wrap { max-width: 1080px; margin: 0 auto; padding: 22px 16px 56px; }
    .nav {
      display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px;
      margin-bottom: 18px; background: #ffffff; border: 1px solid var(--border);
      border-radius: 20px; padding: 14px 18px; box-shadow: 0 4px 16px rgba(24,24,27,0.04);
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .mark {
      width: 44px; height: 44px; border-radius: 14px;
      background: linear-gradient(135deg, #0d9488 0%, #f97316 100%);
      display: grid; place-items: center; font-weight: 900; color: #ffffff; font-size: 18px;
      box-shadow: 0 6px 16px rgba(13,148,136,0.22);
    }
    h1 { margin: 0; font-size: 21px; letter-spacing: -0.025em; color: #18181b; display: flex; align-items: center; gap: 8px; }
    .sub { color: var(--muted); font-size: 13px; }
    .cg-badge {
      display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 999px;
      background: #f7fee7; border: 1px solid #bef264;
      color: #365314; font-size: 12px; font-weight: 700;
    }
    .invite-banner {
      display: none; background: linear-gradient(135deg, #0f766e, #0d9488); color: #ffffff;
      border-radius: 16px; padding: 14px 18px; margin-bottom: 16px;
      justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px;
      box-shadow: 0 8px 20px rgba(13,148,136,0.22);
    }
    .presets { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
    .preset {
      background: #ffffff; border: 1px solid var(--border); color: #27272a;
      border-radius: 999px; padding: 8px 14px; font-size: 13px; font-weight: 600; cursor: pointer;
      box-shadow: 0 2px 6px rgba(24,24,27,0.03);
    }
    .preset:hover { border-color: var(--mint); background: #f0fdfa; color: #0f766e; }
    .layout { display: grid; grid-template-columns: 1.12fr 0.88fr; gap: 18px; align-items: start; }
    @media (max-width: 820px) { .layout { grid-template-columns: 1fr; } }
    .card {
      background: var(--card); border: 1px solid var(--border); border-radius: 22px; padding: 22px;
      box-shadow: 0 10px 28px rgba(24,24,27,0.05);
    }
    .card h2 { margin: 0 0 14px; font-size: 16px; color: #18181b; }
    .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .field { margin-bottom: 12px; }
    label { display: block; font-size: 12px; font-weight: 700; color: #52525b; margin-bottom: 5px; }
    input, select {
      width: 100%; background: #faf8f5; color: var(--text); border: 1px solid #d6cfc4;
      border-radius: 12px; padding: 10px 12px; font-size: 14px; outline: none;
    }
    input:focus, select:focus { border-color: var(--mint); background: #ffffff; box-shadow: 0 0 0 3px rgba(13,148,136,0.12); }
    .token-pills { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 12px; }
    .tok {
      background: #faf8f5; border: 1px solid var(--border); color: #27272a;
      border-radius: 12px; padding: 9px 8px; text-align: center; cursor: pointer; font-weight: 700; font-size: 13px;
    }
    .tok small { display: block; font-size: 11px; font-weight: 500; color: var(--muted); }
    .tok.active { border-color: var(--mint); background: #f0fdfa; color: #0f766e; box-shadow: 0 0 0 2px rgba(13,148,136,0.15); }
    .btn {
      width: 100%; border: 0; border-radius: 13px; padding: 12px 16px; font-weight: 800; font-size: 14px;
      cursor: pointer; background: linear-gradient(135deg, #0d9488, #0f766e); color: #ffffff;
      box-shadow: 0 4px 14px rgba(13,148,136,0.22);
    }
    .btn:hover { filter: brightness(1.06); }
    .btn.coral {
      background: linear-gradient(135deg, #f97316, #ea580c); color: #ffffff;
      box-shadow: 0 4px 14px rgba(249,115,22,0.24);
    }
    .btn.sec {
      background: #f5f0e8; color: #27272a; border: 1px solid #d6cfc4; margin-top: 8px; box-shadow: none;
    }
    .qr-box {
      background: #ffffff; border: 2px solid #e6dfd5; border-radius: 18px; padding: 14px; width: 224px; height: 224px;
      margin: 14px auto; display: grid; place-items: center;
      box-shadow: 0 6px 18px rgba(24,24,27,0.06);
    }
    .qr-box svg { width: 100%; height: 100%; display: block; }
    .big-amt { text-align: center; font-size: 28px; font-weight: 900; color: #0f766e; letter-spacing: -0.025em; }
    .fiat-amt { text-align: center; font-size: 14px; color: #52525b; margin-top: 2px; font-weight: 600; }
    .savings {
      margin-top: 12px; padding: 12px 14px; border-radius: 14px;
      background: #f0fdfa; border: 1px solid #99f6e4; color: #115e59;
      font-size: 13px;
    }
    .tip {
      margin-top: 10px; padding: 10px 12px; border-radius: 12px;
      background: #fff7ed; border: 1px solid #fed7aa;
      font-size: 12.5px; color: #9a3412;
    }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; word-break: break-all; }
    .check-card { margin-top: 18px; }
    .tx-row {
      display: flex; justify-content: space-between; align-items: center; gap: 10px;
      padding: 9px 0; border-bottom: 1px solid var(--border); font-size: 13px;
    }
    .ok-pill { background: #ccfbf1; color: #0f766e; padding: 3px 9px; border-radius: 999px; font-size: 11px; font-weight: 800; }
    pre { background: #18181b; color: #e4e4e7; border: 1px solid #27272a; border-radius: 12px; padding: 12px; font-size: 12px; overflow-x: auto; max-height: 220px; }
    .footer {
      margin-top: 28px; padding-top: 14px; border-top: 1px solid var(--border);
      display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; font-size: 12px; color: var(--muted);
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="nav">
      <div class="brand">
        <div class="mark">S÷</div>
        <div>
          <h1>SolSplit <span class="ok-pill">v6.0 APEX</span></h1>
          <div class="sub">Split any global bill in seconds — live CoinGecko multi-currency FX to Solana Pay QR &amp; Shareable Bill Links</div>
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
        <a class="cg-badge" href="https://www.coingecko.com/en/api" target="_blank" rel="noopener">
          🦎 Powered by CoinGecko Pro API ↗
        </a>
        <button id="btn-connect-wallet" class="btn coral" style="width:auto;padding:8px 14px;font-size:12.5px">Connect Phantom / Solflare</button>
      </div>
    </div>

    <div id="invite-banner" class="invite-banner">
      <div id="invite-text"></div>
      <span style="background:rgba(255,255,255,0.2);padding:4px 10px;border-radius:999px;font-size:11.5px;font-weight:700">Live CoinGecko FX · Zero Bank Fee</span>
    </div>

    <div class="presets">
      <button class="preset" data-p='{"title":"Saigon Pho & Coffee","cur":"VND","total":1200000,"tip":0,"people":4,"token":"USDC"}'>🍜 Saigon Dinner · 1,200,000₫ ÷ 4</button>
      <button class="preset" data-p='{"title":"Bali Villa Weekend","cur":"USD","total":640,"tip":5,"people":4,"token":"SOL"}'>🏠 Bali Villa · $640 ÷ 4</button>
      <button class="preset" data-p='{"title":"Tokyo Ramen Run","cur":"JPY","total":4800,"tip":0,"people":3,"token":"USDC"}'>🍥 Tokyo Ramen · ¥4,800 ÷ 3</button>
      <button class="preset" data-p='{"title":"Remote Design Invoice","cur":"EUR","total":250,"tip":0,"people":1,"token":"USDC"}'>💻 Client Invoice · €250</button>
    </div>

    <div class="layout">
      <!-- LEFT: SIMPLE BILL INPUTS -->
      <div class="card">
        <h2>1. Enter Your Bill (No Crypto Math Needed)</h2>
        <div class="field">
          <label>What is this bill for?</label>
          <input id="f-title" value="Saigon Pho & Coffee" maxlength="60" />
        </div>
        <div class="grid2">
          <div class="field">
            <label>Bill Currency</label>
            <select id="f-cur">
              <option value="VND">VND (₫ Vietnamese Dong)</option>
              <option value="USD">USD ($ US Dollar)</option>
              <option value="EUR">EUR (€ Euro)</option>
              <option value="GBP">GBP (£ British Pound)</option>
              <option value="JPY">JPY (¥ Japanese Yen)</option>
              <option value="SGD">SGD (S$ Singapore Dollar)</option>
            </select>
          </div>
          <div class="field">
            <label>Total Amount</label>
            <input id="f-total" type="number" value="1200000" min="0.01" step="any" />
          </div>
        </div>
        <div class="grid2">
          <div class="field">
            <label>Split Between (People)</label>
            <input id="f-people" type="number" value="4" min="1" max="50" />
          </div>
          <div class="field">
            <label>Optional Tip (%)</label>
            <input id="f-tip" type="number" value="0" min="0" max="50" />
          </div>
        </div>

        <label>Choose Solana Token to Receive</label>
        <div class="token-pills" id="token-pills">
          <button class="tok active" data-tok="USDC">USDC<small>Stable $1</small></button>
          <button class="tok" data-tok="SOL">SOL<small>Native</small></button>
          <button class="tok" data-tok="USDT">USDT<small>Stable $1</small></button>
          <button class="tok" data-tok="JUP">JUP<small>Jupiter</small></button>
          <button class="tok" data-tok="BONK">BONK<small>Community</small></button>
          <button class="tok" data-tok="PYTH">PYTH<small>Oracle</small></button>
        </div>

        <div class="field">
          <label>Your Solana Wallet Address (Who Gets Paid)</label>
          <input id="f-to" class="mono" value="vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg" placeholder="Paste your Phantom / Solflare Solana address" />
        </div>

        <button id="btn-calc" class="btn">Update Live CoinGecko QR &amp; Blink</button>
      </div>

      <!-- RIGHT: INSTANT SOLANA PAY QR & BLINK RECEIPT -->
      <div class="card">
        <h2>2. Scan or Share to Get Paid Instantly</h2>
        <div id="out-big" class="big-amt">Loading...</div>
        <div id="out-fiat" class="fiat-amt">Fetching live CoinGecko rates...</div>
        <div id="out-qr" class="qr-box"></div>
        <div id="out-tip" class="tip"></div>
        <div id="out-fx7d" class="tip" style="border-color:#d8b4fe;background:#faf5ff;color:#6b21a8">Loading 7-day CoinGecko FX volatility shield...</div>
        <div id="out-savings" class="savings"></div>

        <button id="btn-copy" class="btn coral" style="margin-top:12px">Copy Compact Shareable Bill Link (?bill=…)</button>
        <button id="btn-blink" class="btn sec">Simulate Solana Mainnet Blink TX (Zero Gas)</button>
        <div id="out-links" style="margin-top:10px;text-align:center;font-size:12px"></div>
        <div id="out-sim" style="margin-top:10px"></div>
      </div>
    </div>

    <!-- GROUP TRIP DEBT SIMPLIFIER -->
    <div class="card check-card">
      <h2>3. Multi-Payer Group Trip Debt Simplifier (Minimum Solana Pay Transfers)</h2>
      <div class="sub" style="margin-bottom:10px">When multiple friends pay different expenses on a trip, SolSplit minimizes total on-chain transfers automatically.</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;margin-bottom:10px">
        <div><label>Alice Paid</label><input id="g-p1" type="number" value="120" /></div>
        <div><label>Bob Paid</label><input id="g-p2" type="number" value="45" /></div>
        <div><label>Carol Paid</label><input id="g-p3" type="number" value="0" /></div>
        <div><label>Dave Paid</label><input id="g-p4" type="number" value="15" /></div>
      </div>
      <button id="btn-simplify" class="btn" style="width:auto">Compute Minimum Solana Transfers</button>
      <div id="grp-out" class="sub" style="margin-top:10px">Click to compute the optimal minimum-transfer settlement plan.</div>
    </div>

    <!-- BOTTOM: PLAIN-ENGLISH SETTLEMENT CHECKER -->
    <div class="card check-card">
      <h2>4. Did My Friend's Payment Arrive? (Live Solana Mainnet Receipt Checker)</h2>
      <div style="display:flex;flex-wrap:wrap;gap:10px;margin-bottom:10px">
        <input id="chk-addr" class="mono" style="flex:1;min-width:240px" value="vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg" />
        <button id="btn-chk" class="btn" style="width:auto">Check Recent Payments on Solana</button>
      </div>
      <div id="chk-out" class="sub">Click to check the latest confirmed Solana transactions for this wallet.</div>
    </div>

    <div class="footer">
      <div><b>SolSplit</b> · Built for <i>Long Tail: A CoinGecko API Hackathon on Solana (Consumer Apps)</i> · Solana Actions: <a href="/actions.json" target="_blank">/actions.json</a></div>
      <div>Live crypto &amp; FX <a href="https://www.coingecko.com" target="_blank" rel="noopener">Data provided by CoinGecko</a> · On-chain verification via Solana RPC</div>
    </div>
  </div>

<script>
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
let selectedToken = "USDC";
let latestShareUrl = "${safeOrigin}";

// Hydrate from compact ?bill=<base64> OR standard query params when a friend opens a shared SolSplit link!
const qs = new URLSearchParams(location.search);
if (qs.get("bill")) {
  try {
    const raw = qs.get("bill").replaceAll("-", "+").replaceAll("_", "/");
    const b = JSON.parse(decodeURIComponent(escape(atob(raw))));
    if (b.t) $("f-title").value = b.t;
    if (b.c) $("f-cur").value = String(b.c).toUpperCase();
    if (b.a) $("f-total").value = b.a;
    if (b.tip != null) $("f-tip").value = b.tip;
    if (b.n) $("f-people").value = b.n;
    if (b.tok) selectedToken = String(b.tok).toUpperCase();
    if (b.to) { $("f-to").value = b.to; $("chk-addr").value = b.to; }
    $("invite-banner").style.display = "flex";
    $("invite-text").innerHTML = "<strong>Shared Bill Invite:</strong> &ldquo;" + esc(b.t || "Group Bill") + "&rdquo; · Split across <b>" + esc(b.n || 1) + "</b> people — scan the QR below to pay your exact share instantly!";
  } catch {}
}
if (qs.get("title")) $("f-title").value = qs.get("title");
if (qs.get("cur")) $("f-cur").value = qs.get("cur").toUpperCase();
if (qs.get("total")) $("f-total").value = qs.get("total");
if (qs.get("tip")) $("f-tip").value = qs.get("tip");
if (qs.get("people")) $("f-people").value = qs.get("people");
if (qs.get("to")) { $("f-to").value = qs.get("to"); $("chk-addr").value = qs.get("to"); }
if (qs.get("token")) selectedToken = qs.get("token").toUpperCase();

function syncTokenPills() {
  document.querySelectorAll(".tok").forEach((b) => b.classList.toggle("active", b.dataset.tok === selectedToken));
}
syncTokenPills();

document.querySelectorAll(".tok").forEach((b) => {
  b.addEventListener("click", () => { selectedToken = b.dataset.tok; syncTokenPills(); updateSplit(); });
});

document.querySelectorAll(".preset").forEach((p) => {
  p.addEventListener("click", () => {
    const cfg = JSON.parse(p.dataset.p);
    $("f-title").value = cfg.title;
    $("f-cur").value = cfg.cur;
    $("f-total").value = cfg.total;
    $("f-tip").value = cfg.tip;
    $("f-people").value = cfg.people;
    selectedToken = cfg.token;
    syncTokenPills();
    updateSplit();
  });
});

async function updateSplit() {
  const params = new URLSearchParams({
    title: $("f-title").value.trim() || "Bill Split",
    cur: $("f-cur").value,
    total: $("f-total").value || "100",
    tip: $("f-tip").value || "0",
    people: $("f-people").value || "1",
    token: selectedToken,
    to: $("f-to").value.trim(),
  });
  $("chk-addr").value = $("f-to").value.trim();
  try {
    const r = await fetch("/api/split?" + params.toString());
    const d = await r.json();
    if (d.error) throw new Error(d.error);
    const billPayload = {
      t: $("f-title").value.trim() || "Bill Split",
      c: $("f-cur").value,
      a: Number($("f-total").value || 100),
      tip: Number($("f-tip").value || 0),
      n: Number($("f-people").value || 1),
      tok: selectedToken,
      to: $("f-to").value.trim(),
    };
    const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(billPayload)))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    latestShareUrl = (location.origin || "${safeOrigin}") + "/?bill=" + b64;
    $("out-big").textContent = d.split.perPersonToken.toLocaleString("en-US") + " " + d.token.symbol + " / person";
    $("out-fiat").textContent =
      d.currency.symbol + d.split.perPersonFiat.toLocaleString("en-US") + " " + d.currency.code +
      " each (Total: " + d.currency.symbol + d.split.grandTotalFiat.toLocaleString("en-US") + " ÷ " + d.split.peopleCount + ")";
    $("out-qr").innerHTML = d.payment.qrSvg;
    $("out-tip").innerHTML = "<b>" + esc(d.token.name) + "</b>: " + esc(d.token.beginnerTip) +
      " (Live rate: " + d.currency.symbol + Number(d.token.priceInFiat).toLocaleString("en-US") + " · 24h: " + (d.token.change24hPct >= 0 ? "+" : "") + d.token.change24hPct + "%)";
    $("out-savings").innerHTML =
      "<b>Why pay on Solana?</b><br/>" +
      "Traditional international card/FX fee: <b>~$" + d.savings.traditionalFeeUsdPerPerson.toFixed(2) + "/person</b><br/>" +
      "Solana network fee: <b>~$" + d.savings.solanaFeeUsdPerPerson.toFixed(5) + "</b> → Your group saves <b>$" + d.savings.groupSavingsUsd.toFixed(2) + "</b>!";
    $("out-links").innerHTML =
      '<a href="' + esc(d.payment.dialToPreview) + '" target="_blank" rel="noopener">Open as Interactive Solana Blink →</a> · ' +
      '<a href="' + esc(d.payment.solanaPayUri) + '">Open in Installed Wallet</a>';
    loadFxHistory();
  } catch (e) {
    $("out-big").textContent = "Error";
    $("out-fiat").textContent = e.message;
  }
}

async function loadFxHistory() {
  try {
    const r = await fetch("/api/fx-history?token=" + encodeURIComponent(selectedToken) + "&cur=" + encodeURIComponent($("f-cur").value));
    const fx = await r.json();
    const pts = fx.points || [];
    let svg = "";
    if (pts.length >= 2) {
      const min = Math.min(...pts), max = Math.max(...pts), span = Math.max(1e-9, max - min);
      const poly = pts.map((v, i) => ((i / (pts.length - 1)) * 220).toFixed(1) + "," + (28 - ((v - min) / span) * 24).toFixed(1)).join(" ");
      svg = '<svg viewBox="0 0 220 32" style="width:100%;max-width:220px;height:32px;display:block;margin-top:6px"><polyline fill="none" stroke="#14f195" stroke-width="2" points="' + poly + '"/></svg>';
    }
    $("out-fx7d").innerHTML = "<b>7D CoinGecko FX Volatility Shield (" + esc(fx.volatilityTier) + "):</b> " + esc(fx.recommendation) + svg;
  } catch {
    $("out-fx7d").textContent = "7D FX volatility chart ready via CoinGecko API.";
  }
}

$("btn-connect-wallet").addEventListener("click", async () => {
  const provider = window.phantom?.solana?.isPhantom ? window.phantom.solana : window.solflare?.isSolflare ? window.solflare : window.solana;
  if (!provider) { alert("No Phantom / Solflare wallet detected in browser — you can still scan the Solana Pay QR on mobile!"); return; }
  try {
    const resp = await provider.connect();
    const pk = resp.publicKey.toString();
    $("btn-connect-wallet").textContent = "Wallet: " + pk.slice(0, 4) + "..." + pk.slice(-4);
    $("f-to").value = pk;
    $("chk-addr").value = pk;
    updateSplit();
  } catch (e) { alert("Wallet connect cancelled: " + (e?.message || e)); }
});

$("btn-simplify").addEventListener("click", async () => {
  const entries = [
    { name: "Alice", paidFiat: Number($("g-p1").value || 0) },
    { name: "Bob", paidFiat: Number($("g-p2").value || 0) },
    { name: "Carol", paidFiat: Number($("g-p3").value || 0) },
    { name: "Dave", paidFiat: Number($("g-p4").value || 0) },
  ];
  const r = await fetch("/api/simplify-group", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ entries, currency: $("f-cur").value }),
  });
  const d = await r.json();
  if (d.error) { $("grp-out").textContent = d.error; return; }
  $("grp-out").innerHTML =
    "<div style='margin-bottom:6px'><b>Fair Share:</b> " + d.fairShareFiat.toLocaleString("en-US") + " " + esc(d.currency) + " each · <b>Only " + d.transfers.length + " transfers needed</b> (saved " + d.transfersSavedVsNaive + " redundant transfers!)</div>" +
    d.transfers.map((t) =>
      '<div class="tx-row"><span><b>' + esc(t.from) + '</b> → <b>' + esc(t.to) + '</b></span><span class="ok-pill">' + t.amountFiat.toLocaleString("en-US") + ' ' + esc(t.currency) + '</span>' +
      '<button class="preset" style="padding:4px 9px;font-size:11px" data-load-leg=\'' + JSON.stringify({ title: t.from + " -> " + t.to + " (Group Settle)", cur: t.currency, total: t.amountFiat }) + '\'>Load QR &amp; Blink</button></div>'
    ).join("");
  $("grp-out").querySelectorAll("button[data-load-leg]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const leg = JSON.parse(btn.getAttribute("data-load-leg"));
      $("f-title").value = leg.title;
      $("f-cur").value = leg.cur;
      $("f-total").value = leg.total;
      $("f-tip").value = 0;
      $("f-people").value = 1;
      updateSplit();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });
});

$("btn-calc").addEventListener("click", updateSplit);
$("btn-copy").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(latestShareUrl);
    $("btn-copy").textContent = "Copied Link! Send to Friends ✓";
    setTimeout(() => ($("btn-copy").textContent = "Copy Shareable Payment Link"), 2000);
  } catch {
    prompt("Copy this payment link:", latestShareUrl);
  }
});

$("btn-blink").addEventListener("click", async () => {
  const params = new URLSearchParams({
    title: $("f-title").value.trim() || "Bill Split",
    cur: $("f-cur").value,
    total: $("f-total").value || "100",
    people: $("f-people").value || "1",
    token: selectedToken,
    to: $("f-to").value.trim(),
  });
  $("out-sim").innerHTML = "<pre>Building Solana Pay + SPL Memo Blink TX and simulating on Solana Mainnet...</pre>";
  const d = await (await fetch("/api/actions/simulate?" + params.toString())).json();
  $("out-sim").innerHTML = "<pre>" + esc(JSON.stringify(d, null, 2)) + "</pre>";
});

$("btn-chk").addEventListener("click", async () => {
  const addr = $("chk-addr").value.trim();
  $("chk-out").textContent = "Checking Solana Mainnet...";
  const d = await (await fetch("/api/receipt/" + encodeURIComponent(addr))).json();
  if (d.error) { $("chk-out").textContent = "Error: " + d.error; return; }
  $("chk-out").innerHTML =
    "<div style='margin-bottom:8px'><b>Wallet Balance:</b> " + d.solBalance + " SOL (Live Solana Slot #" + esc(d.slot) + ")</div>" +
    (d.recentTransactions.length
      ? d.recentTransactions.map((tx) =>
          '<div class="tx-row"><span class="mono">' + esc(tx.signature.slice(0, 18)) + '...</span><span>' + esc(tx.blockTimeIso || "recent") + '</span><span class="ok-pill">' + esc(tx.status) + '</span><a href="' + esc(tx.explorerUrl) + '" target="_blank" rel="noopener">Solscan →</a></div>'
        ).join("")
      : "<div class='sub'>No recent transactions found yet for this wallet.</div>");
});

updateSplit();
</script>
</body>
</html>`;
}
