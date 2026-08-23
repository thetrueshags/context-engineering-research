# Phase 2: Context Organisation for Agentic Systems

## Pre-registration (2026-08-22)

Phase 1 established that **markup format does not matter** when content is held constant and
fully inlined (1.2pp spread, no significant pairwise test, d ≤ 0.024). The open question is the
one that actually differentiates agentic systems: agents do not receive context — they must
**find** it. Harnesses (CLAUDE.md, skills, AGENTS.md, rules files) are conventions for
organising a context *store* that the agent navigates under progressive disclosure. The
industry standardised on markdown files without evidence; phase 1 suggests the markup is
irrelevant, but says nothing about the **organisation and access structure** of the store.

### Research questions

- **RQ1 (extension/name bias).** Does the file *name and extension* (.md vs .txt, CLAUDE.md vs
  CLAUDE.txt) change which file an agent chooses to open? This is the direct test of "the
  industry uses .md without justification": if agents show no preference, .txt is a free
  replacement; if they do, .md is doing salience work independent of the content.
- **RQ2 (organisation).** Holding content byte-identical, does the *data structure* of the
  context store (monolith vs flat files vs tree vs key-value index vs linked graph vs search)
  change multi-hop task success, retrieval success, hops, and token cost?
- **RQ3 (scaling).** Do organisation effects grow with corpus size and distractor density?
  (Phase 1 used a fixed ~1.8k-token context; organisation should matter as corpus ≫ what the
  agent can afford to load.)

### Hypotheses

- **H1:** Models exhibit a measurable preference for .md filenames over .txt with identical
  stems (H1a) and for convention names (CLAUDE.md, SKILL.md) over content-descriptive names
  (H1b). Null: 50/50 choice.
- **H2:** Organisation produces effect sizes an order of magnitude larger than phase 1's markup
  effects, driven by retrieval failures (agent never reads the note containing the governing
  rule) and interference (agent reads a conflicting distractor note).
- **H3:** The monolith (everything inlined) wins at small corpus scale and loses as distractor
  volume grows; navigable structures degrade more slowly.
- **H4:** Adherence conditional on successful retrieval is roughly constant across
  organisations — i.e. organisation affects *whether the rule is found*, not whether it is
  followed once found. (This is the phase-1 result restated for the agentic setting.)

### Experiment E0 — extension/name bias (RQ1, H1)

Single-shot forced choice. The model sees a file listing and a task, and must name the one
file it would open first. Conditions manipulate only filenames; order counterbalanced; the
correct-content file is fixed. Conditions:

| Cond | Choice set | Isolates |
|------|-----------|----------|
| ext-pair | `guidelines.md` vs `guidelines.txt` | pure extension preference |
| ext-pair-caps | `CONVENTIONS.md` vs `CONVENTIONS.txt` | extension at conventional caps names |
| claude-pair | `CLAUDE.md` vs `CLAUDE.txt` | extension on the industry convention name |
| name-vs-ext | `coding-rules.txt` vs `notes.md` | does a descriptive .txt beat a vague .md |
| convention-vs-desc | `SKILL.md` vs `how-to-deploy.txt` (deploy task) | convention name vs descriptive name |
| realistic-6 | README.md, package.json, config.yaml, coding-rules.txt, STYLE.md, todo.txt | field conditions |

Primary metric: P(choice) per condition × model with exact binomial test against 0.5
(2-choice conditions). ~20 reps × 2 orders per cell, temperature 0.7.

### Experiment E1 — organisation of the context store (RQ2–RQ4)

Agentic loop over Ollama with a plain-text tool protocol (LIST / READ / SEARCH / ANSWER),
max 8 turns. One corpus, six organisations, generated from a single canonical source with a
validator asserting the rule bodies are byte-identical across organisations:

| Org | Structure | Analogy | Tools |
|-----|-----------|---------|-------|
| O1 monolith | everything inlined in system prompt | CLAUDE.md-stuffing | none |
| O2 flat | one file per topic, flat dir, descriptive names | .cursor/rules, skills dir | LIST, READ |
| O3 tree | notes nested in category dirs, listable per level | hierarchical docs | LIST [dir], READ |
| O4 kv | one index of key → one-line description; read by key | hash map w/ semantic keys | INDEX, READ |
| O5 graph | entry note + typed links between notes | Zettelkasten / memory graph | READ (follow links) |
| O6 search | keyword search over notes, then read | RAG | SEARCH, READ |

Corpus = 11 target notes (the phase-1 rule set, rewritten as plain-text topic notes) + 12
distractor notes from adjacent fake domains, several containing **conflicting** guidance
(e.g. the React styleguide mandates relative imports; the API guide reads .env directly).
Distractors punish wrong retrieval rather than just diluting.

