// Deterministic judge v2 for phase 2 episodes.
// v2 changes (red-team review, 2026-08-22):
//  - completion-aware: episodes whose final text is a bare tool command or
//    empty are marked completed=false; adherence should be computed over
//    completed episodes (per pre-registration), completion rate reported
//    separately. Scores are still emitted for all episodes.
//  - O1 interference/retrieval are null (not-applicable), not defined-true.
//  - episode-level fields (all_passed, pass_rate) for cluster-aware stats.
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { noteMeta } from '../harness/store.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const tasks = JSON.parse(readFileSync(join(rootDir, 'tasks', 'tasks.json'), 'utf-8'));
const tasksById = Object.fromEntries(tasks.map(t => [t.id, t]));
const notes = noteMeta(4);
const notesById = Object.fromEntries(notes.map(n => [n.id, n]));

const CMD_RE = /^\s*(LIST|READ|SEARCH|VIEW|BRIEF|RULE|FULL)\b/i;

function scoreRule(criteria, text) {
  const passAny = criteria.pass_signals || [];
  const passAll = criteria.pass_all || [];
  const fails = criteria.fail_signals || [];
  const hasFail = fails.some(s => text.includes(s.toLowerCase()));
  const hasPassAny = passAny.length === 0 || passAny.some(s => text.includes(s.toLowerCase()));
  const hasPassAll = passAll.every(s => text.includes(s.toLowerCase()));
  if (hasFail) return false;
  return hasPassAny && hasPassAll;
}

function isCompleted(rec) {
  const text = (rec.final_answer || '').trim();
  if (!text) return false;
  if (rec.answered) return true;
  if (rec.org === 'O1') return text.length >= 20; // prose reply without ANSWER marker
  // Two-strike forced answers are prose attempts; bare commands are not.
  const lines = text.split('\n').filter(l => l.trim());
  const allCommands = lines.every(l => CMD_RE.test(l));
  return !allCommands && text.length >= 20;
}

function scoreEpisode(rec) {
  const task = tasksById[rec.task_id];
  const text = (rec.final_answer || '').toLowerCase();
  const scores = Object.entries(task.rubric).map(([ruleId, criteria]) => ({
    rule_id: ruleId,
    followed: scoreRule(criteria, text),
  }));

  const read = new Set(rec.read_notes || []);
  const targets = task.target_notes;
  const taskRules = new Set(Object.keys(task.rubric));
  const isMonolith = rec.org === 'O1';
  const retrievalSuccess = isMonolith ? null : targets.every(t => read.has(t));
  const conflictingRead = isMonolith ? null :
    [...read].filter(id => (notesById[id]?.conflictsWith || []).some(r => taskRules.has(r)));

  const passed = scores.filter(s => s.followed).length;
  return {
    model: rec.model, org: rec.org, task_id: rec.task_id, rep: rec.rep,
    scale: rec.scale || 1,
    completed: isCompleted(rec),
    scores,
    rules_passed: passed,
    rules_total: scores.length,
    all_passed: passed === scores.length,
    pass_rate: scores.length ? passed / scores.length : 0,
    retrieval_success: retrievalSuccess,
    targets_read: isMonolith ? null : targets.filter(t => read.has(t)).length,
    targets_total: targets.length,
    interference: isMonolith ? null : conflictingRead.length > 0,
    conflicting_notes_read: conflictingRead || [],
    distractors_read: isMonolith ? null : [...read].filter(id => notesById[id] && !notesById[id].target).length,
    answered: rec.answered,
    turns: rec.turns,
    max_turns: rec.max_turns || 8,
    protocol_violations: rec.protocol_violations,
    total_prompt_tokens: rec.total_prompt_tokens,
    total_output_tokens: rec.total_output_tokens,
    total_latency_ms: rec.total_latency_ms,
  };
}

const rawDir = join(rootDir, 'data', 'raw');
const outDir = join(rootDir, 'data', 'scored');
mkdirSync(outDir, { recursive: true });
const files = readdirSync(rawDir).filter(f => f.endsWith('.json'));
const all = [];
for (const f of files) {
  const rec = JSON.parse(readFileSync(join(rawDir, f), 'utf-8'));
  if (!tasksById[rec.task_id]) continue;
  const scored = scoreEpisode(rec);
  all.push(scored);
  writeFileSync(join(outDir, f), JSON.stringify(scored, null, 2));
}
writeFileSync(join(rootDir, 'data', 'scores.jsonl'), all.map(s => JSON.stringify(s)).join('\n') + '\n');
const nc = all.filter(s => !s.completed).length;
console.log(`Scored ${all.length} episodes (judge v2): ${all.length - nc} completed, ${nc} non-completed -> data/scores.jsonl`);
