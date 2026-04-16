import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

// Load .env from project root (no dependency needed)
const __env_dir = dirname(dirname(fileURLToPath(import.meta.url)));
const __env_path = join(__env_dir, '.env');
if (existsSync(__env_path)) {
  for (const line of readFileSync(__env_path, 'utf-8').split('\n')) {
    const match = line.match(/^\s*([^#=]+?)\s*=\s*(.*?)\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
}

import config from './config.js';
import { generate as ollamaGenerate } from './ollama-client.js';
import { generate as openrouterGenerate } from './openrouter-client.js';
import { generate as openaiGenerate } from './openai-client.js';
import { generate as claudeCodeGenerate } from './claude-code-client.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

const taskRegistry = JSON.parse(readFileSync(join(rootDir, config.paths.taskRegistry), 'utf-8'));

function loadVariant(variantKey) {
  const filename = config.variantFiles[variantKey];
  return readFileSync(join(rootDir, config.paths.variants, filename), 'utf-8');
}

function loadTaskPrompt(task) {
  return readFileSync(join(rootDir, config.paths.prompts, task.prompt), 'utf-8');
}

function loadFixtureContext() {
  const fixturesDir = join(rootDir, config.paths.fixtures);
  const files = [];

  function walk(dir, prefix) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(join(dir, entry.name), relPath);
      } else {
        const content = readFileSync(join(dir, entry.name), 'utf-8');
        files.push({ path: relPath, content });
      }
    }
  }

  walk(fixturesDir, '');

  return files.map(f => `--- ${f.path} ---\n${f.content}`).join('\n\n');
}

function buildUserPrompt(taskPrompt, fixtureContext) {
  return `${taskPrompt}

Here is the current codebase:

\`\`\`
${fixtureContext}
\`\`\``;
}

function isOpenAIModel(model) {
  return /^(gpt-|o[134]-|o[134]-)/.test(model);
}

function isClaudeCodeModel(model) {
  return model.startsWith('claude-');
}

function getGenerateFn(model) {
  // Models containing '/' are OpenRouter model IDs (e.g. 'openai/gpt-4o-mini')
  if (model.includes('/')) {
    return openrouterGenerate;
  }
  // Claude Code CLI models (claude-opus, claude-sonnet, claude-haiku)
  if (isClaudeCodeModel(model)) {
    return claudeCodeGenerate;
  }
  // Direct OpenAI API models (gpt-*, o1-*, o3-*, o4-*)
  if (isOpenAIModel(model)) {
    return openaiGenerate;
  }
  return ollamaGenerate;
}

function stripThinkingTokens(text) {
  if (!text) return { text, hadThinking: false };
  const stripped = text.replace(/<think>[\s\S]*?<\/think>/g, '');
  const hadThinking = stripped !== text;
  return { text: stripped.trim(), hadThinking };
}

function timestamp() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

async function runEval(dryRun = false) {
  const variants = Object.keys(config.variantFiles);
  const fixtureContext = loadFixtureContext();

  mkdirSync(join(rootDir, config.paths.resultsRaw), { recursive: true });

  const totalRuns = config.models.length * variants.length * taskRegistry.length * config.repetitions;
  let completed = 0;
  let skipped = 0;

  console.log(`Context Formatting Eval`);
  console.log(`======================`);
  console.log(`Models:      ${config.models.join(', ')}`);
  console.log(`Variants:    ${variants.join(', ')}`);
  console.log(`Tasks:       ${taskRegistry.length}`);
  console.log(`Repetitions: ${config.repetitions}`);
  console.log(`Total runs:  ${totalRuns}`);
  console.log(`Temperature: ${config.temperature}`);
  console.log(`Max tokens:  ${config.maxTokens}`);
  console.log('');

  if (dryRun) {
    console.log('--- DRY RUN --- (no API calls will be made)\n');
    for (const model of config.models) {
      for (const variant of variants) {
        for (const task of taskRegistry) {
          for (let rep = 1; rep <= config.repetitions; rep++) {
            console.log(`  ${model} | variant ${variant} | ${task.id} | rep ${rep}`);
          }
        }
      }
    }
    console.log(`\n${totalRuns} runs planned.`);
    return;
  }

  const concurrency = config.concurrency || 1;

  // Run a single eval and return result
  async function runSingle(generateFn, model, systemPrompt, userPrompt, task, variant, rep) {
    const runId = `${model.replace(/[:/]/g, '_')}_${variant}_${task.id}_${rep}`;
    const outPath = join(rootDir, config.paths.resultsRaw, `${runId}.json`);

    if (existsSync(outPath)) return 'skipped';

    try {
      const result = await generateFn(model, systemPrompt, userPrompt);
      const { text: visibleOutput, hadThinking } = stripThinkingTokens(result.output);

      const record = {
        model,
        variant,
        task_id: task.id,
        rep,
        output: visibleOutput,
        input_tokens: result.inputTokens,
        output_tokens: result.outputTokens,
        latency_ms: result.latencyMs,
        thinking_stripped: hadThinking,
        timestamp: new Date().toISOString(),
      };

      writeFileSync(outPath, JSON.stringify(record, null, 2));
      return { tokens: result.outputTokens, latency: result.latencyMs };
    } catch (err) {
      const errorRecord = {
        model,
        variant,
        task_id: task.id,
        rep,
        output: null,
        error: err.message,
        timestamp: new Date().toISOString(),
      };
      writeFileSync(outPath, JSON.stringify(errorRecord, null, 2));
      return { error: err.message };
    }
  }

  // Process a batch of jobs with bounded concurrency
  async function runPool(jobs, limit) {
    const results = [];
    let idx = 0;
    async function worker() {
      while (idx < jobs.length) {
        const i = idx++;
        results[i] = await jobs[i]();
      }
    }
    await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, () => worker()));
    return results;
  }

  for (const model of config.models) {
    const generateFn = getGenerateFn(model);

    for (const variant of variants) {
      const systemPrompt = loadVariant(variant);

      for (const task of taskRegistry) {
        const taskPrompt = loadTaskPrompt(task);
        const userPrompt = buildUserPrompt(taskPrompt, fixtureContext);

        // Collect reps as a batch
        const jobs = [];
        const repNums = [];
        for (let rep = 1; rep <= config.repetitions; rep++) {
          completed++;
          const runId = `${model.replace(/[:/]/g, '_')}_${variant}_${task.id}_${rep}`;
          const outPath = join(rootDir, config.paths.resultsRaw, `${runId}.json`);
          if (existsSync(outPath)) {
            skipped++;
            continue;
          }
          repNums.push(rep);
          jobs.push(() => runSingle(generateFn, model, systemPrompt, userPrompt, task, variant, rep));
        }

        if (jobs.length === 0) continue;

        console.log(`[${timestamp()}] (${completed}/${totalRuns}) ${model} | ${variant} | ${task.id} | ${jobs.length} reps (×${Math.min(concurrency, jobs.length)} parallel)`);

        const results = await runPool(jobs, concurrency);

        // Summarize batch
        const ok = results.filter(r => r && !r.error && r !== 'skipped');
        const errs = results.filter(r => r && r.error);
        if (ok.length > 0) {
          const avgLatency = Math.round(ok.reduce((s, r) => s + r.latency, 0) / ok.length);
          console.log(`  -> ${ok.length} done, avg ${avgLatency}ms${errs.length ? `, ${errs.length} errors` : ''}`);
        }
      }
    }
  }

  console.log(`\nDone. ${completed - skipped} new runs, ${skipped} skipped (already exist). Results in ${config.paths.resultsRaw}/`);
}

// CLI
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');

// --models gpt-4o-mini,claude-sonnet-4-20250514  → run only these models
const modelsIdx = args.indexOf('--models');
if (modelsIdx !== -1 && args[modelsIdx + 1]) {
  config.models = args[modelsIdx + 1].split(',');
}

runEval(dryRun).catch(err => {
  console.error(`Fatal: ${err.message}`);
  process.exit(1);
});
