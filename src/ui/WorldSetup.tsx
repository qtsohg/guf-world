import { useState } from 'react';
import { RACE_IDS, RACES } from '../gen/peoples/races';
import { applyPreset, PRESETS, presetOf, type Settings } from '../gen/settings';

const YEARS = [100, 200, 300, 500, 1000];
const WEIGHT_LABEL = (w: number) => (w === 0 ? 'none' : w < 1 ? 'few' : w === 1 ? 'normal' : w < 2.5 ? 'many' : 'dominant');

/**
 * The peoples of a new world (DESIGN.md §4.8): a preset, one weight slider per
 * race, and how long history runs. Changes wait for "Make this world", since
 * every change means a new history.
 */
export function WorldSetup({ settings, onApply, onClose }: { settings: Settings; onApply: (s: Settings) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<Settings>(settings);
  const preset = presetOf(draft);
  const changed =
    JSON.stringify(draft.races) !== JSON.stringify(settings.races) || draft.fading !== settings.fading || draft.historyYears !== settings.historyYears;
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
        {RACE_IDS.map((r) => {
          const w = draft.races[r];
          return (
            <label key={r} className={w === 0 ? 'off' : ''}>
              <span className="name">{RACES[r].plural[0]!.toUpperCase() + RACES[r].plural.slice(1)}</span>
              <input
                type="range"
                min={0}
                max={3}
                step={0.5}
                value={w}
                onChange={(e) => setDraft((d) => ({ ...d, races: { ...d.races, [r]: Number(e.target.value) } }))}
              />
              <span className="w">{WEIGHT_LABEL(w)}</span>
            </label>
          );
        })}
      </div>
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
        <span className="hint">{empty ? 'A world needs at least one people.' : 'Same land, new peoples and history.'}</span>
      </footer>
    </div>
  );
}
