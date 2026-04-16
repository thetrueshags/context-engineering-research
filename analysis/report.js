import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const reportsDir = join(rootDir, 'reports');

function generateSampleData() {
  const variants = ['A', 'B', 'C', 'D', 'E', 'F'];
  const rules = ['R01','R02','R04','R05','R06','R07','R08','R09','R10','R11','R12','R13','R14','R15'];

  const variantStats = {};
  for (const v of variants) {
    const base = v === 'A' ? 0.78 : v === 'B' ? 0.72 : v === 'C' ? 0.65 : 0.75;
    const checks = 150;
    const passed = Math.round(checks * base);
    variantStats[v] = {
      overallAdherence: passed / checks,
      totalChecks: checks,
      passed,
      tokensMean: v === 'A' ? 1850 : v === 'B' ? 1720 : v === 'C' ? 1580 : 1900,
      tokensStd: 120,
      latencyMean: 3200,
      latencyStd: 450,
    };
  }

  const ruleAdherence = {};
  for (const r of rules) {
    ruleAdherence[r] = {};
    for (const v of variants) {
      const base = variantStats[v].overallAdherence;
      const jitter = (Math.random() - 0.5) * 0.3;
      const rate = Math.max(0, Math.min(1, base + jitter));
      ruleAdherence[r][v] = { rate, passed: Math.round(rate * 10), total: 10 };
    }
  }

  const pairwise = [];
  for (let i = 0; i < variants.length; i++) {
    for (let j = i + 1; j < variants.length; j++) {
      const v1 = variants[i], v2 = variants[j];
      const d = variantStats[v1].overallAdherence - variantStats[v2].overallAdherence;
      pairwise.push({
        pair: `${v1} vs ${v2}`,
        v1_adherence: Math.round(variantStats[v1].overallAdherence * 1000) / 10,
        v2_adherence: Math.round(variantStats[v2].overallAdherence * 1000) / 10,
        delta: Math.round(d * 1000) / 10,
        chi_squared: Math.round(Math.random() * 8 * 100) / 100,
        chi_p: Math.random() < 0.3 ? 0.05 : 0.1,
        cohens_d: Math.round(d * 3 * 100) / 100,
        significant: Math.abs(d) > 0.08,
      });
    }
  }

  return {
    aggregated: { variantStats, ruleAdherence },
    comparison: { pairwise, byRule: {} },
  };
}

function formatReport(aggregated, comparison) {
  const variants = Object.keys(aggregated.variantStats).sort();
  const variantNames = { A: 'Full Markdown', B: 'Structure Only', C: 'Plain Text', D: 'XML Delimited', E: 'Structure + Bold', F: 'JSON Structured' };

  let md = `# Context Formatting Eval — Results Report\n\n`;
  md += `Generated: ${new Date().toISOString().slice(0, 10)}\n\n`;

  // Overall adherence table
  md += `## Overall Adherence by Variant\n\n`;
  md += `| Variant | Style | Adherence | Checks | Mean Input Tokens | Token Delta vs C |\n`;
  md += `|---------|-------|-----------|--------|-------------------|------------------|\n`;

  const plainTokens = aggregated.variantStats['C']?.tokensMean ?? 0;
  for (const v of variants) {
    const s = aggregated.variantStats[v];
    const name = variantNames[v] ?? v;
    const adherence = `${(s.overallAdherence * 100).toFixed(1)}%`;
    const tokenDelta = plainTokens > 0 ? `+${Math.round(s.tokensMean - plainTokens)}` : 'N/A';
    md += `| ${v} | ${name} | ${adherence} | ${s.passed}/${s.totalChecks} | ${Math.round(s.tokensMean)} ± ${Math.round(s.tokensStd)} | ${tokenDelta} |\n`;
  }
  md += `\n`;

  // Per-rule adherence table
  md += `## Per-Rule Adherence (%)\n\n`;
  md += `| Rule | ${variants.map(v => `${v}`).join(' | ')} |\n`;
  md += `|------|${variants.map(() => '-----').join('|')}|\n`;

  for (const [ruleId, data] of Object.entries(aggregated.ruleAdherence).sort()) {
    const cells = variants.map(v => {
      const r = data[v];
      return r ? `${(r.rate * 100).toFixed(0)}%` : 'N/A';
    });
    md += `| ${ruleId} | ${cells.join(' | ')} |\n`;
  }
  md += `\n`;

  // Pairwise comparisons
  if (comparison?.pairwise?.length > 0) {
    md += `## Pairwise Statistical Comparisons\n\n`;
    md += `| Pair | Delta (pp) | Chi² | p-value | Cohen's d | Significant? |\n`;
    md += `|------|-----------|------|---------|-----------|-------------|\n`;

    for (const c of comparison.pairwise) {
      const sig = c.significant ? 'Yes *' : 'No';
      md += `| ${c.pair} | ${c.delta > 0 ? '+' : ''}${c.delta} | ${c.chi_squared} | ${c.chi_p} | ${c.cohens_d} | ${sig} |\n`;
    }
    md += `\n`;

    // Summary
    const sigPairs = comparison.pairwise.filter(c => c.significant);
    if (sigPairs.length > 0) {
      md += `### Key Findings\n\n`;
      for (const c of sigPairs) {
        const [v1, , v2] = c.pair.split(' ');
        const winner = c.delta > 0 ? v1 : v2;
        const loser = c.delta > 0 ? v2 : v1;
        md += `- **${variantNames[winner] ?? winner}** outperformed **${variantNames[loser] ?? loser}** by ${Math.abs(c.delta)} percentage points (p < ${c.chi_p})\n`;
      }
    } else {
      md += `### Key Findings\n\nNo statistically significant differences detected between variants.\n`;
    }
  }

  // Token overhead
  md += `\n## Token Overhead\n\n`;
  md += `| Variant | Mean Input Tokens | Delta from Plain Text | Overhead % |\n`;
  md += `|---------|-------------------|-----------------------|------------|\n`;
  for (const v of variants) {
    const s = aggregated.variantStats[v];
    const delta = Math.round(s.tokensMean - plainTokens);
    const pct = plainTokens > 0 ? `${((delta / plainTokens) * 100).toFixed(1)}%` : 'N/A';
    md += `| ${v} (${variantNames[v] ?? v}) | ${Math.round(s.tokensMean)} | ${delta >= 0 ? '+' : ''}${delta} | ${pct} |\n`;
  }

  return md;
}

// CLI
const args = process.argv.slice(2);
const isSample = args.includes('--sample');

if (isSample) {
  const { aggregated, comparison } = generateSampleData();
  const report = formatReport(aggregated, comparison);

  mkdirSync(reportsDir, { recursive: true });
  const outPath = join(reportsDir, 'report.md');
  writeFileSync(outPath, report);
  console.log(report);
  console.log(`\nSample report saved to ${outPath}`);
} else {
  let aggregated, comparison;
  try {
    aggregated = JSON.parse(readFileSync(join(reportsDir, 'aggregated.json'), 'utf-8'));
  } catch {
    console.log('No aggregated data found. Run `npm run aggregate` first.');
    process.exit(0);
  }
  try {
    comparison = JSON.parse(readFileSync(join(reportsDir, 'comparison.json'), 'utf-8'));
  } catch {
    comparison = null;
  }

  const report = formatReport(aggregated, comparison);

  mkdirSync(reportsDir, { recursive: true });
  const outPath = join(reportsDir, 'report.md');
  writeFileSync(outPath, report);
  console.log(report);
  console.log(`\nReport saved to ${outPath}`);
}
