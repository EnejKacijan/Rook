import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ExerciseIllustration } from './ExerciseIllustration.jsx';
import { PersonalBestTrophy } from './WorkoutPersonalBestDetails.jsx';
import { exerciseArt } from './exerciseArt.js';
import { NavigationChevron } from './NavigationChevron.jsx';
import { shareYearCard } from './yearShareCard.js';
import { displayWeight, weightUnit, isoDay } from './domain.js';
import { yearInReview, yearReviewPages, yearReviewYears, yearHeadline, monthName, yearReviewUnlocked } from './yearInReview.js';
import { calendarSpacing, drawCalendar, livedDays, resolveColor, yearCalendar } from './yearOpening.js';
import { YearOpening, RookMark } from './YearOpening.jsx';
import { observeVisibleMotion } from './visibleMotion.js';
import './yearInReview.css';

const number = value => new Intl.NumberFormat('en').format(value);
const plural = (count, word, many = `${word}s`) => `${number(count)} ${count === 1 ? word : many}`;
const shortDate = value => new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(new Date(`${value}T12:00:00`));
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export function durationLabel(seconds) {
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}
// Large totals read as hours with one decimal: 197.6 hours.
const hoursValue = seconds => Math.round(seconds / 360) / 10;
const clockLabel = hour => `${String(hour % 24).padStart(2, '0')}:00`;
// A familiar yardstick for total time: whole days and hours, never rounded up.
export function daysAndHours(seconds) {
  const hours = Math.floor(seconds / 3600), days = Math.floor(hours / 24), rest = hours % 24;
  if (days < 1) return null;
  return rest ? `${plural(days, 'full day')} and ${plural(rest, 'hour')}` : plural(days, 'full day');
}
// A familiar yardstick for weight moved: a mid-size car is about 1.5 tonnes.
export const CAR_KG = 1500;

function usePrefersReducedMotion() {
  const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const [reduced, setReduced] = useState(Boolean(query?.matches));
  useEffect(() => {
    if (!query) return;
    const change = () => setReduced(query.matches);
    query.addEventListener?.('change', change);
    return () => query.removeEventListener?.('change', change);
  }, []);
  return reduced;
}

// Shared by every page: whether motion is reduced, and which reveals already
// played in this viewing, so going back shows settled numbers instead of
// replaying them.
const Motion = createContext({ reduced: true, seen: new Set(), year: null });
// Canvas and frame-driven motion need a real browser; test DOMs (no
// matchMedia) get the settled result straight away.
const hasMotionEngine = () => typeof matchMedia === 'function' && typeof requestAnimationFrame === 'function';
const decimalsOf = value => { const text = String(value); return text.includes('.') ? Math.min(2, text.split('.')[1].length) : 0; };
// Weights such as 167.5 count through whole and half steps without padding
// zeros; hours keep their one fixed decimal.
const fixed = (places, min = places) => value => new Intl.NumberFormat('en', { minimumFractionDigits: min, maximumFractionDigits: places }).format(value);

// Counts once, the first time its page is visible. The digits are written to
// the DOM directly, so counting never re-renders React. The real value stays
// in place (transparent while counting) to hold the width and to remain the
// accessible text; the counting digits are an overlay.
function CountUp({ id, value, from = 0, active, decimals, format }) {
  const { reduced, seen, year } = useContext(Motion);
  const wrap = useRef(null), live = useRef(null);
  const places = decimals ?? decimalsOf(value);
  const show = format || (places ? fixed(places, decimals ?? 0) : number);
  const final = show(value);
  useLayoutEffect(() => {
    const node = live.current, box = wrap.current, key = `${year}:${id}`;
    if (!node || !box) return undefined;
    const settle = () => { box.classList.remove('is-counting'); node.textContent = ''; };
    if (reduced || seen.has(key) || value === from || !hasMotionEngine()) { settle(); return undefined; }
    box.classList.add('is-counting');
    node.textContent = show(from);
    if (!active) return settle;
    let frame, start;
    const distance = Math.abs(value - from);
    const duration = Math.min(1700, 800 + 220 * Math.log10(Math.max(10, distance)));
    const scale = 10 ** places;
    const tick = time => {
      start ??= time;
      const progress = Math.min(1, (time - start) / duration);
      // Exponential ease-out: digits race, then settle onto the real value.
      const eased = progress === 1 ? 1 : 1 - 2 ** (-10 * progress);
      if (progress === 1) { settle(); return; }
      // Interim weights count in whole numbers; only hours keep a decimal.
      const step = decimals ? scale : 1;
      node.textContent = show(Math.round((from + (value - from) * eased) * step) / step);
      frame = requestAnimationFrame(tick);
    };
    const stop = observeVisibleMotion([node], () => {
      seen.add(key);
      frame = requestAnimationFrame(tick);
    }, { after: [node.closest('.year-track'), node.closest('.year-reveal')], threshold: .85 });
    return () => { stop(); cancelAnimationFrame(frame); settle(); };
  }, [active, reduced, value, from, final]);
  return <span ref={wrap} className="year-count"><span className="year-count-final">{final}</span><span ref={live} className="year-count-live" aria-hidden="true" /></span>;
}

