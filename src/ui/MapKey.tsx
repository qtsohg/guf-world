import { useState } from 'react';
import type { MapShow } from '../render/atlasYear';

const INK = '#3b2e1c';
const BRICK = '#a3402c';

const SYMBOLS: Record<string, React.ReactNode> = {
  capital: (
    <>
      <circle cx="10" cy="12" r="5.5" fill="#fff" stroke={INK} strokeWidth="1.3" />
      <circle cx="10" cy="12" r="3" fill={INK} />
      <path d="M10 6.5V0l5.5 2.3L10 4.6" fill={BRICK} stroke={INK} strokeWidth="0.8" />
    </>
  ),
  city: (
    <>
      <circle cx="10" cy="9" r="5.5" fill="#fff" stroke={INK} strokeWidth="1.3" />
      <circle cx="10" cy="9" r="2.2" fill={INK} />
    </>
  ),
  metropolis: (
    <>
      <circle cx="10" cy="9" r="8" fill="#fff" stroke={INK} strokeWidth="1.3" />
      <circle cx="10" cy="9" r="5" fill="none" stroke={INK} strokeWidth="1.3" />
      <circle cx="10" cy="9" r="2.2" fill={INK} />
    </>
  ),
  town: (
    <>
      <circle cx="6" cy="9" r="3" fill={INK} />
      <circle cx="14" cy="9" r="1.7" fill={INK} />
    </>
  ),
  ruin: <path d="M7.8 13V4M12.2 13V8M5 14h10" stroke="#6a6056" strokeWidth="2" fill="none" />,
  battle: <path d="M4 3l12 12M16 3L4 15M11 14.5l4.5-4.5M9 14.5L4.5 10" stroke={BRICK} strokeWidth="1.6" fill="none" strokeLinecap="round" />,
  lair: (
    <>
      <circle cx="10" cy="9" r="7" fill="#f3e9d2" stroke="#5a1f14" strokeWidth="1.4" />
      <path d="M6.5 5q2.5 4 .5 8M10 5q2.5 4 .5 8M13.5 5q2.5 4 .5 8" stroke="#5a1f14" strokeWidth="1.3" fill="none" />
    </>
  ),
  realm: (
    <text x="10" y="13" textAnchor="middle" fontSize="11" fill="#8a5a1c" fontFamily="Georgia, serif">
      Aa
    </text>
  ),
};

const Symbol = ({ id }: { id: string }) => (
  <svg width="20" height="18" viewBox="0 0 20 18" aria-hidden>
    {SYMBOLS[id]}
  </svg>
);

const NAMES: [MapShow['towns'], string, string][] = [
  ['none', 'Off', 'Only the seats of realms are named'],
  ['auto', 'Some', 'More names appear as you zoom in'],
  ['all', 'All', 'Every name that fits'],
];

const TOGGLES: [Exclude<keyof MapShow, 'towns'>, string, string][] = [
  ['realms', 'realm', 'Realm names'],
  ['ruins', 'ruin', 'Ruins: towns that are gone'],
  ['battles', 'battle', 'Great battles'],
  ['lairs', 'lair', 'Beast lairs'],
];

/** What the marks on the map mean, with switches for the ones that crowd it. */
export function MapKey({ show, onShow }: { show: MapShow; onShow: (s: MapShow) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`map-key${open ? ' open' : ''}`}>
      {open && (
        <div className="map-key-body">
          <ul>
            {TOGGLES.map(([k, symbol, label]) => (
              <li key={k}>
                <label>
                  <input type="checkbox" checked={show[k]} onChange={(e) => onShow({ ...show, [k]: e.target.checked })} />
                  <Symbol id={symbol} />
                  {label}
                </label>
              </li>
            ))}
          </ul>
          <ul className="fixed">
            <li>
              <Symbol id="capital" /> Seat of a realm
            </li>
            <li>
              <Symbol id="metropolis" /> Metropolis: 25,000 people or more
            </li>
            <li>
              <Symbol id="city" /> City: 6,000 or more
            </li>
            <li>
              <Symbol id="town" /> Town: 1,000 or more; village, hamlet (square: a town of dwarves or other diggers)
            </li>
          </ul>
        </div>
      )}
      <div className="map-key-bar">
        <div className="names" role="group" aria-label="Town names">
          <span>Town names</span>
          {NAMES.map(([id, label, title]) => (
            <button key={id} title={title} className={show.towns === id ? 'on' : ''} aria-pressed={show.towns === id} onClick={() => onShow({ ...show, towns: id })}>
              {label}
            </button>
          ))}
        </div>
        <button className={open ? 'on' : ''} aria-expanded={open} onClick={() => setOpen(!open)}>
          Map key
        </button>
      </div>
    </div>
  );
}
