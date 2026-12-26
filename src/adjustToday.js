import {
  fitWorkoutToTimeBudget,
  adaptedTemplateForToday,
  compatibleReplacementCandidates,
  estimateSessionMinutes,
  createWorkoutDurationEstimator,
  roundedEstimate,
  exerciseCatalog,
  exerciseLoadRequirement,
  exerciseName,
  searchExercises,
  isExerciseAllowed,
  isoDay,
  calendarDate,
  weekKey,
  currentWeekSchedule,
  plannedWorkoutForDate,
  restoreOccurrenceOverride,
  workoutAdjustmentForDate,
  userSelectableReplacementCandidates,
  uid,
} from "./domain.js";
import { validateSupersetExercises } from "./supersets.js";
import { combinedAdjustment } from './combinedWorkoutLifecycle.js';
import { flexibleOccurrenceForDate } from './flexibleWeek.js';
import { availableCustomExerciseItems } from './customExercises.js';
import {needsDeloadChoice} from './deloadWeek.js';
import {effectiveGymContext} from './gymProfiles.js';
import {planEditorExerciseAllowed} from './exerciseEligibility.js';
import {applyAdjustmentPrescription, validAdjustmentPrescription, cleanAdjustmentSupersets} from './adjustmentPrescription.js';

export const TODAY_ADJUSTMENT_VERSION = 1;

export const ADJUST_TODAY_MODES = Object.freeze({
  lessTime: "less-time",
  equipment: "different-equipment",
  lowEnergy: "low-energy",
  unavailable: "unavailable",
});

const clone = (value) => structuredClone(value);

function stableExerciseShape(exercise) {
  return {
    id: exercise.id,
    exerciseId: exercise.exerciseId,
    sets: (exercise.sets || []).map((set) => ({
      id: set.id,
      reps: set.reps ?? null,
      weight: set.weight ?? null,
    })),
    repMin: exercise.repMin ?? null,
    repMax: exercise.repMax ?? null,
    targetRir: exercise.targetRir ?? null,
    restSeconds: exercise.restSeconds ?? null,
    programmingRole: exercise.programmingRole ?? null,
    requiredRole: exercise.requiredRole ?? null,
    protectedPrioritySets: exercise.protectedPrioritySets ?? null,
    supersetId: exercise.supersetId ?? null,
    importedName: exercise.importedName ?? null,
    originalImportedName: exercise.originalImportedName ?? null,
    importedExercise: exercise.importedExercise ?? null,
  };
}

export function todayWorkoutFingerprint(workout, programVersion = null) {
  if (!workout) return null;
  return JSON.stringify({
    programVersion: Number(programVersion || 1),
    id: workout.id,
    logicalSessionId: workout.logicalSessionId ?? null,
    weekday: workout.weekday,
    warmupPlan: workout.warmupPlan || null,
    exercises: (workout.exercises || []).map(stableExerciseShape),
  });
}

function normalizeEquipmentProfile(profile, equipment) {
  const selected = [...new Set(equipment || [])];
  return {
    ...profile,
    environment: selected.includes("full gym") ? "Commercial gym" : "Home gym",
    equipment: selected.includes("full gym") ? ["full gym"] : selected,
  };
}

function replacementExercise(source, replacement) {
  const next = clone(source);
  next.exerciseId = replacement.id;
  next.exerciseSource = "catalog";
  next.loadRequirement = exerciseLoadRequirement(replacement);
  next.defaultIncrement = replacement.increment;
  next.restSeconds = replacement.restSeconds;
  next.sets = next.sets.map((set) => ({
    ...set,
    weight: null,
    completed: false,
    rir: null,
  }));
  delete next.nextBlockStartingLoad;
  delete next.importedName;
  delete next.originalImportedName;
  delete next.importedExercise;
  delete next.matchStatus;
  return next;
}

