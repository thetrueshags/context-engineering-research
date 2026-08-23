# Findings — Context Organisation for Agentic Systems (phases 2 & 3, consolidated)

2026-08-22. ~2,700 phase-2 agentic episodes + 540 phase-3 reader episodes + 840 E0 trials.
Models: qwen3.5:14B, llama3.1:8B, qwen2.5:7B, hermes3:8B (local via Ollama) +
moonshotai/kimi-k2.6 (frontier anchor via OpenRouter). 13 store organisations, 4 corpus
scales (24/39/63/213 notes), 4 write-path conditions. Deterministic judge v2
(completion-aware, leakage-audited after adversarial review) validated by gemma2:9b LLM
judge at 86.0% agreement on 521 verdicts. Pre-registrations and amendments in RESEARCH.md.

All adherence numbers: episode-level mean pass rate among COMPLETED episodes; completion
reported separately (a pre-registered correction after red-team review halved the naive
headline — see RESEARCH.md Amendment 1).

## Headline league table (scale 1, local models)

| Org | Design | Completion | Adherence | Retrieval | Tokens/ep |
|-----|--------|-----------:|----------:|----------:|----------:|
| O10 | push, oracle router | 90.7% | **94.9%** | 100% | 1,943 |
| O1 | monolith (all inline) | 96.8% | 84.0% | n/a | 2,084 |
| O4 | rule-bearing index | 97.6% | 84.1% | 72.4% | 3,769 |
| O4b | neutral-summary index | 94.4% | 78.4% | 70.6% | 3,232 |
| O12 | hybrid hot-set + index | 88.9% | 75.0% | 60.4% | 3,246 |
| O11 | push, keyword router | 96.3% | 70.2% | 55.8% | 3,093 |
| O2 | flat directory | 84.1% | 69.3% | 64.2% | 2,952 |
| O8 | index + batch READ | 96.3% | 68.3% | 71.2% | 2,584 |
| O5 | linked notes (graph) | 86.5% | 67.4% | 69.7% | 3,567 |
| O4a | keys-only index | 94.4% | 67.6% | 58.8% | 2,470 |
| O7 | activity views (CQRS) | 72.2% | 66.7% | 59.0% | 2,963 |
| O4c | scope-tagged index | 75.9% | 65.9% | 68.3% | 4,901 |
| O6 | keyword search | 73.8% | 65.6% | 48.4% | 3,611 |
| O9 | vector search | 83.3% | 64.4% | 53.3% | 2,951 |
| O3 | category tree | 44.4% | 53.6% | 46.4% | 2,965 |

Phase 1 (markup format, everything inlined): 1.2pp spread, nothing significant.
Phase 2 (organisation, agent must find context): ~30pp adherence spread among completed
episodes + a 2.2x completion spread + a 13x cost spread. Mediator: retrieval success.

## Scaling (H3): the monolith breaks by ceiling, not decay

Adherence (completed) / mean tokens per episode:

| Org | scale 1 (24 notes) | scale 4 (63) | scale 16 (213) |
|-----|---|---|---|
| O1 monolith | 85.4% / 2.1k | 88.7% / 4.7k | 81.5% / **16.0k**; qwen3.5 **0% completion** (ctx saturated) |
| O10 push-oracle | 93.8% / 1.9k | 91.4% / 2.1k | **90.5% / 2.2k** |
| O4b neutral index | 82.6% / 3.2k | 75.0% / 6.6k | 78.4% / 11.7k |
| O4c scope-tagged | 65.9% / 4.9k | 63.2% / 8.2k | 50.0% / 21.5k |