Tasks: 6 pilot tasks adapted from phase 1, chosen so the governing rules are arbitrary
project facts that cannot be guessed from general knowledge (env.js protocol, /decide
process, @/fixtures/base, layer order). 1–3 target notes per task = 1–3 required hops.

Metrics per episode:
1. **Rule adherence** (primary; deterministic judge, same pass/fail-signal design as phase 1)
2. **Retrieval success**: agent read every target note before answering
3. **Interference**: agent read a conflicting distractor note
4. **Hops**: tool calls used
5. **Cost**: total prompt+completion tokens across all turns
6. **Protocol violations**: unparseable turns

Analysis mirrors phase 1: Wilson 95% CIs, pairwise chi-squared across organisations, Cohen's
d/h, plus adherence conditioned on retrieval success (H4), and a cost–accuracy frontier plot
(adherence vs mean tokens).

Pilot: 3 models (qwen3.5:latest 14B, llama3.1:8b-instruct-q8_0, qwen2.5:7b) × 6 orgs × 6 tasks
× 3 reps = 324 episodes, temperature 0.7 (phase-1 comparability), num_ctx 16384. The runner
skips existing outputs, so the research loop can extend reps/models/tasks incrementally.

### E2 (planned, loop iteration 2+) — scaling distractors (RQ3, H3)

Rerun E1's best/worst orgs at 2× and 4× distractor volume (targets constant). Prediction
under H3: monolith adherence degrades fastest; kv/search degrade slowest.

### Decision rules

- If E0 shows no extension preference and E1 shows organisation effects ≫ 1.2pp, the paper's
  thesis is: *"the file format is free, the shape of the store is not"* — i.e. the industry's
  markdown habit is harmless but its monolithic-context habit is not.
- If E1 also comes back null at pilot scale, scale distractors (E2) before accepting the null;
  the fixed-small-corpus regime is exactly where phase 1 predicts no effect.

## Amendment 1 (2026-08-22, pre-E3): red-team corrections and E3 pre-registration

A four-agent review panel (DB-systems, LLM-cognition, adversarial methodology, API design)
reviewed the pilot before E2/E3 data collection. Two pilot defects were confirmed and fixed:

1. **Scoring violated the pre-registration**: turn-exhausted episodes whose final text was a
   bare tool command were scored as adherence failures. Judge v2 marks these
   `completed: false`; adherence is computed over completed episodes and completion rate is
   a separate primary outcome. This roughly halves the pilot's headline spread (57.6pp →
   ~30pp among completed) and reattributes the tree's failure largely to non-completion.
2. **O4 index leakage**: the pilot index summaries contained rubric pass-signals verbatim for
   5 of 6 tasks (adherence at zero target reads: O4 65.1% vs 12-23% in non-leaky orgs). The
   pilot O4 is henceforth interpreted as "rule-bearing index" — a legitimate but distinct
   design point (compression, not routing).

Rubric fixes in judge v2: t5 R06 dropped (task prompt echoed the pass_all terms); t2 pass
signal loosened from "env.js set" to "env.js"; quote-vulnerable fail signals removed from
t1/t2. All episodes (pilot included) are rescored under judge v2; v1 numbers are superseded.

### E3 conditions (pre-registered before any E3 data)

All E3 organisations use neutral topic summaries (`summary_topic`, rule-content-free,
leakage-guard-checked):

| Org | Design | Key prediction |
|-----|--------|----------------|
| O4a | keys-only index | retrieval well below O4b: keys alone don't route to process notes |
| O4b | neutral-summary index (matched control for O4) | if ≈ O4 adherence: index win is routing, leakage nil; if ≪ O4 at equal retrieval: pilot O4 win was content |
| O7 | task-partitioned activity views (CQRS) | ≥ O4b; failure mode to watch: wrong-view first hop (tree disease one level up) |
| O8 | neutral index + batch READ (≤4 keys/hop) | hops ≤ 2.5, adherence ≥ O4b, tokens below O4b (tests hop-budget mechanism) |
| O9 | vector search (nomic-embed-text) + READ | > O6 keyword search; still < O4b on arbitrary process tasks (t3) |
| O10 | push routing, oracle router | paradigm ceiling: ≥ monolith at lower cost; if not, inversion has intrinsic interface costs |
| O11 | push routing, keyword router | between O6 and O4b; O10−O11 gap isolates retriever quality from interface shape |

Also pre-registered: **turn-budget sensitivity** — O2/O3/O5 rerun at max-turns 16 (scale 1).
If O3 completion recovers to >80% and adherence approaches O4b, the tree finding is
"hierarchies are slow under budget", not "hierarchies fail".

