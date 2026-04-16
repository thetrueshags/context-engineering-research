import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { mean, std, sqrt, exp, pi as PI } from 'mathjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const reportsDir = join(rootDir, 'reports');

// --- Exact p-value computation ---

// Regularized lower incomplete gamma function via series expansion
// P(a, x) = gamma_lower(a, x) / Gamma(a)
function gammainc(a, x) {
  if (x === 0) return 0;
  if (x < 0) return 0;

  // Use series expansion: P(a,x) = e^(-x) * x^a * sum(x^n / Gamma(a+n+1))
  let sum = 0;
  let term = 1 / a;
  sum = term;
  for (let n = 1; n < 200; n++) {
    term *= x / (a + n);
    sum += term;
    if (Math.abs(term) < 1e-14 * Math.abs(sum)) break;
  }
  return sum * Math.exp(-x + a * Math.log(x) - lnGamma(a));
}

// Log-gamma function (Lanczos approximation)
function lnGamma(z) {
  const g = 7;
  const c = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - lnGamma(1 - z);
  }
  z -= 1;
  let x = c[0];
  for (let i = 1; i < g + 2; i++) {
    x += c[i] / (z + i);
  }
  const t = z + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(x);
}

// Chi-squared CDF: P(X <= x) for df degrees of freedom
// chi2 CDF = regularized lower incomplete gamma P(df/2, x/2)
function chi2Cdf(x, df) {
  if (x <= 0) return 0;
  return gammainc(df / 2, x / 2);
}

// Chi-squared p-value (upper tail): P(X >= x)
function chi2Pvalue(x, df) {
  return 1 - chi2Cdf(x, df);
}

// Student's t CDF via regularized incomplete beta function
// Using the relationship: p = 1 - I_x(df/2, 1/2) where x = df/(df + t^2)
function betainc(a, b, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;

  // Use continued fraction (Lentz's method) for I_x(a,b)
  const lnBeta = lnGamma(a) + lnGamma(b) - lnGamma(a + b);
  const front = Math.exp(a * Math.log(x) + b * Math.log(1 - x) - lnBeta) / a;

  // Modified Lentz's continued fraction
  let f = 1, c = 1, d = 1 - (a + b) * x / (a + 1);
  if (Math.abs(d) < 1e-30) d = 1e-30;
  d = 1 / d;
  f = d;

  for (let m = 1; m <= 200; m++) {
    // Even step
    let numerator = m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m));
    d = 1 + numerator * d;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = 1 + numerator / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    f *= c * d;

    // Odd step
    numerator = -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1));
    d = 1 + numerator * d;
    if (Math.abs(d) < 1e-30) d = 1e-30;
    c = 1 + numerator / c;
    if (Math.abs(c) < 1e-30) c = 1e-30;
    d = 1 / d;
    const delta = c * d;
    f *= delta;

    if (Math.abs(delta - 1) < 1e-14) break;
  }

  return front * f;
}

// Two-tailed t-test p-value
function tTestPvalue(t, df) {
  if (df <= 0) return 1;
  const x = df / (df + t * t);
  const ib = betainc(df / 2, 0.5, x);
  return ib; // two-tailed: this IS the two-tailed p-value via symmetry
}

// --- Test functions ---

// Chi-squared test for 2x2 contingency table
function chiSquared2x2(a, b, c, d) {
  const n = a + b + c + d;
  if (n === 0) return { chi2: 0, p: 1 };

  const expected = [
    [(a + b) * (a + c) / n, (a + b) * (b + d) / n],
    [(c + d) * (a + c) / n, (c + d) * (b + d) / n],
  ];

  let chi2 = 0;
  const observed = [[a, b], [c, d]];
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 2; j++) {
      if (expected[i][j] > 0) {
        chi2 += (observed[i][j] - expected[i][j]) ** 2 / expected[i][j];
      }
    }
  }

  const p = chi2Pvalue(chi2, 1);

  return { chi2: Math.round(chi2 * 10000) / 10000, p: Math.round(p * 10000) / 10000 };
}

// Cohen's d effect size
function cohensD(group1, group2) {
  if (group1.length < 2 || group2.length < 2) return 0;
  const m1 = mean(group1);
  const m2 = mean(group2);
  const s1 = std(group1);
  const s2 = std(group2);
  const pooledStd = sqrt((s1 ** 2 + s2 ** 2) / 2);
  if (pooledStd === 0) return 0;
  return Math.round(((m1 - m2) / pooledStd) * 1000) / 1000;
}

// Paired t-test (two-tailed)
function pairedTTest(diffs) {
  if (diffs.length < 2) return { t: 0, df: 0, p: 1 };
  const m = mean(diffs);
  const s = std(diffs);
  if (s === 0) return { t: Infinity, df: diffs.length - 1, p: 0 };
  const t = m / (s / sqrt(diffs.length));
  const df = diffs.length - 1;
  const p = tTestPvalue(t, df);

  return { t: Math.round(t * 10000) / 10000, df, p: Math.round(p * 10000) / 10000 };
}

