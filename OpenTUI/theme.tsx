import { useState, useEffect } from 'react';
/** @jsxImportSource @opentui/react */
import { SyntaxStyle, type CliRenderer } from '@opentui/core';
import stringWidth from 'string-width';

export const color = {
  ground: '#000000',
  panel: '#101010',
  input: '#181818',
  active: '#202D3B',
  blue: '#7DA5D7',
  white: '#F0F7FF',
  muted: '#999DA3',
  dim: '#56595E',
  ok: '#96D9AA',
  error: '#FF9094',
  warm: '#E8BB84',
};

export const palettes = {
  Black: [color.ground, color.panel, color.input, color.active, color.blue],
  Midnight: ['#070D19', '#101B2D', '#14243B', '#233F63', '#8BBEFF'],
  Forest: ['#07100D', '#111D19', '#162622', '#234437', '#88D8AF'],
  Plum: ['#100C15', '#1C1525', '#261D32', '#3A2D50', '#C7A6F5'],
  Ember: ['#110E0C', '#201B17', '#2B221A', '#493224', '#F3B882'],
};
export function applyPalette(name = 'Black') {
  const values = Object.hasOwn(palettes, name) ? palettes[name as keyof typeof palettes] : palettes.Black;
  [color.ground, color.panel, color.input, color.active, color.blue] = values;
}
export function syntax(renderer: CliRenderer, report = false) {
  return SyntaxStyle.fromStyles(
    {
      default: { fg: color.white },
      'markup.heading': { fg: report ? '#B396EF' : color.blue, bold: true },
      'markup.strong': { bold: true },
      'markup.italic': { italic: true },
      'markup.raw': { fg: color.ok },
      'markup.link': { fg: color.blue, underline: true },
      'markup.list': { fg: report ? color.warm : color.blue },
      'markup.quote': { fg: color.muted },
      keyword: { fg: color.blue },
      string: { fg: color.ok },
      comment: { fg: color.muted },
      function: { fg: '#BFDFFF' },
      number: { fg: color.warm },
      type: { fg: '#C4B4EF' },
    },
    renderer.nativeScene,
  );
}

export function clip(text: string, width: number) {
  text = text.replace(/[\x00-\x1f\x7f]/g, ' ');
  if (width <= 0) return '';
  if (stringWidth(text) <= width) return text;
  let out = '',
    n = 1;
  for (const ch of text) {
    n += stringWidth(ch);
    if (n > width) break;
    out += ch;
  }
  return out + '…';
}

const rows = [
  '                              ▀',
  '█▀▀▀ █  █ █▀▀█ █▀▀█ █▀▀▄ ▀▀▀█ █',
  '█░░░ █░░█ █░░█ █▀▀▀ █░░█ █▀▀█ █',
  '▀    ▀▀▀▀ ▀▀▀█ ▀▀▀▀ ▀  ▀ ▀▀▀▀ ▀',
];

export function Logo({ eco = false }: { eco?: boolean }) {
  return (
    <box width={31} height={4} flexShrink={0}>
      {rows.map((row, i) => (
        <text key={i}>
          {[...row].map((ch, col) => {
            const blue = col < 25;
            return ch === '░' ? (
              <span key={col} bg={blue ? (eco ? '#234834' : '#293747') : '#505255'}>
                {' '}
              </span>
            ) : (
              <span key={col} fg={blue ? (eco ? '#8FE8AC' : color.blue) : color.white}>
                {ch}
              </span>
            );
          })}
        </text>
      ))}
    </box>
  );
}

export function duration(ms: number) {
  if (ms < 60000) return (ms / 1000).toFixed(1) + 's';
  return Math.floor(ms / 60000) + 'm ' + Math.floor((ms / 1000) % 60) + 's';
}

// Two vertical pixels per cell keep the ridges continuous at different terminal widths.
export function Skyline({ width, eco, motion }: { width: number; eco: boolean; motion: boolean }) {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    if (!motion) return;
    const timer = setInterval(() => setPhase((t) => (t + 1) % 240), 100);
    return () => clearInterval(timer);
  }, [motion]);
  const [far, near, snow] = eco ? ['#203E32', '#102019', '#779D87'] : ['#263549', '#121B27', '#7089A6'];
  const pixel = (x: number, y: number) => {
    const t = (phase * Math.PI) / 120;
    const drift = Math.sin(t) * width * 0.12;
    const ridge = Math.min(
      12 - x * 0.18,
      5 + Math.abs(x - drift - width * 0.32) * 0.65,
      1 + Math.abs(x - drift - width * 0.64) * 0.74,
      4 + Math.abs(x - drift - width * 0.89) * 0.8,
    );
    const front = Math.min(
      8 + Math.abs(x + drift - width * 0.42) * 0.4,
      6 + Math.abs(x + drift - width * 0.81) * 0.46,
    );
    if (y >= 8 && y === Math.round(9 + Math.sin(x * 0.48 - t * 4) * 0.7) && Math.cos(x * 0.7 - t * 5) > 0.3)
      return far;
    if (y >= front) return near;
    if (y >= ridge) return y < 5 && y < ridge + 1.6 ? snow : far;
    return cSky;
  };
  const cSky = color.ground;
  return (
    <box width={width} height={5}>
      {[0, 2, 4, 6, 8].map((y) => (
        <text key={y}>
          {Array.from({ length: width }, (_, x) => {
            const top = pixel(x, y),
              bottom = pixel(x, y + 1);
            if (top === cSky && bottom === cSky) return ' ';
            return (
              <span key={x} fg={top} bg={bottom}>
                ▀
              </span>
            );
          })}
        </text>
      ))}
    </box>
  );
}
