import type { EventView, RegionPage, SettlementPage, WorldApi } from '../gen/api';
import { realmColour } from '../render/palette';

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
  onYear: (y: number) => void;
  onTown: (id: number) => void;
  onFocus: (cell: number | null) => void;
}

function EventRow({ e, here, onYear, onTown, onFocus }: EventRowProps) {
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
  return (
    <div className="panel">
      <h2>Year {year}</h2>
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

function Realm({ api, id }: { api: WorldApi; id: number }) {
  const r = api.realms()[id]!;
  return (
    <span className="realm" style={{ borderColor: realmColour(id) }}>
      {r.name}
    </span>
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
