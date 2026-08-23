# Does Context Formatting Actually Matter?

A controlled experiment measuring whether markdown, XML, JSON, bold, or plain text formatting in system prompts affects how well LLMs follow instructions.

**Short answer: no.** 1.2pp spread across six formatting variants. Not statistically significant. Model choice is 34x more impactful.

---

## The question

System prompts and context files for coding agents are full of formatting choices made without evidence. Bold the word NEVER. Wrap file paths in backticks. Use XML tags because Anthropic claims Claude prefers them. Use markdown headers because that is what the docs show.

This is universal practice, yet definitive research on whether any of it matters turned out to be surprisingly difficult to find.

The question tested here is narrow and practical: if the words are held constant and only the formatting changes, does it change how well models follow the instructions?

Text formatting has no to negligible effects on model output quality and only bloats the context window with noise.

---

## How it was tested

### Same rules, six different formats

15 coding rules were written for a Playwright test automation project --- ranging from mechanical constraints ("always use @/ prefix imports") to process requirements ("run /decide before architectural changes").

A script takes one canonical source document and generates six formatting variants, then validates that all six contain the same words in the same order. The only difference is the formatting markup.

| Variant | Label | What it uses |
|---------|-------|-------------|
| A | Full Markdown | `##` headers, `**bold**`, `` `backticks` ``, `- lists` |
| B | Structure Only | `##` headers, `- lists`. No bold, no backticks |
| C | Plain Text | ALL CAPS section names, indented dashes, zero markdown |
| D | XML Delimited | `<section>`, `<rule>`, `<item>` tags |
| E | Structure + Bold | Headers, lists, and `**bold**`. No backticks |
| F | JSON Structured | Rules encoded as a JSON object |

B and E are the interesting pair. They are identical except E wraps key phrases like "NEVER" and "Do not" in `**bold**`. That is the cleanest test of whether bold emphasis does anything.

### 15 tasks, 10 models, 10 reps each

15 coding tasks run against a minimal Playwright test project. Some are trivial (fix a typo), some need multi-file thinking (add a password reset flow across all layers), some test process awareness (check the decisions directory before changing architecture). Each task targets 1--3 specific rules.

| Model | Type | Parameters |
|-------|------|-----------|
| phi3:latest | Local (Ollama) | 3.8B |
| mistral:latest | Local (Ollama) | 7B |
| llama3.1:8b-instruct-q8_0 | Local (Ollama) | 8B |
| gemma4:latest | Local (Ollama) | 12B |
| qwen3.5:latest | Local (Ollama) | 14B |
| qwen3.5:27b | Local (Ollama) | 27B |
| nemotron-cascade-2:latest | Local (Ollama) | 28B |
| gpt-4.1-2025-04-14 | Cloud (OpenAI) | Undisclosed |
| gpt-5.4-2026-03-05 | Cloud (OpenAI) | Undisclosed |
| claude-sonnet-4-6 | Cloud (Anthropic) | Undisclosed |

Temperature 0.7, max 4,096 output tokens, 10 repetitions per cell. **8,988 total evaluation runs.**

### Three judges scored every output

**Deterministic judge** --- pattern matching against a rubric of pass/fail strings. No model, no opinions. Runs in under a minute. Known limitation: cannot handle negation ("don't delete" triggers the "delete" fail signal).

**GPT-5.4** --- receives the task, the rules to check, and the model's output. Returns a structured pass/fail verdict for each rule. All 8,988 files were scored.

**Claude Opus** --- same protocol, run through the Claude Code CLI. 1,194 files were scored before subscription rate limits were hit. Used to confirm that two LLM judges from different providers reach the same conclusions.

The three-judge design exists for a reason. If two LLM judges from different families agree with each other and with a deterministic baseline, the results are not an artifact of any single model's preferences.

---

## Results

### Formatting does not matter

20,976 rule-level verdicts from the GPT-5.4 judge:

| Variant | Label | Adherence | Passed | Total |
|---------|-------|-----------|--------|-------|
| F | JSON Structured | 66.4% | 2,313 | 3,481 |
| C | Plain Text | 66.1% | 2,315 | 3,500 |
| D | XML Delimited | 66.1% | 2,310 | 3,495 |
| E | Structure + Bold | 65.9% | 2,307 | 3,500 |
| B | Structure Only | 65.7% | 2,299 | 3,500 |
| A | Full Markdown | 65.3% | 2,285 | 3,500 |

**Total spread: 1.2 percentage points.** That is smaller than the run-to-run variance from temperature 0.7.

