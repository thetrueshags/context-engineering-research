import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const rawDir = join(rootDir, 'data/raw');
const reportsDir = join(rootDir, 'reports');

function escapeCsv(val) {
  const str = String(val ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildRow(fields) {
  return fields.map(escapeCsv).join(',');
}

function exportRuns() {
  const files = readdirSync(rawDir).filter(f => f.endsWith('.json') && !f.endsWith('_scored.json'));
  const rows = [buildRow([
    'model', 'variant', 'task_id', 'rep',
    'input_tokens', 'output_tokens', 'latency_ms',
    'error', 'timestamp', 'output',
  ])];

  for (const f of files.sort()) {
    const r = JSON.parse(readFileSync(join(rawDir, f), 'utf-8'));
    rows.push(buildRow([
      r.model, r.variant, r.task_id, r.rep,
      r.input_tokens, r.output_tokens, r.latency_ms,
      r.error ?? '', r.timestamp ?? '', r.output ?? '',
    ]));
  }

  return rows.join('\n');
}

function exportScored() {
  const files = readdirSync(rawDir).filter(f => f.endsWith('_scored.json'));
  const rows = [buildRow([
    'model', 'variant', 'task_id', 'rep',
    'rule_id', 'followed', 'evidence',
    'input_tokens', 'output_tokens', 'latency_ms', 'timestamp',
  ])];

  for (const f of files.sort()) {
    const r = JSON.parse(readFileSync(join(rawDir, f), 'utf-8'));
    if (!r.scores) continue;
    for (const score of r.scores) {
      rows.push(buildRow([
        r.model, r.variant, r.task_id, r.rep,
        score.rule_id, score.followed, score.evidence ?? '',
        r.input_tokens, r.output_tokens, r.latency_ms, r.timestamp ?? '',
      ]));
    }
  }

  return rows.join('\n');
}

// CLI
const args = process.argv.slice(2);

if (args.includes('--help') || args.length === 0) {
  console.log(`Usage: node analysis/to-csv.js [--runs] [--scored] [--all]

Exports results from data/raw/ to CSV files in reports/.

Options:
  --runs     Export raw run data (one row per run)
  --scored   Export scored data (one row per rule check)
  --all      Export both
  --help     Show this help`);
  process.exit(0);
}

mkdirSync(reportsDir, { recursive: true });

const doRuns = args.includes('--runs') || args.includes('--all');
const doScored = args.includes('--scored') || args.includes('--all');

if (doRuns) {
  const csv = exportRuns();
  const lineCount = csv.split('\n').length - 1;
  const outPath = join(reportsDir, 'runs.csv');
  writeFileSync(outPath, csv);
  console.log(`Exported ${lineCount} runs -> ${outPath}`);
}

if (doScored) {
  const csv = exportScored();
  const lineCount = csv.split('\n').length - 1;
  const outPath = join(reportsDir, 'scored.csv');
  writeFileSync(outPath, csv);
  console.log(`Exported ${lineCount} scored checks -> ${outPath}`);
}
