/** @jsxImportSource @opentui/react */
import { createCliRenderer, type ScrollBoxRenderable, type TextareaRenderable } from '@opentui/core';
import { createRoot, useKeyboard, usePaste, useRenderer, useTerminalDimensions } from '@opentui/react';
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { configManager as config } from '../src/config/settings.js';
import { ProviderCatalog } from '../src/providers/catalog.js';
import { currentEffort, discoveredModel } from '../src/providers/efforts.js';
import { sessionManager } from '../src/agent/context.js';
import { mentionAt, suggestMentions } from '../src/agent/mentions.js';
import { readWindowsClipboard, clipboardPaths } from '../src/ui/windowsClipboard.js';
import { copyToClipboard } from '../src/commands/router.js';
import { installedVersion } from '../src/updates.js';
import { startLanHost, stopLanHost } from '../src/lan/host.js';
import { Client, commands } from './client.js';
import { Panel } from './dialog.js';
import { Message, stats } from './transcript.js';
import { costSummary } from '../src/providers/usage.js';
import { applyPalette, Logo, Skyline, color as c, clip, duration, syntax } from './theme.js';

const isImage = (file: string) => /\.(png|jpe?g|gif|webp)$/i.test(file);
const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
function Tabs({ app, width, dot }: { app: Client; width: number; dot: string }) {
  const room = width - 3;
  const size = Math.max(12, Math.min(26, Math.floor(room / Math.min(3, app.tabs.length))));
  const max = Math.max(1, Math.floor(room / size));
  const index = app.tabs.findIndex((t) => t.id === app.session.id);
  const start = Math.max(0, Math.min(index - Math.floor(max / 2), app.tabs.length - max));
  const dragging = useRef('');
  return (
    <box
      flexDirection="row"
      backgroundColor={c.panel}
      height={1}
      flexShrink={0}
      onMouseScroll={(e) => app.cycle(e.scroll?.direction === 'up' ? -1 : 1)}
    >
      {app.tabs.slice(start, start + max).map((t) => {
        const active = t.id === app.session.id;
        const accent = t.ecoMode ? c.ok : c.blue;
        const busy = app.runs.has(t.id);
        const title = !t.messageCount && active ? 'New chat' : t.name;
        return (
          <box
            key={t.id}
            width={size}
            flexDirection="row"
            justifyContent="space-between"
            backgroundColor={active ? '#222222' : c.panel}
            onMouseDown={(e) => {
              if (e.button === 2) app.manage(t.id);
              else if (e.button === 1) app.closeTab(t.id);
              else {
                dragging.current = t.id;
                app.switchTo(t.id);
              }
            }}
            onMouseDrop={() => app.moveTab(dragging.current, t.id)}
          >
            <text fg={active ? c.white : c.muted}>
              {' '}
              {clip(title, size - 6)}
              <span fg={accent}>{busy ? ' ' + dot : app.unread.has(t.id) ? ' •' : ''}</span>
            </text>
            {active && t.messageCount > 0 && (
              <text
                fg={c.muted}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  app.closeTab(t.id);
                }}
              >
                ×{' '}
              </text>
            )}
          </box>
        );
      })}
      <text fg={c.white} onMouseDown={() => app.newChat()}>
        {' + '}
      </text>
    </box>
  );
}

function Tasks({ app }: { app: Client }) {
  const live = app.current?.live.tasks;
  const saved = app.session.messages.findLast(
    (m) => m.role === 'assistant' && (m.tasks?.some((t) => t.kind === 'plan') || m.planUpdated),
  );
  const plan =
    (app.current?.live.planUpdated || live?.some((t) => t.kind === 'plan') ? live : saved?.tasks)?.filter(
      (t) => t.kind === 'plan',
    ) ?? [];
  if (!plan.length) return null;
  const done = plan.filter((t) => t.status === 'completed').length;
  return (
    <box flexShrink={0} gap={1}>
      <text fg={c.blue}>
        <b>Tasks</b>
        <span fg={c.muted}>
          {' '}
          {done}/{plan.length}
        </span>
      </text>
      {plan.map((t) => {
        const active = t.status === 'in_progress';
        const complete = t.status === 'completed';
        const failed = t.status === 'failed' || t.status === 'denied';
        return (
          <box key={t.id} flexDirection="row" gap={1} flexShrink={0}>
            <text fg={complete ? c.ok : active ? c.blue : failed ? c.error : c.muted}>
              {complete ? '✓' : active ? '▶' : failed ? '×' : '○'}
            </text>
            <text flexGrow={1} flexShrink={1} minWidth={0} wrapMode="word" fg={active ? c.white : c.muted}>
              {t.title}
            </text>
          </box>
        );
      })}
    </box>
  );
}

