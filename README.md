# CallProof

### Seal the call before the outcome.

Every AI trading call is easy to fake after price moves. Screenshots get edited, losing calls get deleted, and entry prices quietly improve in hindsight. CallProof fixes the order of events: the agent seals its paper signal, its exact inputs, and its reasoning in a hash chained receipt before the outcome is known. Later, anyone can verify that nothing was rewritten.

Built fresh for the Decentralize AI Hackathon by HackerNoon, Round 2, targeting the MEXC AI trading track, Arweave verifiable records, and Nosana compute.

## Judges start here

| Check | Where |
|---|---|
| Live demo | https://callproof-agent.netlify.app/ |
| Repository | Placeholder: repo URL to be added after Isaac approves publishing |
| Run the agent live | `node scripts/agent.mjs BTCUSDT` |
| Verify the sample receipt | `node scripts/agent.mjs --verify proof/sample-bundle.json` |
| Tests | `npm test` (13 tests) |
| Web app locally | `npm run serve`, then open http://localhost:4174 |
| HackerNoon entry draft | `ENTRY.md` |
| Nosana job definition | `nosana/job.json` plus `Dockerfile` |

## What it does

1. **Snapshot.** Fetches a live 24h ticker from the MEXC public API, for example `https://api.mexc.com/api/v3/ticker/24hr?symbol=BTCUSDT`. Symbol selector covers BTC, ETH, SOL, BNB, XRP, and DOGE, and you can type your own symbol. If the browser fetch fails, the app says so plainly and offers manual inputs. It never invents live data.
2. **Decide.** A deterministic, transparent, rule based agent reads momentum, 24h range, volume, and optional RSI. It outputs LONG, SHORT, or NO TRADE, with confidence, entry, invalidation, target, and reasoning lines tied to the input numbers. NO TRADE is a valid honest output on flat days and when RSI says the move is being chased.
3. **Seal.** The receipt is canonical JSON with sorted keys, hashed with SHA-256 through WebCrypto in the browser and node:crypto in the CLI. Each receipt links to the previous receipt hash, forming a chain stored in localStorage and exportable as a bundle JSON.
4. **Verify.** Paste any bundle and CallProof recomputes every hash and chain link, PASS or FAIL per receipt. The tamper demo edits a copy, for example raising the entry price by 5 percent, and shows FAIL while the original stays untouched.
5. **Score.** Later, record an outcome price against a sealed receipt. Hit, miss, open, and abstained stats come from sealed receipts only. Outcomes are stored separately by receipt hash and never mutate the sealed call.

## Proof it runs

Real CLI run on 2026-12-28 against live MEXC data:

```text
CallProof agent v1.0.0 (rule based, paper only, not financial advice)
Symbol: BTCUSDT  Price: 48283.84  24h: -3.07%  Source: MEXC live
Signal: SHORT  Confidence: 78/100
Entry: 48283.84  Invalidation: 49200.93360019  Target: 46449.65279962
Sealed at: 2026-12-28T10:32:15.356Z
Receipt hash: 0050a24c06065c1b0254d9e687318e683990ec0285c9b8352a920ff96bd36ee8
Prev hash: GENESIS
```

Verification of that exact bundle, saved at `proof/sample-bundle.json`:

```text
#1 BTCUSDT SHORT PASS hash=ok chain=ok
  0050a24c06065c1b0254d9e687318e683990ec0285c9b8352a920ff96bd36ee8
VERIFY PASS
```

Test run:

```text
All 13 CallProof tests passed.
```

Tests cover canonical hashing, hash stability, LONG, SHORT, and NO TRADE rules, RSI abstention, chain linking, tamper detection, broken chain detection, outcome scoring, outcome immutability, scorecard stats, and the Arweave payload format.

## Architecture

```text
MEXC public API or manual snapshot
        |
        v
core.js decide()        rule based agent, shared by browser, CLI, tests
        |
        v
canonical JSON          sorted keys at every level
        |
        v
SHA-256 receipt         prevHash chain, sealedAt, agent version
        |
        +--> localStorage chain + bundle export + verifier + scorecard
        +--> Arweave ready payload with tags (export only, not uploaded)
        +--> CLI and container for Nosana deployment (ready, not yet run)
```

Files: `index.html`, `styles.css`, `app.js` for the web app. `core.js` for shared logic. `scripts/agent.mjs` for the CLI. `scripts/test.mjs` for tests. `nosana/job.json` and `Dockerfile` for decentralized compute deployment. `ENTRY.md` for the HackerNoon draft. `proof/sample-bundle.json` for a real sealed receipt anyone can verify.

## Why MEXC, Arweave, and Nosana

- **MEXC** supplies the live market snapshot the agent reasons over, and the track asks for AI powered trading and AI agent economies. CallProof is the accountability layer those agents are missing.
- **Arweave** is where a sealed receipt belongs for the long term. A hash chain in localStorage proves tampering, but permanent storage proves the receipt existed and cannot quietly disappear. The export format carries the receipt JSON plus tags: App-Name, Content-Type, Signal, Symbol, Receipt-Hash, Prev-Hash, and Sealed-At.
- **Nosana** is where the agent should run. The same CLI ships in a container with a Nosana job definition, so signal generation can move from one private laptop to decentralized GPU and CPU capacity.

## Honest limits

- The agent is rule based and deterministic. It is not an LLM and it does not claim to be one. The rules are readable in `core.js`.
- Paper signals only. CallProof executes no trades, holds no keys, connects to no exchange account, and gives no financial advice.
- No returns are claimed. The scorecard starts empty and only counts outcomes recorded against sealed receipts.
- The Arweave export is ready to upload. Nothing has been uploaded to Arweave yet. That step needs a wallet or storage credits and the owner approval.
- The Nosana job definition and Dockerfile are ready to deploy. The job has not been run on Nosana yet, and the image placeholder must be replaced after the container is published with approval.
- A hash chain proves a receipt was not changed after sealing. On its own it does not prove the sealing time to a third party. Permanent storage with a public timestamp is the next step, which is exactly why the Arweave track matters.
- MEXC priceChangePercent is a fraction, so the code multiplies by 100 and says so in a comment. RSI is not in the ticker endpoint, so it is optional and user supplied, never fabricated.

## Run it

```bash
npm test
node scripts/agent.mjs BTCUSDT
node scripts/agent.mjs ETHUSDT --out my-bundle.json
node scripts/agent.mjs --verify my-bundle.json
npm run serve
```

Node 18 or newer. No dependencies. No secrets anywhere in this project.

## License

MIT. Copyright 2026 Sogunle Oluwagbotemi Isaac.