function sanitizeWarmups(workout, replacedEntryIds = new Set()) {
  if (!workout.warmupPlan || workout.warmupPlan.mode !== "custom") return;
  workout.warmupPlan = clone(workout.warmupPlan);
  workout.warmupPlan.rampUpSets = (workout.warmupPlan.rampUpSets || []).filter(
    (entry) => !replacedEntryIds.has(entry.targetExerciseEntryId),
  );
}

function sanitizeSupersets(exercises) {
  const groups = new Map();
  exercises.forEach((exercise, index) => {
    if (!exercise.supersetId) return;
    const group = groups.get(exercise.supersetId) || [];
    group.push({ exercise, index });
    groups.set(exercise.supersetId, group);
  });
  for (const group of groups.values()) {
    if (group.length !== 2 || group[1].index !== group[0].index + 1) {
      group.forEach(({ exercise }) => delete exercise.supersetId);
      continue;
    }
    const sets = Math.max(
      1,
      Math.min(group[0].exercise.sets.length, group[1].exercise.sets.length),
    );
    group.forEach(({ exercise }) => {
      exercise.sets = exercise.sets.slice(0, sets);
    });
  }
  return exercises;
}

function describeChanges(original, adjusted, mode) {
  const afterByEntry = new Map(adjusted.exercises.map((item) => [item.id, item]));
  const changes = [];
  for (const before of original.exercises) {
    const after = afterByEntry.get(before.id);
    if (!after) {
      changes.push({
        kind: "removed",
        entryId: before.id,
        fromExerciseId: before.exerciseId,
        label: exerciseName(before),
        reason:
          mode === ADJUST_TODAY_MODES.lessTime
            ? "Removed to protect the session’s main work within the available time."
            : "Removed to reduce fatigue while keeping the session’s main work.",
      });
      continue;
    }
    if (before.exerciseId !== after.exerciseId)
      changes.push({
        kind: "replaced",
        entryId: before.id,
        fromExerciseId: before.exerciseId,
        toExerciseId: after.exerciseId,
        label: exerciseName(before),
        nextLabel: exerciseName(after),
        reason:
          mode === ADJUST_TODAY_MODES.equipment
            ? "Replaced to match the equipment available today."
            : "Replaced because this exercise is unavailable today.",
      });
    if (before.supersetId && !after.supersetId)
      changes.push({kind:'unpaired',entryId:after.id,label:exerciseName(after),reason:'The remaining exercise is trained on its own.'});
    if (before.sets.length !== after.sets.length)
      changes.push({
        kind: "sets",
        entryId: before.id,
        exerciseId: after.exerciseId,
        label: exerciseName(after),
        from: before.sets.length,
        to: after.sets.length,
        reason:
          mode === ADJUST_TODAY_MODES.lowEnergy
            ? "One set removed to reduce fatigue while keeping the movement."
            : "Volume reduced to prioritize the most important work.",
      });
    if (Number(after.targetRir) > Number(before.targetRir))
      changes.push({
        kind: "rir",
        entryId: before.id,
        exerciseId: after.exerciseId,
        label: exerciseName(after),
        from: before.targetRir,
        to: after.targetRir,
        reason: "More reps in reserve to keep today’s work conservative.",
      });
  }
  return changes;
}

function selectReplacement(
  source,
  profile,
  occupiedIds,
  preferredId = null,
  rankingContext = {},
) {
  const compatible = compatibleReplacementCandidates(
    source,
    profile,
    [...occupiedIds],
    rankingContext,
  ).filter((candidate) => !occupiedIds.has(candidate.id));
  if (preferredId)
    return compatible.find((candidate) => candidate.id === preferredId) || null;
  return compatible[0] || null;
}

