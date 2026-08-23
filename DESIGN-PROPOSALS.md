# Agent Context Field Guide

Design proposals for building scalable AI systems, distilled from ~4,000 controlled
experiments (phases 1–3 of this repo). Full statistics: `phase2/FINDINGS.md`. Method and
pre-registrations: `phase2/RESEARCH.md`.

**The setup in one paragraph.** Think of an AI agent as a new employee and its knowledge
base as the company handbook. We wrote one handbook of project rules, packaged the exact
same content thirteen different ways (one big document, folders, search, linked notes,
menus, routed delivery…), and measured thousands of times whether the agent found the
right rule, followed it, finished the job, and what it cost. Then we changed the rules
and tested how well different "memory" designs kept the handbook current.

## The one idea behind everything

**An agent cannot look for a rule it doesn't know exists.** A new employee won't search
the handbook for the expense policy if they don't know there is one — neither will an AI.
Designs that make the agent *hunt* for guidance (folders, search boxes, link-following)
quietly fail. Designs that *show the agent what exists* — or hand it the right page —
win. Don't build filing systems for your agent; build a routing system.

## The rules, in order of impact

1. **Best: have the system pick the right guidance and hand it over.** The agent states
   its task; the system delivers the governing rules (like a manager briefing someone).
   Top performer at every scale, cheapest to run (95% rule-following; still 90% when the
   knowledge base grew 9×, at 1/7 the cost of inlining everything). In practice:

   ```text
   # agent's turn
   BRIEF: adding a test that reads the API base URL from config

   # system matches the brief against the store and responds
   == environment-variables ==
   All config access goes through the envctl CLI. Never read .env directly...
   == test-imports ==
   Test files import from the shared fixture, never the framework directly...
   ```

   The catch: it's only as good as the matching layer behind it — a crude matcher fell
   to mid-pack and served the wrong team's rules. Invest there.

2. **Otherwise: give the agent a menu, not a filing cabinet.** An always-visible table of
   contents — one plain-language line per topic — with full content fetched on demand.
   Recognising an item on a list is easy for models; guessing where something is filed is
   not. The menu line is everything: descriptive one-liners were worth 11 points over
   bare topic names. Write each line the way you'd tell a new hire what's inside:

   ```text
   ✗ process-notes
   ✗ misc-conventions
   ✓ change-approval — the steps required before making big or structural changes
   ✓ env-rules — how to read and change configuration (and what never to touch)
   ```

3. **When rules change, update in place — never just add the new version.** Agents that
   could *edit* the store kept it nearly perfect (80–83% correct on changed rules, 2–3%
   stale — even small models maintain reliably). Append-only stores (old and new versions
   coexisting, like a log) made later agents cite the dead rule ~50% of the time *even
   though the correct version was present*. Agents take the first plausible note; they
   don't reconcile versions. Memory that only accumulates poisons itself:

   ```text
   ✓ memory.write("env-rules", newText)   # replaces — one version of the truth
   ✓ memory.delete("old-workflow")        # removal is a feature, not a risk
   ✗ memory.append({ note: newText })     # old + new coexist; the old one still gets read
   ```

4. **Never organise agent knowledge into folder hierarchies.** The industry default was
   the worst design tested: descending a tree means committing to a branch blind, and one
   wrong turn is unrecoverable. Folders finished only 44% of tasks (vs ~97% for the menu);
   giving more time made accuracy *worse* (54% → 41%) at double the cost — agents wander
   longer and return confidently wrong. Even a frontier model that navigated correctly
   failed half its tasks to the clock.

5. **Don't rely on search — not even semantic/embedding search.** Search works when you
   know what to ask for; rules are precisely what agents don't know to ask about — the
   words of the task and the words of the rule never meet:

   ```text
   task:           "add a locator for the notification banner"
   agent searches: "notification banner locator"
   rule it needed: "change-approval — steps required before structural changes"
   match: none. The agent proceeds without it.
   ```

   Both keyword and embedding search found the needed rules only ~50% of the time, and a
   frontier model searched no better than a 7B one. The paradigm is wrong, not the tech.
   Search is a supplement, never the primary access path for guidance.

6. **One big instructions file is fine — until it hits a hard wall.** "Context rot" folk
   wisdom did not show up at realistic sizes: one document with everything stayed flat in
   performance even 4×-diluted with conflicting material. But it fails by cliff, not
   slope: past the model's window (~213 topics here) completion collapsed to 0% and each
   task cost 7× the routed design. Fine architecture for small stable rule sets; know
   where your cliff is.

7. **Stop debating formatting; spend the energy on names and descriptions.** Markdown vs
   plain text vs XML vs JSON vs bold: ~1 point across ~9,000 runs, statistically nothing.
   But naming matters enormously — when agents chose which file to open:

   ```text
   files available:               agent opened:
   notes.md, coding-rules.txt     coding-rules.txt — 100% of the time
   SKILL.md, how-to-deploy.txt    how-to-deploy.txt — 93% of the time
   guidelines.md, guidelines.txt  guidelines.md — names tied, extension broke the tie
   ```

   The extension is a tiebreaker; the name is the signal. Name every file and topic for
   what it contains, not for the convention it follows.

## Two traps that sound like good ideas

- **"Important stuff inline, rest on demand."** Inlining a few key rules plus a menu for
  the rest made agents *worse* — having something in hand, they stopped consulting the
  menu (retrieval fell 74% → 60%). Partial knowledge breeds false confidence. If you use
  a menu, put everything behind it.
- **Decorating the menu with tags/labels.** Scope tags like `[team-a]` on menu lines hurt
  at every scale. The menu wants to be clean: a name and one plain sentence.

## If you're building…

| You're building | Do this |
|---|---|
| A small assistant with a stable rule set | One document with everything. Watch its size. |
| An agent with many skills or policies | Always-visible menu of one-line descriptions + fetch-on-demand. Invest in the description lines. |
| A platform serving many agents at scale | A routing layer: agent states the task, system delivers the governing content. Put your best engineering into the matcher. |
| Agent memory that grows over time | Editable records with update and delete. Never an append-only log. |
| Any of the above | No folder hierarchies for the agent, no search as the primary path, descriptive names everywhere. |

## How much to trust this

Pre-registered controlled experiments; identical content across conditions; results
audited by an adversarial review that halved our own headline number before publication.
Limits: one domain (software project rules), mostly 7–14B local models with one
frontier-class anchor confirming the pattern, and tasks hinging on unguessable rules —
exactly the regime where organisation matters most. Strong directional guidance, not
universal constants.
