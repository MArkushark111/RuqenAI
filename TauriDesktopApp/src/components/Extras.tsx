import { useState, type RefObject } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { ChevronDown, Download, FileText, ListChecks, Trash2, Pencil, Plus } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import type { Message, Task, Delivery, Prefs } from '@/lib/chat';

export function Todos({ tasks }: { tasks?: Task[] }) {
  if (!tasks?.length) return null;
  const counts = (s: string) => tasks.filter((t) => t.status === s).length;
  return (
    <details className="todo-bar">
      <summary>
        <ListChecks />
        To-dos{' '}
        <small>
          {counts('in_progress')} in progress · {counts('pending')} pending · {counts('completed')} done
        </small>
        <ChevronDown className="ml-auto" />
      </summary>
      {tasks.map((t, i) => (
        <p key={i} className={t.status}>
          {t.status === 'completed' ? '✓' : t.status === 'in_progress' ? '◉' : '•'} {t.title}
        </p>
      ))}
    </details>
  );
}
export function JumpRail({
  messages,
  feed,
  motion,
}: {
  messages: Message[];
  feed: RefObject<HTMLDivElement | null>;
  motion: boolean;
}) {
  const prompts = messages.map((m, i) => ({ m, i })).filter(({ m }) => m.role === 'user');
  if (prompts.length < 2) return null;
  return (
    <nav className="jump-rail" aria-label="Recent messages">
      {prompts.slice(-32).map(({ m, i }, n) => {
        const title = m.text || m.files?.[0]?.name || 'Attachment';
        return (
          <button
            key={i}
            aria-label={'Jump to ' + title.slice(0, 65)}
            onClick={() => {
              const el = feed.current;
              const row = el?.querySelectorAll('article.user')[n + Math.max(0, prompts.length - 32)];
              if (el && row)
                el.scrollTo({
                  top: el.scrollTop + row.getBoundingClientRect().top - el.getBoundingClientRect().top - 18,
                  behavior:
                    motion && !matchMedia('(prefers-reduced-motion: reduce)').matches
                      ? 'smooth'
                      : 'instant',
                });
            }}
          >
            <i />
            <span>
              <strong>{title.slice(0, 120)}</strong>
              {messages[i + 1]?.text.slice(0, 145)}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
export function Deliveries({ items }: { items?: Delivery[] }) {
  const [preview, set] = useState('');
  if (!items?.length) return null;
  return (
    <div className="deliveries">
      {items.map((f, i) => {
        const image = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(f.mime);
        const url = 'data:' + (image ? f.mime : 'application/octet-stream') + ';base64,' + f.data;
        return (
          <div key={i}>
            {image ? (
              <button onClick={() => set(url)}>
                <img alt={f.name} src={url} />
              </button>
            ) : (
              <FileText />
            )}
            <a href={url} download={f.name}>
              <span className="truncate">{f.name}</span>
              <Download />
            </a>
          </div>
        );
      })}
      {preview && (
        <button className="lightbox" onClick={() => set('')} aria-label="Close preview">
          <img src={preview} />
        </button>
      )}
    </div>
  );
}
const empty = {
  name: '',
  kind: 'stdio',
  address: '',
  args: [] as string[],
  vars: {} as Record<string, string>,
  cwd: '',
};
export function Servers({ prefs, configure }: { prefs: Prefs; configure: (p: Partial<Prefs>) => void }) {
  const [form, set] = useState(empty),
    [editing, edit] = useState(false),
    [pairs, change] = useState<string[][]>([]),
    [note, report] = useState('');
  function reset() {
    set(empty);
    change([]);
    edit(false);
    report('');
  }
  async function action(name: string, what: string) {
    try {
      report('');
      if (what === 'edit') {
        const data = await invoke<typeof empty>('mcp_get', { name });
        set(data);
        change(Object.entries(data.vars));
        edit(true);
        return;
      }
      if (what === 'test') {
        report('Connecting…');
        const r = await invoke<{ tools: { name: string }[] }>('mcp_test', { name });
        report(name + ' · ' + r.tools.length + ' tools · ' + r.tools.map((t) => t.name).join(', '));
        return;
      }
      if (what === 'save' && !editing && Object.hasOwn(prefs.servers, name))
        throw Error('Choose a unique server name.');
      const server =
        what === 'remove'
          ? null
          : {
              ...form,
              name,
              address: form.address.trim(),
              vars: Object.fromEntries(pairs.filter(([k]) => k.trim())),
            };
      await invoke('mcp_save', { name, server });
      const servers = { ...prefs.servers };
      if (server) servers[name] = true;
      else delete servers[name];
      configure({ servers });
      reset();
    } catch (e) {
      report(String(e));
    }
  }
  return (
    <>
      <h3>MCP servers</h3>
      <p>
        Only add trusted servers. Test starts the server and lists its tools. Build asks before connecting.
      </p>
      {Object.entries(prefs.servers).map(([name, on]) => (
        <div key={name} className="server-row">
          <input
            type="checkbox"
            checked={on}
            aria-label={'Enable ' + name}
            onChange={() => configure({ servers: { ...prefs.servers, [name]: !on } })}
          />
          <b className="truncate grow">{name}</b>
          <button onClick={() => action(name, 'test')}>Test</button>
          <button title="Edit server" onClick={() => action(name, 'edit')}>
            <Pencil />
          </button>
          <button title="Remove server" onClick={() => action(name, 'remove')}>
            <Trash2 />
          </button>
        </div>
      ))}
      {note && <small role="status">{note}</small>}
      <h3>{editing ? 'Edit server' : 'Add a server'}</h3>
      <Input
        placeholder="Server name"
        value={form.name}
        disabled={editing}
        onChange={(e) => set({ ...form, name: e.target.value })}
      />
      <div className="server-row">
        {['stdio', 'http'].map((k) => (
          <Button
            key={k}
            variant={form.kind === k ? 'default' : 'secondary'}
            onClick={() => {
              set({ ...empty, name: form.name, kind: k });
              change([]);
            }}
          >
            {k === 'http' ? 'Streamable HTTP' : 'STDIO'}
          </Button>
        ))}
      </div>
      <Input
        placeholder={form.kind === 'http' ? 'https://example.com/mcp' : 'Executable or full path'}
        value={form.address}
        onChange={(e) => set({ ...form, address: e.target.value })}
      />
      {form.kind === 'stdio' && (
        <>
          {form.args.map((v, i) => (
            <div className="server-row" key={i}>
              <Input
                placeholder="Argument"
                value={v}
                onChange={(e) =>
                  set({ ...form, args: form.args.map((a, j) => (j === i ? e.target.value : a)) })
                }
              />
              <button
                title="Remove argument"
                onClick={() => set({ ...form, args: form.args.filter((_, j) => i !== j) })}
              >
                <Trash2 />
              </button>
            </div>
          ))}
          <Button variant="secondary" onClick={() => set({ ...form, args: [...form.args, ''] })}>
            <Plus />
            Add argument
          </Button>
          <Input
            placeholder="Working directory (optional)"
            value={form.cwd}
            onChange={(e) => set({ ...form, cwd: e.target.value })}
          />
        </>
      )}
      {pairs.map((pair, i) => (
        <div className="server-row" key={i}>
          {pair.map((v, j) => (
            <Input
              key={j}
              type={j ? 'password' : 'text'}
              placeholder={j ? 'Value' : 'Key'}
              value={v}
              onChange={(e) =>
                change(
                  pairs.map((row, n) =>
                    n === i ? row.map((x, m) => (m === j ? e.target.value : x)) : row,
                  ),
                )
              }
            />
          ))}
          <button title="Remove value" onClick={() => change(pairs.filter((_, n) => n !== i))}>
            <Trash2 />
          </button>
        </div>
      ))}
      <Button variant="secondary" onClick={() => change([...pairs, ['', '']])}>
        <Plus />
        Add {form.kind === 'http' ? 'header' : 'environment variable'}
      </Button>
      <div className="server-row">
        <Button
          disabled={!form.name.trim() || !form.address.trim()}
          onClick={() => action(form.name.trim(), 'save')}
        >
          Save server
        </Button>
        {editing && (
          <Button variant="ghost" onClick={reset}>
            Cancel
          </Button>
        )}
      </div>
    </>
  );
}
