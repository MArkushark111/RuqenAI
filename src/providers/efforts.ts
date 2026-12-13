import type { ModelMetadata, ThinkingEffort } from '../types/index.js';

const discovered = new Map<string, ModelMetadata>();
export function rememberModels(models: ModelMetadata[]) {
  for (const m of models) discovered.set(m.providerId + '/' + m.id, m);
}
export function discoveredModel(provider: string, model: string) {
  return discovered.get(provider + '/' + model);
}

// Labels describe distinct settings that the corresponding adapter can send.
export function efforts(provider: string, model: string, maxTokens = 8192): string[] {
  const id = model.replace(/^models\//, '');
  const normal = ['Low', 'Medium', 'High'];
  const budgets = ['Off', ...normal, 'XHigh'];
  if (provider === 'ollama') {
    const m = discoveredModel(provider, model);
    if (m?.thinkingValues?.length)
      return m.thinkingValues.map((v) =>
        typeof v === 'boolean' ? (v ? 'On' : 'Off') : v[0].toUpperCase() + v.slice(1),
      );
    return m?.supportsThinking ? ['Off', 'On'] : [];
  }
  if (provider === 'deepseek' && /^deepseek-(flash|chat|reasoner|v4)/.test(id))
    return ['Off', 'Low', 'High', 'Max'];
  if (provider === 'nvidia' && id === 'nvidia/nemotron-3-super-120b-a12b') return ['Off', 'Low', 'High'];
  if (provider === 'openai' || provider === 'azure-openai') {
    if (/^o[134](-|$)/.test(id)) return normal;
    if (/^gpt-5\.[2-9]/.test(id)) return budgets;
    if (/^gpt-5\.1/.test(id)) return ['Off', ...normal];
    if (/^gpt-5(-|$)/.test(id)) return ['Minimal', ...normal];
  }
  if (provider === 'anthropic') {
    if (/^claude-(fable|mythos|opus-5|sonnet-5)/.test(id)) return normal;
    if (/^claude-(opus|sonnet)-4-[6-9]/.test(id)) return ['Off', ...normal];
    if (/^claude-(3-7-sonnet|(?:opus|sonnet|haiku)-4)(-|$)/.test(id) && maxTokens > 1024)
      return budgets.slice(0, 2 + [1025, 2049, 4097].filter((n) => maxTokens > n).length);
  }
  if (provider === 'gemini') {
    if (/^gemini-2\.5-flash/.test(id)) return budgets;
    if (/^gemini-2\.5-pro/.test(id)) return ['Minimal', ...normal, 'XHigh'];
    if (/^gemini-3-pro/.test(id)) return ['Low', 'High'];
    if (/^gemini-(3-flash|3\.[156]-flash)/.test(id)) return ['Minimal', ...normal];
    if (/^gemini-4-(neon|hydrogen)/.test(id)) return [...normal, 'XHigh'];
    if (/^gemini-[34][.-]/.test(id)) return normal;
  }
  return [];
}

export function currentEffort(cfg: {
  activeProvider: string;
  activeModel: string;
  thinkingEnabled: boolean;
  thinkingEffort: ThinkingEffort;
  ultracodeMode: boolean;
  maxTokens?: number;
}) {
  const levels = efforts(cfg.activeProvider, cfg.activeModel, cfg.maxTokens);
  const choice = cfg.ultracodeMode ? 'XHigh' : cfg.thinkingEnabled ? cfg.thinkingEffort : 'Off';
  if (levels.includes(choice)) return choice;
  if (choice === 'Off') return levels[0] ?? '';
  if (choice === 'XHigh' && levels.includes('Max')) return 'Max';
  return levels.includes('High') ? 'High' : (levels.at(-1) ?? '');
}
