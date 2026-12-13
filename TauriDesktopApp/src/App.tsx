import { Todos, JumpRail, Servers } from './components/Extras';
import { ContextMenu as Context } from 'radix-ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  Hand,
  ShieldCheck,
  ShieldAlert,
  Archive,
  ArchiveRestore,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  CodeXml,
  Copy,
  FilePenLine,
  Folder,
  FolderOpen,
  FolderPlus,
  GitFork,
  Lightbulb,
  MessageSquare,
  Minus,
  PanelLeft,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings2,
  Square,
  SquarePen,
  Trash2,
  X,
  BookOpen,
  SquareTerminal,
  Download,
  RefreshCw,
  KeyRound,
  LoaderCircle,
  ArrowDown,
  CornerDownLeft,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { DropdownMenuSeparator as Line } from '@/components/ui/dropdown-menu';
import { Startup, Mountains } from './components/Motion';
import { ModelPicker } from './components/ModelPicker';
import { Brand, Mark, Menu, Item, Message, Files } from './components/Design';
import {
  type Chat,
  type Message as Msg,
  type Review,
  type Step,
  makeDiff,
  type Question,
  type Mode,
  type FileData,
  type Prefs,
  providers,
  defaults,
  library,
  history,
  save,
  pick,
  fresh,
  base,
  label,
  age,
  stream,
  native,
  attachment,
} from './lib/chat';

