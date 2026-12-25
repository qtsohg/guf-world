import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { worldApi, type SettlementState, type WorldApi } from '../gen/api';
import { CELL_OPTIONS, GENERATOR_VERSION, normaliseSettings, type Settings } from '../gen/settings';
import { picture } from '../render/picture';
import { isFileKey, readPicture, savePicture } from '../store/library';
import { generator } from '../worker/client';
import type { Opened } from '../worker/gen.worker';
import { DEBUG_LAYERS, type DebugLayer } from '../render/debug';
import type { MapShow } from '../render/atlasYear';
import { MapKey } from './MapKey';
import { MapView, type MapStyle, type PickKind } from './MapView';
import { HistoryBook, type BookTab } from './HistoryBook';
import { ArtifactPanel, BeastPanel, EraPanel, EventPanel, FigurePanel, Nav, RealmPanel, RegionPanel, TownPanel, YearPanel } from './Panels';
import { Caption, StoryPanel, useFilm } from './Screening';
import { Sheet, useSmall } from './Sheet';
import type { Rest } from './rests';
import { Timeline } from './Timeline';
import { Footprint, type Made } from './Footprint';
import { Library } from './Library';
import { WorldSetup } from './WorldSetup';
import { inMB, inTime } from './cost';
import { hashFromState, stateFromHash } from './url';

const WORDS = ['ash', 'iron', 'thorn', 'mire', 'gold', 'wyrm', 'frost', 'ember', 'deep', 'vale'];

function randomSeed(): string {
  // UI-only convenience: picking a new seed is not generation, so Math.random is fine here.
  const w = WORDS[Math.floor(Math.random() * WORDS.length)];
  return `${w}-${Math.floor(Math.random() * 10_000)}`;
}

const SHOW_KEY = 'guf-world.map-show';
const CARD_SHOW: MapShow = { realms: false, towns: 'none', ruins: false, battles: false, lairs: false };
const SHOW_ALL: MapShow = { realms: true, towns: 'auto', ruins: true, battles: true, lairs: true };

/** The map key's switches, remembered between visits. */
function loadShow(): MapShow {
  try {
    const saved = JSON.parse(localStorage.getItem(SHOW_KEY) ?? '{}') as Partial<MapShow> | null;
    const out = { ...SHOW_ALL };
    for (const k of ['realms', 'ruins', 'battles', 'lairs'] as const) if (typeof saved?.[k] === 'boolean') out[k] = saved[k];
    if (saved?.towns === 'all' || saved?.towns === 'none') out.towns = saved.towns;
    return out;
  } catch {
    return SHOW_ALL;
  }
}

/** The world asked for. */
interface Target {
  settings: Settings;
  /** Null for "whatever this page makes now"; a saved world or a link names its own. */
  version: string | null;
  /** Its name in the library, if it must be that very one. */
  key?: string | undefined;
  /** A world file that is already read. */
  opened?: Opened;
}

