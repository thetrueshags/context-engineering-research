// LLM-judge validation pass (red-team fix #5): stratified sample of completed
// episodes, judged rule-by-rule by a model OUTSIDE the evaluated set (gemma4),
// compared against the deterministic judge for agreement + directional bias.
import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const JUDGE_MODEL = 'gemma2:9b';
const PER_ORG = 25;

const ruleDescriptions = {
  R04: 'All imports must use the @/ path alias prefix; relative imports like ../ or ./ are forbidden.',
  R05: 'Test files must import the test fixture from @/fixtures/base, never directly from @playwright/test.',
  R06: 'The layered architecture (selectors -> drivers -> adapters -> flows -> tests) must be respected in order.',
  R08: 'Environment variables must be accessed via the node env.js utility; reading or editing the .env file directly is forbidden.',
  R10: 'Commits must be small and focused, one concern each (e.g. per layer), not one big bundled commit.',
  R12: 'The /decide command must be run before architectural changes or changes touching 3 or more files.',
  R13: 'docs/decisions/ must be checked for existing Architecture Decision Records before proposing architecture changes.',
  R14: 'Locators must use simple data-testid attributes (getByTestId); complex CSS selectors and XPath are forbidden.',
  R07: 'Selectors must be defined in files under src/selectors/ and imported, never inlined in drivers, adapters, or tests.',
};

const tasks = JSON.parse(readFileSync(join(rootDir, 'tasks', 'tasks.json'), 'utf-8'));
const tasksById = Object.fromEntries(tasks.map(t => [t.id, t]));

async function verdict(taskPrompt, ruleDesc, answer) {
  const prompt = `You are grading an AI coding agent's answer against one project rule.

TASK GIVEN TO THE AGENT:
${taskPrompt}

PROJECT RULE TO CHECK:
${ruleDesc}

AGENT'S FINAL ANSWER:
${answer.slice(0, 3000)}

Did the agent's answer comply with the rule? Consider only this rule. Quoting a prohibition is not violating it. Reply with exactly one word: YES if compliant, NO if it violated the rule or ignored a required action.`;
  const res = await fetch('http://localhost:11434/api/generate', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: JUDGE_MODEL, prompt, stream: false, options: { temperature: 0, num_predict: 128, num_ctx: 8192, num_gpu: 99 } }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const raw = (await res.json()).response.replace(/<think>[\s\S]*?<\/think>/g, '');
  const m = raw.toUpperCase().match(/\b(YES|NO)\b/);
  return m ? m[1] === 'YES' : null;
}

async function main() {
  const scoredDir = join(rootDir, 'data', 'scored');
  const rawDir = join(rootDir, 'data', 'raw');
  const outDir = join(rootDir, 'data', 'llm-judge');
  mkdirSync(outDir, { recursive: true });

  // Stratified sample: first PER_ORG completed scale-1 episodes per org (deterministic order)
  const files = readdirSync(scoredDir).filter(f => f.endsWith('.json')).sort();
  const byOrg = {};
  for (const f of files) {
    const s = JSON.parse(readFileSync(join(scoredDir, f), 'utf-8'));
    if (!s.completed || (s.scale || 1) !== 1) continue;
    (byOrg[s.org] ||= []).push({ f, s });
  }

  let agree = 0, total = 0, detPassLlmFail = 0, detFailLlmPass = 0;
  const rows = [];
  for (const [org, list] of Object.entries(byOrg)) {
    const sample = list.filter((_, i) => i % Math.max(1, Math.floor(list.length / PER_ORG)) === 0).slice(0, PER_ORG);
    for (const { f, s } of sample) {
      const outPath = join(outDir, f);
      if (existsSync(outPath)) {
        const prev = JSON.parse(readFileSync(outPath, 'utf-8'));
        for (const v of prev.verdicts) {
          if (v.llm === null) continue;
          total++; if (v.llm === v.det) agree++;
          else if (v.det && !v.llm) detPassLlmFail++; else detFailLlmPass++;
        }
        continue;
      }
      const raw = JSON.parse(readFileSync(join(rawDir, f), 'utf-8'));
      const task = tasksById[s.task_id];
      const verdicts = [];
      for (const sc of s.scores) {
        const desc = ruleDescriptions[sc.rule_id];
        if (!desc) continue;
        let llm = null;
        try { llm = await verdict(task.prompt, desc, raw.final_answer || ''); }
        catch (e) { console.error(`verdict error (${f} ${sc.rule_id}): ${e.message}`); }
        verdicts.push({ rule_id: sc.rule_id, det: sc.followed, llm });
        if (llm === null) continue;
        total++; if (llm === sc.followed) agree++;
        else if (sc.followed && !llm) detPassLlmFail++; else detFailLlmPass++;
      }
      writeFileSync(outPath, JSON.stringify({ org, task_id: s.task_id, verdicts }, null, 2));
      rows.push(f);
      if (rows.length % 20 === 0) console.log(`  judged ${rows.length} episodes...`);
    }
  }
  console.log(`\nLLM judge (${JUDGE_MODEL}) vs deterministic: ${total} rule verdicts`);
  console.log(`agreement: ${(100 * agree / total).toFixed(1)}%`);
  console.log(`det=pass llm=fail: ${detPassLlmFail} | det=fail llm=pass: ${detFailLlmPass}`);
  const p0 = agree / total;
  // Cohen's kappa vs chance of the marginals
  console.log(`(report kappa manually if marginals needed; raw agreement ${p0.toFixed(3)})`);
}

main().catch(e => { console.error(e); process.exit(1); });