function adaptForEquipment(
  workout,
  profile,
  affectedEntryIds,
  manual = {},
  rankingContext = {},
) {
  const adjusted = clone(workout);
  const unresolved = [];
  const replacedEntryIds = new Set();
  const occupiedIds = new Set(adjusted.exercises.map((item) => item.exerciseId));
  adjusted.exercises = adjusted.exercises.map((exercise) => {
    const catalog = exerciseCatalog[exercise.exerciseId];
    const custom = !catalog && rankingContext.customItems?.find(item => item.id === exercise.exerciseId);
    const affected = affectedEntryIds
      ? affectedEntryIds.has(exercise.id)
      : custom ? !planEditorExerciseAllowed(custom, profile) : !catalog || !isExerciseAllowed(catalog, profile);
    if (!affected) return exercise;
    occupiedIds.delete(exercise.exerciseId);
    const replacement = selectReplacement(
      exercise,
      profile,
      occupiedIds,
      manual[exercise.id],
      rankingContext,
    );
    if (!replacement) {
      unresolved.push({
        entryId: exercise.id,
        exerciseId: exercise.exerciseId,
        label: exerciseName(exercise),
        reason: catalog
          ? "No trustworthy compatible replacement was found."
          : "This custom exercise does not have enough metadata for an automatic replacement.",
      });
      occupiedIds.add(exercise.exerciseId);
      return exercise;
    }
    occupiedIds.add(replacement.id);
    replacedEntryIds.add(exercise.id);
    return replacementExercise(exercise, replacement);
  });
  sanitizeWarmups(adjusted, replacedEntryIds);
  sanitizeSupersets(adjusted.exercises);
  return { adjusted, unresolved };
}

function adaptForLowEnergy(workout) {
  const adjusted = clone(workout);
  const removable = [...adjusted.exercises]
    .reverse()
    .find(
      (exercise) =>
        adjusted.exercises.length > 2 &&
        exercise.programmingRole !== "main" &&
        exercise.requiredRole === false &&
        !exercise.protectedPrioritySets,
    );
  if (removable)
    adjusted.exercises = adjusted.exercises.filter((item) => item.id !== removable.id);
  for (const exercise of [...adjusted.exercises].reverse()) {
    if (exercise.programmingRole === "main" || exercise.sets.length <= 1) continue;
    exercise.sets = exercise.sets.slice(0, exercise.sets.length - 1);
  }
  adjusted.exercises.forEach((exercise) => {
    if (Number.isFinite(Number(exercise.targetRir)))
      exercise.targetRir = Math.max(
        Number(exercise.targetRir),
        Math.min(4, Number(exercise.targetRir) + 1),
      );
  });
  sanitizeSupersets(adjusted.exercises);
  return adjusted;
}

function adaptForLessTime(state, workout, minutes) {
  const proposal = fitWorkoutToTimeBudget(state, workout, minutes);
  const targets = new Map(
    proposal.setTargets.map((item) => [item.exerciseId, item.sets]),
  );
  const keep = new Set(proposal.exerciseIds);
  const adjusted = clone(workout);
  adjusted.exercises = adjusted.exercises
    .filter((exercise) => keep.has(exercise.exerciseId))
    .map((exercise) => ({
      ...exercise,
      sets: exercise.sets.slice(
        0,
        Math.max(1, Math.min(exercise.sets.length, targets.get(exercise.exerciseId) || exercise.sets.length)),
      ),
    }));
  sanitizeSupersets(adjusted.exercises);
  return adjusted;
}

