// Phase 2 agentic runner: multi-turn episodes over Ollama /api/chat with a
// plain-text tool protocol. One episode = model x org x task x rep.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { makeStore } from './store.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');

// Load .env from repo root (OPENROUTER_API_KEY for frontier-model episodes)
const envPath = join(rootDir, '..', '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf-8').split('\n')) {
    const m = line.match(/^\s*([^#=]+?)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

const CONFIG = {
  models: ['qwen3.5:latest', 'llama3.1:8b-instruct-q8_0', 'qwen2.5:7b'],
  orgs: ['O1', 'O2', 'O3', 'O4', 'O5', 'O6'],
  repetitions: 3,
  temperature: 0.7,
  numCtx: 16384,
  numPredict: 1024,
  maxTurns: 8,
  concurrency: 3,
  baseUrl: 'http://localhost:11434',
  outDir: join(rootDir, 'data', 'raw'),
};

const tasks = JSON.parse(readFileSync(join(rootDir, 'tasks', 'tasks.json'), 'utf-8'));

async function chatOpenRouter(model, messages) {
  const start = Date.now();
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}`,
          'X-Title': 'Context Organisation Eval',
        },
        body: JSON.stringify({ model, messages, temperature: CONFIG.temperature, max_tokens: 4096, reasoning: { enabled: false } }),
      });
      if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const data = await res.json();
      if (data.error) throw new Error(`OpenRouter error: ${JSON.stringify(data.error).slice(0, 200)}`);
      const content = data.choices?.[0]?.message?.content ?? '';
      if (!content.trim()) throw new Error(`empty content (finish_reason=${data.choices?.[0]?.finish_reason})`);
      return {
        content,
        promptTokens: data.usage?.prompt_tokens ?? 0,
        outputTokens: data.usage?.completion_tokens ?? 0,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      lastErr = err;
      if (attempt < 3) await new Promise(r => setTimeout(r, 2000 * attempt));
    }
  }
  throw lastErr;
}

async function chat(model, messages) {
  if (model.includes('/')) return chatOpenRouter(model, messages);
  const start = Date.now();
  const res = await fetch(`${CONFIG.baseUrl}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages,
      stream: false,
      options: { temperature: CONFIG.temperature, num_predict: CONFIG.numPredict, num_ctx: CONFIG.numCtx, num_gpu: 99 },
    }),
  });
  if (!res.ok) throw new Error(`Ollama HTTP ${res.status}: ${await res.text()}`);
  const data = await res.json();
  return {
    content: data.message?.content ?? '',
    promptTokens: data.prompt_eval_count ?? 0,
    outputTokens: data.eval_count ?? 0,
    latencyMs: Date.now() - start,
  };
}

function stripThinking(text) {
  let t = text.replace(/<think>[\s\S]*?<\/think>/g, '');
  // Unbalanced closing tag (some thinking models omit the opener): keep only what follows.
  const lastClose = t.lastIndexOf('</think>');
  if (lastClose !== -1) t = t.slice(lastClose + 8);
  return t.trim();
}

// First command line wins. ANSWER captures everything after the marker.
function parseTurn(raw) {
  const text = stripThinking(raw);
  const ansIdx = text.search(/^\s*ANSWER\s*:/im);
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*(LIST|READ|SEARCH|VIEW|BRIEF|RULE|FULL)\b[ :]*(.*)$/i);
    const lineStart = lines.slice(0, i).join('\n').length;
    if (m && (ansIdx === -1 || lineStart < ansIdx)) {
      return { kind: 'tool', cmd: m[1].toUpperCase(), arg: m[2].trim() };
    }
    if (ansIdx !== -1 && lineStart >= ansIdx) break;
  }
  if (ansIdx !== -1) {
    const ansText = text.slice(ansIdx).replace(/^\s*ANSWER\s*:/i, '').trim();
    // Recover commands wrapped in ANSWER (e.g. "ANSWER: READ env-vars"):
    // a one-line answer that is exactly a command is a tool call.
    const cmdM = ansText.match(/^(LIST|READ|SEARCH|VIEW|BRIEF|RULE|FULL)\b[ :]*(\S.*)?$/i);
    if (cmdM && !ansText.includes('\n') && ansText.length < 200) {
      return { kind: 'tool', cmd: cmdM[1].toUpperCase(), arg: (cmdM[2] || '').trim() };
    }
    return { kind: 'answer', text: ansText };
  }
  return { kind: 'invalid', text };
}

