import {useState} from 'react';
import {isoDay} from './domain.js';
import {yearReviewYears,yearReviewUnlocked,REVIEW_PERIOD} from './yearInReview.js';
import './yearReviewCard.css';

// The same published story stays dismissed across New Year.
const reviewKey = (state, year) => `${state.profile?.id}:${year}`;
const yearOfReview = today => Number(today.slice(0,4));
const DISMISS_KEY = 'rook.year-review.dismissed.v1';
export function yearReviewCardYear(state, today = isoDay()) {
  if (state.activeWorkout || state.activeOptionalSession) return null;
  const year = yearOfReview(today) - Number(today.slice(5,7) === '01');
  if (!yearReviewUnlocked(year, today)) return null;
  if (!yearReviewYears(state, today).includes(year)) return null;
  try { if (JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]').includes(reviewKey(state, year))) return null; } catch { /* Storage may be unavailable; show the card. */ }
  return year;
}
export function YearReviewTodayCard({ state, open, today = isoDay(), fallback=null }) {
  const [hidden, setHidden] = useState(false);
  const year = yearReviewCardYear(state, today);
  if (!year || hidden === reviewKey(state, year)) return fallback;
  const dismiss = () => {
    try { const list = JSON.parse(localStorage.getItem(DISMISS_KEY) || '[]'); localStorage.setItem(DISMISS_KEY, JSON.stringify([...new Set([...list, reviewKey(state, year)])].slice(-10))); } catch { /* Hide for this visit only. */ }
    setHidden(reviewKey(state, year));
  };
  return <section className="year-review-card" aria-label={`Your year in Rook ${year}`}>
    <div><p className="eyebrow">YOUR YEAR IN ROOK</p><strong>{year} is ready</strong><p>{REVIEW_PERIOD}</p></div>
    <div className="year-review-card-actions"><button type="button" className="text-button" onClick={() => open(year)}>OPEN</button>
      <button type="button" className="text-button is-quiet" onClick={dismiss}>NOT NOW</button></div>
    <span className="year-review-card-mark" aria-hidden="true">{year}</span>
  </section>;
}
