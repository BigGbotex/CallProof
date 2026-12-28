// CallProof core. Shared by the browser app, the CLI, and the tests.
// Honest scope: a deterministic, rule based paper signal agent.
// It executes no trades and gives no financial advice.
(function (global) {
  "use strict";

  var AGENT_VERSION = "1.0.0";
  var RECEIPT_VERSION = "callproof/1";
  var GENESIS = "GENESIS";

  function round(n, places) {
    var f = Math.pow(10, places == null ? 6 : places);
    return Math.round(Number(n) * f) / f;
  }

  function canonical(value) {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
    var keys = Object.keys(value).sort();
    return "{" + keys.map(function (k) {
      return JSON.stringify(k) + ":" + canonical(value[k]);
    }).join(",") + "}";
  }

  function normalizeInput(raw) {
    var price = Number(raw.price);
    if (!raw.symbol || !isFinite(price) || price <= 0) {
      throw new Error("A symbol and a positive price are required.");
    }
    var high = raw.high == null || raw.high === "" ? null : Number(raw.high);
    var low = raw.low == null || raw.low === "" ? null : Number(raw.low);
    var rsi = raw.rsi == null || raw.rsi === "" ? null : Number(raw.rsi);
    return {
      symbol: String(raw.symbol).toUpperCase().trim(),
      price: round(price, 8),
      changePct24h: round(Number(raw.changePct24h || 0), 4),
      quoteVolume24h: raw.quoteVolume24h == null || raw.quoteVolume24h === "" ? null : round(Number(raw.quoteVolume24h), 2),
      high24h: high && isFinite(high) ? round(high, 8) : null,
      low24h: low && isFinite(low) ? round(low, 8) : null,
      rsi: rsi != null && isFinite(rsi) ? round(Math.max(0, Math.min(100, rsi)), 2) : null,
      source: String(raw.source || "manual")
    };
  }

  function decide(rawInput) {
    var input = normalizeInput(rawInput);
    var change = input.changePct24h;
    var rangePct = input.high24h && input.low24h
      ? round(((input.high24h - input.low24h) / input.price) * 100, 4)
      : round(Math.abs(change) * 1.6, 4);
    var reasoning = [];
    var direction = "NO TRADE";

    reasoning.push("24h change is " + change.toFixed(2) + "% at price " + input.price + " (" + input.source + " snapshot).");
    reasoning.push("24h range is " + rangePct.toFixed(2) + "% of price, used to size invalidation and target.");
    if (input.quoteVolume24h != null) {
      reasoning.push("24h quote volume is $" + Math.round(input.quoteVolume24h).toLocaleString("en-US") + ".");
    } else {
      reasoning.push("No volume supplied, so no volume confirmation is claimed.");
    }
    if (input.rsi != null) reasoning.push("RSI supplied by user is " + input.rsi + ".");
    else reasoning.push("No RSI supplied, so momentum rules run without it.");

    if (input.rsi != null && input.rsi >= 75 && change > 0) {
      reasoning.push("RSI at or above 75 with a positive move means chasing strength. The agent abstains.");
    } else if (input.rsi != null && input.rsi <= 25 && change < 0) {
      reasoning.push("RSI at or below 25 with a negative move means shorting exhaustion. The agent abstains.");
    } else if (change >= 1) {
      direction = "LONG";
      reasoning.push("Momentum rule: 24h change at or above +1% gives a LONG paper signal.");
    } else if (change <= -1) {
      direction = "SHORT";
      reasoning.push("Momentum rule: 24h change at or below -1% gives a SHORT paper signal.");
    } else {
      reasoning.push("Momentum rule: 24h change inside -1% to +1% is too weak to call. NO TRADE is the honest output.");
    }

    var confidence;
    if (direction === "NO TRADE") {
      confidence = Math.round(Math.max(35, Math.min(80, 72 - Math.abs(change) * 18)));
      reasoning.push("Confidence " + confidence + " is conviction to abstain, not a trade probability.");
    } else {
      confidence = 50 + Math.min(28, Math.abs(change) * 6);
      if (input.quoteVolume24h != null && input.quoteVolume24h >= 100000000) confidence += 10;
      else if (input.quoteVolume24h != null && input.quoteVolume24h >= 10000000) confidence += 5;
      if (rangePct > 8) confidence -= 10;
      if (input.rsi != null && input.rsi >= 45 && input.rsi <= 65 && direction === "LONG") confidence += 4;
      if (input.rsi != null && input.rsi >= 35 && input.rsi <= 55 && direction === "SHORT") confidence += 4;
      confidence = Math.round(Math.max(5, Math.min(95, confidence)));
      reasoning.push("Confidence " + confidence + " combines momentum size, volume confirmation, and a volatility penalty above an 8% range.");
    }

    var entry = null, invalidation = null, target = null;
    if (direction !== "NO TRADE") {
      var riskPct = Math.max(0.8, rangePct * 0.35);
      var rewardPct = riskPct * 2;
      entry = input.price;
      if (direction === "LONG") {
        invalidation = round(entry * (1 - riskPct / 100), 8);
        target = round(entry * (1 + rewardPct / 100), 8);
      } else {
        invalidation = round(entry * (1 + riskPct / 100), 8);
        target = round(entry * (1 - rewardPct / 100), 8);
      }
      reasoning.push("Risk distance is " + riskPct.toFixed(2) + "% and target distance is " + rewardPct.toFixed(2) + "%, a fixed 1 to 2 paper ratio.");
    }

    return {
      input: input,
      signal: {
        direction: direction,
        confidence: confidence,
        entry: entry,
        invalidation: invalidation,
        target: target,
        rangePct: rangePct,
        reasoning: reasoning,
        paperOnly: true
      }
    };
  }

  function receiptBody(decision, prevHash, sealedAt) {
    return {
      version: RECEIPT_VERSION,
      agentVersion: AGENT_VERSION,
      sealedAt: sealedAt || new Date().toISOString(),
      prevHash: prevHash || GENESIS,
      input: decision.input,
      signal: decision.signal
    };
  }

  function arweavePayload(receipt) {
    return {
      note: "Arweave ready export only. This payload has NOT been uploaded. Upload needs an Arweave wallet or storage credits and the owner approval.",
      data: canonical(receipt),
      tags: [
        { name: "App-Name", value: "CallProof" },
        { name: "Content-Type", value: "application/json" },
        { name: "Signal", value: receipt.signal.direction },
        { name: "Symbol", value: receipt.input.symbol },
        { name: "Receipt-Hash", value: receipt.hash },
        { name: "Prev-Hash", value: receipt.prevHash },
        { name: "Sealed-At", value: receipt.sealedAt }
      ]
    };
  }

  function scoreOutcome(receipt, outcomePrice) {
    var price = Number(outcomePrice);
    if (!isFinite(price) || price <= 0) throw new Error("Outcome price must be positive.");
    var s = receipt.signal;
    if (s.direction === "NO TRADE") return { status: "ABSTAINED", movePct: round(((price - receipt.input.price) / receipt.input.price) * 100, 4) };
    var movePct = round(((price - s.entry) / s.entry) * 100, 4);
    var status = "OPEN";
    if (s.direction === "LONG") {
      if (price >= s.target) status = "HIT";
      else if (price <= s.invalidation) status = "MISS";
    } else {
      if (price <= s.target) status = "HIT";
      else if (price >= s.invalidation) status = "MISS";
    }
    return { status: status, movePct: movePct };
  }

  function stats(receipts, outcomes) {
    var byHash = {};
    (outcomes || []).forEach(function (o) { byHash[o.receiptHash] = o; });
    var out = { sealed: receipts.length, scored: 0, hits: 0, misses: 0, open: 0, abstained: 0, hitRate: null };
    receipts.forEach(function (r) {
      var o = byHash[r.hash];
      if (!o) { if (r.signal && r.signal.direction === "NO TRADE") out.abstained++; else out.open++; return; }
      var scored = scoreOutcome(r, o.outcomePrice);
      if (scored.status === "HIT") { out.hits++; out.scored++; }
      else if (scored.status === "MISS") { out.misses++; out.scored++; }
      else if (scored.status === "OPEN") out.open++;
      else if (scored.status === "ABSTAINED") out.abstained++;
    });
    if (out.scored > 0) out.hitRate = round((out.hits / out.scored) * 100, 1);
    return out;
  }

  var api = {
    AGENT_VERSION: AGENT_VERSION,
    RECEIPT_VERSION: RECEIPT_VERSION,
    GENESIS: GENESIS,
    canonical: canonical,
    normalizeInput: normalizeInput,
    decide: decide,
    receiptBody: receiptBody,
    arweavePayload: arweavePayload,
    scoreOutcome: scoreOutcome,
    stats: stats
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.CallProofCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
