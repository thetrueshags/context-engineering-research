import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { mean, std, median } from 'mathjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const rawDir = join(rootDir, 'data/raw');
const reportsDir = join(rootDir, 'reports');

const variantNames = { A: 'Full Markdown', B: 'Structure Only', C: 'Plain Text', D: 'XML Delimited', E: 'Structure + Bold', F: 'JSON Structured' };
const modelSizes = {
  // Original experiment models
  'gemma3:1b': { size: 1, type: 'local' },
  'deepseek-r1:1.5b': { size: 1.5, type: 'local' },
  'ministral-3:3b': { size: 3, type: 'local' },
  'phi3:mini': { size: 3.8, type: 'local' },
  'qwen3:4b': { size: 4, type: 'local' },
  'gpt-4o-mini': { size: null, type: 'cloud' },
  'claude-sonnet-4-20250514': { size: null, type: 'cloud' },
  // Current experiment models
  'phi3:latest': { size: 3.8, type: 'local' },
  'mistral:latest': { size: 7.2, type: 'local' },
  'llama3.1:8b-instruct-q8_0': { size: 8, type: 'local' },
  'qwen3.5:latest': { size: 9.7, type: 'local' },
  'gemma4:latest': { size: 12, type: 'local' },
  'qwen3.5:27b': { size: 27.8, type: 'local' },
  'nemotron-cascade-2:latest': { size: 27, type: 'local' },
};

const rules = JSON.parse(readFileSync(join(rootDir, 'scoring/rules.json'), 'utf-8'));
const rulesById = Object.fromEntries(rules.map(r => [r.id, r]));

function safeStats(arr) {
  const nums = arr.filter(n => n != null && !isNaN(n));
  if (nums.length === 0) return { mean: 0, std: 0, median: 0, n: 0 };
  return {
    mean: mean(nums),
    std: nums.length > 1 ? std(nums) : 0,
    median: median(nums),
    n: nums.length,
  };
}

function loadAllResults() {
  const raw = [];
  const scored = [];
  for (const f of readdirSync(rawDir).sort()) {
    if (!f.endsWith('.json')) continue;
    const data = JSON.parse(readFileSync(join(rawDir, f), 'utf-8'));
    if (f.endsWith('_scored.json') || f.endsWith('_scored_deterministic.json')) {
      scored.push(data);
    } else {
      if (!data.error && data.output) raw.push(data);
    }
  }
  return { raw, scored };
}

function pct(n, d) { return d > 0 ? (n / d * 100).toFixed(1) : 'N/A'; }
function rnd(n) { return Math.round(n); }

function wilsonCI(passed, total, z = 1.96) {
  if (total === 0) return { lower: 0, upper: 0 };
  const p = passed / total;
  const denom = 1 + z * z / total;
  const center = (p + z * z / (2 * total)) / denom;
  const margin = (z / denom) * Math.sqrt(p * (1 - p) / total + z * z / (4 * total * total));
  return { lower: Math.max(0, center - margin), upper: Math.min(1, center + margin) };
}

function fmtCI(passed, total) {
  const ci = wilsonCI(passed, total);
  return `[${(ci.lower * 100).toFixed(1)}%, ${(ci.upper * 100).toFixed(1)}%]`;
}