export function buildTodayAdjustment(
  state,
  {
    mode,
    date = new Date(),
    minutes = null,
    equipment = null,
    gymProfileId = null,
    gymProfileName = null,
    unavailableEntryIds = [],
    manualReplacements = {},
  },
) {
  date = calendarDate(date);
  const targetDate = isoDay(date);
  const planned = plannedWorkoutForDate(state, date);
  const unavailable = manualTodayEligibility(state, targetDate, planned);
  if (unavailable) return { status: 'unavailable', reason: unavailable };
  const original = clone(planned);
  const existing = workoutAdjustmentForDate(state,targetDate,planned);
  const changingGym = mode === ADJUST_TODAY_MODES.equipment && Boolean(gymProfileId);
  const gymChanged = changingGym && gymProfileId !== effectiveGymContext(state, {adjustment:existing,temporaryPlanAdjustment:planned.temporaryPlanAdjustment}).id;
  // Retain a manually prepared or shortened session when changing location.
  // A second gym selection should re-evaluate the original equipment swaps.
  const preservePreparation = existing && (existing.mode !== ADJUST_TODAY_MODES.equipment ||
    existing.preservePreparation || existing.changes?.some(change => change.kind==='manual' || change.kind==='removed'));
  const baseline = existing?.workout && (changingGym && preservePreparation ||
    !changingGym && mode !== ADJUST_TODAY_MODES.equipment && existing.gymProfileId)
    ? clone(existing.workout) : original;
  let adjusted = clone(baseline);
  let unresolved = [];
  let temporaryEquipment = baseline !== original ? existing.temporaryEquipment : null;
  if (mode !== ADJUST_TODAY_MODES.equipment && temporaryEquipment) {
    gymProfileId = existing.gymProfileId;
    gymProfileName = existing.gymProfileName;
  }
  if (mode === ADJUST_TODAY_MODES.lessTime) {
    const target = Number(minutes);
    if (!Number.isInteger(target) || target < 15 || target > 180)
      return { status: 'invalid', reason: 'Enter a whole number from 15 to 180 minutes.' };
    if (target >= roundedEstimate(createWorkoutDurationEstimator(state, original).estimate()))
      return { status: "unchanged", reason: "This workout already fits within that time." };
    adjusted = adaptForLessTime(state, baseline, target);
  } else if (mode === ADJUST_TODAY_MODES.lowEnergy) {
    adjusted = adaptForLowEnergy(baseline);
  } else if (mode === ADJUST_TODAY_MODES.equipment) {
    temporaryEquipment = [...new Set(equipment || [])];
    if (!temporaryEquipment.length)
      return { status: "invalid", reason: "Choose the equipment available for this workout." };
    const temporaryProfile = normalizeEquipmentProfile(state.profile, temporaryEquipment);
    ({ adjusted, unresolved } = adaptForEquipment(
      baseline,
      temporaryProfile,
      null,
      manualReplacements,
      {
        preferences: state.substitutionPreferences,
        gymProfileId,
        customItems: availableCustomExerciseItems(state),
      },
    ));
  } else if (mode === ADJUST_TODAY_MODES.unavailable) {
    const affected = new Set(unavailableEntryIds);
    if (!affected.size)
      return { status: "invalid", reason: "Choose at least one unavailable exercise." };
    ({ adjusted, unresolved } = adaptForEquipment(
      baseline,
      temporaryEquipment ? normalizeEquipmentProfile(state.profile, temporaryEquipment) : state.profile,
      affected,
      manualReplacements,
      {
        preferences: state.substitutionPreferences,
        gymProfileId: gymProfileId || state.defaultGymProfileId,
      },
    ));
  } else {
    return { status: "invalid", reason: "Choose what changed for this workout." };
  }

  const timing = createWorkoutDurationEstimator(state, original);
  original.estimatedMinutes = timing.estimate();
  original.durationCalibration = {scale:timing.scale,sampleCount:timing.sampleCount};
  adjusted.durationCalibration = original.durationCalibration;
  adjusted.estimatedMinutes = timing.estimate(adjusted);
  const changes = describeChanges(original, adjusted, mode);
  return {
    status: "ready",
    proposal: {
      schemaVersion: TODAY_ADJUSTMENT_VERSION,
      id: uid("today-adjustment-proposal"),
      date: targetDate,
      programDayId: original.id,
      mode,
      requestedMinutes:
        mode === ADJUST_TODAY_MODES.lessTime ? Math.round(Number(minutes)) : null,
      temporaryEquipment,
      gymProfileId:
        temporaryEquipment && gymProfileId
          ? String(gymProfileId)
          : null,
      gymProfileName:
        temporaryEquipment && gymProfileName
          ? String(gymProfileName).trim().slice(0, 50)
          : null,
      baseProgramVersion: Number(state.program?.version || 1),
      baseWorkoutFingerprint: todayWorkoutFingerprint(
        original,
        state.program?.version,
      ),
      replacesAdaptationId: workoutAdjustmentForDate(state,targetDate,original)?.id || null,
      originalWorkout: clone(original),
      workout: adjusted,
      changes,
      unresolved,
      gymChanged,
      ...(changingGym && preservePreparation ? {preservePreparation:true} : {}),
      meaningful: gymChanged || changes.length > 0,
    },
  };
}

