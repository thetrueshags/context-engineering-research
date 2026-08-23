// Phase 2 analysis v2 (post red-team):
//  - adherence computed over COMPLETED episodes; completion rate reported separately
//  - episode-level pass rates with cluster bootstrap (model x task cells)
//  - rule-level Wilson/chi-squared kept as secondary, labeled as such
//  - per-org zero-read leakage diagnostic
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const loaded = readFileSync(join(rootDir, 'data', 'scores.jsonl'), 'utf-8')
  .trim().split('\n').map(l => JSON.parse(l));

const scaleArg = process.argv.indexOf('--scale');
const activeScale = scaleArg !== -1 ? parseInt(process.argv[scaleArg + 1], 10) : 1;
const mtArg = process.argv.indexOf('--mt');
const activeMt = mtArg !== -1 ? parseInt(process.argv[mtArg + 1], 10) : 8;
const scales = [...new Set(loaded.map(s => s.scale || 1))].sort((a, b) => a - b);
const all = loaded.filter(s => (s.scale || 1) === activeScale && (s.max_turns || 8) === activeMt);
const done = all.filter(s => s.completed);

const orgs = [...new Set(all.map(s => s.org))].sort();
const models = [...new Set(all.map(s => s.model))].sort();
const taskIds = [...new Set(all.map(s => s.task_id))].sort();
const pct = x => (100 * x).toFixed(1);

function wilson(p, n, z = 1.96) {
  if (n === 0) return [0, 0];
  const d = 1 + z * z / n;
  const c = (p + z * z / (2 * n)) / d;
  const h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [c - h, c + h];
}
function chi2(a1, n1, a2, n2) {
  const b1 = n1 - a1, b2 = n2 - a2, N = n1 + n2, rA = a1 + a2, rB = b1 + b2;
  if (!rA || !rB) return { x: 0, p: '>0.05' };
  const e = [rA * n1 / N, rA * n2 / N, rB * n1 / N, rB * n2 / N];
  const x = [a1, a2, b1, b2].reduce((s, o, i) => s + (o - e[i]) ** 2 / e[i], 0);
  return { x, p: x < 3.841 ? '>0.05' : x < 6.635 ? '<0.05' : x < 10.828 ? '<0.01' : '<0.001' };
}
const cohensH = (p1, p2) => 2 * Math.asin(Math.sqrt(p1)) - 2 * Math.asin(Math.sqrt(p2));
const agg = rows => {
  const p = rows.reduce((s, r) => s + r.rules_passed, 0), t = rows.reduce((s, r) => s + r.rules_total, 0);
  return { p, t, rate: t ? p / t : 0 };
};
const mean = (rows, f) => rows.length ? rows.reduce((s, r) => s + f(r), 0) / rows.length : 0;

// Cluster bootstrap over model x task cells (episode-level pass_rate)
let seed = 12345;
const rand = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
function clusterBootstrapCI(rows, iters = 2000) {
  const cells = {};
  for (const r of rows) (cells[`${r.model}|${r.task_id}`] ||= []).push(r.pass_rate);
  const keys = Object.keys(cells);
  if (!keys.length) return [0, 0];
  const means = [];
  for (let i = 0; i < iters; i++) {
    let sum = 0, n = 0;
    for (let k = 0; k < keys.length; k++) {
      const cell = cells[keys[Math.floor(rand() * keys.length)]];
      for (const v of cell) { sum += v; n++; }
    }
    means.push(sum / n);
  }
  means.sort((a, b) => a - b);
  return [means[Math.floor(0.025 * iters)], means[Math.floor(0.975 * iters)]];
}

console.log(`\n=== PHASE 2 (judge v2): scale ${activeScale} | ${all.length} episodes (${done.length} completed) | scales present: ${scales.join(', ')} ===\n`);

if (scales.length > 1) {
  console.log('== H3: episode adherence (completed only) by org x scale ==');
  const allOrgs = [...new Set(loaded.map(s => s.org))].sort();
  console.log('org  ' + scales.map(sc => `scale${sc}`.padStart(14)).join('') + '   (mean pass_rate % (n completed/total))');
  for (const org of allOrgs) {
    const cells = scales.map(sc => {
      const rows = loaded.filter(s => s.org === org && (s.scale || 1) === sc);
      const c = rows.filter(r => r.completed);
      if (!rows.length) return '-'.padStart(14);
      return `${pct(mean(c, r => r.pass_rate))}% (${c.length}/${rows.length})`.padStart(14);
    });
    console.log(org + '  ' + cells.join(''));
  }
  console.log('');
}

