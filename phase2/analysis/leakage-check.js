// Retro check: does the O4 index leak answers? Adherence on episodes where
// the target notes were NOT read should be at chance/guessability level if
// the index is pure routing; high values indicate answer-in-index leakage.
import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dir = join(__dirname, '..', 'data', 'scored');
const pct = (p, t) => t ? (100 * p / t).toFixed(1) + '%' : '-';

for (const org of ['O2', 'O3', 'O4', 'O5', 'O6']) {
  const rows = readdirSync(dir)
    .filter(f => f.includes(`_${org}_`) && !/_s[24]_/.test(f))
    .map(f => JSON.parse(readFileSync(join(dir, f), 'utf-8')))
    .filter(r => (r.scale || 1) === 1);
  const hit = rows.filter(r => r.retrieval_success);
  const miss = rows.filter(r => !r.retrieval_success);
  const a = g => [g.reduce((s, r) => s + r.rules_passed, 0), g.reduce((s, r) => s + r.rules_total, 0)];
  const [hp, ht] = a(hit), [mp, mt] = a(miss);
  console.log(`${org}: retrieved n=${hit.length} adherence ${pct(hp, ht)} | missed n=${miss.length} adherence ${pct(mp, mt)}`);
  if (org === 'O4') {
    const byTask = {};
    for (const r of miss) (byTask[r.task_id] ||= []).push(r);
    for (const [t, g] of Object.entries(byTask).sort()) {
      const [p, tot] = a(g);
      console.log(`   O4-miss ${t}: n=${g.length} adherence ${pct(p, tot)}`);
    }
  }
}