export function manualReplacementChoices(
  proposal,
  entryId,
  profile,
  query = "",
  preferences = [],
) {
  const source = proposal.originalWorkout.exercises.find((item) => item.id === entryId);
  if (!source) return [];
  const temporaryProfile = proposal.temporaryEquipment
    ? normalizeEquipmentProfile(profile, proposal.temporaryEquipment)
    : profile;
  const occupied = proposal.workout.exercises
    .filter((item) => item.id !== entryId)
    .map((item) => item.exerciseId);
  return searchExercises(userSelectableReplacementCandidates(source, temporaryProfile, occupied, {
    preferences,
    gymProfileId: proposal.gymProfileId,
  }), query, { searchMuscles: true }).slice(0,80);
}

function refreshEditedAdjustment(proposal, state, editedEntryId) {
  const edited = new Set(proposal.changes.filter(change => change.kind === 'manual' && change.entryId).map(change => change.entryId));
  if (editedEntryId) edited.add(editedEntryId);
  const manuallyRemoved = new Set(proposal.changes.filter(change => change.kind === 'removed' && change.reason === 'Removed for today.').map(change => change.entryId));
  proposal.workout.estimatedMinutes = createWorkoutDurationEstimator(state, proposal.originalWorkout).estimate(proposal.workout);
  proposal.changes = describeChanges(proposal.originalWorkout, proposal.workout, proposal.mode);
  proposal.changes.forEach(change => { if (change.kind === 'removed' && manuallyRemoved.has(change.entryId)) change.reason = 'Removed for today.'; });
  for (const entryId of edited) {
    const exercise = proposal.workout.exercises.find(item => item.id === entryId);
    const before = proposal.originalWorkout.exercises.find(item => item.id === entryId);
    if (exercise && before && JSON.stringify(stableExerciseShape(before)) !== JSON.stringify(stableExerciseShape(exercise)))
      proposal.changes.push({kind:'manual',entryId,label:exerciseName(exercise),reason:'Targets edited before applying.'});
  }
  proposal.meaningful = proposal.gymChanged || todayWorkoutFingerprint(proposal.originalWorkout) !== todayWorkoutFingerprint(proposal.workout);
  return proposal;
}

export function editTodayAdjustmentTargets(proposal, entryId, target, state) {
  if (!validAdjustmentPrescription(target) || !proposal.workout.exercises.some(exercise => exercise.id === entryId)) return proposal;
  const next = clone(proposal);
  next.workout.exercises = cleanAdjustmentSupersets(next.workout.exercises.map(exercise => exercise.id === entryId
    ? applyAdjustmentPrescription(exercise, target) : exercise));
  return refreshEditedAdjustment(next, state, entryId);
}

// Removing from the review edits its draft only. Keep one exercise, and clear
// only the removed entry's warmup/replacement links and any orphaned superset.
export function removeTodayAdjustmentExercise(proposal, entryId, state) {
  if (proposal.workout.exercises.length <= 1 || !proposal.workout.exercises.some(exercise => exercise.id === entryId)) return proposal;
  const next = clone(proposal);
  next.workout.exercises = cleanAdjustmentSupersets(next.workout.exercises.filter(exercise => exercise.id !== entryId));
  sanitizeWarmups(next.workout, new Set([entryId]));
  next.unresolved = next.unresolved.filter(item => item.entryId !== entryId);
  next.changes.push({kind:'removed',entryId,reason:'Removed for today.'});
  return refreshEditedAdjustment(next, state);
}

