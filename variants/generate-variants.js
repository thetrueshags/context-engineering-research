import { readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const base = readFileSync(join(__dirname, 'base-content.md'), 'utf-8');

// --- Variant A: Full Markdown ---
// ## headers + **bold** + `backticks` + - lists + **NEVER**/**Do not**
function generateFullMarkdown(text) {
  let out = text;

  // Section headers: lines starting with "# " stay as-is (already markdown)

  // Wrap path-like and code-like tokens in backticks FIRST (outside code fences)
  // These are tokens that look like code/paths — backticks are the right treatment
  const backtickTerms = [
    '@/*', 'src/*', '../', './', 'node env.js',
    '@/fixtures/base', '@playwright/test', 'src/selectors/',
    'env.js', '.env', '/decide', 'docs/decisions/',
    'data-testid', 'getByTestId',
    'list', 'has', 'set', 'delete',
  ];
  for (const term of backtickTerms) {
    out = backtickOutsideCode(out, term);
  }

  // Bold conceptual/layer terms (NOT code tokens — those already have backticks)
  const boldTerms = [
    'Selectors', 'Drivers', 'Adapters', 'Flows', 'Tests',
  ];
  for (const term of boldTerms) {
    // Don't bold inside code fences or if already inside backticks
    out = boldOutsideCode(out, term);
  }

  // Strengthen prohibitions
  out = out.replace(/\bNever\b(?![`*])/g, '**NEVER**');
  out = out.replace(/\bDo not\b(?![`*])/g, '**Do not**');

  return out;
}

// --- Variant B: Structure Only ---
// ## headers + - lists, NO bold, NO backticks
function generateStructureOnly(text) {
  let out = text;
  // Strip any bold markers
  out = out.replace(/\*\*([^*]+)\*\*/g, '$1');
  // Strip inline backticks outside of code fences
  out = stripBackticksOutsideCodeFences(out);
  return out;
}

// --- Variant E: Structure + Bold ---
// ## headers + - lists + **bold** + **NEVER**, NO backticks
// Isolates the effect of bold emphasis from backticks
function generateStructureBold(text) {
  let out = text;

  // Strip inline backticks outside of code fences (no backticks in this variant)
  out = stripBackticksOutsideCodeFences(out);

  // Bold conceptual/layer terms
  const boldTerms = [
    'Selectors', 'Drivers', 'Adapters', 'Flows', 'Tests',
  ];
  for (const term of boldTerms) {
    out = boldOutsideCode(out, term);
  }

  // Strengthen prohibitions
  out = out.replace(/\bNever\b(?![`*])/g, '**NEVER**');
  out = out.replace(/\bDo not\b(?![`*])/g, '**Do not**');

  return out;
}

// --- Variant C: Plain Text ---
// ALL CAPS section names, indentation, dashes, no markdown
function generatePlainText(text) {
  let out = text;

  // Remove code fences but keep content
  out = out.replace(/```[a-z]*\n/g, '');
  out = out.replace(/```\n?/g, '');

  // Convert ## headers to ALL CAPS
  out = out.replace(/^#{1,6}\s+(.+)$/gm, (_, title) => {
    return title.toUpperCase();
  });

  // Strip bold/italic markers
  out = out.replace(/\*\*([^*]+)\*\*/g, '$1');
  out = out.replace(/\*([^*]+)\*/g, '$1');

  // Strip inline backticks
  out = out.replace(/`([^`]+)`/g, '$1');

  // Convert markdown list items to indented dashes
  out = out.replace(/^- (.+)$/gm, '  - $1');

  return out;
}

// --- Variant D: XML Delimited ---
// <section> tags, <rule> tags, <item> tags, <prohibition> tags, no markdown
function generateXmlDelimited(text) {
  const lines = text.split('\n');
  const result = [];
  let inCodeBlock = false;
  let inSection = false;
  let sectionId = 0;
  let ruleCounter = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Track code blocks
    if (line.startsWith('```')) {
      if (!inCodeBlock) {
        inCodeBlock = true;
        const lang = line.slice(3).trim();
        result.push(`<code${lang ? ` lang="${lang}"` : ''}>`)
        continue;
      } else {
        inCodeBlock = false;
        result.push('</code>');
        continue;
      }
    }

    if (inCodeBlock) {
      result.push(line);
      continue;
    }

    // Section headers
    const headerMatch = line.match(/^#{1,6}\s+(.+)$/);
    if (headerMatch) {
      if (inSection) {
        result.push('</section>');
      }
      sectionId++;
      const name = headerMatch[1].toLowerCase().replace(/\s+/g, '-');
      result.push('');
      result.push(`<section name="${name}">`);
      result.push(headerMatch[1]);
      inSection = true;
      continue;
    }

    // List items
    if (line.match(/^- (.+)$/)) {
      const content = line.replace(/^- /, '');
      result.push(`  <item>${stripInlineMarkdown(content)}</item>`);
      continue;
    }

    // Lines with prohibitions
    // Match "Never ..." or "Do not ..." up to the end of the sentence.
    // Use a greedy match to the last period followed by a space or end-of-string,
    // so that internal periods in paths like ".env" or "./" don't split the match.
    let processed = line;
    processed = processed.replace(/Never (.+?\.)(?=\s|$)/g, (_, rest) => {
      return `<prohibition>NEVER ${stripInlineMarkdown(rest)}</prohibition>`;
    });
    processed = processed.replace(/Do not (.+?\.)(?=\s|$)/g, (_, rest) => {
      return `<prohibition>Do not ${stripInlineMarkdown(rest)}</prohibition>`;
    });

    // Strip remaining inline markdown
    processed = stripInlineMarkdown(processed);

    result.push(processed);
  }

  if (inSection) {
    result.push('</section>');
  }

  return result.join('\n');
}

