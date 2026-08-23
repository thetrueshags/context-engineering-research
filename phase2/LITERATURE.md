# Literature Review: Context Format and Organisation for Agentic Systems

Compiled 2026-08-22 from three parallel surveys (format-effect papers, agent memory data
structures, industry practice). Full arXiv ids inline.

## 1. Format effects — what is actually known

**Single-shot: effects exist but are model-idiosyncratic and shrink into noise for capable
models.** FormatSpread (2310.11324) found up to 76-point spreads from spurious formatting on
small models; the Microsoft study (2411.10541) found up to 40% swings on GPT-3.5 but different
winners per model (JSON for GPT-3.5, markdown for GPT-4) and increasing robustness with scale.
The Format Sensitivity Index paper (2607.09665, 140K generations) decomposed the effect:
**~82% of wrapper-induced variance is answer-extraction/compliance failure, not reasoning
change**, and sensitivity varies >30x between same-scale models. Punctuation robustness work
(2508.11383) shows frontier models remain measurably sensitive. Our phase-1 result (1.2pp
spread, 0/15 significant pairs across 10 models) is consistent: with content held constant,
markup choice is noise for instruction adherence.

**Structured-output constraint is a real cost.** "Let Me Speak Freely" (2408.02442): format
restrictions (JSON/schema-constrained output) measurably degrade reasoning; the stricter the
constraint the worse. Directly relevant to agents, whose tool calls are format-restricted.

**Agentic settings: the format of the INTERFACE matters even where the format of the CONTENT
doesn't.** Natural Language Tools (2510.14453): replacing JSON tool calling with natural
language selection gained +18.4pp accuracy; independently replicated at +14.9pp with 93% fewer
critical errors (2607.03953). Token-optimized formats (TOON/TRON, 2605.29676) show multi-turn
cascades: parse failures trigger retries that can make "cheaper" formats net more expensive,
and parallel tool calls collapse without JSON pretraining exposure. Harness sensitivity is
non-monotone in capability (2605.26731) — you cannot extrapolate single-shot robustness to
scaffolds.

**Long-context/multi-turn structure effects are large and counterintuitive.** Context Rot
(Chroma, 2025): all 18 tested models degrade well below window limits, and models retrieve
better from *shuffled* haystacks than logically coherent ones. Lost in Conversation
(2505.06120): the same content sharded across turns costs −39% vs consolidated. Long-horizon
context management (2606.10209): pruning + summarising working context moved task completion
71%→92% with −63% tokens. Position matters (Lost in the Middle, 2307.03172).

## 2. Data structures for agent context — taxonomy and evidence

| Class | Exemplars | Evidence it beats flat context |
|---|---|---|
| Flat file/log | CLAUDE.md, AGENTS.md, Reflexion buffer (2303.11366) | Reflexion: large gains from a 1–3 item buffer — write policy, not structure |
| Tiered flat + tools | MemGPT (2310.08560) | beats fixed-context baselines on DMR |
| Vector/KV | vanilla RAG, Mem0 (2504.19413), Voyager skill library (2305.16291) | Mem0: +26% over OpenAI memory, −90% tokens; Voyager: 15.3x milestone speedup from an indexed skill library |
| Tree | RAPTOR (2401.18059), GraphRAG communities (2404.16130) | RAPTOR +20% QuALITY; GraphRAG wins global sensemaking only |
| Graph/temporal KG | HippoRAG (2405.14831), Zep (2501.13956), A-MEM (2502.12110), AriGraph (2407.04363) | HippoRAG +20% multi-hop; Zep +18.5% LongMemEval; A-MEM ~2x multi-hop |
| Typed multi-store | MIRIX (2507.07957), MemOS (2507.03724) | MIRIX +35% vs RAG on ScreenshotVQA |
| Adaptive | StructRAG (2410.08815), mixed memory (2412.15266) | SOTA on Loong; mixed structures most robust under noise |

