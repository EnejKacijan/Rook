import {useEffect, useRef, useState} from 'react';
import {useCalendarDay} from './useCalendarDay.js';
import {observeVisibleMotion} from './visibleMotion.js';

// A brief seasonal arrival in the same 24px band as the static decoration.
// Each season plays at most once per local day, on the first visit to Today
// with that season chosen. Seasons are remembered apart, so seeing Winter's
// snow today never uses up Christmas's lights. The season's CSS file only
// draws the static pieces (--rook-season-flake, --rook-season-light); the
// motion lives here and in personalThemeApp.css.
const flakes = [
  [14, 220, 2800], [27, 540, 2570], [40, 100, 3080], [55, 390, 2850],
  [67, 0, 3150], [79, 690, 2600], [91, 310, 3090],
];
// Christmas lights sit on the garland's existing ornaments. Positions are
// measured from the band's right edge, so they stay on the ornaments when a
// narrow screen clips the band's left side.
const lights = [[229, 0], [156, 420], [85, 840], [12, 1260]];

const SEASON_ARRIVALS = {
  winter: {
    // Kept from the first release, so a day already played is not replayed.
    storageKey: 'rook.winter-arrival-day.v1',
    kind: 'snow',
    length: 3500,
    pieces: flakes.map(([left, delay, duration]) => ({left: left + '%', animationDelay: delay + 'ms', animationDuration: duration + 'ms'})),
  },
  christmas: {
    storageKey: 'rook.season-arrival-day.v1.christmas',
    kind: 'lights',
    length: 2900,
    pieces: lights.map(([fromRight, delay]) => ({right: fromRight - 8 + 'px', animationDelay: delay + 'ms'})),
  },
};

export const seasonHasArrival = season => Object.hasOwn(SEASON_ARRIVALS, season || '');

const shownDays = new Map();

function claimSeasonArrival(season, day) {
  const arrival = SEASON_ARRIVALS[season];
  if (!arrival || shownDays.get(season) === day) return false;
  try {
    const storage = globalThis.localStorage;
    if (storage.getItem(arrival.storageKey) === day) return false;
    storage.setItem(arrival.storageKey, day);
  } catch {
    // When storage is blocked, still avoid restarting within the open app.
  }
  shownDays.set(season, day);
  return true;
}

export function SeasonArrival({season}) {
  const day = useCalendarDay();
  const band = useRef(null);
  const [playing, setPlaying] = useState(null);
  const arrival = SEASON_ARRIVALS[season];
  const key = season + ':' + day;
  useEffect(() => {
    if (!arrival) return undefined;
    const target = band.current;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const forced = window.matchMedia?.('(forced-colors: active)');
    let disconnect = () => {}, end;
    // The launch hand-off comes first; the arrival is its closing note.
    const blocked = () => reduced?.matches || forced?.matches || document.documentElement.dataset.launch ||
      document.visibilityState === 'hidden' || document.querySelector('.modal-layer');
    const sync = () => {
      disconnect();
      if (blocked()) {
        clearTimeout(end);
        setPlaying(null);
        return;
      }
      disconnect = observeVisibleMotion([target], () => {
        if (blocked() || !claimSeasonArrival(season, day)) return;
        setPlaying(key);
        end = setTimeout(() => setPlaying(null), arrival.length);
      });
    };
    sync();
    const modalLock = new MutationObserver(sync);
    modalLock.observe(document.body, { attributes: true, attributeFilter: ['style'] });
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('rook:launch-end', sync);
    reduced?.addEventListener?.('change', sync);
    forced?.addEventListener?.('change', sync);
    return () => {
      disconnect();
      clearTimeout(end);
      modalLock.disconnect();
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('rook:launch-end', sync);
      reduced?.removeEventListener?.('change', sync);
      forced?.removeEventListener?.('change', sync);
    };
  }, [arrival, season, day, key]);
  if (!arrival) return null;
  return <div ref={band} className="season-arrival" data-arrival={arrival.kind} aria-hidden="true">
    {playing === key && arrival.pieces.map((style, index) => <span key={index} style={style} />)}
  </div>;
}