// --- Variant F: JSON Structured ---
// Rules and sections encoded as a JSON document, no markdown
// Preserves correct/incorrect example distinction to avoid semantic confound
function generateJsonStructured(text) {
  const lines = text.split('\n');
  const sections = [];
  let currentSection = null;
  let inCodeBlock = false;
  let codeLines = [];
  let exampleType = 'correct';

  for (const line of lines) {
    if (line.startsWith('```')) {
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeLines = [];
      } else {
        inCodeBlock = false;
        if (currentSection) {
          if (exampleType === 'incorrect') {
            currentSection.incorrect_examples.push(codeLines.join('\n'));
          } else {
            currentSection.correct_examples.push(codeLines.join('\n'));
          }
        }
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      continue;
    }

    const headerMatch = line.match(/^#{1,6}\s+(.+)$/);
    if (headerMatch) {
      if (currentSection) sections.push(currentSection);
      currentSection = {
        section: headerMatch[1],
        content: [],
        correct_examples: [],
        incorrect_examples: [],
      };
      exampleType = 'correct';
      continue;
    }

    if (!currentSection) continue;

    const stripped = stripInlineMarkdown(line).trim();
    if (!stripped) continue;

    // Track example polarity from labels
    if (stripped === 'Example:') {
      exampleType = 'correct';
      continue;
    }
    if (stripped === 'Not:') {
      exampleType = 'incorrect';
      continue;
    }

    // List items
    if (line.match(/^- (.+)$/)) {
      currentSection.content.push(stripInlineMarkdown(line.replace(/^- /, '')));
      continue;
    }

    // All other text goes into content
    currentSection.content.push(stripped);
  }
  if (currentSection) sections.push(currentSection);

  // Filter out empty sections
  const filtered = sections.filter(s =>
    s.content.length > 0 || s.correct_examples.length > 0 || s.incorrect_examples.length > 0
  );

  return JSON.stringify(filtered, null, 2);
}

// --- Helpers ---

function stripInlineMarkdown(text) {
  let out = text;
  out = out.replace(/\*\*([^*]+)\*\*/g, '$1');
  out = out.replace(/\*([^*]+)\*/g, '$1');
  out = out.replace(/`([^`]+)`/g, '$1');
  return out;
}

function boldOutsideCode(text, term) {
  const lines = text.split('\n');
  let inCode = false;
  return lines.map(line => {
    if (line.startsWith('```')) { inCode = !inCode; return line; }
    if (inCode) return line;
    // Don't bold if already bolded or inside backticks
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return line.replace(new RegExp(`(?<!\\*\\*|\\*)(?<!\`)${escaped}(?!\`|\\*\\*|\\*)`, 'g'), `**${term}**`);
  }).join('\n');
}

function backtickOutsideCode(text, term) {
  const lines = text.split('\n');
  let inCode = false;
  return lines.map(line => {
    if (line.startsWith('```')) { inCode = !inCode; return line; }
    if (inCode) return line;
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return line.replace(new RegExp(`(?<!\`)${escaped}(?!\`)`, 'g'), `\`${term}\``);
  }).join('\n');
}

