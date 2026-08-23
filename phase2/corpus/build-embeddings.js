// Precompute embeddings for all notes (id + title + summary + body) with a
// local embedding model, cached to corpus/embeddings.json for the O9 store.
import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { getNotes } from '../harness/store.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MODEL = 'nomic-embed-text';

async function embed(texts) {
  const res = await fetch('http://localhost:11434/api/embed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, input: texts }),
  });
  if (!res.ok) throw new Error(`embed HTTP ${res.status}: ${await res.text()}`);
  return (await res.json()).embeddings;
}

const notes = getNotes(4); // embed the full pool; stores filter by scale at runtime
const texts = notes.map(n => `${n.title}. ${n.summary} ${n.body}`);
const embeddings = await embed(texts);
const out = Object.fromEntries(notes.map((n, i) => [n.id, embeddings[i]]));
writeFileSync(join(__dirname, 'embeddings.json'), JSON.stringify({ model: MODEL, dims: embeddings[0].length, vectors: out }));
console.log(`Embedded ${notes.length} notes (${embeddings[0].length} dims) -> corpus/embeddings.json`);