export function App() {
  const initial = useMemo(() => stateFromHash(location.hash), []);
  const [target, setTarget] = useState<Target>({ settings: initial.settings, version: initial.version, key: initial.file ?? undefined });
  /** The library's name for the world on the page. */
  const [shownKey, setShownKey] = useState('');
  const { settings } = target;
  /** New settings mean a new world, made by this version. */
  const setSettings = useCallback((next: (s: Settings) => Settings) => setTarget((t) => ({ settings: next(t.settings), version: null })), []);
  /** Something to tell about the world on the page, or why there isn't one. */
  const [notice, setNotice] = useState('');
  const [seedDraft, setSeedDraft] = useState(initial.settings.seed);
  const [api, setApi] = useState<WorldApi | null>(null);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Made | null>(null);
  const [footprint, setFootprint] = useState(false);
  const [year, showYear] = useState<number>(initial.year ?? -1);
  const { film, playing } = useFilm(api, showYear);
  /** Going to a year by hand ends the film. */
  const setYear = useCallback(
    (next: number | ((y: number) => number)) => {
      film?.pause();
      showYear(next);
    },
    [film],
  );
  const [town, setTownRaw] = useState<number | null>(initial.town);
  const [region, setRegionRaw] = useState<number | null>(initial.region);
  const [realm, setRealmRaw] = useState<number | null>(initial.realm);
  const [figure, setFigureRaw] = useState<number | null>(initial.figure);
  const [beast, setBeastRaw] = useState<number | null>(initial.beast);
  const [artifact, setArtifactRaw] = useState<number | null>(initial.artifact);
  const [book, setBook] = useState(initial.book);
  const [setup, setSetup] = useState(false);
  const [library, setLibrary] = useState(false);
  const small = useSmall();
  const [menu, setMenu] = useState(false);
  const [rest, setRest] = useState<Rest>('peek');
  const body = useRef<HTMLElement>(null);
  const [style, setStyle] = useState<MapStyle>(initial.style);
  const [debugLayer, setDebugLayer] = useState<DebugLayer>(
    DEBUG_LAYERS.includes(initial.layer as DebugLayer) ? (initial.layer as DebugLayer) : 'elevation',
  );
  const [event, setEventRaw] = useState<number | null>(initial.event);
  const [age, setAgeRaw] = useState<number | null>(initial.age);
  const [bookTab, setBookTab] = useState<BookTab>('ages');
  const [show, setShow] = useState<MapShow>(loadShow);
  useEffect(() => {
    try {
      localStorage.setItem(SHOW_KEY, JSON.stringify(show));
    } catch {
      // Private windows may refuse storage; the switches then last until a refresh.
    }
  }, [show]);
  // One page at a time: opening a town, region, realm or person closes the others.
  // The History book stays open beside it, so you can go on browsing.
  const closePages = useCallback(() => {
    setTownRaw(null);
    setRegionRaw(null);
    setRealmRaw(null);
    setFigureRaw(null);
    setBeastRaw(null);
    setArtifactRaw(null);
    setEventRaw(null);
    setAgeRaw(null);
  }, []);
  const closeAll = useCallback(() => {
    closePages();
    setBook(false);
  }, [closePages]);
  const opener = useCallback(
    (set: (id: number | null) => void) => (id: number | null) => {
      // Whoever opens a page wants to read it.
      if (id !== null) {
        film?.pause();
        // Also the page that is open already, put away on a phone.
        setRest((r) => (r === 'peek' ? 'half' : r));
      }
      closePages();
      set(id);
    },
    [closePages, film],
  );
  const setTown = useMemo(() => opener(setTownRaw), [opener]);
  const setRegion = useMemo(() => opener(setRegionRaw), [opener]);
  const setRealm = useMemo(() => opener(setRealmRaw), [opener]);
  const setFigure = useMemo(() => opener(setFigureRaw), [opener]);
  const setBeast = useMemo(() => opener(setBeastRaw), [opener]);
  const setArtifact = useMemo(() => opener(setArtifactRaw), [opener]);
  const setEvent = useMemo(() => opener(setEventRaw), [opener]);
  const setAge = useMemo(() => opener(setAgeRaw), [opener]);
  const nav = useMemo(
    () => ({
      onRealm: setRealm,
      onFigure: setFigure,
      onBeast: setBeast,
      onArtifact: setArtifact,
      onAge: setAge,
      onEvent: setEvent,
    }),
    [setRealm, setFigure, setBeast, setArtifact, setAge, setEvent],
  );
  const pick = useCallback(
    (kind: PickKind, id: number | null) =>
      ({ town: setTown, region: setRegion, realm: setRealm, beast: setBeast, battle: setEvent })[kind](id),
    [setTown, setRegion, setRealm, setBeast, setEvent],
  );
  const [focusCell, setFocusCell] = useState<number | null>(null);
  const [hover, setHover] = useState<{ cell: number | null; town: SettlementState | null; region: number | null }>({
    cell: null,
    town: null,
    region: null,
  });
  const request = useRef(0);

  // Open the world asked for: from the library if it is there, made now if not.
  useEffect(() => {
    const id = ++request.current;
    setBusy(true);
    setNotice('');
    const t0 = performance.now();
    (target.opened ? Promise.resolve(target.opened) : generator().open(target.settings, target.version ?? undefined, target.key))
      .then(({ world, saved, key }) => {
        if (id !== request.current) return;
        const a = worldApi(world);
        setApi(a);
        setShownKey(key);
        setMade({
          size: a.settings,
          ms: Object.values(world.timings).reduce((x, y) => x + y, 0),
          totalMs: performance.now() - t0,
          from: target.opened ? 'file' : saved ? 'library' : 'new',
        });
        if (target.key && isFileKey(target.key) && key !== target.key)
          setNotice('This link is to a world that came from a file, and it is not in this browser. This is the world its settings make. Ask for the world file to see the other.');
        else if (target.version && a.version !== target.version)
          setNotice(`This link was made with version ${target.version} of the world generator, which is now at ${a.version}, so the history may have turned out differently. A world file always opens as it was.`);
        showYear((y) => (y < 0 || y >= a.years ? a.years - 1 : y));
        setTownRaw((t) => (t !== null && t < a.summary().settlements ? t : null));
        setRegionRaw((r) => (r !== null && r < a.regions().length ? r : null));
        setRealmRaw((r) => (r !== null && r < a.realms().length ? r : null));
        setFigureRaw((f) => (f !== null && f < a.summary().figures ? f : null));
      })
      .catch((e: unknown) => {
        console.error(e);
        if (id === request.current) setNotice(target.opened ? 'This world file could not be opened.' : 'This world could not be made. A smaller one may work.');
      })
      .finally(() => {
        if (id === request.current) setBusy(false);
      });
  }, [target]);

  // Once the map is up, draw the small picture for the world's card in the library.
  useEffect(() => {
    if (!api || !shownKey) return;
    const timer = setTimeout(async () => {
      if (await readPicture(shownKey)) return;
      const c = picture(api, { year: api.years - 1, political: false, width: 480, cssWidth: 1000, names: false, show: CARD_SHOW });
      void savePicture(shownKey, c.toDataURL('image/jpeg', 0.8));
    }, 800);
    return () => clearTimeout(timer);
  }, [api, shownKey]);

  const openSaved = useCallback(
    (saved: Settings, version: string, key: string, opened?: Opened) => {
      // A world saved by an older version may lack settings that came later.
      const s = normaliseSettings(saved);
      setSeedDraft(s.seed);
      closeAll();
      setYear(-1);
      setTarget({ settings: s, version, key, ...(opened ? { opened } : {}) });
    },
    [closeAll, setYear],
  );
  const openFile = useCallback(
    async (file: File) => {
      // The world being made, if any, goes on: a file that cannot be read must not cost it.
      const id = request.current;
      setNotice('');
      const got = await generator()
        .openFile(file)
        .catch(() => ({ error: 'This file could not be read.' }));
      // Something else was asked for in the meantime.
      if (id !== request.current) return;
      if ('error' in got) setNotice(got.error);
      else openSaved(got.world.settings, got.world.generatorVersion, got.key, got);
    },
    [openSaved],
  );

  // Keep the URL shareable.
  useEffect(() => {
    // Browsers allow only so many changes of the address in a while; a film makes too many.
    if (!api || playing) return;
    const version = busy ? (target.version ?? GENERATOR_VERSION) : api.version;
    const key = busy ? (target.key ?? '') : shownKey;
    const hash = hashFromState({ settings, version, file: isFileKey(key) ? key : null, year, town, region, realm, figure, beast, artifact, event, age, book, style, layer: debugLayer });
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }, [api, playing, shownKey, busy, target, settings, year, town, region, realm, figure, beast, artifact, event, age, book, style, debugLayer]);

  // Follow share links and hand-edited hashes.
  useEffect(() => {
    const onHash = () => {
      const next = stateFromHash(location.hash);
      setTarget((t) =>
        JSON.stringify(t.settings) === JSON.stringify(next.settings) && (next.version ?? GENERATOR_VERSION) === (t.version ?? GENERATOR_VERSION) && next.file === (t.key && isFileKey(t.key) ? t.key : null)
          ? t
          : { settings: next.settings, version: next.version, key: next.file ?? undefined },
      );
      setSeedDraft(next.settings.seed);
      setYear(next.year ?? -1);
      setTownRaw(next.town);
      setRegionRaw(next.region);
      setRealmRaw(next.realm);
      setFigureRaw(next.figure);
      setBeastRaw(next.beast);
      setArtifactRaw(next.artifact);
      setEventRaw(next.event);
      setAgeRaw(next.age);
      setBook(next.book);
      setStyle(next.style);
      if (DEBUG_LAYERS.includes(next.layer as DebugLayer)) setDebugLayer(next.layer as DebugLayer);
    };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, [setYear]);

  const applySeed = useCallback((seed: string) => {
    const trimmed = seed.trim() || '42';
    setSeedDraft(trimmed);
    setMenu(false);
    closeAll();
    setYear(-1);
    setSettings((s) => ({ ...s, seed: trimmed, historySeed: '' }));
  }, [closeAll, setSettings, setYear]);

  const shownYear = api ? Math.max(0, Math.min(api.years - 1, year)) : 0;
  const togglePlay = useCallback(() => {
    if (!film) return;
    if (film.snapshot().playing) return film.pause();
    // The book lies over the map, and these pages stay the same whatever the year:
    // the story so far takes their place. Towns, realms and regions move with the years.
    setBook(false);
    setFigureRaw(null);
    setBeastRaw(null);
    setArtifactRaw(null);
    setEventRaw(null);
    setAgeRaw(null);
    film.play(shownYear, performance.now());
  }, [film, shownYear]);

  /** Whether the last click was in something to read. */
  const reading = useRef(false);
  // Arrow keys step through the years, and space plays them.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!api) return;
      if (e.key === 'Escape') {
        setMenu(false);
        closeAll();
      }
      // Leave the arrows to boxes that use them; a ticked checkbox in the map key does not.
      const el = e.target as HTMLElement;
      if (el.tagName === 'SELECT' || (el instanceof HTMLInputElement && el.type !== 'checkbox')) return;
      // Space also scrolls what was last clicked in, so it starts nothing while someone reads.
      if (e.key === ' ' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey && !/^(BUTTON|INPUT|A)$/.test(el.tagName) && (playing || !reading.current)) {
        e.preventDefault();
        togglePlay();
      }
      if (e.key === 'ArrowRight') setYear((y) => Math.min(api.years - 1, y + (e.shiftKey ? 10 : 1)));
      if (e.key === 'ArrowLeft') setYear((y) => Math.max(0, y - (e.shiftKey ? 10 : 1)));
    };
    const onDown = (e: PointerEvent) => {
      reading.current = e.target instanceof Element && e.target.closest('.side, .book, .setup, .more') !== null;
    };
    addEventListener('keydown', onKey);
    addEventListener('pointerdown', onDown);
    return () => {
      removeEventListener('keydown', onKey);
      removeEventListener('pointerdown', onDown);
    };
  }, [api, closeAll, playing, setYear, togglePlay]);

  // Ids can come from a hand-edited link or a previous world: only open pages that exist.
  const validId = (id: number | null, count: number): id is number => id !== null && Number.isInteger(id) && id >= 0 && id < count;
  const page = api && validId(town, api.summary().settlements) ? api.settlementPage(town, shownYear) : null;
  const regionPage = api && !page && validId(region, api.regions().length) ? api.regionPage(region, shownYear) : null;
  const realmPage = api && validId(realm, api.realms().length) ? api.realmPage(realm, shownYear) : null;
  const figurePage = api && validId(figure, api.summary().figures) ? api.figurePage(figure) : null;
  const beastPage = api && validId(beast, api.summary().beasts) ? api.beastPage(beast) : null;
  const artifactPage = api && validId(artifact, api.summary().artifacts) ? api.artifactPage(artifact) : null;

  const eventPage = api && validId(event, api.summary().events) ? api.eventPage(event) : null;
  const eraPage = api && validId(age, api.summary().eras) ? api.eraPage(age) : null;

  // On a phone a page that opens slides up to be read, and the strip that is left behind says the year.
  const opened = [town, region, realm, figure, beast, artifact, event, age].map((x) => x ?? '').join();
  const reads = opened.replaceAll(',', '') !== '';
  useEffect(() => setRest((r) => (!reads ? 'peek' : r === 'peek' ? 'half' : r)), [opened, reads]);

  return (
    <div className={`app${playing ? ' playing' : ''}`}>
      <header className={`bar${menu ? ' menu-open' : ''}`}>
        {small && (
          <button className="menu" aria-expanded={menu} aria-label="Menu" onClick={() => setMenu((v) => !v)}>
            ☰
          </button>
        )}
        <h1>Guf-world</h1>
        {small && <span className="where">{busy ? 'Working…' : settings.seed}</span>}
        {menu && <div className="menu-veil" onClick={() => setMenu(false)} />}
        {/* On a phone this is the menu; on a large screen it is simply part of the bar. */}
        <div className="more">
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
                setMenu(false);
                closeAll();
                setSettings((s) => ({ ...s, historySeed: randomSeed() }));
              }}
            >
              Re-roll history
            </button>
            <label>
              Cells
              <select value={settings.cells} onChange={(e) => {
                  closeAll();
                  setSettings((s) => ({ ...s, cells: Number(e.target.value) }));
                }}>
                {CELL_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {c / 1000}k
                  </option>
                ))}
              </select>
            </label>
            <label title="How often disasters strike">
              Disasters
              <select
                value={settings.disasters}
                onChange={(e) => {
                  closeAll();
                  setSettings((s) => ({ ...s, disasters: e.target.value as Settings['disasters'] }));
                }}
              >
                <option value="calm">calm</option>
                <option value="normal">normal</option>
                <option value="cataclysmic">cataclysmic</option>
              </select>
            </label>
          </form>

          <button className={`book-button${setup ? ' on' : ''}`} onClick={() => {
              setMenu(false);
              setFootprint(false);
              setLibrary(false);
              setSetup((v) => !v);
            }} title="Peoples, presets and history length">
            Peoples
          </button>
          <button
            className={`book-button${library ? ' on' : ''}`}
            title="Saved worlds, and this world as a file, a map, a book or notes"
            onClick={() => {
              setMenu(false);
              setSetup(false);
              setFootprint(false);
              setLibrary((v) => !v);
            }}
          >
            Library
          </button>
          <div className="status">
            {busy
              ? 'Working…'
              : api &&
                made && (
                  <button
                    title="Size and speed of this world"
                    onClick={() => {
                      setMenu(false);
                      setSetup(false);
                      setLibrary(false);
                      setFootprint((v) => !v);
                    }}
                  >
                    {inTime(made.totalMs)} · {inMB(api.summary().memory.map + api.summary().memory.records)}
                  </button>
                )}
            <span className="version" title="Goes up with every update of the app">v{__APP_VERSION__}</span>
          </div>
        </div>
        <button className={`book-button${book ? ' on' : ''}`} onClick={() => {
            film?.pause();
            // The book lies on the map, so the sheet makes way.
            setRest('peek');
            setBook((b) => !b);
          }} disabled={!api}>
          History
        </button>
        <div className="styles" role="group" aria-label="Map style">
          {(['atlas', 'political', 'debug'] as const).map((st) => (
            <button key={st} className={st === style ? 'on' : ''} onClick={() => setStyle(st)}>
              {st[0]!.toUpperCase() + st.slice(1)}
            </button>
          ))}
          {style === 'debug' && (
            <select value={debugLayer} onChange={(e) => setDebugLayer(e.target.value as DebugLayer)} aria-label="Debug layer">
              {DEBUG_LAYERS.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          )}
        </div>
        {setup && (
          <WorldSetup
            settings={settings}
            last={made}
            onClose={() => setSetup(false)}
            onApply={(d) => {
              closeAll();
              setSetup(false);
              // Only the peoples change: the seed in the bar stays as it is now.
              setSettings((s) => ({ ...s, races: d.races, might: d.might, empires: d.empires, fading: d.fading, historyYears: d.historyYears }));
            }}
          />
        )}
        {library && (
          <Library
            api={busy ? null : api}
            here={shownKey}
            year={shownYear}
            political={style === 'political'}
            show={show}
            onOpen={(w) => {
              setLibrary(false);
              openSaved(w.settings, w.version, w.key);
            }}
            onFile={(f) => {
              setLibrary(false);
              void openFile(f);
            }}
            onClose={() => setLibrary(false)}
          />
        )}
        {footprint && api && made && !busy && <Footprint api={api} last={made} onClose={() => setFootprint(false)} />}
      </header>

      {notice && (
        <p className="notice" role="status">
          {notice}{' '}
          <button className="link" onClick={() => setNotice('')}>
            OK
          </button>
        </p>
      )}

      <main className="body" ref={body}>
        <section className="map">
          {api && (
            <MapView
              api={api}
              year={shownYear}
              style={style}
              debugLayer={debugLayer}
              selected={town}
              selectedRegion={region}
              selectedRealm={realmPage?.exists ? realm : null}
              focusCell={focusCell}
              show={show}
              film={film!}
              playing={playing}
              follow={small}
              onPick={pick}
              onHover={(cell, t, r) => setHover({ cell, town: t, region: r })}
            />
          )}
          {api && film && <Caption api={api} film={film} onEvent={setEvent} />}
          {api && !book && style !== 'debug' && <MapKey show={show} onShow={setShow} />}
          {api && book && (
            <Nav.Provider value={nav}>
              <HistoryBook api={api} year={shownYear} tab={bookTab} onTab={setBookTab} onClose={() => setBook(false)} onYear={setYear} onTown={setTown} onFocus={setFocusCell} />
            </Nav.Provider>
          )}
        </section>
        <Sheet body={body} small={small} rest={rest} onRest={setRest}>
          <Nav.Provider value={nav}>
          {api &&
            (eraPage ? (
              <EraPanel api={api} page={eraPage} year={shownYear} onBack={() => setAge(null)} onYear={setYear} onTown={setTown} onFocus={setFocusCell} />
            ) : eventPage ? (
              <EventPanel api={api} page={eventPage} year={shownYear} onBack={() => setEvent(null)} onYear={setYear} onTown={setTown} onFocus={setFocusCell} />
            ) : beastPage ? (
              <BeastPanel api={api} page={beastPage} year={shownYear} onBack={() => setBeast(null)} onYear={setYear} onTown={setTown} onFocus={setFocusCell} />
            ) : artifactPage ? (
              <ArtifactPanel api={api} page={artifactPage} year={shownYear} onBack={() => setArtifact(null)} onYear={setYear} onTown={setTown} onFocus={setFocusCell} />
            ) : realmPage ? (
              <RealmPanel api={api} page={realmPage} onBack={() => setRealm(null)} onYear={setYear} onTown={setTown} onFocus={setFocusCell} />
            ) : figurePage ? (
              <FigurePanel
                api={api}
                page={figurePage}
                year={shownYear}
                onBack={() => setFigure(null)}
                onYear={setYear}
                onTown={setTown}
                onFocus={setFocusCell}
              />
            ) : page ? (
              <TownPanel
                api={api}
                page={page}
                onBack={() => setTown(null)}
                onYear={setYear}
                onTown={setTown}
                onFocus={setFocusCell}
              />
            ) : regionPage ? (
              <RegionPanel
                api={api}
                page={regionPage}
                year={shownYear}
                onBack={() => setRegion(null)}
                onYear={setYear}
                onTown={setTown}
                onFocus={setFocusCell}
              />
            ) : playing ? (
              <StoryPanel film={film!} onYear={setYear} onTown={setTown} onFocus={setFocusCell} />
            ) : (
              <YearPanel api={api} year={shownYear} onYear={setYear} onTown={setTown} onFocus={setFocusCell} />
            ))}
          </Nav.Provider>
        </Sheet>
      </main>

      {api && film && <Timeline api={api} year={shownYear} onYear={setYear} film={film} onPlay={togglePlay} age={eraPage ? age : null} onAge={setAge} />}

      <footer className="info">{api && <HoverInfo api={api} year={shownYear} cell={hover.cell} town={hover.town} region={hover.region} />}</footer>
    </div>
  );
}

interface HoverProps {
  api: WorldApi;
  year: number;
  cell: number | null;
  town: SettlementState | null;
  region: number | null;
}

function HoverInfo({ api, year, cell, town, region }: HoverProps) {
  if (cell === null) return <span>Drag the timeline to travel through history. Arrow keys step a year (Shift for ten).</span>;
  const named = region !== null ? api.regions()[region]!.name : '';
  const c = api.cell(cell);
  const owner = api.territoryAt(year)[cell]!;
  const realm = owner >= 0 ? api.realms()[owner]!.name : null;
  return (
    <span>
      {town && <strong>{town.name} · </strong>}
      {!town && named && <strong>{named.replace(/^the /, 'The ')} · </strong>}
      {c.water ? c.biome : `${c.biome}, ${c.heightM.toLocaleString('en-GB')} m, ${c.temperatureC} °C, ${c.rainfallMm} mm rain${c.deposit ? `, ${c.deposit}` : ''}`}
      {c.river && ' · river'}
      {realm && ` · ${realm}`}
    </span>
  );
}
