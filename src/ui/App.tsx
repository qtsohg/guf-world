import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { worldApi, type SettlementState, type WorldApi } from '../gen/api';
import { CELL_OPTIONS, type Settings } from '../gen/settings';
import { generator } from '../worker/client';
import { MapView } from './MapView';
import { TownPanel, YearPanel } from './Panels';
import { Timeline } from './Timeline';
import { hashFromState, stateFromHash } from './url';

const WORDS = ['ash', 'iron', 'thorn', 'mire', 'gold', 'wyrm', 'frost', 'ember', 'deep', 'vale'];

function randomSeed(): string {
  // UI-only convenience: picking a new seed is not generation, so Math.random is fine here.
  const w = WORDS[Math.floor(Math.random() * WORDS.length)];
  return `${w}-${Math.floor(Math.random() * 10_000)}`;
}

export function App() {
  const initial = useMemo(() => stateFromHash(location.hash), []);
  const [settings, setSettings] = useState<Settings>(initial.settings);
  const [seedDraft, setSeedDraft] = useState(initial.settings.seed);
  const [api, setApi] = useState<WorldApi | null>(null);
  const [busy, setBusy] = useState(false);
  const [totalMs, setTotalMs] = useState(0);
  const [year, setYear] = useState<number>(initial.year ?? -1);
  const [town, setTown] = useState<number | null>(initial.town);
  const [focusCell, setFocusCell] = useState<number | null>(null);
  const [hover, setHover] = useState<{ cell: number | null; town: SettlementState | null }>({ cell: null, town: null });
  const request = useRef(0);

  // Generate whenever settings change.
  useEffect(() => {
    const id = ++request.current;
    setBusy(true);
    const t0 = performance.now();
    generator()
      .generate(settings)
      .then((world) => {
        if (id !== request.current) return;
        const a = worldApi(world);
        setApi(a);
        setTotalMs(performance.now() - t0);
        setYear((y) => (y < 0 || y >= a.years ? a.years - 1 : y));
        setTown((t) => (t !== null && t < a.summary().settlements ? t : null));
      })
      .finally(() => {
        if (id === request.current) setBusy(false);
      });
  }, [settings]);

  // Keep the URL shareable.
  useEffect(() => {
    if (!api) return;
    const hash = hashFromState({ settings, year, town });
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }, [api, settings, year, town]);

  // Follow share links and hand-edited hashes.
  useEffect(() => {
    const onHash = () => {
      const next = stateFromHash(location.hash);
      setSettings((s) =>
        s.seed === next.settings.seed && s.historySeed === next.settings.historySeed && s.cells === next.settings.cells ? s : next.settings,
      );
      setSeedDraft(next.settings.seed);
      setYear(next.year ?? -1);
      setTown(next.town);
    };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  const applySeed = useCallback((seed: string) => {
    const trimmed = seed.trim() || '42';
    setSeedDraft(trimmed);
    setTown(null);
    setYear(-1);
    setSettings((s) => ({ ...s, seed: trimmed, historySeed: '' }));
  }, []);

  const step = useCallback(() => setYear((y) => (api ? Math.min(api.years - 1, y + 1) : y)), [api]);

  // Arrow keys step through the years.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!api || (e.target as HTMLElement).tagName === 'INPUT') return;
      if (e.key === 'ArrowRight') setYear((y) => Math.min(api.years - 1, y + (e.shiftKey ? 10 : 1)));
      if (e.key === 'ArrowLeft') setYear((y) => Math.max(0, y - (e.shiftKey ? 10 : 1)));
      if (e.key === 'Escape') setTown(null);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [api]);

  const shownYear = api ? Math.max(0, Math.min(api.years - 1, year)) : 0;
  const page = api && town !== null ? api.settlementPage(town, shownYear) : null;

  return (
    <div className="app">
      <header className="bar">
        <h1>Guf-world</h1>
        <form
          className="seed"
          onSubmit={(e) => {
            e.preventDefault();
            applySeed(seedDraft);
          }}
        >
          <label>
            Seed
            <input value={seedDraft} onChange={(e) => setSeedDraft(e.target.value)} spellCheck={false} />
          </label>
          <button type="submit">Generate</button>
          <button type="button" onClick={() => applySeed(randomSeed())}>
            Random
          </button>
          <button
            type="button"
            title="Same land, new history"
            onClick={() => {
              setTown(null);
              setSettings((s) => ({ ...s, historySeed: randomSeed() }));
            }}
          >
            Re-roll history
          </button>
          <label>
            Cells
            <select value={settings.cells} onChange={(e) => setSettings((s) => ({ ...s, cells: Number(e.target.value) }))}>
              {CELL_OPTIONS.map((c) => (
                <option key={c} value={c}>
                  {c / 1000}k
                </option>
              ))}
            </select>
          </label>
        </form>
        <div className="status">
          {busy ? 'Generating…' : api ? `${api.summary().settlements} settlements · ${totalMs.toFixed(0)} ms` : ''}
          {api && <span className="version">v{api.version}</span>}
        </div>
      </header>

      <main className="body">
        <section className="map">
          {api && (
            <MapView
              api={api}
              year={shownYear}
              selected={town}
              focusCell={focusCell}
              onSelect={(id) => setTown(id)}
              onHover={(cell, t) => setHover({ cell, town: t })}
            />
          )}
        </section>
        <aside className="side">
          {api &&
            (page ? (
              <TownPanel
                api={api}
                page={page}
                onBack={() => setTown(null)}
                onYear={setYear}
                onTown={setTown}
                onFocus={setFocusCell}
              />
            ) : (
              <YearPanel api={api} year={shownYear} onYear={setYear} onTown={setTown} onFocus={setFocusCell} />
            ))}
        </aside>
      </main>

      {api && <Timeline api={api} year={shownYear} onYear={setYear} onStep={step} />}

      <footer className="info">{api && <HoverInfo api={api} year={shownYear} cell={hover.cell} town={hover.town} />}</footer>
    </div>
  );
}

function HoverInfo({ api, year, cell, town }: { api: WorldApi; year: number; cell: number | null; town: SettlementState | null }) {
  if (cell === null) return <span>Drag the timeline to travel through history. Arrow keys step a year (Shift for ten).</span>;
  const c = api.cell(cell);
  const owner = api.territoryAt(year)[cell]!;
  const realm = owner >= 0 ? api.realms()[owner]!.name : null;
  return (
    <span>
      {town && <strong>{town.name} · </strong>}
      {c.water ? c.biome : `${c.biome}, ${c.heightM.toLocaleString('en-GB')} m, ${c.temperatureC} °C, ${c.rainfallMm} mm rain`}
      {c.river && ' · river'}
      {realm && ` · ${realm}`}
    </span>
  );
}