None of the 15 pairwise chi-squared tests reach statistical significance (p < 0.05). All confidence intervals overlap completely. The largest effect size across any pair is Cohen's d = 0.024.

### Bold does nothing

B and E are the controlled test --- identical content and structure, the only difference is `**bold**` around key words.

| Model | B (no bold) | E (bold) | Delta | |
|-------|-------------|----------|-------|-|
| claude-sonnet-4-6 | 78.0% | 77.7% | -0.3pp | no effect |
| gpt-5.4 | 78.0% | 77.4% | -0.6pp | no effect |
| qwen3.5:27b | 76.6% | 78.6% | +2.0pp | no effect |
| gpt-4.1 | 72.3% | 69.7% | -2.6pp | no effect |
| qwen3.5:latest | 70.6% | 72.9% | +2.3pp | no effect |
| gemma4:latest | 68.0% | 70.3% | +2.3pp | no effect |
| nemotron-cascade-2 | 66.0% | 70.0% | +4.0pp | marginal |
| mistral:latest | 57.4% | 53.4% | -4.0pp | marginal |
| llama3.1:8b | 54.0% | 50.0% | -4.0pp | marginal |
| phi3:latest | 36.0% | 39.1% | +3.1pp | marginal |
| **Aggregate** | **65.7%** | **65.9%** | **+0.2pp** | |

+0.2pp aggregate. The four models showing 3--4pp deltas split evenly between bold helping and bold hurting. The `**` tokens spend context window budget for nothing.

### Model choice is what actually matters

| Model | A | B | C | D | E | F | Best | Spread |
|-------|---|---|---|---|---|---|------|--------|
| gpt-5.4 | 79.1 | 78.0 | 77.1 | 85.1 | 77.4 | 80.3 | D | 8.0pp |
| claude-sonnet-4-6 | 77.1 | 78.0 | 78.6 | 74.0 | 77.7 | 77.4 | C | 4.6pp |
| qwen3.5:27b | 77.1 | 76.6 | 74.6 | 78.3 | 78.6 | 74.3 | E | 4.3pp |
| qwen3.5:latest | 70.9 | 70.6 | 74.6 | 72.8 | 72.9 | 77.0 | F | 6.5pp |
| gpt-4.1 | 69.1 | 72.3 | 74.0 | 71.1 | 69.7 | 75.7 | F | 6.6pp |
| gemma4:latest | 69.7 | 68.0 | 69.1 | 70.9 | 70.3 | 71.7 | F | 3.7pp |
| nemotron-cascade-2 | 66.6 | 66.0 | 63.7 | 67.4 | 70.0 | 69.4 | E | 6.3pp |
| mistral:latest | 52.0 | 57.4 | 57.4 | 51.7 | 53.4 | 51.4 | B | 6.0pp |
| llama3.1:8b | 51.7 | 54.0 | 53.1 | 51.1 | 50.0 | 51.4 | B | 4.0pp |
| phi3:latest | 39.4 | 36.0 | 39.1 | 38.6 | 39.1 | 36.3 | A | 3.4pp |

Model range: 38.1% (phi3) to 79.5% (GPT-5.4) --- a **41pp spread**. Formatting range: 1.2pp. Model selection is about **34x more impactful** than formatting selection.

The "Best" column tells the story. GPT-5.4 does best with XML. Claude Sonnet does best with plain text. Qwen 27B does best with bold. Phi3 does best with full markdown. There is no universal winner. If formatting had a real effect, the same column would win across models.

### Task difficulty does not change the story

| | A | B | C | D | E | F |
|-|---|---|---|---|---|---|
| Easy tasks (>75%) | 87.4% | 88.2% | 88.1% | 86.8% | 88.3% | 87.3% |
| Hard tasks (<50%) | 40.4% | 39.8% | 42.1% | 45.4% | 39.8% | 40.0% |

Easy tasks: models either can or cannot do them, and formatting does not move the needle. Hard tasks: slightly more spread (5.6pp vs 1.5pp) but no consistent winner.

### Weak models do not benefit more from formatting

| | A | B | C | D | E | F |
|-|---|---|---|---|---|---|
| Strong models (>65%, 7 models) | 72.8% | 72.8% | 73.1% | 74.2% | 73.8% | 75.1% |
| Weak models (<=65%, 3 models) | 47.7% | 49.1% | 49.9% | 47.1% | 47.5% | 46.4% |

The intuition that "formatting helps weaker models compensate" does not hold. Neither tier shows a consistent winner.

### Individual rules

