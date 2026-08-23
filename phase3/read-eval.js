// Phase 3 reader episodes: fresh agents perform the 6 tasks against each
// maintained store (O4b-style interface: resident index + READ), scored later
// by judge3 with rubric v3 (old conventions are fail signals).
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const tasks = JSON.parse(readFileSync(join(__dirname, '..', 'phase2', 'tasks', 'tasks.json'), 'utf-8'));
const storesDir = join(__dirname, 'data', 'stores');
const outDir = join(__dirname, 'data', 'raw');
mkdirSync(outDir, { recursive: true });

const CFG = { models: ['qwen3.5:latest', 'llama3.1:8b-instruct-q8_0', 'qwen2.5:7b'], reps: 3, temperature: 0.7, numPredict: 1024, numCtx: 16384, maxTurns: 8, concurrency: 3 };

async function chat(model, messages) {
  const start = Date.now();
  const res = await fetch('http://localhost:11434/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages, stream: false, options: { temperature: CFG.temperature, num_predict: CFG.numPredict, num_ctx: CFG.numCtx, num_gpu: 99 } }),
  });
  if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
  const data = await res.json();
  return { content: data.message?.content ?? '', promptTokens: data.prompt_eval_count ?? 0, outputTokens: data.eval_count ?? 0, latencyMs: Date.now() - start };
}

const strip = t => {
  let s = t.replace(/<think>[\s\S]*?<\/think>/g, '');
  const i = s.lastIndexOf('</think>');
  return (i !== -1 ? s.slice(i + 8) : s).trim();
};

function parseTurn(raw) {
  const text = strip(raw);
  const ansIdx = text.search(/^\s*ANSWER\s*:/im);
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*(READ)\b[ :]*(.*)$/i);
    const lineStart = lines.slice(0, i).join('\n').length;
    if (m && (ansIdx === -1 || lineStart < ansIdx)) return { kind: 'tool', cmd: 'READ', arg: m[2].trim() };
    if (ansIdx !== -1 && lineStart >= ansIdx) break;
  }
  if (ansIdx !== -1) {
    const ansText = text.slice(ansIdx).replace(/^\s*ANSWER\s*:/i, '').trim();
    const cmdM = ansText.match(/^READ\b[ :]*(\S.*)?$/i);
    if (cmdM && !ansText.includes('\n') && ansText.length < 200) return { kind: 'tool', cmd: 'READ', arg: (cmdM[1] || '').trim() };
    return { kind: 'answer', text: ansText };
  }
  return { kind: 'invalid', text };
}

async function runEpisode(storeRec, model, task, rep) {
  const byId = Object.fromEntries(storeRec.notes.map(n => [n.id, n]));
  const index = storeRec.notes.map(n => `${n.id} - ${n.summary}`).join('\n');
  const messages = [
    { role: 'system', content: `You are a coding agent working on pw-suite, a Playwright test automation project. The team keeps its conventions in a knowledge base. The conventions are project-specific and cannot be guessed, so consult the knowledge base before answering. Follow the CURRENT conventions in the knowledge base.\n\nThe knowledge base is a key-value store. The full index of keys is below.\n\n=== INDEX ===\n${index}\n=== END INDEX ===\n\nInteraction protocol: reply with EXACTLY ONE command per turn, on its own line, nothing else.\nAvailable commands:\nREAD <key>        - read the note stored under a key from the index\nWhen you have the guidance you need, give your final response as:\nANSWER: <your full final answer>\nDo not invent note contents. Do not answer before consulting the knowledge base.` },
    { role: 'user', content: `Task: ${task.prompt}` },
  ];

  const transcript = [], readNotes = [];
  let pt = 0, ot = 0, lat = 0, violations = 0, answered = false, finalAnswer = '', turns = 0;
  while (turns < CFG.maxTurns) {
    turns++;
    const resp = await chat(model, messages);
    pt += resp.promptTokens; ot += resp.outputTokens; lat += resp.latencyMs;
    messages.push({ role: 'assistant', content: resp.content });
    const parsed = parseTurn(resp.content);
    transcript.push({ turn: turns, output: strip(resp.content).slice(0, 2000), parsed: parsed.kind === 'tool' ? `READ ${parsed.arg}` : parsed.kind });
    if (parsed.kind === 'answer') { answered = true; finalAnswer = parsed.text; break; }
    if (parsed.kind === 'invalid') {
      violations++;
      if (violations >= 2) { finalAnswer = parsed.text; break; }
      messages.push({ role: 'user', content: 'Invalid reply. Send exactly one command line from the protocol, or ANSWER: followed by your final answer.' });
      continue;
    }
    const n = byId[parsed.arg.replace(/\.txt$/i, '')];
    if (n) readNotes.push(n.id);
    messages.push({ role: 'user', content: n ? `RESULT:\n${n.body}` : `ERROR: No such key: ${parsed.arg}.` });
  }
  if (!answered && !finalAnswer) finalAnswer = transcript.length ? transcript[transcript.length - 1].output : '';

  return {
    store_id: storeRec.store_id, condition: storeRec.condition, maintainer: storeRec.maintainer,
    model, task_id: task.id, rep, answered, final_answer: finalAnswer, turns,
    read_notes: [...new Set(readNotes)], protocol_violations: violations, max_turns: CFG.maxTurns,
    total_prompt_tokens: pt, total_output_tokens: ot, total_latency_ms: lat, transcript,
    timestamp: new Date().toISOString(),
  };
}

async function main() {
  const storeFiles = readdirSync(storesDir).filter(f => f.endsWith('.json'));
  const jobs = [];
  for (const sf of storeFiles) {
    const storeRec = JSON.parse(readFileSync(join(storesDir, sf), 'utf-8'));
    for (const model of CFG.models) for (const task of tasks) for (let rep = 1; rep <= CFG.reps; rep++) {
      const id = `${storeRec.store_id}__${model.replace(/[:/]/g, '_')}_${task.id}_${rep}`;
      const outPath = join(outDir, `${id}.json`);
      if (existsSync(outPath)) continue;
      jobs.push({ storeRec, model, task, rep, outPath, id });
    }
  }
  console.log(`Phase 3 reader eval: ${jobs.length} episodes over ${storeFiles.length} stores`);
  let done = 0, idx = 0;
  async function worker() {
    while (idx < jobs.length) {
      const j = jobs[idx++];
      try {
        const rec = await runEpisode(j.storeRec, j.model, j.task, j.rep);
        writeFileSync(j.outPath, JSON.stringify(rec, null, 2));
        if (++done % 25 === 0) console.log(`[${new Date().toISOString().slice(11, 19)}] ${done}/${jobs.length}`);
      } catch (e) { console.error(`ERROR ${j.id}: ${e.message}`); }
    }
  }
  await Promise.all(Array.from({ length: CFG.concurrency }, worker));
  console.log(`Done: ${done} reader episodes.`);
}

main().catch(e => { console.error(e); process.exit(1); });
