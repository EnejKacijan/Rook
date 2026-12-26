import { useLayoutEffect, useRef } from 'react';
import { OPENING_TIMING, calendarSpacing, drawOpening, glyphCells, livedDays, planOpening, resolveColor, yearCalendar } from './yearOpening.js';

// The ROOK wordmark in type. The R monogram's provenance is still under
// review (docs/visual-provenance.json), so the story does not spread it.
export function RookMark({ className = '' }) {
  return <span className={`year-rook-mark ${className}`.trim()} aria-hidden="true">ROOK</span>;
}

// Renders the year's numerals, glyph by glyph at the positions the browser laid
// them out, into an alpha mask the dots can be sampled from.
function numeralMask(element, box) {
  const doc = element.ownerDocument, canvas = doc.createElement('canvas');
  canvas.width = Math.ceil(box.width); canvas.height = Math.ceil(box.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const css = getComputedStyle(element);
  ctx.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'alphabetic';
  const ascent = ctx.measureText('0').fontBoundingBoxAscent;
  const text = element.firstChild;
  if (!text || text.nodeType !== 3) return null;
  const range = doc.createRange();
  for (let i = 0; i < text.length; i++) {
    range.setStart(text, i); range.setEnd(text, i + 1);
    const rect = range.getBoundingClientRect();
    if (!rect.width) continue;
    const top = rect.top - box.top + (Number.isFinite(ascent) ? ascent : rect.height * .8);
    ctx.fillText(text.data[i], rect.left - box.left, top);
  }
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return (x, y) => {
    const px = Math.round(x), py = Math.round(y);
    return px >= 0 && py >= 0 && px < width && py < height && data[(py * width + px) * 4 + 3] > 140;
  };
}

// Plays once per mount. The parent owns the phase and decides when the opening
// ends; this component only draws and reports the moment to resolve.
export function YearOpening({ year, days, today, name, preview, reduced, resolving, fast, onResolve, onSkip }) {
  const root = useRef(null), canvas = useRef(null), text = useRef(null);
  const report = useRef({ onResolve, onSkip });
  report.current = { onResolve, onSkip };

  useLayoutEffect(() => {
    // Our own node: the parent's ref is attached only after this effect runs.
    const section = root.current?.closest('.year-review'), node = canvas.current;
    const yearEl = section?.querySelector('.year-page.is-intro .year-display');
    const page = yearEl?.closest('.year-page'), viewport = section?.querySelector('.year-viewport');
    const ctx = node?.getContext('2d');
    if (!yearEl || !page || !viewport || !ctx) { report.current.onSkip(); return undefined; }

    const frame = section.getBoundingClientRect(), dpr = Math.min(3, window.devicePixelRatio || 1);
    const width = frame.width, height = frame.height;
    node.width = Math.round(width * dpr); node.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // The intro page's position once the track rests on it, whatever its
    // current transform.
    const yearBox = yearEl.getBoundingClientRect(), pageBox = page.getBoundingClientRect(), viewBox = viewport.getBoundingClientRect();
    const shiftX = viewBox.left - pageBox.left - frame.left, shiftY = viewBox.top - pageBox.top - frame.top;
    const mask = numeralMask(yearEl, yearBox);
    if (!mask) { report.current.onSkip(); return undefined; }

    const calendar = yearCalendar(year), lived = livedDays(calendar, year, today), trained = new Set(days);
    const box = { x: yearBox.left + shiftX, y: yearBox.top + shiftY, width: yearBox.width, height: yearBox.height };
    const { cells, spacing } = glyphCells((x, y) => mask(x - box.x, y - box.y), box, lived);
    const gutter = width < 375 ? 18 : 24;
    const gridSpacing = calendarSpacing(calendar.columns, Math.min(width - gutter * 2, 420));
    const grid = { spacing: gridSpacing, x: (width - calendar.columns * gridSpacing) / 2, y: box.y + box.height / 2 - gridSpacing * 3.5 };
    text.current?.style.setProperty('--grid-top', `${grid.y}px`);
    const plan = planOpening({ calendar, lived, trained, cells, spacing, grid, reduced });
    const colors = { text: resolveColor(section, '--rook-text', '#1b1a19'), accent: resolveColor(section, '--rook-accent-fill', '#206b4c') };

    const end = reduced ? OPENING_TIMING.reducedResolve : OPENING_TIMING.resolve;
    let raf = 0, start = null, resolved = false;
    const tick = now => {
      start ??= now;
      const t = now - start;
      ctx.clearRect(0, 0, width, height);
      drawOpening(ctx, plan, reduced ? Math.min(t, end) : t, colors);
      if (t >= end && !resolved) { resolved = true; report.current.onResolve(); }
      // Keep drawing through the hand-over; the overlay fades over it.
      if (t < end + 600) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // A rotation or resize would misplace the dots; finish instead.
    const resize = () => report.current.onSkip();
    window.addEventListener('resize', resize);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); };
  }, []);

  const first = name ? `Hey, ${name}.` : null;
  const line = preview ? 'Let’s look at your year so far.' : 'Let’s look back at your year.';
  return <div ref={root} className={`year-opening${resolving ? ' is-resolving' : ''}${fast ? ' is-fast' : ''}${reduced ? ' is-reduced' : ''}`}
    aria-hidden="true" onPointerDown={event => { event.preventDefault(); report.current.onSkip(); }}>
    <canvas ref={canvas} className="year-opening-canvas" />
    <div ref={text} className="year-opening-text">
      {first && <p className="year-opening-hello">{first}</p>}
      <p className={first ? 'year-opening-line' : 'year-opening-hello'}>{line}</p>
    </div>
    <RookMark className="year-opening-mark" />
  </div>;
}
