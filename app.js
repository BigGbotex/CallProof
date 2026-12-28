(function () {
  "use strict";
  var Core = window.CallProofCore;
  var $ = function (id) { return document.getElementById(id); };
  var currentDecision = null;
  var CHAIN_KEY = "callproof.receipts.v1";
  var OUTCOME_KEY = "callproof.outcomes.v1";

  function load(key) {
    try { return JSON.parse(localStorage.getItem(key) || "[]"); } catch (e) { return []; }
  }
  function save(key, value) { localStorage.setItem(key, JSON.stringify(value)); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  async function sha256(text) {
    var bytes = new TextEncoder().encode(text);
    var digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest)).map(function (b) {
      return b.toString(16).padStart(2, "0");
    }).join("");
  }
  async function seal(decision, prevHash) {
    var body = Core.receiptBody(decision, prevHash);
    body.hash = await sha256(Core.canonical(body));
    return body;
  }
  async function verifyBundle(bundle) {
    var receipts = bundle.receipts || bundle;
    if (!Array.isArray(receipts)) throw new Error("Bundle must contain a receipts array.");
    var results = [];
    for (var i = 0; i < receipts.length; i++) {
      var r = receipts[i];
      var copy = Object.assign({}, r);
      var claimed = copy.hash;
      delete copy.hash;
      var recomputed = await sha256(Core.canonical(copy));
      var hashOk = recomputed === claimed;
      var chainOk = i === 0 ? true : r.prevHash === receipts[i - 1].hash;
      results.push({ index: i, symbol: r.input && r.input.symbol, direction: r.signal && r.signal.direction, hashOk: hashOk, chainOk: chainOk, pass: hashOk && chainOk, hash: claimed });
    }
    return results;
  }
  function download(name, data) {
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  function symbol() {
    return ($("symbolCustom").value || $("symbolSelect").value).toUpperCase().trim();
  }
  function setStatus(msg) { $("fetchStatus").textContent = msg; }

  $("fetchBtn").addEventListener("click", async function () {
    var sym = symbol();
    setStatus("Fetching " + sym + " from MEXC public API...");
    try {
      var res = await fetch("/.netlify/functions/mexc?symbol=" + encodeURIComponent(sym)).catch(function(){ return fetch("https://api.mexc.com/api/v3/ticker/24hr?symbol=" + encodeURIComponent(sym)); });
      if (!res.ok) throw new Error("MEXC returned HTTP " + res.status);
      var d = await res.json();
      if (!d.lastPrice) throw new Error("MEXC response had no lastPrice for " + sym);
      $("price").value = d.lastPrice;
      // MEXC priceChangePercent is a fraction, for example -0.031 means -3.1 percent.
      $("change").value = (Number(d.priceChangePercent) * 100).toFixed(4);
      $("volume").value = d.quoteVolume || "";
      $("high").value = d.highPrice || "";
      $("low").value = d.lowPrice || "";
      setStatus("Live MEXC snapshot loaded for " + sym + " at " + new Date().toLocaleTimeString() + ". RSI is not in this endpoint, so it stays blank unless you supply it.");
      decide("MEXC live");
    } catch (err) {
      setStatus("Live fetch failed (" + err.message + "). No live data was invented. Enter a manual snapshot below, or try the CLI: node scripts/agent.mjs " + sym);
    }
  });

  var examples = {
    long: { symbol: "BTCUSDT", price: 50000, change: 3.4, volume: 240000000, high: 51200, low: 47800, rsi: 58 },
    short: { symbol: "ETHUSDT", price: 3000, change: -4.2, volume: 180000000, high: 3180, low: 2940, rsi: 42 },
    flat: { symbol: "SOLUSDT", price: 150, change: 0.3, volume: 40000000, high: 153, low: 147, rsi: 51 }
  };
  document.querySelectorAll("[data-example]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var e = examples[btn.dataset.example];
      $("symbolCustom").value = e.symbol;
      $("price").value = e.price; $("change").value = e.change; $("volume").value = e.volume;
      $("high").value = e.high; $("low").value = e.low; $("rsi").value = e.rsi;
      setStatus("Example numbers loaded as a starting point. Replace them with your own symbol and numbers any time.");
      decide("example");
    });
  });

  function decide(source) {
    try {
      currentDecision = Core.decide({
        symbol: symbol(),
        price: $("price").value,
        changePct24h: $("change").value,
        quoteVolume24h: $("volume").value,
        high: $("high").value,
        low: $("low").value,
        rsi: $("rsi").value,
        source: source || "manual"
      });
    } catch (err) {
      alert(err.message);
      return;
    }
    var s = currentDecision.signal;
    $("signalEmpty").hidden = true;
    $("signalBox").hidden = false;
    $("stamp").hidden = true;
    $("sealedHash").textContent = "";
    var dir = $("direction");
    dir.textContent = s.direction;
    dir.className = s.direction === "LONG" ? "long" : s.direction === "SHORT" ? "short" : "notrade";
    $("confidenceLabel").textContent = "Confidence " + s.confidence + " / 100";
    requestAnimationFrame(function () { $("gaugeFill").style.width = s.confidence + "%"; });
    $("entry").textContent = s.entry == null ? "No entry" : s.entry;
    $("invalidation").textContent = s.invalidation == null ? "-" : s.invalidation;
    $("target").textContent = s.target == null ? "-" : s.target;
    $("reasoning").innerHTML = s.reasoning.map(function (line) { return "<li>" + esc(line) + "</li>"; }).join("");
  }
  $("decideBtn").addEventListener("click", function () { decide("manual"); });

  function typeHash(text) {
    var el = $("sealedHash");
    el.textContent = "";
    var i = 0;
    var timer = setInterval(function () {
      el.textContent = "Receipt hash: " + text.slice(0, ++i);
      if (i >= text.length) clearInterval(timer);
    }, 12);
  }

  $("sealBtn").addEventListener("click", async function () {
    if (!currentDecision) return;
    var receipts = load(CHAIN_KEY);
    var prev = receipts.length ? receipts[receipts.length - 1].hash : Core.GENESIS;
    var receipt = await seal(currentDecision, prev);
    receipts.push(receipt);
    save(CHAIN_KEY, receipts);
    $("stamp").hidden = false;
    typeHash(receipt.hash);
    render();
  });

  function render() {
    var receipts = load(CHAIN_KEY);
    var outcomes = load(OUTCOME_KEY);
    $("chainList").innerHTML = receipts.length ? receipts.slice().reverse().map(function (r) {
      return '<div class="receipt"><span class="badge">' + esc(r.signal.direction) + '</span> <strong>' + esc(r.input.symbol) +
        '</strong> at ' + esc(r.input.price) + ' <span class="status">sealed ' + esc(r.sealedAt) + '</span><br><code>hash ' + esc(r.hash) +
        '</code><br><code>prev ' + esc(r.prevHash) + "</code></div>";
    }).join("") : '<div class="empty">No receipts sealed in this browser yet.</div>';

    var st = Core.stats(receipts, outcomes);
    var cells = [
      [st.sealed, "Sealed"], [st.hits, "Hits"], [st.misses, "Misses"],
      [st.open, "Still open"], [st.abstained, "Abstained"],
      [st.hitRate == null ? "-" : st.hitRate + "%", "Hit rate, scored only"]
    ];
    $("stats").innerHTML = cells.map(function (c) {
      return '<div class="stat"><b>' + esc(c[0]) + "</b><span>" + esc(c[1]) + "</span></div>";
    }).join("");

    var byHash = {};
    outcomes.forEach(function (o) { byHash[o.receiptHash] = o; });
    $("outcomeList").innerHTML = receipts.length ? receipts.slice().reverse().map(function (r) {
      var existing = byHash[r.hash];
      var result = existing ? Core.scoreOutcome(r, existing.outcomePrice) : null;
      return '<div class="outcome"><div><strong>' + esc(r.input.symbol) + " " + esc(r.signal.direction) + "</strong> entry " +
        esc(r.signal.entry == null ? "none" : r.signal.entry) + (result ? ' <span class="badge">' + esc(result.status) + " " + esc(result.movePct) + "%</span>" : "") +
        '</div><label>Outcome price<input type="number" step="any" id="outcome-' + esc(r.hash.slice(0, 12)) + '" value="' + (existing ? esc(existing.outcomePrice) : "") + '"></label>' +
        '<button class="btn" type="button" data-outcome="' + esc(r.hash) + '">Record outcome</button></div>';
    }).join("") : '<div class="empty">Seal a call first. Outcomes can only attach to sealed receipts.</div>';

    document.querySelectorAll("[data-outcome]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var hash = btn.dataset.outcome;
        var input = $("outcome-" + hash.slice(0, 12));
        var price = Number(input.value);
        if (!isFinite(price) || price <= 0) { alert("Enter a positive outcome price."); return; }
        var list = load(OUTCOME_KEY).filter(function (o) { return o.receiptHash !== hash; });
        list.push({ receiptHash: hash, outcomePrice: price, recordedAt: new Date().toISOString() });
        save(OUTCOME_KEY, list);
        render();
      });
    });
  }

  $("exportBtn").addEventListener("click", function () {
    download("callproof-bundle.json", { version: Core.RECEIPT_VERSION, exportedAt: new Date().toISOString(), receipts: load(CHAIN_KEY), outcomes: load(OUTCOME_KEY) });
  });
  $("arweaveBtn").addEventListener("click", function () {
    var receipts = load(CHAIN_KEY);
    if (!receipts.length) { alert("Seal a receipt first."); return; }
    download("callproof-arweave-payload.json", {
      note: "Upload ready payloads only. Nothing here has been uploaded to Arweave.",
      payloads: receipts.map(function (r) { return Core.arweavePayload(r); })
    });
  });
  $("clearBtn").addEventListener("click", function () {
    if (!confirm("Clear the local receipt chain and outcomes in this browser? Export first if you need them.")) return;
    save(CHAIN_KEY, []); save(OUTCOME_KEY, []); render();
  });

  $("loadMineBtn").addEventListener("click", function () {
    $("verifyInput").value = JSON.stringify({ receipts: load(CHAIN_KEY), outcomes: load(OUTCOME_KEY) }, null, 2);
  });
  $("tamperBtn").addEventListener("click", function () {
    var receipts = JSON.parse(JSON.stringify(load(CHAIN_KEY)));
    if (!receipts.length) { alert("Seal a receipt first, then run the tamper demo on a copy."); return; }
    var target = receipts[receipts.length - 1];
    if (target.signal.entry != null) target.signal.entry = target.signal.entry * 1.05;
    else target.input.price = target.input.price * 1.05;
    $("verifyInput").value = JSON.stringify({ receipts: receipts }, null, 2);
    runVerify();
  });
  async function runVerify() {
    try {
      var bundle = JSON.parse($("verifyInput").value);
      var results = await verifyBundle(bundle);
      var allPass = results.every(function (r) { return r.pass; });
      $("verifyResult").className = "";
      $("verifyResult").innerHTML = '<p class="' + (allPass ? "pass" : "fail") + '"><strong>' +
        (allPass ? "PASS: every receipt hash and chain link checks out." : "FAIL: at least one receipt was changed or the chain is broken.") +
        "</strong></p>" + results.map(function (r) {
          return '<div class="receipt">#' + (r.index + 1) + " " + esc(r.symbol || "") + " " + esc(r.direction || "") +
            ' <span class="' + (r.pass ? "pass" : "fail") + '">' + (r.pass ? "PASS" : "FAIL") + "</span>" +
            '<br><span class="status">hash ' + (r.hashOk ? "ok" : "mismatch") + ", chain link " + (r.chainOk ? "ok" : "broken") +
            "</span><br><code>" + esc(r.hash || "") + "</code></div>";
        }).join("");
    } catch (err) {
      $("verifyResult").className = "empty";
      $("verifyResult").textContent = "Could not verify: " + err.message;
    }
  }
  $("verifyBtn").addEventListener("click", runVerify);

  // Presentational only: reveal on scroll, hero live price chip, hero CTA.
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var revealEls = document.querySelectorAll(".reveal");
  if (reduced || !("IntersectionObserver" in window)) {
    revealEls.forEach(function (el) { el.classList.add("in"); });
  } else {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
      });
    }, { threshold: 0.08 });
    revealEls.forEach(function (el) { io.observe(el); });
  }
  var heroRun = $("heroRun");
  if (heroRun) heroRun.addEventListener("click", function () { $("fetchBtn").click(); });
  (async function heroChip() {
    var priceEl = $("heroPrice"), changeEl = $("heroChange");
    if (!priceEl) return;
    try {
      var res = await fetch("/.netlify/functions/mexc?symbol=BTCUSDT").catch(function(){ return fetch("https://api.mexc.com/api/v3/ticker/24hr?symbol=BTCUSDT"); });
      if (!res.ok) throw new Error("HTTP " + res.status);
      var d = await res.json();
      var target = Number(d.lastPrice);
      if (!isFinite(target) || target <= 0) throw new Error("no price");
      var pct = Number(d.priceChangePercent) * 100;
      changeEl.textContent = (pct >= 0 ? "+" : "") + pct.toFixed(2) + "% in 24h";
      changeEl.className = "chip-change " + (pct >= 0 ? "up" : "down");
      if (reduced) { priceEl.textContent = "$" + target.toLocaleString("en-US", { maximumFractionDigits: 2 }); return; }
      var start = null;
      function tick(ts) {
        if (!start) start = ts;
        var p = Math.min(1, (ts - start) / 900);
        var eased = 1 - Math.pow(1 - p, 3);
        priceEl.textContent = "$" + (target * eased).toLocaleString("en-US", { maximumFractionDigits: 2 });
        if (p < 1) requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    } catch (err) {
      priceEl.textContent = "Live price unavailable here";
      changeEl.textContent = "Use Fetch live or a manual snapshot below. Nothing is invented.";
      changeEl.className = "chip-change";
    }
  })();

  render();
})();
