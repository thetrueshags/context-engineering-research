import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { mean, std } from 'mathjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const rawDir = join(rootDir, 'data/raw');
const reportsDir = join(rootDir, 'reports');

const variantNames = { A: 'Full Markdown', B: 'Structure Only', C: 'Plain Text', D: 'XML Delimited', E: 'Structure + Bold', F: 'JSON Structured' };
const rules = JSON.parse(readFileSync(join(rootDir, 'scoring/rules.json'), 'utf-8'));
const rulesById = Object.fromEntries(rules.map(r => [r.id, r]));

const ruleCategories = {
  R01: 'mechanical', R02: 'mechanical', R04: 'mechanical',
  R05: 'mechanical', R07: 'mechanical', R08: 'mechanical', R14: 'mechanical',
  R06: 'structural', R09: 'structural', R10: 'structural', R15: 'structural',
  R11: 'process', R12: 'process', R13: 'process',
};

// Load paired scores: GPT-5.4 (_scored.json) and deterministic (_scored_deterministic.json)
function loadPairedScores() {
  const gptFiles = readdirSync(rawDir).filter(f => f.endsWith('_scored.json') && !f.includes('_scored_deterministic') && !f.includes('_scored_gpt4o') && !f.includes('_scored_claude'));
  const pairs = [];

  for (const gf of gptFiles) {
    const base = gf.replace('_scored.json', '');
    const detFile = `${base}_scored_deterministic.json`;
    const detPath = join(rawDir, detFile);

    try {
      const gptData = JSON.parse(readFileSync(join(rawDir, gf), 'utf-8'));
      const detData = JSON.parse(readFileSync(detPath, 'utf-8'));

      if (!gptData.scores || !detData.scores) continue;

      const gptByRule = Object.fromEntries(gptData.scores.map(s => [s.rule_id, s.followed]));
      const detByRule = Object.fromEntries(detData.scores.map(s => [s.rule_id, s.followed]));

      for (const ruleId of Object.keys(gptByRule)) {
        if (ruleId in detByRule) {
          pairs.push({
            model: gptData.model,
            variant: gptData.variant,
            taskId: gptData.task_id,
            ruleId,
            category: ruleCategories[ruleId] || 'unknown',
            gpt: gptByRule[ruleId],
            det: detByRule[ruleId],
          });
        }
      }
    } catch {}
  }

  return pairs;
}

// Cohen's kappa for binary agreement
function cohensKappa(pairs) {
  const n = pairs.length;
  if (n === 0) return { kappa: 0, n: 0, agreement: 0 };

  let a = 0, b = 0, c = 0, d = 0; // a=both pass, b=gpt pass/det fail, c=gpt fail/det pass, d=both fail
  for (const p of pairs) {
    if (p.gpt && p.det) a++;
    else if (p.gpt && !p.det) b++;
    else if (!p.gpt && p.det) c++;
    else d++;
  }

  const po = (a + d) / n; // observed agreement
  const pGptPass = (a + b) / n;
  const pDetPass = (a + c) / n;
  const pe = pGptPass * pDetPass + (1 - pGptPass) * (1 - pDetPass); // expected agreement
  const kappa = pe === 1 ? 1 : (po - pe) / (1 - pe);

  return {
    kappa: Math.round(kappa * 1000) / 1000,
    agreement: Math.round(po * 1000) / 10,
    n,
    bothPass: a,
    gptOnlyPass: b,
    detOnlyPass: c,
    bothFail: d,
  };
}

