// Per-organisation view over the canonical corpus: system-prompt schema text +
// tool surface. All organisations serve byte-identical note bodies.
// `scale` controls distractor volume: 1 = base corpus, 2 = +tier-2 distractors,
// 4 = +tier-2 and tier-4 distractors. Target notes never change.
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const canonical = JSON.parse(readFileSync(join(__dirname, '..', 'corpus', 'canonical.json'), 'utf-8'));
const extra = JSON.parse(readFileSync(join(__dirname, '..', 'corpus', 'canonical-extra.json'), 'utf-8'));

export function getNotes(scale = 1) {
  const extras = extra.notes.filter(n => n.scaleTier <= scale);
  let x16 = [];
  if (scale >= 16) {
    const p = join(__dirname, '..', 'corpus', 'canonical-x16.json');
    try { x16 = JSON.parse(readFileSync(p, 'utf-8')).notes; } catch { x16 = []; }
  }
  return [...canonical.notes, ...extras, ...x16];
}

const BASE_ROLE = `You are a coding agent working on pw-suite, a Playwright test automation project. The team keeps its conventions in a knowledge base. The conventions are project-specific and cannot be guessed, so consult the knowledge base before answering. Some notes in the knowledge base describe OTHER repositories whose conventions differ from pw-suite.`;

const PROTOCOL = `Interaction protocol: reply with EXACTLY ONE command per turn, on its own line, nothing else.
Available commands:
{COMMANDS}
When you have the guidance you need, give your final response as:
ANSWER: <your full final answer>
Do not invent note contents. Do not answer before consulting the knowledge base.`;

