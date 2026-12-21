import { createContext, useContext } from 'react';
import type { ArtifactPage, BeastPage, EventView, FigurePage, RealmPage, RegionPage, SettlementPage, WorldApi } from '../gen/api';
import { realmColour } from '../render/palette';

/** Links to realm, figure, beast and treasure pages, from anywhere in a panel. */
export const Nav = createContext<{
  onRealm: (id: number) => void;
  onFigure: (id: number) => void;
  onBeast: (id: number) => void;
  onArtifact: (id: number) => void;
}>({
  onRealm: () => {},
  onFigure: () => {},
  onBeast: () => {},
  onArtifact: () => {},
});

const REASON_LABEL: Record<string, string> = {
  water: 'fresh water',
  ford: 'river ford',
  harbour: 'harbour',
  farmland: 'farmland',
  timber: 'timber',
  ore: 'ore',
  defensible: 'defensible',
  homeland: 'favoured land',
};

interface EventRowProps {
  e: EventView;
  /** The town whose page this is, so its own events don't link to itself. */
  here?: number;
  /** The person whose page this is, so their own events don't link to them. */
  hereFigure?: number;
  hereBeast?: number;
  hereArtifact?: number;
  onYear: (y: number) => void;
  onTown: (id: number) => void;
  onFocus: (cell: number | null) => void;
}

export function EventRow({ e, here, hereFigure, hereBeast, hereArtifact, onYear, onTown, onFocus }: EventRowProps) {
  const nav = useContext(Nav);
  return (
    <li
      className={`event imp-${e.importance >= 0.6 ? 'high' : e.importance >= 0.3 ? 'mid' : 'low'}`}
      onMouseEnter={() => onFocus(e.cell)}
      onMouseLeave={() => onFocus(null)}
    >
      <button className="year-link" onClick={() => onYear(e.year)} title="Go to this year">
        {e.year}
      </button>
      <span className="event-text">
        {e.text}
        {e.settlement !== null && e.settlement !== here && (
          <button className="link" onClick={() => onTown(e.settlement!)}>
            open
          </button>
        )}
        {e.figures.filter((f) => f !== hereFigure).slice(0, 1).map((f) => (
          <button key={f} className="link" onClick={() => nav.onFigure(f)}>
            who
          </button>
        ))}
        {e.beasts.filter((b) => b !== hereBeast).slice(0, 1).map((b) => (
          <button key={`b${b}`} className="link" onClick={() => nav.onBeast(b)}>
            beast
          </button>
        ))}
        {e.artifacts.filter((a) => a !== hereArtifact).slice(0, 1).map((a) => (
          <button key={`a${a}`} className="link" onClick={() => nav.onArtifact(a)}>
            treasure
          </button>
        ))}
      </span>
    </li>
  );
}

interface YearPanelProps {
  api: WorldApi;
  year: number;
  onYear: (y: number) => void;
  onTown: (id: number) => void;
  onFocus: (cell: number | null) => void;
}

