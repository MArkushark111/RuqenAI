import { invoke, Channel, isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
export const native = isTauri();
export type Chat = {
  id: string;
  folder: string;
  title: string;
  updated: number;
  pinned?: boolean;
  archived?: boolean;
};
export type FileData = { name: string; image?: string; text?: string };
export type Question = { question: string; choices: string[] };
export type Task = { title: string; status: 'pending' | 'in_progress' | 'completed' };
import { structuredPatch } from 'diff';
export type Change = { op: string; path: string; before?: string | null; content: string };
export function makeDiff(change: Change) {
  const { path, op, content, before } = change;
  const patch = structuredPatch(path, path, before ?? '', content, undefined, undefined, {
    context: 3,
    timeout: 180,
  });
  const hunks = patch?.hunks ?? [];
  let added = 0,
    removed = 0;
  for (const h of hunks)
    for (const l of h.lines) {
      if (l.startsWith('+')) added++;
      if (l.startsWith('-')) removed++;
    }
  return { path, op, hunks, added, removed, unavailable: !patch };
}
export type FileDiff = ReturnType<typeof makeDiff>;
export type Step =
  { kind: 'thought' | 'text' | 'tool'; text: string; diff?: FileDiff } | { kind: 'tasks'; tasks: Task[] };
export type Delivery = { name: string; mime: string; data: string };
export type Message = {
  deliveries?: Delivery[];
  role: 'assistant' | 'user';
  text: string;
  files?: FileData[];
  model?: string;
  sentAt?: number;
  plan?: boolean;
  ms?: number;
  tokens?: number;
  error?: string;
  thought?: string;
  steps?: Step[];
  actions?: string[];
  tasks?: Task[];
};
export type Review = {
  query?: string;
  folder: string;
  op: string;
  path: string;
  before?: string;
  content?: string;
};
export type Mode = 'Chat' | 'Plan' | 'Build';
import catalog from '../providers.json';
export const providers: Record<string, typeof catalog.openai> = catalog;
export const label = (m: string) =>
  (
    ({
      'deepseek-flash': 'DeepSeek V4.1 Flash',
      'deepseek-v4-pro': 'DeepSeek V4 Pro',
      'kimi-k3.1-pro': 'Kimi K3.1 Pro',
    }) as Record<string, string>
  )[m] ?? m;
export const base = (f: string) => f.split(/[\\/]/).filter(Boolean).pop() || 'General';
export const defaults = {
  provider: 'deepseek',
  model: 'deepseek-flash',
  folders: [] as string[],
  servers: {} as Record<string, boolean>,
  order: [] as string[],
  permissions: {} as Record<string, 'ask' | 'auto' | 'full'>,
  thinking: false,
  motion: true,
  mountains: true,
  timestamps: true,
  efforts: {} as Record<string, string>,
};
export type Prefs = typeof defaults;
export function effortFor(p: Prefs) {
  const { provider, model } = p;
  const normal = ['Low', 'Medium', 'High'];
  let levels: string[] = [];
  if (provider === 'deepseek' && /^deepseek-(flash|chat|reasoner|v4)/.test(model))
    levels = ['Off', 'Low', 'High', 'Max'];
  if (provider === 'openai') {
    if (/^o[134](-|$)/.test(model)) levels = normal;
    else if (/^gpt-5[.][2-9]/.test(model)) levels = ['Off', ...normal, 'XHigh'];
    else if (/^gpt-5[.]1/.test(model)) levels = ['Off', ...normal];
    else if (/^gpt-5(-|$)/.test(model)) levels = ['Minimal', ...normal];
  }
  const key = provider + '/' + model;
  const initial = provider === 'deepseek' ? (p.thinking ? 'High' : 'Off') : 'Medium';
  const value = levels.includes(p.efforts[key]) ? p.efforts[key] : initial;
  return { key, levels, initial, value: levels.length ? value : '' };
}
export type Library = { chats: Chat[]; prefs: Partial<Prefs> };
export const library = () => invoke<Library>('library');
export const history = (id: string) => invoke<Message[]>('history', { id });
export const save = (chat: Chat, messages?: Message[]) => invoke<void>('save', { chat, messages });
export const pick = () => open({ directory: true, multiple: false, title: 'Choose a project folder' });
export const fresh = (folder = ''): Chat => ({
  id: crypto.randomUUID(),
  title: 'New chat',
  folder,
  updated: Date.now(),
});
export function age(time: number) {
  const min = Math.floor((Date.now() - time) / 60000);
  return min < 1
    ? 'now'
    : min < 60
      ? min + 'm'
      : min < 1440
        ? Math.floor(min / 60) + 'h'
        : min < 10080
          ? Math.floor(min / 1440) + 'd'
          : new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
export async function attachment(file: File): Promise<FileData> {
  if (file.size > 5 * 1024 * 1024) throw Error('Choose a file smaller than 5 MB.');
  if (/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
    const image = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    return { name: file.name, image };
  }
  if (file.size > 200000) throw Error('Text attachments must be under 200 KB.');
  const text = await file.text();
  if (text.includes('\0') || text.includes('�')) throw Error('Attach a UTF-8 text file or an image.');
  return { name: file.name, text };
}
export function asInput(message: Message) {
  const { role, text, files } = message;
  if (!files?.length) return { role, content: text };
  const content =
    text +
    files
      .filter((f) => !f.image)
      .map((f) => '\n\nAttached file ' + f.name + '\n' + f.text)
      .join('');
  const images = files
    .filter((f) => f.image)
    .map((f) => ({ type: 'image_url', image_url: { url: f.image } }));
  return { role, content: images.length ? [{ type: 'text', text: content }, ...images] : content };
}
type Delta = {
  delivery?: Delivery;
  toolRound?: boolean;
  change?: Change;
  question?: Question;
  exchange?: string;
  tasks?: Task[];
  content?: string;
  reasoning_content?: string;
  action?: string;
  review?: Review;
  tokens?: number;
};
export function stream(
  chat: Chat,
  messages: Message[],
  prefs: Prefs,
  mode: Mode,
  receive: (ev: Delta) => void,
) {
  const out = new Channel<Delta>();
  out.onmessage = receive;
  const { provider, model } = prefs;
  const effort = effortFor(prefs).value.toLowerCase();
  return invoke<void>('chat', {
    turn: {
      provider,
      model,
      thinking: !!effort && effort !== 'off',
      effort,
      mode,
      mcp: Object.keys(prefs.servers).filter((n) => prefs.servers[n]),
      permission: prefs.permissions[chat.folder] || 'ask',
      id: chat.id,
      folder: chat.folder,
      messages: messages.filter((m) => m.text || m.files?.length).map(asInput),
    },
    out,
  });
}
