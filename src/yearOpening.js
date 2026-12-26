// Geometry and timing for the opening of "Your year in Rook".
//
// Every day of the year is one dot on a week-by-week calendar; days with
// training are lit. The lived days then travel, in calendar order, into the
// year's own numerals and resolve into the real type. Nothing here is
// invented: a lit dot is a real training day, and an unlit one is a real day
// without training. Pure functions only, so the layout can be tested without
// a canvas.

const pad = value => String(value).padStart(2, '0');
export const dayKey = (year, month, day) => `${year}-${pad(month + 1)}-${pad(day)}`;

// All days of a year with their calendar cell: columns are Monday-first weeks,
// rows are weekdays.
export function yearCalendar(year) {
  const first = new Date(year, 0, 1, 12);
  const offset = (first.getDay() + 6) % 7;
  const days = [];
  for (let date = new Date(first), index = 0; date.getFullYear() === year; date.setDate(date.getDate() + 1), index++) {
    const slot = index + offset;
    days.push({ key: dayKey(year, date.getMonth(), date.getDate()), index, column: Math.floor(slot / 7), row: slot % 7 });
  }
  return { days, columns: Math.floor((days.length - 1 + offset) / 7) + 1 };
}

// Dot spacing that fits the calendar in the given width, with a gentle cap so
// wide screens keep a fine texture.
export const calendarSpacing = (columns, width, max = 7.5) => Math.max(3, Math.min(max, width / columns));

// The last day that has happened. A December preview stops at today; future
// days stay faint and never join the numerals.
export function livedDays(calendar, year, today) {
  if (!today || Number(today.slice(0, 4)) > year) return calendar.days.length;
  if (Number(today.slice(0, 4)) < year) return 0;
  return calendar.days.filter(day => day.key <= today).length;
}

// Grid points that fall inside the glyphs. `inside(x, y)` reads a rendered
// mask. Spacing grows until the numerals need no more dots than there are
// lived days, so every dot in the year stands for at least one real day.
export function glyphCells(inside, box, maxCells, { start = box.height / 22, min = 3.2 } = {}) {
  let spacing = Math.max(min, start), cells = [];
  for (let attempt = 0; attempt < 8; attempt++) {
    cells = [];
    // Offset half a step so strokes are sampled through their middle.
    for (let x = box.x + spacing / 2; x < box.x + box.width; x += spacing)
      for (let y = box.y + spacing / 2; y < box.y + box.height; y += spacing)
        if (inside(x, y)) cells.push({ x, y });
    if (cells.length <= maxCells || !cells.length) break;
    spacing *= Math.sqrt(cells.length / maxCells) * 1.01;
  }
  // Left to right, so January writes the first numeral and December the last.
  cells.sort((a, b) => a.x - b.x || a.y - b.y);
  return { cells, spacing };
}

// Lived day i lands in cell floor(i * C / L). A cell is lit when any of its
// days had training; one representative dot stays visible per cell.
export function assignDays(calendar, lived, trained, cellCount) {
  const target = new Array(calendar.days.length).fill(-1);
  const lit = new Array(cellCount).fill(false);
  const representative = new Array(cellCount).fill(-1);
  if (!cellCount || !lived) return { target, lit, representative };
  for (let i = 0; i < lived; i++) {
    const cell = Math.min(cellCount - 1, Math.floor(i * cellCount / lived));
    target[i] = cell;
    const isTrained = trained.has(calendar.days[i].key);
    if (isTrained && !lit[cell]) { lit[cell] = true; representative[cell] = i; }
    else if (representative[cell] < 0) representative[cell] = i;
  }
  return { target, lit, representative };
}

// A small deterministic hash, so paths curve the same way on every replay.
export const hash01 = n => {
  let x = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
};

export const OPENING_TIMING = Object.freeze({
  sweepStart: 180, sweepPerColumn: 10, appear: 260, light: 120, lightDuration: 220,
  textOut: 980, flightStart: 1020, flightStagger: 340, flightJitter: 60, flight: 700,
  // The settled dots swell and take the ink colour, so the hand-over to the
  // real numerals reads as halftone resolving into solid type. The type
  // fades in while they are still settling.
  merge: 2080, mergeDuration: 420, resolve: 2300,
  // Reduced motion: dots and words only fade; nothing travels.
  reducedResolve: 1500, reducedDone: 1950,
});

const clamp01 = value => value < 0 ? 0 : value > 1 ? 1 : value;
const easeOut = t => 1 - (1 - t) ** 3;
const easeInOut = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;