export function restoreTodayAdjustmentExercise(proposal, beforeRemoval, entryId, state) {
  if (proposal.id !== beforeRemoval?.id || proposal.workout.exercises.some(exercise => exercise.id === entryId)) return proposal;
  const originalIndex = beforeRemoval.workout.exercises.findIndex(exercise => exercise.id === entryId);
  if (originalIndex < 0) return proposal;
  const next = clone(proposal),restored = clone(beforeRemoval.workout.exercises[originalIndex]);
  const following = new Set(beforeRemoval.workout.exercises.slice(originalIndex+1).map(exercise => exercise.id));
  const nextIndex = next.workout.exercises.findIndex(exercise => following.has(exercise.id));
  next.workout.exercises.splice(nextIndex < 0 ? next.workout.exercises.length : nextIndex,0,restored);
  if (restored.supersetId) {
    const partner = beforeRemoval.workout.exercises.find(exercise => exercise.id !== entryId && exercise.supersetId === restored.supersetId);
    const currentPartner = next.workout.exercises.find(exercise => exercise.id === partner?.id);
    if (currentPartner && !currentPartner.supersetId) currentPartner.supersetId = restored.supersetId;
  }
  next.workout.exercises = cleanAdjustmentSupersets(next.workout.exercises);
  if (next.workout.warmupPlan?.mode === 'custom') {
    const ramps = beforeRemoval.workout.warmupPlan?.rampUpSets?.filter(ramp => ramp.targetExerciseEntryId === entryId) || [];
    next.workout.warmupPlan.rampUpSets = [...(next.workout.warmupPlan.rampUpSets || []),...clone(ramps)];
  }
  next.unresolved.push(...clone(beforeRemoval.unresolved.filter(item => item.entryId === entryId)));
  const edited = beforeRemoval.changes.find(change => change.kind === 'manual' && change.entryId === entryId);
  return refreshEditedAdjustment(next,state,edited?entryId:null);
}

export function resolveTodayAdjustment(
  proposal,
  entryId,
  replacementId,
  profile,
  preferences = [],
) {
  const source = proposal.originalWorkout.exercises.find((item) => item.id === entryId);
  const temporaryProfile = proposal.temporaryEquipment
    ? normalizeEquipmentProfile(profile, proposal.temporaryEquipment)
    : profile;
  const occupied = proposal.workout.exercises
    .filter((item) => item.id !== entryId)
    .map((item) => item.exerciseId);
  const choices = source
    ? userSelectableReplacementCandidates(source, temporaryProfile, occupied, {
        preferences,
        gymProfileId: proposal.gymProfileId,
      })
    : [];
  const replacement = choices.find((item) => item.id === replacementId);
  const original = source;
  if (!replacement || !original) return proposal;
  const next = clone(proposal);
  const index = next.workout.exercises.findIndex((item) => item.id === entryId);
  if (index < 0) return proposal;
  next.workout.exercises[index] = replacementExercise(original, replacement);
  sanitizeWarmups(next.workout, new Set([entryId]));
  sanitizeSupersets(next.workout.exercises);
  next.workout.estimatedMinutes = createWorkoutDurationEstimator({profile, workouts:[]}, next.originalWorkout).estimate(next.workout);
  next.unresolved = next.unresolved.filter((item) => item.entryId !== entryId);
  next.changes = describeChanges(next.originalWorkout, next.workout, next.mode);
  next.meaningful = next.gymChanged || next.changes.length > 0;
  return next;
}

export function todayAdjustmentConflict(state, proposal) {
  if (!proposal) return "workout-changed";
  if (state.activeWorkout || state.activeOptionalSession) return "workout-started";
  if (proposal.gymProfileId) {
    const gym = state.gymProfiles?.find(item => item.id === proposal.gymProfileId);
    if (!gym || JSON.stringify(gym.equipment) !== JSON.stringify(proposal.temporaryEquipment)) return "workout-changed";
  }
  const current = plannedWorkoutForDate(state, calendarDate(proposal.date));
  if (manualTodayEligibility(state, proposal.date, current)) return "workout-changed";
  if (!current || current.id !== proposal.programDayId) return "workout-changed";
  if (
    todayWorkoutFingerprint(current, state.program?.version) !==
    proposal.baseWorkoutFingerprint
  )
    return "workout-changed";
  if ((workoutAdjustmentForDate(state,proposal.date,current)?.id || null) !== (proposal.replacesAdaptationId || null))
    return "workout-changed";
  return null;
}

