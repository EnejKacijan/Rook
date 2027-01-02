import { WEEKDAYS, isoDay, uid, weeklyWorkoutSlots } from './domain.js';
import { chronologicalProgramDays, moveTrainingDay } from './planReorder.js';

export const MAX_SCRATCH_DAYS = 6;

export function nextTrainingWeekday(days) {
  const taken = new Set(days.map(day => day.weekday));
  const start = WEEKDAYS.indexOf(days.at(-1)?.weekday) + 1;
  for (let offset = 0; offset < WEEKDAYS.length; offset++) {
    const weekday = WEEKDAYS[(start + offset) % WEEKDAYS.length];
    if (!taken.has(weekday)) return weekday;
  }
  return null;
}

export function newTrainingDay(weekday, profile) {
  return {
    id: uid(`manual-day-${weekday}`),
    weekday,
    location: profile.environment === 'Home gym' ? 'Home' : 'Commercial gym',
    type: 'workout',
    name: `${weekday} Workout`,
    nameEdited: true,
    estimatedMinutes: 0,
    exercises: [],
  };
}

// Keep shared weekdays first. A deselected day can move to a newly selected
// slot without rebuilding its exercise IDs, sets, pairings or warm-up.
export function reconcileScratchDays(previous, selected, profile) {
  const ordered = chronologicalProgramDays(previous);
  const displaced = ordered.filter(day => !selected.includes(day.weekday));
  const days = selected.map(weekday => {
    const retained = ordered.find(day => day.weekday === weekday);
    if (retained) return retained;
    return displaced.length
      ? moveTrainingDay(displaced.shift(), weekday)
      : newTrainingDay(weekday, profile);
  });
  return { days, removed: displaced };
}

export function prepareWeeklyEdit(original, draft, today = isoDay()) {
  const previous = weeklyWorkoutSlots(original);
  const sameSchedule = previous.length === draft.days.length && previous.every(day =>
    draft.days.some(item => item.id === day.id && item.weekday === day.weekday));
  if (sameSchedule) {
    // Exercise-only edits keep the original sequence and rotation anchor.
    if (previous === original.days) return draft;
    return { ...draft, days: original.days.map(day => ({
      ...draft.days.find(item => item.id === day.id), weekday: day.weekday,
    })) };
  }
  const days = chronologicalProgramDays(draft.days).map(day =>
    previous.some(item => item.id === day.id) ? day : { ...day, scheduledFrom: today });
  const next = { ...draft, days, userEdited: true, scheduleOrderEdited: true };
  // Keep the start boundary, but don't rotate an explicit calendar choice twice.
  if (original.rotationStartDate) next.weekdaysPinned = true;
  const resized = days.length !== previous.length || days.some(day =>
    !previous.some(item => item.id === day.id));
  if (resized && !['manual', 'ai-import'].includes(original.source)) {
    // A changed lineup is no longer the generator's fixed template. Keep the
    // program/block and retained workout IDs so history and moves stay linked.
    next.source = 'manual';
    delete next.templateId;
    delete next.trainingStructure;
    delete next.splitPreference;
    delete next.trainingStyle;
  }
  if (next.profileSnapshot) {
    next.profileSnapshot = { ...next.profileSnapshot, daysPerWeek: days.length,
      availableDays: days.map(day => day.weekday) };
  }
  return next;
}

export function updatePlanAvailability(profile, original, edited) {
  const before = original.days.map(day => day.weekday);
  const after = edited.days.map(day => day.weekday);
  if (before.length === after.length && after.every(day => before.includes(day))) return;
  // Availability may intentionally include more days than the active plan.
  const available = profile.availableDays || [];
  const followsPlan = available.length === before.length && before.every(day => available.includes(day));
  profile.daysPerWeek = after.length;
  profile.availableDays = WEEKDAYS.filter(day => after.includes(day) || (!followsPlan && available.includes(day)));
}
