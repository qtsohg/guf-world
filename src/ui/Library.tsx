import { useEffect, useRef, useState } from 'react';
import type { WorldApi } from '../gen/api';
import { gazetteer, toHtml, toMarkdown } from '../export/gazetteer';
import { rawData } from '../export/raw';
import { vault } from '../export/vault';
import { fileName } from '../export/words';
import { zip } from '../export/zip';
import type { MapShow } from '../render/atlasYear';
import { picture, type PictureOptions } from '../render/picture';
import { gzip } from '../store/gzip';
import { deleteWorld, keepWorld, readPicture, savedWorlds, isFileKey, type SavedWorld } from '../store/library';
import { inMB } from './cost';

interface Props {
  /** Null while a world is being made. */
  api: WorldApi | null;
  /** The library's name for it. */
  here: string;
  year: number;
  political: boolean;
  show: MapShow;
  onOpen: (w: SavedWorld) => void;
  onFile: (f: File) => void;
  onClose: () => void;
}

/** Picture sizes: pixels across, and the sheet the names are sized for (see PictureOptions). */
const SIZES = [
  { id: 'screen', name: 'Screen, 2,000 px', width: 2000, cssWidth: 1300 },
  { id: 'table', name: 'Table, 4,000 px', width: 4000, cssWidth: 2000 },
  { id: 'poster', name: 'Poster, 8,000 px', width: 8000, cssWidth: 3000 },
] as const;
const GRIDS = { none: null, square50: { shape: 'square', km: 50 }, hex50: { shape: 'hex', km: 50 }, square100: { shape: 'square', km: 100 }, hex100: { shape: 'hex', km: 100 } } as const satisfies Record<string, PictureOptions['grid']>;

function download(data: Blob, name: string) {
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  // Give slow phones time to start the download.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** The paper grain makes a PNG about six times the size of a good JPEG. */
const toImage = (c: HTMLCanvasElement, type: 'image/png' | 'image/jpeg') =>
  new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('This device cannot make a picture that big. A smaller size may work.'))), type, 0.92));