// Builds the per-dot plan once; `drawOpening` only reads it each frame.
export function planOpening({ calendar, lived, trained, cells, spacing, grid, reduced }) {
  const { target, lit, representative } = assignDays(calendar, lived, trained, cells.length);
  const T = OPENING_TIMING, C = Math.max(1, cells.length);
  const dots = calendar.days.map((day, i) => {
    const x0 = grid.x + day.column * grid.spacing + grid.spacing / 2, y0 = grid.y + day.row * grid.spacing + grid.spacing / 2;
    const cell = target[i], end = cell >= 0 ? cells[cell] : null;
    const kept = cell >= 0 && representative[cell] === i;
    const appear = reduced ? 0 : T.sweepStart + day.column * T.sweepPerColumn;
    const flight = reduced || !end ? 0 : T.flightStart + (cell / C) * T.flightStagger + hash01(i) * T.flightJitter;
    // Curve perpendicular to the path, alternating sides, for an organic drift.
    let cx = 0, cy = 0;
    if (end) {
      const dx = end.x - x0, dy = end.y - y0, bend = (hash01(i + 7919) - .5) * .7;
      cx = (x0 + end.x) / 2 - dy * bend; cy = (y0 + end.y) / 2 + dx * bend;
    }
    return { x0, y0, x1: end?.x ?? x0, y1: end?.y ?? y0, cx, cy, trained: trained.has(day.key), future: i >= lived,
      kept, litCell: cell >= 0 && lit[cell], appear, flight };
  });
  // A sparse year's few lit days get a soft halo so a single dot still reads.
  const sparse = dots.filter(dot => dot.trained).length <= 12;
  return { dots, gridRadius: grid.spacing * .29, cellRadius: spacing * .36, reduced, sparse };
}

// Draws one frame at `t` ms. Colors are resolved rgb() strings.
export function drawOpening(ctx, plan, t, colors) {
  const T = OPENING_TIMING;
  for (const pass of ['faint', 'lit']) {
    ctx.fillStyle = pass === 'lit' ? colors.accent : colors.text;
    for (const dot of plan.dots) {
      let alpha, x = dot.x0, y = dot.y0, r = plan.gridRadius, lightness;
      if (plan.reduced) {
        const fade = clamp01(t / 400);
        lightness = dot.trained ? 1 : 0;
        alpha = fade * (dot.future ? .08 : dot.trained ? 1 : .2);
      } else {
        const appear = easeOut(clamp01((t - dot.appear) / T.appear));
        const light = dot.trained ? easeOut(clamp01((t - dot.appear - T.light) / T.lightDuration)) : 0;
        alpha = appear * (dot.future ? .08 : .2 + .8 * light);
        lightness = light;
        r *= .4 + .6 * appear;
        if (dot.future) alpha *= 1 - clamp01((t - T.textOut) / 300);
        else if (dot.flight) {
          const p = easeInOut(clamp01((t - dot.flight) / T.flight));
          if (p > 0) {
            const q = 1 - p;
            x = q * q * dot.x0 + 2 * q * p * dot.cx + p * p * dot.x1;
            y = q * q * dot.y0 + 2 * q * p * dot.cy + p * p * dot.y1;
            r = plan.gridRadius + (plan.cellRadius - plan.gridRadius) * p;
            // The cell takes the colour of its representative day.
            const goal = dot.litCell ? 1 : 0;
            lightness = lightness + (goal - lightness) * p;
            const restAlpha = dot.litCell ? 1 : .3;
            alpha = (alpha + (restAlpha - alpha) * p) * (dot.kept ? 1 : 1 - clamp01((p - .55) / .45));
          }
        }
      }
      if (!plan.reduced && t > T.merge && dot.kept) {
        const k = easeInOut(clamp01((t - T.merge) / T.mergeDuration));
        r = plan.cellRadius * (1 + .5 * k);
        lightness *= 1 - k;
        alpha = alpha + (1 - alpha) * k;
      }
      const share = pass === 'lit' ? lightness : 1 - lightness;
      const a = alpha * share;
      if (a < .01 || r < .2) continue;
      if (plan.sparse && pass === 'lit') {
        ctx.globalAlpha = a * .18;
        ctx.beginPath(); ctx.arc(x, y, r * 2.8, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

// Calendar for the finale: the same dots, settled. Revealed by a left-to-right
// sweep at `t` ms, or fully when `t` is Infinity.
export function drawCalendar(ctx, { calendar, lived, trained, spacing, x = 0, y = 0 }, t, colors) {
  const r = spacing * .3;
  for (const pass of ['faint', 'lit']) {
    ctx.fillStyle = pass === 'lit' ? colors.accent : colors.text;
    for (const day of calendar.days) {
      const isLit = trained.has(day.key);
      if ((pass === 'lit') !== isLit) continue;
      const appear = easeOut(clamp01((t - day.column * 14) / 320));
      const alpha = appear * (isLit ? 1 : day.index >= lived ? .07 : .16);
      if (alpha < .01) continue;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(x + day.column * spacing + spacing / 2, y + day.row * spacing + spacing / 2, r * (.5 + .5 * appear), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

// Resolves a theme token to an rgb() string canvas can always parse, including
// tokens defined with var() or color-mix().
export function resolveColor(host, token, fallback) {
  const probe = host.ownerDocument.createElement('span');
  probe.style.cssText = `position:absolute;visibility:hidden;color:var(${token}, ${fallback})`;
  host.appendChild(probe);
  const value = getComputedStyle(probe).color;
  probe.remove();
  return value || fallback;
}