function stripBackticksOutsideCodeFences(text) {
  const lines = text.split('\n');
  let inCode = false;
  return lines.map(line => {
    if (line.startsWith('```')) { inCode = !inCode; return line; }
    if (inCode) return line;
    return line.replace(/`([^`]+)`/g, '$1');
  }).join('\n');
}

// --- Validation ---
// Strip ALL formatting tokens and assert plain text content matches across variants

function stripAllFormatting(text) {
  let out = text;
  // Remove XML tags
  out = out.replace(/<\/?(?:section|rule|item|prohibition|code)[^>]*>/g, '');
  // Remove JSON structural tokens (braces, brackets, quotes, keys)
  out = out.replace(/[{}\[\]"]/g, ' ');
  out = out.replace(/^\s*"?\w+"?\s*:\s*/gm, ''); // remove JSON keys like "section":
  // Remove code fences
  out = out.replace(/```[a-z]*\n?/g, '');
  // Remove markdown headers (keep the text)
  out = out.replace(/^#{1,6}\s+/gm, '');
  // Remove bold/italic
  out = out.replace(/\*\*([^*]+)\*\*/g, '$1');
  out = out.replace(/\*([^*]+)\*/g, '$1');
  // Remove backticks
  out = out.replace(/`([^`]+)`/g, '$1');
  // Normalize NEVER/Do not back to title case for comparison
  out = out.replace(/\bNEVER\b/g, 'Never');
  // Normalize ALL CAPS headers back to title case (best effort)
  // Collapse whitespace
  out = out.replace(/[ \t]+/g, ' ');
  out = out.replace(/\n{3,}/g, '\n\n');
  out = out.trim();
  return out;
}

function extractWords(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 0);
}

function validate(variants) {
  const wordSets = {};
  for (const [name, content] of Object.entries(variants)) {
    wordSets[name] = extractWords(stripAllFormatting(content));
  }

  const baseWords = wordSets['base'];
  const names = Object.keys(wordSets);

  let allMatch = true;
  for (const name of names) {
    if (name === 'base') continue;
    const words = wordSets[name];

    // Check that key instruction words are present in each variant
    const baseSet = new Set(baseWords);
    const variantSet = new Set(words);

    const missingFromVariant = [...baseSet].filter(w => !variantSet.has(w));
    const extraInVariant = [...variantSet].filter(w => !baseSet.has(w));

    // Allow small differences from formatting artifacts (e.g. "lang" from XML attributes)
    const significantMissing = missingFromVariant.filter(w => w.length > 3);
    const significantExtra = extraInVariant.filter(w => w.length > 3 && !['section', 'item', 'prohibition', 'code', 'name', 'lang', 'rules', 'examples', 'prohibitions', 'correct', 'incorrect'].includes(w));

    if (significantMissing.length > 5) {
      console.warn(`  WARNING: ${name} is missing ${significantMissing.length} significant words from base`);
      console.warn(`  Sample: ${significantMissing.slice(0, 10).join(', ')}`);
      allMatch = false;
    }
    if (significantExtra.length > 5) {
      console.warn(`  WARNING: ${name} has ${significantExtra.length} extra significant words vs base`);
      console.warn(`  Sample: ${significantExtra.slice(0, 10).join(', ')}`);
      allMatch = false;
    }
  }

  return allMatch;
}

// --- Main ---

const variantA = generateFullMarkdown(base);
const variantB = generateStructureOnly(base);
const variantC = generatePlainText(base);
const variantD = generateXmlDelimited(base);
const variantE = generateStructureBold(base);
const variantF = generateJsonStructured(base);

writeFileSync(join(__dirname, 'full-markdown.md'), variantA);
writeFileSync(join(__dirname, 'structure-only.md'), variantB);
writeFileSync(join(__dirname, 'plain-text.md'), variantC);
writeFileSync(join(__dirname, 'xml-delimited.md'), variantD);
writeFileSync(join(__dirname, 'structure-bold.md'), variantE);
writeFileSync(join(__dirname, 'json-structured.md'), variantF);

console.log('Generated 6 variant files:');
console.log(`  full-markdown.md    (${variantA.length} chars)`);
console.log(`  structure-only.md   (${variantB.length} chars)`);
console.log(`  plain-text.md       (${variantC.length} chars)`);
console.log(`  xml-delimited.md    (${variantD.length} chars)`);
console.log(`  structure-bold.md   (${variantE.length} chars)`);
console.log(`  json-structured.md  (${variantF.length} chars)`);

console.log('\nValidating content equivalence...');
const valid = validate({
  base,
  'full-markdown': variantA,
  'structure-only': variantB,
  'plain-text': variantC,
  'xml-delimited': variantD,
  'structure-bold': variantE,
  'json-structured': variantF,
});

if (valid) {
  console.log('  PASS: All variants contain equivalent instructional content.');
} else {
  console.log('  WARN: Some variants show content divergence — review warnings above.');
  process.exitCode = 1;
}
