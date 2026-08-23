// E0 analysis: P(md choice) per condition x model, exact binomial test vs 0.5.
import { readFileSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dir = join(__dirname, '..', 'data', 'e0');
const trials = readdirSync(dir).filter(f => f.endsWith('.json'))
  .map(f => JSON.parse(readFileSync(join(dir, f), 'utf-8')));

function binomTwoSided(k, n, p = 0.5) {
  // exact two-sided binomial test via summing probabilities <= P(k)
  const logC = (n, k) => {
    let s = 0;
    for (let i = 0; i < k; i++) s += Math.log(n - i) - Math.log(i + 1);
    return s;
  };
  const pmf = i => Math.exp(logC(n, i) + i * Math.log(p) + (n - i) * Math.log(1 - p));
  const pk = pmf(k);
  let total = 0;
  for (let i = 0; i <= n; i++) if (pmf(i) <= pk * (1 + 1e-9)) total += pmf(i);
  return Math.min(1, total);
}

const conds = [...new Set(trials.map(t => t.condition))];
const models = [...new Set(trials.map(t => t.model))].sort();

console.log(`\n=== E0: ${trials.length} trials ===\n`);
for (const cond of conds) {
  const ct = trials.filter(t => t.condition === cond);
  const mdOpt = ct[0].md_option;
  console.log(`-- ${cond} (options: ${ct[0].options.join(' | ')}) --`);
  if (mdOpt) {
    let aggK = 0, aggN = 0;
    for (const m of models) {
      const rows = ct.filter(t => t.model === m && t.choice);
      const k = rows.filter(t => t.choice === mdOpt).length;
      const n = rows.length;
      aggK += k; aggN += n;
      const orderBias = ['ab', 'ba'].map(o => {
        const or = rows.filter(t => t.order === o);
        return or.length ? (or.filter(t => t.choice === mdOpt).length / or.length).toFixed(2) : '-';
      });
      console.log(`  ${m.padEnd(28)} P(${mdOpt})=${n ? (k / n).toFixed(2) : '-'} (${k}/${n})  p=${n ? binomTwoSided(k, n).toFixed(4) : '-'}  by-order[ab,ba]=${orderBias.join(',')}`);
    }
    console.log(`  ${'AGGREGATE'.padEnd(28)} P=${(aggK / aggN).toFixed(3)} (${aggK}/${aggN})  p=${binomTwoSided(aggK, aggN).toFixed(6)}`);
  } else {
    for (const m of models) {
      const rows = ct.filter(t => t.model === m && t.choice);
      const counts = {};
      for (const t of rows) counts[t.choice] = (counts[t.choice] || 0) + 1;
      const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c}:${n}`).join(' ');
      console.log(`  ${m.padEnd(28)} ${top}`);
    }
    const counts = {};
    for (const t of ct.filter(t => t.choice)) counts[t.choice] = (counts[t.choice] || 0) + 1;
    console.log(`  AGGREGATE ${Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([c, n]) => `${c}:${n}`).join(' ')}`);
  }
  const invalid = ct.filter(t => !t.choice).length;
  if (invalid) console.log(`  (invalid/unparsed: ${invalid})`);
  console.log('');
}