| Rule | Type | A | B | C | D | E | F | Spread |
|------|------|---|---|---|---|---|---|--------|
| R01 | Mechanical | 81.0 | 83.0 | 84.0 | 85.0 | 88.0 | 76.0 | 12.0pp |
| R02 | Mechanical | 93.5 | 91.5 | 94.0 | 90.5 | 93.5 | 90.4 | 3.6pp |
| R04 | Mechanical | 78.0 | 78.2 | 79.2 | 76.4 | 78.8 | 79.2 | 2.8pp |
| R05 | Mechanical | 94.7 | 91.7 | 92.3 | 94.0 | 92.0 | 93.3 | 3.0pp |
| R06 | Structural | 75.8 | 76.0 | 75.2 | 73.1 | 76.4 | 76.9 | 3.8pp |
| R07 | Mechanical | 60.8 | 63.0 | 60.2 | 61.7 | 60.0 | 59.0 | 4.0pp |
| R08 | Mechanical | 50.0 | 54.0 | 49.5 | 53.0 | 53.0 | 56.6 | 7.1pp |
| R09 | Structural | 74.5 | 77.0 | 77.0 | 77.9 | 76.5 | 74.2 | 3.6pp |
| R10 | Structural | 4.0 | 4.0 | 6.0 | 9.0 | 4.0 | 5.1 | 5.0pp |
| R11 | Process | 50.0 | 52.0 | 55.0 | 46.0 | 52.0 | 51.5 | 9.0pp |
| R12 | Process | 31.3 | 29.7 | 34.7 | 40.0 | 28.7 | 38.0 | 11.3pp |
| R13 | Process | 48.5 | 47.0 | 54.0 | 59.0 | 52.5 | 56.1 | 12.0pp |
| R14 | Mechanical | 20.0 | 21.5 | 22.0 | 23.0 | 22.0 | 18.5 | 4.5pp |
| R15 | Structural | 93.5 | 95.5 | 91.5 | 85.5 | 95.0 | 95.0 | 10.0pp |

R12 and R13 (process rules) show the widest per-rule spreads at 11--12pp. But the winner for both is D (XML) --- not what would be expected if markdown formatting helped with rule following. These spreads are not systematic and do not consistently favour any format.

### Formatting costs tokens and buys nothing

| Variant | Label | Mean Input Tokens | Overhead vs Plain Text |
|---------|-------|-------------------|----------------------|
| C | Plain Text | 1,640 | --- |
| B | Structure Only | 1,660 | +20 (+1.2%) |
| E | Structure + Bold | 1,703 | +63 (+3.8%) |
| A | Full Markdown | 1,732 | +92 (+5.6%) |
| D | XML Delimited | 1,946 | +306 (+18.7%) |
| F | JSON Structured | 2,037 | +397 (+24.2%) |

XML and JSON add 19--24% more input tokens to every call. At scale, that is real money for zero measurable benefit. Structure Only (headers and lists) adds 1.2% --- effectively free for those wanting some visual organisation for human readers.

---

## Validating the judges

Results are only useful if the judges are not biased toward a particular format.

### Agreement

On the 2,773 verdicts where all three judges scored the same file:

| Pair | Agreement | Cohen's kappa | |
|------|-----------|--------------|--|
| Opus <> GPT-5.4 | 90.2% | 0.727 | substantial |
| GPT-5.4 <> Deterministic | 84.9% | 0.658 | substantial |
| Opus <> Deterministic | 82.0% | 0.533 | moderate |
| All three agree | 78.8% | | |

Opus and GPT-5.4 agree 90% of the time. Where disagreements occur, Opus is the lenient one --- 93% of disagreements are cases where Opus passes something GPT-5.4 fails. A consistent directional bias (Opus is gentler) but one that does not affect which variant comes out on top.

### No formatting bias

The critical check: does either LLM judge give higher scores to outputs produced under a particular variant?

| Variant | GPT-5.4 | Deterministic | Delta |
|---------|---------|--------------|-------|
| A | 65.3% | 68.4% | -3.1pp |
| B | 65.7% | 68.2% | -2.5pp |
| C | 66.1% | 69.1% | -2.9pp |
| D | 66.1% | 67.1% | -1.0pp |
| E | 65.9% | 68.7% | -2.7pp |
| F | 66.4% | 67.9% | -1.4pp |

GPT-5.4 is consistently 1--3pp stricter than the deterministic judge, uniformly across all variants. No variant-specific inflation. If the LLM judge preferred markdown-formatted outputs, variant A or E would show a smaller gap or a positive delta. Neither does.

### Variant rankings across judges

