import { useState } from 'react';
import { Popover, Slider } from 'radix-ui';
import { Check, ChevronDown, RotateCcw, Zap, Settings2 } from 'lucide-react';
import { type Prefs, providers, label, effortFor } from '@/lib/chat';
import { Mark } from './Design';
import { Button } from './ui/button';

export function ModelPicker({
  prefs,
  keys,
  remote,
  refreshOllama,
  configure,
  manage,
}: {
  prefs: Prefs;
  keys: string[];
  refreshOllama: () => void;
  remote: Record<string, string[]>;
  configure: (p: Partial<Prefs>) => void;
  manage: () => void;
}) {
  const { key, levels, value, initial } = effortFor(prefs);
  const set = (level: string) => configure({ efforts: { ...prefs.efforts, [key]: level } });
  const [list, show] = useState(false);
  const last = levels.length - 1;
  const groups = [...new Set([prefs.provider, ...keys])].filter((id) => providers[id]);
  return (
    <>
      <Popover.Root onOpenChange={(open) => {
        show(false);
        if (open) refreshOllama();
      }}>
        <Popover.Trigger asChild>
          <Button variant="ghost" size="sm" className="menu-trigger model" title="Choose model">
            <Mark id={prefs.provider} />
            <span className="truncate">{label(prefs.model)}</span>
            <small>{value}</small>
            <ChevronDown />
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side="top"
            align="end"
            sideOffset={10}
            collisionPadding={10}
            className="picker combined"
            aria-label="Select model"
          >
            <div inert={!list && !!value} className={'rollup ' + (list || !value ? 'unfold' : '')}>
              <div>
                <div className="picker-title">Select model</div>
                <div className="model-list">
                  {groups.map((id) => {
                    const models = [
                      ...new Set([
                        ...(id === prefs.provider ? [prefs.model] : []),
                        ...providers[id].models,
                        ...(remote[id] || []),
                      ]),
                    ].filter(Boolean);
                    return (
                      models.length > 0 && (
                        <section key={id}>
                          <h4>
                            <Mark id={id} />
                            {providers[id].name}
                          </h4>
                          {models.map((m) => (
                            <button
                              key={m}
                              title={m}
                              onClick={() => {
                                configure({ provider: id, model: m });
                                show(false);
                              }}
                            >
                              <span className="truncate">{label(m)}</span>
                              {id === prefs.provider && m === prefs.model && <Check />}
                            </button>
                          ))}
                        </section>
                      )
                    );
                  })}
                </div>
                <Popover.Close asChild>
                  <button className="manage" onClick={manage}>
                    <Settings2 />
                    More models and providers
                  </button>
                </Popover.Close>
              </div>
            </div>
            {value && (
              <div className="effort-box">
                {' '}
                <div className="effort-head">
                  <Zap />
                  <button
                    className="model-name"
                    title="Switch model"
                    aria-expanded={list}
                    onClick={() => show(!list)}
                  >
                    <strong>{value}</strong>
                    <small className="block truncate">{label(prefs.model)} ⌃</small>
                  </button>
                  <button title={'Reset to ' + initial} onClick={() => set(initial)}>
                    <RotateCcw />
                  </button>
                </div>
                <div className={'slider-line ' + (value === levels[last] ? 'maximum' : '')}>
                  <Slider.Root
                    className="slider"
                    value={[levels.indexOf(value)]}
                    min={0}
                    max={last}
                    step={1}
                    onValueChange={([i]) => set(levels[i])}
                  >
                    <Slider.Track className="track">
                      <Slider.Range className="fill" />
                      <span className="ticks">
                        {levels.map((l) => (
                          <i key={l} />
                        ))}
                      </span>
                    </Slider.Track>
                    <Slider.Thumb aria-label="Thinking effort" aria-valuetext={value} className="thumb" />
                  </Slider.Root>
                </div>
              </div>
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </>
  );
}