function Sidebar({
  app,
  width,
  context,
  fraction,
}: {
  app: Client;
  width: number;
  context: string;
  fraction?: number;
}) {
  const s = app.session;
  const accent = s.ecoMode ? c.ok : c.blue;
  const cells = width - 6;
  const filled = Math.min(cells, Math.ceil((fraction ?? 0) * cells));
  const tasks = app.current?.live.tasks ?? s.messages.findLast((m) => m.role === 'assistant')?.tasks ?? [];

  const files = new Set(s.messages.flatMap((m) => m.fileChanges?.map((f) => f.path) ?? []));
  for (const t of tasks) if (t.changes && t.detail) files.add(t.detail);
  return (
    <scrollbox
      width={width}
      flexShrink={0}
      backgroundColor={c.panel}
      padding={2}
      scrollX={false}
      contentOptions={{ gap: 1 }}
    >
      <text fg={c.white}>
        <b>{s.name}</b>
      </text>
      <Tasks app={app} />
      <box>
        <text fg={accent}>
          <b>Context</b>
        </text>
        {fraction !== undefined && (
          <text fg={accent}>
            {'━'.repeat(filled)}
            <span fg={c.dim}>{'─'.repeat(cells - filled)}</span>
          </text>
        )}
        <text fg={c.muted}>{context}</text>
      </box>
      <box onMouseDown={() => void app.send('/mcp')}>
        <text fg={accent}>
          <b>Connections</b>
        </text>
        {app.servers.map((server) => (
          <text key={server} fg={c.white}>
            <span fg={c.blue}>• </span>
            {clip(server, width - 19)}
            <span fg={c.muted}> Configured</span>
          </text>
        ))}
        {!app.servers.length && <text fg={c.muted}>None configured</text>}
      </box>
      {!!files.size && (
        <box>
          <text fg={accent}>
            <b>Changed files</b>
          </text>
          {[...files].map((f) => (
            <text key={f} fg={c.muted}>
              {f}
            </text>
          ))}
        </box>
      )}
    </scrollbox>
  );
}

function HomeLinks({ app, width, accent }: { app: Client; width: number; accent: string }) {
  const recent = app.tabs
    .filter((t) => t.messageCount > 0)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 3);
  const split = width >= 60 && recent.length > 0;
  const shortcuts = [
    ['ctrl+l', 'All chats', '/sessions'],
    ['ctrl+p', 'Commands', '/help'],
    ['ctrl+o', 'Models', '/model'],
  ];
  return (
    <box width={width} flexDirection="row" justifyContent="space-between" marginTop={1} paddingX={1}>
      {!!recent.length && (
        <box width={split ? width - 29 : width - 2}>
          <text fg={accent}>
            <b>Recent chats</b>
          </text>
          {recent.map((t) => (
            <text key={t.id} fg={c.muted} onMouseDown={() => app.switchTo(t.id)}>
              {clip(t.name, width - (split ? 33 : 6))}
            </text>
          ))}
        </box>
      )}
      {(split || !recent.length) && (
        <box width={24}>
          <text fg={accent}>
            <b>Shortcuts</b>
          </text>
          {shortcuts.map(([key, label, cmd]) => (
            <text key={key} fg={c.muted} onMouseDown={() => void app.send(cmd)}>
              <span fg={c.white}>{key} </span>
              {label}
            </text>
          ))}
        </box>
      )}
    </box>
  );
}