function generateReport(pairs) {
  let md = `# Inter-Judge Agreement Report\n\n`;
  md += `**Judge A**: GPT-5.4 (LLM-based)\n`;
  md += `**Judge B**: Deterministic regex (pattern-matching from rubric.json)\n`;
  md += `**Total paired judgments**: ${pairs.length}\n`;
  md += `**Date**: ${new Date().toISOString().slice(0, 10)}\n\n`;

  // === 1. Overall Cohen's Kappa ===
  const overall = cohensKappa(pairs);
  md += `## 1. Overall Agreement\n\n`;
  md += `| Metric | Value |\n|--------|-------|\n`;
  md += `| Cohen's Kappa | **${overall.kappa}** |\n`;
  md += `| Raw Agreement | ${overall.agreement}% |\n`;
  md += `| Both PASS | ${overall.bothPass} (${(overall.bothPass/overall.n*100).toFixed(1)}%) |\n`;
  md += `| GPT-only PASS | ${overall.gptOnlyPass} (${(overall.gptOnlyPass/overall.n*100).toFixed(1)}%) |\n`;
  md += `| Deterministic-only PASS | ${overall.detOnlyPass} (${(overall.detOnlyPass/overall.n*100).toFixed(1)}%) |\n`;
  md += `| Both FAIL | ${overall.bothFail} (${(overall.bothFail/overall.n*100).toFixed(1)}%) |\n\n`;

  const interp = overall.kappa >= 0.8 ? 'Almost perfect' : overall.kappa >= 0.6 ? 'Substantial' : overall.kappa >= 0.4 ? 'Moderate' : overall.kappa >= 0.2 ? 'Fair' : 'Slight';
  md += `**Interpretation**: ${interp} agreement (Landis & Koch scale).\n\n`;

  // === 2. Agreement by Rule Category ===
  md += `## 2. Agreement by Rule Category\n\n`;
  md += `| Category | Kappa | Agreement | N | GPT-only PASS | Det-only PASS |\n`;
  md += `|----------|-------|-----------|---|---------------|---------------|\n`;

  for (const cat of ['mechanical', 'structural', 'process']) {
    const catPairs = pairs.filter(p => p.category === cat);
    const k = cohensKappa(catPairs);
    md += `| ${cat} | ${k.kappa} | ${k.agreement}% | ${k.n} | ${k.gptOnlyPass} (${(k.gptOnlyPass/k.n*100).toFixed(1)}%) | ${k.detOnlyPass} (${(k.detOnlyPass/k.n*100).toFixed(1)}%) |\n`;
  }

  md += `\n**Hypothesis check**: If mechanical rules show high kappa and process rules show low kappa, disagreement is concentrated where judgment calls are required.\n\n`;

  // === 3. Agreement by Individual Rule ===
  md += `## 3. Agreement by Rule\n\n`;
  md += `| Rule | Category | Kappa | Agreement | GPT Pass% | Det Pass% | GPT Bias | N |\n`;
  md += `|------|----------|-------|-----------|-----------|-----------|----------|---|\n`;

  const allRules = [...new Set(pairs.map(p => p.ruleId))].sort();
  for (const ruleId of allRules) {
    const rPairs = pairs.filter(p => p.ruleId === ruleId);
    const k = cohensKappa(rPairs);
    const gptPassRate = (k.bothPass + k.gptOnlyPass) / k.n * 100;
    const detPassRate = (k.bothPass + k.detOnlyPass) / k.n * 100;
    const bias = gptPassRate - detPassRate;
    const biasStr = bias > 0 ? `+${bias.toFixed(1)}pp` : `${bias.toFixed(1)}pp`;
    md += `| ${ruleId} | ${ruleCategories[ruleId] || '?'} | ${k.kappa} | ${k.agreement}% | ${gptPassRate.toFixed(1)}% | ${detPassRate.toFixed(1)}% | ${biasStr} | ${k.n} |\n`;
  }

  md += `\n**GPT Bias** = GPT pass rate minus deterministic pass rate. Positive means GPT is more lenient.\n\n`;

  // === 4. Judge-Formatting Affinity Detection ===
  md += `## 4. Formatting Affinity Detection\n\n`;
  md += `> Does GPT-5.4 systematically inflate Variant A scores relative to the deterministic judge?\n\n`;

  md += `| Variant | GPT Pass% | Det Pass% | GPT Bias | Kappa | N |\n`;
  md += `|---------|-----------|-----------|----------|-------|---|\n`;

  const variants = ['A', 'B', 'C', 'D', 'E', 'F'];
  const variantBiases = {};
  for (const v of variants) {
    const vPairs = pairs.filter(p => p.variant === v);
    const k = cohensKappa(vPairs);
    const gptPass = (k.bothPass + k.gptOnlyPass) / k.n * 100;
    const detPass = (k.bothPass + k.detOnlyPass) / k.n * 100;
    const bias = gptPass - detPass;
    variantBiases[v] = bias;
    md += `| ${v} (${variantNames[v]}) | ${gptPass.toFixed(1)}% | ${detPass.toFixed(1)}% | ${bias >= 0 ? '+' : ''}${bias.toFixed(1)}pp | ${k.kappa} | ${k.n} |\n`;
  }

  const aBias = variantBiases['A'] || 0;
  const otherVariants = variants.filter(v => v !== 'A' && variantBiases[v] != null);
  const otherBiases = otherVariants.map(v => variantBiases[v] || 0);
  const avgOtherBias = otherBiases.length > 0 ? mean(otherBiases) : 0;
  const affinityDelta = aBias - avgOtherBias;

  md += `\n**Affinity analysis**: GPT bias for Variant A = ${aBias >= 0 ? '+' : ''}${aBias.toFixed(1)}pp. Average GPT bias for other variants = ${avgOtherBias >= 0 ? '+' : ''}${avgOtherBias.toFixed(1)}pp. `;
  md += `Differential = ${affinityDelta >= 0 ? '+' : ''}${affinityDelta.toFixed(1)}pp.\n\n`;

  if (Math.abs(affinityDelta) > 3) {
    md += `**WARNING**: GPT-5.4 shows ${affinityDelta > 0 ? 'elevated' : 'reduced'} leniency toward Variant A (markdown) relative to other variants. This suggests judge-formatting affinity that may inflate Variant A scores.\n\n`;
  } else {
    md += `GPT-5.4 does not show meaningful differential bias toward Variant A. The formatting effect measured by GPT-5.4 is likely genuine, not an artifact of judge preference.\n\n`;
  }

  // === 5. Normalized Scores (0 / 0.5 / 1 scale) ===
  md += `## 5. Normalized Scores\n\n`;
  md += `Scale: 0 = both judges fail, 0.5 = judges disagree, 1 = both judges pass.\n\n`;

  // Overall adherence by variant on normalized scale
  const normByVariant = {};
  for (const p of pairs) {
    if (!normByVariant[p.variant]) normByVariant[p.variant] = [];
    const score = (p.gpt && p.det) ? 1 : (!p.gpt && !p.det) ? 0 : 0.5;
    normByVariant[p.variant].push(score);
  }

  md += `### 5a. Overall Adherence (Normalized)\n\n`;
  md += `| Variant | Style | Normalized Score | Both Agree PASS | Split | Both Agree FAIL |\n`;
  md += `|---------|-------|-----------------|-----------------|-------|-----------------|\n`;

  for (const v of variants) {
    const scores = normByVariant[v] || [];
    const avg = mean(scores);
    const pass = scores.filter(s => s === 1).length;
    const split = scores.filter(s => s === 0.5).length;
    const fail = scores.filter(s => s === 0).length;
    md += `| ${v} | ${variantNames[v]} | **${(avg * 100).toFixed(1)}%** | ${pass} (${(pass/scores.length*100).toFixed(1)}%) | ${split} (${(split/scores.length*100).toFixed(1)}%) | ${fail} (${(fail/scores.length*100).toFixed(1)}%) |\n`;
  }

  // Per-rule normalized
  md += `\n### 5b. Per-Rule Adherence (Normalized)\n\n`;
  md += `| Rule | Category | ${variants.map(v => v).join(' | ')} | Spread |\n`;
  md += `|------|----------|${variants.map(() => '-----').join('|')}|--------|\n`;

  for (const ruleId of allRules) {
    const rates = {};
    for (const v of variants) {
      const rPairs = pairs.filter(p => p.ruleId === ruleId && p.variant === v);
      if (rPairs.length === 0) { rates[v] = null; continue; }
      const scores = rPairs.map(p => (p.gpt && p.det) ? 1 : (!p.gpt && !p.det) ? 0 : 0.5);
      rates[v] = mean(scores) * 100;
    }
    const valid = Object.values(rates).filter(r => r != null);
    const spread = valid.length >= 2 ? Math.max(...valid) - Math.min(...valid) : 0;
    md += `| ${ruleId} | ${ruleCategories[ruleId] || '?'} | ${variants.map(v => rates[v] != null ? `${rates[v].toFixed(1)}%` : '-').join(' | ')} | ${spread.toFixed(0)}pp |\n`;
  }

  // Per-model normalized
  md += `\n### 5c. Per-Model Adherence (Normalized)\n\n`;
  md += `| Model | ${variants.map(v => v).join(' | ')} | Avg |\n`;
  md += `|-------|${variants.map(() => '---').join('|')}|-----|\n`;

  const models = [...new Set(pairs.map(p => p.model))].sort();
  for (const model of models) {
    const rates = {};
    let allScores = [];
    for (const v of variants) {
      const mPairs = pairs.filter(p => p.model === model && p.variant === v);
      if (mPairs.length === 0) { rates[v] = null; continue; }
      const scores = mPairs.map(p => (p.gpt && p.det) ? 1 : (!p.gpt && !p.det) ? 0 : 0.5);
      rates[v] = mean(scores) * 100;
      allScores.push(...scores);
    }
    const avg = allScores.length > 0 ? mean(allScores) * 100 : null;
    md += `| ${model} | ${variants.map(v => rates[v] != null ? `${rates[v].toFixed(1)}%` : '-').join(' | ')} | ${avg != null ? avg.toFixed(1) + '%' : '-'} |\n`;
  }

  // === 6. High-Confidence Findings ===
  md += `\n## 6. High-Confidence Findings (Both Judges Agree)\n\n`;

  const agreedPairs = pairs.filter(p => p.gpt === p.det);
  md += `Filtering to ${agreedPairs.length} / ${pairs.length} judgments where both judges agree (${(agreedPairs.length/pairs.length*100).toFixed(1)}%).\n\n`;

  md += `| Variant | Adherence (agreed only) | N |\n`;
  md += `|---------|------------------------|---|\n`;
  for (const v of variants) {
    const vPairs = agreedPairs.filter(p => p.variant === v);
    const passed = vPairs.filter(p => p.gpt === true).length;
    const rate = vPairs.length > 0 ? passed / vPairs.length * 100 : 0;
    md += `| ${v} (${variantNames[v]}) | ${rate.toFixed(1)}% | ${vPairs.length} |\n`;
  }

  md += `\nThese numbers reflect only cases where both judges independently reached the same verdict. They represent the most defensible findings.\n`;

  return md;
}

// Main
mkdirSync(reportsDir, { recursive: true });
const pairs = loadPairedScores();
console.log(`Loaded ${pairs.length} paired judgments`);
const report = generateReport(pairs);
const outPath = join(reportsDir, 'inter-judge.md');
writeFileSync(outPath, report);
console.log(`\nReport saved to ${outPath}\n`);
console.log(report);