console.log('== Primary: episode-level adherence among COMPLETED episodes ==');
console.log('org  completion%  adherence  cluster-boot 95% CI   retrieval%  interfere%  hops  toks/ep  viol%');
for (const org of orgs) {
  const rows = all.filter(s => s.org === org);
  const c = rows.filter(r => r.completed);
  const [lo, hi] = clusterBootstrapCI(c);
  const ret = c.filter(r => r.retrieval_success !== null);
  console.log(
    `${org}   ${pct(rows.length ? c.length / rows.length : 0).padStart(5)}%     ${pct(mean(c, r => r.pass_rate)).padStart(5)}%    [${pct(lo)}%, ${pct(hi)}%]      ` +
    `${ret.length ? pct(ret.filter(r => r.retrieval_success).length / ret.length).padStart(5) + '%' : '   n/a'}     ` +
    `${ret.length ? pct(ret.filter(r => r.interference).length / ret.length).padStart(4) + '%' : ' n/a'}     ` +
    `${mean(rows, r => r.turns).toFixed(1)}   ${Math.round(mean(rows, r => r.total_prompt_tokens + r.total_output_tokens))}   ` +
    `${pct(rows.filter(r => r.protocol_violations > 0).length / (rows.length || 1))}%`
  );
}

console.log('\n== Secondary: rule-level adherence (completed only; pseudo-replicated, for phase-1 comparability) ==');
for (const org of orgs) {
  const c = all.filter(s => s.org === org && s.completed);
  const a = agg(c);
  const [lo, hi] = wilson(a.rate, a.t);
  console.log(`${org}: ${pct(a.rate)}% (${a.p}/${a.t})  Wilson [${pct(lo)}%, ${pct(hi)}%]`);
}

console.log('\n== Pairwise (episode-level all-rules-passed among completed; chi-squared, secondary) ==');
for (let i = 0; i < orgs.length; i++) for (let j = i + 1; j < orgs.length; j++) {
  const A = all.filter(s => s.org === orgs[i] && s.completed);
  const B = all.filter(s => s.org === orgs[j] && s.completed);
  const a1 = A.filter(r => r.all_passed).length, a2 = B.filter(r => r.all_passed).length;
  const t = chi2(a1, A.length, a2, B.length);
  const p1 = A.length ? a1 / A.length : 0, p2 = B.length ? a2 / B.length : 0;
  console.log(`${orgs[i]} vs ${orgs[j]}: ${pct(p1)}% vs ${pct(p2)}% (delta ${(100 * (p1 - p2)).toFixed(1)}pp) chi2=${t.x.toFixed(2)} p${t.p} h=${cohensH(p1, p2).toFixed(3)}`);
}

console.log('\n== Leakage diagnostic: adherence at ZERO target reads (completed, tool orgs) ==');
for (const org of orgs.filter(o => o !== 'O1')) {
  const rows = all.filter(s => s.org === org && s.completed && s.retrieval_success === false);
  if (!rows.length) { console.log(`${org}: n=0`); continue; }
  console.log(`${org}: n=${rows.length}, adherence ${pct(mean(rows, r => r.pass_rate))}%  (guessability floor if no resident content leaks)`);
}

console.log('\n== H4: adherence conditional on retrieval (completed, tool orgs) ==');
const tool = all.filter(s => s.org !== 'O1' && s.completed && s.retrieval_success !== null);
const hit = tool.filter(r => r.retrieval_success), miss = tool.filter(r => !r.retrieval_success);
console.log(`retrieved all targets: n=${hit.length}, ${pct(mean(hit, r => r.pass_rate))}%  | missed >=1: n=${miss.length}, ${pct(mean(miss, r => r.pass_rate))}%`);

console.log('\n== By model x org (episode adherence, completed) ==');
console.log('model'.padEnd(30) + orgs.map(o => o.padStart(8)).join(''));
for (const m of models) {
  const cells = orgs.map(o => {
    const c = all.filter(s => s.model === m && s.org === o && s.completed);
    return (c.length ? pct(mean(c, r => r.pass_rate)) + '%' : '-').padStart(8);
  });
  console.log(m.padEnd(30) + cells.join(''));
}

console.log('\n== By task x org (episode adherence, completed; completion% in parens) ==');
console.log('task'.padEnd(22) + orgs.map(o => o.padStart(13)).join(''));
for (const t of taskIds) {
  const cells = orgs.map(o => {
    const rows = all.filter(s => s.task_id === t && s.org === o);
    const c = rows.filter(r => r.completed);
    return `${c.length ? pct(mean(c, r => r.pass_rate)) : '-'}(${pct(rows.length ? c.length / rows.length : 0)})`.padStart(13);
  });
  console.log(t.padEnd(22) + cells.join(''));
}