function suggestions(value: string) {
  const mention = mentionAt(value, value.length);
  if (mention)
    return suggestMentions(mention.token)
      .filter((m) => m.enabled)
      .map((m) => ({
        label: m.label,
        hint: m.summary,
        value: value.slice(0, mention.start) + m.label + ' ',
      }));
  if (!/^\/[^\s]*$/.test(value)) return [];
  const q = value.slice(1).toLowerCase();
  return commands
    .filter((cmd) => cmd.name.includes(q) || ('aliases' in cmd && cmd.aliases?.includes(q)))
    .sort((a, b) => Number(b.name.startsWith(q)) - Number(a.name.startsWith(q)))
    .map((cmd) => ({ label: '/' + cmd.name, hint: cmd.summary, value: '/' + cmd.name + ' ' }));
}
function App({ app }: { app: Client }) {
  useSyncExternalStore(app.subscribe, app.snapshot);
  const { width, height } = useTerminalDimensions();
  const renderer = useRenderer();
  const theme = config.get().terminalTheme;
  applyPalette(theme);
  const reportStyle = useMemo(() => syntax(renderer, true), [renderer, theme]);
  useEffect(() => () => reportStyle.destroy(), [reportStyle]);
  const style = useMemo(() => syntax(renderer), [renderer, theme]);
  const s = app.session,
    draft = app.draft,
    cfg = config.get(),
    run = app.current;
  const empty = !s.messages.length;
  const compact = height < 18;
  const accent = s.ecoMode ? '#8FE8AC' : app.mode === 'plan' ? c.warm : c.blue;
  const sidebar = !empty && app.sidebar && width >= 112 ? Math.min(42, Math.floor(width * 0.22)) : 0;
  const gutter = width < 65 ? 1 : 2;
  const space = width - sidebar - 2 * gutter;
  const size = Math.max(10, empty ? Math.min(space, 88) : space);
  const field = useRef<TextareaRenderable>(null);
  const changing = useRef(false);
  // A submitted attachment stays queued until the engine accepts the prompt.
  const submitting = useRef(new Map<string, Set<string>>());
  const pastes = useRef(new Map<string, { start: number; label: string; text: string }[]>());
  const chipState = useRef(new Map<string, Map<string, { start: number; label: string }>>());
  const imageKey = JSON.stringify(s.attachedFiles.filter(isImage));
  const otherFiles = s.attachedFiles.filter((f) => !isImage(f));
  const chipStyle = useMemo(
    () => style.registerStyle('image-chip', { fg: '#111111', bg: '#FFB454', bold: true }),
    [style],
  );

  function rememberChips(input: TextareaRenderable) {
    const snippets: { start: number; label: string; text: string }[] = [];
    const chips = new Map<string, { start: number; label: string }>();
    for (const mark of input.extmarks.getVirtual()) {
      if (mark.data?.paste)
        snippets.push({
          start: mark.start,
          label: input.getTextRange(mark.start, mark.end),
          text: mark.data.paste,
        });
      if (mark.data?.file)
        chips.set(mark.data.file, { start: mark.start, label: input.getTextRange(mark.start, mark.end) });
    }
    if (snippets.length) pastes.current.set(s.id, snippets);
    else pastes.current.delete(s.id);
    chipState.current.set(s.id, chips);
    return chips;
  }
  function edited() {
    const input = field.current;
    if (!input || changing.current || app.session !== s || input.plainText === app.draft) return;
    const before = chipState.current.get(s.id);
    const after = rememberChips(input);
    for (const file of before?.keys() ?? []) {
      if (!after.has(file) && s.attachedFiles.includes(file)) app.drop(file);
    }
    for (const file of after.keys()) {
      if (!s.attachedFiles.includes(file)) {
        try {
          app.attach(file);
        } catch (error) {
          app.info('Attach file', String(error));
        }
      }
    }
    app.setDraft(input.plainText);
  }
  const scroll = useRef<ScrollBoxRenderable>(null);
  useEffect(() => {
    app.jump = (id) => scroll.current?.scrollChildIntoView('prompt-' + id);
    return () => {
      app.jump = undefined;
    };
  }, [app]);
  const [lines, setLines] = useState(1);
  const [tick, animate] = useState(0);
  const [selection, select] = useState(0);
  const [dismissed, dismiss] = useState('');
  const history = useRef({ index: 0, original: '' });
  const busy = app.runs.size > 0;
  const options = useMemo(() => suggestions(draft), [draft]);
  const count = Math.max(0, Math.min(options.length, 10, Math.floor((height - lines) / 2) - 4));
  const menu = count > 0 && dismissed !== draft;
  const cursor = Math.min(selection, options.length - 1);
  const start = Math.max(0, Math.min(cursor - 4, options.length - count));
  const dot = cfg.animationsEnabled ? frames[tick % frames.length] : '•';
  const compaction = (text: string, live: boolean, input?: number, output?: number) => {
    const count = (n: number) =>
      Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n);
    const label = clip(
      [
        live ? dot + ' Compaction' : 'Compaction',
        input != null && count(input) + ' in',
        output != null && count(output) + ' out',
      ]
        .filter(Boolean)
        .join(' · '),
      size,
    );
    const rule = '─'.repeat(Math.max(0, Math.floor((size - label.length - 2) / 2)));
    return (
      <box flexShrink={0} gap={1}>
        <text fg={c.muted} height={1}>
          {rule}
          {rule && ' '}
          {label}
          {rule && ' '}
          {rule}
        </text>
        {!!text && (
          <box paddingX={2}>
            <markdown syntaxStyle={reportStyle} fg={c.white} streaming={live} conceal content={text} />
          </box>
        )}
      </box>
    );
  };
  const elapsed = run ? Date.now() - run.started : 0;
  const meta = ProviderCatalog.get(cfg.activeProvider);
  const model =
    discoveredModel(cfg.activeProvider, cfg.activeModel) ??
    meta?.popularModels.find((m) => m.id === cfg.activeModel);
  const tokens = useMemo(
    () => sessionManager.estimatedContextTokens(s),
    [s, s.messages.length, s.contextStart, s.contextSummary],
  );
  const context =
    '~' +
    tokens.toLocaleString() +
    ' tokens' +
    (model?.contextWindow ? ' · ' + Math.round((tokens * 100) / model.contextWindow) + '%' : '');
  const price = costSummary(s.usage, run?.live.usage);
  const spent =
    price.value === 'Unavailable'
      ? price.unpriced
        ? 'unpriced'
        : '$0.00'
      : (price.label.startsWith('Est') ? '~' : '') + price.value + (price.unpriced ? ' + ?' : '');
  const shortTokens = Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(
    tokens,
  );
  const summary = empty
    ? app.updateNotice
    : sidebar
      ? ''
      : '~' +
        shortTokens +
        (model?.contextWindow ? ' (' + Math.round((tokens * 100) / model.contextWindow) + '%)' : ' tokens') +
        ' · ' +
        spent;
  const cwd = process.cwd().replace(os.homedir(), '~');
  const mode = app.mode === 'build' ? 'Build' : 'Plan';
  const effort = s.ecoMode ? 'Eco' : currentEffort(cfg).toLowerCase();
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => animate((i) => i + 1), cfg.animationsEnabled ? 100 : 1000);
    return () => clearInterval(timer);
  }, [busy, cfg.animationsEnabled]);
  useEffect(() => {
    renderer.setTerminalTitle(empty ? 'Ruqenai' : 'Ruqenai | ' + clip(s.name, 64));
  }, [s.name, empty]);
  useLayoutEffect(() => {
    const input = field.current;
    if (!input) return;
    changing.current = true;
    try {
      if (!run || !s.attachedFiles.length) submitting.current.delete(s.id);
      const previous = chipState.current.get(s.id);
      if (input.plainText !== draft || input.extmarks.getVirtual().some((m) => m.data?.session !== s.id)) {
        input.setText('');
        if (draft) input.insertText(draft);
        for (const { start, label, text } of pastes.current.get(s.id) ?? []) {
          if (draft.includes(label) && input.getTextRange(start, start + label.length) === label) {
            input.extmarks.create({
              start,
              end: start + label.length,
              virtual: true,
              styleId: chipStyle,
              data: { session: s.id, paste: text },
            });
          }
        }
        for (const [file, { start, label }] of previous ?? []) {
          if (
            s.attachedFiles.includes(file) &&
            draft.includes(label) &&
            input.getTextRange(start, start + label.length) === label
          ) {
            input.extmarks.create({
              start,
              end: start + label.length,
              virtual: true,
              styleId: chipStyle,
              data: { file, session: s.id },
            });
          }
        }
      }
      for (const mark of input.extmarks.getVirtual().sort((a, b) => b.start - a.start)) {
        if (mark.data?.file && !s.attachedFiles.includes(mark.data.file)) {
          input.cursorOffset = mark.end;
          input.deleteCharBackward();
        }
      }
      const existing = rememberChips(input);
      for (const file of s.attachedFiles.filter(isImage)) {
        if (existing.has(file) || submitting.current.get(s.id)?.has(file)) continue;
        let n = 1;
        while (input.plainText.includes('[Image ' + n + ']')) n++;
        const label = '[Image ' + n + ']';
        input.insertText(label);
        const end = input.cursorOffset;
        input.extmarks.create({
          start: end - label.length,
          end,
          virtual: true,
          styleId: chipStyle,
          data: { file, session: s.id },
        });
      }
      rememberChips(input);
      if (input.plainText !== draft) app.setDraft(input.plainText);
      setLines(Math.max(1, input.virtualLineCount));
    } finally {
      changing.current = false;
    }
    select(0);
    dismiss('');
  }, [draft, s.id, width, empty, imageKey, !!run, chipStyle]);
  useEffect(() => {
    history.current.index = 0;
  }, [s.id]);

  function pasteLabel(text: string) {
    const lines = text.split(/\r\n|\r|\n/).length - (/[\r\n]$/.test(text) ? 1 : 0);
    if (lines >= 5) return '[Pasted ~' + lines + ' lines]';
    return text.length >= 1000 ? '[Pasted ' + text.length + ' chars]' : '';
  }
  function insert(value: string, files: string[] = []) {
    try {
      if (app.session !== s || app.dialog) return;
      for (const file of files) app.attach(file);
      const input = field.current;
      if (!input || !value) return;
      const label = pasteLabel(value);
      if (!label) return input.insertText(value);
      input.insertText(label);
      const end = input.cursorOffset;
      input.extmarks.create({
        start: end - label.length,
        end,
        virtual: true,
        styleId: chipStyle,
        data: { session: s.id, paste: value },
      });
      rememberChips(input);
      app.setDraft(input.plainText);
    } catch (error) {
      app.info('Attach file', String(error));
    }
  }
  usePaste((e) => {
    if (app.dialog) return;
    const value = new TextDecoder().decode(e.bytes);
    const files = value.length < 4096 ? clipboardPaths(value) : [];
    if (
      files.length &&
      files.length <= 10 &&
      value.length < 4096 &&
      files.every((file) => file.length < 512 && fs.statSync(file, { throwIfNoEntry: false })?.isFile()) &&
      (/^(?:"[^"]+"\s*)+$/.test(value.trim()) || files.length === value.trim().split(/\r?\n/).length)
    ) {
      e.preventDefault();
      insert('', files);
    } else if (pasteLabel(value)) {
      e.preventDefault();
      insert(value);
    }
  });
  function accept(i: number) {
    const option = options[i];
    if (!option) return;
    if (option.label.startsWith('@')) app.setDraft(option.value);
    else {
      app.setDraft('');
      app.choose(option.label.slice(1));
    }
  }
  function expandedDraft() {
    const input = field.current;
    if (!input) return draft;
    let value = input.plainText;
    // Replace from right to left so equal labels and Unicode prefixes keep their positions.
    for (const mark of input.extmarks.getVirtual().sort((a, b) => b.start - a.start)) {
      if (!mark.data?.paste) continue;
      const start = input.editBuffer.cellOffsetToStringIndex(mark.start);
      const end = input.editBuffer.cellOffsetToStringIndex(mark.end);
      value = value.slice(0, start) + mark.data.paste + value.slice(end);
    }
    return value;
  }
  function submit() {
    const value = expandedDraft();
    const command = draft.trimStart().startsWith('/');
    if (!value.trim()) return;
    if (run && !command) return;
    history.current.index = 0;
    if (!command) submitting.current.set(s.id, new Set(s.attachedFiles));
    changing.current = true;
    field.current?.setText('');
    changing.current = false;
    app.setDraft('');
    scroll.current?.scrollTo(Infinity);
    pastes.current.delete(s.id);
    void app.send(value, command);
  }
  function clearDraft() {
    for (const file of chipState.current.get(s.id)?.keys() ?? []) {
      if (s.attachedFiles.includes(file)) app.drop(file);
    }
    app.setDraft('');
  }
  useKeyboard((e) => {
    if (app.dialog) return;
    const k = e.name;
    const ctrl = e.ctrl;
    if (ctrl && k === 'c') {
      const chosen = renderer.getSelection()?.getSelectedText();
      if (chosen) {
        void copyToClipboard(chosen);
        renderer.clearSelection();
      } else if (run) app.stop();
      else if (draft) clearDraft();
      else app.exit();
    } else if (k === 'escape') {
      if (menu) dismiss(draft);
      else if (run) app.stop();
      else if (draft) clearDraft();
    } else if (k === 'tab' && ctrl) app.cycle(e.shift ? -1 : 1);
    else if (k === 'tab' && e.shift) app.toggleMode();
    else if ((e.meta || ctrl) && (k === 'left' || k === 'right') && !draft) app.cycle(k === 'left' ? -1 : 1);
    else if (ctrl && k === 'n') app.newChat();
    else if (ctrl && k === 'w') app.closeTab(s.id);
    else if (ctrl && k === 'g') app.toggleSidebar();
    else if (ctrl && k === 'r') app.toggleDetails();
    else if (ctrl && ['p', 'l', 'o', 't', 'u'].includes(k))
      void app.send(k === 'p' ? '/help' : k === 'l' ? '/sessions' : k === 'o' ? '/model' : '/effort');
    else if (ctrl && (k === 'v' || k === 'y') && process.platform === 'win32') {
      void readWindowsClipboard()
        .then((result) => insert(result.text ?? '', result.files))
        .catch((err) => app.info('Clipboard', String(err)));
    } else if (k === 'pageup' || k === 'pagedown')
      scroll.current?.scrollBy((k === 'pageup' ? -1 : 1) * Math.max(1, height - 10));
    else if (menu && (k === 'up' || k === 'down'))
      select((cursor + (k === 'down' ? 1 : -1) + options.length) % options.length);
    else if (menu && k === 'tab') accept(cursor);
    else if (k === 'tab' && !draft) void app.send('/model');
    else if (k === 'return' || k === 'enter') {
      if (e.shift || e.meta || ctrl) field.current?.insertText('\n');
      else if (menu) accept(cursor);
      else submit();
    } else if (ctrl && k === 'j') field.current?.insertText('\n');
    else if ((k === 'up' || k === 'down') && lines === 1) {
      const h = history.current;
      const prompts = s.messages.filter((m) => m.role === 'user');
      if (!h.index) h.original = expandedDraft();
      h.index = Math.max(0, Math.min(prompts.length, h.index + (k === 'up' ? 1 : -1)));
      app.setDraft(h.index ? prompts.at(-h.index)!.content : h.original);
    } else return;
    e.preventDefault();
  });
  const action = run?.live.tasks?.findLast((t) => t.status === 'in_progress' && t.kind === 'tool');
  const status = run?.controller.signal.aborted
    ? 'Stopping'
    : run?.notice || action?.title || (run?.live.segments?.at(-1)?.kind === 'text' ? 'Writing' : 'Thinking');
  const bar = run
    ? [status, duration(elapsed), stats(run.live, elapsed), 'esc stop'].filter(Boolean).join(' · ')
    : '';
  const hints = empty ? 'shift+tab mode' : 'ctrl+p commands';
  const showLogo = empty && !compact && width >= 35;
  const promptHeight = compact ? 1 : Math.min(lines, Math.max(1, Math.min(7, height - 15)));
  const links = empty && height >= 27 && size >= 32 && lines <= 3 && !s.attachedFiles.length;
  const showHomeFooter = empty && height >= 20;
  return (
    <box flexDirection="column" width="100%" height="100%" backgroundColor={c.ground}>
      <Tabs app={app} width={width} dot={dot} />
      <box flexDirection="row" flexGrow={1} minHeight={0}>
        <box
          flexGrow={1}
          minWidth={0}
          alignItems="center"
          justifyContent={empty ? 'center' : 'flex-end'}
          paddingX={gutter}
          paddingBottom={compact ? 0 : 1}
        >
          {showLogo && (
            <box
              width={size}
              flexDirection="row"
              justifyContent="space-between"
              alignItems="center"
              marginBottom={1}
            >
              <Logo eco={s.ecoMode} />
              {size >= 60 && <Skyline motion={cfg.animationsEnabled} width={size - 36} eco={!!s.ecoMode} />}
            </box>
          )}
          {!empty && (
            <scrollbox
              key={s.id}
              ref={scroll}
              width="100%"
              flexGrow={1}
              minHeight={0}
              stickyScroll
              stickyStart="bottom"
              scrollX={false}
              contentOptions={{ gap: 1, paddingY: 1 }}
              scrollbarOptions={{ visible: false }}
            >
              {s.messages.map((m) => {
                const report = s.reports?.[m.id];
                return (
                  <Fragment key={m.id}>
                    <Message
                      actions={() => app.actions(m)}
                      message={m}
                      style={style}
                      expanded={app.expanded}
                    />
                    {report && compaction(report.text, false, report.input, report.output)}
                  </Fragment>
                );
              })}
              {run && <Message message={{ ...run.live }} style={style} expanded={app.expanded} live />}
              {!sidebar && <Tasks app={app} />}
              {app.compactErrors.has(s.id) && <text fg={c.error}>{app.compactErrors.get(s.id)}</text>}
              {run?.compacting && !run.controller.signal.aborted && compaction(run.summary ?? '', true)}
            </scrollbox>
          )}
          <box width={size} flexShrink={0} zIndex={3}>
            {menu && (
              <box
                position="absolute"
                bottom="100%"
                width="100%"
                height={count}
                backgroundColor={c.panel}
                zIndex={4}
                onMouseScroll={(e) =>
                  select(
                    Math.max(
                      0,
                      Math.min(options.length - 1, cursor + (e.scroll?.direction === 'up' ? -1 : 1)),
                    ),
                  )
                }
              >
                {options.slice(start, start + count).map((o, i) => {
                  const n = i + start,
                    active = n === cursor;
                  const col = Math.min(24, Math.max(14, Math.floor(size / 4)));
                  return (
                    <box
                      key={o.label}
                      flexDirection="row"
                      height={1}
                      backgroundColor={active ? c.active : c.panel}
                      onMouseDown={() => accept(n)}
                    >
                      <text fg={accent}>{active ? '▏ ' : '  '}</text>
                      <box width={col}>
                        <text fg={c.white}>{clip(o.label, col - 1)}</text>
                      </box>
                      <text fg={active ? c.white : c.muted}>{clip(o.hint, size - col - 4)}</text>
                    </box>
                  );
                })}
              </box>
            )}

            <box
              border={['left']}
              borderColor={accent}
              backgroundColor={s.ecoMode ? '#101B15' : c.input}
              paddingX={2}
              paddingY={compact ? 0 : 1}
              gap={compact ? 0 : 1}
            >
              {!!otherFiles.length && (
                <text fg={accent} onMouseDown={() => void app.send('/drop')}>
                  {clip(otherFiles.map((f) => '[ ' + path.basename(f) + ' ]').join(' '), size - 6)}
                </text>
              )}
              <box flexDirection="row" gap={1}>
                <textarea
                  flexGrow={1}
                  minWidth={0}
                  ref={field}
                  focused={!app.dialog}
                  height={promptHeight}
                  wrapMode="word"
                  textColor={c.white}
                  focusedTextColor={c.white}
                  cursorColor={accent}
                  focusedBackgroundColor="transparent"
                  backgroundColor="transparent"
                  placeholder={
                    app.mode === 'plan'
                      ? 'What should we plan?'
                      : empty
                        ? 'What are we building?'
                        : 'Send a follow-up…'
                  }
                  placeholderColor={c.muted}
                  syntaxStyle={style}
                  onContentChange={edited}
                />
              </box>
              <box height={1} flexDirection="row" gap={1}>
                <text fg={accent} onMouseDown={() => app.toggleMode()}>
                  <b>{mode}</b>
                  <span fg={c.muted}> ·</span>
                </text>
                <text fg={c.white} onMouseDown={() => void app.send('/model')}>
                  {clip(model?.name || cfg.activeModel, Math.max(4, size - 27 - (size >= 60 ? 17 : 0)))}
                </text>
                {size >= 60 && (
                  <text fg={c.muted} onMouseDown={() => void app.send('/provider')}>
                    {clip(meta?.name ?? cfg.activeProvider, 16)}
                  </text>
                )}
                {!!effort && (
                  <text
                    fg={s.ecoMode ? accent : '#FFB454'}
                    onMouseDown={() => void app.send(s.ecoMode ? '/eco off' : '/effort')}
                  >
                    <span fg={c.muted}>· </span>
                    <b>{effort}</b>
                  </text>
                )}
              </box>
            </box>
            <box flexDirection="row" height={1} marginTop={compact ? 0 : 1} justifyContent="space-between">
              {run ? (
                <text fg={accent} onMouseDown={() => app.stop()}>
                  {dot} {clip(bar, size - summary.length - 5)}{' '}
                  <span fg={c.muted}>{clip(summary, size - 5)}</span>
                </text>
              ) : (
                <>
                  <text fg={c.muted} onMouseDown={() => void app.send('/workspace')}>
                    {clip(cwd, size - hints.length - summary.length - 5)}
                  </text>
                  <text fg={c.muted} onMouseDown={() => (empty ? app.toggleMode() : void app.send('/help'))}>
                    {summary && <span fg={c.muted}>{clip(summary, size - hints.length - 3)} </span>}
                    {hints}
                  </text>
                </>
              )}
            </box>
          </box>
          {links && <HomeLinks app={app} width={size} accent={accent} />}
        </box>
        {!!sidebar && (
          <Sidebar
            app={app}
            width={sidebar}
            context={context + '\n' + spent + ' spent'}
            fraction={model?.contextWindow ? tokens / model.contextWindow : undefined}
          />
        )}
      </box>
      {showHomeFooter && (
        <box
          height={1}
          backgroundColor={c.panel}
          flexDirection="row"
          paddingX={2}
          justifyContent="space-between"
        >
          <text fg={c.muted} onMouseDown={() => void app.send('/mcp')}>
            {app.servers.length} MCP
          </text>
          {width >= 55 && (
            <text fg={c.muted} onMouseDown={() => void app.send('/mode')}>
              {cfg.permissionMode === 'full'
                ? 'Full access'
                : cfg.permissionMode === 'approve'
                  ? 'Approve for me'
                  : 'Ask permission'}
            </text>
          )}
          <text fg={c.muted}>ruqenai {installedVersion}</text>
        </box>
      )}
      {app.dialog && <Panel key={app.dialogId} dialog={app.dialog} close={app.close} execute={app.execute} />}
    </box>
  );
}

export async function launch(lan = false) {
  if (lan) await startLanHost();
  const renderer = await createCliRenderer({
    exitOnCtrlC: false,
    useMouse: true,
    autoFocus: false,
    backgroundColor: c.ground,
    selectionBg: c.active,
    selectionFg: c.white,
    screenMode: 'alternate-screen',
  });
  const app = new Client(() => renderer.destroy());
  renderer.once('destroy', () => {
    app.dispose();
    void stopLanHost();
  });
  createRoot(renderer).render(<App app={app} />);
}
