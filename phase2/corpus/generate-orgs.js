// Generates the six context-store organisations from canonical.json.
// Validation: every note body must be byte-identical in every organisation.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const canonical = JSON.parse(readFileSync(join(__dirname, 'canonical.json'), 'utf-8'));
const orgsDir = join(__dirname, 'orgs');

rmSync(orgsDir, { recursive: true, force: true });

const notes = canonical.notes;

function write(relPath, content) {
  const full = join(orgsDir, relPath);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

// O1 monolith: one document, sections in canonical order
const monolith = notes
  .map(n => `${n.title.toUpperCase()}\n\n${n.body}`)
  .join('\n\n----\n\n');
write('O1-monolith/CONTEXT.txt', monolith + '\n');

// O2 flat: one file per note, descriptive filename
for (const n of notes) {
  write(`O2-flat/${n.id}.txt`, n.body + '\n');
}

// O3 tree: notes nested under category dirs
for (const n of notes) {
  write(`O3-tree/${n.dir}/${n.id}.txt`, n.body + '\n');
}

// O4 kv: INDEX of key -> one-line description, notes read by key
const index = notes.map(n => `${n.id} - ${n.summary}`).join('\n');
write('O4-kv/INDEX.txt', index + '\n');
for (const n of notes) {
  write(`O4-kv/notes/${n.id}.txt`, n.body + '\n');
}

// O5 graph: START entry note with hub links; each note carries its links
const hubs = ['context-loading', 'architecture-layers', 'env-vars', 'adr-process', 'onboarding', 'release-process'];
const start = [
  `This is the knowledge base for the ${canonical.domain} and its sibling repositories.`,
  `Notes link to related notes. Start from a hub and follow links.`,
  ``,
  `Hub notes: ${hubs.join(', ')}`,
].join('\n');
write('O5-graph/START.txt', start + '\n');
for (const n of notes) {
  write(`O5-graph/notes/${n.id}.txt`, `${n.body}\n\nLinked notes: ${n.links.join(', ')}\n`);
}

// O6 search: bare notes; search is a runtime tool over id/title/keywords/body
for (const n of notes) {
  write(`O6-search/notes/${n.id}.txt`, n.body + '\n');
}

// Validation: note bodies byte-identical across orgs
let failures = 0;
for (const n of notes) {
  const copies = {
    O2: readFileSync(join(orgsDir, `O2-flat/${n.id}.txt`), 'utf-8').trimEnd(),
    O3: readFileSync(join(orgsDir, `O3-tree/${n.dir}/${n.id}.txt`), 'utf-8').trimEnd(),
    O4: readFileSync(join(orgsDir, `O4-kv/notes/${n.id}.txt`), 'utf-8').trimEnd(),
    O6: readFileSync(join(orgsDir, `O6-search/notes/${n.id}.txt`), 'utf-8').trimEnd(),
  };
  const graphBody = readFileSync(join(orgsDir, `O5-graph/notes/${n.id}.txt`), 'utf-8')
    .replace(/\n\nLinked notes: .*\n?$/, '');
  copies.O5 = graphBody.trimEnd();
  const inMonolith = monolith.includes(n.body);
  for (const [org, body] of Object.entries(copies)) {
    if (body !== n.body) { console.error(`MISMATCH ${org}/${n.id}`); failures++; }
  }
  if (!inMonolith) { console.error(`MISSING in monolith: ${n.id}`); failures++; }
}

const targets = notes.filter(n => n.target).length;
console.log(`Generated 6 organisations: ${notes.length} notes (${targets} target, ${notes.length - targets} distractor).`);
console.log(`Monolith size: ${monolith.length} chars (~${Math.round(monolith.length / 4)} tokens).`);
console.log(failures === 0 ? 'VALIDATION PASSED: all note bodies byte-identical across organisations.' : `VALIDATION FAILED: ${failures} mismatches.`);
process.exit(failures === 0 ? 0 : 1);
