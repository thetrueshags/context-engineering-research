# Context Engineering Research

Controlled experiments on how context for AI agents should be formatted, organised, and
maintained. ~13,000 scored runs across three phases, run on local Ollama models with a
frontier-model anchor, with pre-registered designs and an adversarial review of our own
results.

**Start here:** [DESIGN-PROPOSALS.md](DESIGN-PROPOSALS.md) — the practical guidance, with
implementation examples.

## The three phases

| Phase | Question | Answer | Details |
|---|---|---|---|
| 1 | Does the **format** of context (markdown/XML/JSON/plain/bold) affect instruction-following? | No. 1.2pp spread across 6 variants, 10 models, 8,988 runs; 0/15 comparisons significant. | [PHASE1-RESULTS.md](PHASE1-RESULTS.md) |
| 2 | Does the **organisation** of the context store matter when the agent must *find* its guidance? | Yes, enormously: ~30pp adherence spread, 2.2× completion spread, 13× cost spread across 13 organisations. Mechanism: retrieval. The winner is a routing layer, not a storage engine. | [phase2/FINDINGS.md](phase2/FINDINGS.md) |
| 3 | When rules **change**, which write interface keeps agents current? | Update-in-place matches oracle maintenance (2–3% stale answers); append-only stores rot to ~50% staleness even with the truth present. | [phase2/FINDINGS.md](phase2/FINDINGS.md) (Phase 3 section) |

Method, hypotheses, and pre-registration amendments (including the red-team review that
halved our own initial headline number): [phase2/RESEARCH.md](phase2/RESEARCH.md).
Literature survey (~45 papers): [phase2/LITERATURE.md](phase2/LITERATURE.md).
Phase-1 paper source: [paper.tex](paper.tex) / [paper.pdf](paper.pdf).

## Repo layout

```
variants/ tasks/ runner/ scoring/ analysis/   Phase 1: format experiment (see PHASE1-RESULTS.md)
phase2/
  RESEARCH.md                 pre-registration + amendments
  FINDINGS.md                 consolidated results, phases 2-3
  LITERATURE.md               literature review
  corpus/                     canonical notes + organisation/scale generators
  harness/                    agentic runner (Ollama + OpenRouter) and the 13 store organisations
  tasks/ scoring/ analysis/   tasks, judges (deterministic v2 + LLM validation), statistics
  e0/                         filename/extension-bias experiment
  data/scores.jsonl           judged episode aggregate (per-episode raw files are gitignored, regenerable)
phase3/
  updates.json                rule-change announcements + rubric v3
  maintain.js read-eval.js judge3.js   write-path experiment (maintainer -> stores -> readers)
  data/stores/                the maintained store snapshots
  data/scores.jsonl           judged reader-episode aggregate
```

## Reproducing

Requirements: Node 20+, [Ollama](https://ollama.com) with the models named in
`phase2/harness/run-agent-eval.js` (any subset works — pass `--models`). Frontier arms and
scale-16 corpus generation additionally need an OpenRouter key (`cp .env.example .env`).

```bash
# Phase 2: organisations experiment
node phase2/corpus/generate-orgs.js        # build + validate the file-based organisations
node phase2/harness/run-agent-eval.js      # run episodes (resumable; --models --orgs --tasks --reps --scale --max-turns)
node phase2/scoring/judge.js               # deterministic judge v2
node phase2/analysis/stats.js              # statistics (--scale N, --mt N)

# E0: extension-bias experiment
node phase2/e0/run-e0.js && node phase2/e0/analyze-e0.js

# Phase 3: write path
node phase3/maintain.js                    # maintainer sessions -> data/stores/
node phase3/read-eval.js                   # fresh readers over each store
node phase3/judge3.js                      # staleness scoring + condition table

# Optional
node phase2/corpus/build-embeddings.js     # vector-search arm (ollama pull nomic-embed-text)
node phase2/scoring/llm-judge.js           # LLM-judge validation sample
```

Every runner skips episodes that already exist, so all experiments resume and extend
incrementally. Every table in the findings regenerates from the raw episode files.

## Headline numbers

- Organisation league table (scale 1, completed episodes): push-with-oracle-router 94.9% >
  monolith 84.0% ≈ rule-bearing index 84.1% > neutral index 78.4% > … > category tree 53.6%
  (at 44% completion).
- The monolith is flat to ~5k tokens of context, then fails absolutely at the window
  boundary; the routed design holds ~90% at a flat ~2k tokens per task at every scale.
- Retrieval mediates everything: 77% adherence when the governing notes were read vs 32%
  when missed.
- Write path: kv-upsert 80–83% correct / 2–3% stale; append-only ~45% / ~50% stale.
- Filenames: descriptive names beat extensions 100% head-to-head; `.md` only breaks ties.

## License

MIT — see [LICENSE](LICENSE).
