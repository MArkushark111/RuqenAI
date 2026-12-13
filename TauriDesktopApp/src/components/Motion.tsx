import { memo, useEffect, useRef, useState } from 'react';
import { Brand } from './Design';

export function Startup({ ready }: { ready: boolean }) {
  const [stage, change] = useState('loading');
  useEffect(() => {
    if (!ready) return;
    const delay = matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 0
      : Math.max(0, 930 - performance.now());
    const fade = setTimeout(() => change('leaving'), delay);
    const done = setTimeout(() => change('done'), delay + 380);
    return () => {
      clearTimeout(fade);
      clearTimeout(done);
    };
  }, [ready]);
  return stage === 'done' ? null : (
    <div role="status" className={'startup ' + stage}>
      <Brand />
      <strong>RuqenAI</strong>
      <div className="bars">
        {[0, 1, 2, 3, 4].map((i) => (
          <i key={i} style={{ animationDelay: i * 110 + 'ms' }} />
        ))}
      </div>
      Loading your workspace
    </div>
  );
}

// Draw once at high resolution. Only the composited layers move.
function Ridge({ layer, profile, colors }: { layer: number; profile: number[]; colors: string[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!.getContext('2d')!;
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.clearRect(0, 0, 1200, 300);
    let seed = 412 + layer;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    if (layer === 0) {
      for (let i = 0; i < 180; i++) {
        c.fillStyle = 'rgba(197,223,255,' + random() * 0.8 + ')';
        c.beginPath();
        c.arc(random() * 1200, random() * 174, random() * 0.95, 0, Math.PI * 2);
        c.fill();
      }
      return;
    }
    const heights: number[] = [];
    function split(a: number, b: number, y: number, z: number) {
      heights[a] = y;
      heights[b] = z;
      if (b - a < 2) return;
      const mid = (a + b) >> 1,
        h = (y + z) / 2 + (random() - 0.5) * Math.pow(b - a, 0.72) * 0.66;
      split(a, mid, y, h);
      split(mid, b, h, z);
    }
    for (let i = 1; i < profile.length; i++) split((i - 1) * 100, i * 100, profile[i - 1], profile[i]);
    const g = c.createLinearGradient(0, 95, 0, 275);
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, 300);
    heights.forEach((y, x) => c.lineTo(x, y));
    c.lineTo(1200, 300);
    c.fill();
    if (layer <= 2) {
      c.save();
      c.clip();
      // Small facets catch the light facing the valley.
      heights.forEach((y, x) => {
        const slope = (heights[x + 7] - y) * Math.sign(600 - x);
        if (slope < 1 || !Number.isFinite(slope)) return;
        c.fillStyle = 'rgba(185,221,255,' + random() * 0.14 + ')';
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x + 7, heights[x + 7]);
        c.lineTo(x + (600 - x) * 0.12 + random() * 12, y + random() * 42 + 10);
        c.fill();
      });
      c.restore();
    } else {
      c.fillStyle = colors[0];
      heights.forEach((y, x) => {
        const size = random() ** 3 * (layer === 4 ? 25 : 10) + 1;
        c.beginPath();
        for (let j = 0; j < 4; j++) {
          const top = y - size + j * size * 0.21,
            w = size * (0.05 + j * 0.025);
          c.moveTo(x, top);
          c.lineTo(x + w, top + size * 0.47);
          c.lineTo(x - w, top + size * 0.47);
        }
        c.fill();
      });
    }
  }, [layer, profile, colors]);
  return <canvas width="2400" height="600" ref={ref} className={'ridge r' + layer} />;
}

export const Mountains = memo(function Mountains() {
  return (
    <div className="mountains" aria-hidden>
      <Ridge layer={0} profile={[]} colors={[]} />
      <div className="moon" />
      <Ridge
        layer={1}
        profile={[190, 163, 120, 164, 92, 155, 175, 131, 96, 142, 117, 166, 200]}
        colors={['#6e94c6', '#416697', '#1f3554']}
      />
      <Ridge
        layer={2}
        profile={[153, 175, 160, 119, 155, 187, 209, 171, 153, 80, 148, 174, 124]}
        colors={['#395e92', '#284673', '#172439']}
      />
      <div className="haze" />
      <Ridge
        layer={3}
        profile={[120, 145, 178, 164, 201, 212, 226, 197, 186, 165, 184, 129, 117]}
        colors={['#192e4a', '#122037']}
      />
      <Ridge
        layer={4}
        profile={[130, 171, 185, 203, 219, 253, 269, 246, 214, 209, 196, 157, 150]}
        colors={['#0d1624', '#101113']}
      />
    </div>
  );
});