function Art({ exerciseId, className = '' }) {
  const src = exerciseArt({ exerciseId });
  return <span className={`year-art ${className}`.trim()} aria-hidden="true">{src && <ExerciseIllustration src={src} alt="" decoding="async" />}</span>;
}

// The year as dots again, settled: the visual bookend of the opening.
function YearCalendar({ stats, today, active }) {
  const { reduced, seen, year } = useContext(Motion);
  const wrap = useRef(null), canvas = useRef(null);
  useLayoutEffect(() => {
    const host = wrap.current, node = canvas.current, ctx = hasMotionEngine() ? node?.getContext?.('2d') : null;
    if (!host || !ctx) return undefined;
    const calendar = yearCalendar(stats.year), lived = livedDays(calendar, stats.year, stats.preview ? today : null);
    const trained = new Set(stats.trainingDayList || []), key = `${year}:calendar`;
    const colors = { text: resolveColor(host, '--rook-text', '#1b1a19'), accent: resolveColor(host, '--rook-accent-fill', '#206b4c') };
    let layout = null, frame = 0, start = null;
    const size = () => {
      const width = host.clientWidth, spacing = calendarSpacing(calendar.columns, width, 9), dpr = Math.min(3, window.devicePixelRatio || 1);
      const height = Math.ceil(spacing * 7);
      node.style.height = `${height}px`;
      node.width = Math.round(width * dpr); node.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      layout = { calendar, lived, trained, spacing, x: (width - calendar.columns * spacing) / 2, y: 0, width, height };
    };
    const draw = t => { ctx.clearRect(0, 0, layout.width, layout.height); drawCalendar(ctx, layout, t, colors); };
    size();
    if (!active) return undefined;
    let stop = () => {};
    if (reduced || seen.has(key)) draw(Infinity);
    else {
      const total = calendar.columns * 14 + 340;
      const tick = time => { start ??= time; const t = time - start; draw(t); if (t < total) frame = requestAnimationFrame(tick); };
      stop = observeVisibleMotion([node], () => { seen.add(key); frame = requestAnimationFrame(tick); },
        { after: [node.closest('.year-track'), node.closest('.year-reveal')], threshold: .6 });
    }
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
      if (Math.abs(host.clientWidth - layout.width) < 1) return;
      cancelAnimationFrame(frame); size(); draw(Infinity);
    }) : null;
    observer?.observe(host);
    return () => { stop(); cancelAnimationFrame(frame); observer?.disconnect(); };
  }, [active, reduced, stats]);
  return <div ref={wrap} className="year-calendar year-reveal">
    <canvas ref={canvas} aria-hidden="true" />
    <p className="year-calendar-caption"><span className="year-calendar-dot" aria-hidden="true" />{plural(stats.trainingDays, 'day')} with training{stats.preview ? ' so far' : ''}</p>
  </div>;
}

function useFormat(units) {
  const unit = weightUnit(units);
  const load = kg => `${number(displayWeight(kg, units))} ${unit}`;
  const set = item => `${load(item.weight)} × ${item.reps}`;
  return { unit, load, set, weight: kg => Number(displayWeight(kg, units)), volume: kg => Number(displayWeight(kg, units)) };
}

// Neutral: more reads as more, fewer simply names last year's number.
function versusLastYear(current, before, year, word) {
  if (current > before) return `${plural(current - before, word)} more than in ${year}.`;
  if (current === before) return `Same as ${year}.`;
  return `${year}: ${plural(before, word)}.`;
}
const lastYearNote = (stats, value, format = number) => stats.previous ? `${stats.previous.year}: ${format(value)}` : null;
const fullTime = time => time.counted > 0 && time.counted === time.of;

// From → to, where the result counts up from the first session's number.
function Pair({ id, item, format, active }) {
  const to = item.loadGain > 0
    ? <><CountUp id={`${id}:w`} from={format.weight(item.from.weight)} value={format.weight(item.to.weight)} active={active} /> {format.unit} × {item.to.reps}</>
    : <>{format.load(item.to.weight)} × <CountUp id={`${id}:r`} from={item.from.reps} value={item.to.reps} active={active} /></>;
  return <span className="year-pair"><span>{format.set(item.from)}</span><span className="year-pair-to"><span aria-hidden="true">→</span><span className="visually-hidden"> to </span><strong>{to}</strong></span></span>;
}
function gainLabel(item, format) {
  const parts = [];
  if (item.loadGain > 0) parts.push(`+${format.load(item.loadGain)}`);
  if (item.repGain > 0) parts.push(`+${plural(item.repGain, 'rep')}`);
  return parts.join(' · ');
}
// Where the first session sat relative to the best: the bar grows the gain.
const gainShare = item => item.loadGain > 0 ? item.from.weight / item.to.weight : item.from.reps / item.to.reps;

// 24 hourly bars, drawn from midnight. The busiest three hours are marked.
function Clock({ clock }) {
  const max = Math.max(1, ...clock.hours);
  const peak = new Set([0, 1, 2].map(offset => (clock.peak.start + offset) % 24));
  return <div className="year-clock year-reveal" aria-hidden="true">
    <ol>{clock.hours.map((count, hour) => <li key={hour} className={peak.has(hour) ? 'is-peak' : undefined}><i style={{ '--h': count / max, '--m': hour }} /></li>)}</ol>
    <p><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></p>
  </div>;
}
const dayPart = hour => hour < 5 ? 'night owl' : hour < 11 ? 'morning lifter' : hour < 16 ? 'midday lifter' : hour < 21 ? 'evening lifter' : 'night owl';

