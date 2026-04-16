const config = {
  models: ['phi3:latest', 'mistral:latest', 'llama3.1:8b-instruct-q8_0', 'qwen3.5:latest', 'qwen3.5:27b', 'gemma4:latest', 'nemotron-cascade-2:latest', 'gpt-4.1-2025-04-14', 'gpt-5.4-2026-03-05'],
  repetitions: 10,
  temperature: 0.7,
  maxTokens: 4096,
  numCtx: 8192,
  ollama: {
    baseUrl: 'http://localhost:11434',
    endpoint: '/api/generate',
  },
  openrouter: {
    baseUrl: 'https://openrouter.ai/api',
  },
  openai: {
    baseUrl: 'https://api.openai.com',
  },
  claudeCode: {
    timeoutMs: 120000,
    concurrency: 1, // CLI calls are sequential; avoid spawning many claude processes
  },
  paths: {
    variants: './variants',
    tasks: './tasks',
    prompts: './tasks/prompts',
    fixtures: './fixtures',
    resultsRaw: './data/raw',
    resultsReports: './reports',
    rubric: './scoring/rubric.json',
    rules: './scoring/rules.json',
    taskRegistry: './tasks/task-registry.json',
  },
  variantFiles: {
    A: 'full-markdown.md',
    B: 'structure-only.md',
    C: 'plain-text.md',
    D: 'xml-delimited.md',
    E: 'structure-bold.md',
    F: 'json-structured.md',
  },
  concurrency: 4, // parallel Ollama requests per model (limited by VRAM for KV cache slots)
  retries: 3,
  retryBackoffMs: 2000,
  judgeModel: null, // null = use same model as eval; set to override
};

export default config;