type Modal = 'search' | 'settings' | 'rename' | 'delete' | 'model' | 'archive' | 'import' | 'move';
type Draft = { text: string; files: FileData[] };
const blank: Draft = { text: '', files: [] };
const modes = { Chat: MessageSquare, Plan: BookOpen, Build: SquareTerminal };
const starters = [
  {
    icon: CodeXml,
    label: 'Review code',
    text: 'Review this code for bugs and suggest specific fixes:\n\n',
  },
  { icon: FilePenLine, label: 'Draft a document', text: 'Help me draft a document about ' },
  { icon: Lightbulb, label: 'Brainstorm', text: 'Help me brainstorm ideas for ' },
];
export default function App() {
  const [filter, filterBy] = useState(''),
    [section, sectionTo] = useState('Providers'),
    [urls, setUrls] = useState<Record<string, string>>({}),
    [url, setUrl] = useState(''),
    [feedback, report] = useState('');
  const [prefs, setPrefs] = useState<Prefs>(defaults),
    [chats, setChats] = useState<Chat[]>([]);
  const [active, setActive] = useState(() => fresh()),
    [messages, setMessages] = useState<Msg[]>([]);
  const [away, setAway] = useState(false),
    [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false),
    [loading, setLoading] = useState(false);
  const [draft, setDraft] = useState<Draft>(blank),
    drafts = useRef(new Map<string, Draft>());
  const [question, setQuestion] = useState<Question>(),
    [customAnswer, writeAnswer] = useState('');
  async function answer(value: string | null) {
    try {
      await invoke('answer_question', { id: active.id, answer: value });
    } catch (e) {
      warn(e);
    }
  }
  const [mode, setMode] = useState<Mode>('Build'),
    [running, setRunning] = useState(''),
    [review, setReview] = useState<Review>();
  const [modal, show] = useState<Modal>(),
    [query, setQuery] = useState(''),
    [note, notify] = useState('');
  const [left, toggleLeft] = useState(true),
    [closed, collapse] = useState<string[]>([]);
  const generationProvider = useRef('deepseek');
  const [keys, setKeys] = useState<string[]>([]),
    [provider, selectProvider] = useState('deepseek'),
    [secret, setSecret] = useState(''),
    [remote, setRemote] = useState<Record<string, string[]>>({}),
    [discovering, discover] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null),
    file = useRef<HTMLInputElement>(null),
    feed = useRef<HTMLDivElement>(null);
  const request = useRef(0),
    follow = useRef(true),
    selected = useRef(active.id),
    live = useRef<Msg[]>([]),
    lock = useRef('');
  const busy = running === active.id;
  const folders = [
    ...new Set(
      [...prefs.folders, ...chats.filter((c) => !c.archived).map((c) => c.folder), active.folder].filter(
        Boolean,
      ),
    ),
  ];
  const hasChat = chats.some((c) => c.id === active.id);
  const profiles = {
    ask: { icon: Hand, name: 'Ask for approval', detail: 'Review every file read, listing and write.' },
    auto: {
      icon: ShieldCheck,
      name: 'Approve for me',
      detail:
        'Allow listings, routine reads and new text documents. Ask for sensitive paths and other edits.',
    },
    full: {
      icon: ShieldAlert,
      name: 'Full access',
      detail: 'Allow all supported file actions inside this project without asking. Plan stays read-only.',
    },
  };
  const permission = prefs.permissions[active.folder] || 'ask';
  const ProfileIcon = profiles[permission].icon;
  const ModeIcon = modes[mode];
  const warn = (e: unknown) => notify(String(e));
  const checkingOllama = useRef(false);
  async function refreshOllama() {
    if (!native || checkingOllama.current) return;
    checkingOllama.current = true;
    try {
      const names = await invoke<string[]>('models', { provider: 'ollama' });
      setRemote(prev => ({ ...prev, ollama: names }));
    } catch {
      // Ollama is optional and may have stopped since the last check.
      setRemote(prev => prev.ollama?.length ? { ...prev, ollama: [] } : prev);
    } finally {
      checkingOllama.current = false;
    }
  }
  useEffect(() => {
    void refreshOllama();
    window.addEventListener('focus', refreshOllama);
    return () => window.removeEventListener('focus', refreshOllama);
  }, []);
  async function reload() {
    const data = await library();
    setChats(data.chats);
    setPrefs({ ...defaults, ...data.prefs });
    setKeys(await invoke<string[]>('configured'));
    setReady(true);
    invoke<Record<string, string>>('endpoints').then(setUrls).catch(warn);
  }
  useEffect(() => {
    if (native)
      reload().catch((e) => {
        setFailed(true);
        warn(e);
      });
    else setReady(true);
  }, []);
  useEffect(() => {
    if (note) {
      const t = setTimeout(() => notify(''), 5500);
      return () => clearTimeout(t);
    }
  }, [note]);
  useEffect(() => {
    const el = input.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = Math.min(el.scrollHeight, 175) + 'px';
    }
  }, [draft.text, active.id]);
  useEffect(() => {
    if (follow.current && feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [messages, review, active.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !modal && busy) {
        stop();
        return;
      }
      if (!e.ctrlKey || modal) return;
      switch (e.key.toLowerCase()) {
        case 'n':
          e.preventDefault();
          go(fresh(active.folder));
          break;
        case 'k':
          e.preventDefault();
          dialog('search');
          break;
        case 'b':
          e.preventDefault();
          toggleLeft(!left);
          break;
        case ',':
          e.preventDefault();
          settings();
          break;
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const [target, setTarget] = useState<Chat>();
  const subject = target || active;
  function dialog(m?: Modal, value = '', chat?: Chat) {
    setTarget(chat);
    setQuery(value);
    setSecret('');
    if (m === 'settings' || m === 'model') {
      filterBy('');
      sectionTo('Providers');
      report('');
      setUrl(urls[provider] || '');
    }
    show(m);
  }
  function settings() {
    selectProvider(prefs.provider);
    dialog('settings');
    setUrl(urls[prefs.provider] || '');
  }
  function configure(p: Partial<Prefs>) {
    const next = { ...prefs, ...p };
    setPrefs(next);
    invoke('preferences', { prefs: next }).catch(warn);
  }
  function upsert(c: Chat) {
    setChats((all) =>
      [c, ...all.filter((v) => v.id !== c.id)].sort(
        (a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updated - a.updated,
      ),
    );
  }
  function go(c: Chat) {
    if (!ready) return;
    dialog();
    if (active.id !== c.id) {
      if (hasChat && (draft.text || draft.files.length)) drafts.current.set(active.id, draft);
      else drafts.current.delete(active.id);
      setDraft(drafts.current.get(c.id) ?? blank);
    }
    const seq = ++request.current;
    selected.current = c.id;
    setActive(c);
    setMode('Build');
    follow.current = true;
    setAway(false);
    setMessages([]);
    setLoading(false);
    if (lock.current === c.id) {
      setMessages(live.current);
    } else if (chats.some((t) => t.id === c.id)) {
      setLoading(true);
      history(c.id)
        .then((result) => {
          if (seq === request.current) setMessages(result);
        })
        .catch((e) => {
          if (seq === request.current) {
            warn(e);
            go(fresh());
          }
        })
        .finally(() => {
          if (seq === request.current) setLoading(false);
        });
    }
    requestAnimationFrame(() => input.current?.focus());
  }
  async function folder() {
    try {
      const dir = await pick();
      if (dir) {
        configure({ folders: [...new Set([dir, ...prefs.folders])] });
        collapse(closed.filter((x) => x !== dir));
        if (hasChat) go(fresh(dir));
        else {
          setActive({ ...active, folder: dir });
          dialog();
        }
      }
    } catch (e) {
      warn(e);
    }
  }
  async function update(c: Chat) {
    try {
      await save(c);
      upsert(c);
      if (selected.current === c.id) {
        if (c.archived) go(fresh(c.folder));
        else setActive(c);
      }
      dialog();
    } catch (e) {
      warn(e);
    }
  }
  async function fork() {
    const copy = { ...fresh(active.folder), title: active.title + ' · Fork' };
    await save(copy, messages);
    upsert(copy);
    go(copy);
    setMessages(messages);
  }
  async function attach(files: File[]) {
    const id = active.id;
    try {
      if (draft.files.length + files.length > 5) throw Error('Attach up to five files.');
      const data = await Promise.all(files.map(attachment));
      if (id === selected.current) setDraft((prev) => ({ ...prev, files: [...prev.files, ...data] }));
    } catch (e) {
      warn(e);
    }
  }
  function stop() {
    if (lock.current) invoke('stop', { id: lock.current }).catch(warn);
  }
  async function send(implement = false) {
    const prompt = implement
      ? { text: 'Implement the plan above now. Verify the result.', files: [] }
      : draft;
    const turnMode = implement ? 'Build' : mode;
    if (implement) setMode('Build');
    if (lock.current || loading || !ready || (!prompt.files.length && !prompt.text.trim())) return;
    if (!keys.includes(prefs.provider)) {
      settings();
      notify('Add a key or choose a configured provider.');
      return;
    }
    if (!prefs.model) {
      selectProvider(prefs.provider);
      dialog('model');
      return;
    }
    const chat = {
      ...active,
      updated: Date.now(),
      title: hasChat
        ? active.title
        : prompt.text.trim().replace(/\s+/g, ' ').slice(0, 68) || prompt.files[0]?.name || 'New chat',
    };
    const prior = [
      ...messages,
      { role: 'user' as const, text: prompt.text, files: prompt.files, sentAt: Date.now() },
    ];
    const reply: Msg = { role: 'assistant', text: '', model: prefs.model };
    const start = Date.now();
    const paint = () => {
      live.current = [...prior, { ...reply }];
      if (selected.current === chat.id) setMessages(live.current);
    };
    generationProvider.current = prefs.provider;
    lock.current = chat.id;
    setRunning(chat.id);
    follow.current = true;
    setAway(false);
    paint();
    try {
      await save(chat, prior);
    } catch (e) {
      lock.current = '';
      setRunning('');
      if (selected.current === chat.id) setMessages(messages);
      warn(e);
      return;
    }
    upsert(chat);
    drafts.current.delete(chat.id);
    if (selected.current === chat.id) {
      setActive(chat);
      setDraft(blank);
    }
    const steps: Step[] = [];
    let pending = false;
    let change: ReturnType<typeof makeDiff> | undefined;
    const add = (kind: 'thought' | 'text', text: string) => {
      const last = steps.at(-1);
      if (last && last.kind === kind) last.text += text;
      else steps.push({ kind, text });
    };
    try {
      await stream(chat, prior, prefs, turnMode, (event) => {
        if (event.delivery) reply.deliveries = [...(reply.deliveries || []), event.delivery];
        if (event.toolRound) reply.text = '';
        if (event.change) change = makeDiff(event.change);
        if (event.exchange) steps.push({ kind: 'tool', text: event.exchange });
        if (event.tasks) steps.push({ kind: 'tasks', tasks: event.tasks });
        if (event.content) add('text', event.content);
        if (event.reasoning_content) add('thought', event.reasoning_content);
        if (event.question) {
          setQuestion(event.question);
          writeAnswer('');
        }
        if (event.exchange) {
          setQuestion(undefined);
          reply.actions = [...(reply.actions || []), event.exchange];
        }
        if (event.tasks) reply.tasks = event.tasks;
        if (event.content) reply.text += event.content;
        if (event.reasoning_content) reply.thought = (reply.thought || '') + event.reasoning_content;
        if (event.tokens) reply.tokens = event.tokens;
        if (event.review) {
          setReview(event.review);
          pending = true;
          steps.push({
            kind: 'tool',
            text: event.review.op + ' ' + event.review.path + ' · Awaiting approval',
          });
          reply.actions = [...(reply.actions || []), event.review.op + ' ' + event.review.path];
        }
        if (event.action) {
          setReview(undefined);
          const rows = reply.actions || [];
          reply.actions = pending
            ? [...rows.slice(0, -1), rows.at(-1) + ' · ' + event.action.split(' · ').at(-1)]
            : [...rows, event.action];
          if (pending) steps.pop();
          steps.push({ kind: 'tool', text: reply.actions.at(-1)!, diff: change });
          change = undefined;
          pending = false;
        }
        reply.steps = [...steps];
        paint();
      });
    } catch (e) {
      reply.error = String(e);
    } finally {
      if (pending) steps.splice(-1, 1, { kind: 'tool', text: 'Approval interrupted' });
      if (steps.at(-1)?.kind === 'text' && reply.text) steps.pop();
      reply.steps = [...steps];
      reply.plan = turnMode === 'Plan' && !reply.error && !!reply.text.trim();
      reply.ms = Date.now() - start;
      paint();
      try {
        await save(chat, live.current);
        if (!hasChat && !messages.length && !reply.error && prompt.text.trim()) {
          void invoke<string>('suggest_title', {
            provider: prefs.provider,
            model: prefs.model,
            id: chat.id,
            original: chat.title,
            updated: chat.updated,
            prompt: prompt.text.slice(0, 1800),
          })
            .then((title) => {
              const rename = (c: Chat) =>
                c.id === chat.id && c.updated === chat.updated && c.title === chat.title
                  ? { ...c, title }
                  : c;
              setChats((all) => all.map(rename));
              setActive(rename);
            })
            .catch(() => {});
        }
      } catch (e) {
        notify('Could not save reply. ' + String(e));
      }
      setQuestion(undefined);
      setReview(undefined);
      setRunning('');
      lock.current = '';
    }
  }
  const icon = (title: string, child: ReactNode, fn: () => void) => (
    <button className="icon" title={title} aria-label={title} onClick={fn}>
      {child}
    </button>
  );
  const dragged = useRef('');
  function dropZone(folder: string, before?: string) {
    return {
      onDragOver: (e: React.DragEvent<HTMLElement>) => {
        if (!dragged.current) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.classList.add('drop-here');
      },
      onDragLeave: (e: React.DragEvent<HTMLElement>) => e.currentTarget.classList.remove('drop-here'),
      onDrop: async (e: React.DragEvent<HTMLElement>) => {
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.classList.remove('drop-here');
        const c = visible.find((t) => t.id === dragged.current);
        dragged.current = '';
        if (!c || c.id === before || c.id === running) return;
        const order = visible.map((t) => t.id).filter((id) => id !== c.id);
        order.splice(before ? order.indexOf(before) : order.length, 0, c.id);
        if (folder !== c.folder) await update({ ...c, folder });
        configure({ order });
      },
    };
  }
  const entries = (items: Chat[]) =>
    items.map((c) => (
      <Context.Root key={c.id}>
        <Context.Trigger asChild>
          <button
            key={c.id}
            title={c.title}
            draggable={running !== c.id}
            {...dropZone(c.folder, c.id)}
            onDragStart={(e) => {
              dragged.current = c.id;
              e.dataTransfer.setData('text/plain', c.title);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragEnd={() => {
              dragged.current = '';
              document.querySelectorAll('.drop-here').forEach((el) => el.classList.remove('drop-here'));
            }}
            className={'thread ' + (c.id === active.id ? 'chosen' : '')}
            onClick={() => go(c)}
          >
            {c.pinned && <Pin size={12} />}
            <span className="truncate">{c.title}</span>
            {running === c.id ? <LoaderCircle className="animate-spin" /> : <small>{age(c.updated)}</small>}
          </button>
        </Context.Trigger>
        <Context.Portal>
          <Context.Content className="picker thread-menu">
            <Context.Item disabled={running === c.id} onSelect={() => dialog('rename', c.title, c)}>
              <Pencil />
              Rename
            </Context.Item>
            <Context.Item disabled={running === c.id} onSelect={() => dialog('delete', '', c)}>
              <Trash2 />
              Delete
            </Context.Item>
          </Context.Content>
        </Context.Portal>
      </Context.Root>
    ));
  const changeProvider = (id: string) => {
    selectProvider(id);
    setUrl(urls[id] || '');
    report('');
    setSecret('');
    setQuery('');
  };
  function chooseModel(model: string) {
    configure({ provider, model });
    dialog();
    input.current?.focus();
  }
  function reuse(index: number) {
    const prompt = messages.slice(0, index).findLast((m) => m.role === 'user');
    if (!prompt) return;
    setDraft({ text: prompt.text, files: prompt.files || [] });
    input.current?.focus();
  }
  const current = providers[provider],
    endpoint = current.kind === 'endpointRequired',
    connected = keys.includes(provider);
  const home = !messages.length && !loading;
  useEffect(() => {
    const el = feed.current;
    if (!el || !el.firstElementChild) return;
    const observer = new ResizeObserver(() => {
      if (busy && follow.current) el.scrollTop = el.scrollHeight;
      if (!busy) {
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        setAway(!follow.current);
      }
    });
    observer.observe(el.firstElementChild);
    observer.observe(el);
    return () => observer.disconnect();
  }, [home, active.id, busy]);
  const visible = chats
    .filter((c) => !c.archived)
    .sort(
      (a, b) =>
        Number(!!b.pinned) - Number(!!a.pinned) || prefs.order.indexOf(a.id) - prefs.order.indexOf(b.id),
    );
  const matches = (c: Chat) => (c.title + ' ' + c.folder).toLowerCase().includes(query.toLowerCase());
  const win = native ? getCurrentWindow() : undefined;
  return (
    <div className={'shell ' + (!left ? 'hide-left ' : '') + (!prefs.motion ? 'still' : '')}>
      <Startup ready={ready || failed} />
      <aside className="rail" inert={!left}>
        <div data-tauri-drag-region className="brand">
          <Brand />
          RuqenAI
          <div className="grow" data-tauri-drag-region />
          {icon('Hide sidebar · Ctrl+B', <PanelLeft />, () => toggleLeft(false))}
        </div>
        <nav>
          <button onClick={() => go(fresh(active.folder))}>
            <SquarePen />
            New chat<kbd>Ctrl N</kbd>
          </button>
          <button onClick={() => dialog('search')}>
            <Search />
            Search chats<kbd>Ctrl K</kbd>
          </button>
        </nav>
        <div className="rail-scroll">
          <div className="section-title">Projects {icon('Add project folder', <FolderPlus />, folder)}</div>
          {!folders.length && (
            <button className="add-folder" onClick={folder}>
              <Plus /> Add folder
            </button>
          )}
          {folders.map((f) => (
            <div className="group" key={f} {...dropZone(f)}>
              <div className={'folder ' + (active.folder === f ? 'current' : '')}>
                <button
                  title={f}
                  onClick={() =>
                    collapse(closed.includes(f) ? closed.filter((x) => x !== f) : [...closed, f])
                  }
                >
                  {closed.includes(f) ? <Folder /> : <FolderOpen />}
                  <span className="truncate">{base(f)}</span>
                </button>
                {icon('New chat in ' + base(f), <Plus />, () => go(fresh(f)))}
              </div>
              {!closed.includes(f) && (
                <div className="nest">
                  {entries(visible.filter((c) => c.folder === f))}
                  {!visible.some((c) => c.folder === f) && (
                    <button className="thread" onClick={() => go(fresh(f))}>
                      Start a chat
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
          <div {...dropZone('')} className="section-title">
            Chats {icon('New general chat', <Plus />, () => go(fresh()))}
          </div>
          {entries(visible.filter((c) => !c.folder))}
          {!visible.length && (
            <div className="emptyChats">
              No chats yet
              <button onClick={() => dialog('import')}>
                <Download />
                Import from RuqenAI
              </button>
            </div>
          )}
        </div>
        <nav className="bottom">
          <button onClick={() => dialog('archive')}>
            <Archive />
            Archive
          </button>
          <button onClick={settings}>
            <Settings2 />
            Settings<kbd>Ctrl ,</kbd>
          </button>
        </nav>
      </aside>
      <div className="main">
        <header data-tauri-drag-region>
          {!left && icon('Show sidebar', <PanelLeft />, () => toggleLeft(true))}
          {active.folder && (
            <span className="crumb">
              <Folder size={15} />
              {base(active.folder)}
              <ChevronRight size={13} />
            </span>
          )}
          {hasChat && !busy && !loading ? (
            <Menu
              title="Chat actions"
              trigger={
                <>
                  <span className="truncate">{active.title}</span>
                  <ChevronDown />
                </>
              }
            >
              <Item onSelect={() => dialog('rename', active.title)}>
                <Pencil />
                Rename
              </Item>
              <Item onSelect={() => update({ ...active, pinned: !active.pinned })}>
                {active.pinned ? <PinOff /> : <Pin />}
                {active.pinned ? 'Unpin' : 'Pin'}
              </Item>
              <Item onSelect={() => fork().catch(warn)}>
                <GitFork />
                Fork chat
              </Item>
              <Item onSelect={() => dialog('move')}>
                <Folder />
                Move to project
              </Item>
              <Item
                onSelect={() =>
                  navigator.clipboard
                    .writeText(messages.map((m) => m.text).join('\n\n'))
                    .then(() => notify('Copied chat'))
                    .catch(warn)
                }
              >
                <Copy />
                Copy chat
              </Item>
              <Line />
              <Item onSelect={() => update({ ...active, archived: true })}>
                <Archive />
                Archive
              </Item>
              <Item variant="destructive" onSelect={() => dialog('delete')}>
                <Trash2 />
                Delete
              </Item>
            </Menu>
          ) : hasChat ? (
            <span className="title truncate">{active.title}</span>
          ) : (
            <Menu
              title="Choose project"
              trigger={
                <>
                  New chat
                  <ChevronDown />
                </>
              }
            >
              <Item
                onSelect={() => {
                  setActive({ ...active, folder: '' });
                  setMode('Build');
                }}
              >
                <MessageSquare />
                General chat
              </Item>
              {folders.map((f) => (
                <Item key={f} title={f} onSelect={() => setActive({ ...active, folder: f })}>
                  <Folder />
                  {base(f)}
                  {f === active.folder && <Check />}
                </Item>
              ))}
              <Line />
              <Item onSelect={folder}>
                <FolderPlus />
                Add folder
              </Item>
            </Menu>
          )}
          <div className="grow h-full" data-tauri-drag-region />

          <div className="window">
            {icon('Minimize', <Minus />, () => win?.minimize())}
            {icon('Maximize or restore', <Square />, () => win?.toggleMaximize())}
            {icon('Close', <X />, () => win?.close())}
          </div>
        </header>
        <div className="workspace">
          <main className={home ? 'home' : ''}>
            {home ? (
              <div className="welcome">
                {prefs.mountains && <Mountains />}
                <h1>What are we working on?</h1>
              </div>
            ) : (
              <div
                className="feed"
                ref={feed}
                onScroll={(e) => {
                  const el = e.currentTarget;
                  follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
                  setAway(!follow.current);
                }}
              >
                <div className="page">
                  {loading && 'Opening chat…'}
                  {messages.map((m, i) => (
                    <Message
                      m={m}
                      key={active.id + i}
                      live={busy && i === messages.length - 1}
                      timestamps={prefs.timestamps}
                      edit={
                        !busy
                          ? () => {
                              go(fresh(active.folder));
                              setMessages(messages.slice(0, i));
                              setDraft({ text: m.text, files: m.files || [] });
                              input.current?.focus();
                              notify('Editing in a new branch. Send to save it.');
                            }
                          : undefined
                      }
                      reuse={
                        i === messages.length - 1 && !draft.text && !draft.files.length
                          ? () => reuse(i)
                          : undefined
                      }
                    />
                  ))}
                  {!running && messages.at(-1)?.plan && (
                    <div className="implement">
                      Implement this plan?
                      <Button disabled={!!draft.text || !!draft.files.length} onClick={() => send(true)}>
                        Yes, build it
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          const next = messages.map((m, i) =>
                            i === messages.length - 1 ? { ...m, plan: false } : m,
                          );
                          setMessages(next);
                          save(active, next).catch(warn);
                        }}
                      >
                        No
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            )}
            {!home && <JumpRail messages={messages} feed={feed} motion={prefs.motion} />}
            <div className="composer-wrap">
              <Todos key={active.id} tasks={messages.findLast((m) => m.tasks !== undefined)?.tasks} />
              {!home && (
                <button
                  title="Scroll to latest"
                  className={'jump ' + (away ? 'visible-jump' : '')}
                  disabled={!away}
                  onClick={() => {
                    const el = feed.current;
                    if (el)
                      el.scrollTo({
                        top: el.scrollHeight,
                        behavior:
                          !prefs.motion || matchMedia('(prefers-reduced-motion: reduce)').matches
                            ? 'instant'
                            : 'smooth',
                      });
                  }}
                >
                  <ArrowDown />
                </button>
              )}
              {running && !busy && (
                <button
                  className="notice"
                  onClick={() => {
                    const c = chats.find((c) => c.id === running);
                    if (c) go(c);
                  }}
                >
                  {question ? 'Answer requested' : review ? 'Review requested' : 'Reply in progress'} ·
                  Return to chat <ChevronRight />
                </button>
              )}
              {question && busy && (
                <form
                  className="question-card"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (customAnswer.trim()) void answer(customAnswer.trim());
                  }}
                >
                  <strong>{question.question}</strong>
                  <div>
                    {question.choices.map((choice, i) => (
                      <button type="button" key={i} onClick={() => answer(choice)}>
                        <small>{i + 1}</small>
                        {choice}
                      </button>
                    ))}
                  </div>
                  <footer>
                    <Input
                      autoFocus
                      maxLength={2000}
                      placeholder="Write your own answer"
                      value={customAnswer}
                      onChange={(e) => writeAnswer(e.target.value)}
                    />
                    <Button disabled={!customAnswer.trim()}>Answer</Button>
                    <Button type="button" variant="ghost" onClick={() => answer(null)}>
                      Skip
                    </Button>
                  </footer>
                </form>
              )}
              {review && busy && (
                <div className="review">
                  <strong>
                    {review.op === 'mcp'
                      ? 'Allow MCP request to '
                      : review.op === 'attach_file'
                        ? 'Attach a copy of '
                        : review.op === 'search_files'
                          ? 'Search file contents recursively for “' +
                            review.query +
                            '” and share matches under '
                          : review.op === 'find_files'
                            ? 'Find filenames matching “' + review.query + '” under '
                            : review.op === 'write'
                              ? 'Save changes to '
                              : review.op === 'list'
                                ? 'Share directory listing for '
                                : 'Share file with model '}
                    {review.path}?
                  </strong>
                  <p>
                    {review.folder} · {providers[generationProvider.current].name}
                  </p>
                  {review.op === 'mcp' && <pre>{review.content}</pre>}
                  {review.op === 'write' && (
                    <div className="flex gap-2">
                      {review.before != null && <pre>{review.before}</pre>}
                      <pre>{review.content}</pre>
                    </div>
                  )}
                  {[false, true].map((allow) => (
                    <Button
                      key={String(allow)}
                      variant={allow ? 'default' : 'ghost'}
                      size="sm"
                      onClick={() => {
                        invoke('decide', { id: active.id, allow }).catch(warn);
                        setReview(undefined);
                      }}
                    >
                      {allow ? 'Allow once' : 'Deny'}
                    </Button>
                  ))}
                </div>
              )}
              <div
                className="composer"
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('Files')) e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files.length) attach(Array.from(e.dataTransfer.files));
                }}
              >
                <Files
                  files={draft.files}
                  remove={(i) => setDraft({ ...draft, files: draft.files.filter((_, n) => n !== i) })}
                />
                <textarea
                  autoFocus
                  aria-label="Message"
                  ref={input}
                  rows={1}
                  placeholder={
                    mode === 'Chat'
                      ? 'Message RuqenAI…'
                      : mode === 'Build'
                        ? 'Describe what to build…'
                        : 'What should we plan?'
                  }
                  value={draft.text}
                  onPaste={(e) => {
                    if (e.clipboardData.files.length) {
                      e.preventDefault();
                      attach(Array.from(e.clipboardData.files));
                    }
                  }}
                  onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void send();
                    } else if (e.key === 'Backspace' && !draft.text && draft.files.length)
                      setDraft({ ...draft, files: draft.files.slice(0, -1) });
                  }}
                />
                <div className="toolbar">
                  <input
                    hidden
                    type="file"
                    multiple
                    ref={file}
                    onChange={(e) => {
                      attach(Array.from(e.target.files ?? []));
                      e.target.value = '';
                    }}
                  />
                  {icon('Attach images or text', <Paperclip />, () => file.current?.click())}
                  <Menu
                    title="Mode"
                    trigger={
                      <>
                        <ModeIcon />
                        {mode}
                        <ChevronDown />
                      </>
                    }
                  >
                    {(Object.keys(modes) as Mode[]).map((id) => {
                      const Icon = modes[id];
                      return (
                        <Item
                          key={id}
                          onSelect={async () => {
                            try {
                              if (id !== 'Chat' && !active.folder) {
                                if (hasChat) {
                                  dialog('move');
                                  return;
                                }
                                const f = await pick();
                                if (!f) return;
                                setActive({ ...active, folder: f });
                                configure({ folders: [...new Set([f, ...prefs.folders])] });
                              }
                              setMode(id);
                            } catch (e) {
                              warn(e);
                            }
                          }}
                        >
                          <Icon />
                          <div>
                            {id}
                            <small className="block">
                              {id === 'Chat'
                                ? 'Messages and attachments only'
                                : id === 'Plan'
                                  ? 'Review project files'
                                  : 'Review and edit project files'}
                            </small>
                          </div>
                          {mode === id && <Check className="ml-auto" />}
                        </Item>
                      );
                    })}
                  </Menu>
                  {active.folder && mode !== 'Chat' && (
                    <Menu
                      title="Project permissions"
                      trigger={
                        <span className={'access-label ' + permission}>
                          <ProfileIcon />
                          <span>{profiles[permission].name}</span>
                        </span>
                      }
                    >
                      <div className="access-heading">Project permissions · {base(active.folder)}</div>
                      {(Object.keys(profiles) as (keyof typeof profiles)[]).map((id) => {
                        const option = profiles[id];
                        return (
                          <Item
                            key={id}
                            className={'access-row ' + id}
                            onSelect={() => {
                              configure({ permissions: { ...prefs.permissions, [active.folder]: id } });
                              if (busy) {
                                invoke('change_permission', { id: active.id, permission: id }).catch(warn);
                                if (review)
                                  notify(
                                    'Decide this request once. New permissions apply to the next action.',
                                  );
                              }
                            }}
                          >
                            <option.icon />
                            <div>
                              {option.name}
                              <small>{option.detail}</small>
                            </div>
                            {permission === id && <Check />}
                          </Item>
                        );
                      })}
                    </Menu>
                  )}
                  <div className="grow" />
                  <ModelPicker
                    prefs={prefs}
                    keys={keys}
                    remote={remote}
                    refreshOllama={refreshOllama}
                    configure={configure}
                    manage={() => {
                      changeProvider(prefs.provider);
                      dialog('model');
                    }}
                  />
                  <button
                    className="send"
                    title={busy ? 'Stop' : 'Send'}
                    disabled={
                      !busy &&
                      (!ready || !!running || loading || (!draft.text.trim() && !draft.files.length))
                    }
                    onClick={busy ? stop : () => send()}
                  >
                    {busy ? <Square fill="currentColor" size={14} /> : <ArrowUp size={20} />}
                  </button>
                </div>
              </div>
              {home ? (
                <div className="starters">
                  {starters.map(({ label, text, icon: Icon }) => (
                    <button
                      key={label}
                      onClick={() => {
                        setDraft({ ...draft, text: draft.text + text });
                        input.current?.focus();
                      }}
                    >
                      <Icon />
                      {label}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="hint">
                  {busy ? 'Esc to stop' : 'Enter to send   ·   Shift + Enter for a new line'}
                </div>
              )}
            </div>
          </main>
        </div>
      </div>
      <Dialog
        open={!!modal}
        onOpenChange={(v) => {
          if (!v) dialog();
        }}
      >
        <DialogContent
          className={'sheet ' + (modal === 'settings' || modal === 'model' ? 'settings-sheet' : '')}
        >
          <DialogTitle>
            {
              {
                search: 'Search chats',
                settings: 'Settings',
                archive: 'Archived chats',
                model: 'Choose model',
                rename: 'Rename chat',
                move: 'Move to project',
                delete: 'Delete chat?',
                import: 'Import chat history',
              }[modal || 'settings']
            }
          </DialogTitle>
          <DialogDescription className="sr-only">RuqenAI workspace</DialogDescription>
          {modal === 'search' && (
            <Input
              placeholder="Search by title or project"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          {(modal === 'search' || modal === 'archive') && (
            <div className="list">
              {chats
                .filter((c) => !!c.archived === (modal === 'archive') && matches(c))
                .map((c) => (
                  <button
                    key={c.id}
                    onClick={() => (modal === 'archive' ? update({ ...c, archived: false }) : go(c))}
                  >
                    {modal === 'archive' ? <ArchiveRestore /> : <MessageSquare />}
                    <span className="truncate">{c.title}</span>
                    <small>{modal === 'archive' ? 'Restore' : base(c.folder)}</small>
                  </button>
                ))}
              <p className="empty">No chats here</p>
            </div>
          )}
          {modal === 'rename' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (query.trim()) update({ ...subject, title: query.trim() });
              }}
            >
              <Input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} />
              <Button className="mt-4">Save name</Button>
            </form>
          )}
          {modal === 'move' && (
            <div className="list">
              {['', ...folders].map((f) => (
                <button key={f} onClick={() => update({ ...active, folder: f })}>
                  <Folder />
                  {f || 'General'}
                </button>
              ))}
            </div>
          )}
          {modal === 'delete' && (
            <>
              <p>This permanently removes “{subject.title}” from this app.</p>
              <Button
                variant="destructive"
                onClick={async () => {
                  try {
                    if (lock.current === subject.id) return;
                    await invoke('remove_chat', { id: subject.id });
                    setChats((all) => all.filter((c) => c.id !== subject.id));
                    drafts.current.delete(subject.id);
                    if (active.id === subject.id) go(fresh(active.folder));
                    else dialog();
                  } catch (e) {
                    warn(e);
                  }
                }}
              >
                Delete chat
              </Button>
            </>
          )}
          {modal === 'import' && (
            <>
              <p>
                Copy messages from your local RuqenAI sessions into this app. Existing imports are skipped.
                The original files stay untouched.
              </p>
              <Button
                onClick={async () => {
                  dialog();
                  try {
                    const n = await invoke<number>('import_chats');
                    await reload();
                    notify('Imported ' + n + ' chats');
                  } catch (e) {
                    warn(e);
                  }
                }}
              >
                Import conversations
              </Button>
            </>
          )}
          {(modal === 'model' || modal === 'settings') && (
            <div className="preferences">
              <nav>
                {modal === 'settings' && (
                  <button className={section === 'MCP' ? 'chosen' : ''} onClick={() => sectionTo('MCP')}>
                    <SquareTerminal />
                    MCP servers
                  </button>
                )}
                {modal === 'settings' && (
                  <button
                    className={section === 'Appearance' ? 'chosen' : ''}
                    onClick={() => sectionTo('Appearance')}
                  >
                    <Settings2 />
                    Appearance
                  </button>
                )}
                <Input
                  placeholder="Search providers"
                  value={filter}
                  onChange={(e) => filterBy(e.target.value)}
                />
                <div className="provider-scroll">
                  {['Configured', 'Providers', 'Catalog only'].map((group) => {
                    const items = Object.entries(providers)
                      .filter(
                        ([id, p]) =>
                          (p.kind === 'catalog'
                            ? 'Catalog only'
                            : keys.includes(id)
                              ? 'Configured'
                              : 'Providers') === group &&
                          (modal !== 'model' || group !== 'Catalog only') &&
                          (p.name + ' ' + id + ' ' + p.category)
                            .toLowerCase()
                            .includes(filter.toLowerCase()),
                      )
                      .sort((a, b) => a[1].name.localeCompare(b[1].name));
                    return (
                      items.length > 0 && (
                        <section key={group}>
                          <h4>
                            {group} · {items.length}
                          </h4>
                          {items.map(([id, p]) => (
                            <button
                              key={id}
                              className={provider === id && section === 'Providers' ? 'chosen' : ''}
                              onClick={() => {
                                sectionTo('Providers');
                                changeProvider(id);
                              }}
                            >
                              <Mark id={id} />
                              <span className="truncate">{p.name}</span>
                              {keys.includes(id) && <i />}
                            </button>
                          ))}
                        </section>
                      )
                    );
                  })}
                  <p className="empty">No matches</p>
                </div>
                {modal === 'settings' && (
                  <button onClick={() => dialog('import')}>
                    <Download />
                    Import chats
                  </button>
                )}
              </nav>
              <div className="config">
                {section === 'MCP' ? (
                  <Servers prefs={prefs} configure={configure} />
                ) : section === 'Appearance' ? (
                  <>
                    <h3>Appearance</h3>
                    <p>Personalize your workspace</p>
                    {(
                      [
                        ['motion', 'Interface animations'],
                        ['mountains', 'Mountain landscape'],
                        ['timestamps', 'Message timestamps'],
                      ] as const
                    ).map(([k, name]) => (
                      <button
                        key={k}
                        className="setting-row"
                        role="switch"
                        aria-checked={prefs[k]}
                        onClick={() => configure({ [k]: !prefs[k] })}
                      >
                        {name}
                        <i />
                      </button>
                    ))}
                  </>
                ) : (
                  <>
                    <h3>
                      <Mark id={provider} />
                      {current.name}
                    </h3>
                    <p>
                      {current.category} ·{' '}
                      {current.kind === 'catalog'
                        ? 'Catalog only'
                        : provider === 'ollama'
                          ? 'Local'
                          : connected
                            ? 'Configured'
                            : 'Setup required'}
                    </p>
                    {current.kind === 'catalog' ? (
                      <p>This service is listed in the RuqenAI catalog and has no desktop chat adapter.</p>
                    ) : modal === 'settings' ? (
                      <>
                        {endpoint ? (
                          <>
                            <label>OpenAI-compatible base URL</label>
                            <Input
                              value={url}
                              placeholder="https://your-server.example/v1"
                              onChange={(e) => setUrl(e.target.value)}
                            />
                          </>
                        ) : (
                          <code>{current.url}</code>
                        )}
                        {provider !== 'ollama' && (
                          <>
                            <label>
                              <KeyRound /> API key {endpoint ? '(optional)' : null}
                            </label>
                            <Input
                              type="password"
                              autoComplete="off"
                              placeholder={connected ? 'Enter a replacement key' : 'Paste your key'}
                              value={secret}
                              onChange={(e) => setSecret(e.target.value)}
                            />
                            <small>
                              {endpoint
                                ? 'Saving replaces the endpoint and key together. Leaving the key blank clears it.'
                                : 'Stored in Windows Credential Manager. If removed, RuqenAI checks ' +
                                  current.env +
                                  '.'}
                            </small>
                            <div className="flex gap-2 flex-wrap">
                              <Button
                                disabled={endpoint ? !url.trim() : !secret.trim()}
                                onClick={() => storeKey(secret)}
                              >
                                {endpoint ? 'Save connection' : 'Save key'}
                              </Button>
                              {connected && (
                                <Button variant="ghost" onClick={() => storeKey('', true)}>
                                  {endpoint ? 'Disconnect' : 'Remove desktop key'}
                                </Button>
                              )}
                            </div>
                          </>
                        )}
                        {connected && (
                          <Button className="mt-auto" variant="secondary" onClick={() => dialog('model')}>
                            Choose model
                            <ChevronRight />
                          </Button>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="flex gap-2">
                          <Input
                            placeholder="Filter models or enter model ID"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && query.trim()) chooseModel(query.trim());
                            }}
                          />
                          <Button
                            title="Fetch models from provider"
                            disabled={discovering}
                            variant="secondary"
                            size="icon"
                            onClick={async () => {
                              report('');
                              discover(true);
                              try {
                                const names = await invoke<string[]>('models', { provider });
                                setRemote((existing) => ({ ...existing, [provider]: names }));
                                if (!names.length) report('No models returned');
                              } catch (e) {
                                report(String(e));
                              } finally {
                                discover(false);
                              }
                            }}
                          >
                            <RefreshCw className={discovering ? 'animate-spin' : ''} />
                          </Button>
                        </div>
                        <div className="list">
                          {[...new Set([...providers[provider].models, ...(remote[provider] || [])])]
                            .filter((m) => (m + ' ' + label(m)).toLowerCase().includes(query.toLowerCase()))
                            .map((m) => (
                              <button key={m} onClick={() => chooseModel(m)}>
                                <Mark id={provider} />
                                {label(m)}
                                {prefs.provider === provider && m === prefs.model && (
                                  <Check className="ml-auto" />
                                )}
                              </button>
                            ))}
                          {query.trim() && (
                            <button onClick={() => chooseModel(query.trim())}>
                              <CornerDownLeft />
                              Use “{query.trim()}”
                            </button>
                          )}
                          <p className="empty">{provider === 'ollama'
                            ? 'Installed chat models appear automatically when Ollama is running.'
                            : 'Refresh to list models or enter a model ID.'}</p>
                        </div>
                        {!keys.includes(provider) && (
                          <Button onClick={() => dialog('settings')}>
                            Configure {providers[provider].name}
                          </Button>
                        )}
                      </>
                    )}
                  </>
                )}
                {feedback && <small role="status">{feedback}</small>}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      {note && (
        <button className="toast" onClick={() => notify('')}>
          {note}
          <X />
        </button>
      )}
    </div>
  );
  async function storeKey(value: string, remove = false) {
    try {
      if (endpoint) {
        await invoke('connect_endpoint', { provider, url: remove ? '' : url, secret: value });
        const updated = await invoke<Record<string, string>>('endpoints');
        setUrls(updated);
        setUrl(updated[provider] || '');
        setRemote((prev) => ({ ...prev, [provider]: [] }));
      } else await invoke('set_key', { provider, secret: value });
      setSecret('');
      setKeys(await invoke<string[]>('configured'));
      report(remove ? 'Desktop credentials removed' : 'Saved');
    } catch (e) {
      report(String(e));
    }
  }
}