function Page({ page, stats, units, today, active, name, onStats, onReplay }) {
  const format = useFormat(units);
  const p = { active };
  const year = stats.year;
  switch (page.kind) {
    case 'empty': return <div className="year-page-body is-centered">
      <p className="year-eyebrow year-reveal">{stats.preview ? 'YOUR YEAR SO FAR' : 'YOUR YEAR IN ROOK'}</p>
      <h2 className="year-display year-reveal">{year}</h2>
      <p className="year-lede year-reveal">No training was logged in {year}. Workouts you log will appear in next year’s review.</p>
    </div>;
    case 'intro': {
      const headline = yearHeadline(stats);
      const line = headline.kind === 'improvement' ? `Your biggest jump this year: ${headline.name}.`
        : headline.kind === 'records' ? `New personal records on ${plural(headline.count, 'exercise')}.`
          : headline.kind === 'reps' ? `More reps on ${headline.name} than when you started.`
            : headline.kind === 'blocks' ? `${plural(headline.count, 'training block')} finished.` : 'Here is your year of training.';
      return <div className="year-page-body is-centered is-intro">
        <p className="year-eyebrow year-reveal">{stats.preview ? 'YOUR YEAR SO FAR' : 'YOUR YEAR IN ROOK'}</p>
        <h2 className="year-display">{year}</h2>
        <p className="year-lede year-reveal">{line}</p>
        <p className="year-hint year-reveal" aria-hidden="true">Swipe or tap Next</p>
      </div>;
    }
    case 'workouts': return <div className="year-page-body">
      <p className="year-eyebrow year-reveal">SHOWING UP</p>
      <p className="year-big year-reveal"><CountUp id="workouts" value={stats.workouts} {...p} /></p>
      <h2 className="year-title year-reveal">{stats.workouts === 1 ? 'workout' : 'workouts'}</h2>
      <p className="year-lede year-reveal">on {plural(stats.strengthDays, 'different day')}.</p>
      {stats.firstDay && stats.lastDay !== stats.firstDay && <p className="year-note year-reveal">First on {shortDate(stats.firstDay)}, last on {shortDate(stats.lastDay)}.</p>}
      {stats.previous && <p className="year-note year-reveal">{versusLastYear(stats.workouts, stats.previous.workouts, stats.previous.year, 'workout')}</p>}
    </div>;
    case 'rhythm': {
      const max = Math.max(1, ...stats.months.map(month => month.workouts + month.activities));
      return <div className="year-page-body">
        <p className="year-eyebrow year-reveal">YOUR RHYTHM</p>
        <p className="year-big year-reveal"><CountUp id="weeks" value={stats.activeWeeks} {...p} /><small> / {stats.weeksInYear}</small></p>
        <h2 className="year-title year-reveal">weeks with training</h2>
        <ol className="year-months year-reveal" aria-label="Workouts by month">
          {stats.months.map(month => <li key={month.index} className={stats.topMonth?.index === month.index ? 'is-top' : undefined}
            aria-label={`${monthName(month.index)}: ${plural(month.workouts, 'workout')}${month.activities ? `, ${plural(month.activities, 'activity', 'activities')}` : ''}`}>
            <span className="year-month-bar" aria-hidden="true"><i style={{ '--h': (month.workouts + month.activities) / max, '--a': month.activities / Math.max(1, month.workouts + month.activities), '--m': month.index }} /></span>
            <small aria-hidden="true">{monthName(month.index)[0]}</small>
          </li>)}
        </ol>
        {stats.topMonth && <p className="year-lede year-reveal">Busiest month: <strong>{new Intl.DateTimeFormat('en', { month: 'long' }).format(new Date(year, stats.topMonth.index, 1))}</strong>, {plural(stats.topMonth.workouts, 'workout')}.</p>}
        {stats.longestWeekRun >= 3 && <p className="year-note year-reveal">Longest run: {plural(stats.longestWeekRun, 'week')} in a row with training.</p>}
      </div>;
    }
    case 'time': {
      const { time } = stats, big = time.totalSeconds >= 36000, days = daysAndHours(time.totalSeconds);
      return <div className="year-page-body">
        <p className="year-eyebrow year-reveal">LOGGED TRAINING TIME</p>
        <p className={`year-big year-reveal${big ? '' : ' is-text'}`}>{big ? <><CountUp id="hours" value={hoursValue(time.totalSeconds)} decimals={1} {...p} /><small> hours</small></> : <span className="year-count-static">{durationLabel(time.totalSeconds)}</span>}</p>
        {days && <p className="year-lede year-reveal">That’s <strong>{days}</strong> of training, back to back.</p>}
        <dl className="year-facts year-reveal">
          <div><dt>Typical session</dt><dd>{durationLabel(time.typicalSeconds)}</dd></div>
          {time.longest && <div><dt>Longest</dt><dd>{durationLabel(time.longest.seconds)}<small>{time.longest.name} · {shortDate(time.longest.day)}</small></dd></div>}
        </dl>
        {time.counted < time.of && <p className="year-note year-reveal">From {time.counted} of {plural(time.of, 'workout')} with a recorded duration.</p>}
      </div>;
    }
    case 'clock': {
      const { clock } = stats, start = clock.peak.start;
      return <div className="year-page-body">
        <p className="year-eyebrow year-reveal">YOUR TRAINING CLOCK</p>
        <h2 className="year-title is-large year-reveal">You’re an <em>{dayPart((start + 1) % 24)}</em>.</h2>
        <Clock clock={clock} />
        <p className="year-lede year-reveal">Most sessions started between <strong>{clockLabel(start)}</strong> and <strong>{clockLabel(start + 3)}</strong>.</p>
        {clock.topWeekday != null && <p className="year-note year-reveal">Your favourite day: {WEEKDAYS[clock.topWeekday]}, with {plural(clock.weekdays[clock.topWeekday], 'workout')}.</p>}
        {clock.counted < stats.workouts && <p className="year-note year-reveal">From {clock.counted} of {plural(stats.workouts, 'workout')} with a recorded start time.</p>}
      </div>;
    }
    case 'work': {
      const moved = Math.round(format.volume(stats.volumeKg)), cars = Math.floor(stats.volumeKg / CAR_KG);
      return <div className="year-page-body">
        <p className="year-eyebrow year-reveal">THE WORK</p>
        <ul className="year-stack">
          <li className="year-reveal"><strong><CountUp id="sets" value={stats.sets} {...p} /></strong><span>sets</span></li>
          <li className="year-reveal"><strong><CountUp id="reps" value={stats.reps} {...p} /></strong><span>reps</span></li>
          {stats.volumeKg > 0 && <li className="year-reveal"><strong><CountUp id="volume" value={moved} {...p} /></strong><span>{format.unit} moved</span>
            {cars >= 2 && <small className="year-stack-compare">About the weight of {number(cars)} cars.</small>}</li>}
        </ul>
        {stats.volumeKg > 0 && <p className="year-note year-reveal">Logged weight × reps. Bodyweight, assisted and timed sets are not included.{cars >= 2 ? ' A car here is 1.5 t.' : ''}</p>}
        {stats.holdSeconds >= 60 && <p className="year-note year-reveal">Plus {durationLabel(stats.holdSeconds)} of timed holds.</p>}
      </div>;
    }
    case 'records': {
      const [hero, ...rest] = stats.records.top;
      return <div className="year-page-body is-records">
        <p className="year-eyebrow year-reveal"><PersonalBestTrophy /> PERSONAL RECORDS</p>
        <p className="year-big is-record year-reveal"><span className="year-halo" aria-hidden="true" /><CountUp id="records" value={stats.records.sessions} {...p} /></p>
        <h2 className="year-title year-reveal">{stats.records.sessions === 1 ? 'new record' : 'new records'}</h2>
        <p className="year-lede year-reveal">across {plural(stats.records.exercises, 'exercise')}, measured against everything you logged before.</p>
        {hero && <div className="year-record-hero year-reveal">
          <Art exerciseId={hero.exerciseId} />
          <span><strong>{hero.name}</strong>
            <span className="year-record-set">Best <b><CountUp id="hero" value={format.weight(hero.weight)} {...p} /> {format.unit} × {hero.reps}</b></span>
            <small>{plural(hero.count, 'record')}{/^\d{4}-\d{2}-\d{2}$/.test(hero.date || '') ? ` · set on ${shortDate(hero.date)}` : ''}</small></span>
        </div>}
        {!!rest.length && <ul className="year-list">
          {rest.map(item => <li key={item.exerciseId} className="year-reveal">
            <Art exerciseId={item.exerciseId} /><span><strong>{item.name}</strong><small>Best {format.set(item)} · {plural(item.count, 'record')}</small></span>
          </li>)}
        </ul>}
      </div>;
    }
    case 'improvements': return <div className="year-page-body">
      <p className="year-eyebrow year-reveal">BIGGEST IMPROVEMENTS</p>
      <h2 className="year-title year-reveal">From your first session of the year to your best</h2>
      <ul className="year-list is-cards">
        {stats.improvements.map((item, index) => <li key={item.exerciseId} className="year-reveal" style={{ '--i': index }}>
          <Art exerciseId={item.exerciseId} className="year-parallax" /><span><strong>{item.name}</strong><Pair id={`imp:${item.exerciseId}`} item={item} format={format} active={active} />
            <span className="year-gain" style={{ '--from': gainShare(item) }} aria-hidden="true"><i /></span><small>{gainLabel(item, format)}</small></span>
        </li>)}
      </ul>
    </div>;
    case 'favorites': return <div className="year-page-body">
      <p className="year-eyebrow year-reveal">YOUR REGULARS</p>
      <h2 className="year-title year-reveal">The exercises you came back to</h2>
      <ol className="year-list is-ranked">
        {stats.topExercises.map((item, index) => <li key={item.exerciseId || item.name} className="year-reveal">
          <b aria-hidden="true">{index + 1}</b><Art exerciseId={item.exerciseId} /><span><strong>{item.name}</strong><small>{plural(item.sessions, 'session')} · {plural(item.sets, 'set')}</small></span>
        </li>)}
      </ol>
      {!!stats.focus.length && <div className="year-focus year-reveal">
        <p className="year-note">Most of your sets went to</p>
        <ul>{stats.focus.map((item, index) => <li key={item.muscle}><span>{item.muscle}</span><i aria-hidden="true"><b style={{ '--w': item.share, '--m': index }} /></i><small>{Math.round(item.share * 100)}%</small></li>)}</ul>
      </div>}
    </div>;
    case 'beyond': return <div className="year-page-body">
      <p className="year-eyebrow year-reveal">BEYOND THE LIFTS</p>
      <ul className="year-stack">
        {!!stats.blocks.length && <li className="year-reveal"><strong><CountUp id="blocks" value={stats.blocks.length} {...p} /></strong><span>{stats.blocks.length === 1 ? 'training block finished' : 'training blocks finished'}</span>
          <small>{stats.blocks.length === 1 ? stats.blocks[0].name : `Last: ${stats.blocks.at(-1).name}, ${shortDate(stats.blocks.at(-1).completedAt)}`}</small></li>}
        {!!stats.conditioning.sessions && <li className="year-reveal"><strong><CountUp id="conditioning" value={stats.conditioning.sessions} {...p} /></strong><span>conditioning {stats.conditioning.sessions === 1 ? 'session' : 'sessions'}</span>
          {stats.conditioning.counted > 0 && <small>{durationLabel(stats.conditioning.seconds)} logged, separate from strength time</small>}</li>}
        {!!stats.otherActivities.sessions && <li className="year-reveal"><strong><CountUp id="other" value={stats.otherActivities.sessions} {...p} /></strong><span>cardio and mobility {stats.otherActivities.sessions === 1 ? 'session' : 'sessions'}</span>
          {stats.otherActivities.counted > 0 && <small>{durationLabel(stats.otherActivities.seconds)} logged</small>}</li>}
      </ul>
    </div>;
    case 'finale': return <div className="year-page-body is-finale">
      <p className="year-eyebrow year-reveal">{year} IN NUMBERS</p>
      <h2 className="year-title is-large year-reveal">{stats.preview ? 'Your year so far.' : name ? `That was your year, ${name}.` : 'That was your year.'}</h2>
      <YearCalendar stats={stats} today={today} active={active} />
      <dl className="year-grid">
        <div className="year-reveal"><dt>Workouts</dt><dd>{number(stats.workouts)}</dd></div>
        {stats.time.counted > 0 && <div className="year-reveal"><dt>Logged time</dt><dd>{stats.time.totalSeconds >= 36000 ? `${hoursValue(stats.time.totalSeconds)} h` : durationLabel(stats.time.totalSeconds)}</dd></div>}
        {stats.activeWeeks > 0 && <div className="year-reveal"><dt>Active weeks</dt><dd>{stats.activeWeeks}</dd></div>}
        <div className="year-reveal"><dt>Sets</dt><dd>{number(stats.sets)}</dd></div>
        {stats.records.sessions > 0 && <div className="year-reveal"><dt>Records</dt><dd>{number(stats.records.sessions)}</dd></div>}
        {stats.blocks.length > 0 && <div className="year-reveal"><dt>Blocks</dt><dd>{stats.blocks.length}</dd></div>}
      </dl>
      <div className="year-finale-actions year-reveal">
        <ShareButton stats={stats} units={units} />
        <div className="year-finale-links">
          <button type="button" className="text-button year-finale-stats" onClick={onStats}>All year stats<NavigationChevron /></button>
          {onReplay && <button type="button" className="text-button year-finale-stats" onClick={onReplay}>Play again</button>}
        </div>
      </div>
      <RookMark className="year-finale-mark year-reveal" />
    </div>;
    default: return null;
  }
}
// Drawn on the device; Rook uploads nothing. Cancelling the share sheet is
// not an error.
function ShareButton({ stats, units }) {
  const [status, setStatus] = useState('idle');
  const share = async () => {
    if (status === 'working') return;
    setStatus('working');
    try {
      const result = await shareYearCard(stats, { units });
      setStatus(result === 'downloaded' ? 'saved' : 'idle');
    } catch { setStatus('error'); }
  };
  return <>
    <button type="button" className="button primary" onClick={share} disabled={status === 'working'} aria-describedby="year-share-status">{status === 'working' ? 'PREPARING IMAGE…' : 'SHARE'}</button>
    <p id="year-share-status" className="year-share-status" role="status">{status === 'saved' ? 'Image saved. Only totals and one lift are shown.' : status === 'error' ? 'The image could not be created. Try again.' : ''}</p>
  </>;
}

