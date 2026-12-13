import path from 'node:path';
import fs from 'node:fs';
import {
  sessionManager as sessions,
  SessionManager,
  workspaceKey,
  type SavedSession,
} from '../src/agent/context.js';
import { AgentEngine, type EngineCallbacks } from '../src/agent/engine.js';
import { acquireChatLock } from '../src/agent/chatLock.js';
import { permissionManager, type PermissionRequest } from '../src/agent/permissions.js';
import { configManager as config } from '../src/config/settings.js';
import { commandGroups, canonicalCommand, type CommandView } from '../src/commands/catalog.js';
import { palettes } from './theme.js';
import { copyToClipboard, SlashCommandRouter as router } from '../src/commands/router.js';
import { checkForUpdate, installedVersion, canInstallUpdate, installUpdate } from '../src/updates.js';
import type { ChatMessage } from '../src/types/index.js';
import { mcpClient } from '../src/mcp/client.js';
import { row, type Dialog } from './dialog.js';
import { connections, models, provider } from './providers.js';
import { currentEffort, efforts, rememberModels } from '../src/providers/efforts.js';
import { ProviderManager } from '../src/providers/manager.js';

const aliases: Record<string, string> = {
  connect: 'provider',
  models: 'model',
  mcps: 'mcp',
  session: 'sessions',
  settings: 'config',
  thinking: 'effort',
};
export const commands = [
  ...commandGroups
    .flatMap((g) => g.commands)
    .map((cmd) => (cmd.name === 'model' ? { ...cmd, name: 'models' } : cmd)),
  ...Object.entries(aliases)
    .filter(([name]) => name !== 'models')
    .map(([name, target]) => ({
      name,
      summary: 'Alias for /' + target,
      prefill: false,
    })),
  { name: 'theme', summary: 'Choose terminal colors' },
  { name: 'messages', summary: 'Find a prompt and open its actions' },
  { name: 'autoupdate', summary: 'Toggle automatic npm updates' },
  { name: 'context', summary: 'View chat usage and cost' },
  { name: 'sidebar', summary: 'Toggle chat details' },
  { name: 'rename', summary: 'Rename this chat' },
  { name: 'delete', summary: 'Delete this chat after confirmation' },
  { name: 'details', summary: 'Expand or collapse activity' },
  { name: 'agent', summary: 'Switch Build or Plan' },
  { name: 'permissions', summary: 'Select a permission profile' },
].sort((a, b) => a.name.localeCompare(b.name));