/** Saved worlds, and this world to take away: as a file, a picture, a book or notes (DESIGN.md §7). */
export function Library({ api, here, year, political, show, onOpen, onFile, onClose }: Props) {
  const [worlds, setWorlds] = useState<SavedWorld[] | null>(null);
  const [working, setWorking] = useState('');
  const [error, setError] = useState('');
  const [size, setSize] = useState<(typeof SIZES)[number]['id']>('table');
  const [grid, setGrid] = useState<keyof typeof GRIDS>('none');
  const [names, setNames] = useState(true);
  const file = useRef<HTMLInputElement>(null);

  const refresh = () => savedWorlds().then(setWorlds);
  // Again when a world is done: its card arrives a moment after it.
  useEffect(() => {
    void refresh();
    const later = setTimeout(refresh, 1500);
    return () => clearTimeout(later);
  }, [api]);

  /** Runs one export, after the button had a chance to say so. */
  const make = (what: string, work: (api: WorldApi) => Promise<void> | void) => async () => {
    if (!api) return;
    setError('');
    setWorking(what);
    await new Promise((r) => setTimeout(r, 30));
    try {
      await work(api);
    } catch (e) {
      console.error(e);
      setError(e instanceof Error && e.message ? e.message : 'That did not work.');
    }
    setWorking('');
  };
  const now = (a: WorldApi, width: number, cssWidth: number) => picture(a, { year: a.years - 1, political: false, width, cssWidth, names: true, show });

  const saveFile = make('file', async (a) => download(new Blob([await gzip(a.pack())], { type: 'application/gzip' }), fileName(a, '.gufworld')));
  const saveMap = (type: 'png' | 'jpeg') => make(type, async (a) => {
    const s = SIZES.find((x) => x.id === size)!;
    const map = picture(a, { year, political, width: s.width, cssWidth: s.cssWidth, names, show, grid: GRIDS[grid] });
    download(await toImage(map, `image/${type}`), fileName(a, `-${year}.${type === 'png' ? 'png' : 'jpg'}`));
  });
  const readBook = make('book', (a) => {
    const html = new Blob([toHtml(a, gazetteer(a), now(a, 1800, 1300).toDataURL('image/jpeg', 0.88))], { type: 'text/html' });
    const url = URL.createObjectURL(html);
    // A browser that blocks new tabs gets the book as a file instead.
    if (!window.open(url, '_blank')) download(html, fileName(a, '.html'));
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  });
  const saveBook = make('markdown', (a) => download(new Blob([toMarkdown(a, gazetteer(a))], { type: 'text/markdown' }), fileName(a, '.md')));
  const saveVault = make('vault', async (a) => {
    const map = new Uint8Array(await (await toImage(now(a, 3000, 1700), 'image/jpeg')).arrayBuffer());
    download(new Blob([zip(vault(a, map))], { type: 'application/zip' }), fileName(a, '-obsidian.zip'));
  });
  const saveRaw = make('raw', (a) => download(new Blob([rawData(a)], { type: 'application/json' }), fileName(a, '.json')));

  const busy = !api || !!working;
  const Go = ({ id, onClick, children }: { id: string; onClick: () => void; children: string }) => (
    <button className="go" disabled={busy} onClick={onClick}>
      {working === id ? 'Working…' : children}
    </button>
  );

  return (
    <div className="setup library" role="dialog" aria-label="Library">
      <header>
        <h2>Library</h2>
        <button className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>

      <h3>Take this world with you</h3>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="exports">
        <li>
          <div>
            <strong>Book</strong>
            <p>A gazetteer: ages, realms, cities with their inns, ruins, beasts and treasures. Print it or save it as a PDF.</p>
          </div>
          <span className="gos">
            {Go({ id: 'book', onClick: readBook, children: 'Read or print' })}
            {Go({ id: 'markdown', onClick: saveBook, children: 'Markdown' })}
          </span>
        </li>
        <li>
          <div>
            <strong>Map</strong>
            <p>
              The {political ? 'political' : 'atlas'} map of the year {year}, with what the map key shows.
            </p>
            <div className="options">
              <select aria-label="Size" value={size} onChange={(e) => setSize(e.target.value as typeof size)}>
                {SIZES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select aria-label="Grid" value={grid} onChange={(e) => setGrid(e.target.value as typeof grid)}>
                <option value="none">No grid</option>
                <option value="hex50">Hexes, 50 km</option>
                <option value="hex100">Hexes, 100 km</option>
                <option value="square50">Squares, 50 km</option>
                <option value="square100">Squares, 100 km</option>
              </select>
              <label>
                <input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} /> Names
              </label>
            </div>
          </div>
          <span className="gos">
            {Go({ id: 'jpeg', onClick: saveMap('jpeg'), children: 'JPEG' })}
            {Go({ id: 'png', onClick: saveMap('png'), children: 'PNG' })}
          </span>
        </li>
        <li>
          <div>
            <strong>Notes</strong>
            <p>An Obsidian vault with a linked note for every place, realm, person, beast, treasure and age. Unzip it and open the folder.</p>
          </div>
          <span className="gos">{Go({ id: 'vault', onClick: saveVault, children: 'Obsidian vault' })}</span>
        </li>
        <li>
          <div>
            <strong>World file</strong>
            <p>The whole world, to back up or share. It opens again exactly as it is, even in a later version.</p>
          </div>
          <span className="gos">
            {Go({ id: 'file', onClick: saveFile, children: 'World file' })}
            {Go({ id: 'raw', onClick: saveRaw, children: 'Raw data' })}
          </span>
        </li>
      </ul>

      <div className="shelf-head">
        <h3>Your worlds</h3>
        <button className="go" onClick={() => file.current?.click()}>
          Open a world file
        </button>
        <input
          ref={file}
          type="file"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) onFile(f);
          }}
        />
      </div>
      {worlds && worlds.length === 0 && <p>No saved worlds yet. If this stays empty, this browser does not let the page store anything, as in a private window.</p>}
      <ul className="shelf">
        {worlds?.map((w) => (
          <Card
            key={w.key}
            world={w}
            here={!!api && w.key === here}
            onOpen={() => onOpen(w)}
            onKeep={() => void keepWorld(w.key, !w.kept).then(refresh)}
            onDelete={() => void deleteWorld(w.key).then(refresh)}
          />
        ))}
      </ul>
      {!!worlds?.length && (
        <p className="hint">
          {inMB(worlds.reduce((a, w) => a + w.bytes, 0))} in this browser, on this device. When there are more than two dozen, the ones you opened longest ago make room, unless you keep them.
        </p>
      )}
    </div>
  );
}

function Card({ world: w, here, onOpen, onKeep, onDelete }: { world: SavedWorld; here: boolean; onOpen: () => void; onKeep: () => void; onDelete: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  useEffect(() => {
    let live = true;
    void readPicture(w.key).then((p) => live && setSrc(p));
    return () => {
      live = false;
    };
  }, [w]);
  return (
    <li className={here ? 'here' : ''}>
      <button className="cover" onClick={onOpen} disabled={here} title={here ? 'This is the world you are looking at' : `Open ${w.settings.seed}`}>
        {src ? <img src={src} alt="" /> : <span className="blank" />}
        {here && <em className="now">Open now</em>}
        <strong>{w.settings.seed}</strong>
        <span className="muted">
          {w.settings.historyYears.toLocaleString('en-GB')} years, {Math.round(w.settings.cells / 1000)}k cells
          {w.settings.historySeed && ', new history'}
          {isFileKey(w.key) && ', from a file'}
        </span>
        <span className="muted">
          {w.realms} realms, {w.settlements} towns
        </span>
      </button>
      <span className="card-row">
        <button className="link" aria-pressed={w.kept} onClick={onKeep} title="A kept world never makes room for others">
          {w.kept ? '★ Kept' : '☆ Keep'}
        </button>
        <button className="link" onClick={sure ? onDelete : () => setSure(true)} onBlur={() => setSure(false)}>
          {sure ? 'Really delete?' : 'Delete'}
        </button>
      </span>
    </li>
  );
}
