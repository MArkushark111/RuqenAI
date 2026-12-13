import { ProviderCatalog as catalog } from '../src/providers/catalog.js';
import { efforts, rememberModels } from '../src/providers/efforts.js';
import { ProviderManager as providers } from '../src/providers/manager.js';
import { configManager as config } from '../src/config/settings.js';
import { normalizeEndpoint } from '../src/providers/protocols.js';
import { row, type Dialog } from './dialog.js';

type Show = (dialog: Dialog) => void;
export function connections(show: Show) {
  const available = catalog.all().filter((p) => catalog.connection(p.id) !== 'catalog');
  const popular = ['ollama', 'deepseek', 'openai', 'anthropic', 'gemini', 'openrouter', 'nvidia', 'custom'];
  const sorted = [
    ...available.filter((p) => providers.hasChatConnection(p)),
    ...popular.flatMap((id) => available.filter((p) => p.id === id)),
    ...available.sort((a, b) => a.name.localeCompare(b.name)),
  ];
  const rows = [...new Set(sorted)].map((p) => {
    const ready = providers.hasChatConnection(p);
    return row(
      p.name,
      () => provider(show, p.id),
      p.id,
      ready ? 'Configured' : popular.includes(p.id) ? 'Popular' : 'Services',
    );
  });
  rows.push(row('TinyFish', () => keyPrompt(show, 'tinyfish'), 'Web search', 'Tools'));
  show({ title: 'Connect a provider', search: true, rows });
}

function keyPrompt(show: Show, id: string, endpoint?: string) {
  const p = catalog.get(id);
  const optional = id === 'custom' || p?.requiresKey === false;
  show({
    title: (p?.name ?? 'TinyFish') + ' API key',
    secret: true,
    field: 'Paste key  ',
    body: [
      endpoint || config.get().customEndpoints[id] || p?.defaultBaseUrl,
      optional ? 'Leave blank for a local service without a key.' : 'Press Enter to save locally.',
    ]
      .filter(Boolean)
      .join('\n'),
    submit: (key) => {
      if (!key && !optional) throw new Error('Enter a key or press Esc to cancel.');
      config.saveProviderConnection(id, { apiKey: key || undefined, endpoint });
      if (p) return models(show, id);
      show({ title: 'Web search', body: 'TinyFish key saved locally.' });
    },
  });
}

export function provider(show: Show, id: string): void {
  if (id === 'tinyfish') return keyPrompt(show, id);
  const p = catalog.get(id);
  if (!p || catalog.connection(id) === 'catalog')
    return show({ title: 'Provider', body: 'This service has no chat adapter.' });
  const ready = providers.hasChatConnection(p);
  const local = id === 'ollama';
  const endpoint = () =>
    show({
      title: p.name + ' endpoint',
      field: 'Base URL',
      initial: local ? config.getOllamaHost() : config.get().customEndpoints[id] || p.defaultBaseUrl,
      body: catalog.setupHint(id),
      submit: (raw) => {
        const url = normalizeEndpoint(raw);
        if (!local) return keyPrompt(show, id, url);
        config.setEndpoint(id, url);
        return models(show, id);
      },
    });
  if (!ready && catalog.connection(id) === 'endpoint' && !config.get().customEndpoints[id]) return endpoint();
  show({
    title: p.name,
    body: catalog.setupHint(id),
    rows: [
      ...(ready
        ? [
            row('Choose model', () => models(show, id)),
            row('Check connection', async () => {
              const result = await providers.checkProvider(id);
              show({
                title: p.name,
                body: result.detail || result.status + ' · ' + result.models.length + ' models',
              });
            }),
          ]
        : []),
      ...(!local ? [row(ready ? 'Replace API key' : 'Enter API key', () => keyPrompt(show, id))] : []),
      row('Configure endpoint', endpoint),
      ...(config.getSavedApiKey(id)
        ? [
            row('Remove saved key', () =>
              show({
                title: 'Remove key for ' + p.name + '?',
                rows: [row('Cancel', () => {}), row('Remove saved key', () => config.removeApiKey(id))],
              }),
            ),
          ]
        : []),
    ],
  });
}

export async function models(show: Show, id?: string): Promise<void> {
  if (id === 'all') return connections(show);
  const cfg = config.get();
  const sources = catalog.all().filter((p) => (!id || id === p.id) && providers.hasChatConnection(p));
  if (!sources.length) return id ? provider(show, id) : connections(show);
  let cancelled = false;
  show({
    title: 'Models',
    body: 'Loading models…',
    cancel: () => {
      cancelled = true;
    },
  });
  const results = await Promise.allSettled(sources.map((p) => providers.discoverModels(p.id)));
  if (cancelled) return;
  function display() {
    const favorites = config.get().terminalFavorites ?? [];
    const rows = sources
      .flatMap((p, i) => {
        const result = results[i];
        const list = result.status === 'fulfilled' ? result.value.models : p.popularModels;
        rememberModels(list);
        const select = (model: string) => {
          if (!model) throw new Error('Enter a model ID.');
          config.update({ activeProvider: p.id, activeModel: model });
        };
        return [
          ...list
            .filter((m) => m.chatSupport !== 'unsupported')
            .map((m) => {
              const key = p.id + '/' + m.id;
              const pinned = favorites.includes(key);
              const selected = cfg.activeProvider === p.id && cfg.activeModel === m.id;
              return {
                ...row(
                  (selected ? '• ' : '') + (m.name || m.id),
                  () => select(m.id),
                  pinned ? 'Pinned' : undefined,
                  p.name,
                ),
                extra: m.id,
                level: efforts(p.id, m.id, cfg.maxTokens).join(' / ') || 'Provider default',
                rank: selected ? 0 : pinned ? 1 : 2,
                favorite: () => {
                  config.update({
                    terminalFavorites: pinned ? favorites.filter((f) => f !== key) : [...favorites, key],
                  });
                  display();
                },
              };
            }),
          {
            ...row(
              'Enter model ID',
              () => show({ title: p.name, field: 'Model or deployment', submit: select }),
              undefined,
              p.name,
            ),
            rank: 3,
          },
        ];
      })
      .sort((a, b) => {
        const active = sources.find((p) => p.id === cfg.activeProvider)?.name;
        return a.group === b.group
          ? a.rank - b.rank
          : a.group === active
            ? -1
            : b.group === active
              ? 1
              : (a.group ?? '').localeCompare(b.group ?? '');
      });
    show({
      title: 'Models',
      field: 'Search models',
      search: true,
      connect: () => connections(show),
      rows,
    });
  }
  display();
}