**Critical caveats from 2025–2026 systems work:**
- "Does Memory Need Graphs?" (2601.01280): much of the reported graph advantage is
  attributable to chunking/retrieval configuration, not the graph.
- "Are We Ready For An Agent-Native Memory System?" (2606.24775): across 12 systems and 11
  datasets, **no architecture dominates; performance tracks workload alignment**.
- Mem0's own graph variant only marginally beats its flat variant.
- Structural Memory study (2412.15266): retrieval policy (iterative vs single-shot) matters
  as much as storage structure; chunks/summaries win narrative QA, triples win relational.
- **StructMemEval (2602.11243): models exploit structure only when the schema is surfaced
  in-context** — they do not infer structure from the store. (Phase-2 harness therefore
  describes each organisation's schema in the system prompt.)
- "Is Agent Memory a Database?" (2605.26252): position paper closest to our question —
  proposes DB-style operators (ingest/revise/forget/retrieve) over a property graph.

**Context files for coding agents specifically have null-to-negative controlled evidence:**
"Evaluating AGENTS.md" (2602.11988): repo context files do not generally improve task success
and add >20% inference cost. Two-agent ablation (2607.27250, 288 runs): context strategy does
not measurably move correctness. Agent READMEs study (2511.12884): observational; efficiency
improves even when correctness doesn't. SKILL.md anatomy (2607.01456): >99% of real skill
files contain quality smells; no performance measurement exists.

## 3. Industry practice — is the markdown convention evidence-based?

**No vendor publishes evidence for markdown.** Anthropic explicitly: "There's no required
format for CLAUDE.md files." The Skills format is justified by simplicity and progressive
disclosure, with an un-derived "under 500 lines" limit. AGENTS.md justifies name/location
("a README for agents"), not format. GitHub/Cursor/Windsurf/Google prescribe markdown with
no rationale at all. The single explicit claim — llms.txt's "the most widely and easily
understood format for language models is Markdown" — is asserted without a study. Vendors
even conflict internally: Anthropic historically recommended XML tags for API prompts while
shipping an all-markdown agent harness; OpenAI's GPT-4.1 guide says markdown first but "XML
performed well in our long context testing" and "JSON performed particularly poorly" (tests
unpublished). Anthropic's own context-engineering post concedes: "the exact formatting of
prompts is likely becoming less important as models become more capable."

**Verdict: ergonomics-driven convergence with post-hoc plausibility.** The real reasons are
human ones — readable, diffable, familiar, frontmatter-compatible, vendor-neutral. The parts
of vendor guidance that are consistent (keep it short, load on demand, prune) are about token
economy, not markup. Phase 1's null result says the markdown habit is *harmless*; the open
question is whether the industry's real habit — flat files, monolithic loading — is.

## 4. The gap phase 2 targets

Nobody has run a controlled experiment where the **organisation/access structure of the agent
harness store** is the manipulated variable with content held byte-identical and downstream
agentic task success as the outcome. The memory-systems literature compares end-to-end systems
(confounded, per 2601.01280); the context-file studies are observational or presence/absence
ablations; the format literature is single-shot or tool-interface-focused. Phase 2's design —
six organisations of one corpus, schema surfaced in-context, constant plain-text tool
protocol, retrieval/interference/adherence decomposition — is the controlled version.

Design constraints imported from the literature:
1. Surface each structure's schema in the prompt (2602.11243).
2. Hold retrieval mechanics and tool protocol constant across conditions (2601.01280).
3. Use a natural-language command protocol, not JSON tool schemas (2510.14453, 2607.03953).
4. Measure parse/protocol failures separately — they cascade in multi-turn loops (2605.29676).
5. Report cost (tokens/latency) alongside accuracy — efficiency is where context files
   demonstrably help even when correctness doesn't (2511.12884).
6. Expect effects to be workload-dependent; stratify by hop count (2606.24775).