type Run = {
  session: SavedSession;
  controller: AbortController;
  started: number;
  live: ChatMessage;
  notice: string;
  compacting: boolean;
  summary?: string;
};
const modes = { ask: 'Ask permission', approve: 'Approve for me', full: 'Full access' } as const;
export class Client {
  mode: 'build' | 'plan' = 'build';
  expanded = false;
  dialog?: Dialog;
  dialogId = 0;
  runs = new Map<string, Run>();
  compactErrors = new Map<string, string>();
  drafts = new Map<string, string>();
  tabs: ReturnType<typeof SessionManager.listAll> = [];
  servers: string[] = [];
  unread = new Set<string>();
  private fresh = new Set<string>();
  private queue: Dialog[] = [];
  private pending?: Dialog;
  private permission?: Dialog;
  private closing = false;
  private refreshTimer?: NodeJS.Timeout;
  private unsubscribe: () => void;
  private listeners = new Set<() => void>();
  version = 0;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.version;
  changed = () => {
    this.version++;
    for (const listener of this.listeners) listener();
  };
  private schedule = () => {
    this.refreshTimer ??= setTimeout(() => {
      this.refreshTimer = undefined;
      this.changed();
    }, 32);
  };
  get session() {
    return sessions.getSession();
  }
  get current() {
    return this.runs.get(this.session.id);
  }
  get draft() {
    return this.drafts.get(this.session.id) ?? '';
  }
  get sidebar() {
    return config.get().terminalSidebar === true;
  }
  constructor(private quit: () => void) {
    this.newChat();
    void this.startupUpdate();
    if (config.get().activeProvider === 'ollama')
      void ProviderManager.discoverModels('ollama')
        .then((result) => {
          rememberModels(result.models);
          this.changed();
        })
        .catch(() => {});
    permissionManager.setRequestListener((p) => this.permissionChanged(p));
    this.unsubscribe = sessions.onExternalChange(() => {
      if (!this.current && !this.fresh.has(this.session.id)) sessions.switchSession(this.session.id);
      this.refresh();
    });
  }
  private visibleHere(workspace?: string) {
    return config.get().terminalAllChats === true || workspaceKey(workspace) === workspaceKey(process.cwd());
  }
  refresh() {
    const order = SessionManager.getOrder();
    const priority = (id: string) => (order.includes(id) ? order.indexOf(id) : Number.MAX_SAFE_INTEGER);
    this.tabs = SessionManager.listAll()
      .filter((t) => this.visibleHere(t.workspace) && !t.hidden && (t.messageCount || t.id === this.session.id))
      .sort((a, b) => priority(a.id) - priority(b.id));
    for (const s of [...Array.from(this.runs.values(), (r) => r.session), this.session]) {
      if (this.visibleHere(s.workspace) && !this.tabs.some((t) => t.id === s.id))
        this.tabs.push({ ...s, hidden: false, messageCount: s.messages.length });
    }
    try {
      this.servers = mcpClient.listServers().map((s) => s.name);
    } catch {
      this.servers = [];
    }
    this.changed();
  }
  setDraft(text: string) {
    this.drafts.set(this.session.id, text);
    this.changed();
  }
  private discard(s: SavedSession) {
    if (!this.fresh.has(s.id) || s.messages.length || this.runs.has(s.id)) return;
    this.drafts.delete(s.id);
    this.fresh.delete(s.id);
  }
  newChat() {
    this.discard(this.session);
    sessions.startFreshSession();
    this.fresh.add(this.session.id);
    this.refresh();
  }
  switchTo(id: string) {
    const previous = this.session;
    if (id === previous.id) return;
    const run = this.runs.get(id);
    const target = run?.session ?? sessions.getSavedSession(id);
    if (!target || !this.visibleHere(target.workspace)) return this.info('Chats', 'Chat unavailable in this folder.');
    if (run) sessions.focusSession(run.session);
    else if (!sessions.switchSession(id)) return this.info('Chats', 'This chat is no longer available.');
    this.discard(previous);
    if (this.session.hidden) sessions.editSession(id, { hidden: false });
    this.unread.delete(id);
    this.refresh();
  }
  cycle(step: number) {
    const i = this.tabs.findIndex((t) => t.id === this.session.id);
    if (this.tabs.length > 1) this.switchTo(this.tabs[(i + step + this.tabs.length) % this.tabs.length].id);
  }
  moveTab(from: string, to: string) {
    const ids = this.tabs.map((t) => t.id);
    if (from === to || !ids.includes(from) || !ids.includes(to)) return;
    const dest = ids.indexOf(to);
    ids.splice(ids.indexOf(from), 1);
    ids.splice(dest, 0, from);
    SessionManager.setOrder([
      ...ids.filter((id) => !this.fresh.has(id)),
      ...SessionManager.getOrder().filter((id) => !ids.includes(id)),
    ]);
    this.refresh();
  }
  manage(id = this.session.id) {
    if (this.fresh.has(id)) {
      if (id === this.session.id) this.closeTab(id);
      return;
    }
    const title = this.tabs.find((t) => t.id === id)?.name ?? 'Chat';
    this.show({
      title,
      rows: [
        row('Rename', () => this.rename(id)),
        row('Close tab', () => this.closeTab(id), 'Keep in history'),
        row('Delete chat', () => this.confirmDelete(id)),
      ],
    });
  }
  private confirmDelete(id: string, fromHistory = false) {
    if (this.fresh.has(id))
      return this.info('New chat', 'This chat has not been saved. Switch tabs to discard it.');
    if (this.runs.has(id))
      return this.info('Chat is working', 'Open this chat and press Esc to stop it before deleting it.');
    const saved = sessions.getSavedSession(id);
    if (!saved) return this.info('Chats', 'This chat is no longer available.');
    const back = () => {
      if (fromHistory) this.view({ kind: 'sessions' });
    };
    this.show({
      title: 'Delete this chat permanently?',
      body: [saved.name, new Date(saved.updatedAt).toLocaleString(), saved.workspace]
        .filter(Boolean)
        .join('\n'),
      cancel: back,
      rows: [
        row('Cancel', back),
        row('Delete permanently', () => {
          this.closeTab(id, true);
          if (!this.dialog) back();
        }),
      ],
    });
  }
  rename(id = this.session.id) {
    if (this.fresh.has(id)) return this.info('Rename', 'Send a message first.');
    this.show({
      title: 'Rename chat',
      field: 'Title',
      initial: this.tabs.find((t) => t.id === id)?.name,
      submit: (name) => {
        if (!name || !sessions.editSession(id, { name }, this.runs.get(id)?.session))
          throw new Error('Could not rename chat.');
        this.refresh();
      },
    });
  }
  closeTab(id: string, remove = false) {
    if (this.runs.has(id)) return this.info('Chat is working', 'Stop this turn with Esc before closing it.');
    if (
      !this.fresh.has(id) &&
      !(remove ? SessionManager.deleteSession(id) : sessions.editSession(id, { hidden: true }))
    )
      return this.info('Chats', 'Could not update this chat.');
    this.drafts.delete(id);
    this.unread.delete(id);
    if (this.session.id === id) {
      const other = this.tabs.find(
        (t) => t.id !== id && (this.runs.has(t.id) || sessions.getSavedSession(t.id)),
      );
      if (other) this.switchTo(other.id);
      else this.newChat();
    } else this.refresh();
  }

