import config from './config.js';

export async function generate(model, systemPrompt, userPrompt) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error('ANTHROPIC_API_KEY environment variable is required');
  }

  const url = `${config.anthropic.baseUrl}/v1/messages`;
  const body = {
    model: model || config.anthropic.model,
    max_tokens: config.maxTokens,
    temperature: config.temperature,
    system: systemPrompt,
    messages: [{ role: 'user', content: userPrompt }],
  };

  let lastError;
  for (let attempt = 1; attempt <= config.retries; attempt++) {
    try {
      const start = Date.now();
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        throw new Error(`Anthropic HTTP ${res.status}: ${await res.text()}`);
      }

      const data = await res.json();
      const latencyMs = Date.now() - start;

      const output = data.content
        .filter(b => b.type === 'text')
        .map(b => b.text)
        .join('');

      return {
        output,
        inputTokens: data.usage?.input_tokens ?? null,
        outputTokens: data.usage?.output_tokens ?? null,
        latencyMs,
      };
    } catch (err) {
      lastError = err;
      if (attempt < config.retries) {
        const delay = config.retryBackoffMs * attempt;
        console.log(`  [anthropic] Attempt ${attempt} failed: ${err.message}. Retrying in ${delay}ms...`);
        await new Promise(r => setTimeout(r, delay));
      }
    }
  }

  throw new Error(`Anthropic failed after ${config.retries} attempts: ${lastError.message}`);
}
