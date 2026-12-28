#!/usr/bin/env node
// CallProof CLI. Paper signals only. No trades are executed.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Core = require("../core.js");

export function sha256(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function sealDecision(decision, prevHash, sealedAt) {
  const body = Core.receiptBody(decision, prevHash, sealedAt);
  body.hash = sha256(Core.canonical(body));
  return body;
}

export function verifyBundle(bundle) {
  const receipts = bundle.receipts || bundle;
  if (!Array.isArray(receipts)) throw new Error("Bundle must contain a receipts array.");
  return receipts.map((receipt, index) => {
    const copy = { ...receipt };
    const claimed = copy.hash;
    delete copy.hash;
    const hashOk = sha256(Core.canonical(copy)) === claimed;
    const chainOk = index === 0 ? true : receipt.prevHash === receipts[index - 1].hash;
    return { index, symbol: receipt.input?.symbol, direction: receipt.signal?.direction, hash: claimed, hashOk, chainOk, pass: hashOk && chainOk };
  });
}

async function fetchMexc(symbol) {
  const url = "https://api.mexc.com/api/v3/ticker/24hr?symbol=" + encodeURIComponent(symbol);
  const res = await fetch(url);
  if (!res.ok) throw new Error("MEXC returned HTTP " + res.status);
  const d = await res.json();
  if (!d.lastPrice) throw new Error("MEXC response had no lastPrice for " + symbol);
  return {
    symbol,
    price: Number(d.lastPrice),
    // MEXC priceChangePercent is a fraction, for example -0.031 means -3.1 percent.
    changePct24h: Number(d.priceChangePercent) * 100,
    quoteVolume24h: d.quoteVolume ? Number(d.quoteVolume) : null,
    high: d.highPrice ? Number(d.highPrice) : null,
    low: d.lowPrice ? Number(d.lowPrice) : null,
    rsi: null,
    source: "MEXC live"
  };
}

async function main(argv) {
  const args = argv.slice(2);
  if (args[0] === "--verify") {
    if (!args[1]) throw new Error("Usage: node scripts/agent.mjs --verify bundle.json");
    const bundle = JSON.parse(readFileSync(args[1], "utf8"));
    const results = verifyBundle(bundle);
    for (const r of results) {
      console.log(`#${r.index + 1} ${r.symbol} ${r.direction} ${r.pass ? "PASS" : "FAIL"} hash=${r.hashOk ? "ok" : "mismatch"} chain=${r.chainOk ? "ok" : "broken"}`);
      console.log(`  ${r.hash}`);
    }
    const ok = results.every((r) => r.pass);
    console.log(ok ? "VERIFY PASS" : "VERIFY FAIL");
    process.exitCode = ok ? 0 : 1;
    return;
  }

  const symbol = (args[0] || "BTCUSDT").toUpperCase();
  const outIndex = args.indexOf("--out");
  const snapshot = await fetchMexc(symbol);
  const decision = Core.decide(snapshot);
  const receipt = sealDecision(decision, Core.GENESIS);
  console.log(`CallProof agent v${Core.AGENT_VERSION} (rule based, paper only, not financial advice)`);
  console.log(`Symbol: ${decision.input.symbol}  Price: ${decision.input.price}  24h: ${decision.input.changePct24h}%  Source: ${decision.input.source}`);
  console.log(`Signal: ${decision.signal.direction}  Confidence: ${decision.signal.confidence}/100`);
  console.log(`Entry: ${decision.signal.entry}  Invalidation: ${decision.signal.invalidation}  Target: ${decision.signal.target}`);
  for (const line of decision.signal.reasoning) console.log(" - " + line);
  console.log(`Sealed at: ${receipt.sealedAt}`);
  console.log(`Receipt hash: ${receipt.hash}`);
  console.log(`Prev hash: ${receipt.prevHash}`);
  if (outIndex >= 0 && args[outIndex + 1]) {
    const bundle = { version: Core.RECEIPT_VERSION, exportedAt: new Date().toISOString(), receipts: [receipt], outcomes: [] };
    writeFileSync(args[outIndex + 1], JSON.stringify(bundle, null, 2) + "\n");
    console.log(`Bundle written to ${args[outIndex + 1]}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv).catch((err) => {
    console.error("CallProof CLI error: " + err.message);
    console.error("Live fetch failed honestly. No data was invented. Check the symbol and network, then retry.");
    process.exitCode = 1;
  });
}
