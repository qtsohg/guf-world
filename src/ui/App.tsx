import { useCallback, useEffect, useRef, useState } from 'react';
import { worldApi, type WorldApi } from '../gen/api';
import { CELL_OPTIONS, type Settings } from '../gen/settings';
import { generator } from '../worker/client';
import { MeshCanvas } from './MeshCanvas';
import { hashFromSettings, settingsFromHash } from './url';

const WORDS = ['ash', 'iron', 'thorn', 'mire', 'gold', 'wyrm', 'frost', 'ember', 'deep', 'vale'];

function randomSeed(): string {
  // UI-only convenience: picking a new seed is not generation, so Math.random is fine here.
  const w = WORDS[Math.floor(Math.random() * WORDS.length)];
  return `${w}-${Math.floor(Math.random() * 10_000)}`;
}

export function App() {
  const [settings, setSettings] = useState<Settings>(() => settingsFromHash(location.hash));
  const [seedDraft, setSeedDraft] = useState(settings.seed);
  const [api, setApi] = useState<WorldApi | null>(null);
  const [busy, setBusy] = useState(false);
  const [totalMs, setTotalMs] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const request = useRef(0);

  // Generate whenever settings change; keep the URL in step so it can be shared.
  useEffect(() => {
    const id = ++request.current;
    const hash = hashFromSettings(settings);
    if (location.hash !== hash) history.replaceState(null, '', hash);
    setBusy(true);
    const t0 = performance.now();
    generator()
      .generate(settings)
      .then((world) => {
        if (id !== request.current) return;
        setApi(worldApi(world));
        setTotalMs(performance.now() - t0);
        setHover(null);
      })
      .finally(() => {
        if (id === request.current) setBusy(false);
      });
  }, [settings]);

  // Back/forward and hand-edited hashes.
  useEffect(() => {
    const onHash = () => {
      const s = settingsFromHash(location.hash);
      setSettings(s);
      setSeedDraft(s.seed);
    };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  const applySeed = useCallback((seed: string) => {
    const trimmed = seed.trim() || '42';
    setSeedDraft(trimmed);
    setSettings((s) => ({ ...s, seed: trimmed }));
  }, []);

  const summary = api?.summary();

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
          <label>
            Cells
            <select
              value={settings.cells}
              onChange={(e) => setSettings((s) => ({ ...s, cells: Number(e.target.value) }))}
            >
              {CELL_OPTIONS.map((c) => (
                <option key={c} value={c}>
                  {c / 1000}k
                </option>
              ))}
            </select>
          </label>
        </form>
        <div className="status">
          {busy ? 'Generating…' : summary ? `${summary.cells.toLocaleString()} cells · ${totalMs.toFixed(0)} ms` : ''}
          {summary && <span className="version">v{summary.version}</span>}
        </div>
      </header>
      <main className="map">
        {api && <MeshCanvas api={api} hover={hover} onHover={setHover} />}
      </main>
      <footer className="info">
        {api && hover !== null ? (
          <CellInfo api={api} cell={hover} />
        ) : (
          <span>Milestone 0: the Voronoi mesh. Hover a cell to see its neighbours. Change the seed and the world changes.</span>
        )}
      </footer>
    </div>
  );
}

function CellInfo({ api, cell }: { api: WorldApi; cell: number }) {
  const [x, y] = api.cellCenter(cell);
  return (
    <span>
      Cell {cell} · at {x.toFixed(0)}, {y.toFixed(0)} km · {api.cellArea(cell).toFixed(0)} km² ·{' '}
      {api.neighbours(cell).length} neighbours{api.isEdgeCell(cell) ? ' · map edge' : ''}
    </span>
  );
}