// Power analysis: minimum reps per cell for given effect size and power
function requiredReps(effectSize, alpha = 0.05, power = 0.80) {
  // For a two-proportion z-test:
  // n = (z_alpha/2 + z_beta)^2 * (p1(1-p1) + p2(1-p2)) / (p1-p2)^2
  // Simplified: for small effect sizes on proportions near 0.4-0.5
  const zAlpha = 1.96; // two-tailed alpha=0.05
  const zBeta = 0.842; // power=0.80
  const p1 = 0.45; // approximate baseline adherence
  const p2 = p1 - effectSize;
  const n = ((zAlpha + zBeta) ** 2) * (p1 * (1 - p1) + p2 * (1 - p2)) / (effectSize ** 2);
  return Math.ceil(n);
}

// Wilson score confidence interval for a proportion
// Better than normal approximation near 0 or 1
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

// Holm-Bonferroni step-down correction
// More powerful than Bonferroni while still controlling FWER
function holmBonferroni(pvalues, alpha = 0.05) {
  const indexed = pvalues.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  const m = pvalues.length;
  const results = new Array(m);
  let allRejected = true;
  for (let k = 0; k < m; k++) {
    const threshold = alpha / (m - k);
    const rejected = allRejected && indexed[k].p < threshold;
    if (!rejected) allRejected = false;
    const adjustedP = Math.min(1, indexed[k].p * (m - k));
    results[indexed[k].i] = { rejected, adjustedP: Math.round(adjustedP * 10000) / 10000 };
  }
  // Enforce monotonicity: adjusted p-values must be non-decreasing in sorted order
  for (let k = 1; k < m; k++) {
    const cur = indexed[k].i;
    const prev = indexed[k - 1].i;
    if (results[cur].adjustedP < results[prev].adjustedP) {
      results[cur].adjustedP = results[prev].adjustedP;
    }
  }
  return results;
}

// Benjamini-Hochberg FDR correction
// Controls false discovery rate — less conservative than FWER methods
function benjaminiHochberg(pvalues, alpha = 0.05) {
  const indexed = pvalues.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  const m = pvalues.length;
  const results = new Array(m);
  // Compute adjusted p-values (step-up)
  for (let k = m - 1; k >= 0; k--) {
    const raw = indexed[k].p * m / (k + 1);
    const capped = k < m - 1 ? Math.min(raw, results[indexed[k + 1].i].adjustedP) : raw;
    results[indexed[k].i] = { adjustedP: Math.round(Math.min(1, capped) * 10000) / 10000 };
  }
  for (let k = 0; k < m; k++) {
    results[indexed[k].i].rejected = results[indexed[k].i].adjustedP < alpha;
  }
  return results;
}

