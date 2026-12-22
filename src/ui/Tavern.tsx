import { useContext } from 'react';
import type { DungeonView, HookView, InnView, TaleLineView, WorldApi } from '../gen/api';
import { capFirst } from './eras';
import { Nav } from './nav';

type Focus = (cell: number | null) => void;

/** A sentence that opens the event behind it, and shows its place on the map while pointed at. */
export function LineLink({ line, onFocus, children }: { line: TaleLineView; onFocus: Focus; children?: string }) {
  const nav = useContext(Nav);
  const open = () => {
    onFocus(null);
    nav.onEvent(line.event.id);
  };
  return (
    <a
      className="line"
      role="link"
      tabIndex={0}
      title={`Year ${line.event.year}: the event behind this${line.more ? ` (and ${line.more} more)` : ''}`}
      onClick={open}
      onKeyDown={(e) => e.key === 'Enter' && open()}
      onMouseEnter={() => onFocus(line.event.cell)}
      onMouseLeave={() => onFocus(null)}
    >
      {children ?? line.text}
    </a>
  );
}

const SIGN = ['', '#8a7a5e', '#5f7d5a', '#3f6a86', '#8a3a1a'];

/** The inn's hanging sign: its initial, painted richer the better the house. */
function Sign({ inn }: { inn: InnView }) {
  const word = inn.name.replace(/^The /, '');
  return (
    <svg className="sign" viewBox="0 0 44 50" width="44" height="50" aria-hidden="true">
      <path d="M2 4H42M10 4V12M34 4V12" stroke="#4a3a24" strokeWidth="2.5" fill="none" />
      <path d="M5 12H39V34Q39 41 22 47Q5 41 5 34Z" fill={SIGN[inn.quality]} stroke="#4a3a24" strokeWidth="1.5" />
      <text x="22" y="35" textAnchor="middle" fontSize="21" fill="#f7e9c4">
        {word[0]}
      </text>
    </svg>
  );
}

/** Where to drink: true names and rumours, with a keeper and a menu for the table. */
export function Inns({ inns, onFocus }: { inns: InnView[]; onFocus: Focus }) {
  return (
    <>
      <h3>{inns.length === 1 ? 'The inn' : 'Inns'}</h3>
      {inns.length === 0 && <p className="muted">No inn yet: no road brings enough strangers here.</p>}
      {inns.map((inn) => (
        <article key={inn.id} className="inn">
          <Sign inn={inn} />
          <div>
            <h4>{inn.name}</h4>
            <p className="muted">
              {capFirst(inn.qualityName)}, {inn.price} a day. Open since {inn.opened}.
            </p>
          </div>
          <p>
            <strong>{inn.keeper.name}</strong> {inn.keeper.habit}. {inn.memory && <LineLink line={inn.memory} onFocus={onFocus} />}
          </p>
          <p>
            <span className="label">On the table</span> {inn.fare}.
          </p>
          <p>
            <span className="label">The name</span> <LineLink line={inn.namedFor} onFocus={onFocus} />
          </p>
          {inn.rumours.map((r) => (
            <blockquote key={r.text}>
              <LineLink line={r} onFocus={onFocus}>{`“${r.text}”`}</LineLink>
            </blockquote>
          ))}
        </article>
      ))}
      {inns.length > 0 && <p className="hint">The rumours and the inn names come from real events: tap one to see it. Keepers, food and prices are made up for your table.</p>}
    </>
  );
}

const HOOK_LABEL: Record<HookView['kind'], string> = {
  beast: 'Beast', treasure: 'Lost treasure', ruin: 'Ruin', war: 'War', missing: 'Missing', heir: 'Rival heir', occupied: 'Unrest', star: 'Star-metal', hunger: 'Famine',
};

/** Loose ends nearby that a party could pull on. */
export function Hooks({ hooks, onFocus }: { hooks: HookView[]; onFocus: Focus }) {
  if (!hooks.length) return null;
  return (
    <>
      <h3>Adventure hooks</h3>
      {hooks.map((h) => (
        <article key={h.title} className={`adventure ${h.kind}`} onMouseEnter={() => onFocus(h.cell)} onMouseLeave={() => onFocus(null)}>
          <p className="muted">
            {HOOK_LABEL[h.kind]} · {h.where}
          </p>
          <h4>{capFirst(h.title)}</h4>
          <p>
            <LineLink line={h.because} onFocus={onFocus} />
          </p>
          <p className="goal">{h.goal}</p>
        </article>
      ))}
    </>
  );
}

/** A ruin as a dungeon: what stood there, what lies there still, and what may have moved in. */
export function RuinToExplore({ api, d, onTown, onFocus }: { api: WorldApi; d: DungeonView; onTown: (id: number) => void; onFocus: Focus }) {
  const nav = useContext(Nav);
  return (
    <section className="dungeon">
      <h3>For those who go in</h3>
      <p>
        <strong>{capFirst(d.sizeName)}</strong>
        {d.nearest && (
          <>
            , {d.nearest.where} of{' '}
            <button className="link" style={{ margin: 0 }} onClick={() => onTown(d.nearest!.settlement.id)}>
              {d.nearest.settlement.name}
            </button>
          </>
        )}
        . Expect {d.look}.
      </p>
      {d.master && (
        <p className="hook">
          <LineLink line={d.master.line} onFocus={onFocus} />{' '}
          <button className="link" onClick={() => nav.onBeast(d.master!.beast)}>
            open
          </button>
        </p>
      )}
      <ol className="places">
        {d.places.map((p) => (
          <li key={p.name}>
            <strong>{p.name}.</strong> <LineLink line={p.line} onFocus={onFocus} />
          </li>
        ))}
      </ol>
      {d.treasures.map((t) => (
        <p key={t.artifact} className="hook">
          <LineLink line={t.line} onFocus={onFocus} />{' '}
          <button className="link" onClick={() => nav.onArtifact(t.artifact)} title={api.artifact(t.artifact).name}>
            its story
          </button>
        </p>
      ))}
      {d.taken.length > 0 && (
        <p>
          <span className="label">Already gone</span>{' '}
          {d.taken.map((t, i) => (
            <span key={i}>
              <LineLink line={t} onFocus={onFocus} />{' '}
            </span>
          ))}
        </p>
      )}
      <p>
        <span className="label">Who may live there now</span> {d.tenants}.
      </p>
      <p className="hint">The places and treasures come from real events: tap one to see it. The building style and tenants are ideas for your table.</p>
    </section>
  );
}