function AllStats({ stats, units, onBack }) {
  const format = useFormat(units);
  const rows = [
    ['Workouts', number(stats.workouts), lastYearNote(stats, stats.previous?.workouts)],
    ['Training days', number(stats.trainingDays), stats.trainingDays !== stats.strengthDays ? 'Includes conditioning and cardio days' : null],
    ['Weeks with training', `${stats.activeWeeks} of ${stats.weeksInYear}`, lastYearNote(stats, stats.previous?.activeWeeks)],
    stats.longestWeekRun > 1 && ['Longest run of weeks', plural(stats.longestWeekRun, 'week'), 'Calendar weeks in a row with training'],
    stats.clock?.peak && ['Usual start', `${clockLabel(stats.clock.peak.start)}–${clockLabel(stats.clock.peak.start + 3)}`, `${stats.clock.peak.count} of ${stats.clock.counted} timed starts`],
    stats.topMonth && ['Busiest month', `${new Intl.DateTimeFormat('en', { month: 'long' }).format(new Date(stats.year, stats.topMonth.index, 1))} · ${plural(stats.topMonth.workouts, 'workout')}`],
    ['Logged training time', stats.time.counted ? durationLabel(stats.time.totalSeconds) : 'Not recorded', stats.time.counted < stats.time.of ? `${stats.time.counted} of ${stats.time.of} workouts have a recorded duration`
      : stats.previous && fullTime(stats.previous.time) ? lastYearNote(stats, stats.previous.time.totalSeconds, durationLabel) : null],
    stats.time.counted > 0 && ['Typical session', durationLabel(stats.time.typicalSeconds), 'Median of recorded durations'],
    stats.time.longest && ['Longest session', durationLabel(stats.time.longest.seconds), `${stats.time.longest.name} · ${shortDate(stats.time.longest.day)}`],
    ['Sets', number(stats.sets), lastYearNote(stats, stats.previous?.sets)],
    ['Reps', number(stats.reps)],
    stats.volumeKg > 0 && ['Weight moved', `${number(Math.round(format.volume(stats.volumeKg)))} ${format.unit}`, `From ${plural(stats.volumeSets, 'set')} with logged external weight`],
    stats.holdSeconds > 0 && ['Timed holds', durationLabel(stats.holdSeconds)],
    ['Personal records', number(stats.records.sessions), stats.records.sessions ? `On ${plural(stats.records.exercises, 'exercise')}` : null],
    ['Different exercises', number(stats.distinctExercises)],
    stats.deloadWorkouts > 0 && ['Deload workouts', number(stats.deloadWorkouts), 'Counted as training, kept apart from records'],
    stats.movedWorkouts > 0 && ['Moved workouts', number(stats.movedWorkouts), 'Counted on the day you trained'],
    stats.importedWorkouts > 0 && ['Imported workouts', number(stats.importedWorkouts)],
    ['Training blocks finished', number(stats.blocks.length)],
    stats.conditioning.sessions > 0 && ['Conditioning', plural(stats.conditioning.sessions, 'session'), stats.conditioning.counted ? `${durationLabel(stats.conditioning.seconds)} logged` : null],
    stats.otherActivities.sessions > 0 && ['Cardio and mobility', plural(stats.otherActivities.sessions, 'session'), stats.otherActivities.counted ? `${durationLabel(stats.otherActivities.seconds)} logged` : null],
  ].filter(Boolean);
  return <div className="year-stats">
    <p className="eyebrow">ALL YEAR STATS</p>
    <h2>{stats.year}</h2>
    <dl>{rows.map(([label, value, note]) => <div key={label}><dt>{label}{note && <small>{note}</small>}</dt><dd>{value}</dd></div>)}</dl>
    <p className="sheet-footnote">Counted from completed workouts on the day you trained. Corrections replace the original record. Records compare against all earlier history and leave out deload sessions. Logged time uses saved durations only; missing durations are not filled in.</p>
    <button type="button" className="button secondary" onClick={onBack}>BACK TO STORY</button>
  </div>;
}

