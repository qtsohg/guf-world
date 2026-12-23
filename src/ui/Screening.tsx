import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { WorldApi } from '../gen/api';
import { EventRow } from './Panels';
import { capFirst } from './eras';
import { Film, type FilmState } from './film';

export const useFilmState = (film: Film): FilmState => useSyncExternalStore(film.subscribe, film.snapshot);

const isPlaying = (film: Film | null) => film?.snapshot().playing ?? false;
const never = () => () => {};

/** The player for a world, and whether it is running. */
export function useFilm(api: WorldApi | null, show: (year: number) => void): { film: Film | null; playing: boolean } {
  const film = useMemo(() => (api ? new Film(api, show) : null), [api, show]);
  // Only this, not the year, so that the whole page is not made anew for each one.
  const playing = useSyncExternalStore(film?.subscribe ?? never, () => isPlaying(film));

  // A new world ends the film of the old one.
  useEffect(() => () => film?.dispose(), [film]);

  useEffect(() => {
    if (!film || !playing) return;
    let id = requestAnimationFrame(function next() {
      film.frame(performance.now());
      id = requestAnimationFrame(next);
    });
    // Nobody touches a phone while they watch, so ask it not to go dark.
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const stayAwake = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock?.request('screen').then(
        (l) => (over ? void l.release() : (lock = l)),
        () => {},
      );
    };
    stayAwake();
    // The lock is lost whenever the page is out of sight.
    document.addEventListener('visibilitychange', stayAwake);
    return () => {
      over = true;
      document.removeEventListener('visibilitychange', stayAwake);
      cancelAnimationFrame(id);
      void lock?.release();
    };
  }, [film, playing]);
  return { film, playing };
}

/** The plate over the map while history plays: the year, the age, and the great event if one is on. */
export function Caption({ api, film, onEvent }: { api: WorldApi; film: Film; onEvent: (id: number) => void }) {
  const { playing, year, scene, low } = useFilmState(film);
  if (!playing) return null;
  const age = api.eras().find((e) => year >= e.from && year <= e.to);
  return (
    <div className="caption">
      <p className="when">
        <strong>{year}</strong> {age && <span>{capFirst(age.name)}</span>}
      </p>
      {scene && (
        <button key={scene.event.id} className={`what${low ? ' low' : ''}`} title="Stop here and read about it" onClick={() => onEvent(scene.event.id)}>
          {scene.age && scene.age.id > 0 && <em>A new age begins</em>}
          {scene.text}
        </button>
      )}
    </div>
  );
}

interface StoryProps {
  film: Film;
  onYear: (y: number) => void;
  onTown: (id: number) => void;
  onFocus: (cell: number | null) => void;
}

/** Beside the map while history plays: the great events so far. */
export function StoryPanel({ film, ...rest }: StoryProps) {
  const { told } = useFilmState(film);
  return (
    <div className="panel">
      <h2>The story so far</h2>
      <ul className="events">
        {told.map((s) => (
          <EventRow key={s.event.id} e={s.event} more {...rest} />
        ))}
      </ul>
      <p className="hint">Click a year to stop there. Space plays and pauses.</p>
    </div>
  );
}
