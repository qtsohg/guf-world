import { useContext, useEffect, useMemo, useState } from 'react';
import type { WorldApi } from '../gen/api';
import { MOOD_COLOUR, MOOD_LABEL, capFirst } from './eras';
import { EventRow, Nav, Person, Realm } from './Panels';

export type BookTab = 'ages' | 'people' | 'realms' | 'disasters' | 'beasts' | 'treasures' | 'faiths';

interface Props {
  api: WorldApi;
  /** The year being viewed, to mark the age it falls in. */
  year: number;
  tab: BookTab;
  onTab: (t: BookTab) => void;
  onClose: () => void;
  onYear: (y: number) => void;
  onTown: (id: number) => void;
  onFocus: (cell: number | null) => void;
}

const LOST = 'Still lost';
/** How many people and disasters a chapter lists before you search or filter. */
const GREATEST = 40;

/**
 * The world's history as a book (M4): one chapter each for its ages, people,
 * realms, disasters, beasts, treasures and faiths, with a search over all of
 * them. Pages open beside the book. Every line is an event.
 */
export function HistoryBook({ api, year, tab, onTab, onClose, onYear, onTown, onFocus }: Props) {
  const book = useMemo(() => api.historyBook(), [api]);
  const realms = useMemo(() => api.realms(), [api]);
  const nav = useContext(Nav);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  useEffect(() => setKind(''), [tab, api]);
  const go = (y: number) => {
    onYear(y);
    onClose();
  };

  const q = query.trim().toLowerCase();
  const has = (...text: (string | undefined)[]) => !q || text.some((t) => t?.toLowerCase().includes(q));
  const found = {
    ages: book.ages.filter(({ era, highlights }) => has(era.name, era.event?.text, ...highlights.map((e) => e.text))),
    people: book.people.filter(({ figure, best }) => has(figure.fullName, figure.people, realms[figure.realm]!.name, best.text)),
    realms: realms.filter((r) => has(r.name, r.people, r.government)),
    disasters: book.disasters.filter((e) => has(e.text)),
    beasts: book.beasts.filter((b) => has(b.name, b.kind, b.slainBy?.fullName)),
    treasures: book.artifacts.filter((a) => has(a.name, a.kind, a.where, a.maker.fullName)),
    faiths: book.faiths.filter((f) => has(f.name, f.deity, f.domain, f.parent?.name)),
  };
  const TABS: [BookTab, string][] = [
    ['ages', 'Ages'],
    ['people', 'People'],
    ['realms', 'Realms'],
    ['disasters', 'Disasters'],
    ['beasts', 'Beasts'],
    ['treasures', 'Treasures'],
    ['faiths', 'Faiths'],
  ];

  // Quick filters inside a chapter.
  const kinds =
    tab === 'beasts'
      ? [...new Set(found.beasts.map((b) => b.kind as string))].sort()
      : tab === 'treasures'
        ? [...(found.treasures.some((a) => a.lost) ? [LOST] : []), ...[...new Set(found.treasures.map((a) => a.kind))].sort()]
        : tab === 'people'
          ? [...new Set(found.people.map((p) => p.figure.people))].sort()
          : tab === 'realms'
            ? [...new Set(found.realms.map((r) => r.people))].sort()
            : [];
  // A filter the search has emptied no longer applies.
  const only = kinds.includes(kind) ? kind : '';

  // Long chapters open with the greatest; a search or a filter looks through all of them.
  const people = found.people.filter((p) => !only || p.figure.people === only);
  const shownPeople = q || only ? people : people.slice(0, GREATEST);
  const shownDisasters = (q ? found.disasters : found.disasters.slice(0, GREATEST)).slice().sort((a, b) => a.year - b.year || a.id - b.id);
  const cut = tab === 'people' ? shownPeople.length < people.length : tab === 'disasters' && shownDisasters.length < found.disasters.length;

  return (
    <div className="book" role="dialog" aria-label="History">
      <header className="book-head">
        <div>
          <p className="muted">The history of</p>
          <h2>{capFirst(api.seed)}</h2>
          <p className="muted">
            {api.years} years, {book.ages.length} ages, {realms.length} realms
          </p>
        </div>
        <input
          className="book-search"
          type="search"
          placeholder="Search names and deeds"
          aria-label="Search the history"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="close" onClick={onClose} title="Back to the map (Esc)">
          Back to the map
        </button>
      </header>
      <nav className="book-tabs" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={`${tab === id ? 'on' : ''}${found[id].length ? '' : ' none'}`} onClick={() => onTab(id)}>
            {label} <span>{found[id].length}</span>
          </button>
        ))}
      </nav>
      <div className="book-body" role="tabpanel">
        {kinds.length > 1 && (
          <div className="chips filters">
            {['', ...kinds].map((k) => (
              <button key={k} className={`chip${only === k ? ' on' : ''}`} onClick={() => setKind(k)}>
                {k ? capFirst(k) : 'All'}
              </button>
            ))}
          </div>
        )}
        {!found[tab].length && <p className="muted">{q ? `Nothing here about “${query.trim()}”.` : 'This world has none.'}</p>}

        {cut && <p className="muted">The {GREATEST} greatest. Search to find any other.</p>}

        {tab === 'ages' &&
          found.ages.map(({ era, highlights }) => (
            <article key={era.id} className={`age${year >= era.from && year <= era.to ? ' now' : ''}`} style={{ borderLeftColor: MOOD_COLOUR[era.mood] }}>
              <h4>
                <button className="person" onClick={() => nav.onAge(era.id)}>
                  {capFirst(era.name)}
                </button>{' '}
                <button className="year-link" onClick={() => go(era.from)}>
                  {era.from}–{era.to}
                </button>
              </h4>
              <p className="muted">
                {capFirst(MOOD_LABEL[era.mood])}
                {era.event ? ', which began when…' : '.'}
              </p>
              {era.event && <p className="age-start">{era.event.text}</p>}
              <ul className="events">
                {highlights
                  .filter((e) => e.id !== era.event?.id)
                  .map((e) => (
                    <EventRow key={e.id} e={e} more onYear={go} onTown={onTown} onFocus={onFocus} />
                  ))}
              </ul>
            </article>
          ))}

        {tab === 'people' && (
          <ol className="cards">
            {shownPeople.map(({ figure, deeds, best }) => (
                <li key={figure.id}>
                  <Person api={api} id={figure.id} />
                  <p className="muted">
                    {figure.died !== null ? `Died ${figure.died}` : 'Still living'}, <Realm api={api} id={figure.realm} />, {deeds} {deeds === 1 ? 'deed' : 'deeds'}
                  </p>
                  <p>
                    <button className="year-link" onClick={() => go(best.year)}>
                      {best.year}
                    </button>{' '}
                    {best.text}
                  </p>
                </li>
              ))}
          </ol>
        )}

        {tab === 'realms' && (
          <ul className="cards">
            {found.realms
              .filter((r) => !only || r.people === only)
              .map((r) => (
                <li key={r.id}>
                  <Realm api={api} id={r.id} />
                  <p className="muted">
                    {capFirst(r.people)}, {r.founded}–{r.fell ?? 'today'}
                  </p>
                  <p>{capFirst(r.government)}.</p>
                </li>
              ))}
          </ul>
        )}

        {tab === 'disasters' && (
          <ul className="events">
            {shownDisasters.map((e) => (
              <EventRow key={e.id} e={e} more onYear={go} onTown={onTown} onFocus={onFocus} />
            ))}
          </ul>
        )}

        {tab === 'beasts' && (
          <ul className="cards">
            {found.beasts
              .filter((b) => !only || b.kind === only)
              .map((b) => (
                <li key={b.id}>
                  <button className="person" onClick={() => nav.onBeast(b.id)}>
                    {b.name}
                  </button>
                  <p className="muted">
                    {capFirst(b.kind)}, {b.arrived}–{b.died ?? 'today'}
                    {b.raids ? `, ${b.raids} ${b.raids === 1 ? 'raid' : 'raids'}, ${b.kills.toLocaleString('en-GB')} dead` : ''}
                  </p>
                  <p>
                    {b.slainBy ? (
                      <>
                        Slain by <Person api={api} id={b.slainBy.id} /> in {b.died}.
                      </>
                    ) : b.died !== null ? (
                      `Died old and unslain in ${b.died}.`
                    ) : (
                      'Still lairs in the wild.'
                    )}
                  </p>
                </li>
              ))}
          </ul>
        )}

        {tab === 'treasures' && (
          <ul className="cards">
            {found.treasures
              .filter((a) => !only || (only === LOST ? a.lost : a.kind === only))
              .map((a) => (
                <li key={a.id} className={a.lost ? 'lost' : ''}>
                  <button className="person" onClick={() => nav.onArtifact(a.id)}>
                    {capFirst(a.name)}
                  </button>
                  <p className="muted">
                    {capFirst(a.kind)}, made in {a.made} by <Person api={api} id={a.maker.id} />
                  </p>
                  <p className="where">{capFirst(a.where)}.</p>
                </li>
              ))}
          </ul>
        )}

        {tab === 'faiths' && (
          <ul className="cards">
            {found.faiths.map((f) => (
              <li key={f.id}>
                <strong>{capFirst(f.name)}</strong>
                <p className="muted">
                  {capFirst(f.deity)}, god of {f.domain}; {f.temples} {f.temples === 1 ? 'temple' : 'temples'}
                </p>
                <p>
                  {f.parent ? `Broke from ${f.parent.name} in ` : 'Founded in '}
                  <button className="year-link" onClick={() => go(f.founded)}>
                    {f.founded}
                  </button>
                  .
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
