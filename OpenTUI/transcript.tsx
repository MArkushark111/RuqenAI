/** @jsxImportSource @opentui/react */
import { memo, useState } from 'react';
import { useTerminalDimensions } from '@opentui/react';
import type { SyntaxStyle } from '@opentui/core';
import type { ChatMessage, TaskItem, TranscriptSegment } from '../src/types/index.js';
import { color as c, duration } from './theme.js';

export function stats(message: ChatMessage, ms: number) {
  const usage = message.usage;
  const characters =
    message.segments?.reduce((sum, s) => sum + ('text' in s ? s.text.length : 0), 0) ??
    message.content.length + (message.reasoningContent?.length ?? 0);
  const output = usage?.outputTokens ?? Math.ceil(characters / 4);
  const total = usage?.totalTokens ?? message.tokens;
  const prefix = usage?.outputTokens == null ? '~' : '';
  const count =
    total != null
      ? total.toLocaleString() + ' tokens'
      : output
        ? prefix + output.toLocaleString() + ' output tokens'
        : '';
  const rate = output && ms > 0 ? prefix + ((output * 1000) / ms).toFixed(1) + ' tok/s' : '';
  return [count, rate].filter(Boolean).join(' · ');
}

type Event = Extract<TranscriptSegment, { kind: 'reasoning' }> | TaskItem;
function group(message: ChatMessage) {
  const parts: (TranscriptSegment | Event[])[] = [];
  const tasks = new Map(message.tasks?.map((t) => [t.id, t]));
  function add(event?: Event) {
    if (!event || event.kind === 'plan') return;
    const tail = parts.at(-1);
    if (Array.isArray(tail)) tail.push(event);
    else parts.push([event]);
  }
  if (message.segments?.length) {
    for (const part of message.segments) {
      if (part.kind === 'tool') add(tasks.get(part.taskId));
      else if (part.kind === 'reasoning') add(part);
      else parts.push(part);
    }
  } else {
    if (message.reasoningContent) add({ kind: 'reasoning', id: 'legacy', text: message.reasoningContent });
    message.tasks?.forEach(add);
    if (message.content) parts.push({ kind: 'text', text: message.content });
  }
  return parts;
}

function category(event: Event) {
  if (event.kind === 'reasoning') return 'thought';
  switch (event.tool) {
    case 'run_shell':
      return 'command';
    case 'read_file':
    case 'view_image':
      return 'read';
    case 'write_file':
    case 'edit_file':
      return 'edit';
    case 'search_files':
    case 'web_search':
      return 'search';
    default:
      return 'tool';
  }
}

function Thought({ event }: { event: Extract<Event, { kind: 'reasoning' }> }) {
  const [open, toggle] = useState(false);
  return (
    <box flexShrink={0}>
      <text fg={c.warm} onMouseDown={() => toggle(!open)}>
        {open ? '− ' : '+ '}Thought{event.durationMs != null ? ' · ' + duration(event.durationMs) : ''}
      </text>
      {open && (
        <box paddingLeft={2}>
          <text fg={c.muted}>{event.text}</text>
        </box>
      )}
    </box>
  );
}

function Tool({ task }: { task: TaskItem }) {
  const { width } = useTerminalDimensions();
  const [full, toggle] = useState(false);
  const { shellLog, subagent, diff, output, status } = task;
  const failed = status === 'failed' || status === 'denied';
  const lines = [
    shellLog?.stdout,
    shellLog?.stderr,
    subagent?.transcript,
    output || (!shellLog && task.detail),
  ]
    .filter(Boolean)
    .join('\n')
    .trimEnd()
    .split(/\r?\n/);
  const hidden = full ? 0 : Math.max(0, lines.length - 6);
  const heading = shellLog ? '$ ' + shellLog.command : task.title;
  const patch = diff?.split('\n@@ ').map((h, i) => (i ? '@@ ' + h : h));
  const preview = patch && !full && patch.length > 1 ? patch[0] : diff;
  return (
    <box
      flexShrink={0}
      paddingX={2}
      paddingY={1}
      gap={1}
      backgroundColor={c.panel}
      border={['left']}
      borderColor={failed ? c.error : c.active}
    >
      <text fg={failed ? c.error : c.white} wrapMode="char" onMouseDown={() => toggle(!full)}>
        {heading}
        <span fg={failed ? c.error : c.muted}>
          {'  · ' + status.replace('_', ' ')}
          {task.durationMs != null ? ' · ' + duration(task.durationMs) : ''}
        </span>
      </text>
      {preview &&
        (preview.startsWith('@@ ') && !preview.includes('diff preview truncated') ? (
          <diff
            diff={'--- a/file\n+++ b/file\n' + preview + '\n'}
            view={width >= 140 ? 'split' : 'unified'}
            wrapMode="char"
            showLineNumbers
            fg={c.white}
            contextBg={c.panel}
            addedBg="#193443"
            removedBg="#412632"
          />
        ) : (
          <text fg={c.muted}>{preview}</text>
        ))}
      {patch && patch.length > 1 && (
        <text fg={c.blue} onMouseDown={() => toggle(!full)}>
          {full ? 'Show first change' : 'Show all ' + patch.length + ' changes'}
        </text>
      )}
      {lines.length > 6 && (
        <text fg={c.blue} onMouseDown={() => toggle(!full)}>
          {hidden ? '(' + hidden + ' earlier lines)' : 'Show last 6 lines'}
        </text>
      )}
      {!!lines.join('') && (
        <text fg={c.muted} wrapMode="char">
          {lines.slice(hidden).join('\n')}
        </text>
      )}
    </box>
  );
}