const firstName = state => String(state.profile?.name || '').trim().split(/\s+/)[0]?.slice(0, 24) || null;

// Horizontal pages with a gesture that follows the finger. The committed page
// index is the only navigation state, so fast taps can't skip or desync pages.
export function YearInReview({ state, close, initialYear, today = isoDay() }) {
  const years = useMemo(() => yearReviewYears(state, today), [state.workouts, state.optionalSessions, today]);
  const [year, setYear] = useState(initialYear && years.includes(initialYear) ? initialYear : years[0]);
  const stats = useMemo(() => year ? yearInReview(state, year, today) : null, [state.workouts, state.optionalSessions, state.completedTrainingBlocks, state.program?.trainingBlock, year, today]);
  const pages = useMemo(() => stats ? yearReviewPages(stats) : [{ kind: 'empty' }], [stats]);
  const [index, setIndex] = useState(0), [view, setView] = useState('story');
  const reduced = usePrefersReducedMotion();
  const name = firstName(state);
  // One opening per viewing: on open, on a year change and on Play again.
  // Ordinary renders and page changes never restart it.
  const opens = pages[0]?.kind === 'intro';
  const [opening, setOpening] = useState(() => ({ run: 0, phase: opens && hasMotionEngine() ? 'play' : 'done', fast: false }));
  const seen = useRef(new Set());
  const motion = useMemo(() => ({ reduced, seen: seen.current, year: `${year}:${opening.run}` }), [reduced, year, opening.run]);
  const host = useRef(null), viewport = useRef(null), track = useRef(null), drag = useRef(null), live = useRef(null);
  const last = pages.length - 1;
  const playing = opening.phase === 'play';
  const resolveOpening = useCallback(fast => setOpening(current => current.phase === 'play' ? { ...current, phase: 'resolve', fast } : current), []);
  const replay = useCallback(() => {
    seen.current.clear();
    setIndex(0); setView('story');
    setOpening(current => ({ run: current.run + 1, phase: opens && hasMotionEngine() ? 'play' : 'done', fast: false }));
  }, [opens]);
  const goTo = useCallback(next => {
    resolveOpening(true);
    setIndex(current => Math.max(0, Math.min(last, typeof next === 'function' ? next(current) : next)));
  }, [last, resolveOpening]);
  const firstYear = useRef(year);
  useEffect(() => {
    if (firstYear.current === year) return;
    firstYear.current = null;
    replay();
  }, [year]);
  useEffect(() => {
    if (opening.phase !== 'resolve') return undefined;
    const timer = setTimeout(() => setOpening(current => current.phase === 'resolve' ? { ...current, phase: 'done' } : current), opening.fast ? 300 : 420);
    return () => clearTimeout(timer);
  }, [opening.phase, opening.fast]);
  useLayoutEffect(() => { track.current?.style.setProperty('--drag', '0'); }, [index]);
  useEffect(() => { viewport.current?.querySelectorAll('.year-page')[index]?.scrollTo?.({ top: 0 }); }, [index]);
  // Stagger each page's content in reading order.
  useLayoutEffect(() => {
    viewport.current?.querySelectorAll('.year-page').forEach(page => page.querySelectorAll('.year-reveal').forEach((item, order) => item.style.setProperty('--r', order)));
  }, [index, pages, view]);

  const onPointerDown = event => {
    if (event.button > 0 || event.target.closest('button, a, select, input')) return;
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, axis: null, dx: 0, width: viewport.current.clientWidth, lastX: event.clientX, lastTime: event.timeStamp, velocity: 0 };
  };
  const onPointerMove = event => {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    const dx = event.clientX - state.x, dy = event.clientY - state.y;
    if (!state.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      state.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
      if (state.axis === 'y') { drag.current = null; return; }
      viewport.current.setPointerCapture?.(event.pointerId);
      track.current.classList.add('is-dragging');
    }
    // Resist past the first and last page.
    const edge = index === 0 && dx > 0 || index === last && dx < 0;
    state.dx = edge ? dx / 3 : dx;
    // Velocity over the latest move, so a quick flick turns the page.
    const elapsed = event.timeStamp - state.lastTime;
    if (elapsed > 0) state.velocity = (event.clientX - state.lastX) / elapsed;
    state.lastX = event.clientX; state.lastTime = event.timeStamp;
    track.current.style.setProperty('--drag', String(state.dx / state.width));
  };
  const endDrag = (event, cancelled = false) => {
    const state = drag.current;
    if (!state || state.id !== event.pointerId) return;
    drag.current = null;
    if (state.axis !== 'x') return;
    track.current.classList.remove('is-dragging');
    const distance = state.dx / state.width;
    const velocity = event.timeStamp - state.lastTime < 80 ? state.velocity : 0;
    track.current.style.setProperty('--drag', '0');
    if (!cancelled && (distance < -0.22 || velocity < -0.5)) goTo(i => i + 1);
    else if (!cancelled && (distance > 0.22 || velocity > 0.5)) goTo(i => i - 1);
  };
  const onKeyDown = event => {
    if (playing && event.key !== 'Escape' && event.key !== 'Tab') { event.preventDefault(); resolveOpening(true); return; }
    if (view !== 'story' || event.target.closest('select')) return;
    if (event.key === 'ArrowRight') { event.preventDefault(); goTo(i => i + 1); }
    if (event.key === 'ArrowLeft') { event.preventDefault(); goTo(i => i - 1); }
  };
  const pageLabel = kind => ({ empty: 'No training', intro: 'Introduction', workouts: 'Workouts', rhythm: 'Weeks and months', time: 'Logged training time', clock: 'When you train', work: 'Sets, reps and weight', records: 'Personal records', improvements: 'Biggest improvements', favorites: 'Your regulars', beyond: 'Blocks and conditioning', finale: 'Your year in numbers' })[kind];
  const units = state.profile?.units;
  const phaseClass = opening.phase === 'play' ? ' is-opening' : opening.phase === 'resolve' ? ` is-resolving${opening.fast ? ' is-fast' : ''}` : '';

  return <section ref={host} role="dialog" aria-modal="true" className={`screen year-review${reduced ? ' is-reduced-motion' : ''}${phaseClass}`} aria-label={`Your year in Rook${year ? `, ${year}` : ''}`} onKeyDown={onKeyDown}>
    <Motion.Provider value={motion}>
      <header className="year-review-bar">
        {view === 'story' && pages.length > 1 && <ol className="year-progress" aria-label="Pages">
          {pages.map((page, i) => <li key={page.kind}><button type="button" aria-label={`Page ${i + 1} of ${pages.length}: ${pageLabel(page.kind)}`} aria-current={i === index ? 'step' : undefined}
            className={i < index ? 'is-done' : i === index ? 'is-current' : undefined} onClick={() => goTo(i)}><i /></button></li>)}
        </ol>}
        <div className="year-review-controls">
          {years.length > 1 ? <label className="year-select"><span className="visually-hidden">Year</span>
            <select value={year} onChange={event => setYear(Number(event.target.value))}>{years.map(item => <option key={item} value={item}>{item}</option>)}</select></label>
            : <span className="year-select-static">{year}</span>}
          <button type="button" className="year-close" aria-label="Close year in review" onClick={close}><span aria-hidden="true">×</span></button>
        </div>
      </header>
      {view === 'stats' && stats ? <div className="year-stats-scroll"><AllStats stats={stats} units={units} onBack={() => setView('story')} /></div> : <>
        <div ref={viewport} className="year-viewport" data-horizontal-gesture="true" onPointerDown={onPointerDown} onPointerMove={onPointerMove}
          onPointerUp={event => endDrag(event)} onPointerCancel={event => endDrag(event, true)} onLostPointerCapture={event => { if (event.target === viewport.current) endDrag(event, true); }}>
          <div ref={track} className="year-track" style={{ '--index': index }}>
            {pages.map((page, i) => <section key={`${year}-${page.kind}`} className={`year-page is-${page.kind}${i === index ? ' is-active' : ''}`}
              style={{ '--offset': i - index }} aria-hidden={i !== index} inert={i !== index ? '' : undefined} aria-roledescription="page" aria-label={pageLabel(page.kind)}>
              {Math.abs(i - index) <= 1 && <Page page={page} stats={stats || { year }} units={units} today={today} name={name} active={i === index && !playing}
                onStats={() => setView('stats')} onReplay={opens ? replay : null} />}
            </section>)}
          </div>
        </div>
        <p ref={live} className="visually-hidden" aria-live="polite">{`Page ${index + 1} of ${pages.length}: ${pageLabel(pages[index]?.kind)}`}</p>
        {pages.length > 1 && <footer className="year-review-nav">
          <button type="button" className="year-nav-button" aria-label="Previous page" disabled={index === 0} onClick={() => goTo(i => i - 1)}><NavigationChevron direction="left" /></button>
          <span aria-hidden="true">{index + 1} / {pages.length}</span>
          {index < last ? <button type="button" className="year-nav-button is-next" aria-label="Next page" onClick={() => goTo(i => i + 1)}><span>NEXT</span><NavigationChevron /></button>
            : <button type="button" className="year-nav-button is-next is-done" onClick={close}><span>DONE</span></button>}
        </footer>}
        {opening.phase !== 'done' && stats && <YearOpening key={`${year}-${opening.run}`} year={stats.year} days={stats.trainingDayList} today={stats.preview ? today : null}
          name={name} preview={stats.preview} reduced={reduced} resolving={opening.phase === 'resolve'} fast={opening.fast}
          onResolve={() => resolveOpening(false)} onSkip={() => resolveOpening(true)} />}
      </>}
    </Motion.Provider>
  </section>;
}

