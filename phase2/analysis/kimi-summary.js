// Frontier-anchor summary: Kimi per-org completion, adherence, retrieval, cost.
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rows = readFileSync(join(__dirname, '..', 'data', 'scores.jsonl'), 'utf-8')
  .trim().split('\n').map(l => JSON.parse(l))
  .filter(s => s.model.includes('kimi') && (s.max_turns || 8) === 8);

const pct = x => (100 * x).toFixed(1);
const mean = (g, f) => g.length ? g.reduce((s, r) => s + f(r), 0) / g.length : 0;
for (const scale of [1, 4]) {
  const atScale = rows.filter(r => (r.scale || 1) === scale);
  if (!atScale.length) continue;
  console.log(`\n== kimi-k2.6 @ scale ${scale} ==`);
  console.log('org  n   completion%  adherence(completed)  retrieval%  hops  toks/ep');
  for (const org of [...new Set(atScale.map(r => r.org))].sort()) {
    const g = atScale.filter(r => r.org === org);
    const c = g.filter(r => r.completed);
    const ret = c.filter(r => r.retrieval_success !== null);
    console.log(`${org.padEnd(4)} ${String(g.length).padStart(2)}   ${pct(c.length / g.length).padStart(5)}%       ${pct(mean(c, r => r.pass_rate)).padStart(5)}%              ${ret.length ? pct(ret.filter(r => r.retrieval_success).length / ret.length).padStart(5) + '%' : '  n/a'}   ${mean(g, r => r.turns).toFixed(1)}   ${Math.round(mean(g, r => r.total_prompt_tokens + r.total_output_tokens))}`);
  }
}
