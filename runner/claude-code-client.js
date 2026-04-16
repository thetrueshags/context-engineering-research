import { execFile } from 'child_process';
import config from './config.js';

// Model name mapping: short alias → full model ID for claude CLI
const MODEL_MAP = {
  'claude-opus': 'opus',
  'claude-sonnet': 'sonnet',
  'claude-haiku': 'haiku',
};

function resolveModel(model) {
  return MODEL_MAP[model] || model;
}

export async function generate(model, systemPrompt, userPrompt) {
  const cliModel = resolveModel(model);

  return new Promise((resolve, reject) => {
    const args = [
      '-p',
      '--output-format', 'json',
      '--no-session-persistence',
      '--model', cliModel,
      '--system-prompt', systemPrompt,
      '--disallowedTools', 'Bash,Read,Write,Edit,Glob,Grep,Agent,WebFetch,WebSearch,NotebookEdit',
    ];

    const start = Date.now();
    const child = execFile('claude', args, {
      maxBuffer: 10 * 1024 * 1024, // 10MB
      timeout: config.claudeCode?.timeoutMs || 120000,
    }, (err, stdout, stderr) => {
      const latencyMs = Date.now() - start;

      if (err && !stdout) {
        reject(new Error(`claude CLI failed: ${err.message}${stderr ? ` — ${stderr}` : ''}`));
        return;
      }

      try {
        const data = JSON.parse(stdout);

        if (data.is_error) {
          reject(new Error(`claude CLI error: ${data.result}`));
          return;
        }

        resolve({
          output: (data.result || '').trim(),
          inputTokens: data.usage?.input_tokens ?? null,
          outputTokens: data.usage?.output_tokens ?? null,
          latencyMs,
        });
      } catch (parseErr) {
        reject(new Error(`Failed to parse claude CLI output: ${parseErr.message}`));
      }
    });

    // Send user prompt via stdin
    child.stdin.write(userPrompt);
    child.stdin.end();
  });
}