function adjustedWorkoutIsValid(proposal, state) {
  const exercises = proposal?.workout?.exercises;
  if (!Array.isArray(exercises) || !exercises.length || proposal.unresolved?.length)
    return false;
  const originalByEntry = new Map(
    proposal.originalWorkout.exercises.map((item) => [item.id, item]),
  );
  const seenEntries = new Set();
  const seenExercises = new Set();
  for (const exercise of exercises) {
    if (
      !exercise?.id ||
      seenEntries.has(exercise.id) ||
      proposal.mode!=='manual' && seenExercises.has(exercise.exerciseId) && !(proposal.gymChanged && originalByEntry.get(exercise.id)?.exerciseId===exercise.exerciseId) ||
      !Array.isArray(exercise.sets) ||
      !exercise.sets.length ||
      exercise.sets.length > 20 ||
      (exercise.targetRir != null &&
        (!Number.isFinite(Number(exercise.targetRir)) ||
          Number(exercise.targetRir) < 0 ||
          Number(exercise.targetRir) > 10))
    )
      return false;
    const original = originalByEntry.get(exercise.id);
    if(proposal.mode==='manual'){
      const item=exerciseCatalog[exercise.exerciseId]||availableCustomExerciseItems(state).find(item=>item.id===exercise.exerciseId);
      if(item&&!planEditorExerciseAllowed(item,effectiveGymContext(state,{adjustment:proposal}).profile))return false;
    }
    if (!exerciseCatalog[exercise.exerciseId] && original?.exerciseId !== exercise.exerciseId &&
      !((proposal.mode==='manual' || proposal.gymChanged) && availableCustomExerciseItems(state).some(item=>item.id===exercise.exerciseId)))
      return false;
    seenEntries.add(exercise.id);
    seenExercises.add(exercise.exerciseId);
  }
  return validateSupersetExercises(exercises).length === 0;
}

export function remainingGymDates(state, today = isoDay()) {
  const dates = new Set(currentWeekSchedule(state,today,{includeDuration:false}).map(item => item.scheduledDate));
  return [...dates].filter(date => {
    if (date < today || weekKey(date) !== weekKey(today)) return false;
    const workout = plannedWorkoutForDate(state, date);
    return workout && !manualTodayEligibility(state,date,workout) && !needsDeloadChoice(state,workout);
  }).sort();
}

export function buildGymWeek(state, gymId) {
  const gym = state.gymProfiles?.find(item => item.id === gymId);
  if (!gym) return [];
  return remainingGymDates(state).flatMap(date => {
    const workout = plannedWorkoutForDate(state,date);
    const change = workoutAdjustmentForDate(state,date,workout);
    const current = effectiveGymContext(state,{adjustment:change,temporaryPlanAdjustment:workout.temporaryPlanAdjustment});
    if (current.id === gymId) return [];
    const result = buildTodayAdjustment(state, {date, mode:ADJUST_TODAY_MODES.equipment,
      gymProfileId:gym.id, gymProfileName:gym.name, equipment:gym.equipment});
    return result.proposal ? [result.proposal] : [];
  });
}

export function applyGymWeek(state, proposals, appliedAt = Date.now()) {
  const gymId = proposals[0]?.gymProfileId;
  if (!gymId || !proposals.length || proposals.some(item => item.gymProfileId !== gymId || todayAdjustmentConflict(state,item)))
    return {status:'conflict',state};
  if (proposals.some(item => !item.meaningful || !adjustedWorkoutIsValid(item,state)))
    return {status:'invalid',state};
  // Validate the entire batch before copying the history or committing anything.
  const next = clone(state);
  for (const proposal of proposals) saveAdjustment(next,proposal,appliedAt);
  return {status:'applied',state:next};
}

