import {exerciseCatalog, exerciseLoadRequirement, exerciseName, progressionSetupMatches} from './domain.js';
import {effectiveSetReps, loggingModeOf, progressionComparableSet} from './advancedLogging.js';
import {normalProgressionHistory} from './progressionHistory.js';
import {exerciseInPlannedSlot, plannedExerciseSlot} from './workoutExerciseSlots.js';
import {kgToPlateUnit, plateUnitToKg} from './plateCalculator.js';

// Start below comparable normal work, then round the load down to a real
// equipment step. Deload work itself never becomes the reference for a cut.
export function deloadRecommendation(exercise, history, profile, state) {
  const active = state?.activeWorkout;
  if (!active?.exercises.includes(exercise) ||
      !exercise.sets.some(set => set.planned !== false && !set.added && progressionComparableSet(set))) return null;

  const slot = plannedExerciseSlot(state.program, exercise, active);
  const recent = normalProgressionHistory(history).map(workout => slot
    ? exerciseInPlannedSlot(workout, slot)
    : workout.programDayId === active.programDayId && active.programDayId
      ? workout.exercises?.find(item => item.id === exercise.id)
      : null).findLast(Boolean);
  const observed = recent && progressionSetupMatches(recent,exercise)
    ? recent.sets.filter(set => set.completed && set.planned !== false && !set.added &&
        progressionComparableSet(set) && effectiveSetReps(recent,set) > 0)
    : [];
  const definition = exerciseCatalog[exercise.exerciseId] || exercise.importedExercise || exercise;
  const assisted = definition.exerciseType === 'assisted_bodyweight' || /\bassisted\b/i.test(exerciseName(exercise)) ||
    recent?.sets.some(set=>set.rawImport?.loadKind==='assisted');
  if (exerciseLoadRequirement(exercise) !== 'none' && !assisted) {
    const loggedLoads = observed.map(set=>set.weight).filter(value=>Number.isFinite(value)&&value>0);
    const planLoads = (exercise.templatePrescription?.sets || []).map(set=>set.weight)
      .filter(value=>Number.isFinite(value)&&value>0);
    const baseline = Math.min(...(loggedLoads.length ? loggedLoads : planLoads));
    const equipment = definition.equipment?.find(key => profile?.increments?.[key] > 0);
    const units = profile?.units;
    const step = kgToPlateUnit(profile?.increments?.[equipment] || exercise.defaultIncrement || definition.increment,units);
    if (Number.isFinite(baseline) && step > 0) {
      const target = kgToPlateUnit(baseline,units) * 0.9;
      const lower = plateUnitToKg(Math.floor((target + 1e-8) / step) * step,units);
      const weight = Math.min(lower,...planLoads);
      if (weight > 0 && weight < baseline)
        return {field:'weight', value:weight, reference:baseline, fromHistory:loggedLoads.length > 0};
    }
  }

  if (!observed.length || loggingModeOf(exercise) === 'per_side') return null;
  const baseline = Math.min(...observed.map(set=>effectiveSetReps(recent,set)));
  const planned = exercise.repMin ?? exercise.repRange?.[0] ?? Infinity;
  const reps = Math.min(planned,Math.max(1,Math.floor(baseline * 0.8)));
  return reps < baseline ? {field:'reps',value:reps,reference:baseline,fromHistory:true} : null;
}
