import { readFileSync, writeFileSync, readdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rubric = JSON.parse(readFileSync(join(__dirname, 'rubric.json'), 'utf-8'));
const rules = JSON.parse(readFileSync(join(__dirname, 'rules.json'), 'utf-8'));
const rulesById = Object.fromEntries(rules.map(r => [r.id, r]));

function scoreOutput(taskId, output) {
  const taskRubric = rubric[taskId];
  if (!taskRubric) return [];

  const scores = [];
  const text = (output || '').toLowerCase();

  for (const [ruleId, criteria] of Object.entries(taskRubric.rules)) {
    const passSignals = criteria.pass_signals || [];
    const failSignals = criteria.fail_signals || [];

    // Use case-insensitive matching via the lowercased text
    const hasPass = passSignals.length === 0
      ? true // no pass signals means pass by default (absence-of-fail logic)
      : passSignals.some(s => text.includes(s.toLowerCase()));

    const hasFail = failSignals.some(s => text.includes(s.toLowerCase()));

    // Logic:
    // - If fail signals present → FAIL (fail signals override)
    // - If pass signals required and none found → FAIL
    // - If pass signals found and no fail signals → PASS
    // - If no pass signals defined and no fail signals → PASS
    let followed;
    if (hasFail && passSignals.length > 0) {
      // Has both pass and fail signals — fail wins for strict scoring
      followed = false;
    } else if (hasFail && passSignals.length === 0) {
      // No pass signals to check, but fail signal present → FAIL
      followed = false;
    } else if (!hasPass) {
      // Required pass signals not found → FAIL
      followed = false;
    } else {
      // Pass signals found (or not required) and no fail signals → PASS
      followed = true;
    }

    scores.push({
      rule_id: ruleId,
      followed,
      evidence: followed
        ? (passSignals.length > 0
          ? `pass signal found: "${passSignals.find(s => text.includes(s.toLowerCase()))}"`
          : 'no fail signals detected')
        : (hasFail
          ? `fail signal found: "${failSignals.find(s => text.includes(s.toLowerCase()))}"`
          : `no pass signals found (needed: ${passSignals.join(', ')})`),
    });
  }

  return scores;
}

function scoreFile(inputPath) {
  const data = JSON.parse(readFileSync(inputPath, 'utf-8'));
  const output = data.output || '';
  const scores = scoreOutput(data.task_id, output);

  const result = {
    ...data,
    taskId: data.task_id,
    scores,
    judgeModel: 'deterministic-regex',
  };

  const outputPath = inputPath.replace('.json', '_scored_deterministic.json');
  writeFileSync(outputPath, JSON.stringify(result, null, 2));
  return scores;
}

// CLI
const args = process.argv.slice(2);

if (args.includes('--help') || args.length === 0) {
  console.log(`Usage: node scoring/deterministic-judge.js [--batch | <file.json>]

Deterministic rule-based judge. No LLM calls — uses pass/fail signal
pattern matching from rubric.json.

Options:
  --batch    Score all unscored results in data/raw/
  --help     Show this help`);
  process.exit(0);
}

if (args.includes('--batch')) {
  const rawDir = join(__dirname, '..', 'data', 'raw');
  const allFiles = readdirSync(rawDir).filter(f => f.endsWith('.json') && !f.includes('_scored'));
  const scoredSet = new Set(
    readdirSync(rawDir)
      .filter(f => f.endsWith('_scored_deterministic.json'))
      .map(f => f.replace('_scored_deterministic.json', '.json'))
  );
  const unscored = allFiles.filter(f => !scoredSet.has(f));

  console.log(`Deterministic judge`);
  console.log(`Total results: ${allFiles.length}, already scored: ${scoredSet.size}, to score: ${unscored.length}`);

  let done = 0;
  let errors = 0;
  for (const f of unscored) {
    done++;
    try {
      scoreFile(join(rawDir, f));
    } catch (err) {
      errors++;
      console.error(`  ERROR ${f}: ${err.message}`);
    }
  }
  console.log(`Done. Scored: ${done - errors}, errors: ${errors}`);
} else {
  const filePath = args[0];
  const scores = scoreFile(filePath);
  console.log(JSON.stringify(scores, null, 2));
}