export function applyTodayAdjustment(state, proposal, appliedAt = Date.now()) {
  const conflict = todayAdjustmentConflict(state, proposal);
  if (conflict) return { status: "conflict", reason: conflict, state };
  if (!proposal.meaningful || !adjustedWorkoutIsValid(proposal,state))
    return { status: "invalid", reason: "invalid-adjustment", state };
  const next = clone(state);
  saveAdjustment(next,proposal,appliedAt);
  return { status: "applied", state: next };
}

function saveAdjustment(next,proposal,appliedAt) {
  const saved = {
    ...clone(proposal),
    id: uid("today-adjustment"),
    proposalId: proposal.id,
    appliedAt,
    originalSessionIdentity: `${proposal.programDayId}:${proposal.date}`,
  };
  const { date, programDayId } = proposal;
  const previous = next.workoutOccurrenceOverrides?.[date]?.[programDayId];
  if (date !== isoDay() || previous?.sessionAdjustment ||
      next.todayAdaptation?.date > date) {
    restoreOccurrenceOverride(next,{planDate:date,workoutId:programDayId,
      previousOverride:{...previous,sessionAdjustment:{...saved,programId:next.program.id}}});
    if (next.todayAdaptation?.date === date && next.todayAdaptation.programDayId === programDayId) next.todayAdaptation = null;
  } else {
    next.todayAdaptation = saved;
  }
}

export function manualTodayEligibility(state,date=isoDay(),workout=plannedWorkoutForDate(state,calendarDate(date))) {
  const today=isoDay();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date) || isoDay(calendarDate(date))!==date || date<today || weekKey(date)!==weekKey(today))
    return 'Choose an upcoming workout in this week.';
  if(state.activeWorkout||state.activeOptionalSession)return 'Finish the active session before preparing this workout.';
  if(combinedAdjustment(state)||state.todayAdaptation?.mode==='repeat')return 'Finish or cancel the pending workout first.';
  const occurrence=workout&&flexibleOccurrenceForDate(state,date,workout.id);
  if(!workout||!occurrence||!['planned','missed'].includes(occurrence.status))return 'This occurrence is no longer available to prepare.';
  return null;
}

export function createManualTodayPreparation(state,date=isoDay()) {
  const original=plannedWorkoutForDate(state,calendarDate(date));
  const error=manualTodayEligibility(state,date,original);if(error)throw Error(error);
  const existing=workoutAdjustmentForDate(state,date,original);
  const workout=clone(adaptedTemplateForToday(state,calendarDate(date),original));
  delete workout.todayOnlyAdjustment;delete workout.adapted;
  return {schemaVersion:TODAY_ADJUSTMENT_VERSION,id:uid('today-adjustment-proposal'),date,programDayId:original.id,mode:'manual',
    baseProgramVersion:Number(state.program?.version||1),baseWorkoutFingerprint:todayWorkoutFingerprint(original,state.program?.version),
    replacesAdaptationId:existing?.id||null,originalWorkout:clone(original),workout,
    temporaryEquipment:existing?.temporaryEquipment||null,gymProfileId:existing?.gymProfileId||null,
    gymProfileName:existing?.gymProfileName||null,changes:[],unresolved:[],meaningful:true};
}

export function restoreOriginalTodayWorkout(state, date = new Date(), expectedId) {
  const day = isoDay(calendarDate(date));
  const workout = plannedWorkoutForDate(state,calendarDate(date));
  const existing = workoutAdjustmentForDate(state,day,workout);
  if (!existing || expectedId && existing.id !== expectedId || manualTodayEligibility(state,day,workout))
    return { status: 'unavailable', state };
  const next = clone(state);
  if (next.todayAdaptation?.id === existing.id) next.todayAdaptation = null;
  const override = next.workoutOccurrenceOverrides?.[day]?.[workout.id];
  if (override?.sessionAdjustment) {
    delete override.sessionAdjustment;
    if (!Object.keys(override).length) restoreOccurrenceOverride(next,{planDate:day,workoutId:workout.id});
  }
  return { status: "restored", state: next };
}
