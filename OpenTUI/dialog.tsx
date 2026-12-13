/** @jsxImportSource @opentui/react */
import { Fragment, useState, useRef } from 'react';
import { useKeyboard, usePaste, useTerminalDimensions } from '@opentui/react';
import type { ScrollBoxRenderable } from '@opentui/core';
import { readWindowsClipboard } from '../src/ui/windowsClipboard.js';
import { color as c, clip } from './theme.js';

export type Row = {
  label: string;
  hint?: string;
  group?: string;
  run: () => unknown;
  extra?: string;
  level?: string;
  favorite?: () => void;
  remove?: () => void;
};
export type Dialog = {
  title: string;
  connect?: () => void;
  body?: string;
  rows?: Row[];
  search?: boolean;
  field?: string;
  secret?: boolean;
  initial?: string;
  submit?: (value: string) => unknown;
  cancel?: () => void;
  permission?: boolean;
};
export function row(label: string, run: Row['run'], hint?: string, group?: string): Row {
  return { label, run, hint, group };
}

export function Panel({
  dialog: d,
  close,
  execute,
}: {
  dialog: Dialog;
  close: () => void;
  execute: (fn: () => unknown) => void;
}) {
  const { width: w, height: h } = useTerminalDimensions();
  const width = Math.min(d.body && !d.rows ? 100 : 64, Math.max(12, w - 4));
  const [query, set] = useState(d.initial ?? '');
  const [index, select] = useState(0);
  const scroll = useRef<ScrollBoxRenderable>(null);
  const rows = (d.rows ?? []).filter(
    (r) =>
      !d.search || [r.label, r.hint, r.group, r.extra].join(' ').toLowerCase().includes(query.toLowerCase()),
  );
  const count = Math.min(Math.max(1, h - (d.body ? 13 : d.connect ? 11 : 8)), 22, rows.length);
  let start = Math.max(0, Math.min(index - Math.floor(count / 2), rows.length - count));
  let end = start + count;
  // Headings consume screen space but never become keyboard selections.
  if (d.connect && rows.length) {
    const budget = Math.max(2, Math.min(22, h - 11));
    start = index;
    end = index + 1;
    let used = 2;
    while (used < budget) {
      const above = start > 0 ? (rows[start - 1].group === rows[start].group ? 1 : 3) : Infinity;
      const below = end < rows.length ? (rows[end].group === rows[end - 1].group ? 1 : 3) : Infinity;
      if (used + Math.min(above, below) > budget) break;
      if (used + above <= budget && (index - start < end - index || used + below > budget)) {
        start--;
        used += above;
      } else {
        end++;
        used += below;
      }
    }
  }
  function step(n: number) {
    if (rows.length) select((index + n + rows.length) % rows.length);
    else scroll.current?.scrollBy(n);
  }
  function change(text: string) {
    set(text.replace(/[\r\n]/g, ''));
    select(0);
  }
  function paste(value: string) {
    if (d.secret) set((prev) => prev + value.trim());
  }
  usePaste((e) => {
    if (!d.secret) return;
    e.preventDefault();
    paste(new TextDecoder().decode(e.bytes));
  });
  useKeyboard((e) => {
    const key = e.name;
    if (key === 'escape') close();
    else if (d.connect && e.ctrl && key === 'a') execute(d.connect);
    else if (d.connect && e.ctrl && key === 'f') {
      if (rows[index]?.favorite) execute(rows[index].favorite!);
    } else if (key === 'delete' && rows[index]?.remove) execute(rows[index].remove!);
    else if (d.permission && !e.ctrl && ['y', 'a', 'n'].includes(key)) {
      const choice = rows.find((r) => r.hint?.startsWith(key.toUpperCase()));
      if (choice) execute(choice.run);
    } else if (key === 'up' || key === 'down') step(key === 'up' ? -1 : 1);
    else if (key === 'pageup' || key === 'pagedown')
      scroll.current?.scrollBy((key === 'pageup' ? -1 : 1) * Math.max(1, h - 10));
    else if (key === 'return' || key === 'enter') {
      if (d.submit) execute(() => d.submit!(query.trim()));
      else if (rows[index]) execute(rows[index].run);
      else if (!d.rows?.length) close();
    } else if (d.secret) {
      if (e.ctrl && (key === 'v' || key === 'y'))
        void readWindowsClipboard()
          .then((v) => paste(v.text ?? ''))
          .catch(() => {});
      else if (key === 'backspace') set((prev) => prev.slice(0, -1));
      else if (e.ctrl && key === 'u') set('');
      else if (!e.ctrl && !e.meta && /^[\x20-\x7e]+$/.test(e.sequence)) set((prev) => prev + e.sequence);
    } else return;
    e.preventDefault();
  });
  const group = rows[index]?.group;
  return (
    <box
      position="absolute"
      left={0}
      top={0}
      width="100%"
      height="100%"
      zIndex={50}
      backgroundColor="#000000AC"
      alignItems="center"
      justifyContent="center"
      onMouseDown={close}
    >
      <box
        width={width}
        maxHeight={Math.max(6, h - 2)}
        backgroundColor={c.panel}
        paddingY={1}
        gap={1}
        onMouseDown={(e) => e.stopPropagation()}
        onMouseScroll={(e) => {
          if (rows.length) step(e.scroll?.direction === 'up' ? -1 : 1);
        }}
      >
        <box
          flexDirection="row"
          justifyContent="space-between"
          paddingX={2}
          height={1}
          backgroundColor={c.input}
        >
          <text fg={c.blue}>
            <b>{clip(d.title, width - 9)}</b>
          </text>
          <text
            fg={c.muted}
            onMouseDown={(e) => {
              e.stopPropagation();
              close();
            }}
          >
            esc
          </text>
        </box>
        {d.body && (
          <scrollbox
            ref={scroll}
            maxHeight={d.rows?.length ? Math.max(2, Math.min(7, h - 10)) : Math.max(2, h - 8)}
            paddingX={3}
            scrollX={false}
          >
            <text fg={c.white} wrapMode="char">
              {d.body}
            </text>
          </scrollbox>
        )}
        {d.secret ? (
          <box paddingX={3}>
            <text fg={c.blue}>{query ? '•'.repeat(Math.min(width - 8, query.length)) : d.field}▏</text>
          </box>
        ) : (
          (d.field || d.search) && (
            <box paddingX={3} height={1}>
              <input
                focused
                value={query}
                onInput={change}
                placeholder={d.field ?? 'Search'}
                placeholderColor={c.muted}
                focusedTextColor={c.white}
                focusedBackgroundColor={c.panel}
                cursorColor={c.blue}
              />
            </box>
          )
        )}
        {d.rows && (
          <box>
            {d.search && !d.connect && (
              <text fg={c.muted}>
                {' '}
                {clip([group || 'Results', rows[index]?.level].filter(Boolean).join('   ·   '), width - 3)}
              </text>
            )}
            {rows.slice(start, end).map((r, i) => {
              const current = i + start === index;
              if (d.connect) {
                const heading = i === 0 || r.group !== rows[start + i - 1].group;
                return (
                  <Fragment key={start + i}>
                    {heading && (
                      <text height={1} marginTop={i ? 1 : 0} fg={c.blue}>
                        <b>{'  ' + r.group}</b>
                      </text>
                    )}
                    <box
                      height={1}
                      flexDirection="row"
                      paddingLeft={5}
                      paddingRight={2}
                      backgroundColor={current ? c.active : c.panel}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        execute(r.run);
                      }}
                    >
                      <text fg={r.favorite ? c.white : c.muted}>
                        {clip(r.label, Math.max(1, width - 8 - (r.hint ? 7 : 0)))}
                      </text>
                      <box flexGrow={1} />
                      {r.hint && <text fg={c.muted}>{r.hint}</text>}
                    </box>
                  </Fragment>
                );
              }
              const remove = r.remove;
              const room = width - (remove ? 14 : 6);
              const name = clip(r.label, room);
              return (
                <box
                  key={i + start}
                  height={1}
                  flexDirection="row"
                  justifyContent="space-between"
                  backgroundColor={current ? c.active : c.panel}
                  paddingRight={2}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    execute(r.run);
                  }}
                >
                  <text fg={current ? c.white : c.muted}>
                    {'  '}
                    {name}
                  </text>
                  <box flexGrow={1} />
                  <text fg={c.muted}>{clip(r.hint ?? '', room - name.length - 1)}</text>
                  {remove && (
                    <text
                      fg={current ? c.error : c.muted}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        execute(remove);
                      }}
                    >
                      {'  Delete'}
                    </text>
                  )}
                </box>
              );
            })}
            {d.connect && rows.length > 0 && (
              <text height={1} fg={c.muted}>
                {'  ' + clip(rows[index]?.level ?? 'Custom model ID', width - 4)}
              </text>
            )}
            {!rows.length && <text fg={c.muted}> No matches</text>}
          </box>
        )}
        {d.connect && (
          <box flexDirection="row" justifyContent="space-between" paddingX={2} backgroundColor={c.input}>
            <text fg={c.white} onMouseDown={() => execute(d.connect!)}>
              Connect ctrl+a
            </text>
            <text
              fg={c.white}
              onMouseDown={() => {
                if (rows[index]?.favorite) execute(rows[index].favorite!);
              }}
            >
              Favorite ctrl+f
            </text>
          </box>
        )}
      </box>
    </box>
  );
}
