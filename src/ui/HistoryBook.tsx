import type { WorldApi } from '../gen/api';
import { MOOD_COLOUR, MOOD_LABEL, capFirst } from './eras';
import { EventRow, Person, Realm } from './Panels';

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
          <p className="hint">Beasts, heroes and artifacts join this book in the next part of the deep history.</p>
        </section>
      </div>
    </div>
  );
}
