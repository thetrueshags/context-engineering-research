import config from './config.js';

export async function generate(model, systemPrompt, userPrompt) {
  const url = `${config.ollama.baseUrl}${config.ollama.endpoint}`;
  const body = {
    model,
    system: systemPrompt,
    prompt: userPrompt,
    stream: false,
    options: {
      temperature: config.temperature,
      num_predict: config.maxTokens,
      num_ctx: config.numCtx,
      num_gpu: 99,
    },
  };

  let lastError;
  for (let attempt = 1; attempt <= config.retries; attempt++) {
    try {
      const start = Date.now();
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        throw new Error(`Ollama HTTP ${res.status}: ${await res.text()}`);
      }

      const data = await res.json();
      const latencyMs = Date.now() - start;

      return {
        output: data.response,
        inputTokens: data.prompt_eval_count ?? null,
        outputTokens: data.eval_count ?? null,
        latencyMs,
      };
    } catch (err) {
      lastError = err;
      if (attempt < config.retries) {
        const delay = config.retryBackoffMs * attempt;
        console.log(`  [ollama] Attempt ${attempt} failed: ${err.message}. Retrying in ${delay}ms...`);
        await new Promise(r => setTimeout(r, delay));
      }
    }
  }

  throw new Error(`Ollama failed after ${config.retries} attempts: ${lastError.message}`);
}