  show = (d: Dialog) => {
    if (this.dialog === this.pending && this.pending) {
      this.queue.push(d);
      return;
    }
    this.dialog = d;
    this.dialogId++;
    this.changed();
  };
  info = (title: string, body: string) => this.show({ title, body });
  private advance() {
    this.dialog = this.pending = this.queue.shift();
    this.dialogId++;
    this.changed();
  }
  close = () => {
    const d = this.dialog;
    this.advance();
    d?.cancel?.();
  };
  execute = async (fn: () => unknown) => {
    this.advance();
    try {
      await fn();
    } catch (error) {
      this.info('Ruqenai', error instanceof Error ? error.message : String(error));
    }
    this.changed();
  };
  private ask(d: Dialog) {
    this.queue.push(d);
    if (!this.pending) this.advance();
  }
  private dismiss(d: Dialog) {
    if (this.dialog === d) this.advance();
    this.queue = this.queue.filter((q) => q !== d);
  }
  private permissionChanged(request: PermissionRequest | null) {
    if (this.permission) this.dismiss(this.permission);
    this.permission = undefined;
    if (!request) return;
    const decide = request.onDecide;
    const owner = Array.from(this.runs.values()).find((r) => r.controller.signal === request.signal);
    this.permission = {
      permission: true,
      title: 'Permission required · ' + (owner?.session.name ?? request.type),
      body: request.description + '\n' + request.target,
      cancel: () => decide(false),
      rows: [
        row('Deny', () => decide(false), 'N'),
        row('Allow once', () => decide(true), 'Y'),
        ...(request.rememberScope
          ? [row('Always allow', () => decide(true, true), 'A · ' + request.rememberScope)]
          : []),
      ],
    };
    this.ask(this.permission);
  }
  toggleSidebar() {
    config.update({ terminalSidebar: !this.sidebar });
    this.changed();
  }
  toggleMode() {
    this.mode = this.mode === 'build' ? 'plan' : 'build';
    this.changed();
  }
  toggleDetails() {
    this.expanded = !this.expanded;
    this.changed();
  }
  stop() {
    this.current?.controller.abort();
    this.changed();
  }
  exit() {
    this.closing = true;
    for (const run of this.runs.values()) run.controller.abort();
    if (!this.runs.size) this.quit();
  }
  dispose() {
    for (const run of this.runs.values()) run.controller.abort();
    clearTimeout(this.refreshTimer);
    permissionManager.setRequestListener();
    this.unsubscribe();
  }
  attach(file: string) {
    const target = path.resolve(file.replace(/^["']|["']$/g, ''));
    if (!fs.statSync(target, { throwIfNoEntry: false })?.isFile())
      throw new Error('File not found · ' + target);
    const s = this.session;
    if (s.attachedFiles.includes(target)) return;
    if (s.attachedFiles.length >= 10) throw new Error('Attach up to ten files.');
    if (this.fresh.has(s.id)) s.attachedFiles.push(target);
    else sessions.attachFile(target);
    this.changed();
  }
  drop(file: string) {
    const s = this.session;
    if (this.fresh.has(s.id)) s.attachedFiles = s.attachedFiles.filter((f) => f !== file);
    else sessions.dropFile(file);
    this.changed();
  }
  choose(name: string, fill = false) {
    const cmd = commands.find((c) => c.name === name);
    if (fill || (cmd && 'prefill' in cmd && cmd.prefill)) this.setDraft('/' + name + ' ');
    else void this.send('/' + name);
  }
  private view(view: CommandView): void | Promise<void> {
    const cfg = config.get();
    switch (view.kind) {
      case 'commands':
        return this.show({
          title: 'Commands',
          search: true,
          rows: commands.map((cmd) => row('/' + cmd.name, () => this.choose(cmd.name), cmd.summary)),
        });
      case 'providers':
        return connections(this.show);
      case 'provider-setup':
        return provider(this.show, view.providerId);
      case 'models':
        return models(this.show, view.providerId);
      case 'effort': {
        const levels = efforts(cfg.activeProvider, cfg.activeModel, cfg.maxTokens);
        if (!levels.length)
          return this.info(
            'Reasoning effort',
            'No adjustable effort is available for this model through this provider.',
          );
        return this.show({
          title: 'Reasoning effort',
          rows: levels.map((level) =>
            row(level, () => this.send('/effort ' + level), level === currentEffort(cfg) ? 'Selected' : ''),
          ),
        });
      }
      case 'permissions':
        return this.show({
          title: 'Permissions',
          rows: Object.entries(modes).map(([id, label]) =>
            row(label, () => this.send('/mode ' + id), cfg.permissionMode === id ? 'Selected' : id),
          ),
        });
      case 'host':
        return this.show({
          title: 'LAN host',
          rows: ['on', 'off'].map((value) => row('Turn ' + value, () => this.send('/host ' + value))),
        });
      case 'sessions':
        return this.show({
          title: config.get().terminalAllChats ? 'All chats' : 'Chats · ' + (path.basename(process.cwd()) || process.cwd()),
          search: true,
          rows: [
            row('+ New chat', () => this.newChat()),
            ...SessionManager.listAll()
              .filter((t) => this.visibleHere(t.workspace))
              .map((t) => ({
                ...row(
                  t.name,
                  () => this.switchTo(t.id),
                  new Date(t.updatedAt).toLocaleDateString(),
                  t.hidden ? 'Closed' : 'Recent',
                ),
                remove: () => this.confirmDelete(t.id, true),
              })),
          ],
        });
      case 'workspace':
        return this.show({
          title: 'Change workspace',
          field: 'Folder path',
          initial: process.cwd(),
          submit: (dir) => this.send('/cd ' + dir),
        });
      case 'settings':
        return this.show({
          title: 'Settings',
          search: true,
          rows: [
            row('Provider', () => connections(this.show), cfg.activeProvider),
            row('Theme', () => this.theme(), cfg.terminalTheme ?? 'Black', 'Appearance'),
            row(
              'Automatic updates',
              () => this.send('/autoupdate'),
              cfg.terminalAutoUpdate === false ? 'Off' : 'On',
            ),
            row('Model', () => models(this.show), cfg.activeModel),
            row('Permissions', () => this.view({ kind: 'permissions' }), modes[cfg.permissionMode]),
            row(
              'Reasoning effort',
              () => this.view({ kind: 'effort' }),
              currentEffort(cfg) || 'Provider default',
            ),
            row('Chat sidebar', () => this.toggleSidebar(), this.sidebar ? 'On' : 'Off'),
            row('Eco mode', () => this.send('/eco'), this.session.ecoMode ? 'On' : 'Off'),
            row('Animations', () => this.send('/animations'), cfg.animationsEnabled ? 'On' : 'Off'),
            row(
              'Current folder only',
              () => {
                if (this.runs.size) return this.info('Chats', 'Wait for running chats before changing the folder filter.');
                config.update({ terminalAllChats: !cfg.terminalAllChats });
                if (!this.visibleHere(this.session.workspace)) return this.newChat();
                this.refresh();
              },
              cfg.terminalAllChats ? 'Off' : 'On',
            ),
            row(
              'Automatic compaction',
              () => config.update({ autoCompact: !cfg.autoCompact }),
              cfg.autoCompact ? 'On' : 'Off',
            ),
            row('Change workspace', () => this.view({ kind: 'workspace' }), process.cwd()),
            row('Show configuration', () => this.send('/config show')),
          ],
        });
      case 'update':
        return this.update();
    }
  }
  updateNotice = '';
  jump?: (id: string) => void;
  private async startupUpdate() {
    try {
      const latest = await checkForUpdate();
      if (!latest || this.closing) return;
      this.updateNotice = 'Update ' + latest + ' · /update';
      if (config.get().terminalAutoUpdate !== false && (await canInstallUpdate())) {
        this.updateNotice = 'Installing ' + latest + '…';
        this.changed();
        if (await installUpdate(latest)) this.updateNotice = 'Updated · restart Ruqenai';
      }
      this.changed();
    } catch {
      if (this.updateNotice) {
        this.updateNotice = 'Update failed · /update';
        this.changed();
      }
    }
  }
  theme() {
    this.show({
      title: 'Theme',
      search: true,
      rows: Object.keys(palettes).map((name) =>
        row(
          name,
          () => config.update({ terminalTheme: name }),
          name === (config.get().terminalTheme ?? 'Black') ? 'Selected' : '',
        ),
      ),
    });
  }
  actions(message: ChatMessage) {
    const session = this.session;
    const index = session.messages.indexOf(message);
    if (index < 0) return;
    this.show({
      title: 'Message actions',
      search: true,
      field: 'Search actions',
      rows: [
        row('Jump to', () => this.jump?.(message.id), 'View message in chat'),
        row(
          'Revert',
          () =>
            this.show({
              title: 'Revert from this message?',
              body:
                'Remove this prompt and later replies and restore tracked edits. Shell changes cannot be restored.\n\n' +
                message.content.slice(0, 200),
              rows: [
                row('Cancel', () => {}),
                row('Revert messages and edits', async () => {
                  if (this.current || this.session !== session || this.mode === 'plan')
                    throw new Error('Revert requires an idle Build chat.');
                  await sessions.revertPrompt(message.id);
                  this.setDraft(message.content);
                  this.refresh();
                }),
              ],
            }),
          'Undo messages and tracked edits',
        ),
        row(
          'Copy',
          async () => {
            if (!(await copyToClipboard(message.content))) throw new Error('Clipboard unavailable.');
          },
          'Copy message text',
        ),
        row(
          'Fork',
          () => {
            if (this.session !== session) return;
            sessions.forkBranch('branch-' + Date.now(), index);
            this.setDraft(message.content);
            this.refresh();
          },
          'New chat from here',
        ),
      ],
    });
  }
  private async update() {
    const latest = await checkForUpdate();
    if (!latest) return this.info('Updates', 'Ruqenai ' + installedVersion + ' is up to date.');
    const install = await canInstallUpdate();
    this.show({
      title: 'Release ' + latest,
      body: 'Current version ' + installedVersion + '\n npm install -g ruqenai@' + latest,
      rows: install
        ? [
            row('Install update', async () =>
              this.info(
                'Update',
                (await installUpdate(latest)) ? 'Restart Ruqenai.' : 'Installation failed.',
              ),
            ),
          ]
        : undefined,
    });
  }

  async send(text: string, allowCommand = true): Promise<void> {
    if (this.closing || !text.trim()) return;
    const session = this.session;
    const { id } = session;
    const parsed = allowCommand ? text.trim().match(/^\/(\S*)\s*([\s\S]*)$/) : null;
    const name = parsed?.[1].toLowerCase() ?? '';
    const arg = parsed?.[2].trim() ?? '';
    const cmd = canonicalCommand(Object.hasOwn(aliases, name) ? aliases[name] : name);
    let input = parsed ? '/' + (name === 'rewind' ? 'rewind' : cmd) + (arg ? ' ' + arg : '') : text;
    try {
      if (parsed) {
        if (cmd === 'theme') return this.theme();
        if (cmd === 'context') return this.send('/usage');
        if (cmd === 'messages')
          return this.show({
            title: 'Messages',
            search: true,
            rows: session.messages
              .filter((m) => m.role === 'user')
              .reverse()
              .map((m) => row(m.content, () => this.actions(m))),
          });
        if (cmd === 'autoupdate') {
          const enabled = arg ? arg === 'on' : config.get().terminalAutoUpdate === false;
          config.update({ terminalAutoUpdate: enabled });
          this.changed();
          return;
        }
        if (!cmd) return this.view({ kind: 'commands' });
        if (cmd === 'model' && (!arg || arg === 'all')) return await models(this.show, arg || undefined);
        if (cmd === 'effort') {
          const cfg = config.get();
          const levels = efforts(cfg.activeProvider, cfg.activeModel, cfg.maxTokens);
          const level = levels.find((l) => l.toLowerCase() === arg.toLowerCase());
          if (!level && arg.toLowerCase() !== 'ultracode') return this.view({ kind: 'effort' });
          if (level)
            input =
              '/effort ' +
              (level === 'Max' ? 'XHigh' : level === 'Minimal' ? 'Off' : level === 'On' ? 'High' : level);
        }
        if (cmd === 'exit') return this.exit();
        if (cmd === 'new') return this.newChat();
        if (cmd === 'sessions') return arg ? this.switchTo(arg) : this.view({ kind: 'sessions' });
        if (cmd === 'sidebar') return this.toggleSidebar();
        if (cmd === 'agent') return this.toggleMode();
        if (cmd === 'details') return this.toggleDetails();
        if (cmd === 'permissions') return this.view({ kind: 'permissions' });
        if (cmd === 'rename') return this.rename();
        if (cmd === 'delete') return this.confirmDelete(id);
        if (cmd === 'provider' && !arg) return connections(this.show);
        if (cmd === 'provider' && arg.toLowerCase() === 'tinyfish') return provider(this.show, 'tinyfish');
        if (cmd === 'help' && !arg) return this.view({ kind: 'commands' });
        if (cmd === 'help' && arg === 'all')
          return this.info('Commands', commands.map((c) => '/' + c.name + '   ' + c.summary).join('\n'));
        if (cmd === 'attach')
          return arg
            ? this.attach(arg)
            : this.show({ title: 'Attach file', field: 'Path to file', submit: (v) => this.attach(v) });
        if (cmd === 'drop') {
          if (arg) return this.drop(path.resolve(arg.replace(/^["']|["']$/g, '')));
          return this.show({
            title: 'Remove attachment',
            rows: session.attachedFiles.map((f) => row(path.basename(f), () => this.drop(f))),
          });
        }
        if (['cd', 'workspace'].includes(cmd) && arg && this.runs.size)
          throw new Error('Wait for running chats before switching workspace.');
        if (
          this.mode === 'plan' &&
          (['run', 'editor', 'init', 'undo', 'export'].includes(cmd) ||
            (cmd === 'tools' && /^run\s/i.test(arg)) ||
            (cmd === 'mcp' && /\s/.test(arg)) ||
            (cmd === 'skills' && /^create\s/i.test(arg)))
        )
          throw new Error('Press Shift+Tab to switch to Build before using this action.');
        if (cmd === 'eco' && this.fresh.has(id)) {
          session.ecoMode = arg ? ['true', 'on'].includes(arg.toLowerCase()) : !session.ecoMode;
          this.refresh();
          return;
        }
        if (this.fresh.has(id) && ['clear', 'cleartasks', 'fork', 'compact', 'undo'].includes(cmd))
          return this.info('New chat', 'Send a message first.');
        if (cmd === 'clear' && !this.current)
          return this.show({
            title: 'Clear this conversation?',
            rows: [
              row('Cancel', () => {}),
              row('Clear messages', () => {
                sessions.clearConversation();
                this.refresh();
              }),
            ],
          });
      }
      if (this.current)
        throw new Error('This chat is still working. Press Esc to stop it or start another chat.');
      const release = acquireChatLock('cli');
      if (!release) throw new Error('A phone reply is still active.');
      const controller = new AbortController();
      const signal = controller.signal;
      const run: Run = {
        session,
        controller,
        started: Date.now(),
        compacting: cmd === 'compact',
        notice: cmd === 'compact' ? 'Compacting context…' : cmd === 'model' ? 'Loading models…' : '',
        live: { id: 'live-' + id, role: 'assistant', content: '', timestamp: Date.now() },
      };
      this.compactErrors.delete(id);
      this.runs.set(id, run);
      this.changed();
      const callbacks: EngineCallbacks = {
        client: 'opentui',
        onUserMessage: () => {
          this.fresh.delete(id);
          this.refresh();
        },
        onSendRejected: () => {
          if (!this.drafts.get(id)) this.drafts.set(id, text);
        },
        onSummary: (text) => {
          run.summary = text;
          this.schedule();
        },
        onCompaction: (active) => {
          run.compacting = active;
          this.changed();
        },
        onNotice: (notice) => {
          run.notice = notice;
          if (notice && !notice.startsWith('Compacting')) {
            setTimeout(() => {
              if (this.runs.get(id) === run && run.notice === notice) {
                run.notice = '';
                this.changed();
              }
            }, 4000).unref();
          }
          this.schedule();
        },
        onTaskUpdate: (tasks) => {
          if (tasks.some((t) => t.kind === 'plan')) run.live.planUpdated = true;
          run.live.tasks = tasks;
          this.schedule();
        },
        onTranscriptUpdate: (segments) => {
          run.live.segments = segments;
          this.schedule();
        },
        onUsageUpdate: (usage) => {
          run.live.usage = usage;
          this.schedule();
        },
        onQuestion: (q) =>
          new Promise((resolve) => {
            let d: Dialog;
            const cancel = () => {
              this.dismiss(d);
              resolve(undefined);
            };
            const answer = (value?: string) => {
              signal.removeEventListener('abort', cancel);
              resolve(value);
            };
            d = {
              title: session.name,
              body: q.question,
              cancel: () => answer(),
              rows: [
                ...q.choices.map((value) => row(value, () => answer(value))),
                row('Skip question', () => answer()),
                row('Write your own answer', () => {
                  d = {
                    title: 'Your answer',
                    body: q.question,
                    field: 'Type a reply',
                    submit: answer,
                    cancel: () => answer(),
                  };
                  this.ask(d);
                }),
              ],
            };
            if (signal.aborted) return answer();
            signal.addEventListener('abort', cancel, { once: true });
            this.ask(d);
          }),
      };
      try {
        if (!parsed) await AgentEngine.execute(text, callbacks, { signal, mode: this.mode });
        else {
          const result = await router.handle(input, signal, callbacks, this.mode);
          if (!result.handled)
            throw new Error('Unknown command /' + name + '. Press Ctrl+P to browse commands.');
          if (
            (cmd === 'cd' || cmd === 'workspace') &&
            arg &&
            this.session !== session &&
            !sessions.getSavedSession(this.session.id)
          ) {
            this.fresh.add(this.session.id);
          }
          if (result.prefill) this.setDraft(result.prefill);
          if (result.view) await this.view(result.view);
          if (cmd === 'compact' && result.error)
            this.compactErrors.set(id, result.output || 'Compaction failed.');
          else if (result.output && !result.quiet && cmd !== 'compact') this.info('/' + cmd, result.output);
        }
      } finally {
        this.runs.delete(id);
        release();
        if (this.session.id !== id) {
          this.discard(session);
          if (!parsed) this.unread.add(id);
        }
        this.refresh();
        if (this.closing && !this.runs.size) this.quit();
      }
    } catch (error) {
      if (!parsed && this.session.id === id && !this.drafts.get(id)) this.drafts.set(id, text);
      if (cmd === 'compact') {
        this.compactErrors.set(id, error instanceof Error ? error.message : String(error));
        this.changed();
        return;
      }
      this.info('Ruqenai', error instanceof Error ? error.message : String(error));
    }
  }
}
