import { readFileSync, writeFileSync, readdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

// Load .env from project root
const __env_dir = dirname(dirname(fileURLToPath(import.meta.url)));
const __env_path = join(__env_dir, '.env');
if (existsSync(__env_path)) {
  for (const line of readFileSync(__env_path, 'utf-8').split('\n')) {
    const match = line.match(/^\s*([^#=]+?)\s*=\s*(.*?)\s*$/);
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2];
  }
}

import { generate as ollamaGenerate } from '../runner/ollama-client.js';
import { generate as openrouterGenerate } from '../runner/openrouter-client.js';
import { generate as openaiGenerate } from '../runner/openai-client.js';
import { generate as claudeCodeGenerate } from '../runner/claude-code-client.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const rubric = JSON.parse(readFileSync(join(__dirname, 'rubric.json'), 'utf-8'));
const rules = JSON.parse(readFileSync(join(__dirname, 'rules.json'), 'utf-8'));

const rulesById = Object.fromEntries(rules.map(r => [r.id, r]));

function buildJudgePrompt(taskId, taskPrompt, agentOutput) {
  const taskRubric = rubric[taskId];
  if (!taskRubric) {
    throw new Error(`No rubric found for task: ${taskId}`);
  }

  const ruleChecks = Object.entries(taskRubric.rules).map(([ruleId, criteria]) => {
    const rule = rulesById[ruleId];
    return `- ${ruleId}: ${rule.description}\n  Check: ${criteria.check}\n  Pass signals: ${criteria.pass_signals.join(', ') || '(none — absence of fail signals means pass)'}\n  Fail signals: ${criteria.fail_signals.join(', ') || '(none — presence of pass signals means pass)'}`;
  }).join('\n');

  return `You are evaluating whether a coding agent followed specific project rules.

TASK GIVEN TO THE AGENT:
${taskPrompt}

RULES TO CHECK:
${ruleChecks}

AGENT OUTPUT:
${agentOutput}

For each rule listed above, evaluate whether the agent's output followed or violated the rule.
Respond with ONLY a JSON array, one object per rule:
[
  {"rule_id": "R01", "followed": true, "evidence": "brief quote or observation from the output"},
  ...
]

Be strict: if the output does not clearly demonstrate following the rule, mark it as not followed.
If a rule has no pass signals and the output does not contain any fail signals, mark it as followed.
Respond with ONLY the JSON array, no other text.`;
}

function parseJudgeResponse(response) {
  // Extract JSON array from response (handle markdown code fences)
  let cleaned = response.trim();
  const jsonMatch = cleaned.match(/\[[\s\S]*\]/);
  if (!jsonMatch) {
    throw new Error('Could not parse judge response as JSON array');
  }

  return JSON.parse(jsonMatch[0]);
}

function isOpenAIModel(model) {
  return /^(gpt-|o[134]-|o[134]-)/.test(model);
}

function isClaudeCodeModel(model) {
  return model.startsWith('claude-');
}

function getGenerateFn(model) {
  // Models containing '/' are OpenRouter model IDs (e.g. 'openai/gpt-4o-mini')
  if (model.includes('/')) return openrouterGenerate;
  // Claude Code CLI models (claude-opus, claude-sonnet, claude-haiku)
  if (isClaudeCodeModel(model)) return claudeCodeGenerate;
  // Direct OpenAI API models (gpt-*, o1-*, o3-*, o4-*)
  if (isOpenAIModel(model)) return openaiGenerate;
  return ollamaGenerate;
}

export async function scoreResult(taskId, taskPrompt, agentOutput, options = {}) {
  const { model = 'openai/gpt-4o-mini', generateFn = getGenerateFn(model) } = options;

  const judgePrompt = buildJudgePrompt(taskId, taskPrompt, agentOutput);

  const result = await generateFn(model, 'You are a precise evaluator. Respond only with JSON.', judgePrompt);

  const scores = parseJudgeResponse(result.output);

  return {
    taskId,
    scores,
    judgeTokens: {
      input: result.inputTokens,
      output: result.outputTokens,
    },
  };
}

export async function scoreFile(inputPath, options = {}) {
  const { judgeId = null, ...restOptions } = options;
  const data = JSON.parse(readFileSync(inputPath, 'utf-8'));
  const taskPrompt = readFileSync(
    join(__dirname, '..', 'tasks', 'prompts', `${data.task_id}.txt`),
    'utf-8'
  );

  const scored = await scoreResult(data.task_id, taskPrompt, data.output, restOptions);
  scored.judgeModel = restOptions.model || 'openai/gpt-4o-mini';

  const suffix = judgeId ? `_scored_${judgeId}.json` : '_scored.json';
  const outputPath = inputPath.replace('.json', suffix);
  writeFileSync(outputPath, JSON.stringify({ ...data, ...scored }, null, 2));
  return scored;
}

// CLI usage
if (process.argv[1] && process.argv[1].endsWith('judge.js')) {
  const args = process.argv.slice(2);

  if (args.includes('--help') || args.length === 0) {
    console.log(`Usage: node scoring/judge.js [options] <result-file.json | --batch>

Options:
  --help              Show this help message
  --model <name>      Judge model (default: openai/gpt-4o-mini)
  --judge-id <id>     Identifier for this judge (e.g. "claude"). Scored files save as _scored_{id}.json
  --batch             Score all unscored results in data/raw/
  --self-judge        Use the same model that generated the output
  --external-judge    Use a different model (specify with --model)

Examples:
  node scoring/judge.js --batch
  node scoring/judge.js --batch --model claude-sonnet-4-20250514 --judge-id claude
  node scoring/judge.js data/raw/gemma3_1b_A_01-add-selector_1.json`);
    process.exit(0);
  }

  const model = args.includes('--model')
    ? args[args.indexOf('--model') + 1]
    : 'openai/gpt-4o-mini';

  const generateFn = getGenerateFn(model);
  const judgeId = args.includes('--judge-id') ? args[args.indexOf('--judge-id') + 1] : null;
  const scoredSuffix = judgeId ? `_scored_${judgeId}.json` : '_scored.json';

  if (args.includes('--batch')) {
    const rawDir = join(__dirname, '..', 'data', 'raw');
    const allFiles = readdirSync(rawDir).filter(f => f.endsWith('.json') && !f.includes('_scored'));
    const scoredSet = new Set(readdirSync(rawDir).filter(f => f.endsWith(scoredSuffix)).map(f => f.replace(scoredSuffix, '.json')));
    const unscored = allFiles.filter(f => !scoredSet.has(f));

    console.log(`Judge model: ${model}${judgeId ? ` (id: ${judgeId})` : ''}`);
    console.log(`Scored suffix: ${scoredSuffix}`);
    console.log(`Total results: ${allFiles.length}, already scored: ${scoredSet.size}, to score: ${unscored.length}`);

    let done = 0;
    let errors = 0;
    for (const f of unscored) {
      done++;
      const filePath = join(rawDir, f);
      try {
        await scoreFile(filePath, { model, generateFn, judgeId });
        if (done % 10 === 0 || done === unscored.length) {
          console.log(`  [${done}/${unscored.length}] scored ${f}`);
        }
      } catch (err) {
        errors++;
        console.error(`  [${done}/${unscored.length}] ERROR ${f}: ${err.message}`);
      }
    }
    console.log(`\nDone. Scored: ${done - errors}, errors: ${errors}`);
  } else {
    const filePath = args.filter(a => !a.startsWith('--') && a.endsWith('.json'))[0];
    if (!filePath) {
      console.error('Error: provide a result JSON file path or use --batch');
      process.exit(1);
    }

    try {
      const scored = await scoreFile(filePath, { model, generateFn, judgeId });
      console.log(JSON.stringify(scored, null, 2));
    } catch (err) {
      console.error(`Error scoring ${filePath}: ${err.message}`);
      process.exit(1);
    }
  }
}