export function compare(aggregated) {
  const variants = Object.keys(aggregated.variantStats);
  const numComparisons = variants.length * (variants.length - 1) / 2;
  const comparisons = [];

  // Confidence intervals per variant
  const variantCIs = {};
  for (const [v, stats] of Object.entries(aggregated.variantStats)) {
    variantCIs[v] = wilsonCI(stats.passed, stats.totalChecks);
  }

  // Pairwise variant comparisons
  for (let i = 0; i < variants.length; i++) {
    for (let j = i + 1; j < variants.length; j++) {
      const v1 = variants[i];
      const v2 = variants[j];
      const s1 = aggregated.variantStats[v1];
      const s2 = aggregated.variantStats[v2];

      // Chi-squared on overall adherence counts
      const chi = chiSquared2x2(
        s1.passed, s1.totalChecks - s1.passed,
        s2.passed, s2.totalChecks - s2.passed
      );

      // Per-task paired differences for t-test
      const taskDiffs = [];
      for (const [taskId, taskData] of Object.entries(aggregated.taskAdherence)) {
        const r1 = taskData[v1]?.rate ?? 0;
        const r2 = taskData[v2]?.rate ?? 0;
        taskDiffs.push(r1 - r2);
      }

      const tTest = pairedTTest(taskDiffs);
      const d = cohensD(
        Object.values(aggregated.taskAdherence).map(t => t[v1]?.rate ?? 0),
        Object.values(aggregated.taskAdherence).map(t => t[v2]?.rate ?? 0)
      );

      // Bonferroni correction
      const chi_p_bonferroni = Math.min(chi.p * numComparisons, 1);
      const t_p_bonferroni = Math.min(tTest.p * numComparisons, 1);

      comparisons.push({
        pair: `${v1} vs ${v2}`,
        v1_adherence: Math.round(s1.overallAdherence * 1000) / 10,
        v1_ci: variantCIs[v1],
        v2_adherence: Math.round(s2.overallAdherence * 1000) / 10,
        v2_ci: variantCIs[v2],
        delta: Math.round((s1.overallAdherence - s2.overallAdherence) * 1000) / 10,
        chi_squared: chi.chi2,
        chi_p: chi.p,
        chi_p_bonferroni,
        t_statistic: tTest.t,
        t_df: tTest.df,
        t_p: tTest.p,
        t_p_bonferroni,
        cohens_d: d,
        significant_uncorrected: chi.p < 0.05 || tTest.p < 0.05,
        significant_bonferroni: chi_p_bonferroni < 0.05 || t_p_bonferroni < 0.05,
      });
    }
  }

  // Apply Holm-Bonferroni and BH-FDR to chi-squared p-values
  const chiPvalues = comparisons.map(c => c.chi_p);
  const tPvalues = comparisons.map(c => c.t_p);
  const holmChi = holmBonferroni(chiPvalues);
  const holmT = holmBonferroni(tPvalues);
  const bhChi = benjaminiHochberg(chiPvalues);
  const bhT = benjaminiHochberg(tPvalues);

  for (let i = 0; i < comparisons.length; i++) {
    comparisons[i].chi_p_holm = holmChi[i].adjustedP;
    comparisons[i].t_p_holm = holmT[i].adjustedP;
    comparisons[i].chi_p_bh = bhChi[i].adjustedP;
    comparisons[i].t_p_bh = bhT[i].adjustedP;
    comparisons[i].significant_holm = holmChi[i].rejected || holmT[i].rejected;
    comparisons[i].significant_bh = bhChi[i].rejected || bhT[i].rejected;
  }

  // Per-rule comparisons with CIs
  const ruleComparisons = {};
  for (const [ruleId, ruleData] of Object.entries(aggregated.ruleAdherence)) {
    ruleComparisons[ruleId] = {};
    for (const v of variants) {
      const data = ruleData[v];
      if (data) {
        ruleComparisons[ruleId][v] = {
          rate: Math.round(data.rate * 1000) / 10,
          ci: wilsonCI(data.passed, data.total),
        };
      } else {
        ruleComparisons[ruleId][v] = null;
      }
    }
  }

  // Power analysis
  const effectSizes = [0.02, 0.03, 0.05, 0.10];
  const currentN = Object.values(aggregated.variantStats)[0]?.totalChecks ?? 0;
  const powerAnalysis = effectSizes.map(es => ({
    effectSize: `${(es * 100).toFixed(0)}pp`,
    requiredN: requiredReps(es),
    currentN,
    powered: currentN >= requiredReps(es),
  }));

  // Minimum detectable effect at current sample size
  // Invert the power formula: effectSize = (z_alpha + z_beta) * sqrt(2*p*(1-p)/n)
  const p0 = 0.45;
  const zAlpha = 1.96;
  const zBeta = 0.842;
  const mde = currentN > 0
    ? (zAlpha + zBeta) * Math.sqrt(2 * p0 * (1 - p0) / currentN)
    : null;

  return {
    pairwise: comparisons,
    byRule: ruleComparisons,
    variantCIs,
    numComparisons,
    powerAnalysis,
    minimumDetectableEffect: mde ? `${(mde * 100).toFixed(1)}pp` : 'N/A',
    currentN,
  };
}

// CLI
if (process.argv[1] && process.argv[1].endsWith('compare.js')) {
  const aggPath = join(reportsDir, 'aggregated.json');
  let aggregated;
  try {
    aggregated = JSON.parse(readFileSync(aggPath, 'utf-8'));
  } catch {
    console.log('No aggregated data found. Run `npm run aggregate` first.');
    process.exit(0);
  }

  const result = compare(aggregated);

  mkdirSync(reportsDir, { recursive: true });
  const outPath = join(reportsDir, 'comparison.json');
  writeFileSync(outPath, JSON.stringify(result, null, 2));
  console.log(`Comparison saved to ${outPath}`);

  console.log(`\nPairwise comparisons (${result.numComparisons} comparisons):`);
  for (const c of result.pairwise) {
    let sig = '';
    if (c.significant_bonferroni) sig = ' *** (Bonferroni)';
    else if (c.significant_holm) sig = ' ** (Holm)';
    else if (c.significant_bh) sig = ' * (BH-FDR)';
    else if (c.significant_uncorrected) sig = ' . (uncorrected only)';
    console.log(`  ${c.pair}: delta=${c.delta}pp, chi2 p=${c.chi_p} [Holm=${c.chi_p_holm}, BH=${c.chi_p_bh}], t p=${c.t_p} [Holm=${c.t_p_holm}, BH=${c.t_p_bh}], d=${c.cohens_d}${sig}`);
  }

  console.log('\n95% Wilson CIs per variant:');
  for (const [v, ci] of Object.entries(result.variantCIs)) {
    console.log(`  ${v}: ${(ci.point * 100).toFixed(1)}% [${(ci.lower * 100).toFixed(1)}%, ${(ci.upper * 100).toFixed(1)}%]`);
  }

  console.log(`\nMinimum detectable effect at current n=${result.currentN}: ${result.minimumDetectableEffect}`);

  console.log('\nPower analysis (alpha=0.05, power=0.80):');
  for (const pa of result.powerAnalysis) {
    const status = pa.powered ? 'POWERED' : `UNDERPOWERED (need ${pa.requiredN})`;
    console.log(`  Effect ${pa.effectSize}: need n=${pa.requiredN}, have n=${pa.currentN} -> ${status}`);
  }
}
