import type { WorldApi } from '../gen/api';
import type { Settings } from '../gen/settings';
import { guessBytes, guessMs, inMB, inTime } from './cost';

/** The world on the page: how big, how long the generator worked, how long until it was here, and where it came from. */
export interface Made {
  size: Settings;
  ms: number;
  totalMs: number;
  from: 'new' | 'library' | 'file';
}

const BIGGER: [cells: number, years: number][] = [
  [16_000, 300],
  [16_000, 1000],
  [64_000, 300],
  [64_000, 1000],
  [64_000, 2000],
];

/** Chrome and its relatives say how much memory the page's scripts use; others don't. */
const heap = () => (performance as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;

/** What this world costs in time and memory, and what bigger ones would. */
export function Footprint({ api, last, onClose }: { api: WorldApi; last: Made; onClose: () => void }) {
  const s = api.summary();
  const history = s.timingsMs.history ?? 0;
  const land = Object.values(s.timingsMs).reduce((a, b) => a + b, 0) - history;
  const total = s.memory.map + s.memory.records;
  const mem = heap();
  const rows = BIGGER.map(([cells, historyYears]) => ({ cells, historyYears, ms: guessMs({ cells, historyYears }, last), bytes: guessBytes({ cells, historyYears }) }));
  const longest = Math.max(...rows.map((r) => r.ms));
  return (
    <div className="setup footprint" role="dialog" aria-label="Size and speed">
      <header>
        <h2>Size and speed</h2>
        <button className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      <div className="split" aria-hidden="true">
        <span style={{ flexGrow: s.memory.map, background: '#7d9a5c' }} />
        <span style={{ flexGrow: s.memory.records, background: '#b08a35' }} />
      </div>
      <p>
        This world holds about <strong>{inMB(total)}</strong> of data: {inMB(s.memory.map)} for the map ({s.cells.toLocaleString('en-GB')} cells and their borders through time) and {inMB(s.memory.records)} for{' '}
        {s.events.toLocaleString('en-GB')} events.
      </p>
      <p>
        {last.from === 'new' ? (
          <>
            It took <strong>{inTime(last.totalMs)}</strong> to appear: {inTime(land)} for the land, {inTime(history)} for {api.years.toLocaleString('en-GB')} years of history, and the rest to start up and bring it to the page.
          </>
        ) : last.from === 'library' ? (
          <>
            It opened from your library in <strong>{inTime(last.totalMs)}</strong>. Making it took {inTime(land)} for the land and {inTime(history)} for {api.years.toLocaleString('en-GB')} years of history.
          </>
        ) : (
          <>
            It came from a world file. Making it took {inTime(land)} for the land and {inTime(history)} for {api.years.toLocaleString('en-GB')} years of history.
          </>
        )}
      </p>
      {mem && (
        <p>
          The whole page uses {inMB(mem.usedJSHeapSize)} for its data and code, out of the {(mem.jsHeapSizeLimit / 1e9).toFixed(1)} GB this browser allows ({Math.max(0.1, (100 * mem.usedJSHeapSize) / mem.jsHeapSizeLimit).toFixed(1)}%). Map drawings come on top.
        </p>
      )}
      <table>
        <caption>Making other sizes on this device, estimated</caption>
        <thead>
          <tr>
            <th>World</th>
            <th>Time</th>
            <th>Data</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.cells}-${r.historyYears}`} className={r.cells === last.size.cells && r.historyYears === last.size.historyYears ? 'on' : ''}>
              <td>
                {r.cells / 1000}k cells, {r.historyYears.toLocaleString('en-GB')} years
              </td>
              <td>
                <span className="gauge" style={{ width: `${Math.max(0.15, (5 * r.ms) / longest)}rem` }} /> {inTime(r.ms)}
              </td>
              <td>{inMB(r.bytes)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">
        Made by version {api.version} of the world generator. That number goes up only when the same seed would give another world; the one in the bar goes up with every update of the app.
      </p>
    </div>
  );
}
