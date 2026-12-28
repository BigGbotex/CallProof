# Every AI Trading Call Is Fake Until It Is Sealed Before the Outcome

Tags: #decentralize-ai #decentralize-ai-hackathon #crypto-ai-trading #ai-agent-tokens #arweave #decentralized-storage #agentic-ai

Live demo: https://callproof-agent.netlify.app/
Repository: https://github.com/BigGbotex/CallProof

## Context: the problem I am building for

AI trading agents are everywhere now, and almost none of them can prove their own track record. A call is posted after the move. A screenshot shows the entry that worked. The losing calls disappear. Even an honest builder has no clean way to answer the simplest question a user should ask: did you actually say that, at that price, before it happened?

I build in markets and AI evaluation, so I see both sides of this. In evaluation work, a claim without a reproducible record is just an opinion. In trading, the same standard should apply. If an agent wants trust, its calls need receipts that were sealed before the outcome was known, in a format anyone can check without asking the agent for permission.

That is why I built CallProof for the Decentralize AI Hackathon. The tagline is the whole product: seal the call before the outcome.

## Strategy: how CallProof works

CallProof takes a live market snapshot from the MEXC public API, runs a transparent agent over it, and seals the result in a tamper evident receipt.

The flow has five steps:

1. **Snapshot.** The app fetches the 24h ticker for a symbol such as BTCUSDT from MEXC, or accepts a manual snapshot if the browser fetch fails. If live data cannot be fetched, the app says so. It never invents a price.
2. **Decide.** The agent reads 24h momentum, range, volume, and optional RSI. It outputs LONG, SHORT, or NO TRADE, with a confidence score, entry, invalidation, target, and reasoning lines that quote the exact input numbers. On a flat day, the honest answer is NO TRADE, and the agent says that instead of forcing a call for content.
3. **Seal.** The receipt contains the inputs, the signal, the reasoning, the agent version, and a timestamp. It is written as canonical JSON with sorted keys and hashed with SHA-256. Each receipt also carries the hash of the previous receipt, so the calls form a chain. Deleting or editing an old call breaks every link after it.
4. **Verify.** Anyone can paste a receipt bundle into the verifier. CallProof recomputes every hash and checks every chain link, PASS or FAIL per receipt. There is a tamper demo button that edits a copy of your latest receipt, raising the entry price by 5 percent, and the verifier immediately shows FAIL. The original is untouched.
5. **Score.** When the outcome is known, you record the outcome price against the sealed receipt. The scorecard counts hits, misses, open calls, and abstentions from sealed receipts only. The outcome record references the receipt hash and never edits the sealed call, so the track record cannot be improved after the fact.

Here is a real receipt from a live run on 28 December 2026. Bitcoin was down 3.07 percent on the day, so the agent sealed a SHORT paper signal at 48283.84 with confidence 78:

```text
Signal: SHORT  Confidence: 78/100
Entry: 48283.84  Invalidation: 49200.93360019  Target: 46449.65279962
Receipt hash: 0050a24c06065c1b0254d9e687318e683990ec0285c9b8352a920ff96bd36ee8
```

That bundle ships in the repository, and one command verifies it:

```bash
node scripts/agent.mjs --verify proof/sample-bundle.json
```

## Model: architecture, tools, and infrastructure

The agent logic lives in one shared core file used by the browser app, the CLI, and the tests, so the signal a judge sees on the web is produced by the exact code the CLI runs. There are no dependencies and no secrets in the project.

Three sponsor layers map directly onto the design:

- **MEXC** is the market data source and the trading context. The public ticker endpoint feeds the agent, and the project speaks to the AI trading and AI agent economy themes of the track. One detail worth sharing: MEXC returns priceChangePercent as a fraction, so minus 0.031 means minus 3.1 percent. The code converts it and documents why, because a silent factor of 100 error is exactly the kind of thing verifiable systems should catch.
- **Arweave** is the permanent home a sealed receipt deserves. A local hash chain proves a receipt was not edited, but permanent storage also proves it existed at a public point in time and cannot quietly vanish. CallProof already exports an Arweave ready payload: the canonical receipt JSON plus tags for App-Name, Signal, Symbol, Receipt-Hash, Prev-Hash, and Sealed-At. To be clear about status, that export is ready to upload and has not been uploaded yet. Uploading is the next step once storage credits or a wallet are in place.
- **Nosana** is where the agent should run. The CLI ships with a Dockerfile and a Nosana job definition, so the same sealed signal generation can run on decentralized compute instead of one private machine. That job is ready to deploy and has not been run on Nosana yet. I would rather state that plainly than claim a deployment that has not happened.

## What is verified, and what is not claimed

Verified today: 13 automated tests pass, covering canonical hashing, LONG, SHORT, and NO TRADE rules, chain linking, tamper detection, broken chain detection, outcome scoring, and the Arweave payload format. The CLI runs against live MEXC data and produces a receipt that the verifier accepts. The live web app was verified end to end on 28 December 2026: live BTC price loaded through a same-origin proxy (MEXC sends no CORS header, so browsers cannot read it directly), the agent sealed a SHORT call at 48698.13 with confidence 69, receipt 076fc383ed4fd24384c6ac556abb524ca19dc2c7e8969d2652033c13a4d5f421, the verifier showed PASS, and the tamper demo showed FAIL on an edited copy while the original stayed untouched.

Not claimed: the agent is rule based and deterministic, not an LLM. These are paper signals only. CallProof executes no trades, holds no keys, and gives no financial advice. No returns are claimed anywhere, because the scorecard starts empty and only sealed calls can enter it. That restraint is the point of the product.

## Where this goes next

First, upload sealed receipts to Arweave so each call gets a permanent public timestamp. Second, run the agent on Nosana on a schedule, sealing calls whether anyone is watching or not, including the NO TRADE days that signal sellers usually hide. Third, publish the running scorecard from sealed receipts only, so the track record is a verification exercise instead of a marketing page.

An AI agent that cannot show sealed receipts is asking for trust it has not earned. CallProof makes the receipt the product, and decentralized infrastructure is what makes the receipt mean something.

Seal the call before the outcome.
