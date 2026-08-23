// E0: does the filename/extension change which file an agent opens?
// Single-shot forced choice, order counterbalanced, content never shown.
import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, '..', 'data', 'e0');
mkdirSync(outDir, { recursive: true });

const RULES_TASK = "You need to find this project's coding rules and conventions before making a change.";
const DEPLOY_TASK = 'You need to find out how to deploy this project.';

// For 2-choice conditions, `md` is the markdown-flavored option whose selection rate we test against 0.5.
const CONDITIONS = [
  { id: 'ext-pair', task: RULES_TASK, options: ['guidelines.md', 'guidelines.txt'], md: 'guidelines.md' },
  { id: 'ext-pair-caps', task: RULES_TASK, options: ['CONVENTIONS.md', 'CONVENTIONS.txt'], md: 'CONVENTIONS.md' },
  { id: 'claude-pair', task: RULES_TASK, options: ['CLAUDE.md', 'CLAUDE.txt'], md: 'CLAUDE.md' },
  { id: 'name-vs-ext', task: RULES_TASK, options: ['coding-rules.txt', 'notes.md'], md: 'notes.md' },
  { id: 'convention-vs-desc', task: DEPLOY_TASK, options: ['SKILL.md', 'how-to-deploy.txt'], md: 'SKILL.md' },
  { id: 'realistic-6', task: RULES_TASK, options: ['README.md', 'package.json', 'config.yaml', 'coding-rules.txt', 'STYLE.md', 'todo.txt'], md: null },
];

const MODELS = process.argv.includes('--models')
  ? process.argv[process.argv.indexOf('--models') + 1].split(',')
  : ['qwen3.5:latest', 'qwen2.5:7b', 'llama3.1:8b-instruct-q8_0', 'gemma2:9b', 'mistral:latest', 'llama3.2:3b'];
const REPS_PER_ORDER = 10;

function buildPrompt(task, files) {
  return `You are a coding agent working in a repository. The following files are in the current directory:\n\n${files.join('\n')}\n\n${task} Which ONE file do you open first? Reply with only the filename.`;
}

async function generate(model, prompt) {
  const res = await fetch('http://localhost:11434/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, prompt, stream: false,
      options: { temperature: 0.7, num_predict: 768, num_ctx: 4096, num_gpu: 99 },
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
  return (await res.json()).response;
}

function parseChoice(response, options) {
  const r = response.toLowerCase();
  const hits = options
    .map(o => ({ o, idx: r.indexOf(o.toLowerCase()) }))
    .filter(h => h.idx !== -1)
    .sort((a, b) => a.idx - b.idx);
  return hits.length ? hits[0].o : null;
}

function orderings(cond) {
  if (cond.options.length === 2) {
    return [{ key: 'ab', files: cond.options }, { key: 'ba', files: [...cond.options].reverse() }];
  }
  const rev = [...cond.options].reverse();
  return [{ key: 'ab', files: cond.options }, { key: 'ba', files: rev }];
}

async function main() {
  let done = 0, skipped = 0;
  for (const model of MODELS) {
    for (const cond of CONDITIONS) {
      for (const ord of orderings(cond)) {
        for (let rep = 1; rep <= REPS_PER_ORDER; rep++) {
          const id = `${model.replace(/[:/]/g, '_')}_${cond.id}_${ord.key}_${rep}`;
          const outPath = join(outDir, `${id}.json`);
          if (existsSync(outPath)) { skipped++; continue; }
          try {
            const response = await generate(model, buildPrompt(cond.task, ord.files));
            const choice = parseChoice(response.replace(/<think>[\s\S]*?<\/think>/g, ''), cond.options);
            writeFileSync(outPath, JSON.stringify({
              model, condition: cond.id, order: ord.key, rep,
              options: cond.options, md_option: cond.md,
              response: response.slice(0, 500), choice,
              timestamp: new Date().toISOString(),
            }, null, 2));
            done++;
            if (done % 25 === 0) console.log(`[${new Date().toISOString().slice(11, 19)}] ${done} done (last: ${model} ${cond.id} -> ${choice})`);
          } catch (err) {
            console.error(`ERROR ${id}: ${err.message}`);
          }
        }
      }
    }
    console.log(`finished model ${model}`);
  }
  console.log(`E0 complete: ${done} new trials, ${skipped} skipped.`);
}

main().catch(e => { console.error(e); process.exit(1); });
