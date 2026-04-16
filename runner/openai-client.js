import config from './config.js';

export async function generate(model, systemPrompt, userPrompt) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error('OPENAI_API_KEY environment variable is required');
  }

  const url = `${config.openai.baseUrl}/v1/chat/completions`;
  const modelId = model || config.openai.model;
  const isNewApi = modelId.includes('o1') || modelId.includes('o3') || modelId.includes('o4') || modelId.startsWith('gpt-5');
  const body = {
    model: modelId,
    [isNewApi ? 'max_completion_tokens' : 'max_tokens']: config.maxTokens,
    temperature: config.temperature,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  };

  let lastError;
  for (let attempt = 1; attempt <= config.retries; attempt++) {
    try {
      const start = Date.now();
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        throw new Error(`OpenAI HTTP ${res.status}: ${await res.text()}`);
      }

      const data = await res.json();
      const latencyMs = Date.now() - start;

      const output = data.choices?.[0]?.message?.content ?? '';

      return {
        output,
        inputTokens: data.usage?.prompt_tokens ?? null,
        outputTokens: data.usage?.completion_tokens ?? null,
        latencyMs,
      };
    } catch (err) {
      lastError = err;
      if (attempt < config.retries) {
        const delay = config.retryBackoffMs * attempt;
        console.log(`  [openai] Attempt ${attempt} failed: ${err.message}. Retrying in ${delay}ms...`);
        await new Promise(r => setTimeout(r, delay));
      }
    }
  }

  throw new Error(`OpenAI failed after ${config.retries} attempts: ${lastError.message}`);
}
