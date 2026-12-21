# How ARGUS chooses a model on the market

## Trusted DYNAMIS routing in production

In managed-trust mode, ARGUS fetches the DYNAMIS provider inventory and the operator's trusted provider IDs at every model call. It filters for a model that can serve the step, then ranks eligible offers using the model's record, provider reliability and expected completion time. The estimate includes active queue, model loading, prompt processing and generation. A cold model gets a fixed 20-second loading allowance until better load measurements are available. Managed-trust routing uses the best score without exploration and calls the next eligible offer if the selected one fails.

The [DYNAMIS operator console](https://dynamis.modelmarket.dev/admin) controls the ARGUS routing mode. **Automatic** is the default. In **Manual**, priority `1` is tried first when eligible, larger numbers follow, and providers without a number come last. For a tie, ARGUS uses the automatic score. Settings take effect on the next model call. Only administrators can change them. ARGUS reads them with its separate read-only credential.

Trusted GPU requests get three times the estimated duration, with a default range of 90 to 240 seconds per attempt. A lower provider timeout can override that range. The timer covers the full response, and an earlier caller cancellation stops the step. ARGUS tries other eligible offers first. If they are exhausted, it can retry a trusted GPU once for a timeout, temporary connection error, or HTTP 408, 429, 502, 503 or 504. The retry counts toward the four-attempt default and respects short `Retry-After` delays. It repeats only the model request for the current step, using any tool results already obtained.

Release `b2374e0a9` set the production cap on attested to 240 seconds per trusted GPU attempt, up from 180. In an isolated test of the release container, the first model response stalled after headers and hit its 1-second attempt timeout, despite a 6-second caller deadline. The retry returned the answer in 1.52 seconds total. With the new image running, the previous public-biography question finished in 17.93 seconds through the full agent loop with one METIS search. Both model steps ran on Windows Qwen 2.5 7B and the meter recorded $0.

In a second production smoke test on 2026-12-11, automatic routing sent the first inference to Windows, then METIS completed the search. A test-only fault returned `503 provider_offline` for the next Windows inference. ARGUS sent the identical messages, including the search result, to the real Mac and returned the answer in 13.46 seconds total. The trace recorded one METIS HTTP request and $0. The fault was scoped to the test process and left the Windows provider available for other requests.

The operator then closed Ollama on Windows after a real METIS response. The test paused between model steps to coordinate the shutdown. The Windows model-list probe returned `502 provider_error`, and the real second inference returned `400 refused` because the provider no longer offered Qwen. Automatic routing sent the same model messages to the Mac, which returned the answer. The trace recorded one METIS request and $0. The run took 138.90 seconds, including 89.08 seconds waiting for the manual shutdown (49.82 seconds excluding that pause).

After Ollama restarted, the relay initially showed Qwen unloaded on Windows, so the first automatic request went to the Mac. Three identical short requests to each warmed model measured median relay times of 0.244 s on Windows and 0.508 s on the Mac. The router still picked the Mac while the relay reported stale loading status. After the relay showed both models loaded, automatic routing picked Windows `qwen2.5:7b` and returned `13` in 0.83 s including discovery. The operator's routing mode stayed automatic throughout.

On 2026-12-11, both trusted providers were available. Using the deployed ARGUS router and the same short `6 + 7` prompt, the router picked Mac with Qwen already loaded while the Windows model was cold (1.59 s). After a separate Windows warm-up call (2.64 s), it picked Windows with the same prompt (0.83 s). Both calls returned `13`. These are elapsed times for single smoke requests through the relay. The manual override and retry after a provider failure were exercised in the release container with fixtures. Production was left in automatic mode.

Release `43187afbb` updated the Dynamis relay on competing-lab and ARGUS on attested. The ARGUS image kept its existing core agent and applied the clock prompt change to it. The separate main-branch changes to prompt sanitization, external DYNAMIS consent and resolved-model pricing were left out of this overlay pending a coordinated ARGUS release and external-provider approval checks.

### When DYNAMIS cannot take a step: `models.<tier>.fallback`

A tier may name a model on another provider for steps the market cannot take:

```json
"core": {
  "ref": "dynamis-trusted/auto",
  "maxTokens": 4096,
  "fallback": { "ref": "deepseek/deepseek-flash", "pricing": { "inputPerM": 0.3, "cachedInputPerM": 0.006, "outputPerM": 1.2 } }
}
```

The fallback runs when every eligible offer failed or none could take the step: the relay or the provider is
unreachable, the answer is 408, 429 or 5xx, the attempt timed out, or no offer qualifies (for example no loaded model
supports function calling for a tool step). A 4xx such as 400 or 401 is not retried there. A step marked `secret` never
goes to the fallback, and neither does a step the caller cancelled. A `private` step can fall back to a configured local
model or a market that enforces ownership; automatic fallback to a separate remote API is refused. The fallback receives
the conversation and tool results, so classification is carried across every step. Personal tasks default to `private`; an explicitly configured public task can use public research without additional
approval. Owner memory, history and private tool output always raise the classification to `private`. Transfers through tools then require exact owner approval. Hosted HTTP
and stdio requests use an isolated public-read tool set without access to the owner's memory or history.
The log names the fallback with the reason, and the token meter counts the step at the fallback's `pricing`.
The prices above are DeepSeek's peak rates for `deepseek-flash` as listed on 2026-12-14 (off-peak is half); check
https://api-docs.deepseek.com/quick_start/pricing before copying them.

## Broader market design

The sections below describe the design from 2026-12-10, including proposed capabilities beyond the trusted DYNAMIS implementation above.

Today each ARGUS tier (`triage`, `core`, `heavy`) names one fixed model in `argus.config.json`. The AIMarket federation now sells models too:

- `dynamis.chat@v1`: a model on a provider's own GPU, through DYNAMIS;
- other hubs' chat capabilities, such as `infer_chat`.

So ARGUS can buy the model for a step instead of naming one. This document says how ARGUS picks among the offers. Price is one input, not the deciding one. The deciding input is how well a model has solved *this kind of step* before.

## 1. The step, not the task, is the unit

ARGUS calls a model per step. Each step is described by:

| Field | Where it comes from |
|---|---|
| task class | `triage`, `classify`, `extract`, `summarize`, `translate`, `code`, `tool-use`, `plan`, `long-reasoning`; set by the runtime from the tier and the tools offered |
| needs tools | the step offers tool definitions |
| prompt tokens, expected output | counted before the call |
| data sensitivity | WARDEN's verdict on what the prompt carries: public / private / secret |
| deadline | what remains of the task's time budget; a chat with the user is shorter than a background job |
| budget | what remains of `maxUsdPerTask` and the mandate |

## 2. Hard filters: an offer either qualifies or it does not

Nothing below is traded against a lower price.

1. **Fit.**
   - The kind is right (chat or embeddings).
   - Function calling is supported when the step needs tools.
   - The context window is at least prompt plus output.
   - A reasoning model qualifies for short-answer classes (classify, triage) only if it returns its answer outside its hidden thinking. On the pilot Mac, qwen3 returned empty text for one-word verdicts.
2. **Privacy.** The provider of an open-market offer sees the prompt; DYNAMIS says so in every listing.
   - Private data goes only to the owner's own GPU, the owner's own circle, or a confidential-computing offer with attestation.
   - Secret data does not leave the machine; only a local model qualifies.
3. **Budget.** The expected cost (prompt × input price + output × output price + per-call price + hub routing fee) fits the remaining budget. A paid call also needs a mandate.
4. **Trust floor.**
   - The offer comes from a node the hub admitted: a signed manifest that passed the assay, not in quarantine.
   - When the owner set a jurisdiction list, the provider's region is on it.
5. **Can finish in time.** Expected time = prompt tokens ÷ prefill speed + output tokens ÷ generation speed + queue. It must fit the deadline. ARGUS's long agent prompt took over 5 minutes on a 27B model on the pilot Mac; the filter has to know that before the call, not after.

   **A guess is not a measurement.** When neither ARGUS's ledger (finished calls of 1000+ prompt tokens) nor the
   provider gives a prefill speed, the speed is guessed from the model's size, calibrated on one 7B Mac. That guess can
   miss by an order of magnitude: on 2026-12-15 it put a 17,065-token tool step at 250 s on the owner's RTX 4060 laptop,
   which answered it in 15 s. An offer refused only on such a guess is therefore not refused for good. When no other
   offer qualifies, the one with the fastest guess gets a first try with the whole deadline (logged as "first try: its
   speed was only guessed"). Its result goes into the ledger, so the next step is judged on a measurement. One try per
   step, so the worst case is one deadline before the tier's `fallback`. After a failed try, that provider and model are
   not tried this way again for six hours.

## 3. The score: what decides among the offers that qualify

```
score = 0.45·Q + 0.20·S + 0.15·R + 0.10·T + 0.10·C
```

All terms are in 0..1. The weights are per tier and are set in config:

| Tier | Weights |
|---|---|
| triage | speed and cost weigh more: Q 0.30, S 0.30, C 0.25 |
| heavy | quality weighs most: Q 0.65 |

- **Q, quality on this task class.** Measured, not declared. See section 4.
- **S, speed.**
  - Expected time from the measured numbers, scaled against the deadline.
  - DYNAMIS measures tokens per second per provider and model.
  - The hub publishes p50 latency per capability.
  - A model already loaded in GPU memory beats one that must be loaded first.
- **R, reliability.** Delivered ÷ attempted over 30 days, from hub observations and ARGUS's own record. Timeouts, empty answers and malformed tool calls count as failures.
- **T, trust.**
  - The hub's trust score for the seller and signed receipts on answers.
  - For DYNAMIS, how long the provider has served without a refusal or a dispute.
- **C, cost.** Expected USD for this step, scaled so the cheapest qualifying offer scores 1.

## 4. Quality: how ARGUS learns which model solves which step

ARGUS keeps a local ledger, `~/.argus/model-outcomes.jsonl`. It holds one line per step: model, offer, task class, tokens, time, cost and outcome. The ledger holds no prompt text.

The outcome of a step is scored from signals ARGUS already has, strongest first:

1. **Verified.** A deterministic check passed:
   - tests ran green;
   - the WARDEN verdict;
   - an oracle or HISTOR answer agreed;
   - the produced JSON matched its schema.
2. **Structural.**
   - The tool call parsed and matched the tool's schema.
   - The answer ended with `stop`, not `length`.
   - The text is not empty.
   - No retry was needed.
3. **The user.** The answer was accepted, or the user asked again, corrected it, or rated it.
4. **Spot checks.** For non-sensitive steps, a small sample (≤ 2 %) is re-asked of a stronger model, which judges the answer. This costs money, so it stays off when the budget is tight.

Q is the smoothed success rate per (model, task class): `(successes + 2·prior) / (attempts + 2)`. The prior comes from the model's size and public evaluations until ARGUS has its own data. A model's Q is shared across providers that serve the same model file (same SHA-256), so a new provider of a known model starts with that model's record.

**Exploration.** About 5 % of cheap, non-sensitive steps go to the best qualifying offer that ARGUS has not tried enough (< 10 attempts in that class). Without this, a new provider never gets the chance to show it is good. Exploration never applies to private data, paid heavy steps or a step with a tight deadline.

## 5. Calling and falling back

- ARGUS takes the top three. The first gets the call, with the timeout from section 2.5.
- On a timeout, a 5xx, an empty answer or a malformed tool call, the next offer gets the same step.
- Each attempt goes into the ledger.
- A provider that fails three times in a row is skipped for 30 minutes.
- When no market offer qualifies, the configured fixed model for the tier is used, as today.

## 6. What the market has to publish for this to work

| Fact | Today |
|---|---|
| price per call / per million tokens | hub listing; DYNAMIS `buyerTariffs` |
| p50 latency, observations, trust | hub search result |
| generation speed per provider | DYNAMIS `measuredTokPerSec` (filled as calls are served) |
| loaded in GPU memory | DYNAMIS models list |
| context window | LM Studio reports it; to be added to `/market/v1/models` |
| function calling supported | to be added per model |
| reasoning model, answer outside thinking | to be added per model |
| prefill speed | to be measured by the agent and published |
| model file SHA-256 | the provider app computes it for own models; to be published |

## 7. Order of work

1. DYNAMIS publishes context window, function calling, reasoning flag and prefill speed per model.
2. ARGUS gets a `market` provider kind that reads offers from DYNAMIS and the hub.
3. The selector with the hard filters and the score, plus the outcome ledger.
4. Exploration, then spot checks.

Each step comes with tests. The first three do not change behaviour for a user who keeps fixed models in the config.
