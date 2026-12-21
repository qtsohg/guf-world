import { useContext } from 'react';
import type { WorldApi } from '../gen/api';
import { MOOD_COLOUR, MOOD_LABEL, capFirst } from './eras';
import { EventRow, Nav, Person, Realm } from './Panels';

interface Props {
  api: WorldApi;
  /** The year being viewed, to mark the age it falls in. */
  year: number;
  onClose: () => void;
  onYear: (y: number) => void;
  onTown: (id: number) => void;
  onFocus: (cell: number | null) => void;
}

/**
 * The world's history as a book (M4): its ages with their great events, the
 * people who mattered most, and the great disasters. Every line is an event.
 */
export function HistoryBook({ api, year, onClose, onYear, onTown, onFocus }: Props) {
  const book = api.historyBook();
  const nav = useContext(Nav);
  const KIND: Record<string, string> = { dragon: 'dragon', giant: 'giant', troll: 'troll', hydra: 'hydra', lich: 'lich' };
  const go = (y: number) => {
    onYear(y);
    onClose();
  };
  const town = (id: number) => {
    onTown(id);
    onClose();
  };
  return (
    <div className="book" role="dialog" aria-label="History">
      <header className="book-head">
        <div>
          <p className="muted">The history of</p>
          <h2>{capFirst(api.seed)}</h2>
          <p className="muted">
            {api.years} years, {book.ages.length} ages, {api.realms().length} realms
          </p>
        </div>
        <button className="close" onClick={onClose} title="Back to the map (Esc)">
          Back to the map
        </button>
      </header>
      <div className="book-body">
        <section className="book-ages">
          <h3>The ages</h3>
          {book.ages.map(({ era, highlights }) => {
            const now = year >= era.from && year <= era.to;
            return (
              <article key={era.id} className={`age${now ? ' now' : ''}`} style={{ borderLeftColor: MOOD_COLOUR[era.mood] }}>
                <h4>
                  {capFirst(era.name)}{' '}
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
                      <EventRow key={e.id} e={e} onYear={go} onTown={town} onFocus={onFocus} />
                    ))}
                </ul>
              </article>
            );
          })}
        </section>
        <section className="book-side">
          <h3>Notable people</h3>
          <ol className="people">
            {book.people.map(({ figure, deeds, best }) => (
              <li key={figure.id}>
                <Person api={api} id={figure.id} />
                <span className="muted">
                  {' '}
                  {figure.died !== null ? `died ${figure.died}` : 'still living'}, <Realm api={api} id={figure.realm} />, {deeds} deeds
                </span>
                <p className="known">
                  Known for:{' '}
                  <button className="year-link" onClick={() => go(best.year)}>
                    {best.year}
                  </button>{' '}
                  {best.text}
                </p>
              </li>
            ))}
          </ol>
          {!!book.disasters.length && (
            <>
              <h3>Great disasters</h3>
              <ul className="events">
                {book.disasters.map((e) => (
                  <EventRow key={e.id} e={e} onYear={go} onTown={town} onFocus={onFocus} />
                ))}
              </ul>
            </>
          )}
          {book.beasts.length > 0 && (
            <>
              <h3>Beasts</h3>
              <ul className="plain things">
                {book.beasts.map((b) => (
                  <li key={b.id}>
                    <button className="person" onClick={() => nav.onBeast(b.id)}>
                      {b.name}
                    </button>{' '}
                    <span className="muted">
                      {KIND[b.kind]}, {b.arrived}–{b.died ?? ''}
                      {b.raids ? `, ${b.raids} raids` : ''}
                    </span>
                    <br />
                    <span className="known">
                      {b.slainBy ? (
                        <>
                          Slain by <Person api={api} id={b.slainBy.id} /> in {b.died}.
                        </>
                      ) : b.died !== null ? (
                        `Died old and unslain in ${b.died}.`
                      ) : (
                        'Still lairs in the wild.'
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {book.artifacts.length > 0 && (
            <>
              <h3>Treasures</h3>
              <ul className="plain things">
                {book.artifacts.map((a) => (
                  <li key={a.id} className={a.lost ? 'lost' : ''}>
                    <button className="person" onClick={() => nav.onArtifact(a.id)}>
                      {capFirst(a.name)}
                    </button>{' '}
                    <span className="muted">
                      {a.kind}, made {a.made}
                    </span>
                    <br />
                    <span className="known">{capFirst(a.where)}.</span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {book.faiths.length > 0 && (
            <>
              <h3>Faiths</h3>
              <ul className="plain things">
                {book.faiths.map((f) => (
                  <li key={f.id}>
                    <strong>{capFirst(f.name)}</strong>{' '}
                    <span className="muted">
                      {f.deity}, god of {f.domain}; {f.temples} {f.temples === 1 ? 'temple' : 'temples'}
                    </span>
                    {f.parent && (
                      <>
                        <br />
                        <span className="known">
                          Broke from {f.parent.name} in{' '}
                          <button className="year-link" onClick={() => go(f.founded)}>
                            {f.founded}
                          </button>
                          .
                        </span>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
