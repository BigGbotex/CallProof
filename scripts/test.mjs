import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { sealDecision, verifyBundle, sha256 } from "./agent.mjs";

const require = createRequire(import.meta.url);
const Core = require("../core.js");

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log("PASS " + name);
}

check("canonical JSON sorts keys at every level", () => {
  assert.equal(Core.canonical({ b: 1, a: { d: 4, c: 3 } }), '{"a":{"c":3,"d":4},"b":1}');
  assert.equal(Core.canonical({ a: 1, b: 2 }), Core.canonical({ b: 2, a: 1 }));
});

check("hash is stable for the same sealed body", () => {
  const decision = Core.decide({ symbol: "BTCUSDT", price: 50000, changePct24h: 3.4, quoteVolume24h: 240000000, high: 51200, low: 47800, rsi: 58, source: "test" });
  const a = sealDecision(decision, Core.GENESIS, "2026-12-28T10:00:00.000Z");
  const b = sealDecision(decision, Core.GENESIS, "2026-12-28T10:00:00.000Z");
  assert.equal(a.hash, b.hash);
  assert.match(a.hash, /^[0-9a-f]{64}$/);
  assert.equal(sha256(Core.canonical({ x: 1 })).length, 64);
});

check("LONG rule with levels and reasoning tied to numbers", () => {
  const d = Core.decide({ symbol: "BTCUSDT", price: 50000, changePct24h: 3.4, quoteVolume24h: 240000000, high: 51200, low: 47800, rsi: 58 });
  assert.equal(d.signal.direction, "LONG");
  assert.ok(d.signal.target > d.signal.entry);
  assert.ok(d.signal.invalidation < d.signal.entry);
  assert.ok(d.signal.confidence > 50);
  assert.ok(d.signal.reasoning.join(" ").includes("3.40%"));
});

check("SHORT rule mirrors levels", () => {
  const d = Core.decide({ symbol: "ETHUSDT", price: 3000, changePct24h: -4.2, quoteVolume24h: 180000000, high: 3180, low: 2940, rsi: 42 });
  assert.equal(d.signal.direction, "SHORT");
  assert.ok(d.signal.target < d.signal.entry);
  assert.ok(d.signal.invalidation > d.signal.entry);
});

check("NO TRADE on a flat day is honest", () => {
  const d = Core.decide({ symbol: "SOLUSDT", price: 150, changePct24h: 0.3, quoteVolume24h: 40000000, high: 153, low: 147, rsi: 51 });
  assert.equal(d.signal.direction, "NO TRADE");
  assert.equal(d.signal.entry, null);
  assert.equal(d.signal.target, null);
});

check("NO TRADE when RSI says chasing", () => {
  const d = Core.decide({ symbol: "BTCUSDT", price: 50000, changePct24h: 5, rsi: 82 });
  assert.equal(d.signal.direction, "NO TRADE");
});

check("chain links and verifies", () => {
  const d1 = Core.decide({ symbol: "BTCUSDT", price: 50000, changePct24h: 3.4, source: "test" });
  const d2 = Core.decide({ symbol: "ETHUSDT", price: 3000, changePct24h: -4.2, source: "test" });
  const r1 = sealDecision(d1, Core.GENESIS, "2026-12-28T10:00:00.000Z");
  const r2 = sealDecision(d2, r1.hash, "2026-12-28T11:00:00.000Z");
  const results = verifyBundle({ receipts: [r1, r2] });
  assert.ok(results.every((r) => r.pass));
});

check("tamper detection fails a changed entry price", () => {
  const d = Core.decide({ symbol: "BTCUSDT", price: 50000, changePct24h: 3.4, source: "test" });
  const r = sealDecision(d, Core.GENESIS, "2026-12-28T10:00:00.000Z");
  const tampered = JSON.parse(JSON.stringify(r));
  tampered.signal.entry = tampered.signal.entry * 1.05;
  const results = verifyBundle({ receipts: [tampered] });
  assert.equal(results[0].pass, false);
  assert.equal(results[0].hashOk, false);
});

check("broken chain link fails", () => {
  const d1 = Core.decide({ symbol: "BTCUSDT", price: 50000, changePct24h: 3.4, source: "test" });
  const d2 = Core.decide({ symbol: "ETHUSDT", price: 3000, changePct24h: -4.2, source: "test" });
  const r1 = sealDecision(d1, Core.GENESIS, "2026-12-28T10:00:00.000Z");
  const r2 = sealDecision(d2, "0".repeat(64), "2026-12-28T11:00:00.000Z");
  const results = verifyBundle({ receipts: [r1, r2] });
  assert.equal(results[1].chainOk, false);
  assert.equal(results[1].pass, false);
});

check("outcome scoring hit, miss, open, abstained", () => {
  const long = sealDecision(Core.decide({ symbol: "BTCUSDT", price: 100, changePct24h: 3, high: 104, low: 96 }), Core.GENESIS, "2026-12-28T10:00:00.000Z");
  assert.equal(Core.scoreOutcome(long, long.signal.target).status, "HIT");
  assert.equal(Core.scoreOutcome(long, long.signal.invalidation).status, "MISS");
  assert.equal(Core.scoreOutcome(long, 100).status, "OPEN");
  const flat = sealDecision(Core.decide({ symbol: "SOLUSDT", price: 150, changePct24h: 0.2 }), Core.GENESIS, "2026-12-28T10:00:00.000Z");
  assert.equal(Core.scoreOutcome(flat, 160).status, "ABSTAINED");
});

check("outcome does not mutate the sealed receipt", () => {
  const r = sealDecision(Core.decide({ symbol: "BTCUSDT", price: 100, changePct24h: 3, high: 104, low: 96 }), Core.GENESIS, "2026-12-28T10:00:00.000Z");
  const before = Core.canonical(r);
  Core.scoreOutcome(r, 120);
  assert.equal(Core.canonical(r), before);
});

check("stats count sealed receipts only", () => {
  const r = sealDecision(Core.decide({ symbol: "BTCUSDT", price: 100, changePct24h: 3, high: 104, low: 96 }), Core.GENESIS, "2026-12-28T10:00:00.000Z");
  const st = Core.stats([r], [{ receiptHash: r.hash, outcomePrice: r.signal.target }]);
  assert.deepEqual([st.sealed, st.hits, st.misses, st.hitRate], [1, 1, 0, 100]);
});

check("Arweave payload has tags and honest not uploaded note", () => {
  const r = sealDecision(Core.decide({ symbol: "BTCUSDT", price: 100, changePct24h: 3 }), Core.GENESIS, "2026-12-28T10:00:00.000Z");
  const payload = Core.arweavePayload(r);
  assert.ok(payload.note.includes("NOT been uploaded"));
  assert.ok(payload.tags.some((t) => t.name === "Receipt-Hash" && t.value === r.hash));
  assert.ok(payload.tags.some((t) => t.name === "App-Name" && t.value === "CallProof"));
});

console.log(`\nAll ${passed} CallProof tests passed.`);
