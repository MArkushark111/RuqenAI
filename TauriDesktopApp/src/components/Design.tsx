import { Deliveries } from './Extras';
import { memo, useState, type ReactNode } from 'react';
import { Check, Pencil, Copy, RotateCcw, FileText, ChevronDown } from 'lucide-react';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import { MARKS, SIGILS } from '../logos';
import { type Message as Msg, type FileData, providers, label } from '@/lib/chat';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu';

export function Brand() {
  return <img src="/ruqenai.png" alt="" width={30} height={30} draggable={false} />;
}
export function Mark({ id }: { id: string }) {
  const mark = MARKS[id];
  return mark ? (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="currentColor"
      style={{ color: mark.hexDark }}
      dangerouslySetInnerHTML={{ __html: mark.inner }}
    />
  ) : (
    <span aria-hidden className="monogram" style={{ color: SIGILS[id]?.hexDark }}>
      {SIGILS[id]?.letters || providers[id]?.name.slice(0, 1)}
    </span>
  );
}
export function Menu({
  children,
  trigger,
  title,
  align = 'start',
}: {
  children: ReactNode;
  trigger: ReactNode;
  title: string;
  align?: 'start' | 'end';
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" title={title} aria-label={title} size="sm" className="menu-trigger">
          {trigger}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} sideOffset={7} className="min-w-44">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
export const Item = DropdownMenuItem;
export function CopyText({ text }: { text: string }) {
  const [done, set] = useState(false);
  return (
    <button
      className="icon"
      title="Copy"
      onClick={() =>
        navigator.clipboard.writeText(text).then(() => {
          set(true);
          setTimeout(() => set(false), 1600);
        })
      }
    >
      {done ? <Check /> : <Copy />}
    </button>
  );
}
export function Files({ files, remove }: { files?: FileData[]; remove?: (i: number) => void }) {
  return files?.length ? (
    <div className="flex flex-wrap gap-2">
      {files.map((f, i) => (
        <div className="file" key={i}>
          {f.image ? (
            <img src={f.image} alt={f.name} />
          ) : (
            <>
              <FileText />
              {f.name}
            </>
          )}
          {remove && (
            <button title="Remove" onClick={() => remove(i)}>
              ×
            </button>
          )}
        </div>
      ))}
    </div>
  ) : null;
}
import hljs from 'highlight.js/lib/common';
import 'highlight.js/styles/github-dark.css';
const Rich = memo(function Rich({ text }: { text: string }) {
  return (
    <div className="prose">
      <Markdown
        remarkPlugins={[gfm]}
        components={{
          img: ({ alt }) => <span>{alt}</span>,
          a: ({ children, href }) => (
            <span title={href} className="text-primary">
              {children} {href}
            </span>
          ),
          pre: ({ children, node }) => {
            const code = node?.children[0];
            const raw =
              code?.type === 'element' && code.children[0]?.type === 'text' ? code.children[0].value : '';
            const lang =
              code?.type === 'element'
                ? String(code.properties.className || '').replace(/^language-/, '')
                : '';
            const html =
              lang && hljs.getLanguage(lang)
                ? hljs.highlight(raw, { language: lang }).value
                : hljs.highlightAuto(raw.slice(0, 8000)).value;
            return (
              <section className="code">
                <div>
                  {lang || 'Code'} <CopyText text={raw} />
                </div>
                <pre>
                  <code dangerouslySetInnerHTML={{ __html: html }} />
                  {!hljs.getLanguage(lang) && raw.slice(8000)}
                </pre>
              </section>
            );
          },
        }}
      >
        {text}
      </Markdown>
    </div>
  );
});
export const Message = memo(function Message({
  m,
  live,
  reuse,
  edit,
  timestamps,
}: {
  m: Msg;
  live: boolean;
  edit?: () => void;
  timestamps: boolean;
  reuse?: () => void;
}) {
  if (m.role === 'user')
    return (
      <article className="user">
        <Files files={m.files} />
        {m.text && <div className="bubble">{m.text}</div>}
        <footer className="message-tools">
          {timestamps && m.sentAt && (
            <time dateTime={new Date(m.sentAt).toISOString()}>
              {new Date(m.sentAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
            </time>
          )}
          {m.text && <CopyText text={m.text} />}
          {edit && (
            <button title="Edit message" className="icon" onClick={edit}>
              <Pencil />
            </button>
          )}
        </footer>
      </article>
    );
  return (
    <article className="reply">
      <Process m={m} live={live} />
      {(!live || !m.steps) && <Rich text={m.text} />}
      {live && !m.text && !m.thought && (
        <div className="dots" aria-label="Working">
          <span className="shimmer">Thinking</span>
          <i />
          <i />
          <i />
        </div>
      )}
      <Deliveries items={m.deliveries} />
      {m.error && <p className="error">{m.error}</p>}
      {!live && (
        <footer>
          <CopyText text={m.text} />
          {reuse && (
            <button className="icon" title="Reuse last prompt" onClick={reuse}>
              <RotateCcw />
            </button>
          )}
          {[
            m.model && label(m.model),
            !m.steps?.length && m.ms ? (m.ms / 1000).toFixed(1) + 's' : '',
            m.tokens ? m.tokens.toLocaleString() + ' tokens' : '',
          ]
            .filter(Boolean)
            .join('  ·  ')}
        </footer>
      )}
    </article>
  );
});

import { ChangeRow, Counts } from './Changes';
import type { Step } from '@/lib/chat';
function Process({ m, live }: { m: Msg; live: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const steps: Step[] = m.steps ?? [];
  if (!m.steps) {
    if (m.thought) steps.push({ kind: 'thought', text: m.thought });
    if (m.tasks?.length) steps.push({ kind: 'tasks', tasks: m.tasks });
    for (const text of m.actions || []) steps.push({ kind: 'tool', text });
  }
  if (!steps.length) return null;
  let added = 0,
    removed = 0;
  for (const step of steps)
    if (step.kind === 'tool' && step.diff) {
      added += step.diff.added;
      removed += step.diff.removed;
    }
  const seconds = (m.ms || 0) / 1000;
  const duration =
    seconds >= 60
      ? Math.floor(seconds / 60) + 'm ' + Math.floor(seconds % 60) + 's'
      : seconds.toFixed(1) + 's';
  const timeline = (live || expanded) && (
    <div className="timeline">
      {steps.map((step, i) => {
        switch (step.kind) {
          case 'text':
            return <Rich key={i} text={step.text} />;
          case 'tool':
            return (
              <div className="action" key={i}>
                {step.diff ? <ChangeRow diff={step.diff} /> : step.text}
              </div>
            );
          case 'thought':
            return (
              <details key={i} className="thought">
                <summary>
                  <ChevronDown />
                  {live && i === steps.length - 1 ? (
                    <span className="shimmer">Thinking</span>
                  ) : (
                    'Thought process'
                  )}
                </summary>
                <Rich text={step.text} />
              </details>
            );
          case 'tasks':
            return (
              <details key={i} className="checklist" open={live && i === steps.length - 1}>
                <summary>
                  <ChevronDown />
                  Tasks · {step.tasks.filter((t) => t.status === 'completed').length}/{step.tasks.length}
                </summary>
                {step.tasks.map((t, j) => (
                  <p key={j} className={t.status}>
                    {t.status === 'completed' ? '✓' : t.status === 'in_progress' ? '◉' : '○'} {t.title}
                  </p>
                ))}
              </details>
            );
        }
      })}
    </div>
  );
  return live ? (
    timeline
  ) : (
    <details className="process" onToggle={(e) => setExpanded(e.currentTarget.open)}>
      <summary>
        <ChevronDown />
        {m.ms != null ? 'Worked for ' + duration : 'Activity'}
        {added + removed > 0 && <Counts added={added} removed={removed} />}
      </summary>
      {timeline}
    </details>
  );
}