function Activity({ events, expanded }: { events: Event[]; expanded: boolean }) {
  const [flip, setFlip] = useState(false);
  const open = expanded !== flip;
  const counts = new Map<string, number>();
  let running = '',
    failures = 0;
  for (const event of events) {
    const name = category(event);
    counts.set(name, (counts.get(name) ?? 0) + 1);
    if (event.kind === 'tool') {
      running = (event.status === 'in_progress' ? '' : 'Last · ') + event.title;
      if (event.status === 'failed' || event.status === 'denied') failures++;
    }
  }
  const summary = [...counts]
    .map(([name, n]) => n + ' ' + name + (n === 1 ? '' : name === 'search' ? 'es' : 's'))
    .join(', ');
  return (
    <box flexShrink={0} gap={open ? 1 : 0}>
      <text fg={c.muted} onMouseDown={() => setFlip(!flip)}>
        <span fg={c.blue}>{open ? '− ' : '+ '}</span>
        {summary}
        {!open && running && (
          <span fg={c.blue}> · {running.length > 58 ? running.slice(0, 57) + '…' : running}</span>
        )}
        {failures > 0 && <span fg={c.error}> · {failures} failed or denied</span>}
      </text>
      {open &&
        events.map((event) =>
          event.kind === 'reasoning' ? (
            <Thought key={event.id} event={event} />
          ) : (
            <Tool key={event.id} task={event} />
          ),
        )}
    </box>
  );
}

export const Message = memo(function Message({
  message: m,
  style,
  expanded,
  live = false,
  actions,
}: {
  message: ChatMessage;
  style: SyntaxStyle;
  expanded: boolean;
  live?: boolean;
  actions?: () => void;
}) {
  if (m.role === 'user')
    return (
      <box
        id={'prompt-' + m.id}
        onMouseDown={(e) => {
          if (e.button === 0) actions?.();
        }}
        border={['left']}
        borderColor={m.turnInfo?.mode === 'plan' ? c.warm : c.blue}
        backgroundColor={c.panel}
        paddingX={2}
        paddingY={1}
        flexShrink={0}
      >
        <text fg={c.white}>{m.content}</text>
        {!!m.attachmentNames?.length && <text fg={c.blue}>{m.attachmentNames.join('  ·  ')}</text>}
      </box>
    );
  if (m.role !== 'assistant') return <text fg={c.muted}>{m.content}</text>;
  const meta = m.turnInfo;
  const ms = m.durationMs;
  return (
    <box gap={1} paddingX={2} flexShrink={0}>
      {group(m).map((part, i) => {
        if (Array.isArray(part)) return <Activity key={i} events={part} expanded={expanded} />;
        if (part.kind === 'question')
          return (
            <text key={i} fg={c.blue}>
              {part.question} {part.answer ?? 'Skipped'}
            </text>
          );
        if (part.kind !== 'text' || !part.text) return null;
        return (
          <markdown
            key={i}
            syntaxStyle={style}
            fg={c.white}
            streaming={live}
            conceal
            content={part.text.replace(/\[\/?(?:highlight|color(?:=#[a-f0-9]{6})?)\]/gi, '')}
          />
        );
      })}
      {m.note && <text fg={c.muted}>{m.note}</text>}
      {m.error && <text fg={c.error}>{m.error}</text>}
      {m.attachments?.map((a) => (
        <text key={a.path} fg={c.blue}>
          ↳ {a.path}
        </text>
      ))}
      {!live && ms != null && (
        <text fg={c.muted}>
          {meta && (
            <span fg={c.blue}>
              {meta.mode[0].toUpperCase() + meta.mode.slice(1)}
              {' · '}
            </span>
          )}
          {[meta?.model, 'Worked for ' + duration(ms), stats(m, ms)].filter(Boolean).join(' · ')}
        </text>
      )}
    </box>
  );
});