// Hiding a preview doesn't hide January's final review.
const reviewKey = (state, year, today) => `${state.profile?.id}:${year}${year === yearOfReview(today) ? ':preview' : ''}`;
const yearOfReview = today => Number(today.slice(0,4));
const DISMISS_KEY = 'rook.year-review.dismissed.v1';
export function yearReviewCardYear(state, today = isoDay()) {
  if (state.activeWorkout || state.activeOptionalSession) return null;
  const year = yearOfReview(today) - Number(today.slice(5,7) === '01');
  if (!yearReviewUnlocked(year, today)) return null;
  if (!yearReviewYears(state, today).includes(year)) return null;
  try { if (JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]').includes(reviewKey(state, year, today))) return null; } catch { /* Storage may be unavailable; show the card. */ }
  return year;
}
export function YearReviewTodayCard({ state, open, today = isoDay() }) {
  const [hidden, setHidden] = useState(false);
  const year = yearReviewCardYear(state, today);
  if (!year || hidden === reviewKey(state, year, today)) return null;
  const preview = year === yearOfReview(today);
  const dismiss = () => {
    try { const list = JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]'); localStorage.setItem(DISMISS_KEY, JSON.stringify([...new Set([...list, reviewKey(state, year, today)])].slice(-10))); } catch { /* Hide for this visit only. */ }
    setHidden(reviewKey(state, year, today));
  };
  return <section className="year-review-card" aria-label={`Your year in Rook ${year}`}>
    <div><p className="eyebrow">YOUR YEAR IN ROOK</p><strong>{preview ? 'Your year so far' : `${year} is ready`}</strong><p>{preview ? 'Updates with each workout through Dec 31.' : 'A look back at your training year.'}</p></div>
    <div className="year-review-card-actions"><button type="button" className="text-button" onClick={() => open(year)}>OPEN</button>
      <button type="button" className="text-button is-quiet" onClick={dismiss}>NOT NOW</button></div>
    <span className="year-review-card-mark" aria-hidden="true">{year}</span>
  </section>;
}
export function YearReviewProgressEntry({ state, open, today = isoDay() }) {
  const years = yearReviewYears(state, today);
  if (!years.length) return null;
  return <section className="year-review-entry">
    <p className="eyebrow">YEAR IN REVIEW</p>
    {years.map(year => <button type="button" key={year} className="list-row year-review-entry-row" onClick={() => open(year)}>
      <span><strong>{year === yearOfReview(today) ? 'Your year so far' : 'Your year in Rook'} · {year}</strong><small>Your training year as a short story</small></span>
      <NavigationChevron />
    </button>)}
  </section>;
}