On the full dataset:

- **GPT-5.4:** F(66.4%) > C(66.1%) > D(66.1%) > E(65.9%) > B(65.7%) > A(65.3%)
- **Deterministic:** C(69.1%) > E(68.7%) > A(68.4%) > B(68.2%) > F(67.9%) > D(67.1%)
- **Opus (1,194 files):** E(87.4%) > B(86.6%) > F(84.5%) > A(80.8%) > C(80.4%) > D(73.8%)

The three judges cannot agree on which variant is best --- because with a 1.2pp spread, the ranking is noise. No judge produces a ranking where any single variant pulls away from the pack. The practical conclusion from all three is the same: it does not matter which format is used.

---

## Limitations

- **Single domain.** All 15 tasks involve Playwright test automation. Whether formatting matters for other coding domains, natural language tasks, or multi-turn conversations is untested.
- **Fixed context size.** ~1,800 tokens. Formatting effects might differ when contexts approach window limits.
- **Temperature.** All runs use 0.7. Untested at 0 or higher.
- **Partial Opus coverage.** 1,194 of 8,988 files scored before rate limits. Enough for validation, not enough for primary judge.
- **Deterministic judge blind spots.** Cannot handle negation or semantic equivalence. R14 shows 58.6% disagreement between Opus and GPT-5.4, mostly due to these limitations.

---

## Practical takeaways

**Stop optimising formatting.** Markdown, plain text, XML, JSON, with or without bold --- 1.2pp spread across six variants. Not a real difference.

**Pick a better model instead.** phi3 at 38% to GPT-5.4 at 80% is a 42pp swing --- 34x the effect of any formatting choice.

**Avoid XML and JSON for context files.** 19--24% more input tokens, no benefit. Plain text or Structure Only markdown (headers and lists, 1.2% overhead) is the cheapest option.

**Bold does not help.** `**NEVER**` and `**MUST**` emphasis is common in context files. The B vs E comparison across 10 models and 7,000 verdicts shows +0.2pp. Models are not keying off typographic emphasis.

**Process rules are a capability problem, not a formatting problem.** Rules like "run /decide before architectural changes" sit at 34--53% adherence regardless of formatting. No amount of bold or headers will fix this. These need to be enforced through tooling and workflow gates, not prompt decoration.

---

## Dataset summary

- 8,988 evaluation runs
- 10 models (7 local, 3 cloud)
- 6 formatting variants
- 15 tasks targeting 15 rules
- 10 repetitions per cell at temperature 0.7
- 20,976 rule-level verdicts (GPT-5.4 judge)
- 8,988 deterministic verdicts
- 1,194 Opus validation verdicts
- 0/15 pairwise variant comparisons significant at p < 0.05
- All confidence intervals overlap

### Pairwise statistical tests

| Pair | Delta | chi-squared | p-value | Cohen's d |
|------|-------|-------------|---------|-----------|
| A <> B | -0.4pp | 0.124 | >0.10 | -0.008 |
| A <> C | -0.9pp | 0.571 | >0.10 | -0.018 |
| A <> D | -0.8pp | 0.507 | >0.10 | -0.017 |
| A <> E | -0.6pp | 0.306 | >0.10 | -0.013 |
| A <> F | -1.2pp | 1.046 | >0.10 | -0.024 |
| B <> C | -0.5pp | 0.163 | >0.10 | -0.010 |
| B <> D | -0.4pp | 0.130 | >0.10 | -0.009 |
| B <> E | -0.2pp | 0.041 | >0.10 | -0.005 |
| B <> F | -0.8pp | 0.450 | >0.10 | -0.016 |
| C <> D | +0.0pp | 0.002 | >0.10 | +0.001 |
| C <> E | +0.2pp | 0.041 | >0.10 | +0.005 |
| C <> F | -0.3pp | 0.072 | >0.10 | -0.006 |
| D <> E | +0.2pp | 0.025 | >0.10 | +0.004 |
| D <> F | -0.4pp | 0.097 | >0.10 | -0.007 |
| E <> F | -0.5pp | 0.221 | >0.10 | -0.011 |

### Confidence intervals (95% Wilson)

| Variant | Adherence | Lower | Upper |
|---------|-----------|-------|-------|
| A | 65.3% | 63.7% | 66.8% |
| B | 65.7% | 64.1% | 67.2% |
| C | 66.1% | 64.6% | 67.7% |
| D | 66.1% | 64.5% | 67.6% |
| E | 65.9% | 64.3% | 67.5% |
| F | 66.4% | 64.9% | 68.0% |
