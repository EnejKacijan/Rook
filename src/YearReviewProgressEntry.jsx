import { useMemo } from 'react';
import { isoDay } from './domain.js';
import { yearReviewCalendar } from './yearInReview.js';
import { NavigationChevron } from './NavigationChevron.jsx';
import { ExerciseNavigationButton } from './ExerciseNavigationButton.jsx';
import './yearReviewProgressEntry.css';

const dayCount = count => `${count} training ${count === 1 ? 'day' : 'days'}`;

function reviewRows(state, today) {
  // Use one scale so equal months have equal heights across all years.
  let peak = 1;
  const rows = yearReviewCalendar(state, today).map(([year, days]) => {
    const months = Array(12).fill(0);
    for (const day of days) months[Number(day.slice(5, 7)) - 1]++;
    peak = Math.max(peak, ...months);
    const preview = year === Number(today.slice(0, 4));
    return { year, months, summary: dayCount(days.size) + (preview ? ' so far' : '') };
  });
  return { rows, peak };
}

export function YearReviewProgressEntry({ state, open, today = isoDay() }) {
  const { rows, peak } = useMemo(() => reviewRows(state, today),
    [state.workouts, state.optionalSessions, today]);
  if (!rows.length) return null;
  return <section className="year-review-entry" aria-label="Year in review">
    <p className="eyebrow">YEAR IN REVIEW</p>
    <div className="year-review-list">
      {rows.map(({ year, months, summary }) => (
        <ExerciseNavigationButton key={year} className="year-review-entry-row" onClick={() => open(year)}
          aria-label={`${year}, ${summary}. View story`}>
          <span className="year-cover-copy">
            <strong>{year}</strong>
            <span className="year-cover-count">{summary}</span>
          </span>
          <span className="year-cover-months" aria-hidden="true">
            {months.map((count, index) => <span key={index} data-empty={!count || undefined}
              style={{ '--activity': count / peak }} />)}
          </span>
          <NavigationChevron />
        </ExerciseNavigationButton>
      ))}
    </div>
  </section>;
}
