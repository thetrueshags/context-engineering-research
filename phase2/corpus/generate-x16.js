// Generates ~150 additional distractor notes (scaleTier 16) with kimi via
// OpenRouter, few-shot from the existing corpus. Machine-validated: unique ids,
// leakage guard (no rubric signal or target-project reference), length bounds.
import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const envPath = join(__dirname, '..', '..', '.env');
for (const line of readFileSync(envPath, 'utf-8').split('\n')) {
  const m = line.match(/^\s*([^#=]+?)\s*=\s*(.*?)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}

const MODEL = 'moonshotai/kimi-k2.6';
const BATCHES = 10, PER_BATCH = 15;
const FORBIDDEN = ['pw-suite', 'env.js', 'envctl', '/decide', '/rfc', 'docs/decisions', 'docs/adr', 'fixtures/base', 'testing/fixture', '@playwright/test', 'data-testid', 'data-qa', 'getbytestid', 'playwright'];
const DIRS = ['frontend', 'backend', 'ops', 'process', 'data', 'infra', 'mobile', 'testing'];

const canonical = JSON.parse(readFileSync(join(__dirname, 'canonical.json'), 'utf-8'));
const extra = JSON.parse(readFileSync(join(__dirname, 'canonical-extra.json'), 'utf-8'));
const existingIds = new Set([...canonical.notes, ...extra.notes].map(n => n.id));

const FEWSHOT = JSON.stringify(extra.notes.slice(5, 8).map(({ scaleTier, conflictsWith, ...n }) => n), null, 1);

const THEMES = [
  'payments platform and checkout services', 'internal admin tooling', 'customer support tooling and macros',
  'search and recommendations services', 'identity and auth services', 'observability and tracing',
  'design system component library', 'data science notebooks and experimentation', 'partner API integrations',
  'desktop app packaging and updates',
];

async function callKimi(prompt) {
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}` },
    body: JSON.stringify({ model: MODEL, messages: [{ role: 'user', content: prompt }], temperature: 0.9, max_tokens: 8000, reasoning: { enabled: false } }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) throw new Error(`empty content (finish_reason=${data.choices?.[0]?.finish_reason}, error=${JSON.stringify(data.error || null).slice(0, 150)})`);
  return content;
}

function validate(note, seen) {
  if (!note.id || !/^[a-z0-9-]{4,40}$/.test(note.id)) return 'bad id';
  if (seen.has(note.id) || existingIds.has(note.id)) return 'dup id';
  if (!DIRS.includes(note.dir)) return 'bad dir';
  const text = `${note.title} ${note.summary} ${note.body}`.toLowerCase();
  for (const f of FORBIDDEN) if (text.includes(f)) return `forbidden: ${f}`;
  const words = (note.body || '').split(/\s+/).length;
  if (words < 35 || words > 110) return `body length ${words}`;
  if (!note.summary || note.summary.length > 120) return 'bad summary';
  if (!Array.isArray(note.keywords) || note.keywords.length < 2) return 'bad keywords';
  return null;
}

async function main() {
  const outPath = join(__dirname, 'canonical-x16.json');
  const notes = existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf-8')).notes : [];
  const seen = new Set(notes.map(n => n.id));
  let rejected = 0;

  for (let b = 0; b < BATCHES && notes.length < BATCHES * PER_BATCH; b++) {
    const theme = THEMES[b % THEMES.length];
    const prompt = `You are generating internal engineering convention notes for a FICTIONAL company's knowledge base. These notes describe repositories and teams OTHER than the test-automation project (never mention it).

Theme for this batch: ${theme}.

Generate exactly ${PER_BATCH} notes as a JSON array. Each note has fields: id (kebab-case, 4-40 chars, unique, specific), title, dir (one of: ${DIRS.join(', ')}), keywords (3-6 short strings), links (array of 0-2 ids from THIS batch), summary (one sentence, <=120 chars, topic-descriptive), body (50-90 words of concrete, realistic convention prose with specific names/numbers).

Style examples from the existing knowledge base:
${FEWSHOT}

Hard constraints: never use any of these strings anywhere: ${FORBIDDEN.join(', ')}. Do not describe test automation conventions for imports, selectors, environment variables, commits, or decision records (those exist already) — pick OTHER topics within the theme. Output ONLY the JSON array.`;

    try {
      const raw = await callKimi(prompt);
      const jsonStr = raw.slice(raw.indexOf('['), raw.lastIndexOf(']') + 1);
      const batch = JSON.parse(jsonStr);
      for (const note of batch) {
        const err = validate(note, seen);
        if (err) { rejected++; continue; }
        seen.add(note.id);
        notes.push({
          id: note.id, title: note.title, dir: note.dir, target: false, scaleTier: 16,
          keywords: note.keywords.slice(0, 6), links: (note.links || []).filter(l => seen.has(l)).slice(0, 2),
          summary: note.summary, body: note.body,
        });
      }
      console.log(`batch ${b + 1}/${BATCHES} (${theme}): total ${notes.length}, rejected so far ${rejected}`);
      writeFileSync(outPath, JSON.stringify({ comment: 'Machine-generated (kimi-k2.6) scale-16 distractors. Validated: unique ids, leakage guard, length bounds.', notes }, null, 2));
    } catch (e) {
      console.error(`batch ${b + 1} failed: ${e.message}`);
    }
  }
  console.log(`Done: ${notes.length} scale-16 distractors (${rejected} rejected by validator) -> canonical-x16.json`);
}

main().catch(e => { console.error(e); process.exit(1); });
