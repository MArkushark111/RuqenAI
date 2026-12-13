import { memo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import hljs from 'highlight.js/lib/common';
import type { FileDiff } from '@/lib/chat';

export function Counts({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="counts">
      <b>+{added}</b>
      <b>−{removed}</b>
    </span>
  );
}
const Patch = memo(function Patch({ diff }: { diff: FileDiff }) {
  const ext = diff.path.split('.').pop()?.toLowerCase() || '';
  const language =
    (
      { tsx: 'typescript', jsx: 'javascript', rs: 'rust', ps1: 'powershell', vue: 'xml' } as Record<
        string,
        string
      >
    )[ext] || ext;
  const [full, expand] = useState(false);
  let remaining = full ? Infinity : 12;
  const total = diff.hunks.reduce((n, h) => n + h.lines.length, 0);
  return (
    <div className="patch">
      {diff.hunks.map((h, i) => {
        if (remaining <= 0) return null;
        let old = h.oldStart,
          next = h.newStart;
        const lines = h.lines.slice(0, remaining);
        remaining -= lines.length;
        return (
          <section key={i}>
            <div className="hunk">
              @@ −{old},{h.oldLines} +{next},{h.newLines} @@
            </div>
            {lines.map((l, j) => {
              const sign = l[0],
                code = l.slice(1);
              if (sign === '\\') return <small key={j}>{code}</small>;
              const colored =
                hljs.getLanguage(language) && code.length < 5000
                  ? hljs.highlight(code, { language }).value
                  : null;
              return (
                <div
                  key={j}
                  className={'diff-line ' + (sign === '+' ? 'plus' : sign === '-' ? 'minus' : '')}
                >
                  <span>{sign === '+' ? '' : old++}</span>
                  <span>{sign === '-' ? '' : next++}</span>
                  <b>{sign}</b>
                  {colored ? <code dangerouslySetInnerHTML={{ __html: colored }} /> : <code>{code}</code>}
                </div>
              );
            })}
          </section>
        );
      })}
      {total > 12 && (
        <button onClick={() => expand(!full)}>
          {full ? 'Show less' : 'Show ' + (total - 12) + ' more lines'}
        </button>
      )}
    </div>
  );
});
export function ChangeRow({ diff }: { diff: FileDiff }) {
  const [open, set] = useState(false);
  return (
    <details className="change" onToggle={(e) => set(e.currentTarget.open)}>
      <summary>
        <ChevronDown />
        {diff.op === 'edit_file' ? 'Edited' : 'Wrote'}{' '}
        <span className="filename" title={diff.path}>
          {diff.path}
        </span>
        {diff.unavailable ? 'Diff unavailable' : diff.hunks.length ? <Counts {...diff} /> : 'No changes'}
      </summary>
      {open && <Patch diff={diff} />}
    </details>
  );
}