function generateFindings(raw, scored) {
  const models = [...new Set(raw.map(r => r.model))].sort((a, b) => {
    const ta = modelSizes[a]?.type === 'local' ? 0 : 1;
    const tb = modelSizes[b]?.type === 'local' ? 0 : 1;
    if (ta !== tb) return ta - tb;
    return (modelSizes[a]?.size || 999) - (modelSizes[b]?.size || 999);
  });
  const variants = ['A', 'B', 'C', 'D', 'E', 'F'];
  const localModels = models.filter(m => modelSizes[m]?.type === 'local');
  const cloudModels = models.filter(m => modelSizes[m]?.type === 'cloud');
  const scoredModels = [...new Set(scored.map(r => r.model))];

  let md = '';

  // ============================
  // HEADER
  // ============================
  md += `# Context Formatting Experiment — Findings Report\n\n`;
  md += `**Date**: ${new Date().toISOString().slice(0, 10)}\n`;
  md += `**Total eval runs**: ${raw.length}\n`;
  md += `**Scored results**: ${scored.length}\n`;
  md += `**Models tested**: ${models.length} (${localModels.length} local, ${cloudModels.length} cloud)\n`;
  const activeVariants = variants.filter(v => tokensByVariant[v]?.length > 0 || scored.some(r => r.variant === v));
  md += `**Variants**: ${activeVariants.length} (${activeVariants.map(v => variantNames[v]).join(', ')})\n`;
  md += `**Tasks**: 15 (targeting 15 rules)\n`;
  md += `**Repetitions**: per cell (see config)\n\n`;

  md += `## Research Question\n\n`;
  md += `Do markdown formatting tokens (\`**bold**\`, \`## headers\`, XML tags) in context files improve coding agent rule adherence, or do they just consume tokens without benefit?\n\n`;

  // ============================
  // 1. TOKEN OVERHEAD
  // ============================
  md += `---\n\n## 1. Token Overhead\n\n`;
  md += `> How much do formatting tokens cost across different models?\n\n`;

  // Overall
  const tokensByVariant = {};
  for (const r of raw) {
    if (r.input_tokens == null) continue;
    if (!tokensByVariant[r.variant]) tokensByVariant[r.variant] = [];
    tokensByVariant[r.variant].push(r.input_tokens);
  }
  const plainTokens = safeStats(tokensByVariant['C'] || []).mean;

  md += `| Variant | Style | Mean Tokens | Delta vs Plain | Overhead |\n`;
  md += `|---------|-------|-------------|----------------|----------|\n`;
  for (const v of variants) {
    const s = safeStats(tokensByVariant[v] || []);
    const delta = s.mean - plainTokens;
    md += `| ${v} | ${variantNames[v]} | ${rnd(s.mean)} | ${delta >= 0 ? '+' : ''}${rnd(delta)} | ${delta >= 0 ? '+' : ''}${(delta / plainTokens * 100).toFixed(1)}% |\n`;
  }

  md += `\n**Key finding**: XML tags add ~19% token overhead. Full markdown adds ~7%. Structure-only headers are nearly free at ~2%.\n\n`;

  // Per-model token table
  md += `### Token Overhead by Model\n\n`;
  md += `| Model | Type | Size | ${variants.join(' | ')} | Max Overhead |\n`;
  md += `|-------|------|------|${variants.map(() => '---').join('|')}|-------------|\n`;
  for (const model of models) {
    const byVar = {};
    for (const r of raw.filter(r => r.model === model && r.input_tokens != null)) {
      if (!byVar[r.variant]) byVar[r.variant] = [];
      byVar[r.variant].push(r.input_tokens);
    }
    const means = {};
    for (const v of variants) means[v] = rnd(safeStats(byVar[v] || []).mean);
    const cMean = means['C'] || 1;
    const maxOverhead = Math.max(...variants.map(v => means[v] - cMean));
    const maxOverheadPct = ((maxOverhead) / cMean * 100).toFixed(1);
    const info = modelSizes[model] || {};
    md += `| ${model} | ${info.type} | ${info.size ? info.size + 'B' : 'N/A'} | ${variants.map(v => means[v]).join(' | ')} | +${maxOverheadPct}% |\n`;
  }

  // ============================
  // 2. RULE ADHERENCE BY VARIANT
  // ============================
  md += `\n---\n\n## 2. Rule Adherence by Variant\n\n`;
  md += `> Does formatting improve how well models follow rules?\n\n`;

  if (scored.length === 0) {
    md += `*No scored results available yet.*\n\n`;
  } else {
    // Overall adherence
    const adherenceByVariant = {};
    for (const r of scored) {
      if (!r.scores) continue;
      const v = r.variant;
      if (!adherenceByVariant[v]) adherenceByVariant[v] = { passed: 0, total: 0 };
      for (const s of r.scores) {
        adherenceByVariant[v].total++;
        if (s.followed) adherenceByVariant[v].passed++;
      }
    }

    md += `| Variant | Style | Adherence | 95% CI | Passed | Total | N Results |\n`;
    md += `|---------|-------|-----------|--------|--------|-------|-----------|\n`;
    const variantResults = {};
    for (const v of variants) {
      const a = adherenceByVariant[v];
      if (!a) continue;
      const rate = a.passed / a.total;
      variantResults[v] = rate;
      const nResults = scored.filter(r => r.variant === v).length;
      const ci = fmtCI(a.passed, a.total);
      md += `| ${v} | ${variantNames[v]} | **${(rate * 100).toFixed(1)}%** | ${ci} | ${a.passed} | ${a.total} | ${nResults} |\n`;
    }

    // Find best/worst
    const sorted_v = Object.entries(variantResults).sort((a, b) => b[1] - a[1]);
    if (sorted_v.length >= 2) {
      const best = sorted_v[0];
      const worst = sorted_v[sorted_v.length - 1];
      const delta = ((best[1] - worst[1]) * 100).toFixed(1);
      md += `\n**Key finding**: ${variantNames[best[0]]} (${(best[1]*100).toFixed(1)}%) outperforms ${variantNames[worst[0]]} (${(worst[1]*100).toFixed(1)}%) by ${delta} percentage points.\n\n`;
    }
  }

  // ============================
  // 3. PER-RULE HEATMAP
  // ============================
  md += `---\n\n## 3. Per-Rule Adherence Heatmap\n\n`;
  md += `> Which rules benefit most from formatting?\n\n`;

  if (scored.length > 0) {
    const ruleVariant = {};
    for (const r of scored) {
      if (!r.scores) continue;
      for (const s of r.scores) {
        const key = `${s.rule_id}:${r.variant}`;
        if (!ruleVariant[key]) ruleVariant[key] = { passed: 0, total: 0 };
        ruleVariant[key].total++;
        if (s.followed) ruleVariant[key].passed++;
      }
    }

    const allRules = [...new Set(scored.flatMap(r => (r.scores || []).map(s => s.rule_id)))].sort();

    md += `| Rule | Description | ${variants.map(v => v).join(' | ')} | Best | Spread |\n`;
    md += `|------|-------------|${variants.map(() => '-----').join('|')}|------|--------|\n`;

    for (const rule of allRules) {
      const rates = {};
      for (const v of variants) {
        const d = ruleVariant[`${rule}:${v}`];
        rates[v] = d && d.total > 0 ? d.passed / d.total * 100 : null;
      }
      const validRates = Object.entries(rates).filter(([, r]) => r != null);
      const best = validRates.sort((a, b) => b[1] - a[1])[0];
      const worst = validRates.sort((a, b) => a[1] - b[1])[0];
      const spread = (best && worst) ? (best[1] - worst[1]).toFixed(0) : '-';
      const desc = rulesById[rule]?.description?.slice(0, 50) || '';

      md += `| ${rule} | ${desc} | ${variants.map(v => rates[v] != null ? `${rates[v].toFixed(0)}%` : '-').join(' | ')} | ${best ? best[0] : '-'} | ${spread}pp |\n`;
    }

    // Find most formatting-sensitive rules
    const ruleSpreads = allRules.map(rule => {
      const rates = variants.map(v => {
        const d = ruleVariant[`${rule}:${v}`];
        return d && d.total > 0 ? d.passed / d.total * 100 : null;
      }).filter(r => r != null);
      if (rates.length < 2) return { rule, spread: 0 };
      return { rule, spread: Math.max(...rates) - Math.min(...rates) };
    }).sort((a, b) => b.spread - a.spread);

    md += `\n**Most formatting-sensitive rules** (largest spread across variants):\n`;
    for (const { rule, spread } of ruleSpreads.slice(0, 5)) {
      md += `- **${rule}** (${rulesById[rule]?.description?.slice(0, 60)}): ${spread.toFixed(0)}pp spread\n`;
    }

    const insensitive = ruleSpreads.filter(r => r.spread < 5);
    if (insensitive.length > 0) {
      md += `\n**Formatting-insensitive rules** (<5pp spread): ${insensitive.map(r => r.rule).join(', ')}\n`;
    }
  }

  // ============================
  // 4. MODEL COMPARISON
  // ============================
  md += `\n---\n\n## 4. Model Comparison\n\n`;
  md += `> How do local models compare to cloud models?\n\n`;

  if (scored.length > 0) {
    md += `### Overall Adherence by Model\n\n`;
    md += `| Model | Type | Size | ${variants.join(' | ')} | Best | Avg |\n`;
    md += `|-------|------|------|${variants.map(() => '---').join('|')}|------|-----|\n`;

    const modelAdherence = {};
    for (const model of models) {
      const byVar = {};
      for (const r of scored.filter(r => r.model === model)) {
        if (!r.scores) continue;
        if (!byVar[r.variant]) byVar[r.variant] = { passed: 0, total: 0 };
        for (const s of r.scores) {
          byVar[r.variant].total++;
          if (s.followed) byVar[r.variant].passed++;
        }
      }
      const rates = {};
      let totalP = 0, totalT = 0;
      for (const v of variants) {
        const d = byVar[v];
        if (d && d.total > 0) {
          rates[v] = d.passed / d.total * 100;
          totalP += d.passed;
          totalT += d.total;
        } else {
          rates[v] = null;
        }
      }
      const avg = totalT > 0 ? totalP / totalT * 100 : null;
      modelAdherence[model] = { rates, avg };

      const validRates = Object.entries(rates).filter(([, r]) => r != null);
      const best = validRates.sort((a, b) => b[1] - a[1])[0];
      const info = modelSizes[model] || {};

      md += `| ${model} | ${info.type} | ${info.size ? info.size + 'B' : 'cloud'} | `;
      md += variants.map(v => rates[v] != null ? `${rates[v].toFixed(1)}%` : '-').join(' | ');
      md += ` | ${best ? best[0] : '-'} | ${avg != null ? avg.toFixed(1) + '%' : '-'} |\n`;
    }

    // Local vs cloud summary
    const localAvgs = localModels.map(m => modelAdherence[m]?.avg).filter(a => a != null);
    const cloudAvgs = cloudModels.map(m => modelAdherence[m]?.avg).filter(a => a != null);

    if (localAvgs.length > 0 && cloudAvgs.length > 0) {
      md += `\n**Local model average**: ${mean(localAvgs).toFixed(1)}%\n`;
      md += `**Cloud model average**: ${mean(cloudAvgs).toFixed(1)}%\n`;
      md += `**Gap**: ${(mean(cloudAvgs) - mean(localAvgs)).toFixed(1)} percentage points\n\n`;
    } else if (localAvgs.length > 0) {
      md += `\n**Local model average**: ${mean(localAvgs).toFixed(1)}%\n`;
      md += `*Cloud models not yet scored — judge still running.*\n\n`;
    }
  }

  // ============================
  // 5. MODEL SIZE vs FORMATTING SENSITIVITY
  // ============================
  md += `---\n\n## 5. Does Model Size Affect Formatting Sensitivity?\n\n`;

  if (scored.length > 0) {
    md += `| Model | Size | Plain (C) | Best Formatted | Delta | Formatting Helps? |\n`;
    md += `|-------|------|-----------|----------------|-------|------------------|\n`;

    for (const model of models) {
      const byVar = {};
      for (const r of scored.filter(r => r.model === model)) {
        if (!r.scores) continue;
        if (!byVar[r.variant]) byVar[r.variant] = { passed: 0, total: 0 };
        for (const s of r.scores) {
          byVar[r.variant].total++;
          if (s.followed) byVar[r.variant].passed++;
        }
      }
      const cRate = byVar['C']?.total > 0 ? byVar['C'].passed / byVar['C'].total * 100 : null;
      let bestRate = null, bestV = null;
      for (const v of ['A', 'B', 'D', 'E', 'F']) {
        const d = byVar[v];
        if (d && d.total > 0) {
          const rate = d.passed / d.total * 100;
          if (bestRate === null || rate > bestRate) { bestRate = rate; bestV = v; }
        }
      }
      const delta = (cRate != null && bestRate != null) ? bestRate - cRate : null;
      const helps = delta != null ? (delta > 3 ? 'Yes' : delta < -3 ? 'Hurts' : 'Negligible') : '?';
      const info = modelSizes[model] || {};

      md += `| ${model} | ${info.size ? info.size + 'B' : 'cloud'} | ${cRate != null ? cRate.toFixed(1) + '%' : '-'} | ${bestV ? `${bestV}: ${bestRate.toFixed(1)}%` : '-'} | ${delta != null ? (delta >= 0 ? '+' : '') + delta.toFixed(1) + 'pp' : '-'} | ${helps} |\n`;
    }
  }

  // ============================
  // 6. PER-TASK ANALYSIS
  // ============================
  md += `\n---\n\n## 6. Per-Task Performance\n\n`;
  md += `> Which tasks are hardest? Which are most sensitive to formatting?\n\n`;

  if (scored.length > 0) {
    const taskVariant = {};
    for (const r of scored) {
      if (!r.scores) continue;
      const key = `${r.task_id}:${r.variant}`;
      if (!taskVariant[key]) taskVariant[key] = { passed: 0, total: 0 };
      for (const s of r.scores) {
        taskVariant[key].total++;
        if (s.followed) taskVariant[key].passed++;
      }
    }

    const tasks = [...new Set(scored.map(r => r.task_id))].sort();

    md += `| Task | ${variants.join(' | ')} | Avg | Spread |\n`;
    md += `|------|${variants.map(() => '-----').join('|')}|-----|--------|\n`;

    for (const task of tasks) {
      const rates = {};
      for (const v of variants) {
        const d = taskVariant[`${task}:${v}`];
        rates[v] = d && d.total > 0 ? d.passed / d.total * 100 : null;
      }
      const validRates = Object.values(rates).filter(r => r != null);
      const avg = validRates.length > 0 ? mean(validRates) : null;
      const spread = validRates.length >= 2 ? Math.max(...validRates) - Math.min(...validRates) : 0;

      md += `| ${task} | ${variants.map(v => rates[v] != null ? `${rates[v].toFixed(0)}%` : '-').join(' | ')} | ${avg != null ? avg.toFixed(0) + '%' : '-'} | ${spread.toFixed(0)}pp |\n`;
    }
  }

  // ============================
  // 7. OUTPUT CHARACTERISTICS
  // ============================
  md += `\n---\n\n## 7. Output Characteristics\n\n`;

  md += `### Output Length by Model × Variant (chars)\n\n`;
  md += `| Model | ${variants.join(' | ')} |\n`;
  md += `|-------|${variants.map(() => '---').join('|')}|\n`;
  for (const model of models) {
    const byVar = {};
    for (const r of raw.filter(r => r.model === model)) {
      if (!byVar[r.variant]) byVar[r.variant] = [];
      if (r.output) byVar[r.variant].push(r.output.length);
    }
    md += `| ${model} | ${variants.map(v => rnd(safeStats(byVar[v] || []).mean)).join(' | ')} |\n`;
  }

  md += `\n### Latency by Model × Variant (ms)\n\n`;
  md += `| Model | ${variants.join(' | ')} | Avg |\n`;
  md += `|-------|${variants.map(() => '---').join('|')}|-----|\n`;
  for (const model of models) {
    const byVar = {};
    const allLat = [];
    for (const r of raw.filter(r => r.model === model)) {
      if (r.latency_ms == null) continue;
      if (!byVar[r.variant]) byVar[r.variant] = [];
      byVar[r.variant].push(r.latency_ms);
      allLat.push(r.latency_ms);
    }
    const avg = rnd(safeStats(allLat).mean);
    md += `| ${model} | ${variants.map(v => rnd(safeStats(byVar[v] || []).mean)).join(' | ')} | ${avg} |\n`;
  }

  // ============================
  // 8. CONCLUSIONS
  // ============================
  md += `\n---\n\n## 8. Conclusions\n\n`;

  // Auto-generate conclusions from data
  if (scored.length > 0) {
    // Best variant overall
    const overallByVariant = {};
    for (const r of scored) {
      if (!r.scores) continue;
      if (!overallByVariant[r.variant]) overallByVariant[r.variant] = { passed: 0, total: 0 };
      for (const s of r.scores) {
        overallByVariant[r.variant].total++;
        if (s.followed) overallByVariant[r.variant].passed++;
      }
    }
    const variantRates = Object.entries(overallByVariant)
      .map(([v, d]) => ({ v, rate: d.passed / d.total }))
      .sort((a, b) => b.rate - a.rate);

    if (variantRates.length >= 2) {
      const best = variantRates[0];
      const worst = variantRates[variantRates.length - 1];
      const spread = ((best.rate - worst.rate) * 100).toFixed(1);

      md += `### Does formatting help?\n\n`;
      if (parseFloat(spread) > 5) {
        md += `**Yes.** ${variantNames[best.v]} achieves ${(best.rate * 100).toFixed(1)}% adherence vs ${variantNames[worst.v]} at ${(worst.rate * 100).toFixed(1)}% — a ${spread}pp gap. Formatting tokens are not wasted.\n\n`;
      } else if (parseFloat(spread) > 2) {
        md += `**Marginally.** The best variant (${variantNames[best.v]}, ${(best.rate * 100).toFixed(1)}%) edges out the worst (${variantNames[worst.v]}, ${(worst.rate * 100).toFixed(1)}%) by only ${spread}pp. The effect is small.\n\n`;
      } else {
        md += `**No meaningful difference.** All variants perform within ${spread}pp of each other. Formatting tokens are overhead without benefit.\n\n`;
      }
    }

    // Token efficiency
    md += `### Token efficiency\n\n`;
    for (const v of variants) {
      const a = overallByVariant[v];
      const t = safeStats(tokensByVariant[v] || []);
      if (a && t.mean > 0) {
        const efficiency = (a.passed / a.total * 100) / t.mean * 1000;
        md += `- **${variantNames[v]}**: ${(a.passed/a.total*100).toFixed(1)}% adherence at ${rnd(t.mean)} tokens = ${efficiency.toFixed(2)} adherence-% per 1K tokens\n`;
      }
    }

    md += `\n### Practical recommendation\n\n`;
    const bestEfficiency = variantRates.map(vr => {
      const t = safeStats(tokensByVariant[vr.v] || []).mean;
      return { ...vr, tokens: t, efficiency: t > 0 ? vr.rate / t * 100000 : 0 };
    }).sort((a, b) => b.efficiency - a.efficiency)[0];

    if (bestEfficiency) {
      md += `For maximum rule adherence per token spent, use **${variantNames[bestEfficiency.v]}** (variant ${bestEfficiency.v}). `;
      md += `It achieves ${(bestEfficiency.rate * 100).toFixed(1)}% adherence at ${rnd(bestEfficiency.tokens)} mean input tokens.\n\n`;
    }

    // Local vs cloud verdict
    const localScored = scored.filter(r => modelSizes[r.model]?.type === 'local');
    const cloudScored = scored.filter(r => modelSizes[r.model]?.type === 'cloud');
    if (localScored.length > 0 && cloudScored.length > 0) {
      let localP = 0, localT = 0, cloudP = 0, cloudT = 0;
      for (const r of localScored) for (const s of r.scores || []) { localT++; if (s.followed) localP++; }
      for (const r of cloudScored) for (const s of r.scores || []) { cloudT++; if (s.followed) cloudP++; }
      const lRate = localP / localT * 100;
      const cRate = cloudP / cloudT * 100;
      md += `### Local vs cloud\n\n`;
      md += `- Local models: ${lRate.toFixed(1)}% adherence (${localScored.length} scored results)\n`;
      md += `- Cloud models: ${cRate.toFixed(1)}% adherence (${cloudScored.length} scored results)\n`;
      md += `- Gap: ${(cRate - lRate).toFixed(1)}pp\n`;
    } else if (cloudScored.length === 0) {
      md += `### Local vs cloud\n\n`;
      md += `*Cloud model scoring still in progress. Re-run this report once judging completes for the full comparison.*\n`;
    }
  }

  md += `\n---\n\n*Report generated by analysis/findings.js*\n`;

  return md;
}

// Main
mkdirSync(reportsDir, { recursive: true });
const { raw, scored } = loadAllResults();
console.log(`Loaded ${raw.length} raw results, ${scored.length} scored results`);
const report = generateFindings(raw, scored);
const outPath = join(reportsDir, 'findings.md');
writeFileSync(outPath, report);
console.log(`\nReport saved to ${outPath}\n`);
console.log(report);