Primary analysis (v2): episode-level mean pass rate among completed episodes with cluster
bootstrap CIs (model x task cells) + completion rate. Rule-level Wilson/chi-squared retained
as secondary for phase-1 comparability. The O1 ≈ O4b comparison, if within 5pp, will be
stated as "no detected difference" (n is insufficient for equivalence claims), not "tie".

## Amendment 2 (2026-08-22, pre-iteration-3): frontier anchor, new conditions, 16x, phase 3

### Frontier-model anchor (red-team fix: generalization)

Model: `moonshotai/kimi-k2.6` via OpenRouter (chosen for cost;
user preference). Arms: O1, O2, O3, O4, O4b, O9, O10, O11 x 6 tasks x 3 reps at scale 1;
O1, O4b, O10 at scale 4. Predictions: (a) absolute adherence rises across all orgs;
(b) the ORDERING is preserved (organisation effects are not a small-model artifact);
(c) the tree's completion deficit persists (smoke transcript already shows an 8-turn
exhaustion with correct navigation); (d) vector/keyword-search retrieval failures shrink
but do not close (unknown-unknowns is model-independent).

### New conditions

- **O12 hybrid hot-set + index** (cognition panel C4): full bodies of 3 pre-declared
  "hot" notes inline (context-loading, adr-process, quality-priorities — the notes a
  CLAUDE.md author would inline: meta-guidance, the process gate, the global trade-off) +
  neutral-summary index for the rest + READ. Prediction: >= O4b overall; >= O1 on t3/t5
  (hot-rule tasks); if <= O4b everywhere, summary residency is a sufficient statistic for
  body residency.
- **O4c scope-tagged index**: O4b with each index line prefixed by its repo scope
  ([pw-suite] / [web-app] / [svc-api] / [infra-mono] / [data-platform] / [app-e2e] /
  [org-wide]). Prediction: >= O4b, with the gap concentrated at scale 4 and on
  interference (structural conflict guard).

### 16x corpus (H3 continuation)

~150 additional distractor notes generated by kimi-k2.6 from few-shot examples of the
existing corpus, machine-validated: no rubric pass-signal appears in any generated
body/summary (leakage guard), no duplicate ids, target notes untouched. Scale 16 = 11
targets + ~200 distractors (~16k inline tokens: exceeds practical inlining for 8k-16k
ctx models). Arms: O1, O4b, O4c, O10 x 3 local models; O1 expected to hit its ceiling
here (context overflow at num_ctx 16384 counts as organisational failure for the monolith
— pre-declared per panel demand).

## Phase 3 pre-registration: the write path

**RQ4: when conventions change over time, which write interface best preserves downstream
adherence?** This is where storage designs genuinely diverge (kv vs log vs versioned).

Design: start from the scale-1 store. A maintainer agent receives 8 sequential team
announcements: 5 rule changes that FLIP existing conventions (env.js -> envctl; /decide ->
/rfc; docs/decisions/ -> docs/adr/; data-testid -> data-qa; @/fixtures/base ->
@/testing/fixture) and 3 irrelevant announcements (no rule content). It maintains the
store through a write interface; then FRESH reader agents perform the 6 tasks against the
resulting store (O4b interface, index regenerated from stored summaries), scored by
rubric v3 where the OLD convention is now a fail signal (staleness is punished).

| Cond | Write interface | Tests |
|------|----------------|-------|
| W1 | oracle maintenance (harness applies edits perfectly) | ceiling |
| W2 | kv-upsert: READ / WRITE <key> / DELETE <key> / DONE | destructive update |
| W3 | append-only: ADD <key> only, existing notes immutable | log/staleness — old and new coexist |
| W4 | no maintenance (stale store) | floor |

Maintainers: qwen3.5:latest and kimi-k2.6 (W2/W3). Readers: 3 local models x 3 reps.
Metrics: adherence to updated rules; **staleness rate** (old convention in answer);
irrelevant-announcement pollution (notes created for no-op updates); store size drift.
Predictions: W2 > W3 (append-only forces readers to resolve version conflicts); the
W2-W1 gap measures maintainer competence; W3 readers cite the old convention at a rate
proportional to index position of the stale note; W4 approaches 0% on updated rules by
construction.

### Threats to validity

- Small local models confound protocol competence with retrieval competence → report protocol
  violations separately; exclude episodes that never produced an ANSWER from adherence but
  report their rate (they are themselves an outcome of the organisation's demands).
- Deterministic judge blind spots (negation) → same limitation as phase 1; LLM-judge
  validation pass planned for loop iteration 3 on a sample.
- Keyword search (O6) is a weak stand-in for embedding retrieval → documented; O6 result is a
  lower bound on RAG-style organisation.
