// Adds summary_topic (topic-descriptive, rule-content-free) to target notes.
// Bodies and existing summaries are untouched.
import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const path = join(__dirname, 'canonical.json');
const canonical = JSON.parse(readFileSync(path, 'utf-8'));

const topicSummaries = {
  'context-loading': 'Which context notes to load for different kinds of tasks.',
  'imports-aliases': 'How import paths are written in pw-suite.',
  'test-fixtures': 'Where test files get their test and expect functions from.',
  'architecture-layers': 'How the pw-suite codebase is layered and what imports what.',
  'selector-rules': 'Where locators live and how they are written in pw-suite.',
  'env-vars': 'How to read and change environment variables in pw-suite.',
  'code-modification': 'Expectations when editing existing code.',
  'commit-practices': 'How work is committed in pw-suite.',
  'quality-priorities': 'How to trade off competing code quality goals.',
  'adr-process': 'The process required before certain kinds of changes.',
  'adapter-style': 'Style expectations for adapter methods.',
};

// Leakage guard: no pass signal may appear in a topic summary
const passSignals = ['env.js', '/decide', 'docs/decisions', '@/fixtures/base', 'data-testid', 'getbytestid', 'selectors/', 'small', 'focused', 'separate commit'];
for (const [id, s] of Object.entries(topicSummaries)) {
  for (const sig of passSignals) {
    if (s.toLowerCase().includes(sig)) throw new Error(`LEAK: "${sig}" in topic summary for ${id}`);
  }
}

let added = 0;
for (const n of canonical.notes) {
  if (topicSummaries[n.id]) { n.summary_topic = topicSummaries[n.id]; added++; }
}
writeFileSync(path, JSON.stringify(canonical, null, 2) + '\n');
console.log(`Added summary_topic to ${added} target notes. Leakage guard passed.`);