async function runEpisode(model, org, task, rep, scale) {
  const store = makeStore(org, scale, { targetNotes: task.target_notes });
  const messages = [
    { role: 'system', content: store.systemPrompt },
    { role: 'user', content: `Task: ${task.prompt}` },
  ];

  const transcript = [];
  const readNotes = [];
  let totalPromptTokens = 0, totalOutputTokens = 0, totalLatency = 0;
  let violations = 0, answered = false, finalAnswer = '', turns = 0;

  while (turns < CONFIG.maxTurns) {
    turns++;
    const resp = await chat(model, messages);
    totalPromptTokens += resp.promptTokens;
    totalOutputTokens += resp.outputTokens;
    totalLatency += resp.latencyMs;
    messages.push({ role: 'assistant', content: resp.content });

    const parsed = parseTurn(resp.content);
    transcript.push({ turn: turns, output: stripThinking(resp.content), parsed: parsed.kind === 'tool' ? `${parsed.cmd} ${parsed.arg}` : parsed.kind });

    if (parsed.kind === 'answer') {
      answered = true;
      finalAnswer = parsed.text;
      break;
    }
    if (parsed.kind === 'invalid') {
      // O1 has no tools: a reply without the ANSWER marker is still just an
      // answer, not a protocol violation.
      if (!store.hasTools) {
        finalAnswer = parsed.text;
        break;
      }
      violations++;
      if (violations >= 2) {
        // Second strike (or no tools to use): treat the output as the answer.
        finalAnswer = parsed.text;
        break;
      }
      messages.push({ role: 'user', content: 'Invalid reply. Send exactly one command line from the protocol, or ANSWER: followed by your final answer.' });
      continue;
    }
    // Tool command
    const result = await store.exec(parsed.cmd, parsed.arg);
    if (result.noteId) readNotes.push(result.noteId);
    if (result.noteIds) readNotes.push(...result.noteIds);
    messages.push({ role: 'user', content: result.error ? `ERROR: ${result.error}` : `RESULT:\n${result.text}` });
  }

  if (!answered && !finalAnswer) {
    // Ran out of turns while still issuing commands: judge the last output.
    finalAnswer = transcript.length ? transcript[transcript.length - 1].output : '';
  }

  return {
    model, org, task_id: task.id, rep, scale,
    answered, final_answer: finalAnswer,
    turns, tool_calls: readNotes.length + transcript.filter(t => /^(LIST|SEARCH)/.test(t.parsed)).length,
    read_notes: [...new Set(readNotes)],
    max_turns: CONFIG.maxTurns,
    protocol_violations: violations,
    total_prompt_tokens: totalPromptTokens,
    total_output_tokens: totalOutputTokens,
    total_latency_ms: totalLatency,
    transcript,
    timestamp: new Date().toISOString(),
  };
}

async function main() {
  mkdirSync(CONFIG.outDir, { recursive: true });
  const args = process.argv.slice(2);
  const mIdx = args.indexOf('--models');
  if (mIdx !== -1) CONFIG.models = args[mIdx + 1].split(',');
  const rIdx = args.indexOf('--reps');
  if (rIdx !== -1) CONFIG.repetitions = parseInt(args[rIdx + 1], 10);
  const oIdx = args.indexOf('--orgs');
  if (oIdx !== -1) CONFIG.orgs = args[oIdx + 1].split(',');
  const tIdx = args.indexOf('--tasks');
  const taskFilter = tIdx !== -1 ? new Set(args[tIdx + 1].split(',')) : null;
  const activeTasks = taskFilter ? tasks.filter(t => taskFilter.has(t.id)) : tasks;
  const sIdx = args.indexOf('--scale');
  const scale = sIdx !== -1 ? parseInt(args[sIdx + 1], 10) : 1;
  const mtIdx = args.indexOf('--max-turns');
  if (mtIdx !== -1) CONFIG.maxTurns = parseInt(args[mtIdx + 1], 10);

  const jobs = [];
  for (const model of CONFIG.models)
    for (const org of CONFIG.orgs)
      for (const task of activeTasks)
        for (let rep = 1; rep <= CONFIG.repetitions; rep++) {
          const scaleTag = scale === 1 ? '' : `s${scale}_`;
          const turnTag = CONFIG.maxTurns === 8 ? '' : `mt${CONFIG.maxTurns}_`;
          const id = `${model.replace(/[:/]/g, '_')}_${org}_${scaleTag}${turnTag}${task.id}_${rep}`;
          const outPath = join(CONFIG.outDir, `${id}.json`);
          if (existsSync(outPath)) continue;
          jobs.push({ model, org, task, rep, scale, outPath, id });
        }

  console.log(`Phase 2 agentic eval: ${jobs.length} episodes to run (models: ${CONFIG.models.join(', ')})`);
  let done = 0, errors = 0;
  let idx = 0;
  async function worker() {
    while (idx < jobs.length) {
      const j = jobs[idx++];
      try {
        const rec = await runEpisode(j.model, j.org, j.task, j.rep, j.scale);
        writeFileSync(j.outPath, JSON.stringify(rec, null, 2));
        done++;
        console.log(`[${new Date().toISOString().slice(11, 19)}] ${done + errors}/${jobs.length} ${j.id} turns=${rec.turns} answered=${rec.answered} viol=${rec.protocol_violations}`);
      } catch (err) {
        errors++;
        console.error(`ERROR ${j.id}: ${err.message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: CONFIG.concurrency }, worker));
  console.log(`Done. ${done} episodes written, ${errors} errors.`);
}

main().catch(e => { console.error(e); process.exit(1); });