The monolith does NOT degrade gradually — it is flat through 4x (contradicting "context
rot" folk wisdom at realistic CLAUDE.md sizes) and then hits a hard wall when corpus +
transcript exceed the window (pre-declared as organisational failure). Push routing is
**scale-invariant in both adherence and cost**: at scale 16 it is 7.4x cheaper than the
monolith with higher adherence. The resident index survives on adherence but its cost
grows linearly (the index is re-sent every turn).

## Frontier anchor (kimi-k2.6): ordering preserved, effects move to completion & cost

- Monolith at frontier ≈ ceiling (94-97%, 100% completion through scale 4; unaffected at
  scale 16 thanks to 262k ctx — the wall is a window property, not a model property).
- The tree still costs Kimi **50% completion** (it navigates correctly but exhausts the
  8-turn budget): for frontier models hierarchies are slow; for small models slow AND wrong
  (turn-budget-16 arm: tree completion recovers 44%→87% but adherence FALLS to 41.5% —
  budget converts timeouts into confidently wrong answers).
- **Vector-search retrieval does not improve with model quality** (Kimi 53.8% ≈ qwen 53.3%):
  the unknown-unknowns problem is paradigm-level, not capability-level.
- Flat stores tax frontier thoroughness: Kimi browses exhaustively — 27.7k tokens/episode,
  13x the push condition.

## The five mechanism decompositions

1. **Routing vs content**: keys-only 67.6% → +neutral summaries 78.4% → +rule content in
   summaries 84.1%. The index's power is ~2/3 semantic routing, ~1/3 inlined content.
2. **Router quality vs interface**: oracle push 94.9% vs keyword push 70.2% (which serves
   conflicting notes 23% of the time). The interface inversion is free; the router is the
   whole ballgame.
3. **Unknown-unknowns**: agents cannot query for rules they don't know exist. Kills
   keyword search, vector search, taxonomic descent, and link-following alike. Only
   recognition (resident summaries) and push (server-side routing) put the knowledge of
   what-exists on the side that has it.
4. **Hop economy is not binding**: batch reads (2.8 hops) underperform sequential reads at
   equal retrieval; speculative batching reads wrong things.
5. **Failed predictions (informative negatives)**: hybrid hot-set+index REDUCED retrieval
   of cold notes (60.4% vs 74.2%) — inline content breeds complacency about the rest, a
   warning for CLAUDE.md-plus-skills architectures; scope-tagging the index hurt at every
   scale (50% at 16x) — the index must stay clean: key + one plain summary line.

## Phase 3 — the write path

Setup: 8 sequential team announcements (5 flip existing conventions, 3 noise), maintained
by agents through different write interfaces, then fresh readers do the tasks; rubric v3
makes the OLD convention a fail signal. 540 reader episodes.

| Condition | Adherence (updated rules) | Staleness rate |
|---|---:|---:|
| W1 oracle-maintained | 76.5% | 0% |
| **W2 agent kv-upsert** | **79.5–83.0%** | 2–3% |
| W3 append-only log | ~45% | **~50%** |
| W4 no maintenance | 21.6% | 72.5% |

- **Maintenance is easy**: both maintainers (14B local and frontier) updated exactly the
  4 affected notes, ignored all noise announcements, matched the oracle downstream.
- **Append-only memory rots even when the truth is in the store**: readers cited the dead
  convention in half of completed episodes — they take the first plausible note; they do
  not reconcile versions. First controlled evidence for update-in-place over
  append-and-accumulate in agent memory (indicts memory-stream designs; supports
  Mem0-style ADD/UPDATE/DELETE and Graphiti-style invalidation).

## E0 recap

.md beats .txt 86% on identical stems (CLAUDE.md vs CLAUDE.txt: 110/110) but a descriptive
.txt beats a vague/conventional .md 93-100%. Extension is a tiebreaker; naming is the
signal. 840 trials, 6 models.

## The verdict

**The agentic data structure is a routing contract, not a storage engine.** Filesystems,
kv stores, DBs, and graphs are indistinguishable behind the tool surface; what matters is
(1) what is resident — one-line semantic summaries the model can recognise against;
(2) who routes — the side that knows what exists (resident index at small scale, a trusted
server-side router at any scale); (3) who writes — an updating maintainer, never an
appending one. The industry's markdown habit is harmless (phase 1); its folder taxonomy
habit is measurably harmful; its skills pattern is directionally right and works exactly
as well as its description lines; and the frontier of the field should be router quality
and write policy — not markup, not storage topology.

## Limitations

Single domain (coding conventions); 6 tasks weighted toward arbitrary process rules (the
regime where organisation matters most — the headline is conditional on that mix); mostly
7-14B local models with one frontier anchor; O10 is an oracle upper bound; deterministic
judge (86% LLM-judge agreement, known negation blindness); n=54/cell locally, 18/cell for
Kimi; scale-16 distractors machine-generated (validated for leakage/dedup but stylistically
Kimi-authored); phase-3 updates are clean single-topic announcements (real convention drift
is messier). Pre-registration deviations logged in RESEARCH.md Amendments 1-2.

## Reproduction

See RESEARCH.md + `phase2/` and `phase3/` scripts; every runner is resumable and every
number regenerates from `node scoring/judge.js && node analysis/stats.js [--scale N]
[--mt N]`, `node analysis/kimi-summary.js`, `node phase3/judge3.js`.
