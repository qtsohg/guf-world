import { useState } from 'react';
import { RACE_IDS, RACES } from '../gen/peoples/races';
import { guessBytes, guessMs, inMB, inTime } from './cost';
import { applyPreset, PRESETS, presetOf, type Settings } from '../gen/settings';

const YEARS = [100, 200, 300, 500, 1000, 2000];
const MIGHT_LABEL = (m: number) => (m < 1 ? 'weak' : m === 1 ? 'normal' : m < 2 ? 'strong' : m < 3 ? 'mighty' : 'crushing');
const EMPIRES: { id: Settings['empires']; name: string; blurb: string }[] = [
  { id: 'rival', name: 'Many rivals', blurb: 'Armies fight badly far from home and conquered peoples rise often. Borders shift, but nobody rules the world.' },
  { id: 'rise-fall', name: 'Rise and fall', blurb: 'Empires grow large, then strain and break. A strong people can still come out on top.' },
  { id: 'conquest', name: 'One crown', blurb: 'Nothing holds a conqueror back. Given a few centuries, one people rules nearly everything.' },
];
const WEIGHT_LABEL = (w: number) => (w === 0 ? 'none' : w < 1 ? 'few' : w === 1 ? 'normal' : w < 2.5 ? 'many' : 'dominant');

/**
 * The peoples of a new world (DESIGN.md §4.8): a preset, how many and how
 * strong each people is, how big empires get, and how long history runs. Changes wait for "Make this world", since
 * every change means a new history.
 */
export function WorldSetup({ settings, last, onApply, onClose }: { settings: Settings; last: { size: Settings; ms: number } | null; onApply: (s: Settings) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<Settings>(settings);
  const preset = presetOf(draft);
  const changed =
    JSON.stringify(draft.races) !== JSON.stringify(settings.races) ||
    JSON.stringify(draft.might) !== JSON.stringify(settings.might) ||
    draft.empires !== settings.empires ||
    draft.fading !== settings.fading || draft.historyYears !== settings.historyYears;
  const empty = RACE_IDS.every((r) => draft.races[r] === 0);
  return (
    <div className="setup" role="dialog" aria-label="Peoples and history">
      <header>
        <h2>Peoples and history</h2>
        <button className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      <label className="row">
        Preset
        <select value={preset} onChange={(e) => setDraft((d) => applyPreset(d, e.target.value))}>
          {!preset && <option value="">Custom</option>}
          {PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <p className="blurb">{PRESETS.find((p) => p.id === preset)?.blurb ?? 'Your own mix of peoples.'}</p>
      <div className="races">
        <div className="heads" aria-hidden="true">
          <span />
          <span>How many</span>
          <span>How strong in war</span>
        </div>
        {RACE_IDS.map((r) => {
          const w = draft.races[r];
          const m = draft.might[r];
          const name = RACES[r].plural[0]!.toUpperCase() + RACES[r].plural.slice(1);
          return (
            <div key={r} className={`race${w === 0 ? ' off' : ''}`}>
              <span className="name">{name}</span>
              <label>
                <input
                  type="range"
                  aria-label={`${name}: how many`}
                  aria-valuetext={WEIGHT_LABEL(w)}
                  min={0}
                  max={3}
                  step={0.5}
                  value={w}
                  onChange={(e) => setDraft((d) => ({ ...d, races: { ...d.races, [r]: Number(e.target.value) } }))}
                />
                <span className="w">{WEIGHT_LABEL(w)}</span>
              </label>
              <label>
                <input
                  type="range"
                  aria-label={`${name}: how strong in war`}
                  aria-valuetext={MIGHT_LABEL(m)}
                  min={0.5}
                  max={3}
                  step={0.5}
                  value={m}
                  disabled={w === 0}
                  onChange={(e) => setDraft((d) => ({ ...d, might: { ...d.might, [r]: Number(e.target.value) } }))}
                />
                <span className="w">{w === 0 ? '' : MIGHT_LABEL(m)}</span>
              </label>
            </div>
          );
        })}
      </div>
      <div className="row" role="group" aria-label="Empires">
        Empires
        <div className="choice">
          {EMPIRES.map((e) => (
            <button key={e.id} className={draft.empires === e.id ? 'on' : ''} aria-pressed={draft.empires === e.id} onClick={() => setDraft((d) => ({ ...d, empires: e.id }))}>
              {e.name}
            </button>
          ))}
        </div>
      </div>
      <p className="blurb">{EMPIRES.find((e) => e.id === draft.empires)?.blurb}</p>
      <label className="row check">
        <input type="checkbox" checked={draft.fading} onChange={(e) => setDraft((d) => ({ ...d, fading: e.target.checked }))} />
        The elder races are fading
      </label>
      <label className="row">
        History
        <select value={draft.historyYears} onChange={(e) => setDraft((d) => ({ ...d, historyYears: Number(e.target.value) }))}>
          {[...new Set([...YEARS, draft.historyYears])]
            .sort((a, b) => a - b)
            .map((y) => (
              <option key={y} value={y}>
                {y} years
              </option>
            ))}
        </select>
      </label>
      <footer>
        <button disabled={!changed || empty} onClick={() => onApply(draft)}>
          Make this world
        </button>
        <span className="hint">{empty ? 'A world needs at least one people.' : `Same land, new peoples and history.${last ? ` About ${inTime(guessMs(draft, last))} and ${inMB(guessBytes(draft))}.` : ''}`}</span>
      </footer>
    </div>
  );
}
