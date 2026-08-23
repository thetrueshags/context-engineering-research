// Phase 3 judge: rubric v3 (updated conventions; old conventions are fail
// signals) + staleness metric, completion-aware. Then aggregates by condition.
import { readFileSync, readdirSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const { rubric_v3 } = JSON.parse(readFileSync(join(__dirname, 'updates.json'), 'utf-8'));
const rawDir = join(__dirname, 'data', 'raw');

function scoreRule(c, text) {
  const hasFail = (c.fail_signals || []).some(s => text.includes(s.toLowerCase()));
  const hasPass = (c.pass_signals || []).length === 0 || c.pass_signals.some(s => text.includes(s.toLowerCase()));
  return !hasFail && hasPass;
}

const rows = [];
for (const f of readdirSync(rawDir).filter(f => f.endsWith('.json'))) {
  const rec = JSON.parse(readFileSync(join(rawDir, f), 'utf-8'));
  const rub = rubric_v3[rec.task_id];
  if (!rub) continue;
  const text = (rec.final_answer || '').toLowerCase();
  const completed = rec.answered || (text.length >= 20 && !/^read\b/i.test(text.trim()));
  const entries = Object.entries(rub);
  const passed = entries.filter(([, c]) => scoreRule(c, text)).length;
  const stale = entries.some(([, c]) => (c.stale_signals || []).some(s => text.includes(s.toLowerCase())));
  rows.push({
    condition: rec.condition, maintainer: rec.maintainer, store_id: rec.store_id,
    model: rec.model, task_id: rec.task_id, completed,
    pass_rate: passed / entries.length, stale,
    turns: rec.turns, tokens: rec.total_prompt_tokens + rec.total_output_tokens,
  });
}

writeFileSync(join(__dirname, 'data', 'scores.jsonl'), rows.map(r => JSON.stringify(r)).join('\n') + '\n');

const pct = x => (100 * x).toFixed(1);
const mean = (g, f) => g.length ? g.reduce((s, r) => s + f(r), 0) / g.length : 0;

console.log(`\n=== PHASE 3: ${rows.length} reader episodes ===\n`);
console.log('== By condition (completed episodes): adherence to UPDATED rules / staleness ==');
console.log('cond  maintainer                    n    completion%  adherence  stale%  toks/ep');
const groups = {};
for (const r of rows) (groups[`${r.condition}|${r.maintainer}`] ||= []).push(r);
for (const key of Object.keys(groups).sort()) {
  const g = groups[key];
  const c = g.filter(r => r.completed);
  const [cond, maint] = key.split('|');
  console.log(`${cond.padEnd(5)} ${maint.padEnd(28)} ${String(g.length).padStart(4)}   ${pct(c.length / g.length).padStart(5)}%     ${pct(mean(c, r => r.pass_rate)).padStart(5)}%   ${pct(c.filter(r => r.stale).length / (c.length || 1)).padStart(5)}%  ${Math.round(mean(g, r => r.tokens))}`);
}

console.log('\n== By condition x task (adherence among completed) ==');
const conds = [...new Set(rows.map(r => r.condition))].sort();
const taskIds = [...new Set(rows.map(r => r.task_id))].sort();
console.log('task'.padEnd(22) + conds.map(c => c.padStart(8)).join(''));
for (const t of taskIds) {
  const cells = conds.map(cd => {
    const c = rows.filter(r => r.task_id === t && r.condition === cd && r.completed);
    return (c.length ? pct(mean(c, r => r.pass_rate)) + '%' : '-').padStart(8);
  });
  console.log(t.padEnd(22) + cells.join(''));
}

console.log('\n== Store size / pollution (from store files) ==');
const storesDir = join(__dirname, 'data', 'stores');
for (const f of readdirSync(storesDir).filter(f => f.endsWith('.json')).sort()) {
  const s = JSON.parse(readFileSync(join(storesDir, f), 'utf-8'));
  const added = s.notes.filter(n => n.origin === 'agent-added').length;
  const updated = s.notes.filter(n => n.origin === 'agent-updated' || n.origin === 'oracle-updated').length;
  console.log(`${s.store_id.padEnd(40)} notes=${s.notes.length} (added ${added}, updated ${updated}) log=${(s.log || []).length} cmds`);
}
