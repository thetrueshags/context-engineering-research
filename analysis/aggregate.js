import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { mean, std } from 'mathjs';

// Wilson score confidence interval for proportions
function wilsonCI(passed, total, z = 1.96) {
  if (total === 0) return { lower: 0, upper: 0, point: 0 };
  const p = passed / total;
  const denom = 1 + z * z / total;
  const center = (p + z * z / (2 * total)) / denom;
  const margin = (z / denom) * Math.sqrt(p * (1 - p) / total + z * z / (4 * total * total));
  return {
    point: Math.round(p * 10000) / 10000,
    lower: Math.round(Math.max(0, center - margin) * 10000) / 10000,
    upper: Math.round(Math.min(1, center + margin) * 10000) / 10000,
  };
}

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const rawDir = join(rootDir, 'data/raw');
const reportsDir = join(rootDir, 'reports');

export function loadScoredResults(judgeType = 'deterministic') {
  const suffix = judgeType === 'deterministic' ? '_scored_deterministic.json' : '_scored.json';
  const files = readdirSync(rawDir).filter(f => f.endsWith(suffix));
  return files.map(f => JSON.parse(readFileSync(join(rawDir, f), 'utf-8')));
}

export function aggregate(results) {
  // Group by variant
  const byVariant = {};
  // Group by variant + rule
  const byVariantRule = {};
  // Group by variant + task
  const byVariantTask = {};

  for (const r of results) {
    if (!r.scores || r.error) continue;

    const v = r.variant;
    if (!byVariant[v]) byVariant[v] = { tokens: [], latencies: [], totalChecks: 0, passed: 0 };
    byVariant[v].tokens.push(r.input_tokens ?? 0);
    byVariant[v].latencies.push(r.latency_ms ?? 0);

    for (const score of r.scores) {
      const vr = `${v}:${score.rule_id}`;
      if (!byVariantRule[vr]) byVariantRule[vr] = { passed: 0, total: 0 };
      byVariantRule[vr].total++;
      if (score.followed) byVariantRule[vr].passed++;

      byVariant[v].totalChecks++;
      if (score.followed) byVariant[v].passed++;
    }

    const vt = `${v}:${r.task_id}`;
    if (!byVariantTask[vt]) byVariantTask[vt] = { passed: 0, total: 0 };
    for (const score of r.scores) {
      byVariantTask[vt].total++;
      if (score.followed) byVariantTask[vt].passed++;
    }
  }

  // Compute stats per variant
  const variantStats = {};
  for (const [v, data] of Object.entries(byVariant)) {
    const ci = wilsonCI(data.passed, data.totalChecks);
    variantStats[v] = {
      overallAdherence: data.totalChecks > 0 ? data.passed / data.totalChecks : 0,
      totalChecks: data.totalChecks,
      passed: data.passed,
      ci_95: ci,
      tokensMean: data.tokens.length > 0 ? mean(data.tokens) : 0,
      tokensStd: data.tokens.length > 1 ? std(data.tokens) : 0,
      latencyMean: data.latencies.length > 0 ? mean(data.latencies) : 0,
      latencyStd: data.latencies.length > 1 ? std(data.latencies) : 0,
    };
  }

  // Per-variant per-rule adherence
  const ruleAdherence = {};
  for (const [key, data] of Object.entries(byVariantRule)) {
    const [v, ruleId] = key.split(':');
    if (!ruleAdherence[ruleId]) ruleAdherence[ruleId] = {};
    ruleAdherence[ruleId][v] = {
      rate: data.total > 0 ? data.passed / data.total : 0,
      passed: data.passed,
      total: data.total,
    };
  }

  // Per-variant per-task adherence
  const taskAdherence = {};
  for (const [key, data] of Object.entries(byVariantTask)) {
    const [v, taskId] = key.split(':');
    if (!taskAdherence[taskId]) taskAdherence[taskId] = {};
    taskAdherence[taskId][v] = {
      rate: data.total > 0 ? data.passed / data.total : 0,
      passed: data.passed,
      total: data.total,
    };
  }

  return { variantStats, ruleAdherence, taskAdherence };
}

// CLI
if (process.argv[1] && process.argv[1].endsWith('aggregate.js')) {
  const args = process.argv.slice(2);
  const judgeType = args.includes('--llm') ? 'llm' : 'deterministic';
  const results = loadScoredResults(judgeType);
  if (results.length === 0) {
    console.log(`No ${judgeType} scored results found in data/raw/. Run the eval and judge first.`);
    process.exit(0);
  }

  const aggregated = aggregate(results);

  mkdirSync(reportsDir, { recursive: true });
  const outPath = join(reportsDir, 'aggregated.json');
  writeFileSync(outPath, JSON.stringify(aggregated, null, 2));
  console.log(`Aggregated ${results.length} ${judgeType}-scored results -> ${outPath}`);

  // Quick summary
  console.log('\nOverall adherence by variant:');
  for (const [v, stats] of Object.entries(aggregated.variantStats)) {
    console.log(`  ${v}: ${(stats.overallAdherence * 100).toFixed(1)}% (${stats.passed}/${stats.totalChecks})`);
  }
}