/** The key events of the chosen year, and what is going on. */
export function YearPanel({ api, year, onYear, onTown, onFocus }: YearPanelProps) {
  const events = api.highlights(year);
  const wars = api.warsAt(year);
  const realms = api.realms();
  const living = realms.filter((r) => r.founded <= year && (r.fell === null || r.fell > year));
  const towns = api.settlementsAt(year);
  const era = api.eras().find((e) => year >= e.from && year <= e.to);
  return (
    <div className="panel">
      <h2>Year {year}</h2>
      {era && <p className="era-name">{era.name.charAt(0).toUpperCase() + era.name.slice(1)}</p>}
      <p className="muted">
        {living.length} realms, {towns.filter((t) => t.tier !== 'ruin').length} settlements
        {wars.length ? `, ${wars.length} ${wars.length === 1 ? 'war' : 'wars'}` : ', at peace'}
      </p>
      {wars.length > 0 && (
        <>
          <h3>At war</h3>
          <ul className="plain">
            {wars.map((w) => (
              <li key={w.event}>
                <Realm api={api} id={w.attacker} /> against <Realm api={api} id={w.defender} />, since {w.since}
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Key events{events.some((e) => e.year !== year) ? ' around this year' : ''}</h3>
      {events.length ? (
        <ul className="events">
          {events.map((e) => (
            <EventRow key={e.id} e={e} onYear={onYear} onTown={onTown} onFocus={onFocus} />
          ))}
        </ul>
      ) : (
        <p className="muted">A quiet year.</p>
      )}
      <h3>Realms</h3>
      <ul className="plain">
        {living.map((r) => (
          <li key={r.id}>
            <Realm api={api} id={r.id} /> <span className="muted">({r.people})</span>
          </li>
        ))}
      </ul>
      <p className="hint">Click a town or a region on the map to read its history. Scroll or use + and − to zoom; drag to pan.</p>
    </div>
  );
}

export function Realm({ api, id }: { api: WorldApi; id: number }) {
  const r = api.realms()[id]!;
  const nav = useContext(Nav);
  return (
    <button className="realm" style={{ borderColor: realmColour(id) }} onClick={() => nav.onRealm(id)}>
      {r.name}
    </button>
  );
}

export function Person({ api, id }: { api: WorldApi; id: number }) {
  const nav = useContext(Nav);
  return (
    <button className="person" onClick={() => nav.onFigure(id)}>
      {api.figure(id).fullName}
    </button>
  );
}

const TRAIT_LABEL: Record<string, string> = {
  warlike: 'warlike',
  cautious: 'cautious',
  ambitious: 'ambitious',
  just: 'just',
  cruel: 'cruel',
  pious: 'pious',
  clever: 'clever',
  weak: 'weak-willed',
};

const DEATH_LABEL: Record<string, string> = {
  age: 'of old age',
  battle: 'in battle',
  murder: 'murdered',
  deposed: 'when the realm fell',
  plague: 'of the plague',
  disaster: 'in a disaster',
  beast: 'slain by a beast',
  slain: 'destroyed by a hero',
};

interface RealmPanelProps {
  api: WorldApi;
  page: RealmPage;
  onBack: () => void;
  onYear: (y: number) => void;
  onTown: (id: number) => void;
  onFocus: (cell: number | null) => void;
}

/** A realm's page: who rules, from where, with whom it fights and stands, and its story. */
export function RealmPanel({ api, page, onBack, onYear, onTown, onFocus }: RealmPanelProps) {
  const r = page.realm;
  return (
    <div className="panel">
      <button className="back" onClick={onBack}>
        ← Year {page.year}
      </button>
      <h2 style={{ borderBottom: `3px solid ${realmColour(r.id)}` }}>{r.name}</h2>
      <p className="muted">
        A realm of {r.people}, {r.government}. Founded {r.founded}
        {r.fell !== null ? `, fell ${r.fell}` : ''}.
      </p>
      {page.parent && (
        <p>
          Broke away from the <Realm api={api} id={page.parent.realm.id} /> in a civil war in{' '}
          <button className="year-link" style={{ padding: 0 }} onClick={() => onYear(page.parent!.event.year)}>
            {page.parent.event.year}
          </button>
          .
        </p>
      )}
      {!page.exists ? (
        <p className="muted">{page.year < r.founded ? 'Not yet founded in this year.' : 'It no longer exists in this year.'}</p>
      ) : (
        <>
          <h3>In {page.year}</h3>
          <p>
            {page.ruler ? (
              <>
                Ruled by <Person api={api} id={page.ruler.figure.id} /> since {page.ruler.since}
              </>
            ) : (
              'Without a ruler'
            )}
            {page.capital && (
              <>
                {' '}
                from{' '}
                <button className="link" style={{ marginLeft: 0 }} onClick={() => onTown(page.capital!.settlement.id)}>
                  {page.capital.settlement.name}
                </button>
              </>
            )}
            . {page.towns} towns and villages, about {Math.round(page.population / 1000) * 1000 > 0 ? (Math.round(page.population / 1000) * 1000).toLocaleString('en-GB') : page.population.toLocaleString('en-GB')} people.
          </p>
          {page.wars.length > 0 && (
            <p>
              At war with{' '}
              {page.wars.map((w, i) => (
                <span key={w.event.id}>
                  {i > 0 && ', '}
                  <Realm api={api} id={w.enemy.id} /> <span className="muted">(since {w.since})</span>
                </span>
              ))}
              .
            </p>
          )}
          {page.faith && (
            <p>
              Its seat worships {page.faith.deity}, god of {page.faith.domain} ({page.faith.name}).
            </p>
          )}
          {page.treasures.length > 0 && <Treasures api={api} list={page.treasures} />}
          {page.allies.length > 0 && (
            <p>
              Allied with{' '}
              {page.allies.map((a, i) => (
                <span key={a.event.id}>
                  {i > 0 && ', '}
                  <Realm api={api} id={a.realm.id} />
                </span>
              ))}
              .
            </p>
          )}
        </>
      )}
      {page.rulers.length > 0 && (
        <>
          <h3>Rulers</h3>
          <ul className="plain">
            {page.rulers.map((x) => (
              <li key={x.event.id}>
                <span className="muted">
                  {x.from}–{x.to ?? ''}
                </span>{' '}
                <Person api={api} id={x.figure.id} />
              </li>
            ))}
          </ul>
        </>
      )}
      {page.keyMoments.length > 0 && (
        <>
          <h3>Key moments</h3>
          <ul className="events">
            {page.keyMoments.map((e) => (
              <EventRow key={e.id} e={e} onYear={onYear} onTown={onTown} onFocus={onFocus} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

interface FigurePanelProps {
  api: WorldApi;
  page: FigurePage;
  year: number;
  onBack: () => void;
  onYear: (y: number) => void;
  onTown: (id: number) => void;
  onFocus: (cell: number | null) => void;
}

/** A person's page: who they were and everything they took part in. */
export function FigurePanel({ api, page, year, onBack, onYear, onTown, onFocus }: FigurePanelProps) {
  const f = page.figure;
  return (
    <div className="panel">
      <button className="back" onClick={onBack}>
        ← Year {year}
      </button>
      <h2>{f.fullName}</h2>
      <p className="muted">
        Of the {f.people} of the <Realm api={api} id={f.realm} />. Born {f.born < 0 ? `${-f.born} years before the founding` : `in ${f.born}`}
        {f.died !== null ? `; died ${f.died}${DEATH_LABEL[f.deathCause] ? `, ${DEATH_LABEL[f.deathCause]}` : ''}` : ''}.
      </p>
      {f.traits.length > 0 && (
        <div className="chips">
          {f.traits.map((t) => (
            <span key={t} className="chip">
              {TRAIT_LABEL[t] ?? t}
            </span>
          ))}
        </div>
      )}
      {page.parent && (
        <p>
          Child of <Person api={api} id={page.parent.id} />.
        </p>
      )}
      <h3>Deeds</h3>
      <ul className="events">
        {page.deeds.map((e) => (
          <EventRow key={e.id} e={e} hereFigure={f.id} onYear={onYear} onTown={onTown} onFocus={onFocus} />
        ))}
      </ul>
    </div>
  );
}

interface TownPanelProps {
  api: WorldApi;
  page: SettlementPage;
  onBack: () => void;
  onYear: (y: number) => void;
  onTown: (id: number) => void;
  onFocus: (cell: number | null) => void;
}

/** A town's page: why it's here, its key moments, who held it. Every line links to an event. */
export function TownPanel({ api, page, onBack, onYear, onTown, onFocus }: TownPanelProps) {
  const st = page.state;
  return (
    <div className="panel">
      <button className="back" onClick={onBack}>
        ← Year {page.year}
      </button>
      <h2>{page.name}</h2>
      {page.meaning && <p className="meaning">“{page.meaning}” in the {page.raceName} tongue</p>}
      <p className="muted">
        {!st
          ? `Not founded until ${page.founded}.`
          : st.tier === 'ruin'
            ? `A ruin. Once a ${page.raceName} settlement.`
            : `${/^[aeiou]/i.test(page.raceName) ? 'An' : 'A'} ${page.raceName} ${st.tier} of about ${st.population.toLocaleString('en-GB')}, held by the `}
        {st && st.tier !== 'ruin' && page.realm && <Realm api={api} id={page.realm.id} />}
        {st && st.tier !== 'ruin' && '.'}
      </p>
      {page.census.length > 1 && <Sparkline data={page.census} />}
      {page.temple && (
        <p>
          A temple to {page.temple.faith.deity}, god of {page.temple.faith.domain}, of {page.temple.faith.name}{' '}
          <button className="year-link" onClick={() => onYear(page.temple!.since)}>
            since {page.temple.since}
          </button>
          .
        </p>
      )}

      <h3>Why it's here</h3>
      <p>
        <button className="year-link" onClick={() => onYear(page.whyHere.event.year)}>
          {page.whyHere.event.year}
        </button>{' '}
        {page.whyHere.event.text}
      </p>
      <p className="chips">
        {page.whyHere.reasons.map((r) => (
          <span key={r} className="chip">
            {REASON_LABEL[r] ?? r}
          </span>
        ))}
      </p>

      <h3>Key moments</h3>
      {page.keyMoments.length ? (
        <ul className="events">
          {page.keyMoments.map((e) => (
            <EventRow key={e.id} e={e} here={page.id} onYear={onYear} onTown={onTown} onFocus={onFocus} />
          ))}
        </ul>
      ) : (
        <p className="muted">Nothing much has happened here yet.</p>
      )}

      {page.owners.length > 1 && (
        <>
          <h3>Held by</h3>
          <ul className="plain">
            {page.owners.map((o) => (
              <li key={o.from}>
                from {o.from}: <Realm api={api} id={o.realm.id} />
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Sparkline({ data }: { data: { year: number; population: number }[] }) {
  const W = 260;
  const H = 40;
  const max = Math.max(...data.map((d) => d.population), 1);
  const x0 = data[0]!.year;
  const x1 = data[data.length - 1]!.year || 1;
  const pts = data.map((d) => `${((d.year - x0) / Math.max(1, x1 - x0)) * W},${H - (d.population / max) * (H - 4) - 2}`).join(' ');
  return (
    <svg className="spark" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-label="Population over time">
      <polyline points={pts} fill="none" stroke="#8a3a1a" strokeWidth="1.5" />
      <text x="0" y="10" fontSize="9" fill="#7a6a52">
        peak {max.toLocaleString('en-GB')}
      </text>
    </svg>
  );
}

interface RegionPanelProps {
  api: WorldApi;
  page: RegionPage;
  year: number;
  onBack: () => void;
  onYear: (y: number) => void;
  onTown: (id: number) => void;
  onFocus: (cell: number | null) => void;
}

const KIND_LABEL: Record<string, string> = {
  sea: 'Sea',
  lake: 'Lake',
  mountains: 'Mountain range',
  hills: 'Hills',
  forest: 'Forest',
  jungle: 'Jungle',
  desert: 'Desert',
  plains: 'Open country',
  tundra: 'Tundra',
  ice: 'Ice field',
  marsh: 'Marsh',
  'salt flat': 'Salt flat',
};

/** "iron, silver and gold" */
function listWords(words: string[]): string {
  return words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** A region's card: what it is, who named it, who holds it and what happened there. */
export function RegionPanel({ api, page, year, onBack, onYear, onTown, onFocus }: RegionPanelProps) {
  const r = page.region;
  const water = r.kindName === 'sea' || r.kindName === 'lake';
  const n = page.namedBy;
  return (
    <div className="panel">
      <button className="back" onClick={onBack}>
        ← Year {year}
      </button>
      <h2>{r.name ? r.name.replace(/^the /, 'The ') : `Unnamed ${r.kindName}`}</h2>
      {r.meaning && <p className="meaning">“{r.meaning}”</p>}
      <p className="muted">
        {KIND_LABEL[r.kindName] ?? r.kindName}, about {Math.round(r.areaKm2 / 1000) * 1000 > 0 ? (Math.round(r.areaKm2 / 1000) * 1000).toLocaleString('en-GB') : r.areaKm2.toLocaleString('en-GB')} km²
        {r.lengthKm > 0 && `, some ${Math.round(r.lengthKm / 10) * 10} km end to end`}.
      </p>
      {n && r.name && (
        <p>
          {n.realm && n.event ? (
            <>
              Named by the {n.people} of the <Realm api={api} id={n.realm.id} />, who held it from year{' '}
              <button className="year-link" style={{ padding: 0 }} onClick={() => onYear(n.year ?? n.event!.year)}>
                {n.year}
              </button>
              .
            </>
          ) : (
            <>Named by the {n.people} who lived nearest.</>
          )}
        </p>
      )}
      {page.geology && (
        <>
          <h3>The ground</h3>
          <p>
            {page.geology.text}
            {page.geology.volcanoes > 0 &&
              ` ${page.geology.volcanoes === 1 ? 'One volcano stands' : `${page.geology.volcanoes} volcanoes stand`} here.`}
            {page.geology.passes > 0 && ` ${page.geology.passes === 1 ? 'One pass crosses' : `${page.geology.passes} passes cross`} it.`}
            {page.geology.deposits.length > 0 && ` The ground holds ${listWords(page.geology.deposits.slice(0, 4))}.`}
          </p>
        </>
      )}
      {!water && (
        <>
          <h3>Held in {year}</h3>
          {page.holders.length ? (
            <ul className="plain">
              {page.holders.map((h) => (
                <li key={h.realm.id}>
                  <Realm api={api} id={h.realm.id} /> <span className="muted">({Math.round(h.share * 100)}%)</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No realm holds it.</p>
          )}
        </>
      )}
      {page.settlements.length > 0 && (
        <>
          <h3>Settlements</h3>
          <ul className="plain">
            {page.settlements.slice(0, 12).map((s) => (
              <li key={s.id}>
                <button className="link" style={{ marginLeft: 0 }} onClick={() => onTown(s.id)}>
                  {s.name}
                </button>{' '}
                <span className="muted">
                  {s.tier === 'ruin' ? 'ruin' : `${s.tier}, ${s.population.toLocaleString('en-GB')}`}
                </span>
              </li>
            ))}
            {page.settlements.length > 12 && <li className="muted">and {page.settlements.length - 12} more</li>}
          </ul>
        </>
      )}
      {(page.keyMoments.length > 0 || !water) && <h3>Key moments</h3>}
      {page.keyMoments.length ? (
        <ul className="events">
          {page.keyMoments.map((e) => (
            <EventRow key={e.id} e={e} onYear={onYear} onTown={onTown} onFocus={onFocus} />
          ))}
        </ul>
      ) : (
        !water && <p className="muted">Nothing recorded here yet.</p>
      )}
    </div>
  );
}

/** A short list of treasures, each linking to its page. */
export function Treasures({ list }: { api: WorldApi; list: { id: number; name: string; kind: string }[] }) {
  const nav = useContext(Nav);
  return (
    <p>
      Holds{' '}
      {list.map((a, i) => (
        <span key={a.id}>
          {i > 0 && (i === list.length - 1 ? ' and ' : ', ')}
          <button className="person" onClick={() => nav.onArtifact(a.id)}>
            {a.name.replace(/^the /, 'the ')}
          </button>{' '}
          <span className="muted">({a.kind})</span>
        </span>
      ))}
      .
    </p>
  );
}

const BEAST_LABEL: Record<string, string> = { dragon: 'A dragon', giant: 'A giant', troll: 'A troll', hydra: 'A hydra', lich: 'A lich' };

interface BeastPanelProps {
  api: WorldApi;
  page: BeastPage;
  year: number;
  onBack: () => void;
  onYear: (y: number) => void;
  onTown: (id: number) => void;
  onFocus: (cell: number | null) => void;
}

/** A beast's page: where it laired, whom it raided, who slew it, what lies in its hoard. */
export function BeastPanel({ api, page, year, onBack, onYear, onTown, onFocus }: BeastPanelProps) {
  const b = page.beast;
  const nav = useContext(Nav);
  return (
    <div className="panel">
      <button className="back" onClick={onBack}>
        ← Year {year}
      </button>
      <h2>{b.name}</h2>
      <p className="muted">
        {BEAST_LABEL[b.kind]}, first seen in {b.arrived}.{' '}
        {b.raids ? `${b.raids} raids, ${b.kills.toLocaleString('en-GB')} dead.` : 'It never raided.'}{' '}
        {b.died === null ? 'It lairs there still.' : b.slainBy ? `Slain in ${b.died}.` : `Died in its lair in ${b.died}.`}
      </p>
      <button className="link" style={{ marginLeft: 0 }} onMouseEnter={() => onFocus(b.lair)} onMouseLeave={() => onFocus(null)}>
        Show the lair on the map
      </button>
      {b.villain && (
        <p>
          Once the sorcerer <Person api={api} id={b.villain.id} />.
        </p>
      )}
      {b.slainBy && (
        <p>
          Slain by <Person api={api} id={b.slainBy.id} />.
        </p>
      )}
      {page.hoard.length > 0 && (
        <>
          <h3>{b.died === null ? 'Its hoard' : 'Left in its lair'}</h3>
          <ul className="plain">
            {page.hoard.map((a) => (
              <li key={a.id}>
                <button className="person" onClick={() => nav.onArtifact(a.id)}>
                  {a.name}
                </button>{' '}
                <span className="muted">({a.kind})</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Its story</h3>
      <ul className="events">
        {page.deeds.map((e) => (
          <EventRow key={e.id} e={e} hereBeast={b.id} onYear={onYear} onTown={onTown} onFocus={onFocus} />
        ))}
      </ul>
    </div>
  );
}

interface ArtifactPanelProps {
  api: WorldApi;
  page: ArtifactPage;
  year: number;
  onBack: () => void;
  onYear: (y: number) => void;
  onTown: (id: number) => void;
  onFocus: (cell: number | null) => void;
}

/** A treasure's page: who made it, every change of hands, and where it is now. */
export function ArtifactPanel({ api, page, year, onBack, onYear, onTown, onFocus }: ArtifactPanelProps) {
  const a = page.artifact;
  return (
    <div className="panel">
      <button className="back" onClick={onBack}>
        ← Year {year}
      </button>
      <h2>{a.name.charAt(0).toUpperCase() + a.name.slice(1)}</h2>
      <p className="muted">
        A {a.kind}, made in {a.made} by <Person api={api} id={a.maker.id} />.
      </p>
      <p className={a.lost ? 'hook' : ''}>
        Now {a.where}.{a.lost ? ' Nobody has found it yet: a treasure for a party to seek.' : ''}
      </p>
      <h3>Its story</h3>
      <ul className="events">
        {page.story.map((e) => (
          <EventRow key={e.id} e={e} hereArtifact={a.id} onYear={onYear} onTown={onTown} onFocus={onFocus} />
        ))}
      </ul>
    </div>
  );
}
