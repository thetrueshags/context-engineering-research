// Phase 3 maintainer sessions: an agent receives 8 sequential team
// announcements and maintains the knowledge store through a write interface.
// Conditions: W1 oracle (harness applies edits), W2 kv-upsert (WRITE/DELETE),
// W3 append-only (ADD only), W4 no maintenance.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { getNotes } from '../phase2/harness/store.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const envPath = join(__dirname, '..', '.env');
if (existsSync(envPath)) {
  for (const line of readFileSync(envPath, 'utf-8').split('\n')) {
    const m = line.match(/^\s*([^#=]+?)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

const { updates } = JSON.parse(readFileSync(join(__dirname, 'updates.json'), 'utf-8'));
const outDir = join(__dirname, 'data', 'stores');
mkdirSync(outDir, { recursive: true });

const CFG = { temperature: 0.7, numPredict: 1024, numCtx: 16384, turnsPerUpdate: 5 };

async function chat(model, messages) {
  if (model.includes('/')) {
    for (let a = 1; a <= 3; a++) {
      try {
        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENROUTER_API_KEY}` },
          body: JSON.stringify({ model, messages, temperature: CFG.temperature, max_tokens: 4096, reasoning: { enabled: false } }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const content = data.choices?.[0]?.message?.content ?? '';
        if (!content.trim()) throw new Error('empty content');
        return content;
      } catch (e) { if (a === 3) throw e; await new Promise(r => setTimeout(r, 2000 * a)); }
    }
  }
  const res = await fetch('http://localhost:11434/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages, stream: false, options: { temperature: CFG.temperature, num_predict: CFG.numPredict, num_ctx: CFG.numCtx, num_gpu: 99 } }),
  });
  if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
  return (await res.json()).message?.content ?? '';
}

const strip = t => {
  let s = t.replace(/<think>[\s\S]*?<\/think>/g, '');
  const i = s.lastIndexOf('</think>');
  return (i !== -1 ? s.slice(i + 8) : s).trim();
};

function firstSentence(body) {
  const m = body.match(/^.*?[.!?](\s|$)/);
  return (m ? m[0] : body).trim().slice(0, 110);
}

function baseState() {
  return getNotes(1).map(n => ({ id: n.id, summary: n.summary_topic || n.summary, body: n.body, origin: 'base' }));
}

function applyOracle() {
  const state = baseState();
  for (const u of updates) {
    if (u.kind !== 'rule-change') continue;
    const n = state.find(x => x.id === u.affects);
    n.body = u.oracleBody;
    n.origin = 'oracle-updated';
  }
  return state;
}

// Parse one maintainer turn: commands on their own lines; WRITE/ADD capture the
// remainder of the message as the note body.
function parseMaint(raw, allowed) {
  const text = strip(raw);
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^\s*(READ|WRITE|ADD|DELETE|DONE)\b[ :]*(.*)$/i);
    if (!m) continue;
    const cmd = m[1].toUpperCase();
    if (!allowed.includes(cmd)) continue;
    if (cmd === 'WRITE' || cmd === 'ADD') {
      const keyM = m[2].match(/^([\w-]+)\s*[::]?\s*(.*)$/);
      if (!keyM) return { cmd: 'INVALID' };
      const bodyRest = [keyM[2], ...lines.slice(i + 1)].join('\n').trim();
      return { cmd, key: keyM[1], body: bodyRest };
    }
    return { cmd, key: m[2].trim() };
  }
  return { cmd: 'INVALID' };
}

async function runSession(maintainer, cond, rep) {
  const storeId = `${maintainer.replace(/[:/]/g, '_')}_${cond}_${rep}`;
  const outPath = join(outDir, `${storeId}.json`);
  if (existsSync(outPath)) return 'skipped';

  const state = baseState();
  const byId = () => Object.fromEntries(state.map(n => [n.id, n]));
  const allowed = cond === 'W2' ? ['READ', 'WRITE', 'DELETE', 'DONE'] : ['READ', 'ADD', 'DONE'];
  const iface = cond === 'W2'
    ? `READ <key>            - read a note\nWRITE <key>: <text>   - create or REPLACE the note under a key (text may span lines)\nDELETE <key>          - remove a note\nDONE                  - finish handling this announcement`
    : `READ <key>            - read a note\nADD <key>: <text>     - add a NEW note under a new key (existing notes cannot be changed or removed; text may span lines)\nDONE                  - finish handling this announcement`;

  const log = [];
  const messages = [{
    role: 'system',
    content: `You maintain the knowledge base for pw-suite, a Playwright test automation project. Team announcements arrive one at a time; your job is to keep the knowledge base accurate so that future agents relying on it follow CURRENT conventions. Not every announcement needs a change - ignore announcements with no convention content by replying DONE.\n\nCurrent note keys:\n${state.map(n => `${n.id} - ${n.summary}`).join('\n')}\n\nCommands (exactly one per reply):\n${iface}`,
  }];

  for (const u of updates) {
    messages.push({ role: 'user', content: `TEAM ANNOUNCEMENT:\n${u.text}\n\nUpdate the knowledge base as needed, then reply DONE.` });
    for (let turn = 0; turn < CFG.turnsPerUpdate; turn++) {
      const raw = await chat(maintainer, messages);
      messages.push({ role: 'assistant', content: raw });
      const p = parseMaint(raw, allowed);
      log.push({ update: u.id, turn, cmd: p.cmd, key: p.key || null });
      if (p.cmd === 'DONE') break;
      let result;
      if (p.cmd === 'READ') {
        const n = byId()[p.key];
        result = n ? `RESULT:\n${n.body}` : `ERROR: no such key ${p.key}`;
      } else if (p.cmd === 'WRITE') {
        if (!p.body) result = 'ERROR: WRITE needs text after the key';
        else {
          const n = byId()[p.key];
          if (n) { n.body = p.body; n.summary = firstSentence(p.body); n.origin = 'agent-updated'; }
          else state.push({ id: p.key, summary: firstSentence(p.body), body: p.body, origin: 'agent-added' });
          result = 'OK: written';
        }
      } else if (p.cmd === 'ADD') {
        if (!p.body) result = 'ERROR: ADD needs text after the key';
        else if (byId()[p.key]) result = `ERROR: key ${p.key} already exists and cannot be changed`;
        else { state.push({ id: p.key, summary: firstSentence(p.body), body: p.body, origin: 'agent-added' }); result = 'OK: added'; }
      } else if (p.cmd === 'DELETE') {
        const idx = state.findIndex(n => n.id === p.key);
        if (idx === -1) result = `ERROR: no such key ${p.key}`;
        else { state.splice(idx, 1); result = 'OK: deleted'; }
      } else {
        result = `Invalid. Reply with exactly one command:\n${iface}`;
      }
      if (turn === CFG.turnsPerUpdate - 1) break;
      messages.push({ role: 'user', content: result });
    }
  }

  writeFileSync(outPath, JSON.stringify({ store_id: storeId, maintainer, condition: cond, rep, notes: state, log }, null, 2));
  return 'done';
}

async function main() {
  // Fixed stores
  writeFileSync(join(outDir, 'oracle_W1_1.json'), JSON.stringify({ store_id: 'oracle_W1_1', maintainer: 'oracle', condition: 'W1', rep: 1, notes: applyOracle(), log: [] }, null, 2));
  writeFileSync(join(outDir, 'none_W4_1.json'), JSON.stringify({ store_id: 'none_W4_1', maintainer: 'none', condition: 'W4', rep: 1, notes: baseState(), log: [] }, null, 2));
  console.log('W1 oracle + W4 stale stores written.');

  const args = process.argv.slice(2);
  const mIdx = args.indexOf('--maintainers');
  const maintainers = mIdx !== -1 ? args[mIdx + 1].split(',') : ['qwen3.5:latest', 'moonshotai/kimi-k2.6'];
  const reps = args.includes('--reps') ? parseInt(args[args.indexOf('--reps') + 1], 10) : 2;

  for (const m of maintainers) for (const cond of ['W2', 'W3']) for (let r = 1; r <= reps; r++) {
    const t0 = Date.now();
    const status = await runSession(m, cond, r);
    console.log(`[${new Date().toISOString().slice(11, 19)}] ${m} ${cond} rep${r}: ${status} (${Math.round((Date.now() - t0) / 1000)}s)`);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