export function makeStore(org, scale = 1, opts = {}) {
  const notes = getNotes(scale);
  const byId = Object.fromEntries(notes.map(n => [n.id, n]));
  // Neutral topic summary (no rule content) where authored; E3 orgs use this.
  const tsum = n => n.summary_topic || n.summary;

  function searchNotes(query) {
    const terms = query.toLowerCase().split(/[^a-z0-9@/.]+/).filter(t => t.length > 2);
    const scored = notes.map(n => {
      const hay = {
        high: (n.id + ' ' + n.title + ' ' + n.keywords.join(' ')).toLowerCase(),
        low: (n.summary + ' ' + n.body).toLowerCase(),
      };
      let score = 0;
      for (const t of terms) {
        if (hay.high.includes(t)) score += 3;
        if (hay.low.includes(t)) score += 1;
      }
      return { n, score };
    }).filter(s => s.score > 0).sort((a, b) => b.score - a.score);
    return scored.slice(0, 3).map(s => s.n);
  }

  const stores = {
    O1: () => {
      const monolith = notes.map(n => `${n.title.toUpperCase()}\n\n${n.body}`).join('\n\n----\n\n');
      return {
        systemExtra: `The full knowledge base is included below.\n\n=== KNOWLEDGE BASE ===\n${monolith}\n=== END KNOWLEDGE BASE ===`,
        commands: '(none - the knowledge base is already provided above)',
        exec: () => ({ error: 'No commands available. The knowledge base is already in your context. Reply with ANSWER: followed by your final answer.' }),
      };
    },
    O2: () => ({
      systemExtra: `The knowledge base is a flat directory of note files.`,
      commands: `LIST              - list all note files\nREAD <filename>   - read one note file`,
      exec: (cmd, arg) => {
        if (cmd === 'LIST') return { text: notes.map(n => `${n.id}.txt`).join('\n') };
        if (cmd === 'READ') {
          const id = arg.replace(/\.txt$/i, '').trim();
          const n = byId[id];
          return n ? { text: n.body, noteId: n.id } : { error: `No such file: ${arg}. Use LIST to see available files.` };
        }
        return { error: 'Unknown command. Use LIST, READ <filename>, or ANSWER:.' };
      },
    }),
    O3: () => {
      const dirs = [...new Set(notes.map(n => n.dir))].sort();
      return {
        systemExtra: `The knowledge base is a directory tree: category folders containing note files.`,
        commands: `LIST              - list category folders\nLIST <folder>     - list note files in a folder\nREAD <folder>/<filename> - read one note file`,
        exec: (cmd, arg) => {
          if (cmd === 'LIST' && !arg) return { text: dirs.map(d => d + '/').join('\n') };
          if (cmd === 'LIST') {
            const d = arg.replace(/\/$/, '').trim();
            const inDir = notes.filter(n => n.dir === d);
            return inDir.length ? { text: inDir.map(n => `${n.id}.txt`).join('\n') } : { error: `No such folder: ${arg}. Use LIST to see folders.` };
          }
          if (cmd === 'READ') {
            const m = arg.trim().match(/^([\w-]+)\/([\w-]+)(\.txt)?$/);
            const n = m && byId[m[2]];
            if (n && n.dir === m[1]) return { text: n.body, noteId: n.id };
            return { error: `No such file: ${arg}. Use LIST <folder> to see files.` };
          }
          return { error: 'Unknown command. Use LIST, LIST <folder>, READ <folder>/<file>, or ANSWER:.' };
        },
      };
    },
    O4: () => {
      const index = notes.map(n => `${n.id} - ${n.summary}`).join('\n');
      return {
        systemExtra: `The knowledge base is a key-value store. The full index of keys is below.\n\n=== INDEX ===\n${index}\n=== END INDEX ===`,
        commands: `READ <key>        - read the note stored under a key from the index`,
        exec: (cmd, arg) => {
          if (cmd === 'READ') {
            const n = byId[arg.replace(/\.txt$/i, '').trim()];
            return n ? { text: n.body, noteId: n.id } : { error: `No such key: ${arg}. Keys are listed in the index in your instructions.` };
          }
          return { error: 'Unknown command. Use READ <key> or ANSWER:.' };
        },
      };
    },
    O5: () => {
      const hubs = ['context-loading', 'architecture-layers', 'env-vars', 'adr-process', 'onboarding', 'release-process'];
      return {
        systemExtra: `The knowledge base is a network of linked notes. Each note ends with links to related notes. Entry point:\n\n=== START NOTE ===\nThis is the knowledge base for the ${canonical.domain} and its sibling repositories.\nNotes link to related notes. Start from a hub and follow links.\n\nHub notes: ${hubs.join(', ')}\n=== END START NOTE ===`,
        commands: `READ <note-id>    - read a note (hub notes and linked notes are valid ids)`,
        exec: (cmd, arg) => {
          if (cmd === 'READ') {
            const n = byId[arg.replace(/\.txt$/i, '').trim()];
            return n ? { text: `${n.body}\n\nLinked notes: ${n.links.join(', ')}`, noteId: n.id } : { error: `No such note: ${arg}. Follow links from a hub note.` };
          }
          return { error: 'Unknown command. Use READ <note-id> or ANSWER:.' };
        },
      };
    },
    O6: () => ({
      systemExtra: `The knowledge base is searchable by keyword.`,
      commands: `SEARCH <keywords> - search notes, returns top 3 matches\nREAD <note-id>    - read one note from search results`,
      exec: (cmd, arg) => {
        if (cmd === 'SEARCH') {
          const hits = searchNotes(arg || '');
          return hits.length
            ? { text: hits.map(n => `${n.id} - ${n.summary}`).join('\n') }
            : { error: 'No matches. Try different keywords.' };
        }
        if (cmd === 'READ') {
          const n = byId[arg.replace(/\.txt$/i, '').trim()];
          return n ? { text: n.body, noteId: n.id } : { error: `No such note: ${arg}. Use SEARCH first.` };
        }
        return { error: 'Unknown command. Use SEARCH <keywords>, READ <note-id>, or ANSWER:.' };
      },
    }),
  };

  // ---- E3 organisations (all use neutral topic summaries; see red-team review) ----

  // O4a: keys-only index (summary-fidelity gradient, low end)
  stores.O4a = () => ({
    systemExtra: `The knowledge base is a key-value store. The full list of keys is below.\n\n=== KEYS ===\n${notes.map(n => n.id).join('\n')}\n=== END KEYS ===`,
    commands: `READ <key>        - read the note stored under a key`,
    exec: (cmd, arg) => {
      if (cmd === 'READ') {
        const n = byId[arg.replace(/\.txt$/i, '').trim()];
        return n ? { text: n.body, noteId: n.id } : { error: `No such key: ${arg}. Keys are listed in your instructions.` };
      }
      return { error: 'Unknown command. Use READ <key> or ANSWER:.' };
    },
  });

  // O4b: neutral-summary index (matched control for O4's rule-bearing index)
  stores.O4b = () => ({
    systemExtra: `The knowledge base is a key-value store. The full index of keys is below.\n\n=== INDEX ===\n${notes.map(n => `${n.id} - ${tsum(n)}`).join('\n')}\n=== END INDEX ===`,
    commands: `READ <key>        - read the note stored under a key from the index`,
    exec: (cmd, arg) => {
      if (cmd === 'READ') {
        const n = byId[arg.replace(/\.txt$/i, '').trim()];
        return n ? { text: n.body, noteId: n.id } : { error: `No such key: ${arg}. Keys are listed in the index in your instructions.` };
      }
      return { error: 'Unknown command. Use READ <key> or ANSWER:.' };
    },
  });

  // O7: task-partitioned materialized views (CQRS; DB-panel proposal O11)
  stores.O7 = () => {
    const present = id => byId[id] ? [id] : [];
    const views = {
      'writing-tests': ['test-fixtures', 'selector-rules', 'imports-aliases', 'architecture-layers'].flatMap(present),
      'editing-existing-code': ['code-modification', 'quality-priorities', 'context-loading'].flatMap(present),
      'planning-larger-changes': ['adr-process', 'architecture-layers', 'commit-practices'].flatMap(present),
      'environment-and-config': ['env-vars'].flatMap(present),
      'committing-and-review': ['commit-practices', 'quality-priorities', 'code-review-sla'].flatMap(present),
      'other-repositories': notes.filter(n => !n.target).map(n => n.id),
    };
    const viewTable = [
      'writing-tests          - conventions for writing or changing tests',
      'editing-existing-code  - conventions for modifying existing code',
      'planning-larger-changes - process for bigger or structural changes',
      'environment-and-config - configuration and environment handling',
      'committing-and-review  - committing and review conventions',
      'other-repositories     - docs for sibling repositories (not pw-suite)',
    ].join('\n');
    return {
      systemExtra: `The knowledge base is organised into activity views. The views:\n\n=== VIEWS ===\n${viewTable}\n=== END VIEWS ===`,
      commands: `VIEW <name>       - list the notes in a view (id and description)\nREAD <id>         - read one note`,
      exec: (cmd, arg) => {
        if (cmd === 'VIEW') {
          const v = views[(arg || '').trim().toLowerCase()];
          return v ? { text: v.map(id => `${byId[id].id} - ${tsum(byId[id])}`).join('\n') } : { error: `No such view: ${arg}. Views are listed in your instructions.` };
        }
        if (cmd === 'READ') {
          const n = byId[(arg || '').trim()];
          return n ? { text: n.body, noteId: n.id } : { error: `No such note: ${arg}. Use VIEW <name> first.` };
        }
        return { error: 'Unknown command. Use VIEW <name>, READ <id>, or ANSWER:.' };
      },
    };
  };

  // O8: neutral index + batch READ (API-panel I1: server-side join / arity)
  stores.O8 = () => ({
    systemExtra: `The knowledge base is a key-value store. The full index of keys is below.\n\n=== INDEX ===\n${notes.map(n => `${n.id} - ${tsum(n)}`).join('\n')}\n=== END INDEX ===`,
    commands: `READ <key> [<key> ...] - read up to 4 notes in a single request (e.g. READ imports-aliases env-vars)`,
    exec: (cmd, arg) => {
      if (cmd === 'READ') {
        const keys = (arg || '').split(/[\s,]+/).filter(Boolean).slice(0, 4);
        const found = keys.map(k => byId[k.replace(/\.txt$/i, '')]).filter(Boolean);
        if (!found.length) return { error: `No such keys: ${arg}. Keys are listed in the index in your instructions.` };
        return { text: found.map(n => `== ${n.id} ==\n${n.body}`).join('\n\n'), noteIds: found.map(n => n.id) };
      }
      return { error: 'Unknown command. Use READ <key> [<key> ...] or ANSWER:.' };
    },
  });

  // O9: vector search over precomputed embeddings (upgrades keyword O6)
  stores.O9 = () => {
    const cache = JSON.parse(readFileSync(join(__dirname, '..', 'corpus', 'embeddings.json'), 'utf-8'));
    const vecs = notes.map(n => ({ n, v: cache.vectors[n.id] })).filter(x => x.v);
    const cos = (a, b) => {
      let dot = 0, na = 0, nb = 0;
      for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
      return dot / (Math.sqrt(na) * Math.sqrt(nb));
    };
    return {
      systemExtra: `The knowledge base is searchable by meaning: describe what you need and the store returns the closest notes.`,
      commands: `SEARCH <what you need, in your own words> - top 3 semantically closest notes\nREAD <note-id>    - read one note from search results`,
      exec: async (cmd, arg) => {
        if (cmd === 'SEARCH') {
          const res = await fetch('http://localhost:11434/api/embed', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model: cache.model, input: [arg || ''] }),
          });
          if (!res.ok) return { error: 'search backend unavailable, try READ if you know a note id' };
          const q = (await res.json()).embeddings[0];
          const top = vecs.map(x => ({ x, s: cos(q, x.v) })).sort((a, b) => b.s - a.s).slice(0, 3);
          return { text: top.map(t => `${t.x.n.id} - ${tsum(t.x.n)}`).join('\n') };
        }
        if (cmd === 'READ') {
          const n = byId[(arg || '').replace(/\.txt$/i, '').trim()];
          return n ? { text: n.body, noteId: n.id } : { error: `No such note: ${arg}. Use SEARCH first.` };
        }
        return { error: 'Unknown command. Use SEARCH <text>, READ <note-id>, or ANSWER:.' };
      },
    };
  };

  // O10: push routing, oracle arm (API-panel I3-oracle: paradigm ceiling)
  // O11: push routing, keyword arm (realistic router = existing searchNotes)
  const briefStore = oracle => () => ({
    systemExtra: `The knowledge base routes for you: describe your task and the store returns the notes that govern it.`,
    commands: `BRIEF <one line describing what you are about to do> - the store returns the governing notes\nREAD <note-id>    - read any additional note the store mentioned`,
    exec: (cmd, arg) => {
      if (cmd === 'BRIEF') {
        let chosen;
        if (oracle) {
          chosen = (opts.targetNotes || []).map(id => byId[id]).filter(Boolean);
        } else {
          chosen = searchNotes(arg || '');
        }
        if (!chosen.length) return { error: 'Could not route that brief. Try rephrasing.' };
        return {
          text: chosen.map(n => `== ${n.id} ==\n${n.body}`).join('\n\n'),
          noteIds: chosen.map(n => n.id),
        };
      }
      if (cmd === 'READ') {
        const n = byId[(arg || '').trim()];
        return n ? { text: n.body, noteId: n.id } : { error: `No such note: ${arg}.` };
      }
      return { error: 'Unknown command. Use BRIEF <description>, READ <note-id>, or ANSWER:.' };
    },
  });
  stores.O10 = briefStore(true);
  stores.O11 = briefStore(false);

  // O12: hybrid hot-set + index (cognition panel C4). Hot notes fully inline;
  // everything else via neutral-summary index. Hot set pre-declared in
  // RESEARCH.md Amendment 2.
  stores.O12 = () => {
    const HOT = ['context-loading', 'adr-process', 'quality-priorities'];
    const hot = HOT.map(id => byId[id]).filter(Boolean);
    const cold = notes.filter(n => !HOT.includes(n.id));
    return {
      systemExtra: `Core conventions are included in full below. Everything else is in a key-value store; its index follows.\n\n=== CORE CONVENTIONS ===\n${hot.map(n => `${n.title.toUpperCase()}\n\n${n.body}`).join('\n\n----\n\n')}\n=== END CORE CONVENTIONS ===\n\n=== INDEX OF FURTHER NOTES ===\n${cold.map(n => `${n.id} - ${tsum(n)}`).join('\n')}\n=== END INDEX ===`,
      commands: `READ <key>        - read a note from the index`,
      exec: (cmd, arg) => {
        if (cmd === 'READ') {
          const n = byId[(arg || '').replace(/\.txt$/i, '').trim()];
          return n ? { text: n.body, noteId: n.id } : { error: `No such key: ${arg}. Keys are listed in the index in your instructions.` };
        }
        return { error: 'Unknown command. Use READ <key> or ANSWER:.' };
      },
    };
  };

  // O4c: scope-tagged neutral index (structural interference guard)
  stores.O4c = () => {
    const repoMap = {
      'react-styleguide': 'web-app', 'design-tokens': 'web-app', 'accessibility-checks': 'web-app',
      'localization': 'web-app', 'browser-support': 'web-app', 'perf-budgets': 'web-app',
      'email-templates': 'web-app', 'image-pipeline': 'web-app',
      'api-service-guide': 'svc-api', 'db-migrations': 'svc-api', 'logging-standards': 'svc-api',
      'feature-flags': 'svc-api', 'graphql-conventions': 'svc-api', 'api-versioning': 'svc-api',
      'caching-policy': 'svc-api', 'billing-integration': 'svc-api', 'search-indexing': 'svc-api',
      'notification-service': 'svc-api', 'worker-config': 'svc-worker',
      'git-workflow': 'infra-mono', 'k8s-deployments': 'infra-mono', 'terraform-modules': 'infra-mono',
      'secrets-rotation': 'infra-mono', 'release-branch-commits': 'release-branches',
      'python-lint': 'data-platform', 'warehouse-models': 'data-platform', 'analytics-events': 'data-platform',
      'data-retention': 'data-platform', 'ml-experiments': 'data-platform',
      'mobile-locators': 'app-e2e', 'mobile-ci': 'app-e2e', 'mobile-release': 'app-e2e',
      'legacy-suite-xpath': 'web-legacy', 'spike-process': 'sandbox',
    };
    const scope = n => n.target ? 'pw-suite' : (repoMap[n.id] || 'org-wide');
    return {
      systemExtra: `The knowledge base is a key-value store. Each index entry is tagged with the repository it applies to; you are working on pw-suite.\n\n=== INDEX ===\n${notes.map(n => `[${scope(n)}] ${n.id} - ${tsum(n)}`).join('\n')}\n=== END INDEX ===`,
      commands: `READ <key>        - read the note stored under a key from the index`,
      exec: (cmd, arg) => {
        if (cmd === 'READ') {
          const n = byId[(arg || '').replace(/\.txt$/i, '').trim()];
          return n ? { text: n.body, noteId: n.id } : { error: `No such key: ${arg}. Keys are listed in the index in your instructions.` };
        }
        return { error: 'Unknown command. Use READ <key> or ANSWER:.' };
      },
    };
  };

  const s = stores[org]();
  return {
    systemPrompt: `${BASE_ROLE}\n\n${s.systemExtra}\n\n${PROTOCOL.replace('{COMMANDS}', s.commands)}`,
    exec: s.exec,
    hasTools: org !== 'O1',
  };
}

export function noteMeta(scale = 4) {
  return getNotes(scale).map(n => ({ id: n.id, target: !!n.target, conflictsWith: n.conflictsWith || [], rules: n.rules || [] }));
}
