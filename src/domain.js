import { indexedHistoryAvailable } from './workoutHistoryPersistence.js';
import {coachWorkoutDayReference,requestedCoachWorkoutMinutes} from './coachWorkoutTimeRequest.js';
import { assertStateShape, readLocalState, persistLocalState } from './localStateStorage.js';
import {progressionHistory,isDeloadWorkout,normalProgressionHistory} from './progressionHistory.js';
import {nextWorkoutAdvice} from './nextWorkoutAdvice.js';
import {prepareTypoText,typoNameScore} from './exerciseSearchTypos.js';
import { illustrationProvenanceForAsset } from './illustrationProvenance.js';
import { conditioningConfiguration, isConditioning, intervalProgress, LIGHT_CARDIO_INTENSITIES } from './optionalActivity.js';
import {intentionalNoPlan} from './trainingStyle.js';
import {normalizeTemporaryScheduleDismissal} from './temporarySchedulePresentation.js';
import { assertTemporaryPlanState, temporaryOccurrenceWorkout, temporaryPlanBlockSkipRecords } from './temporaryPlan.js';
import {reusableExerciseDefinition,reusableWorkoutStructure,assertWorkoutTemplates} from './workoutTemplateSchema.js';
import {workoutElapsedSeconds} from './workoutTiming.js';
import {preparedExercise,sessionStartSnapshot,restartBaseline,WorkoutStartError} from './workoutSessionStart.js';
import {applySavedExerciseLoggingMode,normalizeExerciseLoggingPreferences} from './sessionLoggingSetup.js';
import {exerciseInPlannedSlot, plannedExerciseSlot, plannedLoadChanged} from './workoutExerciseSlots.js';
import {normalizeCoachConversations} from './coachConversations.js';
import {repeatTemplate,isRepeatAdjustment,additionalRepeatForDate,expireUnstartedRepeat} from './useWorkoutToday.js';
import {recoveredWorkoutForDate} from './recoveredWorkout.js';
import {workoutPerformedDate,withoutSupersededOutsideCompletions} from './workoutDates.js';
export {workoutPerformedDate} from './workoutDates.js';
import { effectiveWeekSchedule,flexibleSessionStatus,missedFlexibleSessions,flexibleFingerprintBeforeHydration,migrateFlexibleWeekFingerprints } from './flexibleWeek.js';
import { matchImportCatalogName } from './importExerciseMatching.js';
import { normalizePartialTargets } from './importPartialPrescription.js';
import { planEditorExerciseAllowed } from './exerciseEligibility.js';
import { combinedAdjustment, combinedTemplate, isCombinedAdjustment, validateCombinedState, cancelCombinedWorkout } from './combinedWorkoutLifecycle.js';
import { allMuscleFullBody, customFullBodyExerciseLimit, customFullBodyWorkingSetLimit, customFullBodyMaxSets, customFullBodyHingeSetLimit, customSessionDefinition, customFocusSatisfied, customFocusGroups, customFocusPatterns, CUSTOM_FOCUS_ALIASES } from './customTrainingStructure.js';
import { customWorkoutFidelityErrors } from './customWorkoutFidelity.js';
import { warmupPrescriptionLabel } from './warmupPrescription.js';
import {
  BASELINE_TEMPLATE_BY_FREQUENCY,
  TRAINING_STRUCTURES,
  selectStructuralTemplate,
  otherStructureClarification,
} from "./splitPreferences.js";
import { generateWarmup } from "./warmups.js";
import { DURATION_PLANNING_VERSION, generatedSessionTiming, durationTargetBand, durationFidelityResult, validateDurationFidelity } from './durationPlanning.js';
import { personalDurationCalibration } from './personalWorkoutDuration.js';
import { applyAdjustmentPrescription, validAdjustmentPrescription, cleanAdjustmentSupersets } from './adjustmentPrescription.js';
import {
  compileProfileTrainingSafety,
  exerciseAllowedByTrainingSafety,
  trainingSafetyBlocks,
} from "./trainingSafety.js";
import {
  fewerHardRepRange,
  inferredProgrammingRole,
  isFewerHardSets,
  minimumWorkingSetsForExercise,
} from "./prescriptionPolicy.js";
import { validateSupersetExercises } from "./supersets.js";
import { workoutGuideExercises } from "./workoutGuideCatalog.js";
import { unilateralExercises } from "./unilateralExercises.js";
import { PLATE_LOADING_RELATION_BY_EXERCISE_ID } from "./plateCalculator.js";
import { effectiveGymContext, normalizeGymProfilesState, workoutGymId, workoutGymSnapshot } from "./gymProfiles.js";
import {
  normalizeSubstitutionPreferencesState,
  rankSubstitutionCandidates,
} from "./substitutions.js";
import { normalizePlanHistoryState } from "./planHistory.js";
import { CUSTOM_EXERCISE_MUSCLES, normalizeCustomExercisesState } from "./customExercises.js";
import {
  advancedSetCanComplete,
  hasOpenRepTarget,
  hasUnspecifiedRepTarget,
  loggingUnit,
  loggingModeOf,
  openRepTargetLabel,
  effectiveSetReps,
  normalizeAdvancedLoggingState,
  progressionComparableSet,
  setTypeOf,
} from "./advancedLogging.js";
import {
  advanceTrainingBlockAfterWorkout,
  createTrainingBlock,
  normalizeTrainingBlock,
  normalizeTrainingBlocksState,
  prescribeTrainingBlockWorkout,
  resolveTrainingBlockSkips,
  trainingBlockExerciseContext,
  sameBlockPrescription,
  trainingRestForDate,
  trainingRestBoundaries,
} from "./trainingBlocks.js";
import {
  accumulateStimulus,
  hypertrophyTargetsForProfile,
  priorityProgrammingGroupsForProfile,
  priorityStimulusMusclesForProfile,
  stimulusMutationPreservesPolicy,
  stimulusProfileForItem,
} from "./trainingVolume.js";
import { normalizeManualPrioritySelection } from "./prioritySelection.js";
export {
  priorityProgrammingGroupsForProfile,
  priorityStimulusMusclesForProfile,
  stimulusMutationPreservesPolicy,
} from "./trainingVolume.js";

export const STORAGE_KEY = "lift-v2-state";
export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const exerciseCatalog = {
  "barbell-bench-press": {
    id: "barbell-bench-press",
    name: "Bench Press",
    aliases: [
      "Barbell Bench Press",
      "Flat Bench Press",
      "Flat Barbell Bench Press",
      "Barbell Flat Bench Press",
      "BB Bench Press",
    ],
    pattern: "horizontal-push",
    muscles: ["Chest", "Arms"],
    equipment: ["barbell", "rack", "bench"],
    increment: 2.5,
    restSeconds: 150,
    kind: "compound",
  },
  "dumbbell-bench-press": {
    id: "dumbbell-bench-press",
    name: "Dumbbell Bench Press",
    aliases: ["DB Bench Press", "Dumbbell Chest Press", "Flat Dumbbell Press"],
    pattern: "horizontal-push",
    muscles: ["Chest", "Arms"],
    equipment: ["dumbbells", "bench"],
    increment: 2,
    restSeconds: 120,
    kind: "compound",
  },
  "incline-dumbbell-press": {
    id: "incline-dumbbell-press",
    name: "Incline Dumbbell Press",
    aliases: [
      "Dumbbell Incline Press",
      "Incline Dumbbell Bench Press",
      "DB Incline Press",
      "Incline DB Press",
    ],
    pattern: "incline-push",
    muscles: ["Chest", "Shoulders", "Arms"],
    equipment: ["dumbbells", "bench"],
    increment: 2,
    restSeconds: 120,
    kind: "compound",
  },
  "incline-machine-press": {
    id: "incline-machine-press",
    name: "Incline Machine Press",
    aliases: [
      "Incline Chest Press Machine",
      "Incline Machine Chest Press",
      "Plate-loaded Incline Chest Press",
    ],
    pattern: "incline-push",
    muscles: ["Chest", "Shoulders", "Arms"],
    equipment: ["machines"],
    increment: 5,
    restSeconds: 120,
    kind: "compound",
  },
  "machine-chest-press": {
    id: "machine-chest-press",
    name: "Machine Chest Press",
    aliases: ["Flat Machine Press", "Chest Press Machine"],
    pattern: "horizontal-push",
    muscles: ["Chest", "Arms"],
    equipment: ["machines"],
    increment: 5,
    restSeconds: 120,
    kind: "compound",
  },
  "pec-deck": {
    id: "pec-deck",
    name: "Pec Deck",
    aliases: ["Pec Deck Fly", "Machine Chest Fly", "Chest Fly"],
    pattern: "chest-isolation",
    muscles: ["Chest"],
    equipment: ["machines"],
    increment: 5,
    restSeconds: 60,
    kind: "isolation",
  },
  "cable-fly": {
    id: "cable-fly",
    name: "Cable Fly",
    aliases: [
      "Cable Chest Fly",
      "Mid Cable Fly",
      "Mid-to-Mid Cable Fly",
      "Standing Cable Fly",
      "Cable Crossover",
    ],
    pattern: "chest-isolation",
    muscles: ["Chest"],
    equipment: ["cables"],
    increment: 2.5,
    restSeconds: 60,
    kind: "isolation",
  },
  "low-to-high-cable-fly": {
    id: "low-to-high-cable-fly",
    name: "Low-to-High Cable Fly",
    aliases: [
      "Low to High Cable Fly",
      "Low-to-High Cable Crossover",
      "Low to High Cable Crossover",
      "Low Cable Fly",
      "Incline Cable Fly",
    ],
    pattern: "chest-isolation",
    muscles: ["Chest"],
    equipment: ["cables"],
    increment: 2.5,
    restSeconds: 60,
    kind: "isolation",
  },
  "high-to-low-cable-fly": {
    id: "high-to-low-cable-fly",
    name: "High-to-Low Cable Fly",
    aliases: [
      "High to Low Cable Fly",
      "High-to-Low Cable Crossover",
      "High to Low Cable Crossover",
      "High Cable Fly",
      "Decline Cable Fly",
    ],
    pattern: "chest-isolation",
    muscles: ["Chest"],
    equipment: ["cables"],
    increment: 2.5,
    restSeconds: 60,
    kind: "isolation",
  },
  "dumbbell-fly": {
    id: "dumbbell-fly",
    name: "Dumbbell Fly",
    aliases: ["Dumbbell Chest Fly"],
    pattern: "chest-isolation",
    muscles: ["Chest"],
    equipment: ["dumbbells", "bench"],
    increment: 2,
    restSeconds: 60,
    kind: "isolation",
  },
  "push-up": {
    id: "push-up",
    name: "Push-up",
    pattern: "horizontal-push",
    muscles: ["Chest", "Arms"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 90,
    kind: "compound",
    bodyweight: true,
  },
  "close-grip-push-up": {
    id: "close-grip-push-up",
    name: "Close-grip Push-up",
    pattern: "elbow-extension",
    muscles: ["Arms", "Chest"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 75,
    kind: "compound",
    bodyweight: true,
  },
  "pike-push-up": {
    id: "pike-push-up",
    name: "Pike Push-up",
    pattern: "vertical-push",
    muscles: ["Shoulders", "Arms"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 90,
    kind: "compound",
    bodyweight: true,
  },
  "barbell-row": {
    id: "barbell-row",
    name: "Barbell Row",
    aliases: [
      "BB Row",
      "Bent-Over Row",
      "Bent Over Row",
      "Bent-over Barbell Row",
      "Bent Over Barbell Row",
    ],
    pattern: "horizontal-pull",
    muscles: ["Back", "Arms"],
    equipment: ["barbell"],
    increment: 2.5,
    restSeconds: 150,
    kind: "compound",
  },
  "one-arm-dumbbell-row": {
    id: "one-arm-dumbbell-row",
    name: "One-arm Dumbbell Row",
    pattern: "horizontal-pull",
    muscles: ["Back", "Arms"],
    equipment: ["dumbbells"],
    increment: 2,
    restSeconds: 120,
    kind: "compound",
  },
  "chest-supported-row": {
    id: "chest-supported-row",
    name: "Chest Supported Row",
    aliases: ["Chest-Supported Row"],
    pattern: "horizontal-pull",
    muscles: ["Back", "Arms"],
    equipment: ["machines"],
    increment: 5,
    restSeconds: 120,
    kind: "compound",
  },
  "seated-cable-row": {
    id: "seated-cable-row",
    name: "Seated Cable Row",
    aliases: [
      "Cable Row",
      "Cable Low Row",
      "Seated Row",
      "Seated Cable Low Row",
    ],
    pattern: "horizontal-pull",
    muscles: ["Back", "Arms"],
    equipment: ["cables"],
    increment: 5,
    restSeconds: 120,
    kind: "compound",
  },
  "low-row": {
    id: "low-row",
    name: "Low Row",
    aliases: ["Low Row Machine", "Machine Low Row", "Plate-loaded Low Row"],
    pattern: "horizontal-pull",
    muscles: ["Back", "Arms"],
    equipment: ["machines"],
    increment: 5,
    restSeconds: 120,
    kind: "compound",
  },
  "machine-high-row": {
    id: "machine-high-row",
    name: "Machine High Row",
    aliases: [
      "Chest Supported High Row",
      "Chest-Supported High Row",
      "High Row Machine",
    ],
    pattern: "upper-back-pull",
    muscles: ["Back", "Arms"],
    equipment: ["machines"],
    increment: 5,
    restSeconds: 105,
    kind: "compound",
  },
  "pull-up": {
    id: "pull-up",
    name: "Pull-up",
    aliases: ["Pull Up", "Pronated Pull-up", "Overhand Pull-up"],
    pattern: "vertical-pull",
    muscles: ["Back", "Arms"],
    equipment: ["pull-up bar"],
    increment: 1,
    restSeconds: 150,
    kind: "compound",
    bodyweight: true,
  },
  "lat-pulldown": {
    id: "lat-pulldown",
    name: "Lat Pulldown",
    aliases: ["Lat Pull-down", "Wide-grip Lat Pulldown", "Wide Grip Pulldown"],
    pattern: "vertical-pull",
    muscles: ["Back", "Arms"],
    equipment: ["cables"],
    increment: 5,
    restSeconds: 120,
    kind: "compound",
  },
  "prone-w-raise": {
    id: "prone-w-raise",
    name: "Prone W Raise",
    aliases: ["Lying W Raise", "Prone W Lift", "Floor W Raise", "W Raise"],
    pattern: "horizontal-pull",
    muscles: ["Back", "Shoulders"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 60,
    kind: "isolation",
    bodyweight: true,
  },
  "reverse-snow-angel": {
    id: "reverse-snow-angel",
    name: "Reverse Snow Angel",
    pattern: "vertical-pull",
    muscles: ["Back", "Shoulders"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 60,
    kind: "isolation",
    bodyweight: true,
  },
  "barbell-overhead-press": {
    id: "barbell-overhead-press",
    name: "Overhead Press",
    aliases: ["Barbell Overhead Press", "OHP", "Military Press", "Standing Military Press"],
    pattern: "vertical-push",
    muscles: ["Shoulders", "Arms"],
    equipment: ["barbell", "rack"],
    increment: 2.5,
    restSeconds: 150,
    kind: "compound",
  },
  "dumbbell-shoulder-press": {
    id: "dumbbell-shoulder-press",
    name: "Dumbbell Shoulder Press",
    pattern: "vertical-push",
    muscles: ["Shoulders", "Arms"],
    equipment: ["dumbbells"],
    increment: 2,
    restSeconds: 120,
    kind: "compound",
  },
  "machine-shoulder-press": {
    id: "machine-shoulder-press",
    name: "Machine Shoulder Press",
    aliases: ["Seated Machine Shoulder Press"],
    pattern: "vertical-push",
    muscles: ["Shoulders", "Arms"],
    equipment: ["machines"],
    increment: 5,
    restSeconds: 120,
    kind: "compound",
  },
  "lateral-raise": {
    id: "lateral-raise",
    name: "Lateral Raise",
    aliases: ["Dumbbell Lateral Raise", "DB Lateral Raise"],
    pattern: "shoulder-isolation",
    muscles: ["Shoulders"],
    equipment: ["dumbbells"],
    increment: 1,
    restSeconds: 60,
    kind: "isolation",
  },
  "cable-lateral-raise": {
    id: "cable-lateral-raise",
    name: "Cable Lateral Raise",
    aliases: ["Single-arm Cable Lateral Raise", "One-arm Cable Lateral Raise"],
    pattern: "shoulder-isolation",
    muscles: ["Shoulders"],
    equipment: ["cables"],
    increment: 2.5,
    restSeconds: 60,
    kind: "isolation",
  },
  "back-squat": {
    id: "back-squat",
    name: "Back Squat",
    pattern: "squat",
    muscles: ["Quads", "Hamstrings / glutes"],
    equipment: ["barbell", "rack"],
    increment: 2.5,
    restSeconds: 180,
    kind: "compound",
  },
  "goblet-squat": {
    id: "goblet-squat",
    name: "Goblet Squat",
    pattern: "squat",
    muscles: ["Quads", "Hamstrings / glutes"],
    equipment: ["dumbbells"],
    increment: 2,
    restSeconds: 120,
    kind: "compound",
  },
  "leg-press": {
    id: "leg-press",
    name: "Leg Press",
    pattern: "squat",
    muscles: ["Quads", "Hamstrings / glutes"],
    equipment: ["machines"],
    increment: 10,
    restSeconds: 150,
    kind: "compound",
  },
  "hack-squat": {
    id: "hack-squat",
    name: "Hack Squat",
    pattern: "squat",
    muscles: ["Quads", "Hamstrings / glutes"],
    equipment: ["machines"],
    increment: 10,
    restSeconds: 150,
    kind: "compound",
  },
  "leg-extension": {
    id: "leg-extension",
    name: "Leg Extension",
    aliases: ["Machine Leg Extension"],
    pattern: "knee-extension",
    muscles: ["Quads"],
    equipment: ["machines"],
    increment: 5,
    restSeconds: 75,
    kind: "isolation",
  },
  "bodyweight-squat": {
    id: "bodyweight-squat",
    name: "Bodyweight Squat",
    pattern: "squat",
    muscles: ["Quads", "Hamstrings / glutes"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 75,
    kind: "compound",
    bodyweight: true,
  },
  "split-squat": {
    id: "split-squat",
    name: "Split Squat",
    pattern: "single-leg",
    muscles: ["Quads", "Hamstrings / glutes"],
    equipment: ["dumbbells"],
    increment: 2,
    restSeconds: 120,
    kind: "compound",
  },
  "bodyweight-split-squat": {
    id: "bodyweight-split-squat",
    name: "Bodyweight Split Squat",
    pattern: "single-leg",
    muscles: ["Quads", "Hamstrings / glutes"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 90,
    kind: "compound",
    bodyweight: true,
  },
  "reverse-lunge": {
    id: "reverse-lunge",
    name: "Reverse Lunge",
    pattern: "single-leg",
    muscles: ["Quads", "Hamstrings / glutes"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 90,
    kind: "compound",
    bodyweight: true,
  },
  "bulgarian-split-squat": {
    id: "bulgarian-split-squat",
    name: "Bulgarian Split Squat",
    aliases: [
      "Rear Foot Elevated Split Squat",
      "Rear-Foot-Elevated Split Squat",
    ],
    pattern: "single-leg",
    muscles: ["Quads", "Hamstrings / glutes"],
    equipment: ["dumbbells", "bench"],
    increment: 2,
    restSeconds: 120,
    kind: "compound",
  },
  deadlift: {
    id: "deadlift",
    name: "Deadlift",
    aliases: ["Conventional Deadlift"],
    pattern: "hinge",
    muscles: ["Hamstrings / glutes", "Back"],
    equipment: ["barbell"],
    increment: 2.5,
    restSeconds: 180,
    kind: "compound",
  },
  "romanian-deadlift": {
    id: "romanian-deadlift",
    name: "Romanian Deadlift",
    aliases: ["RDL", "Barbell Romanian Deadlift", "BB RDL", "Barbell RDL"],
    pattern: "hinge",
    muscles: ["Hamstrings / glutes", "Back"],
    equipment: ["barbell"],
    increment: 2.5,
    restSeconds: 150,
    kind: "compound",
  },
  "dumbbell-rdl": {
    id: "dumbbell-rdl",
    name: "Dumbbell Romanian Deadlift",
    aliases: ["Dumbbell RDL", "DB RDL"],
    pattern: "hinge",
    muscles: ["Hamstrings / glutes"],
    equipment: ["dumbbells"],
    increment: 2,
    restSeconds: 120,
    kind: "compound",
  },
  "leg-curl": {
    id: "leg-curl",
    name: "Leg Curl",
    pattern: "knee-flexion",
    muscles: ["Hamstrings / glutes"],
    equipment: ["machines"],
    increment: 5,
    restSeconds: 75,
    kind: "isolation",
  },
  "seated-leg-curl": {
    id: "seated-leg-curl",
    name: "Seated Leg Curl",
    pattern: "knee-flexion",
    muscles: ["Hamstrings / glutes"],
    equipment: ["machines"],
    increment: 5,
    restSeconds: 75,
    kind: "isolation",
  },
  "hip-thrust": {
    id: "hip-thrust",
    name: "Hip Thrust",
    aliases: ["Barbell Hip Thrust", "Hip Thrust (Barbell)"],
    pattern: "hip-extension",
    muscles: ["Hamstrings / glutes"],
    equipment: ["barbell", "bench"],
    increment: 5,
    restSeconds: 120,
    kind: "compound",
  },
  "glute-bridge": {
    id: "glute-bridge",
    name: "Glute Bridge",
    pattern: "hip-extension",
    muscles: ["Hamstrings / glutes"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 75,
    kind: "compound",
    bodyweight: true,
  },
  "hamstring-walkout": {
    id: "hamstring-walkout",
    name: "Hamstring Walkout",
    pattern: "knee-flexion",
    muscles: ["Hamstrings / glutes"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 75,
    kind: "isolation",
    bodyweight: true,
  },
  "calf-raise": {
    id: "calf-raise",
    name: "Standing Calf Raise",
    pattern: "calf",
    muscles: ["Calves"],
    equipment: ["bodyweight"],
    increment: 2,
    restSeconds: 60,
    kind: "isolation",
    bodyweight: true,
  },
  "seated-calf-raise": {
    id: "seated-calf-raise",
    name: "Seated Calf Raise",
    pattern: "calf",
    muscles: ["Calves"],
    equipment: ["machines"],
    increment: 5,
    restSeconds: 60,
    kind: "isolation",
  },
  "standing-calf-raise-machine": {
    id: "standing-calf-raise-machine",
    name: "Standing Calf Raise Machine",
    aliases: ["Standing Calf Machine"],
    pattern: "calf",
    muscles: ["Calves"],
    equipment: ["machines"],
    increment: 5,
    restSeconds: 60,
    kind: "isolation",
  },
  "reverse-pec-deck": {
    id: "reverse-pec-deck",
    name: "Reverse Pec Deck",
    aliases: ["Reverse Fly Machine", "Rear Delt Machine Fly"],
    pattern: "rear-delt",
    muscles: ["Back", "Shoulders"],
    equipment: ["machines"],
    increment: 5,
    restSeconds: 60,
    kind: "isolation",
  },
  "dumbbell-curl": {
    id: "dumbbell-curl",
    name: "Dumbbell Curl",
    pattern: "elbow-flexion",
    muscles: ["Arms"],
    equipment: ["dumbbells"],
    increment: 2,
    restSeconds: 60,
    kind: "isolation",
  },
  "hammer-curl": {
    id: "hammer-curl",
    name: "Hammer Curl",
    pattern: "elbow-flexion",
    muscles: ["Arms"],
    equipment: ["dumbbells"],
    increment: 2,
    restSeconds: 60,
    kind: "isolation",
  },
  "barbell-curl": {
    id: "barbell-curl",
    name: "Barbell Curl",
    pattern: "elbow-flexion",
    muscles: ["Arms"],
    equipment: ["barbell"],
    increment: 2.5,
    restSeconds: 60,
    kind: "isolation",
  },
  "cable-curl": {
    id: "cable-curl",
    name: "Cable Curl",
    aliases: ["Straight-bar Cable Curl", "Straight Bar Cable Curl"],
    pattern: "elbow-flexion",
    muscles: ["Arms"],
    equipment: ["cables"],
    increment: 2.5,
    restSeconds: 60,
    kind: "isolation",
  },
  "cable-triceps-pressdown": {
    id: "cable-triceps-pressdown",
    name: "Cable Triceps Pressdown",
    aliases: [
      "Triceps Pushdown",
      "Tricep Pushdown",
      "Cable Triceps Pushdown",
      "Cable Pushdown",
      "Rope Triceps Pushdown",
      "Rope Pushdown",
      "Straight-bar Cable Pushdown",
      "Straight Bar Cable Pushdown",
    ],
    pattern: "elbow-extension",
    muscles: ["Arms"],
    equipment: ["cables"],
    increment: 2.5,
    restSeconds: 60,
    kind: "isolation",
  },
  "dumbbell-overhead-triceps-extension": {
    id: "dumbbell-overhead-triceps-extension",
    name: "Dumbbell Overhead Triceps Extension",
    pattern: "elbow-extension",
    muscles: ["Arms"],
    equipment: ["dumbbells"],
    increment: 2,
    restSeconds: 60,
    kind: "isolation",
  },
  "cable-overhead-triceps-extension": {
    id: "cable-overhead-triceps-extension",
    name: "Cable Overhead Triceps Extension",
    aliases: ["Rope Overhead Extension", "Overhead Cable Extension"],
    pattern: "elbow-extension",
    muscles: ["Arms"],
    equipment: ["cables"],
    increment: 2.5,
    restSeconds: 60,
    kind: "isolation",
  },
  plank: {
    id: "plank",
    name: "Plank",
    pattern: "core",
    muscles: ["Core"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 60,
    kind: "isolation",
    bodyweight: true,
    measure: "seconds",
    durationRange: [30, 60],
  },
  "side-plank": {
    id: "side-plank",
    name: "Side Plank",
    pattern: "core",
    muscles: ["Core"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 60,
    kind: "isolation",
    bodyweight: true,
    measure: "seconds",
    durationRange: [20, 45],
  },
  "dead-bug": {
    id: "dead-bug",
    name: "Dead Bug",
    pattern: "core",
    muscles: ["Core"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 60,
    kind: "isolation",
    bodyweight: true,
  },
  "hanging-leg-raise": {
    id: "hanging-leg-raise",
    name: "Hanging Leg Raise",
    aliases: ["Hanging Leg Raises"],
    pattern: "core",
    muscles: ["Core"],
    equipment: ["pull-up bar"],
    increment: 1,
    restSeconds: 75,
    kind: "isolation",
    bodyweight: true,
  },
  "cable-crunch": {
    id: "cable-crunch",
    name: "Cable Crunch",
    aliases: ["Cable Crunches", "Kneeling Cable Crunch"],
    pattern: "core",
    muscles: ["Core"],
    equipment: ["cables"],
    increment: 2.5,
    restSeconds: 60,
    kind: "isolation",
  },
  "reverse-crunch": {
    id: "reverse-crunch",
    name: "Reverse Crunch",
    aliases: ["Reverse Crunches"],
    pattern: "core",
    muscles: ["Core"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 60,
    kind: "isolation",
    bodyweight: true,
  },
  "band-chest-press": {
    id: "band-chest-press",
    name: "Band Chest Press",
    pattern: "horizontal-push",
    muscles: ["Chest", "Arms"],
    equipment: ["resistance bands", "secure band anchor"],
    increment: 1,
    restSeconds: 90,
    kind: "compound",
  },
  "band-fly": {
    id: "band-fly",
    name: "Band Fly",
    pattern: "chest-isolation",
    muscles: ["Chest"],
    equipment: ["resistance bands", "secure band anchor"],
    increment: 1,
    restSeconds: 60,
    kind: "isolation",
  },
  "band-row": {
    id: "band-row",
    name: "Band Row",
    pattern: "horizontal-pull",
    muscles: ["Back", "Arms"],
    equipment: ["resistance bands", "secure band anchor"],
    increment: 1,
    restSeconds: 90,
    kind: "compound",
  },
  "band-lat-pulldown": {
    id: "band-lat-pulldown",
    name: "Band Lat Pulldown",
    pattern: "vertical-pull",
    muscles: ["Back", "Arms"],
    equipment: ["resistance bands", "secure band anchor"],
    increment: 1,
    restSeconds: 90,
    kind: "compound",
  },
  "band-overhead-press": {
    id: "band-overhead-press",
    name: "Band Overhead Press",
    pattern: "vertical-push",
    muscles: ["Shoulders", "Arms"],
    equipment: ["resistance bands"],
    increment: 1,
    restSeconds: 90,
    kind: "compound",
  },
  "band-leg-curl": {
    id: "band-leg-curl",
    name: "Band Leg Curl",
    pattern: "knee-flexion",
    muscles: ["Hamstrings / glutes"],
    equipment: ["resistance bands", "secure band anchor"],
    increment: 1,
    restSeconds: 60,
    kind: "isolation",
  },
  "band-curl": {
    id: "band-curl",
    name: "Band Curl",
    pattern: "elbow-flexion",
    muscles: ["Arms"],
    equipment: ["resistance bands"],
    increment: 1,
    restSeconds: 60,
    kind: "isolation",
  },
  "band-triceps-pressdown": {
    id: "band-triceps-pressdown",
    name: "Band Triceps Pressdown",
    pattern: "elbow-extension",
    muscles: ["Arms"],
    equipment: ["resistance bands", "secure band anchor"],
    increment: 1,
    restSeconds: 60,
    kind: "isolation",
  },
  "dumbbell-calf-raise": {
    id: "dumbbell-calf-raise",
    name: "Dumbbell Calf Raise",
    pattern: "calf",
    muscles: ["Calves"],
    equipment: ["dumbbells"],
    increment: 2,
    restSeconds: 60,
    kind: "isolation",
  },
  "broad-jump": {
    id: "broad-jump",
    name: "Standing Broad Jump",
    pattern: "power-lower",
    muscles: ["Hamstrings / glutes", "Quads"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 120,
    kind: "power",
    bodyweight: true,
  },
  "squat-jump": {
    id: "squat-jump",
    name: "Squat Jump",
    pattern: "power-lower",
    muscles: ["Quads", "Hamstrings / glutes"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 120,
    kind: "power",
    bodyweight: true,
  },
  "explosive-push-up": {
    id: "explosive-push-up",
    name: "Explosive Push-up",
    pattern: "power-upper",
    muscles: ["Chest", "Arms"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 120,
    kind: "power",
    bodyweight: true,
  },
  "wide-push-up": {
    id: "wide-push-up",
    name: "Wide Push-up",
    pattern: "horizontal-push",
    muscles: ["Chest", "Arms"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 90,
    kind: "compound",
    bodyweight: true,
  },
  "feet-elevated-push-up": {
    id: "feet-elevated-push-up",
    name: "Feet-elevated Push-up",
    pattern: "incline-push",
    muscles: ["Chest", "Shoulders", "Arms"],
    equipment: ["bodyweight", "bench"],
    increment: 1,
    restSeconds: 90,
    kind: "compound",
    bodyweight: true,
  },
  "prone-swimmer-pull": {
    id: "prone-swimmer-pull",
    name: "Prone Swimmer Pull",
    aliases: ["Prone Swimmer", "Swimmer Pull", "Prone Floor Swimmer", "Floor Swimmer Pull"],
    pattern: "horizontal-pull",
    muscles: ["Back", "Shoulders"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 60,
    kind: "isolation",
    bodyweight: true,
  },
  "floor-lat-pulldown": {
    id: "floor-lat-pulldown",
    name: "Floor Lat Pulldown",
    aliases: ["Floor Lat Pull-down", "Prone Lat Pulldown", "Prone Lat Pull-down", "Bodyweight Lat Pulldown", "Floor Pulldown"],
    pattern: "vertical-pull",
    muscles: ["Back", "Arms"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 60,
    kind: "isolation",
    bodyweight: true,
  },
  "prone-y-raise": {
    id: "prone-y-raise",
    name: "Prone Y Raise",
    pattern: "shoulder-isolation",
    muscles: ["Shoulders", "Back"],
    equipment: ["bodyweight"],
    increment: 1,
    restSeconds: 60,
    kind: "isolation",
    bodyweight: true,
  },
};

// Broader searchable/importable coverage. The final flag keeps specific
// variants available to users without making the automatic planner noisy.
const EXPANDED_EXERCISES = [
  ["straight-arm-cable-pulldown","Straight-Arm Cable Pulldown",["Straight-Arm Pulldown","Straight Arm Pulldown","Cable Pullover"],"vertical-pull",["Back"],["cables"],2.5,75,"isolation"],
  ["chin-up","Chin-up",["Chin Up","Underhand Chin-up","Supinated Pull-up"],"vertical-pull",["Back","Arms"],["pull-up bar"],1,150,"compound",{bodyweight:true}],
  ["neutral-grip-pull-up","Neutral-Grip Pull-up",["Neutral Grip Pull-up","Parallel-Grip Pull-up"],"vertical-pull",["Back","Arms"],["pull-up bar"],1,150,"compound",{bodyweight:true}],
  ["assisted-pull-up","Assisted Pull-up",["Machine Assisted Pull-up","Assisted Pull Up"],"vertical-pull",["Back","Arms"],["machines"],5,120,"compound"],
  ["neutral-grip-lat-pulldown","Neutral-Grip Lat Pulldown",["Close-Grip Neutral Pulldown","Neutral Grip Pulldown"],"vertical-pull",["Back","Arms"],["cables"],5,120,"compound"],
  ["single-arm-cable-lat-pulldown","Single-Arm Cable Lat Pulldown",["One-Arm Lat Pulldown","Single Arm Lat Pulldown","Unilateral Lat Pulldown"],"vertical-pull",["Back","Arms"],["cables"],2.5,105,"compound"],
  ["t-bar-row","T-Bar Row",["T Bar Row","Chest-Supported T-Bar Row","Chest Supported T Bar Row"],"horizontal-pull",["Back","Arms"],["machines"],5,120,"compound"],
  ["machine-row","Machine Row",["Selectorized Row","Seated Row Machine","Plate-loaded Row"],"horizontal-pull",["Back","Arms"],["machines"],5,120,"compound"],
  ["single-arm-cable-row","Single-Arm Cable Row",["One-Arm Cable Row","Single Arm Cable Row","Unilateral Cable Row"],"horizontal-pull",["Back","Arms"],["cables"],2.5,105,"compound"],
  ["face-pull","Face Pull",["Rope Face Pull","Cable Face Pull"],"rear-delt",["Back","Shoulders"],["cables"],2.5,60,"isolation"],
  ["inverted-row","Inverted Row",["Body Row","Australian Pull-up"],"horizontal-pull",["Back","Arms"],["pull-up bar"],1,90,"compound",{bodyweight:true,generation:"library-only"}],
  ["suspension-row","Suspension Row",["TRX Row","Ring Row","Suspension Trainer Row","Suspended Row","TRX Inverted Row","Ring Inverted Row"],"horizontal-pull",["Back","Arms"],["bodyweight"],1,90,"compound",{bodyweight:true,generation:"library-only"}],
  ["incline-barbell-bench-press","Incline Bench Press",["Incline Barbell Bench Press","Barbell Incline Bench Press","Barbell Incline Press"],"incline-push",["Chest","Shoulders","Arms"],["barbell","rack","bench"],2.5,150,"compound"],
  ["smith-machine-bench-press","Smith Machine Bench Press",["Smith Bench Press","Smith Bench"],"horizontal-push",["Chest","Arms"],["machines","bench"],5,120,"compound",{generation:"library-only"}],
  ["incline-smith-machine-press","Incline Smith Machine Press",["Smith Incline Press","Incline Smith Press","Smith Machine Incline Press","Smith Incline Bench Press","Incline Smith Bench Press","Smith Incline Bench"],"incline-push",["Chest","Shoulders","Arms"],["machines","bench"],5,120,"compound",{generation:"library-only"}],
  ["parallel-bar-dip","Dip",["Dips","Chest Dip","Parallel-Bar Dip","Parallel Bar Dip","Bodyweight Dip"],"horizontal-push",["Chest","Arms"],["bodyweight"],1,120,"compound",{bodyweight:true,generation:"library-only"}],
  ["assisted-dip","Assisted Dip",["Machine Assisted Dip","Assisted Parallel-Bar Dip"],"horizontal-push",["Chest","Arms"],["machines"],5,105,"compound",{generation:"library-only"}],
  ["weighted-push-up","Weighted Push-up",["Loaded Push-up","Plate-loaded Push-up"],"horizontal-push",["Chest","Arms"],["bodyweight"],2.5,120,"compound",{bodyweight:true,generation:"library-only"}],
  ["dumbbell-rear-delt-fly","Dumbbell Rear Delt Fly",["Bent-Over Dumbbell Rear Delt Fly","Dumbbell Reverse Fly","Rear Delt Fly"],"rear-delt",["Shoulders","Back"],["dumbbells"],2,60,"isolation"],
  ["cable-rear-delt-fly","Cable Rear Delt Fly",["Reverse Cable Fly","Cable Reverse Fly","Rear Delt Cable Fly"],"rear-delt",["Shoulders","Back"],["cables"],2.5,60,"isolation"],
  ["arnold-press","Arnold Press",["Arnold Shoulder Press"],"vertical-push",["Shoulders","Arms"],["dumbbells"],2,105,"compound",{generation:"library-only"}],
  ["front-squat","Front Squat",["Barbell Front Squat","Olympic Front Squat"],"squat",["Quads","Hamstrings / glutes"],["barbell","rack"],2.5,150,"compound"],
  ["smith-machine-squat","Smith Machine Squat",["Smith Squat"],"squat",["Quads","Hamstrings / glutes"],["machines"],5,135,"compound"],
  ["belt-squat","Belt Squat",["Belt Squat Machine"],"squat",["Quads","Hamstrings / glutes"],["machines"],5,120,"compound"],
  ["pendulum-squat","Pendulum Squat",["Pendulum Machine Squat"],"squat",["Quads","Hamstrings / glutes"],["machines"],5,120,"compound"],
  ["walking-lunge","Walking Lunge",["Dumbbell Walking Lunge","DB Walking Lunge"],"single-leg",["Quads","Hamstrings / glutes"],["dumbbells"],2,105,"compound"],
  ["step-up","Step-up",["Dumbbell Step-up","Weighted Step-up","Step Up"],"single-leg",["Quads","Hamstrings / glutes"],["dumbbells","bench"],2,105,"compound"],
  ["step-down","Step-down",["Step Down","Single-Leg Step-down"],"single-leg",["Quads","Hamstrings / glutes"],["bodyweight"],1,75,"compound",{bodyweight:true,generation:"library-only"}],
  ["single-leg-romanian-deadlift","Single-Leg Romanian Deadlift",["Single-Leg RDL","One-Leg RDL"],"hinge",["Hamstrings / glutes"],["dumbbells"],2,105,"compound"],
  ["trap-bar-deadlift","Trap Bar Deadlift",["Hex Bar Deadlift"],"hinge",["Hamstrings / glutes","Quads","Back"],["barbell"],2.5,150,"compound",{generation:"library-only"}],
  ["sumo-deadlift","Sumo Deadlift",["Wide-Stance Deadlift"],"hinge",["Hamstrings / glutes","Quads","Back"],["barbell"],2.5,150,"compound",{generation:"library-only"}],
  ["good-morning","Good Morning",["Barbell Good Morning"],"hinge",["Hamstrings / glutes","Back"],["barbell","rack"],2.5,120,"compound",{generation:"library-only"}],
  ["back-extension-45","45° Back Extension",["45-Degree Back Extension","45 Degree Back Extension","45 Degree Hyperextension","Hyperextension","Roman Chair Back Extension","Back Extension"],"hip-extension",["Hamstrings / glutes","Back"],["machines"],5,90,"compound"],
  ["machine-lateral-raise","Machine Lateral Raise",["Lateral Raise Machine","Machine Side Raise","Machine Side Lateral Raise"],"shoulder-isolation",["Shoulders"],["machines"],5,75,"isolation",{generation:"library-only"}],
  ["smith-machine-romanian-deadlift","Smith Machine Romanian Deadlift",["Smith Romanian Deadlift","Smith RDL","Smith Machine RDL"],"hinge",["Hamstrings / glutes","Back"],["machines"],5,135,"compound",{generation:"library-only"}],
  ["cable-chest-press","Cable Chest Press",["Standing Cable Chest Press","Cable Press","Standing Cable Press","Dual Cable Chest Press","Dual Cable Press"],"horizontal-push",["Chest","Shoulders","Arms"],["cables"],2.5,105,"compound",{generation:"library-only"}],
  ["dumbbell-shrug","Dumbbell Shrug",["DB Shrug","Dumbbell Shoulder Shrug"],"shrug",["Back","Arms"],["dumbbells"],2,75,"isolation",{generation:"library-only"}],
  ["nordic-hamstring-curl","Nordic Hamstring Curl",["Nordic Curl","Nordic Leg Curl"],"knee-flexion",["Hamstrings / glutes"],["bodyweight"],1,120,"compound",{bodyweight:true,generation:"library-only"}],
  ["lying-leg-curl","Lying Leg Curl",["Prone Leg Curl","Lying Hamstring Curl"],"knee-flexion",["Hamstrings / glutes"],["machines"],5,75,"isolation"],
  ["standing-leg-curl","Standing Leg Curl",["Single-Leg Leg Curl","Single-Leg Hamstring Curl"],"knee-flexion",["Hamstrings / glutes"],["machines"],5,75,"isolation"],
  ["single-leg-leg-extension","Single-Leg Leg Extension",["One-Leg Leg Extension","Unilateral Leg Extension"],"knee-extension",["Quads"],["machines"],5,60,"isolation"],
  ["single-leg-leg-press","Single-Leg Leg Press",["One-Leg Leg Press","Unilateral Leg Press"],"single-leg",["Quads","Hamstrings / glutes"],["machines"],5,105,"compound"],
  ["bosu-balance","BOSU Balance",["BOSU Ball Balance","Balance on BOSU","Ravnotežje na BOSU žogi"],"balance",["Core","Hamstrings / glutes"],["bosu"],1,45,"isolation",{bodyweight:true,measure:"seconds",durationRange:[30,60],generation:"library-only"}],
  ["y-balance-reach","Y Balance Reach",["Y Balance","Y-Balance Reach","Y ravnotežni doseg"],"balance",["Core","Hamstrings / glutes"],["bodyweight"],1,45,"isolation",{bodyweight:true,generation:"library-only"}],
  ["pogo-jumps","Pogo Jumps",["Pogos","Pogo Hops","Ankle Pogo Jumps","Pogo poskoki"],"power",["Calves"],["bodyweight"],1,60,"power",{bodyweight:true,generation:"library-only"}],
  ["forward-single-leg-hops","Forward Single-Leg Hops",["Single-Leg Forward Hops","Forward Hops - Single Leg","Enonožni poskoki naprej"],"power",["Calves","Hamstrings / glutes"],["bodyweight"],1,75,"power",{bodyweight:true,generation:"library-only"}],
  ["hip-abduction-machine","Hip Abduction Machine",["Abductor Machine","Seated Hip Abduction"],"hip-abduction",["Hamstrings / glutes"],["machines"],5,60,"isolation",{generation:"library-only"}],
  ["hip-adduction-machine","Hip Adduction Machine",["Adductor Machine","Seated Hip Adduction"],"hip-adduction",["Adductors"],["machines"],5,60,"isolation",{generation:"library-only"}],
  ["leg-press-calf-raise","Leg Press Calf Raise",[
    "Calf Raise on Leg Press",
    "Calf Raises on Leg Press",
    "Leg Press Calf Raises",
    "Calf Raise on Leg Press Machine",
    "Calf Raises on Leg Press Machine",
    "Calf Raise na Leg Press masini",
    "Calf Raises na Leg Press masini",
    "Calf Raise na Leg Press mašini",
    "Calf Raises na Leg Press mašini",
    "Calf Raise na Leg Pressu",
    "Calf Raises na Leg Pressu",
    "Dvigi na prste na Leg Press masini",
    "Dvigi na prste na Leg Press mašini",
  ],"calf",["Calves"],["machines"],5,60,"isolation"],
  ["ez-bar-curl","EZ-Bar Curl",["EZ Curl","EZ Bar Curl"],"elbow-flexion",["Arms"],["barbell"],2.5,60,"isolation"],
  ["incline-dumbbell-curl","Incline Dumbbell Curl",["Incline Curl","Incline DB Curl","Seated Incline Dumbbell Curl"],"elbow-flexion",["Arms"],["dumbbells","bench"],2,60,"isolation"],
  ["preacher-curl","Preacher Curl",["EZ-Bar Preacher Curl","EZ Preacher Curl"],"elbow-flexion",["Arms"],["barbell","bench"],2.5,60,"isolation"],
  ["machine-preacher-curl","Machine Preacher Curl",["Biceps Curl Machine","Machine Biceps Curl"],"elbow-flexion",["Arms"],["machines"],5,60,"isolation"],
  ["reverse-curl","Reverse Curl",["Reverse EZ Curl","Overhand Curl"],"elbow-flexion",["Arms"],["barbell"],2.5,60,"isolation",{generation:"library-only"}],
  ["skull-crusher","Skull Crusher",["Lying Triceps Extension","EZ-Bar Skull Crusher"],"elbow-extension",["Arms"],["barbell","bench"],2.5,75,"isolation",{generation:"library-only"}],
  ["close-grip-bench-press","Close-Grip Bench Press",["Close-Grip Barbell Bench Press","CGBP"],"elbow-extension",["Arms","Chest"],["barbell","rack","bench"],2.5,135,"compound",{generation:"library-only"}],
  ["ab-wheel-rollout","Ab Wheel Rollout",["Wheel Rollout","Ab Roller"],"core",["Core"],["bodyweight"],1,75,"compound",{bodyweight:true,generation:"library-only"}],
  ["pallof-press","Pallof Press",["Cable Pallof Press","Anti-Rotation Press","Cable Anti-Rotation Press"],"core",["Core"],["cables"],2.5,60,"isolation"],
];
for (const [id,name,aliases,pattern,muscles,equipment,increment,restSeconds,kind,extra = {}] of EXPANDED_EXERCISES)
  exerciseCatalog[id] = { id, name, aliases, pattern, muscles, equipment, increment, restSeconds, kind, ...extra };

const workoutGuideNameKey = (value) =>
  String(value || "")
    .toLowerCase()
    .replace(/dumbbells?/g, "db")
    .replace(/[^a-z0-9]/g, "");
// User-facing/import aliases may be broader than the upstream library labels,
// but only when the pictured setup and movement remain the same.
const WORKOUT_GUIDE_IMPORT_ALIASES = Object.freeze({
  "banded-monster-walk": ["Monster Walk", "Monster Walks"],
  "skater-hop": [
    "Skater Hops",
    "Lateral Skater Hop",
    "Lateral Skater Hops",
  ],
  "single-leg-box-squat": [
    "Single-Leg Sit-to-Stand",
    "Single Leg Sit to Stand",
  ],
  cycling: ["Stationary Bike", "Exercise Bike", "Sobno kolo"],
  "hip-adduction-machine": ["Adductor", "Adductor Machine"],
});
const catalogByWorkoutGuideName = new Map();
const catalogEntriesLinkedToWorkoutGuide = new Set();
for (const item of Object.values(exerciseCatalog))
  for (const name of [item.name, ...(item.aliases || [])])
    catalogByWorkoutGuideName.set(workoutGuideNameKey(name), item);
const comparableIllustrationEquipment = (item) =>
  item === "pull-up bar" ? "bodyweight" : item;
for (const rawSource of workoutGuideExercises) {
  const source = {
    ...rawSource,
    aliases: [
      ...new Set([
        ...(rawSource.aliases || []),
        ...(WORKOUT_GUIDE_IMPORT_ALIASES[rawSource.sourceSlug] || []),
      ]),
    ],
  };
  const existing = catalogByWorkoutGuideName.get(workoutGuideNameKey(source.name));
  const equipmentCompatible =
    !existing?.equipment?.length ||
    !source.equipment?.length ||
    existing.equipment.some((item) =>
      source.equipment
        .map(comparableIllustrationEquipment)
        .includes(comparableIllustrationEquipment(item)),
    );
  if (
    existing &&
    equipmentCompatible &&
    !catalogEntriesLinkedToWorkoutGuide.has(existing.id)
  ) {
    existing.aliases = [
      ...new Set([
        ...(existing.aliases || []),
        source.name,
        ...(source.aliases || []),
      ]),
    ];
    existing.artId = source.artId;
    existing.exerciseReferenceSources = source.exerciseReferenceSources;
    catalogEntriesLinkedToWorkoutGuide.add(existing.id);
    continue;
  }
  const id = `wg-${source.sourceSlug}`;
  exerciseCatalog[id] = { ...source, id };
  catalogByWorkoutGuideName.set(workoutGuideNameKey(source.name), exerciseCatalog[id]);
}

for (const exercise of unilateralExercises) exerciseCatalog[exercise.id] = { ...exercise };

// These movements already use one side and have a matching illustration.
const existingUnilateralAliases = {
  "cable-lateral-raise": ["Unilateral Cable Lateral Raise"],
  "one-arm-dumbbell-row": ["Single-Arm Dumbbell Row", "Unilateral Dumbbell Row"],
  "standing-leg-curl": ["Single-Leg Standing Leg Curl", "Standing Single-Leg Hamstring Curl"],
  "wg-concentration-curl": ["Single-Arm Concentration Curl", "One-Arm Dumbbell Concentration Curl"],
  "wg-landmine-press": ["Single-Arm Landmine Press"],
  "wg-cable-kickback": ["Single-Leg Cable Glute Kickback"],
};
for (const [id, aliases] of Object.entries(existingUnilateralAliases)) {
  const exercise = exerciseCatalog[id];
  exercise.aliases = [...new Set([...exercise.aliases, ...aliases])];
}

// Preserve the user's imported wording while resolving common Slovenian names
// to a stable exercise identity. These stay intentionally specific: a broad
// label such as "potisk" or "veslanje" does not identify one safe movement.
const SLOVENIAN_EXERCISE_ALIASES = Object.freeze({
  "barbell-bench-press": ["Potisk s prsi z drogom", "Potisk z drogom na ravni klopi"],
  "dumbbell-bench-press": ["Potisk s prsi z ročkami", "Potisk z ročkami na ravni klopi"],
  "incline-barbell-bench-press": ["Poševni potisk z drogom", "Potisk z drogom na poševni klopi"],
  "incline-dumbbell-press": ["Poševni potisk z ročkami", "Potisk z ročkami na poševni klopi"],
  "push-up": ["Skleca", "Sklece"],
  "pull-up": ["Zgib", "Zgibi", "Zgibi z nadprijemom"],
  "barbell-row": ["Veslanje z drogom", "Veslanje v predklonu z drogom"],
  "one-arm-dumbbell-row": ["Enoročno veslanje z ročko", "Enoročno veslanje z utežjo"],
  "seated-cable-row": ["Veslanje sede na škripcu", "Veslanje na škripcu sede"],
  "lat-pulldown": ["Vleka na prsi", "Vleka na prsi na škripcu"],
  "prone-w-raise": ["Ležeči W dvig", "W dvig leže"],
  "prone-swimmer-pull": ["Plavalec leže", "Ležeči plavalec"],
  "floor-lat-pulldown": ["Vleka za hrbet na tleh", "Vleka na prsi na tleh"],
  "suspension-row": ["TRX veslanje", "Veslanje na TRX", "Veslanje na krogih"],
  "incline-smith-machine-press": ["Poševni potisk na Smith napravi", "Smith poševni potisk"],
  "cable-chest-press": ["Potisk s prsi na škripcu", "Potisk na škripcu stoje"],
  "barbell-overhead-press": ["Potisk nad glavo z drogom", "Ramenski potisk z drogom"],
  "dumbbell-shoulder-press": ["Potisk nad glavo z ročkami", "Ramenski potisk z ročkami"],
  "lateral-raise": ["Stranski dvig z ročkami", "Stranski dvigi z ročkami", "Stranski dvigi", "Odročenje z ročkami"],
  "back-squat": ["Počep z drogom", "Zadnji počep z drogom"],
  "goblet-squat": ["Goblet počep", "Čašasti počep"],
  "leg-press": ["Nožni potisk", "Potisk z nogami na napravi"],
  "hack-squat": ["Hack počep"],
  "leg-extension": ["Izteg nog", "Izteg kolena na napravi"],
  "leg-curl": ["Upogib nog", "Upogib kolena na napravi"],
  "standing-leg-curl": ["Enonožni upogib nog stoje", "Enonožni upogib kolena stoje"],
  "single-leg-leg-extension": ["Enonožni izteg nog", "Enonožni izteg kolena na napravi"],
  "bulgarian-split-squat": ["Bolgarski počep", "Bolgarski počep z ročkami"],
  deadlift: ["Mrtvi dvig", "Klasični mrtvi dvig"],
  "romanian-deadlift": ["Romunski mrtvi dvig", "Romunski mrtvi dvig z drogom"],
  "dumbbell-rdl": ["Romunski mrtvi dvig z ročkami"],
  "hip-thrust": ["Dvig bokov z drogom", "Potisk bokov z drogom"],
  "glute-bridge": ["Most za zadnjico", "Zadnjični most"],
  "calf-raise": ["Dvig na prste", "Dvig na prste stoje"],
  "seated-calf-raise": ["Sedeči dvig na prste", "Dvig na prste sede"],
  "dumbbell-curl": ["Biceps pregib z ročkami"],
  "hammer-curl": ["Kladivasti pregib", "Kladivasti pregib z ročkami"],
  "barbell-curl": ["Biceps pregib z drogom"],
  "cable-curl": ["Biceps pregib na škripcu"],
  "cable-triceps-pressdown": ["Triceps potisk na škripcu", "Triceps potisk z vrvjo"],
  plank: ["Deska"],
  "side-plank": ["Stranska deska"],
  "dead-bug": ["Mrtvi hrošč"],
  "hanging-leg-raise": ["Dvig nog v vesi", "Dvigi nog v vesi"],
  "cable-crunch": ["Trebušnjaki na škripcu"],
  "wg-running": ["Tek"],
  "wg-walking": ["Hoja"],
  "wg-rowing": ["Veslanje na ergometru", "Veslaški ergometer"],
  "wg-jump-rope": ["Kolebnica", "Skakanje s kolebnico"],
  "wg-stair-climber": ["Naprava za stopnice", "Stopnice na napravi"],
});

const LOAD_REQUIREMENTS = new Set(["required", "optional", "none"]);
const LOAD_BEARING_EQUIPMENT = new Set([
  "barbell",
  "dumbbells",
  "cables",
  "machines",
]);
const LOAD_FREE_EQUIPMENT = new Set(["resistance bands", "bosu"]);
const EXPLICIT_LOAD_REQUIREMENTS = Object.freeze({
  "pogo-jumps": "none",
  "forward-single-leg-hops": "none",
  "y-balance-reach": "none",
  "bosu-balance": "none",
  "wg-banded-monster-walk": "none",
  "wg-skater-hop": "none",
  // These movements have a valid unloaded/bodyweight baseline even when the
  // catalog also names the station or optional dumbbells used to progress it.
  "back-extension-45": "optional",
  "wg-reverse-hyperextension": "optional",
  "wg-captains-chair-knee-raise": "optional",
  "split-squat": "optional",
  "bulgarian-split-squat": "optional",
  "walking-lunge": "optional",
  "step-up": "optional",
  "single-leg-romanian-deadlift": "optional",
  "assisted-pull-up": "optional",
  "assisted-dip": "optional",
  "wg-assisted-chin-up": "optional",
  "weighted-push-up": "required",
  "wg-weighted-pull-up": "required",
  "wg-weighted-dip": "required",
  "wg-weighted-chin-up": "required",
  // Timed work can still have an intrinsic external load. Keep these explicit
  // so the duration fallback below never turns them into load-free work.
  "wg-farmer-carry": "required",
  "wg-cable-pallof-hold": "required",
});
for (const [exerciseId, aliases] of Object.entries(SLOVENIAN_EXERCISE_ALIASES)) {
  const exercise = exerciseCatalog[exerciseId];
  if (!exercise) continue;
  exercise.aliases = [...new Set([...(exercise.aliases || []), ...aliases])];
}

export const ROOK_ORIGINAL_ILLUSTRATIONS = Object.freeze({
  "high-to-low-cable-fly": "rook-high-to-low-cable-fly",
  "machine-preacher-curl": "rook-machine-preacher-curl",
  "wg-preacher-curl": "rook-machine-preacher-curl",
  "bodyweight-split-squat": "rook-bodyweight-split-squat",
  "prone-w-raise": "rook-prone-w-raise",
  "prone-swimmer-pull": "rook-prone-swimmer-pull",
  "floor-lat-pulldown": "rook-floor-lat-pulldown",
  "suspension-row": "rook-suspension-row",
  "incline-smith-machine-press": "rook-incline-smith-machine-press",
  "cable-chest-press": "rook-cable-chest-press",
});

export const ROOK_ADAPTED_ILLUSTRATIONS = Object.freeze({
  "single-leg-leg-extension": "rook-single-leg-leg-extension",
  "standing-leg-curl": "rook-standing-single-leg-leg-curl",
  "bosu-balance": "rook-bosu-balance",
  "y-balance-reach": "rook-y-balance-reach",
  "pogo-jumps": "rook-pogo-jumps",
  "forward-single-leg-hops": "rook-forward-single-leg-hops",
  "incline-machine-press": "rook-incline-machine-press",
  "machine-high-row": "rook-machine-high-row",
  "barbell-curl": "rook-barbell-curl",
  "band-chest-press": "rook-band-chest-press",
  "band-fly": "rook-band-fly",
  "band-overhead-press": "rook-band-overhead-press",
  "band-leg-curl": "rook-band-leg-curl",
  "band-curl": "rook-band-curl",
  "band-triceps-pressdown": "rook-band-triceps-pressdown",
  "dumbbell-calf-raise": "rook-dumbbell-calf-raise",
  "broad-jump": "rook-standing-broad-jump",
  "single-arm-cable-lat-pulldown": "rook-single-arm-cable-lat-pulldown",
  "pendulum-squat": "rook-pendulum-squat",
  "single-leg-leg-press": "rook-single-leg-leg-press",
});

// The source assets share a normalized canvas, but complex equipment can make
// the actual movement silhouette read smaller at 46px. Keep these restrained
// thumbnail-only adjustments separate from the underlying artwork so detail
// views and light/dark paint treatment can remain independent.
export const EXERCISE_THUMBNAIL_NORMALIZATION = Object.freeze({
  "wg-machine-chest-press": Object.freeze({ scale: 1.04, x: 0, y: 0 }),
  "wg-single-arm-cable-row": Object.freeze({ scale: 1.06, x: 0, y: 0 }),
  "wg-machine-shoulder-press": Object.freeze({ scale: 1.05, x: 0, y: 0 }),
  "wg-straight-arm-pulldown": Object.freeze({ scale: 1.12, x: 0, y: 1 }),
  "wg-lateral-raise": Object.freeze({ scale: 1.07, x: 0, y: 0 }),
});
for (const [exerciseId, assetSlug] of Object.entries(ROOK_ADAPTED_ILLUSTRATIONS)) {
  const exercise = exerciseCatalog[exerciseId];
  if (!exercise) continue;
  exercise.artId = `wg-${assetSlug}`;
}
for (const [exerciseId, assetSlug] of Object.entries(ROOK_ORIGINAL_ILLUSTRATIONS)) {
  const exercise = exerciseCatalog[exerciseId];
  if (!exercise) continue;
  exercise.artId = `wg-${assetSlug}`;
}

// Share artwork only when the visible setup and movement are equivalent.
// Broad movement-pattern fallbacks can teach the wrong exercise.
export const EXERCISE_ILLUSTRATION_EQUIVALENTS = Object.freeze({
  "barbell-row": "barbell-row",
  "low-row": "machine-row",
  "machine-row": "machine-row",
  "lateral-raise": "lateral-raise",
  // Diamond hand placement is the library's faithful close-grip push-up frame.
  "close-grip-push-up": "diamond-push-up",
  "back-squat": "squat",
  "hamstring-walkout": "lying-hamstring-walkout",
  "calf-raise": "calf-raise",
  "dumbbell-curl": "bicep-curl",
  "dumbbell-overhead-triceps-extension":
    "dumbbell-overhead-tricep-extension",
  "cable-overhead-triceps-extension": "overhead-tricep-extension",
  "band-row": "banded-row",
  "band-lat-pulldown": "banded-lat-pulldown",
  "squat-jump": "jump-squat",
  "feet-elevated-push-up": "decline-push-up",
  "neutral-grip-lat-pulldown": "close-grip-lat-pulldown",
  "machine-lateral-raise": "machine-lateral-raise",
  "dumbbell-shoulder-press": "standing-dumbbell-press",
  "standing-calf-raise-machine": "standing-calf-raise",
  "back-extension-45": "back-extension",
  "reverse-lunge": "reverse-lunge",
  "preacher-curl": "preacher-curl",
});
const workoutGuideBySlug = new Map(
  workoutGuideExercises.map((item) => [item.sourceSlug, item]),
);
for (const [exerciseId, sourceSlug] of Object.entries(
  EXERCISE_ILLUSTRATION_EQUIVALENTS,
)) {
  const exercise = exerciseCatalog[exerciseId];
  const source = workoutGuideBySlug.get(sourceSlug);
  if (!exercise || !source) continue;
  exercise.artId = source.artId;
}

// Image authorship follows the installed asset. Catalog references follow the
// exercise information actually imported, never an equivalent-artwork mapping.
for (const exercise of Object.values(exerciseCatalog)) {
  exercise.illustrationProvenance = illustrationProvenanceForAsset(exercise.artId);
  exercise.exerciseReferenceSources ||= [];
}

const GLOBALLY_BLOCKED_EXERCISE_IDS = new Set([
  "dead-bug",
  "prone-y-raise",
  "reverse-snow-angel",
]);
const AUTO_GENERATION_BLOCKED_EXERCISE_IDS = new Set([
  "floor-lat-pulldown",
  "prone-w-raise",
  "prone-swimmer-pull",
  // Useful as an explicit/manual anti-rotation option, but too obscure and
  // non-essential for ROOK's default general training plans.
  "pallof-press",
]);
const GLOBALLY_BLOCKED_EXERCISE_NAMES = [
  /\bdead bugs?\b/,
  /\bprone y raises?\b/,
  /\breverse snow angels?\b/,
];
const BLOCKED_EXERCISE_REPLACEMENTS = {
  "dead-bug": ["reverse-crunch", "cable-crunch"],
  "prone-y-raise": ["lateral-raise", "cable-lateral-raise"],
  "reverse-snow-angel": [
    "lat-pulldown",
    "band-lat-pulldown",
    "floor-lat-pulldown",
  ],
};
export function isExerciseGloballyBlocked(value) {
  const id = typeof value === "string" ? value : value?.id || value?.exerciseId;
  const name =
    typeof value === "string"
      ? exerciseCatalog[value]?.name || value
      : value?.name || value?.importedName || value?.originalImportedName;
  const normalizedName = normalizedExerciseName(name);
  return (
    GLOBALLY_BLOCKED_EXERCISE_IDS.has(id) ||
    GLOBALLY_BLOCKED_EXERCISE_NAMES.some((pattern) =>
      pattern.test(normalizedName),
    )
  );
}
export function isExerciseAutoGenerationBlocked(value) {
  const id = typeof value === "string" ? value : value?.id || value?.exerciseId;
  const item = typeof value === "object" ? value : exerciseCatalog[id];
  return (
    AUTO_GENERATION_BLOCKED_EXERCISE_IDS.has(id) ||
    item?.generation === "library-only"
  );
}
function globallyBlockedExerciseLabel(value) {
  const id = typeof value === "string" ? value : value?.id || value?.exerciseId;
  return (
    exerciseCatalog[id]?.name ||
    (typeof value === "string"
      ? value
      : value?.name || value?.importedName || value?.originalImportedName) ||
    "This exercise"
  );
}
for (const item of Object.values(exerciseCatalog)) {
  if (PLATE_LOADING_RELATION_BY_EXERCISE_ID[item.id])
    item.plateLoading = {
      relation: PLATE_LOADING_RELATION_BY_EXERCISE_ID[item.id],
    };
  item.loadRequirement = exerciseLoadRequirement(item);
  const barbellCompound =
    item.kind === "compound" && item.equipment.includes("barbell");
  const machineSupported = item.equipment.some((value) =>
    ["machines", "cables"].includes(value),
  );
  item.technicalDifficulty =
    item.id === "deadlift"
      ? 3
      : [
            "back-squat",
            "barbell-row",
            "barbell-overhead-press",
            "pull-up",
            "explosive-push-up",
          ].includes(item.id)
        ? 2
        : 1;
  item.stability =
    machineSupported || item.kind === "isolation"
      ? "high"
      : barbellCompound
        ? "low"
        : "moderate";
  item.fatigueCost = [
    "deadlift",
    "back-squat",
    "romanian-deadlift",
    "dumbbell-rdl",
  ].includes(item.id)
    ? "high"
    : item.id === "glute-bridge"
      ? "low"
      : item.kind === "compound"
        ? "moderate"
        : "low";
  item.progressionQuality =
    item.kind === "power"
      ? "quality-based"
      : item.bodyweight
        ? "repetition-or-variation"
        : item.equipment.includes("resistance bands")
          ? "band-resistance"
          : "load-and-repetition";
  item.unilateral = item.pattern==='single-leg' || /(?:one|single)[- ](?:arm|leg)|split[- ]squat|step[- ]up|lunge|side[- ]plank/i.test(
    `${item.id} ${item.name}`,
  );
  item.trackingSupport =
    item.measure === "seconds" ? "duration" : "reps-and-load";
  // Preserve the stored legacy tag; distinguish lat isolation for new plans.
  item.movementPattern = item.id==='straight-arm-cable-pulldown' ? 'lat-isolation' : item.pattern;
}
export const exerciseLibrary = exerciseCatalog;
export const HOME_EQUIPMENT = [
  "barbell/rack/bench",
  "dumbbells",
  "pull-up bar",
  "resistance bands",
    "secure band anchor",
  "bodyweight only",
];
export const EQUIPMENT_BY_ENVIRONMENT = {
  "Commercial gym": [],
  "Home gym": HOME_EQUIPMENT,
  Both: HOME_EQUIPMENT,
};
const FULL_GYM = new Set([
  "barbell",
  "rack",
  "bench",
  "dumbbells",
  "cables",
  "machines",
  "pull-up bar",
  "resistance bands",
    "secure band anchor",
  "bodyweight",
  "bosu",
]);
const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WORKOUT_DAY_NAMES = {
  Mon: ["Mon", "Monday"],
  Tue: ["Tue", "Tuesday"],
  Wed: ["Wed", "Wednesday"],
  Thu: ["Thu", "Thursday"],
  Fri: ["Fri", "Friday"],
  Sat: ["Sat", "Saturday"],
  Sun: ["Sun", "Sunday"],
};
export const uid = (prefix = "id") =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export const TRAINING_GOAL_KEYS = Object.freeze({
  "Build muscle": "build_muscle",
  "Get stronger": "get_stronger",
  "Lose fat": "lose_fat",
  "General fitness": "general_fitness",
  "Athletic performance": "athletic_performance",
});
export const TRAINING_GOAL_LABELS = Object.freeze(
  Object.fromEntries(
    Object.entries(TRAINING_GOAL_KEYS).map(([label, key]) => [key, label]),
  ),
);
export const trainingGoalKey = (value) =>
  TRAINING_GOAL_KEYS[value] || (TRAINING_GOAL_LABELS[value] ? value : null);
export const trainingGoalLabel = (value) =>
  TRAINING_GOAL_LABELS[value] || (TRAINING_GOAL_KEYS[value] ? value : null);
export const profileIsUnder18 = (profile = {}) =>
  profile.ageRange === "Under 18";

export function isoDay(date = new Date()) {
  const value = new Date(date);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

const dayNumber = (value) =>
  Math.floor(new Date(`${value}T12:00:00Z`).getTime() / 86400000);
const roundTo = (value, places = 1) => {
  const scale = 10 ** places;
  return Math.round((Number(value) + Number.EPSILON) * scale) / scale;
};

export function effectiveProgressFocus(state = {}) {
  const planId = state.program?.id;
  const override = planId
    ? trainingGoalKey(state.progressFocusOverrideByPlanId?.[planId])
    : null;
  const provenance = trainingGoalKey(state.program?.goalAtCreation);
  const focus = override || provenance || null;
  return profileIsUnder18(state.profile) && focus === "lose_fat"
    ? null
    : focus;
}

export function bodyWeightToKg(value, units = "kg") {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return units === "lb" ? numeric / 2.2046226218 : numeric;
}

export function bodyWeightFromKg(value, units = "kg") {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return null;
  return roundTo(units === "lb" ? numeric * 2.2046226218 : numeric, 1);
}

export function validateWeightCheckin({ value, units = "kg", localDate } = {}) {
  const weightKg = bodyWeightToKg(value, units);
  if (!Number.isFinite(weightKg) || weightKg < 10 || weightKg > 700)
    return { valid: false, error: "Enter a valid body weight." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(localDate || "")))
    return { valid: false, error: "Choose a valid date." };
  if (dayNumber(localDate) > dayNumber(isoDay()))
    return { valid: false, error: "Choose today or an earlier date." };
  return { valid: true, weightKg: roundTo(weightKg, 4) };
}

export function weightCheckinNeedsConfirmation(
  checkins = [],
  localDate,
  weightKg,
) {
  const target = dayNumber(localDate);
  const recent = checkins
    .filter((entry) => {
      const difference = target - dayNumber(entry.localDate);
      return difference >= 1 && difference <= 3;
    })
    .sort((left, right) => right.localDate.localeCompare(left.localDate))[0];
  return Boolean(
    recent &&
      Math.abs(Number(weightKg) - Number(recent.weightKg)) /
        Number(recent.weightKg) >
        0.05,
  );
}

export function upsertWeightCheckin(checkins = [], entry) {
  const now = new Date().toISOString();
  const existing = checkins.find((item) => item.localDate === entry.localDate);
  const next = {
    id: existing?.id || entry.id || uid("weight"),
    localDate: entry.localDate,
    weightKg: roundTo(entry.weightKg, 4),
    createdAt: existing?.createdAt || entry.createdAt || now,
    updatedAt: now,
  };
  return [...checkins.filter((item) => item.localDate !== entry.localDate), next]
    .sort((left, right) => left.localDate.localeCompare(right.localDate));
}

export function weightTrend(checkins = []) {
  const validEntries = [...checkins]
    .filter(
      (entry) =>
        /^\d{4}-\d{2}-\d{2}$/.test(String(entry?.localDate || "")) &&
        Number.isFinite(Number(entry.weightKg)),
    )
    .sort((left, right) =>
      String(left.updatedAt || left.createdAt || "").localeCompare(
        String(right.updatedAt || right.createdAt || ""),
      ),
    );
  const entries = [...new Map(
    validEntries.map((entry) => [entry.localDate, entry]),
  ).values()].sort((left, right) =>
    left.localDate.localeCompare(right.localDate),
  );
  const weekBuckets = new Map();
  for (const entry of entries) {
    const date = new Date(`${entry.localDate}T12:00:00Z`);
    const weekStartDay =
      dayNumber(entry.localDate) - ((date.getUTCDay() + 6) % 7);
    const weekStart = new Date(weekStartDay * 86400000)
      .toISOString()
      .slice(0, 10);
    const bucket = weekBuckets.get(weekStart) || [];
    bucket.push(entry);
    weekBuckets.set(weekStart, bucket);
  }
  const weeks = [...weekBuckets.entries()].map(([weekStart, weekEntries]) => ({
    weekStart,
    localDate: weekStart,
    weightKg:
      weekEntries.reduce((sum, entry) => sum + Number(entry.weightKg), 0) /
      weekEntries.length,
    samples: weekEntries.length,
    entries: weekEntries,
  }));
  const points = weeks.map(({ localDate, weightKg, samples }) => ({
    localDate,
    weightKg,
    samples,
  }));
  const spanDays = entries.length
    ? dayNumber(entries.at(-1).localDate) - dayNumber(entries[0].localDate)
    : 0;
  const latest = points.at(-1) || null;
  const candidates = latest
    ? points
        .slice(0, -1)
        .map((point) => ({
          point,
          days: dayNumber(latest.localDate) - dayNumber(point.localDate),
        }))
        .filter((item) => item.days >= 7)
    : [];
  const fourWeek = candidates
    .filter((item) => item.days >= 21 && item.days <= 35)
    .sort(
      (left, right) =>
        Math.abs(left.days - 28) - Math.abs(right.days - 28) ||
        right.days - left.days,
    )[0];
  const comparison = fourWeek || candidates[0] || null;
  const ready = Boolean(
    entries.length >= 3 &&
      spanDays >= 7 &&
      weeks.length >= 2 &&
      latest &&
      comparison &&
      comparison.days >= 7,
  );
  const changeKg = ready
    ? latest.weightKg - comparison.point.weightKg
    : null;
  const changeFraction = ready
    ? changeKg / comparison.point.weightKg
    : null;
  const weeklyFraction = ready
    ? changeFraction / (comparison.days / 7)
    : null;
  return {
    entries,
    weeks,
    points,
    ready,
    latest,
    comparison,
    spanDays,
    changeKg,
    stable: Boolean(
      ready &&
        comparison.days >= 28 &&
        Math.abs(changeFraction) < 0.005,
    ),
    rapidDownward: Boolean(
      ready && comparison.days >= 14 && weeklyFraction < -0.01,
    ),
  };
}
export function workoutPlanDate(workout) {
  const explicit = workout?.canonicalPlanDate || workout?.workoutDateKey;
  if (typeof explicit === "string" && /^\d{4}-\d{2}-\d{2}$/.test(explicit))
    return explicit;
  const timestamp =
    workout?.startedAt ?? workout?.completedAt ?? workout?.endedAt ?? null;
  if (timestamp === null || Number.isNaN(new Date(timestamp).getTime())) return null;
  return isoDay(timestamp);
}
export const weekday = (date = new Date()) => dayNames[new Date(date).getDay()];
export function normalizeWorkoutName(name, day) {
  let value = String(name || "").trim();
  const labels = WORKOUT_DAY_NAMES[day] || [];
  for (const label of labels) {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const prefixed = value.match(
      new RegExp(`^${escaped}\\s*[\\u00b7:|\\u2013\\u2014-]+\\s*(.+)$`, "iu"),
    );
    if (prefixed) {
      value = prefixed[1].trim();
      break;
    }
    const suffixed = value.match(
      new RegExp(`^(.+?)\\s*[\\u00b7:|\\u2013\\u2014-]+\\s*${escaped}$`, "iu"),
    );
    if (suffixed) {
      value = suffixed[1].trim();
      break;
    }
    if (new RegExp(`^${escaped}$`, "iu").test(value)) {
      value = "";
      break;
    }
  }
  return value || "Workout";
}
const WORKOUT_IDENTITY_PATTERN =
  "(?:Full\\s+Body|Upper|Lower|Push|Pull|Legs?|Noge|Chest|Prsa|Back|Hrbet|Shoulders?|Ramena|Arms?|Roke)(?:\\s+[ABC123])?";
function descriptorKey(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
function recognizedWorkoutDescriptor(value) {
  const key = descriptorKey(value);
  if (!key) return false;
  if (
    /^(?:strength|hypertrophy|power|functional(?: training)?|heavy|light|volume|technique|moc|hipertrofija|funkcija|funkcional(?:no|ni|na)?|tezko|tezak|tezka|lahko|lahek|lahka|volumen|tehnika)$/u.test(
      key,
    )
  )
    return true;
  if (/^(?:balanced|high|low|moderate|athletic)\s+(?:strength|volume|power|hypertrophy)$/u.test(key))
    return true;
  if (/^athletic strength and conditioning$/u.test(key)) return true;
  return /^(?:chest|back|shoulders?|arms?|quads?|quadriceps|hamstrings?|glutes?|posterior|prsa|hrbet|ramena|roke|kvadricepsi|zadnja loza|zadnjica|gluteusi)(?:\s+(?:focus|focused|emphasis|width|priority|poudarek))$/u.test(
    key,
  );
}
function recognizedWorkoutDescriptorExpression(value) {
  if (recognizedWorkoutDescriptor(value)) return true;
  const nested = String(value || "").match(/^(.*?)\s*\((.+)\)\s*$/u);
  return Boolean(nested && recognizedWorkoutDescriptor(nested[1]));
}
function displayWorkoutDescriptor(value) {
  let text = String(value || "")
    .trim()
    .replace(/^\(|\)$/g, "")
    .replace(/\s+/g, " ");
  if (!text) return "";
  if (/^[\p{Lu}\d\s&/-]+$/u.test(text))
    text = text.toLocaleLowerCase().replace(/^\p{Ll}/u, (letter) =>
      letter.toLocaleUpperCase(),
    );
  text = text.replace(
    /\b(chest|back|shoulders?|arms?|quads?|quadriceps|hamstrings?|glutes?|posterior)[ -]?focused\b/gi,
    (_, area) => `${area[0].toUpperCase()}${area.slice(1).toLowerCase()} focus`,
  );
  return text;
}
export function workoutDisplayParts(value, day) {
  const source = typeof value === "object" && value ? value : null;
  const title = normalizeWorkoutName(source?.name ?? value, day || source?.weekday);
  if (source?.workoutName) {
    return {
      primary: String(source.workoutName).trim() || title,
      detail: String(source.workoutDescriptor || "").trim(),
      context: "",
    };
  }
  let primary = title;
  let detail = "";
  let context = "";
  const parenthetical = title.match(/^(.+?)\s*\(([^()]+)\)\s*$/u);
  if (parenthetical && recognizedWorkoutDescriptor(parenthetical[2])) {
    primary = parenthetical[1];
    detail = parenthetical[2];
  } else {
    const separated = title.match(/^(.+?)\s*(?:[—–·|/:]|\s-\s)\s*(.+)$/u);
    if (separated && recognizedWorkoutDescriptorExpression(separated[2])) {
      primary = separated[1];
      detail = separated[2];
    } else {
      const prefixed = title.match(
        new RegExp(`^(.+?[- ]focused)\\s+(${WORKOUT_IDENTITY_PATTERN})$`, "iu"),
      );
      if (prefixed && recognizedWorkoutDescriptor(prefixed[1])) {
        primary = prefixed[2];
        detail = prefixed[1];
      } else {
        const suffixed = title.match(
          new RegExp(`^(${WORKOUT_IDENTITY_PATTERN})\\s+(.+)$`, "iu"),
        );
        if (suffixed && recognizedWorkoutDescriptor(suffixed[2])) {
          primary = suffixed[1];
          detail = suffixed[2];
        }
      }
    }
  }
  const nestedContext = detail.match(/^(.*?)\s*\((.+)\)\s*$/u);
  if (nestedContext && recognizedWorkoutDescriptor(nestedContext[1])) {
    detail = nestedContext[1];
    context = nestedContext[2];
  }
  return {
    primary: primary.trim(),
    detail: displayWorkoutDescriptor(detail),
    context: context.trim(),
  };
}
export const displayDate = (date = new Date()) =>
  new Intl.DateTimeFormat("en", {
    weekday: "long",
    month: "short",
    day: "numeric",
  }).format(new Date(date));
export const formatDuration = (seconds) => {
  const safe = Number.isFinite(Number(seconds)) ? Math.max(0, Number(seconds)) : 0;
  return `${Math.floor(safe / 60)}:${String(Math.floor(safe % 60)).padStart(2, "0")}`;
};
export const pluralize = (count, singular, plural = `${singular}s`) =>
  `${count} ${Number(count) === 1 ? singular : plural}`;
export const exerciseMeasure = (exercise) =>
  exerciseCatalog[exercise?.exerciseId]?.measure || exercise?.measure || "reps";
export function exerciseLoadRequirement(exercise) {
  const snapshot =
    typeof exercise === "string" ? { exerciseId: exercise } : exercise || {};
  const id = snapshot.exerciseId || snapshot.id;
  const catalogItem = id ? exerciseCatalog[id] : null;
  const explicitCatalogRequirement = EXPLICIT_LOAD_REQUIREMENTS[id];
  if (explicitCatalogRequirement) return explicitCatalogRequirement;

  // Catalog metadata is the canonical contract. A program or active-workout
  // snapshot may have been stored by an older release with the wrong value;
  // never let that stale snapshot override a known exercise definition.
  if (
    catalogItem !== snapshot &&
    LOAD_REQUIREMENTS.has(catalogItem?.loadRequirement)
  )
    return catalogItem.loadRequirement;

  const explicit = snapshot.loadRequirement;
  if (LOAD_REQUIREMENTS.has(explicit)) return explicit;

  const source = catalogItem || snapshot;
  const equipment = (source.equipment || snapshot.equipment || []).map((value) =>
    String(value).toLowerCase(),
  );
  if (
    source.isStretch ||
    ["mobility", "balance"].includes(source.pattern) ||
    ["duration", "distance_duration"].includes(source.exerciseType) ||
    (source.kind === "power" && source.bodyweight) ||
    (equipment.length > 0 &&
      equipment.every((value) => LOAD_FREE_EQUIPMENT.has(value)))
  )
    return "none";
  // A support station does not automatically make load mandatory. Exercises
  // explicitly modeled as bodyweight reps (for example a reverse hyper or
  // captain's-chair raise) remain completable at zero added load.
  if (
    source.bodyweight ||
    source.exerciseType === "bodyweight_reps" ||
    source.exerciseType === "assisted_bodyweight" ||
    equipment.includes("bodyweight") ||
    equipment.includes("pull-up bar")
  )
    return "optional";
  if (equipment.some((value) => LOAD_BEARING_EQUIPMENT.has(value)))
    return "required";
  return "required";
}
export function workingSetCanComplete(exercise, set) {
  const requirement = exerciseLoadRequirement(exercise);
  return advancedSetCanComplete(exercise, set, requirement);
}
export const exerciseValueLabel = (exercise, value) =>
  exerciseMeasure(exercise) === "seconds" ? `${value} sec` : String(value);
export const repRangeLabel = (minimum, maximum) =>
  Number(minimum) === Number(maximum)
    ? String(minimum)
    : `${minimum}–${maximum}`;
// This is exercise prescription provenance, independent of session origin.
// Both kinds are session-owned additions and retain separate instance IDs.
export const isSessionAddedExercise = exercise => ['freestyle','saved-template'].includes(exercise?.prescriptionSource);
export const targetLabel = (exercise, showRir = true) => {
  if (exercise.prescriptionSource === 'freestyle') return pluralize(exercise.sets.length, 'set');
  if(exercise.partialPrescription?.roundCount!=null)return `${exercise.partialPrescription.roundCount} rounds · Recording structure needs review`;
  if(exercise.partialPrescription?.repFloor!=null)return `${exercise.sets.length} sets · At least ${exercise.partialPrescription.repFloor} reps · Upper target needs review`;
  if(exercise.partialPrescription?.repCeiling!=null)return `${exercise.sets.length} sets · At most ${exercise.partialPrescription.repCeiling} reps · Lower target needs review`;
  if (hasUnspecifiedRepTarget(exercise)) return `${exercise.importRole?`${exercise.importRole} · `:''}${pluralize(exercise.sets.filter(set=>set.planned!==false&&!set.added).length,loggingUnit(exercise))} · ${exerciseMeasure(exercise)==='seconds'?'Duration needs review':'Reps not specified'}${showRir&&Number.isFinite(exercise.targetRir)?` · ${exercise.targetRir} RIR`:''}`;
  const timed = exerciseMeasure(exercise) === "seconds";
  const minimum = exercise.repMin ?? exercise.repRange?.[0];
  const maximum = exercise.repMax ?? exercise.repRange?.[1];
  return `${exercise.importRole?`${exercise.importRole} · `:''}${exercise.sets.filter((set) => set.planned !== false && !set.added).length}${loggingUnit(exercise)==='round'?' rounds ·':' ×'} ${exercise.failureTarget ? openRepTargetLabel(exercise) : repRangeLabel(minimum, maximum)}${timed ? " sec" : loggingUnit(exercise)==='round'&&!exercise.failureTarget?' reps':''}${!timed && showRir && Number.isFinite(exercise.targetRir) ? ` · ${exercise.targetRir} RIR` : ""}`;
};
function normalizeTimedExercises(exercises, force = false) {
  for (const exercise of exercises || []) {
    if (['freestyle','saved-template'].includes(exercise.prescriptionSource)) continue;
    const item = exerciseCatalog[exercise.exerciseId];
    if (item?.measure !== "seconds") continue;
    const [minimum, maximum] = item.durationRange;
    const legacyRepPrescription = Number(exercise.repMax) <= 20;
    if (!force && !legacyRepPrescription) continue;
    exercise.repMin = minimum;
    exercise.repMax = maximum;
    exercise.targetRir = null;
    for (const set of exercise.sets || [])
      if (force || (!set.completed && Number(set.reps) <= 20))
        set.reps = minimum;
  }
  return exercises;
}
const KG_PER_LB = 0.45359237;
export const weightUnit = (units) => (units === "lb" ? "lb" : "kg");
export function displayWeight(kg, units = "kg") {
  if (kg === null || kg === undefined || kg === "") return "";
  return Number((units === "lb" ? kg / KG_PER_LB : kg).toFixed(2));
}
// e1RM is an estimate, not a load prescription. Round only its presentation,
// after unit conversion; keep ordinary loads and PR calculations untouched.
export function displayEstimatedOneRepMax(kg, units = "kg") {
  if (kg === null || kg === undefined || kg === "" || !Number.isFinite(Number(kg))) return "";
  return Math.round(units === "lb" ? Number(kg) / KG_PER_LB : Number(kg));
}
export function estimatedOneRepMaxChangeLabel(deltaKg, units = "kg") {
  if (deltaKg === null || deltaKg === undefined || deltaKg === "" || !Number.isFinite(Number(deltaKg))) return "";
  const delta = units === "lb" ? Number(deltaKg) / KG_PER_LB : Number(deltaKg);
  if (delta === 0) return "Unchanged";
  // Remove subtraction noise at whole-unit boundaries, not real small changes.
  const magnitude = Number(Math.abs(delta).toPrecision(12));
  const unit = weightUnit(units);
  return magnitude < 1
    ? `${delta > 0 ? "Increase" : "Decrease"} <1 ${unit}`
    : `Change ${delta > 0 ? "+" : "−"}${Math.round(magnitude)} ${unit}`;
}
export function storedWeight(value, units = "kg") {
  if (value === "" || value === null || value === undefined) return null;
  const kilograms = units === "lb" ? Number(value) * KG_PER_LB : Number(value);
  return Number(kilograms.toFixed(2));
}
export function weekDate(day, date = new Date()) {
  const result = calendarDate(date);
  result.setHours(12, 0, 0, 0);
  const mondayOffset = (result.getDay() + 6) % 7;
  result.setDate(result.getDate() - mondayOffset + WEEKDAYS.indexOf(day));
  return result;
}

export const PHYSIQUE_PRIORITY_OPTIONS = {
  upper_chest: {
    label: "Upper chest",
    trainingPriority: "Chest",
    patterns: ["incline-push"],
  },
  chest: {
    label: "Chest",
    trainingPriority: "Chest",
    patterns: ["horizontal-push", "incline-push"],
  },
  lateral_delts: {
    label: "Lateral delts",
    trainingPriority: "Shoulders",
    patterns: ["shoulder-isolation"],
  },
  rear_delts: {
    label: "Rear delts",
    trainingPriority: "Shoulders",
    patterns: ["rear-delt"],
  },
  back_width: {
    label: "Back width",
    trainingPriority: "Back",
    patterns: ["vertical-pull"],
  },
  back_thickness: {
    label: "Back thickness",
    trainingPriority: "Back",
    patterns: ["horizontal-pull"],
  },
  biceps: {
    label: "Biceps",
    trainingPriority: "Arms",
    patterns: ["elbow-flexion"],
  },
  triceps: {
    label: "Triceps",
    trainingPriority: "Arms",
    patterns: ["elbow-extension"],
  },
  quads: {
    label: "Quads",
    trainingPriority: "Quads",
    patterns: ["squat", "single-leg"],
  },
  hamstrings: {
    label: "Hamstrings",
    trainingPriority: "Hamstrings / glutes",
    patterns: ["hinge", "knee-flexion"],
  },
  glutes: {
    label: "Glutes",
    trainingPriority: "Hamstrings / glutes",
    patterns: ["hip-extension", "single-leg"],
  },
  calves: { label: "Calves", trainingPriority: "Calves", patterns: ["calf"] },
};
export function confirmedPhysiquePriorities(profile) {
  return (profile?.prioritySources?.physiqueConfirmed || []).filter(
    (item) => PHYSIQUE_PRIORITY_OPTIONS[item.priorityId],
  );
}
export function combinedTrainingPriorities(manual = [], confirmed = []) {
  const explicit = (manual || []).filter(
    (value) => value && value !== "Balanced",
  );
  const derived = (confirmed || [])
    .map((item) => PHYSIQUE_PRIORITY_OPTIONS[item.priorityId]?.trainingPriority)
    .filter(Boolean);
  const combined = [...new Set([...explicit, ...derived])];
  return combined.length ? combined : ["Balanced"];
}
export function defaultProfile() {
  return {
    id: uid("profile"),
    name: "",
    ageRange: null,
    sex: null,
    goal: null,
    experience: null,
    daysPerWeek: null,
    availableDays: [],
    sessionMinutes: null,
    environment: null,
    trainingEnvironmentChoice: null,
    primaryTrainingEnvironment: null,
    equipment: [],
    priorities: ["Balanced"],
    prioritySources: {
      manual: ["Balanced"],
      physiqueSuggested: [],
      physiqueConfirmed: [],
    },
    avoid: "",
    trainingSafetyConfirmedHash: null,
    trainingPreferences: "",
    exercisePreference: "No preference",
    effortStyle: "Balanced workload · usually 3 sets · 1–2 RIR",
    followUpAnswers: [],
    units: "kg",
    rirEnabled: false,
    exerciseLoggingPreferences: {},
    showProgressionTips: true,
    recommendedWarmupsEnabled: true,
    rampUpSetsEnabled: true,
    showExerciseImages: true,
    appearancePreference: "system",
    stylePreference: "standard",
    themePreference: "system",
    restTimerEnabled: true,
    restTimerAutoStart: true,
    restTimerSeconds: null,
    restTimerNotificationsEnabled: false,
    onboardingComplete: false,
    preferredTrainingStyle: null,
    noPlanReceipt: null,
    increments: { barbell: 2.5, dumbbells: 2, machines: 5, cables: 2.5 },
    restDefaults: { compound: 120, isolation: 60 },
  };
}
export function blankState() {
  return {
    schemaVersion: 3,
    profile: defaultProfile(),
    program: null,
    planVersions: [],
    completedTrainingBlocks: [],
    activeWorkout: null,
    activeOptionalSession: null,
    todayAdaptation: null,
    gymProfiles: [],
    defaultGymProfileId: null,
    substitutionPreferences: [],
    customExercises: [],
    savedWorkoutTemplates: [],
    exerciseAliases: [],
    weekScheduleOverrides: {},
    flexibleWeek: null,
    workoutOccurrenceOverrides: {},
    dismissedMissedReminderKey: null,
    dismissedCombinedWorkoutNoticeKey: null,
    dismissedTemporarySchedule: null,
    optionalSessions: [],
    workouts: [],
    workoutCorrections: [],
    programChangeHistory: [],
    conversations: [],
    activeCoachConversationId: null,
    progressFocusOverrideByPlanId: {},
    weightTrackingEnabled: false,
    weightCheckins: [],
    dataSafety: { lastBackupCreatedAt: null },
    selectedDay: null,
    selectedDate: null,
    ai: { available: null, provider: null },
  };
}
function normalizeActiveOptionalSession(session) {
  if (!session || !(["Cardio", "Mobility"].includes(session.kind) || isConditioning(session))) return null;
  if (isConditioning(session)) {
    try { conditioningConfiguration({ ...session, durationSeconds: session.duration * 60 }); } catch { return null; }
  }
  const startedAt = Number(session.startedAt);
  if (!Number.isFinite(startedAt)) return null;
  const paused = session.status === "paused";
  return {
    ...session,
    status: paused ? "paused" : "active",
    startedAt,
    runningSince: paused
      ? null
      : Number.isFinite(Number(session.runningSince))
        ? Number(session.runningSince)
        : startedAt,
    accumulatedSeconds: Math.max(
      0,
      Number(session.accumulatedSeconds) || 0,
    ),
  };
}
function migrateOptionalSessionLifecycle(stored) {
  stored.optionalSessions = Array.isArray(stored.optionalSessions)
    ? stored.optionalSessions
    : [];
  let active = normalizeActiveOptionalSession(stored.activeOptionalSession);
  const legacyIndex = stored.optionalSessions.findLastIndex((session) =>
    ["started", "active", "paused"].includes(session?.status),
  );
  if (!active && legacyIndex >= 0) {
    active = normalizeActiveOptionalSession(stored.optionalSessions[legacyIndex]);
    stored.optionalSessions.splice(legacyIndex, 1);
  }
  if (active && stored.activeWorkout) {
    stored.optionalSessions.push({
      ...active,
      status: "cancelled",
      cancelledAt: Date.now(),
      cancellationReason: "conflicting-active-workout",
    });
    active = null;
  }
  stored.activeOptionalSession = active;
  return stored;
}
function blockedExerciseReplacementId(exerciseId, profile) {
  return (
    (BLOCKED_EXERCISE_REPLACEMENTS[exerciseId] || []).find((id) =>
      isExerciseAllowed(exerciseCatalog[id], profile),
    ) || null
  );
}
function migrateBlockedExercise(exercise, profile) {
  if (!BLOCKED_EXERCISE_REPLACEMENTS[exercise?.exerciseId]) return exercise;
  const replacementId = blockedExerciseReplacementId(
    exercise.exerciseId,
    profile,
  );
  if (!replacementId) return null;
  const replacement = exerciseCatalog[replacementId];
  const {
    importedName,
    originalImportedName,
    importedExercise,
    matchStatus,
    ...stored
  } = exercise;
  return {
    ...stored,
    exerciseId: replacementId,
    exerciseSource: "catalog",
    defaultIncrement: replacement.increment,
    restSeconds: replacement.restSeconds,
  };
}
function migrateBlockedExercises(stored) {
  const profile = stored.profile || defaultProfile();
  const migrateWorkout = (workout) => {
    if (!Array.isArray(workout?.exercises)) return;
    const seen = new Set();
    workout.exercises = workout.exercises
      .map((exercise) => migrateBlockedExercise(exercise, profile))
      .filter((exercise) => {
        // Imported role/additional-set blocks intentionally repeat a catalog
        // exercise. Their distinct instance identity is executable source work.
        const key=(workout.source==='freestyle'||exercise?.hybridSource||isSessionAddedExercise(exercise))&&exercise?.id?`${exercise.exerciseId}:${exercise.id}`:exercise?.exerciseId;
        if (!exercise || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    if (Number.isFinite(Number(workout.estimatedMinutes)))
      workout.estimatedMinutes = estimateWorkoutMinutes(workout, profile, stored.program);
  };
  stored.program?.days?.forEach(migrateWorkout);
  migrateWorkout(stored.activeWorkout);
  for (const session of stored.optionalSessions || [])
    migrateWorkout(session?.workout);
  if (stored.todayAdaptation?.exerciseIds)
    stored.todayAdaptation.exerciseIds = [
      ...new Set(
        stored.todayAdaptation.exerciseIds
          .map((id) =>
            BLOCKED_EXERCISE_REPLACEMENTS[id]
              ? blockedExerciseReplacementId(id, profile)
              : id,
          )
          .filter(Boolean),
      ),
    ];
  if (stored.todayAdaptation?.setTargets)
    stored.todayAdaptation.setTargets = stored.todayAdaptation.setTargets
      .map((item) => ({
        ...item,
        exerciseId: BLOCKED_EXERCISE_REPLACEMENTS[item.exerciseId]
          ? blockedExerciseReplacementId(item.exerciseId, profile)
          : item.exerciseId,
      }))
      .filter((item) => item.exerciseId);
  return stored;
}
function migrateMissingExerciseRest(stored) {
  const migrateWorkout = (workout) => {
    for (const exercise of workout?.exercises || []) {
      // New source-backed imports distinguish absent rest from a catalog default.
      if(exercise.hybridSource||hasUnspecifiedRepTarget(exercise)||loggingUnit(exercise)==='round')continue;
      if (exercise.restSeconds !== null && exercise.restSeconds !== undefined)
        continue;
      const sourceName =
        exercise.importedName ||
        exercise.originalImportedName ||
        exercise.importedExercise?.name;
      const matchedId = sourceName
        ? matchImportedExerciseName(sourceName).exerciseId
        : null;
      exercise.restSeconds =
        exerciseCatalog[exercise.exerciseId]?.restSeconds ||
        exerciseCatalog[matchedId]?.restSeconds ||
        90;
    }
  };
  stored.program?.days?.forEach(migrateWorkout);
  migrateWorkout(stored.activeWorkout);
  for (const session of stored.optionalSessions || [])
    migrateWorkout(session?.workout);
  return stored;
}
function migrateExerciseLoadContracts(stored) {
  const migrateWorkout = (workout, { clearNoLoad = false } = {}) => {
    for (const exercise of workout?.exercises || []) {
      const requirement = exerciseLoadRequirement(exercise);
      exercise.loadRequirement = requirement;
      if (requirement === "none" && clearNoLoad) {
        for (const set of exercise.sets || []) {
          set.weight = null;
          set.weightProvenance = null;
        }
        continue;
      }
      if (requirement !== "optional") continue;
      for (const set of exercise.sets || []) {
        if (Number(set.weight) !== 0) continue;
        set.weight = null;
        set.weightProvenance = null;
      }
    }
  };
  stored.program?.days?.forEach((day) => migrateWorkout(day, { clearNoLoad: true }));
  migrateWorkout(stored.activeWorkout, { clearNoLoad: true });
  for (const session of stored.optionalSessions || [])
    migrateWorkout(session?.workout);
  for (const workout of stored.workouts || []) migrateWorkout(workout);
  return stored;
}
function migrateWorkoutPlanDates(stored) {
  const migrate = (workout) => {
    if (!workout || typeof workout !== "object") return;
    const canonicalPlanDate = workoutPlanDate(workout);
    if (!canonicalPlanDate) return;
    workout.canonicalPlanDate ||= canonicalPlanDate;
    workout.workoutDateKey = workoutPerformedDate(workout) || workout.workoutDateKey || canonicalPlanDate;
    if (!workout.sourcePlanSlotId && workout.programDayId)
      workout.sourcePlanSlotId = `${workout.programDayId}:${canonicalPlanDate}`;
  };
  migrate(stored.activeWorkout);
  for (const workout of stored.workouts || []) migrate(workout);
  for (const session of stored.optionalSessions || []) migrate(session?.workout);
  return stored;
}
export function deserializeState(input, { strict = false } = {}) {
  try {
    const stored = typeof input === "string" ? JSON.parse(input) : structuredClone(input);
    const protectedCounts = strict && stored ? Object.fromEntries(['customExercises','exerciseAliases','gymProfiles','conversations','workouts','weightCheckins'].map(key => [key,Array.isArray(stored[key])?stored[key].length:0])) : null;
    const activeLoggedSetIds = strict ? (stored?.activeWorkout?.exercises || []).flatMap(e=>(Array.isArray(e?.sets)?e.sets:[]).filter(s=>s?.completed).map(s=>s.id)) : [];
    if (!stored || ![2, 3].includes(stored.schemaVersion)) {
      if (strict) throw new Error('Saved ROOK schema could not be safely loaded.');
      return blankState();
    }
    if (strict) {
      assertStateShape(stored);
      if (!stored.profile || typeof stored.profile !== 'object' || Array.isArray(stored.profile)) throw new Error('Saved profile could not be safely loaded.');
      for (const key of ['workouts','planVersions','customExercises','workoutCorrections','optionalSessions']) {
        if (stored[key] != null && !Array.isArray(stored[key])) throw new Error(`Saved ${key} could not be safely loaded.`);
      }
      for (const workout of [stored.program, stored.activeWorkout, ...(stored.workouts || [])].filter(Boolean)) {
        const days = workout === stored.program ? workout.days : [workout];
        if (!Array.isArray(days)) throw new Error('Saved workout structure could not be safely loaded.');
        for (const day of days) {
          if (!day || !Array.isArray(day.exercises) || day.exercises.some(e=>!e || !Array.isArray(e.sets))) throw new Error('Saved exercise data could not be safely loaded.');
        }
      }
    }
    validateCombinedState(stored);
    assertTemporaryPlanState(stored);
    assertWorkoutTemplates(stored.savedWorkoutTemplates);
    stored.schemaVersion = 3;
    const flexibleFingerprint=stored.program?.days?.length?flexibleFingerprintBeforeHydration(stored):null;
    migrateBlockedExercises(stored);
    migrateMissingExerciseRest(stored);
    migrateExerciseLoadContracts(stored);
    migrateWorkoutPlanDates(stored);
    migrateOptionalSessionLifecycle(stored);
    const base = blankState();
    stored.program?.days?.forEach((day) =>
      normalizeTimedExercises(day.exercises),
    );
    normalizeTimedExercises(stored.activeWorkout?.exercises);
    const repairedProgram = repairProgramSchedule(stored.program);
    repairedProgram?.days?.forEach((day) => {
      if (!day.nameEdited)
        day.name = normalizeWorkoutName(day.name, day.weekday);
      const titleParts = workoutDisplayParts(day, day.weekday);
      if (!day.workoutName && titleParts.detail) {
        day.workoutName = titleParts.primary;
        day.workoutDescriptor = titleParts.detail;
      }
      if (
        repairedProgram.source === "ai-import" &&
        !day.originalImportedWorkoutName
      )
        day.originalImportedWorkoutName = day.name;
    });
    const checked = validateProgram(repairedProgram, null, {
      preserveSchedule: Boolean(repairedProgram?.userEdited),
    });
    const program = checked.valid ? repairedProgram : null;
    if (strict && ((stored.program && !program) || (stored.profile?.onboardingComplete && !program && !intentionalNoPlan(stored)))) throw new Error('Saved plan could not be safely loaded.');
    if (program && program.goalAtCreation === undefined) {
      const userAuthored = ["ai-import", "manual"].includes(program.source);
      program.goalAtCreation = userAuthored
        ? null
        : trainingGoalKey(program.goal || stored.profile?.goal);
    }
    const legacyPrioritySources = stored.profile?.prioritySources || {
      manual: Array.isArray(stored.profile?.priorities)
        ? stored.profile.priorities
        : [],
      physiqueSuggested: [],
      physiqueConfirmed: [],
    };
    const legacyThemePreference = ["system", "light", "dark", "premium"].includes(
      stored.profile?.themePreference,
    )
      ? stored.profile.themePreference
      : "light";
    let appearancePreference = ["system", "light", "dark"].includes(
      stored.profile?.appearancePreference,
    )
      ? stored.profile.appearancePreference
      : legacyThemePreference === "premium"
        ? "system"
        : legacyThemePreference;
    let stylePreference = ["standard", "premium"].includes(
      stored.profile?.stylePreference,
    )
      ? stored.profile.stylePreference
      : legacyThemePreference === "premium"
        ? "premium"
        : "standard";
    const expectedLegacyTheme =
      stylePreference === "premium" ? "premium" : appearancePreference;
    if (
      ["system", "light", "dark", "premium"].includes(
        stored.profile?.themePreference,
      ) &&
      stored.profile.themePreference !== expectedLegacyTheme
    ) {
      // A still-open legacy client can update only themePreference. Preserve
      // that write and immediately bring the new axes back into sync.
      appearancePreference =
        stored.profile.themePreference === "premium"
          ? "system"
          : stored.profile.themePreference;
      stylePreference =
        stored.profile.themePreference === "premium" ? "premium" : "standard";
    }
    const normalizedPrioritySources = {
      ...base.profile.prioritySources,
      ...legacyPrioritySources,
      manual: normalizeManualPrioritySelection(legacyPrioritySources.manual),
    };
    const profile = {
      ...base.profile,
      ...(stored.profile || {}),
      priorities: combinedTrainingPriorities(
        normalizedPrioritySources.manual,
        normalizedPrioritySources.physiqueConfirmed,
      ),
      appearancePreference,
      stylePreference,
      // Keep the old value as a one-release compatibility alias for older
      // tabs and integrations that have not adopted the two-axis model yet.
      themePreference:
        stylePreference === "premium" ? "premium" : appearancePreference,
      prioritySources: normalizedPrioritySources,
      exerciseLoggingPreferences: normalizeExerciseLoggingPreferences(stored.profile?.exerciseLoggingPreferences),
      increments: {
        ...base.profile.increments,
        ...(stored.profile?.increments || {}),
      },
      restDefaults: {
        ...base.profile.restDefaults,
        ...(stored.profile?.restDefaults || {}),
      },
      onboardingComplete: Boolean(stored.profile?.onboardingComplete && (program || intentionalNoPlan(stored)) || !program && intentionalNoPlan(stored)),
    };
    stored.profile = profile;
    normalizeGymProfilesState(stored);
    normalizeSubstitutionPreferencesState(stored);
    normalizeCustomExercisesState(stored);
    normalizeAdvancedLoggingState(stored);
    const conversations = Array.isArray(stored.conversations)
      ? stored.conversations
      : [];
    let todayAdaptation = stored.todayAdaptation || null;
    if (todayAdaptation && !isCombinedAdjustment(todayAdaptation) && !stored.activeWorkout) {
      const legacy = [...conversations].reverse().find((entry) => {
        const named = String(entry.user || "").match(
          /\badapt\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i,
        )?.[1];
        return (
          named &&
          entry.reply?.action?.type === "adapt-today" &&
          entry.actionResult?.status === "applied" &&
          entry.reply.action.targetDate === todayAdaptation.date &&
          weekdayTokens[named.toLowerCase()] !== weekday(todayAdaptation.date)
        );
      });
      if (legacy) {
        todayAdaptation = null;
        legacy.actionResult = {
          ...legacy.actionResult,
          status: "reverted",
          revertedAt: Date.now(),
          reason: "target-date-mismatch",
        };
        legacy.reply = {
          ...legacy.reply,
          text: "That earlier adaptation targeted today by mistake, so it was automatically reverted. Your original workout remains unchanged.",
          action: null,
        };
      }
    }
    const activeCoachConversationId = Object.hasOwn(
      stored,
      "activeCoachConversationId",
    )
      ? stored.activeCoachConversationId
      : conversations.at(-1)?.conversationId ||
        (conversations.length ? "legacy" : null);
    if (
      stored.activeWorkout?.warmup &&
      stored.activeWorkout.warmup.generatorVersion !== 3
    )
      refreshWorkoutWarmup(stored.activeWorkout, profile, program);
    stored.program = program;
    if (Array.isArray(stored.planVersions))
      stored.planVersions = stored.planVersions.filter((version) => {
        const repaired = repairProgramSchedule(version?.program);
        const checkedVersion = validateProgram(repaired, null, {
          preserveSchedule: Boolean(repaired?.userEdited),
        });
        if (!checkedVersion.valid) {
          if (strict) throw new Error('Saved plan history could not be safely loaded.');
          return false;
        }
        repaired.trainingBlock = normalizeTrainingBlock(repaired);
        version.program = repaired;
        return true;
      });
    normalizeTrainingBlocksState(stored);
    normalizePlanHistoryState(stored);
    const hydrated = {
      ...base,
      ...stored,
      dismissedMissedReminderKey: typeof stored.dismissedMissedReminderKey === 'string' ? stored.dismissedMissedReminderKey : null,
      dismissedCombinedWorkoutNoticeKey: typeof stored.dismissedCombinedWorkoutNoticeKey === 'string' ? stored.dismissedCombinedWorkoutNoticeKey : null,
      dismissedTemporarySchedule: normalizeTemporaryScheduleDismissal(stored.dismissedTemporarySchedule),
      profile,
      program,
      planVersions: stored.planVersions,
      completedTrainingBlocks: stored.completedTrainingBlocks,
      activeWorkout: Array.isArray(stored.activeWorkout?.exercises)
        ? {
            ...stored.activeWorkout,
            workoutDateKey:
              stored.activeWorkout.workoutDateKey ||
              isoDay(stored.activeWorkout.startedAt || new Date()),
            handledSupersetRestRounds: Array.isArray(
              stored.activeWorkout.handledSupersetRestRounds,
            )
              ? stored.activeWorkout.handledSupersetRestRounds
              : [],
          }
        : null,
      activeOptionalSession: normalizeActiveOptionalSession(
        stored.activeOptionalSession,
      ),
      todayAdaptation,
      workouts: Array.isArray(stored.workouts) ? stored.workouts : [],
      workoutCorrections: Array.isArray(stored.workoutCorrections)
        ? stored.workoutCorrections
        : [],
      programChangeHistory: Array.isArray(stored.programChangeHistory)
        ? stored.programChangeHistory
        : [],
      progressFocusOverrideByPlanId:
        stored.progressFocusOverrideByPlanId &&
        typeof stored.progressFocusOverrideByPlanId === "object"
          ? stored.progressFocusOverrideByPlanId
          : {},
      weightTrackingEnabled: Boolean(stored.weightTrackingEnabled),
      weightCheckins: Array.isArray(stored.weightCheckins)
        ? stored.weightCheckins
            .filter(
              (entry) =>
                entry &&
                /^\d{4}-\d{2}-\d{2}$/.test(entry.localDate) &&
                Number.isFinite(Number(entry.weightKg)) &&
                Number(entry.weightKg) >= 10 &&
                Number(entry.weightKg) <= 700,
            )
            .map((entry) => ({ ...entry, weightKg: Number(entry.weightKg) }))
        : [],
      ...normalizeCoachConversations({conversations, activeCoachConversationId, coachConversationMeta: stored.coachConversationMeta}),
    };
    if (strict) {
      for (const [key,count] of Object.entries(protectedCounts)) if ((hydrated[key]?.length || 0) < count) throw new Error('Saved records could not be safely loaded without dropping data.');
      const retained = (hydrated.activeWorkout?.exercises || []).flatMap(e=>e.sets.filter(s=>s.completed).map(s=>s.id));
      if (activeLoggedSetIds.length > retained.length || activeLoggedSetIds.some(id=>!retained.includes(id))) throw new Error('Logged sets could not be safely loaded without dropping data.');
    }
    migrateFlexibleWeekFingerprints(hydrated,flexibleFingerprint);
    return hydrated;
  } catch (error) {
    if (strict) throw error;
    return blankState();
  }
}
export function readStartupState(storage) {
  try {
    return readLocalState(storage ?? globalThis.localStorage, hydrateStoredState);
  } catch (error) {
    return { status: 'error', error };
  }
}
export function loadState() {
  const result = readStartupState();
  if (result.status === 'error') throw result.error;
  return result.status === 'empty' ? blankState() : result.state;
}
export const stateForPersistence = (state) => {
  let persistedState = state;
  if (state?.profile) {
    const currentLegacy = state.profile.themePreference;
    const expectedLegacy =
      state.profile.stylePreference === "premium"
        ? "premium"
        : ["system", "light", "dark"].includes(
              state.profile.appearancePreference,
            )
          ? state.profile.appearancePreference
          : currentLegacy;
    // An older open tab may still write only themePreference. Detect that
    // deliberate legacy-axis change and migrate it forward before persisting.
    if (
      ["system", "light", "dark", "premium"].includes(currentLegacy) &&
      currentLegacy !== expectedLegacy
    ) {
      persistedState = {
        ...state,
        profile: {
          ...state.profile,
          appearancePreference:
            currentLegacy === "premium" ? "system" : currentLegacy,
          stylePreference:
            currentLegacy === "premium" ? "premium" : "standard",
        },
      };
    }
    persistedState = {
      ...persistedState,
      profile: {
        ...persistedState.profile,
        themePreference:
          persistedState.profile.stylePreference === "premium"
        ? "premium"
            : persistedState.profile.appearancePreference,
      },
    };
  }
  return persistedState;
};
export const serializeState = (state) => JSON.stringify(stateForPersistence(state));
export const saveState = (state, options = {}) => {
  try {
    const storage = options.storage ?? globalThis.localStorage;
    const input = indexedHistoryAvailable(storage) ? stateForPersistence(state) : serializeState(state);
    if (!state?.profile?.onboardingComplete && !state?.program && !state?.activeWorkout && !state?.workouts?.length) {
      const defaults = blankState();
      defaults.profile.id = state?.profile?.id;
      if ((typeof input === 'string' ? input : JSON.stringify(input)) === serializeState(defaults) &&
          !['first-run:user-confirmed','profile-switch:user-confirmed'].includes(options.reason)) return false;
    }
    return persistLocalState(input, { ...options, storage, hydrate: hydrateStoredState });
  } catch {
    return false;
  }
};

export const hydrateStoredState = input => deserializeState(input, { strict: true });
export const saveSerializedState = (raw, options = {}) => persistLocalState(raw, { ...options, hydrate: hydrateStoredState });

export const weekKey = (date = new Date()) => isoDay(weekDate("Mon", date));
export function calendarDate(value) {
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value))
    return new Date(`${value}T12:00:00`);
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}
export function firstScheduledDate(program, fromDate = new Date()) {
  const scheduledDays = new Set(
    (program?.days || []).map((day) => day.weekday),
  );
  if (!scheduledDays.size) return null;
  const cursor = calendarDate(fromDate);
  cursor.setHours(12, 0, 0, 0);
  for (let offset = 0; offset < 8; offset += 1) {
    if (scheduledDays.has(weekday(cursor))) return isoDay(cursor);
    cursor.setDate(cursor.getDate() + 1);
  }
  return null;
}
function validRotationStartDate(program) {
  const value = String(program?.rotationStartDate || "");
  return /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    isoDay(new Date(`${value}T12:00:00`)) === value ? value : null;
}
// One full calendar week advances the rotation by exactly one full sequence.
// Both the calendar and Edit plan need the same weekday → workout mapping.
export function weeklyWorkoutSlots(program) {
  const startDate = validRotationStartDate(program);
  if (!startDate || program.weekdaysPinned) return program.days;
  const sequence = [...(program?.days || [])].sort(
    (a, b) => WEEKDAYS.indexOf(a.weekday) - WEEKDAYS.indexOf(b.weekday),
  );
  const start = WEEKDAYS.indexOf(weekday(calendarDate(startDate)));
  const offset = sequence.findIndex(day => WEEKDAYS.indexOf(day.weekday) >= start);
  if (offset <= 0) return program.days;
  return sequence.map((slot, index) => ({
    ...sequence[(index - offset + sequence.length) % sequence.length],
    weekday: slot.weekday,
  }));
}
export function currentWeekSchedule(state, date = new Date(), {includeDuration = true} = {}) {
  return state.flexibleWeek || combinedAdjustment(state) || state.workouts?.some(w=>w.combinedSourcesResolved)
    ? effectiveWeekSchedule(state, date, {includeDuration}) : baseWeekSchedule(state, date, {includeDuration});
}
export function baseWeekSchedule(state, date = new Date(), {includeDuration = true} = {}) {
  if (!state?.program) return [];
  if(state.program.trainingBlock?.completed&&Object.values(state.program.trainingBlock.deloadChoices||{}).some(choice=>choice.mode==='rest'))return [];
  const key = weekKey(date);
  const rotationStart = validRotationStartDate(state.program);
  const overrides = state.weekScheduleOverrides?.[key] || {};
  return weeklyWorkoutSlots(state.program)
    .map((sourceWorkout) => {
      const originalDate = isoDay(weekDate(sourceWorkout.weekday, date));
      // An explicit accepted sequence starts at its first available slot.
      // Legacy weekday fallback must not recreate occurrences before it.
      if (rotationStart && originalDate < rotationStart) return null;
      // Adding a recurring day must not create missed sessions in past weeks.
      if (sourceWorkout.scheduledFrom && originalDate < sourceWorkout.scheduledFrom) return null;
      const scheduledDate = overrides[sourceWorkout.id] || originalDate;
      if(trainingRestForDate(state,scheduledDate))return null;
      const occurrence =
        state.workoutOccurrenceOverrides?.[scheduledDate]?.[sourceWorkout.id];
      if (occurrence?.skipWorkout) return null;
      const excludedEntryIds = new Set(occurrence?.excludedEntryIds || []);
      const orderedEntryIds = Array.isArray(occurrence?.orderedEntryIds)
        ? occurrence.orderedEntryIds
        : [];
      const orderIndex = new Map(
        orderedEntryIds.map((entryId, index) => [entryId, index]),
      );
      const sourceIndex = new Map(
        sourceWorkout.exercises.map((exercise, index) => [exercise.id, index]),
      );
      const occurrenceExercises = sourceWorkout.exercises
        .filter((exercise) => !excludedEntryIds.has(exercise.id))
        .sort((first, second) => {
          const firstOrder = orderIndex.has(first.id)
            ? orderIndex.get(first.id)
            : orderedEntryIds.length + sourceIndex.get(first.id);
          const secondOrder = orderIndex.has(second.id)
            ? orderIndex.get(second.id)
            : orderedEntryIds.length + sourceIndex.get(second.id);
          return firstOrder - secondOrder;
        });
      const customizedOccurrence = excludedEntryIds.size || orderedEntryIds.length;
      const workout = customizedOccurrence
        ? { ...sourceWorkout, exercises: occurrenceExercises }
        : sourceWorkout;
      if (!workout.exercises.length) return null;
      const prescription = temporaryOccurrenceWorkout(state, occurrence, prescribeTrainingBlockWorkout(state, workout), scheduledDate);
      const prescribedWorkout = { ...prescription };
      // Most schedule callers only need identity and placement. A workout view
      // reads the estimate on demand, once for this projected prescription.
      if (includeDuration) {
        let estimate;
        Object.defineProperty(prescribedWorkout, "estimatedMinutes", {
          enumerable: true,
          configurable: true,
          get() { return estimate ??= estimatePersonalWorkoutMinutes(state, prescription); },
          set(value) { estimate = value; },
        });
      }
      return {
        workout: prescribedWorkout,
        workoutId: sourceWorkout.id,
        originalDate,
        scheduledDate,
        moved: scheduledDate !== originalDate,
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
}

export function reorderExercisesForOccurrence(
  state,
  { planDate, workoutId, orderedEntryIds },
) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(planDate || ""))
    ? String(planDate)
    : isoDay(planDate);
  const source = state.program?.days.find((day) => day.id === workoutId);
  if (!source || !Array.isArray(orderedEntryIds)) return state;
  if (
    state.activeWorkout?.programDayId === workoutId &&
    workoutPlanDate(state.activeWorkout) === date
  )
    return state;
  const validIds = new Set(source.exercises.map((entry) => entry.id));
  const uniqueOrder = [...new Set(orderedEntryIds)].filter((entryId) =>
    validIds.has(entryId),
  );
  const dateOverrides = (state.workoutOccurrenceOverrides ||= {});
  const workoutOverrides = (dateOverrides[date] ||= {});
  const previous = workoutOverrides[workoutId] || {};
  workoutOverrides[workoutId] = {
    ...previous,
    orderedEntryIds: uniqueOrder,
  };
  return state;
}

export function removeExerciseFromOccurrence(
  state,
  { planDate, workoutId, planEntryId },
) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(planDate || ""))
    ? String(planDate)
    : isoDay(planDate);
  const source = state.program?.days.find((day) => day.id === workoutId);
  if (!source || !source.exercises.some((entry) => entry.id === planEntryId))
    return state;
  if (
    state.activeWorkout?.programDayId === workoutId &&
    workoutPlanDate(state.activeWorkout) === date
  )
    return state;
  const dateOverrides = (state.workoutOccurrenceOverrides ||= {});
  const workoutOverrides = (dateOverrides[date] ||= {});
  const previous = workoutOverrides[workoutId] || {};
  const excluded = new Set(previous.excludedEntryIds || []);
  excluded.add(planEntryId);
  const visible = source.exercises.filter((entry) => !excluded.has(entry.id));
  workoutOverrides[workoutId] = visible.length
    ? { ...previous, excludedEntryIds: [...excluded], skipWorkout: false }
    : { ...previous, excludedEntryIds: [...excluded], skipWorkout: true };
  return state;
}

export function restoreOccurrenceOverride(
  state,
  { planDate, workoutId, previousOverride },
) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(planDate || ""))
    ? String(planDate)
    : isoDay(planDate);
  state.workoutOccurrenceOverrides ||= {};
  if (previousOverride)
    (state.workoutOccurrenceOverrides[date] ||= {})[workoutId] =
      structuredClone(previousOverride);
  else if (state.workoutOccurrenceOverrides[date]) {
    delete state.workoutOccurrenceOverrides[date][workoutId];
    if (!Object.keys(state.workoutOccurrenceOverrides[date]).length)
      delete state.workoutOccurrenceOverrides[date];
  }
  return state;
}

export function removeExerciseFromWeeklyPlan(state, workoutId, planEntryId) {
  const index = state.program?.days.findIndex((day) => day.id === workoutId);
  if (index === undefined || index < 0) return state;
  const workout = state.program.days[index];
  const removed = workout.exercises.find((entry) => entry.id === planEntryId);
  if (!removed) return state;
  if (workout.exercises.length === 1) {
    if (state.program.days.length === 1) return state;
    state.program.days.splice(index, 1);
    state.profile.availableDays = (state.profile.availableDays || []).filter(
      (day) => day !== workout.weekday,
    );
    state.profile.daysPerWeek = state.program.days.length;
  } else {
    workout.exercises = workout.exercises.filter(
      (entry) => entry.id !== planEntryId,
    );
    if (removed.supersetId)
      workout.exercises.forEach((entry) => {
        if (entry.supersetId === removed.supersetId) delete entry.supersetId;
      });
    workout.estimatedMinutes = estimateWorkoutMinutes(workout, state.profile);
  }
  state.program.version = Number(state.program.version || 1) + 1;
  state.program.updatedAt = new Date().toISOString();
  return state;
}

export function restoreWeeklyPlanWorkout(
  state,
  { workout, index, availableDays, daysPerWeek },
) {
  if (!state.program || !workout) return state;
  const existing = state.program.days.findIndex((day) => day.id === workout.id);
  if (existing >= 0) state.program.days[existing] = structuredClone(workout);
  else
    state.program.days.splice(
      Math.min(Math.max(0, index), state.program.days.length),
      0,
      structuredClone(workout),
    );
  state.profile.availableDays = structuredClone(availableDays || []);
  state.profile.daysPerWeek = daysPerWeek;
  state.program.version = Number(state.program.version || 1) + 1;
  state.program.updatedAt = new Date().toISOString();
  return state;
}
export function nextScheduledWorkout(state, afterDate = new Date()) {
  if (!state?.program?.days?.length) return null;
  const after = isoDay(afterDate);
  for (let weekOffset = 0; weekOffset <= 8; weekOffset += 1) {
    const reference = new Date(afterDate);
    reference.setDate(reference.getDate() + weekOffset * 7);
    const next = currentWeekSchedule(state, reference).find(
      (item) => item.scheduledDate > after,
    );
    if (next) return next;
  }
  return null;
}
export function plannedWorkoutForDate(state, date = new Date()) {
  const target = isoDay(calendarDate(date));
  const items=currentWeekSchedule(state,date).filter(item=>item.scheduledDate===target);
  // A completed occurrence may share today's date with an explicitly moved
  // unstarted occurrence. Only the latter is the primary Start candidate.
  return (items.find(item=>flexibleSessionStatus(state,item)!=='completed') || items[0])?.workout || null;
}
export function validateWeekScheduleChanges(state, changes, date = new Date()) {
  if (!Array.isArray(changes) || !changes.length || !state?.program)
    return {
      valid: false,
      error: "No schedule changes were provided.",
      changes: [],
    };
  const schedule = currentWeekSchedule(state, date);
  const byId = new Map(schedule.map((item) => [item.workoutId, item]));
  const key = weekKey(date);
  const completed = new Set(
    (state.workouts || [])
      .filter(
        (workout) =>
          workout.completedAt && weekKey(workoutPlanDate(workout)) === key,
      )
      .map((workout) => workout.programDayId)
      .filter(Boolean),
  );
  const normalized = [];
  for (const change of changes) {
    const item = byId.get(change.workoutId);
    const toDate = isoDay(change.toDate);
    const fromDate = isoDay(change.fromDate);
    if (!item || item.scheduledDate !== fromDate || weekKey(toDate) !== key)
      return {
        valid: false,
        error: "The proposed workout or date no longer matches this week.",
        changes: [],
      };
    if (completed.has(change.workoutId))
      return {
        valid: false,
        error: `${item.workout.name} is already completed.`,
        changes: [],
      };
    if (state.activeWorkout?.programDayId === change.workoutId)
      return {
        valid: false,
        error: `${item.workout.name} is currently active.`,
        changes: [],
      };
    if (toDate < isoDay())
      return {
        valid: false,
        error: "Completed or past dates cannot be normal move targets.",
        changes: [],
      };
    normalized.push({ workoutId: change.workoutId, fromDate, toDate });
  }
  const finalDates = schedule.map(
    (item) =>
      normalized.find((change) => change.workoutId === item.workoutId)
        ?.toDate || item.scheduledDate,
  );
  if (new Set(finalDates).size !== finalDates.length)
    return {
      valid: false,
      error: "Two workouts cannot occupy the same date.",
      changes: [],
    };
  return { valid: true, changes: normalized, error: null };
}
export function applyWeekScheduleChanges(state, changes, date = new Date()) {
  const checked = validateWeekScheduleChanges(state, changes, date);
  if (!checked.valid) return state;
  const key = weekKey(date);
  state.weekScheduleOverrides ||= {};
  state.weekScheduleOverrides[key] = {
    ...(state.weekScheduleOverrides[key] || {}),
  };
  for (const change of checked.changes)
    state.weekScheduleOverrides[key][change.workoutId] = change.toDate;
  return state;
}

export function validateProgramExerciseChanges(state, changes) {
  if (!state?.program || !Array.isArray(changes) || !changes.length)
    return {
      valid: false,
      error: "No program changes were provided.",
      changes: [],
    };
  if (state.activeWorkout)
    return {
      valid: false,
      error: "Finish the active workout before editing the recurring program.",
      changes: [],
    };
  const normalized = [];
  for (const change of changes) {
    const workout = state.program.days.find(
      (day) => day.id === change.workoutId,
    );
    if (!workout)
      return {
        valid: false,
        error: "The proposed workout no longer exists.",
        changes: [],
      };
    const currentIds = workout.exercises.map((exercise) => exercise.exerciseId);
    const current = new Set(currentIds);
    const operations = [];
    const operatedEntries = new Set();
    for (const operation of change.operations || []) {
      if (!["replace", "remove"].includes(operation?.type))
        return {
          valid: false,
          error: `A proposed change for ${workout.name} is invalid.`,
          changes: [],
        };
      const entry = workout.exercises.find(
        (exercise) => exercise.id === operation.exerciseEntryId,
      );
      if (
        !entry ||
        operatedEntries.has(entry.id) ||
        (operation.fromExerciseId &&
          operation.fromExerciseId !== entry.exerciseId)
      )
        return {
          valid: false,
          error: `The proposed exercise in ${workout.name} has changed.`,
          changes: [],
        };
      const normalizedOperation = {
        type: operation.type,
        exerciseEntryId: entry.id,
        fromExerciseId: entry.exerciseId,
      };
      if (operation.type === "replace") {
        const replacement = exerciseCatalog[operation.toExerciseId];
        const duplicate = workout.exercises.some(
          (exercise) =>
            exercise.id !== entry.id &&
            exercise.exerciseId === operation.toExerciseId,
        );
        const compatible = compatibleReplacementCandidates(
          entry,
          state.profile,
          currentIds,
        ).some((item) => item.id === operation.toExerciseId);
        if (!replacement || duplicate || !compatible)
          return {
            valid: false,
            error: `The proposed replacement for ${workout.name} is no longer available.`,
            changes: [],
          };
        normalizedOperation.toExerciseId = replacement.id;
      }
      operatedEntries.add(entry.id);
      operations.push(normalizedOperation);
    }
    const removeExerciseIds = [
      ...new Set(change.removeExerciseIds || []),
    ].filter((id) => current.has(id));
    const addExerciseIds = [...new Set(change.addExerciseIds || [])].filter(
      (id) => !current.has(id),
    );
    if (!operations.length && !removeExerciseIds.length && !addExerciseIds.length)
      return {
        valid: false,
        error: `No actual change was proposed for ${workout.name}.`,
        changes: [],
      };
    if (
      addExerciseIds.some(
        (id) =>
          !exerciseCatalog[id] ||
          !isExerciseAllowed(exerciseCatalog[id], state.profile),
      )
    )
      return {
        valid: false,
        error: `A proposed exercise for ${workout.name} is unavailable with this profile.`,
        changes: [],
      };
    const operationRemovals = new Set(
      operations
        .filter((operation) => operation.type === "remove")
        .map((operation) => operation.exerciseEntryId),
    );
    const remaining = workout.exercises
      .filter((exercise) => !operationRemovals.has(exercise.id))
      .map((exercise) => exercise.exerciseId)
      .filter(
      (id) => !removeExerciseIds.includes(id),
    );
    if (
      remaining.length + addExerciseIds.length < 1 ||
      remaining.length + addExerciseIds.length > 12
    )
      return {
        valid: false,
        error: `${workout.name} would have an invalid exercise count.`,
        changes: [],
      };
    normalized.push({
      workoutId: workout.id,
      operations,
      addExerciseIds,
      removeExerciseIds,
    });
  }
  return { valid: true, changes: normalized, error: null };
}

export function applyProgramExerciseChanges(state, changes) {
  const checked = validateProgramExerciseChanges(state, changes);
  if (!checked.valid) return state;
  const previousVersion = Number(state.program.version || 1);
  for (const change of checked.changes) {
    const workout = state.program.days.find(
      (day) => day.id === change.workoutId,
    );
    for (const operation of change.operations) {
      const index = workout.exercises.findIndex(
        (exercise) => exercise.id === operation.exerciseEntryId,
      );
      if (index < 0) continue;
      if (operation.type === "remove") {
        workout.exercises.splice(index, 1);
        continue;
      }
      const current = workout.exercises[index];
      const replacement = exerciseCatalog[operation.toExerciseId];
      workout.exercises[index] = {
        ...current,
        exerciseId: replacement.id,
        defaultIncrement: replacement.increment,
        restSeconds: replacement.restSeconds,
        importedName: replacement.name,
        originalImportedName: replacement.name,
        matchStatus: "confirmed-match",
        exerciseSource: "catalog",
        sets: current.sets.map((set) => ({
          ...set,
          weight: null,
          completed: false,
          rir: null,
        })),
      };
      delete workout.exercises[index].importedExercise;
    }
    const removed = new Set(change.removeExerciseIds);
    workout.exercises = workout.exercises.filter(
      (exercise) => !removed.has(exercise.exerciseId),
    );
    for (const id of change.addExerciseIds)
      workout.exercises.push(
        makeProgramExercise(exerciseCatalog[id], state.profile),
      );
    workout.estimatedMinutes = estimateWorkoutMinutes(workout, state.profile);
  }
  state.program.version = previousVersion + 1;
  state.program.updatedAt = new Date().toISOString();
  state.programChangeHistory ||= [];
  state.programChangeHistory.push({
    id: uid("program-change"),
    type: "exercise-review",
    programId: state.program.id,
    fromVersion: previousVersion,
    toVersion: state.program.version,
    changes: structuredClone(checked.changes),
    appliedAt: state.program.updatedAt,
  });
  return state;
}

function equipmentSet(profile) {
  const selected = new Set(profile.equipment || []);
  if (selected.has("full gym")) return FULL_GYM;
  const result = new Set(["bodyweight"]);
  if (selected.has("barbell/rack/bench"))
    ["barbell", "rack", "bench"].forEach((item) => result.add(item));
  for (const value of [
    "dumbbells",
    "cables",
    "machines",
    "pull-up bar",
    "resistance bands",
    "secure band anchor",
  ])
    if (selected.has(value)) result.add(value);
  return result;
}
// A stable comparison of the existing programming capabilities, including
// implicit bodyweight and the complete Full gym preset. Does not change rules.
export function equipmentAvailabilityKey(equipment = []) {
  return [...equipmentSet({ equipment })].sort().join("|");
}
export function isExerciseAllowed(item, profile, compiledTrainingSafety) {
  if (!item || isExerciseGloballyBlocked(item)) return false;
  if (!profile?.ignoreTrainingSafety) {
    const trainingSafety = compiledTrainingSafety ?? compileProfileTrainingSafety(
      profile,
      Object.values(exerciseCatalog),
    );
    if (!exerciseAllowedByTrainingSafety(item, trainingSafety)) return false;
  }
  const normalizeRestriction = (value) =>
    String(value || "")
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  const avoided = normalizeRestriction(profile.avoid);
  const equipmentWords = {
    barbell: "barbell",
    dumbbell: "dumbbells",
    dumbbells: "dumbbells",
    machine: "machines",
    machines: "machines",
    cable: "cables",
    cables: "cables",
    bodyweight: "bodyweight",
  };
  const mentionedEquipment = Object.entries(equipmentWords).find(([word]) =>
    new RegExp(`\\b${word}\\b`).test(avoided),
  )?.[1];
  const names = [item.name, ...(item.aliases || [])].map(normalizeRestriction);
  const explicitExercise = names.some((name) =>
    Boolean(
      name &&
      new RegExp(`\\b${name.replace(/\s+/g, "\\s+")}s?\\b`).test(avoided),
    ),
  );
  const familyRules = [
    {
      test: /\b(?:avoid|avoiding|no|cannot|cant|can t|dont want|don t want|do not want)(?: any| all)? squats?\b/,
      matches: (value) =>
        value.pattern === "squat" ||
        /squat/.test(normalizeRestriction(value.name)),
    },
    {
      test: /\b(?:avoid|avoiding|no|cannot|cant|can t|dont want|don t want|do not want)(?: any| all)? deadlifts?\b/,
      matches: (value) => /deadlift/.test(normalizeRestriction(value.name)),
    },
    {
      test: /\b(?:avoid|avoiding|no|cannot|cant|can t|dont want|don t want|do not want)(?: any| all)? bench press(?:es)?\b/,
      matches: (value) => /bench press/.test(normalizeRestriction(value.name)),
    },
  ];
  const familyMatch = familyRules.some(
    (rule) => rule.test.test(avoided) && rule.matches(item),
  );
  const equipmentScopedPattern = Boolean(
    mentionedEquipment &&
    item.equipment.includes(mentionedEquipment) &&
    item.pattern
      .split("-")
      .some(
        (word) =>
          word.length > 3 && new RegExp(`\\b${word}s?\\b`).test(avoided),
      ),
  );
  const blocked = Boolean(
    avoided &&
    (explicitExercise || familyMatch || equipmentScopedPattern) &&
    (!mentionedEquipment ||
      item.equipment.includes(mentionedEquipment) ||
      explicitExercise),
  );
  const available = equipmentSet(profile);
  return (
    !blocked && item.equipment.every((required) => available.has(required))
  );
}
export function isExerciseAutoGeneratable(item, profile) {
  // A flat bench does not imply a preacher station. Retain legacy/manual
  // prescriptions, but do not invent this specialist setup in a home plan.
  if (item?.id === 'preacher-curl' && !equipmentSet(profile).has('machines')) return false;
  // Prefer standard stations in a fully equipped gym. Anchored bands remain
  // available at home when explicitly declared, and for manual selection.
  if (item?.equipment?.includes('resistance bands') && equipmentSet(profile).has('machines')) return false;
  return (
    !isExerciseAutoGenerationBlocked(item) && isExerciseAllowed(item, profile)
  );
}
export function hasBalancedPullEquipment(profile = {}) {
  const available = equipmentSet(profile);
  return [
    "barbell",
    "dumbbells",
    "cables",
    "machines",
    "pull-up bar",
  ].some((item) => available.has(item)) || available.has("resistance bands") && available.has("secure band anchor");
}
const slot = (patterns, options = {}) => ({
  patterns: Array.isArray(patterns) ? patterns : [patterns],
  essential: options.essential !== false,
  role: options.role || "accessory",
});
export const PROGRAM_TEMPLATES = {
  "T2-UL": {
    name: "Upper / Lower",
    sessions: [
      {
        name: "Upper",
        slots: [
          slot("horizontal-push", { role: "main" }),
          slot("horizontal-pull", { role: "main" }),
          slot("vertical-push"),
          slot("vertical-pull"),
          slot(["shoulder-isolation", "elbow-extension"], { essential: false }),
        ],
      },
      {
        name: "Lower",
        slots: [
          slot("squat", { role: "main" }),
          slot("hinge"),
          slot("single-leg"),
          slot("knee-flexion"),
          slot(["calf", "core"], { essential: false }),
        ],
      },
    ],
  },
  "T2-FB": {
    name: "Full Body A / B",
    sessions: [
      {
        name: "Full Body A",
        slots: [
          slot(["squat", "single-leg"], { role: "main" }),
          slot(["horizontal-push", "incline-push"], { role: "main" }),
          slot("horizontal-pull"),
          slot("hinge"),
          slot("core", { essential: false }),
        ],
      },
      {
        name: "Full Body B",
        slots: [
          slot("hinge", { role: "main" }),
          slot("vertical-pull"),
          slot(["vertical-push", "horizontal-push"], { role: "main" }),
          slot(["single-leg", "squat"]),
          slot(["core", "shoulder-isolation"], { essential: false }),
        ],
      },
    ],
  },
  "T3-FB": {
    name: "Full Body A / B / C",
    sessions: [
      {
        name: "Full Body A",
        slots: [
          slot(["squat", "single-leg"], { role: "main" }),
          slot(["horizontal-push", "incline-push"], { role: "main" }),
          slot("horizontal-pull"),
          slot(["hinge", "knee-flexion"]),
          slot("core", { essential: false }),
        ],
      },
      {
        name: "Full Body B",
        slots: [
          slot("hinge", { role: "main" }),
          slot("vertical-push", { role: "main" }),
          slot("vertical-pull"),
          slot(["single-leg", "squat"]),
          slot("calf", { essential: false }),
        ],
      },
      {
        name: "Full Body C",
        slots: [
          slot(["single-leg", "squat"], { role: "main" }),
          slot(["incline-push", "horizontal-push"], { role: "main" }),
          slot(["horizontal-pull", "vertical-pull"]),
          slot(["knee-flexion", "hip-extension"]),
          slot(["shoulder-isolation", "core"], { essential: false }),
        ],
      },
    ],
  },
  "T3-UL": {
    name: "Upper / Lower Hybrid",
    sessions: [
      {
        name: "Upper",
        slots: [
          slot("horizontal-push", { role: "main" }),
          slot("horizontal-pull", { role: "main" }),
          slot("vertical-push"),
          slot("vertical-pull"),
          slot(["shoulder-isolation", "elbow-extension"], { essential: false }),
        ],
      },
      {
        name: "Lower",
        slots: [
          slot("squat", { role: "main" }),
          slot("hinge"),
          slot("single-leg"),
          slot("knee-flexion"),
          slot(["calf", "core"], { essential: false }),
        ],
      },
      {
        name: "Full Body",
        slots: [
          slot(["single-leg", "squat"], { role: "main" }),
          slot(["incline-push", "horizontal-push"], { role: "main" }),
          slot(["horizontal-pull", "vertical-pull"]),
          slot(["hinge", "hip-extension"]),
          slot(["shoulder-isolation", "core"], { essential: false }),
        ],
      },
    ],
  },
  "T3-PPL": {
    name: "Push / Pull / Legs",
    sessions: [
      {
        name: "Push",
        slots: [
          slot("horizontal-push", { role: "main" }),
          slot("vertical-push"),
          slot("shoulder-isolation"),
          slot("elbow-extension"),
        ],
      },
      {
        name: "Pull",
        slots: [
          slot("horizontal-pull", { role: "main" }),
          slot("vertical-pull"),
          slot("elbow-flexion"),
          slot("core", { essential: false }),
        ],
      },
      {
        name: "Legs",
        slots: [
          slot("squat", { role: "main" }),
          slot("hinge"),
          slot("single-leg"),
          slot("knee-flexion"),
          slot("calf", { essential: false }),
        ],
      },
    ],
  },
  "T4-FB": {
    name: "Full Body A / B / C / D",
    sessions: [
      {
        name: "Full Body A",
        slots: [
          slot(["squat", "single-leg"], { role: "main" }),
          slot("horizontal-push", { role: "main" }),
          slot("horizontal-pull"),
          slot(["hinge", "knee-flexion"]),
          slot("core", { essential: false }),
        ],
      },
      {
        name: "Full Body B",
        slots: [
          slot("hinge", { role: "main" }),
          slot("vertical-push", { role: "main" }),
          slot("vertical-pull"),
          slot(["single-leg", "squat"]),
          slot("elbow-flexion", { essential: false }),
        ],
      },
      {
        name: "Full Body C",
        slots: [
          slot(["single-leg", "squat"], { role: "main" }),
          slot(["incline-push", "horizontal-push"], { role: "main" }),
          slot(["horizontal-pull", "vertical-pull"]),
          slot(["knee-flexion", "hip-extension"]),
          slot("shoulder-isolation", { essential: false }),
        ],
      },
      {
        name: "Full Body D",
        slots: [
          slot(["hinge", "hip-extension"], { role: "main" }),
          slot(["horizontal-push", "vertical-push"]),
          slot(["vertical-pull", "horizontal-pull"]),
          slot("single-leg"),
          slot(["elbow-extension", "core"], { essential: false }),
        ],
      },
    ],
  },
  "T4-PPL": {
    name: "Push / Pull / Legs Hybrid",
    sessions: [
      {
        name: "Push",
        slots: [
          slot("horizontal-push", { role: "main" }),
          slot("vertical-push"),
          slot("shoulder-isolation"),
          slot("elbow-extension"),
        ],
      },
      {
        name: "Pull",
        slots: [
          slot("horizontal-pull", { role: "main" }),
          slot("vertical-pull"),
          slot("elbow-flexion"),
          slot("core", { essential: false }),
        ],
      },
      {
        name: "Legs",
        slots: [
          slot("squat", { role: "main" }),
          slot("hinge"),
          slot("single-leg"),
          slot("knee-flexion"),
          slot("calf", { essential: false }),
        ],
      },
      {
        name: "Full Body",
        slots: [
          slot(["hinge", "squat"], { role: "main" }),
          slot(["incline-push", "horizontal-push"]),
          slot(["horizontal-pull", "vertical-pull"]),
          slot(["single-leg", "hip-extension"]),
          slot(["shoulder-isolation", "core"], { essential: false }),
        ],
      },
    ],
  },
  "T4-UL": {
    name: "Upper / Lower",
    sessions: [
      {
        name: "Upper A",
        slots: [
          slot("horizontal-push", { role: "main" }),
          slot("horizontal-pull", { role: "main" }),
          slot("vertical-push"),
          slot("vertical-pull"),
          slot("shoulder-isolation", { essential: false }),
          slot("elbow-extension", { essential: false }),
        ],
      },
      {
        name: "Lower A",
        slots: [
          slot("squat", { role: "main" }),
          slot("hinge"),
          slot("single-leg"),
          slot("knee-flexion", { essential: false }),
          slot(["calf", "core"], { essential: false }),
        ],
      },
      {
        name: "Upper B",
        slots: [
          slot(["incline-push", "horizontal-push"], { role: "main" }),
          slot("vertical-pull", { role: "main" }),
          slot("horizontal-pull"),
          slot(["vertical-push", "shoulder-isolation"]),
          slot("elbow-flexion", { essential: false }),
          slot("elbow-extension", { essential: false }),
        ],
      },
      {
        name: "Lower B",
        slots: [
          slot("hinge", { role: "main" }),
          slot("squat"),
          slot("single-leg"),
          slot(["knee-flexion", "hip-extension"], { essential: false }),
          slot(["calf", "core"], { essential: false }),
        ],
      },
    ],
  },
  "T5-UL": {
    name: "Upper / Lower Hybrid",
    sessions: [
      {
        name: "Upper A",
        slots: [
          slot("horizontal-push", { role: "main" }),
          slot("horizontal-pull", { role: "main" }),
          slot("vertical-push"),
          slot("vertical-pull"),
          slot("shoulder-isolation", { essential: false }),
        ],
      },
      {
        name: "Lower A",
        slots: [
          slot("squat", { role: "main" }),
          slot("hinge"),
          slot("single-leg"),
          slot("knee-flexion", { essential: false }),
          slot("calf", { essential: false }),
        ],
      },
      {
        name: "Upper B",
        slots: [
          slot(["incline-push", "horizontal-push"], { role: "main" }),
          slot("vertical-pull", { role: "main" }),
          slot("horizontal-pull"),
          slot(["vertical-push", "shoulder-isolation"]),
          slot("elbow-flexion", { essential: false }),
        ],
      },
      {
        name: "Lower B",
        slots: [
          slot("hinge", { role: "main" }),
          slot("squat"),
          slot("single-leg"),
          slot(["knee-flexion", "hip-extension"]),
          slot(["calf", "core"], { essential: false }),
        ],
      },
      {
        name: "Full Body",
        slots: [
          slot(["squat", "hinge"], { role: "main" }),
          slot("horizontal-push"),
          slot("horizontal-pull"),
          slot(["single-leg", "hip-extension"]),
          slot("core", { essential: false }),
        ],
      },
    ],
  },
  "T5-ULPPL": {
    name: "Upper / Lower / Push / Pull / Legs",
    sessions: [
      {
        name: "Upper",
        slots: [
          slot("horizontal-push", { role: "main" }),
          slot("horizontal-pull", { role: "main" }),
          slot("vertical-push"),
          slot("vertical-pull"),
          slot("shoulder-isolation", { essential: false }),
        ],
      },
      {
        name: "Lower",
        slots: [
          slot("squat", { role: "main" }),
          slot("hinge"),
          slot("single-leg"),
          slot("knee-flexion"),
          slot("calf", { essential: false }),
        ],
      },
      {
        name: "Push",
        slots: [
          slot(["incline-push", "horizontal-push"], { role: "main" }),
          slot("chest-isolation", { essential: false }),
          slot("vertical-push"),
          slot("shoulder-isolation"),
          slot("elbow-extension"),
        ],
      },
      {
        name: "Pull",
        slots: [
          slot("vertical-pull", { role: "main" }),
          slot("horizontal-pull"),
          slot("rear-delt", { essential: false }),
          slot("elbow-flexion"),
          slot("core", { essential: false }),
        ],
      },
      {
        name: "Legs",
        slots: [
          slot(["squat", "hip-extension", "hinge"], { role: "main" }),
          slot(["single-leg", "squat"]),
          slot("knee-flexion"),
          slot("knee-extension", { essential: false }),
          slot("calf"),
          slot("core", { essential: false }),
        ],
      },
    ],
  },
  "T6-PPL2": {
    name: "Push / Pull / Legs A / B",
    sessions: [
      {
        name: "Push A",
        slots: [
          slot("horizontal-push", { role: "main" }),
          slot("vertical-push"),
          slot("shoulder-isolation"),
          slot("elbow-extension"),
        ],
      },
      {
        name: "Pull A",
        slots: [
          slot("horizontal-pull", { role: "main" }),
          slot("vertical-pull"),
          slot("elbow-flexion"),
          slot("core", { essential: false }),
        ],
      },
      {
        name: "Legs A",
        slots: [
          slot("squat", { role: "main" }),
          slot("hinge"),
          slot("single-leg"),
          slot("calf", { essential: false }),
        ],
      },
      {
        name: "Push B",
        slots: [
          slot(["incline-push", "horizontal-push"], { role: "main" }),
          slot("vertical-push"),
          slot("shoulder-isolation"),
          slot("elbow-extension"),
        ],
      },
      {
        name: "Pull B",
        slots: [
          slot("vertical-pull", { role: "main" }),
          slot("horizontal-pull"),
          slot("elbow-flexion"),
          slot("core", { essential: false }),
        ],
      },
      {
        name: "Legs B",
        slots: [
          slot("hinge", { role: "main" }),
          slot(["single-leg", "squat"]),
          slot(["knee-flexion", "hip-extension"]),
          slot("calf", { essential: false }),
        ],
      },
    ],
  },
  "T6-UL3": {
    name: "Upper / Lower A / B / C",
    sessions: [
      {
        name: "Upper A",
        slots: [
          slot("horizontal-push", { role: "main" }),
          slot("horizontal-pull", { role: "main" }),
          slot("vertical-push"),
          slot("vertical-pull"),
          slot("shoulder-isolation", { essential: false }),
        ],
      },
      {
        name: "Lower A",
        slots: [
          slot("squat", { role: "main" }),
          slot("hinge"),
          slot("single-leg"),
          slot("knee-flexion"),
          slot("calf", { essential: false }),
        ],
      },
      {
        name: "Upper B",
        slots: [
          slot(["incline-push", "horizontal-push"], { role: "main" }),
          slot("vertical-pull", { role: "main" }),
          slot("horizontal-pull"),
          slot(["vertical-push", "shoulder-isolation"]),
          slot("elbow-flexion", { essential: false }),
        ],
      },
      {
        name: "Lower B",
        slots: [
          slot("hinge", { role: "main" }),
          slot("squat"),
          slot("single-leg"),
          slot(["knee-flexion", "hip-extension"]),
          slot(["calf", "core"], { essential: false }),
        ],
      },
      {
        name: "Upper C",
        slots: [
          slot("vertical-push", { role: "main" }),
          slot("horizontal-pull", { role: "main" }),
          slot("horizontal-push"),
          slot("vertical-pull"),
          slot("elbow-extension", { essential: false }),
        ],
      },
      {
        name: "Lower C",
        slots: [
          slot(["single-leg", "squat"], { role: "main" }),
          slot(["hip-extension", "hinge"]),
          slot("knee-flexion"),
          slot("calf"),
          slot("core", { essential: false }),
        ],
      },
    ],
  },
  "T2-ARNOLD": {
    name: "Arnold-inspired Full Body",
    sessions: [
      {
        name: "Full Body A · Chest emphasis",
        slots: [
          slot(["squat", "single-leg"], { role: "main" }),
          slot("horizontal-push", { role: "main" }),
          slot("horizontal-pull"),
          slot("vertical-pull"),
          slot("core", { essential: false }),
        ],
      },
      {
        name: "Full Body B · Back & shoulder emphasis",
        slots: [
          slot("hinge", { role: "main" }),
          slot("vertical-pull", { role: "main" }),
          slot("vertical-push"),
          slot(["single-leg", "squat"]),
          slot(["elbow-flexion", "elbow-extension"], { essential: false }),
        ],
      },
    ],
  },
  "T3-ARNOLD": {
    name: "Arnold Split",
    sessions: [
      {
        name: "Chest & Back",
        slots: [
          slot("horizontal-push", { role: "main" }),
          slot("horizontal-pull", { role: "main" }),
          slot("incline-push"),
          slot("vertical-pull"),
          slot("core", { essential: false }),
        ],
      },
      {
        name: "Shoulders & Arms",
        slots: [
          slot("vertical-push", { role: "main" }),
          slot("shoulder-isolation"),
          slot("elbow-flexion"),
          slot("elbow-extension"),
        ],
      },
      {
        name: "Legs",
        slots: [
          slot("squat", { role: "main" }),
          slot("hinge"),
          slot("single-leg"),
          slot("knee-flexion"),
          slot("calf", { essential: false }),
        ],
      },
    ],
  },
  "T4-ARNOLD": {
    name: "Arnold-inspired Hybrid",
    sessions: [
      {
        name: "Chest & Back",
        slots: [
          slot("horizontal-push", { role: "main" }),
          slot("horizontal-pull", { role: "main" }),
          slot("incline-push"),
          slot("vertical-pull"),
        ],
      },
      {
        name: "Legs",
        slots: [
          slot("squat", { role: "main" }),
          slot("hinge"),
          slot("single-leg"),
          slot("knee-flexion"),
          slot("calf", { essential: false }),
        ],
      },
      {
        name: "Shoulders & Arms",
        slots: [
          slot("vertical-push", { role: "main" }),
          slot("shoulder-isolation"),
          slot("elbow-flexion"),
          slot("elbow-extension"),
        ],
      },
      {
        name: "Full Body",
        slots: [
          slot(["hinge", "squat"], { role: "main" }),
          slot("horizontal-push"),
          slot("horizontal-pull"),
          slot(["vertical-push", "vertical-pull"]),
          slot("core", { essential: false }),
        ],
      },
    ],
  },
  "T5-ARNOLD": {
    name: "Arnold-inspired Hybrid",
    sessions: [
      {
        name: "Chest & Back A",
        slots: [
          slot("horizontal-push", { role: "main" }),
          slot("horizontal-pull", { role: "main" }),
          slot("incline-push"),
          slot("vertical-pull"),
        ],
      },
      {
        name: "Legs",
        slots: [
          slot("squat", { role: "main" }),
          slot("hinge"),
          slot("single-leg"),
          slot("knee-flexion"),
          slot("calf", { essential: false }),
        ],
      },
      {
        name: "Shoulders & Arms",
        slots: [
          slot("vertical-push", { role: "main" }),
          slot("shoulder-isolation"),
          slot("elbow-flexion"),
          slot("elbow-extension"),
        ],
      },
      {
        name: "Chest & Back B",
        slots: [
          slot(["incline-push", "horizontal-push"], { role: "main" }),
          slot("vertical-pull", { role: "main" }),
          slot("horizontal-pull"),
          slot("elbow-flexion", { essential: false }),
        ],
      },
      {
        name: "Full Body",
        slots: [
          slot(["hinge", "squat"], { role: "main" }),
          slot("horizontal-push"),
          slot("horizontal-pull"),
          slot(["single-leg", "knee-flexion"]),
          slot("core", { essential: false }),
        ],
      },
    ],
  },
  "T6-ARNOLD": {
    name: "Arnold Split A / B",
    sessions: [
      {
        name: "Chest & Back A",
        slots: [
          slot("horizontal-push", { role: "main" }),
          slot("horizontal-pull", { role: "main" }),
          slot("incline-push"),
          slot("vertical-pull"),
        ],
      },
      {
        name: "Shoulders & Arms A",
        slots: [
          slot("vertical-push", { role: "main" }),
          slot("shoulder-isolation"),
          slot("elbow-flexion"),
          slot("elbow-extension"),
        ],
      },
      {
        name: "Legs A",
        slots: [
          slot("squat", { role: "main" }),
          slot("hinge"),
          slot("single-leg"),
          slot("calf", { essential: false }),
        ],
      },
      {
        name: "Chest & Back B",
        slots: [
          slot(["incline-push", "horizontal-push"], { role: "main" }),
          slot("vertical-pull", { role: "main" }),
          slot("horizontal-pull"),
          slot("elbow-flexion", { essential: false }),
        ],
      },
      {
        name: "Shoulders & Arms B",
        slots: [
          slot("vertical-push", { role: "main" }),
          slot("core"),
          slot("shoulder-isolation"),
          slot("elbow-extension"),
          slot("elbow-flexion", { essential: false }),
        ],
      },
      {
        name: "Legs B",
        slots: [
          slot("hinge", { role: "main" }),
          slot(["single-leg", "squat"]),
          slot(["knee-flexion", "hip-extension"]),
          slot("calf", { essential: false }),
        ],
      },
    ],
  },
};

const fullBodySession = (name, variant = 0) => ({
  name,
  slots: [
    slot(variant % 2 ? ["hinge", "single-leg"] : ["squat", "single-leg"], {
      role: "main",
    }),
    slot(
      variant % 3
        ? ["vertical-push", "horizontal-push"]
        : ["horizontal-push", "incline-push"],
      { role: "main" },
    ),
    slot(
      variant % 2
        ? ["vertical-pull", "horizontal-pull"]
        : ["horizontal-pull", "vertical-pull"],
    ),
    slot(variant % 2 ? ["squat", "knee-flexion"] : ["hinge", "hip-extension"]),
    slot(["core", "shoulder-isolation", "elbow-flexion"], { essential: false }),
  ],
});
const pushSession = (name, variant = 0) => ({
  name,
  slots: [
    slot(variant % 2 ? ["single-leg", "squat"] : ["squat", "single-leg"], {
      role: "main",
    }),
    slot(
      variant % 2 ? ["incline-push", "horizontal-push"] : "horizontal-push",
      { role: "main" },
    ),
    slot("vertical-push"),
    slot("shoulder-isolation"),
    slot("elbow-extension", { essential: false }),
  ],
});
const pullSession = (name, variant = 0) => ({
  name,
  slots: [
    slot(variant % 2 ? ["hip-extension", "hinge"] : "hinge", { role: "main" }),
    slot(variant % 2 ? "vertical-pull" : "horizontal-pull", { role: "main" }),
    slot(variant % 2 ? "horizontal-pull" : "vertical-pull"),
    slot("knee-flexion"),
    slot("elbow-flexion", { essential: false }),
  ],
});
const torsoSession = (name, variant = 0) => ({
  name,
  slots: [
    slot(
      variant % 2 ? ["incline-push", "horizontal-push"] : "horizontal-push",
      { role: "main" },
    ),
    slot(variant % 2 ? "vertical-pull" : "horizontal-pull", { role: "main" }),
    slot("vertical-push"),
    slot(variant % 2 ? "horizontal-pull" : "vertical-pull"),
    slot("shoulder-isolation", { essential: false }),
  ],
});
const limbsSession = (name, variant = 0) => ({
  name,
  slots: [
    slot(variant % 2 ? ["hinge", "hip-extension"] : ["squat", "single-leg"], {
      role: "main",
    }),
    slot(variant % 2 ? ["single-leg", "squat"] : ["hinge", "knee-flexion"]),
    slot("elbow-flexion"),
    slot("elbow-extension"),
    slot(["calf", "core"], { essential: false }),
  ],
});
const bodyPartSessions = {
  chest: {
    name: "Chest",
    slots: [
      slot("horizontal-push", { role: "main" }),
      slot("incline-push"),
      slot(["horizontal-push", "elbow-extension"]),
      slot("shoulder-isolation", { essential: false }),
    ],
  },
  back: {
    name: "Back",
    slots: [
      slot("horizontal-pull", { role: "main" }),
      slot("vertical-pull"),
      slot(["horizontal-pull", "elbow-flexion"]),
      slot("core", { essential: false }),
    ],
  },
  legs: {
    name: "Legs",
    slots: [
      slot("squat", { role: "main" }),
      slot("hinge"),
      slot("single-leg"),
      slot("knee-flexion"),
      slot("calf", { essential: false }),
    ],
  },
  shoulders: {
    name: "Shoulders",
    slots: [
      slot("vertical-push", { role: "main" }),
      slot("shoulder-isolation"),
      slot(["horizontal-push", "incline-push"]),
      slot("elbow-extension", { essential: false }),
    ],
  },
  arms: {
    name: "Arms",
    slots: [
      slot("elbow-flexion", { role: "main" }),
      slot("elbow-extension", { role: "main" }),
      slot("shoulder-isolation"),
      slot(["horizontal-pull", "horizontal-push"], { essential: false }),
    ],
  },
  posterior: {
    name: "Posterior Chain",
    slots: [
      slot("hinge", { role: "main" }),
      slot("hip-extension"),
      slot("knee-flexion"),
      slot("horizontal-pull"),
      slot("calf", { essential: false }),
    ],
  },
};

Object.assign(PROGRAM_TEMPLATES, {
  "T5-FB": {
    name: "Full Body A / B / C / D / E",
    sessions: Array.from({ length: 5 }, (_, index) =>
      fullBodySession(`Full Body ${String.fromCharCode(65 + index)}`, index),
    ),
  },
  "T6-FB": {
    name: "Full Body A / B / C / D / E / F",
    sessions: Array.from({ length: 6 }, (_, index) =>
      fullBodySession(`Full Body ${String.fromCharCode(65 + index)}`, index),
    ),
  },
  "T2-PP": {
    name: "Push / Pull",
    sessions: [pushSession("Push"), pullSession("Pull")],
  },
  "T3-PP": {
    name: "Push / Pull Rotation",
    sessions: [
      pushSession("Push A"),
      pullSession("Pull"),
      pushSession("Push B", 1),
    ],
  },
  "T4-PP": {
    name: "Push / Pull A / B",
    sessions: [
      pushSession("Push A"),
      pullSession("Pull A"),
      pushSession("Push B", 1),
      pullSession("Pull B", 1),
    ],
  },
  "T5-PP": {
    name: "Push / Pull Rotation",
    sessions: [
      pushSession("Push A"),
      pullSession("Pull A"),
      pushSession("Push B", 1),
      pullSession("Pull B", 1),
      pushSession("Push C", 2),
    ],
  },
  "T6-PP": {
    name: "Push / Pull A / B / C",
    sessions: [
      pushSession("Push A"),
      pullSession("Pull A"),
      pushSession("Push B", 1),
      pullSession("Pull B", 1),
      pushSession("Push C", 2),
      pullSession("Pull C", 2),
    ],
  },
  "T2-TL": {
    name: "Torso / Limbs",
    sessions: [torsoSession("Torso"), limbsSession("Limbs")],
  },
  "T3-TL": {
    name: "Torso / Limbs Rotation",
    sessions: [
      torsoSession("Torso A"),
      limbsSession("Limbs"),
      torsoSession("Torso B", 1),
    ],
  },
  "T4-TL": {
    name: "Torso / Limbs A / B",
    sessions: [
      torsoSession("Torso A"),
      limbsSession("Limbs A"),
      torsoSession("Torso B", 1),
      limbsSession("Limbs B", 1),
    ],
  },
  "T5-TL": {
    name: "Torso / Limbs Rotation",
    sessions: [
      torsoSession("Torso A"),
      limbsSession("Limbs A"),
      torsoSession("Torso B", 1),
      limbsSession("Limbs B", 1),
      torsoSession("Torso C", 2),
    ],
  },
  "T6-TL": {
    name: "Torso / Limbs A / B / C",
    sessions: [
      torsoSession("Torso A"),
      limbsSession("Limbs A"),
      torsoSession("Torso B", 1),
      limbsSession("Limbs B", 1),
      torsoSession("Torso C", 2),
      limbsSession("Limbs C", 2),
    ],
  },
  "T2-BP": {
    name: "Body-part-inspired Upper / Lower",
    sessions: [
      {
        name: "Upper · Chest & back",
        slots: [
          ...bodyPartSessions.chest.slots.slice(0, 2),
          ...bodyPartSessions.back.slots.slice(0, 2),
        ],
      },
      {
        name: "Lower · Legs & posterior chain",
        slots: bodyPartSessions.legs.slots,
      },
    ],
  },
  "T3-BP": {
    name: "Body-part Split",
    sessions: [
      { name: "Chest & Triceps", slots: bodyPartSessions.chest.slots },
      { name: "Back & Biceps", slots: bodyPartSessions.back.slots },
      {
        name: "Legs & Shoulders",
        slots: [
          ...bodyPartSessions.legs.slots.slice(0, 3),
          ...bodyPartSessions.shoulders.slots.slice(0, 2),
        ],
      },
    ],
  },
  "T4-BP": {
    name: "Body-part Split",
    sessions: [
      bodyPartSessions.chest,
      bodyPartSessions.back,
      bodyPartSessions.legs,
      {
        name: "Shoulders & Arms",
        slots: [
          ...bodyPartSessions.shoulders.slots.slice(0, 2),
          ...bodyPartSessions.arms.slots.slice(0, 3),
        ],
      },
    ],
  },
  "T5-BP": {
    name: "Body-part Split",
    sessions: [
      bodyPartSessions.chest,
      bodyPartSessions.back,
      bodyPartSessions.legs,
      bodyPartSessions.shoulders,
      bodyPartSessions.arms,
    ],
  },
  "T6-BP": {
    name: "Body-part Split",
    sessions: [
      bodyPartSessions.chest,
      bodyPartSessions.back,
      { ...bodyPartSessions.legs, name: "Quads & Calves" },
      bodyPartSessions.shoulders,
      bodyPartSessions.arms,
      bodyPartSessions.posterior,
    ],
  },
  "T5-PPLUL": {
    name: "Push / Pull / Legs / Upper / Lower",
    sessions: PROGRAM_TEMPLATES["T5-ULPPL"].sessions
      .slice(2)
      .concat(PROGRAM_TEMPLATES["T5-ULPPL"].sessions.slice(0, 2)),
  },
});
export function templateIdForFrequency(frequency) {
  return BASELINE_TEMPLATE_BY_FREQUENCY[
    Math.max(2, Math.min(6, Number(frequency) || 3))
  ];
}
function trainingPrescription(profile, item, role = "accessory") {
  const compound = item.kind === "compound";
  const power = item.kind === "power";
  const strength = profile.goal === "Get stronger";
  const athletic = profile.goal === "Athletic performance";
  const muscle = profile.goal === "Build muscle";
  const fatLoss = profile.goal === "Lose fat";
  const experience = profile.experience || "Beginner";
  const effort = String(profile.effortStyle || "");
  const hard = isFewerHardSets(profile);
  const moderate = effort.startsWith("More moderate");
  const balanced = effort.startsWith("Balanced workload");
  const olderAdult = profile.ageRange === "60+";
  let sets = experience === "Beginner" ? 2 : 3;
  if (balanced) sets = 3;
  if (moderate) sets = compound || power || role === "main" ? 3 : 4;
  if (strength && role === "main") sets = experience === "Beginner" ? 3 : 4;
  if (power) sets = 3;
  if (hard) sets = 2;
  let repMin = compound ? 6 : 10;
  let repMax = compound ? 12 : 15;
  let targetRir = 2;
  if (muscle) {
    repMin = compound ? 6 : 10;
    repMax = compound ? 10 : 15;
    targetRir = compound ? 2 : 1;
  }
  if (fatLoss) {
    repMin = compound ? 6 : 10;
    repMax = compound ? 12 : 15;
    targetRir = 2;
  }
  if (strength) {
    repMin = compound && role === "main" ? 3 : compound ? 5 : 8;
    repMax = compound && role === "main" ? 6 : compound ? 8 : 12;
    targetRir = role === "main" ? 3 : 2;
  }
  if (athletic) {
    repMin = power ? 2 : compound ? 3 : 8;
    repMax = power ? 5 : compound ? 6 : 12;
    targetRir = power ? 3 : compound ? 3 : 2;
  }
  if (hard) {
    [repMin, repMax] = fewerHardRepRange(profile, item, role);
    // Power work ends on speed/quality loss, not proximity to muscular failure.
    targetRir = power ? null : 1;
  }
  if (moderate && !power)
    targetRir = Math.max(targetRir, compound ? 3 : 2);
  if (olderAdult && !power)
    targetRir = Math.max(targetRir, compound ? 3 : 2);
  if (power) targetRir = null;
  let restSeconds = item.restSeconds;
  if (power) restSeconds = Math.max(120, restSeconds || 0);
  else if (strength && compound)
    restSeconds =
      role === "main" ? Math.max(180, restSeconds) : Math.max(120, restSeconds);
  else if (compound) restSeconds = Math.max(90, Math.min(180, restSeconds));
  else restSeconds = Math.max(60, Math.min(120, restSeconds));
  if (item.measure === "seconds")
    return {
      sets,
      repMin: item.durationRange[0],
      repMax: item.durationRange[1],
      targetRir: null,
      restSeconds,
    };
  return { sets, repMin, repMax, targetRir, restSeconds };
}
function physiquePriorityMatch(item, profile) {
  const stimulus = stimulusProfileForItem(item);
  return priorityProgrammingGroupsForProfile(profile).some(group =>
    group.source === "confirmed" &&
    group.patterns?.includes(item.pattern) &&
    group.muscles.some(muscle => stimulus[muscle] === 1),
  );
}
const PATTERN_PREFERENCES = {
  "horizontal-push": [
    "barbell-bench-press",
    "dumbbell-bench-press",
    "machine-chest-press",
    "smith-machine-bench-press",
    "assisted-dip",
    "push-up",
    "band-chest-press",
    "wide-push-up",
    "cable-chest-press",
  ],
  "chest-isolation": [
    "cable-fly",
    "low-to-high-cable-fly",
    "high-to-low-cable-fly",
    "pec-deck",
    "dumbbell-fly",
    "band-fly",
  ],
  "incline-push": [
    "incline-machine-press",
    "incline-smith-machine-press",
    "incline-dumbbell-press",
    "incline-barbell-bench-press",
    "feet-elevated-push-up",
  ],
  "horizontal-pull": [
    "chest-supported-row",
    "low-row",
    "t-bar-row",
    "machine-row",
    "seated-cable-row",
    "single-arm-cable-row",
    "one-arm-dumbbell-row",
    "barbell-row",
    "band-row",
    "prone-w-raise",
    "prone-swimmer-pull",
  ],
  "vertical-pull": [
    "lat-pulldown",
    "neutral-grip-lat-pulldown",
    "assisted-pull-up",
    "single-arm-cable-lat-pulldown",
    "pull-up",
    "chin-up",
    "neutral-grip-pull-up",
    "straight-arm-cable-pulldown",
    "band-lat-pulldown",
    "reverse-snow-angel",
    "floor-lat-pulldown",
  ],
  "vertical-push": [
    "dumbbell-shoulder-press",
    "machine-shoulder-press",
    "barbell-overhead-press",
    "pike-push-up",
    "band-overhead-press",
  ],
  squat: [
    "back-squat",
    "hack-squat",
    "pendulum-squat",
    "belt-squat",
    "leg-press",
    "smith-machine-squat",
    "front-squat",
    "goblet-squat",
    "bodyweight-squat",
  ],
  "knee-extension": ["leg-extension", "single-leg-leg-extension"],
  hinge: [
    "romanian-deadlift",
    "dumbbell-rdl",
    "single-leg-romanian-deadlift",
    "deadlift",
    "smith-machine-romanian-deadlift",
  ],
  "single-leg": [
    "single-leg-leg-press",
    "bulgarian-split-squat",
    "walking-lunge",
    "step-up",
    "split-squat",
    "reverse-lunge",
    "bodyweight-split-squat",
  ],
  "knee-flexion": [
    "seated-leg-curl",
    "lying-leg-curl",
    "standing-leg-curl",
    "leg-curl",
    "band-leg-curl",
    "hamstring-walkout",
  ],
  "hip-extension": ["hip-thrust", "back-extension-45", "glute-bridge"],
  calf: [
    "standing-calf-raise-machine",
    "seated-calf-raise",
    "leg-press-calf-raise",
    "dumbbell-calf-raise",
    "calf-raise",
  ],
  "shoulder-isolation": [
    "cable-lateral-raise",
    "lateral-raise",
    "machine-lateral-raise",
  ],
  "rear-delt": [
    "reverse-pec-deck",
    "cable-rear-delt-fly",
    "dumbbell-rear-delt-fly",
    "face-pull",
  ],
  "upper-back-pull": ["machine-high-row"],
  "elbow-flexion": [
    "cable-curl",
    "machine-preacher-curl",
    "preacher-curl",
    "incline-dumbbell-curl",
    "ez-bar-curl",
    "dumbbell-curl",
    "hammer-curl",
    "barbell-curl",
    "band-curl",
  ],
  "elbow-extension": [
    "cable-triceps-pressdown",
    "dumbbell-overhead-triceps-extension",
    "cable-overhead-triceps-extension",
    "band-triceps-pressdown",
    "close-grip-push-up",
  ],
  core: [
    "cable-crunch",
    "pallof-press",
    "reverse-crunch",
    "hanging-leg-raise",
    "plank",
    "side-plank",
  ],
  "power-lower": ["broad-jump", "squat-jump"],
  "power-upper": ["explosive-push-up"],
};
function technicalDemand(item) {
  return Number(item.technicalDifficulty) || 1;
}
export function candidateScore(
  item,
  profile,
  usedCounts = new Map(),
  pattern = item?.pattern,
  dayIndex = 0,
  role = "accessory",
  sessionItems = [],
) {
  const preference = PATTERN_PREFERENCES[pattern] || [];
  const preferenceIndex = preference.indexOf(item.id);
  const neutralModality =
    !profile.exercisePreference ||
    profile.exercisePreference === "No preference";
  const loaded =
    !item.bodyweight && item.progressionQuality === "load-and-repetition";
  let value =
    neutralModality && loaded
      ? 10
      : preferenceIndex >= 0
        ? 12 - preferenceIndex
        : 0;
  // No preference removes equipment bias, but a main back slot still benefits
  // from a stable bilateral row that is straightforward to load and progress.
  // Keep unilateral cable rows available as accessories/fallbacks rather than
  // letting the deterministic tie-break promote one to the primary row.
  if (neutralModality && role === "main" && pattern === "horizontal-pull") {
    const mainRowOrder = [
      "chest-supported-row",
      "t-bar-row",
      "machine-row",
      "low-row",
      "seated-cable-row",
      "barbell-row",
    ];
    const mainRowIndex = mainRowOrder.indexOf(item.id);
    if (mainRowIndex >= 0) value += mainRowOrder.length - mainRowIndex;
    if (item.id === "single-arm-cable-row") value -= 2;
  }
  const compoundMainPatterns = new Set([
    "horizontal-push",
    "incline-push",
    "vertical-push",
    "horizontal-pull",
    "vertical-pull",
    "squat",
    "hinge",
    "single-leg",
    "hip-extension",
  ]);
  if (loaded) value += role === "main" ? 6 : 4;
  if (
    role === "main" &&
    compoundMainPatterns.has(pattern) &&
    item.kind !== "compound"
  )
    value -= 6;
  if (
    (profile.environment === "Commercial gym" ||
      (profile.equipment || []).includes("full gym")) &&
    item.bodyweight &&
    item.kind === "isolation" &&
    ["horizontal-pull", "vertical-pull"].includes(item.pattern)
  )
    value -= 8;
  // Scoring is only a tie-breaker; protected post-conditions below guarantee
  // the material weekly effect without letting this bias distort the split.
  if (isPriorityExercise(item, profile)) value += 7;
  if (physiquePriorityMatch(item, profile)) value += 4;
  if (profile.goal === "Build muscle" && item.stability === "high") value += 4;
  // In a fully equipped gym, a cable or pec-deck fly is the more repeatable
  // default isolation. Dumbbell fly remains available for limited/home setups.
  if (
    pattern === "chest-isolation" &&
    item.id === "dumbbell-fly" &&
    profile.exercisePreference !== "Prefer free weights" &&
    (profile.environment === "Commercial gym" ||
      (profile.equipment || []).includes("full gym"))
  )
    value -= 4;
  if (
    profile.goal === "Build muscle" &&
    role === "main" &&
    (profile.priorities || []).includes("Chest") &&
    item.pattern === "incline-push"
  )
    value += 3;
  if (
    profile.exercisePreference === "Prefer free weights" &&
    item.equipment.some((entry) => ["barbell", "dumbbells"].includes(entry))
  )
    // An explicit equipment preference must outweigh the default catalog order
    // and hypertrophy stability bonus. Keep it a bounded preference: candidates
    // are still safety/equipment/experience filtered, and repeated high-fatigue
    // lifts can still lose to a suitable machine alternative.
    value += 18;
  if (
    profile.exercisePreference === "Prefer machines" &&
    item.equipment.some((entry) => ["machines", "cables"].includes(entry))
  )
    value += 5;
  if (neutralModality) {
    if (item.stability === "high") value += 1;
    if (item.stability === "low") value -= 1;
  }
  if (
    profile.goal === "Get stronger" &&
    role === "main" &&
    item.progressionQuality === "load-and-repetition"
  )
    value += 3;
  if (
    profile.goal === "Get stronger" &&
    role === "main" &&
    item.kind === "compound" &&
    item.equipment.includes("barbell")
  )
    value += 2;
  const lowerPatterns = new Set([
    "squat",
    "hinge",
    "single-leg",
    "knee-flexion",
    "hip-extension",
  ]);
  const lowerCompounds = sessionItems.filter(
    (entry) => entry?.kind === "compound" && lowerPatterns.has(entry.pattern),
  );
  const highFatigueLower = lowerCompounds.filter(
    (entry) => entry.fatigueCost === "high",
  ).length;
  if (item.pattern === 'horizontal-pull' && item.stability === 'low' &&
      lowerCompounds.some(entry => entry.pattern === 'hinge' && entry.fatigueCost === 'high')) value -= 15;
  if (Number(profile.sessionMinutes) <= 45 && item.unilateral && lowerPatterns.has(item.pattern) &&
      lowerCompounds.some(entry => entry.unilateral)) value -= 12;
  if (
    profile.goal === "Get stronger" &&
    role !== "main" &&
    lowerPatterns.has(item.pattern) &&
    lowerCompounds.length >= 2 &&
    highFatigueLower >= 2
  )
    value -=
      item.fatigueCost === "high" ? 8 : item.fatigueCost === "moderate" ? 3 : 0;
  if (profile.experience === "Beginner") value -= technicalDemand(item) * 2;
  if (profile.ageRange === "60+") {
    if (item.stability === "high") value += 2;
    if (item.fatigueCost === "high") value -= 4;
    value -= Math.max(0, technicalDemand(item) - 1);
  }
  const repeatPenalty =
    item.fatigueCost === "high" ? 14 : role === "main" ? 3 : 6;
  value -= (usedCounts.get(item.id) || 0) * repeatPenalty;
  return value + ((item.id.length + dayIndex) % 7) / 100;
}
function isPriorityExercise(item, profile) {
  if (!item) return false;
  const stimulus = stimulusProfileForExercise(item);
  return priorityProgrammingGroupsForProfile(profile).some(
    (group) =>
      (!group.patterns?.length || group.patterns.includes(item.pattern)) &&
      group.muscles.some((muscle) => stimulus[muscle] === 1),
  );
}
export function makeProgramExercise(item, profile, options = {}) {
  const p = trainingPrescription(profile, item, options.role);
  const effort = String(profile.effortStyle || "");
  const hard = effort.startsWith("Fewer hard");
  const moderate = effort.startsWith("More moderate");
  const maxSets = options.fullBodyProgramming ? Math.min(customFullBodyMaxSets(profile,options.fullBodyLight),
    item.pattern==='hinge'?customFullBodyHingeSetLimit(profile):Infinity) : hard ? 2 : moderate ? 4 : 5;
  const setCount = Math.min(
    maxSets,
    p.sets + (options.prioritySet && !hard ? 1 : 0),
  );
  return {
    id: uid("program-exercise"),
    exerciseId: item.id,
    loadRequirement: exerciseLoadRequirement(item),
    programmingRole: options.role || "accessory",
    effortMode: item.kind === "power" ? "velocity-quality" : "rir",
    requiredRole: options.requiredRole !== false,
    slotPatterns: options.slotPatterns || [item.pattern],
    sets: Array.from({ length: setCount }, () => ({
      id: uid("set"),
      weight: null,
      reps: p.repMin,
      completed: false,
      rir: null,
    })),
    repMin: p.repMin,
    repMax: p.repMax,
    targetRir: p.targetRir,
    restSeconds: p.restSeconds,
    defaultIncrement: item.increment,
    ...(options.prioritySet ? { protectedPrioritySets: 1 } : {}),
    ...(options.fullBodyBase ? { fullBodyBase:true } : {}),
  };
}
export function estimateExerciseMinutes(exercise) {
  const sets = exercise.sets.length;
  const workSeconds = sets * 45;
  const betweenSetRest = Math.max(0, sets - 1) * (exercise.restSeconds || 90);
  const warmupMinutes =
    exerciseCatalog[exercise.exerciseId]?.kind === "compound" ? 3 : 1;
  return Math.max(
    3,
    Math.ceil((workSeconds + betweenSetRest) / 60 + warmupMinutes),
  );
}
export function estimateSessionMinutes(exercises) {
  if (!exercises.length) return 0;
  const generalWarmup = 5;
  const transitions = Math.max(0, exercises.length - 1) * 2;
  return (
    generalWarmup +
    transitions +
    exercises.reduce(
      (sum, exercise) => sum + estimateExerciseMinutes(exercise),
      0,
    )
  );
}
const generatedTimingCache = new WeakMap();
export function estimateGeneratedSessionMinutes(exercises, profile = {}) {
  // Fitting revisits the same candidates many times. Cache estimates only, not
  // plans; include mutable inputs and bound each profile's cache.
  const profileKey = JSON.stringify(profile);
  let cache = generatedTimingCache.get(profile);
  if (!cache || cache.profileKey !== profileKey) {
    cache = { profileKey, values: new Map() };
    generatedTimingCache.set(profile, cache);
  }
  const key = JSON.stringify(exercises.map(row => [row.exerciseId, row.measure, row.loggingMode,
    row.repMin, row.repMax, row.failureTarget, row.restSeconds, row.supersetId,
    row.sets?.map(set => [set.weight, set.reps])]));
  if (!cache.values.has(key)) {
    if (cache.values.size >= 256) cache.values.clear();
    cache.values.set(key, generatedSessionTiming(exercises, profile, exerciseCatalog).minutes);
  }
  return cache.values.get(key);
}
export function estimateWorkoutMinutes(workout, profile = {}, program = null) {
  if (workout?.durationPlanningVersion !== DURATION_PLANNING_VERSION)
    return estimateSessionMinutes(workout?.exercises || []);
  const automaticWarmup = !workout.warmupPlan || workout.warmupPlan.mode === 'auto';
  const defaultWarmupPreference = program?.includeRecommendedWarmups == null ||
    program.includeRecommendedWarmups === (profile.recommendedWarmupsEnabled !== false);
  if (automaticWarmup && defaultWarmupPreference) return estimateGeneratedSessionMinutes(workout.exercises || [], profile);
  const timing = generatedSessionTiming(workout.exercises || [], profile, exerciseCatalog);
  const warmup = warmupForWorkout(workout, profile, program);
  return Math.ceil((timing.workSeconds + timing.restSeconds + timing.setupSeconds) / 60 + (warmup?.estimatedMinutes || 0));
}
export function roundedEstimate(minutes, step = 5) {
  const value = Number(minutes);
  const increment = Math.max(1, Number(step) || 5);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.max(increment, Math.round(value / increment) * increment);
}
// Keep the display on the correct side of the requested limit after rounding.
export function adaptationDisplayMinutes(estimatedMinutes, requestedMinutes) {
  const rounded = roundedEstimate(estimatedMinutes);
  return Number.isFinite(requestedMinutes) && requestedMinutes > 0 &&
    (estimatedMinutes > requestedMinutes) !== (rounded > requestedMinutes)
    ? Math.ceil(estimatedMinutes)
    : rounded;
}
export function createWorkoutDurationEstimator(state, source) {
  // All runtime surfaces use the same event-based timing, including imported
  // workouts. Legacy plan validation can still read its original estimator.
  const estimate = workout => estimateWorkoutMinutes({...workout, durationPlanningVersion:DURATION_PLANNING_VERSION}, state.profile, state.program);
  const fixed = (workout, base) => {
    const timing = generatedSessionTiming(workout.exercises || [], state.profile, exerciseCatalog);
    const warmup = warmupForWorkout(workout, state.profile, state.program);
    return Math.min(base * 0.65, timing.setupSeconds / 60 + (warmup?.estimatedMinutes || 0));
  };
  const saved = source?.durationCalibration;
  const calibration = saved && Number.isFinite(saved.scale) && saved.scale >= 0.55 && saved.scale <= 1.6 && Number.isInteger(saved.sampleCount) && saved.sampleCount >= 0 && saved.sampleCount <= 8
    ? saved : personalDurationCalibration(source, state.workouts, estimate, fixed);
  return { ...calibration, estimate: (workout = source) => {
    const base = estimate(workout);
    if (!calibration.sampleCount || !base) return base;
    const overhead = fixed(workout, base);
    return Math.ceil(overhead + (base - overhead) * calibration.scale);
  } };
}
export function estimatePersonalWorkoutMinutes(state, workout) {
  return createWorkoutDurationEstimator(state, workout).estimate();
}
function minimumWorkingSets(profile, exercise) {
  return Math.min(
    exercise.sets.length,
    Math.max(minimumWorkingSetsForExercise(profile, exercise), exercise.fullBodyBase?2:0) +
      Math.max(0, Number(exercise.protectedPrioritySets) || 0),
  );
}
function fullBodyDoseAllows(day, exercises, profile) {
  return !allMuscleFullBody(day?.customFocus) ||
    exercises.reduce((sum,exercise)=>sum+exercise.sets.length,0) <= customFullBodyWorkingSetLimit(profile,day.fullBodyLight) &&
    exercises.every(exercise=>exercise.sets.length <= Math.min(customFullBodyMaxSets(profile,day.fullBodyLight),
      exerciseCatalog[exercise.exerciseId]?.pattern==='hinge'?customFullBodyHingeSetLimit(profile):Infinity));
}
function orderCustomCompoundWork(exercises,profile={},fullBody=false) {
  const rank=exercise=>{
    const item=exerciseCatalog[exercise.exerciseId];
    if(item?.kind==='power')return 0;
    if(item?.kind!=='compound')return 4;
    if(technicalDemand(item)>=3 && item.fatigueCost==='high')return 1;
    if(exercise.programmingRole==='main')return 2;
    if(!fullBody && item.pattern==='vertical-push' && !(profile.priorities||[]).includes('Chest'))return 2.5;
    return item.pattern==='hip-extension'?3.5:3;
  };
  return exercises.map((exercise,index)=>({exercise,index})).sort((a,b)=>rank(a.exercise)-rank(b.exercise)||a.index-b.index).map(row=>row.exercise);
}
function generatedPlanGuidance(program,profile) {
  const notes=[],fullBody=program.days.filter(day=>allMuscleFullBody(day.customFocus));
  if(fullBody.length && Number(profile.sessionMinutes)<=30)notes.push({code:'compact-full-body',
    message:'A compact full-body plan: main movements come first. Extra muscle work is limited by your available time.'});
  if(fullBody.some(day=>day.fullBodyLight))notes.push({code:'alternating-workload',
    message:'Full-body days alternate movement emphasis. Your selected effort setting is preserved.'});
  const constraints=Object.values(program.coverageConstrained||{});
  if(constraints.length){
    const onlyTime=constraints.every(row=>row.reason==='time');
    const onlyWorkload=constraints.every(row=>row.reason==='workload-policy');
    notes.push({code:'limited-muscle-dose',message:onlyTime
      ? 'Some selected muscles receive a smaller dose within your available time. Longer sessions can allow more work.'
      : onlyWorkload ? 'Some selected muscles receive a smaller dose within the planned workload limits. More available time alone will not add extra work.'
        : 'Some selected muscles receive a smaller dose within the limits of this plan. Review your equipment, workout structure and workload settings before adding more time.'});
  }
  if(program.days.some(day=>day.durationFidelity?.reasons?.includes('full-body-workload-limit')))notes.push({code:'bounded-workload',
    message:'Your available time is a limit. Sessions stop sooner once the planned work is complete.'});
  const constrainedPriorities=Object.keys(program.priorityConstrained||{});
  if(constrainedPriorities.length)notes.push({code:'limited-priority-dose',message:
    `Your ${constrainedPriorities.join(' and ')} priorities receive less additional work within this plan's time and workload limits.`});
  if(program.days.some(day=>day.exercises.some(e=>exerciseCatalog[e.exerciseId].bodyweight &&
      exerciseCatalog[e.exerciseId].kind!=='power' && e.targetRir!=null)))notes.push({code:'bodyweight-effort',message:
    'Bodyweight difficulty varies. If the target reps feel too easy, use a harder variation or suitable resistance to match the target effort.'});
  if(profile.goal==='Athletic performance')notes.push({code:'athletic-scope',message:
    program.days.some(day=>day.exercises.some(e=>exerciseCatalog[e.exerciseId].kind==='power'))
      ? 'Strength and power foundation. Keep explosive reps crisp and stop when speed or landing quality drops; sport-specific practice is separate.'
      : 'A strength foundation for your athletic goal. Sport-specific skills, speed and conditioning are separate from these sessions.'});
  if(['General fitness','Lose fat'].includes(profile.goal))notes.push({code:'conditioning-scope',message:
    'These are your strength sessions. Walking or other aerobic activity is separate; optional conditioning takes additional time.'});
  if(program.days.some(day=>day.estimatedMinutes>=Number(profile.sessionMinutes)-1))notes.push({code:'estimated-time',message:
    'Session times are estimates. Equipment queues, setup and your pace can add time; keep the prescribed rests.'});
  return notes;
}
function fitSessionToDuration(
  exercises,
  minutes,
  profile = {},
  session = null,
) {
  const result = [...exercises];
  // The requested duration is the generation budget. Display-estimation
  // tolerance belongs in validation, not as free programming time.
  while (estimateGeneratedSessionMinutes(result, profile) > minutes || !fullBodyDoseAllows(session,result,profile)) {
    const reduciblePool = [...result]
      .reverse()
      .filter(
        (exercise) =>
          exercise.sets.length > minimumWorkingSets(profile, exercise),
      );
    const reducible =
      reduciblePool.find(
        (exercise) =>
          !isPriorityExercise(exerciseCatalog[exercise.exerciseId], profile),
      ) || reduciblePool[0];
    if (reducible) reducible.sets.pop();
    else {
      const removableCandidates = [...result.keys()].reverse().filter(
        (index) =>
          result.length > 2 &&
          requiredSessionRolesSatisfied(
            { ...session, exercises: result },
            result.filter((_, candidate) => candidate !== index),
          ),
      );
      const optionalCandidates = removableCandidates.filter(
        (index) => !result[index].requiredRole,
      );
      const removableIndex =
        optionalCandidates.find(
          (index) =>
            !isPriorityExercise(
              exerciseCatalog[result[index].exerciseId],
              profile,
            ),
        ) ?? optionalCandidates[0] ?? removableCandidates[0];
      if (removableIndex === undefined) break;
      result.splice(removableIndex, 1);
    }
  }
  return result;
}
function fitCustomSessionWithAlternatives(exercises,profile,session,allowed,usedCounts) {
  const budget=Number(profile.sessionMinutes)||45;
  const first=fitSessionToDuration(exercises,budget,profile,session);
  if(!allMuscleFullBody(session.customFocus))return first;
  const clocks=new WeakMap(),scores=new WeakMap(),singleClocks=new Map();
  const clock=rows=>{if(!clocks.has(rows))clocks.set(rows,estimateGeneratedSessionMinutes(rows,profile));return clocks.get(rows);};
  const faithful=rows=>requiredSessionRolesSatisfied(session,rows) && sessionNameMatchesExercises(session,rows);
  const valid=rows=>faithful(rows) && fullBodyDoseAllows(session,rows,profile) && clock(rows)<=budget;
  if(valid(first))return first;
  const minimumDose=first.reduce((sum,row)=>sum+minimumWorkingSets(profile,row),0);
  if(minimumDose>customFullBodyWorkingSetLimit(profile,session.fullBodyLight))return first;
  if(budget<15 || session.slots.some(slot=>slot.essential && !allowed.some(item=>slot.patterns.includes(item.pattern) &&
    (!slot.fullBodyCompound || item.kind==='compound'))))return first;
  const initialIds=first.map(e=>e.exerciseId),seen=new Set();
  let explored=0,best=first,beam=[first];
  const rank=rows=>{if(scores.has(rows))return scores.get(rows);const score=Math.max(0,clock(rows)-budget)*1000 + (faithful(rows)?0:10000) +
    rows.reduce((sum,e,index)=>sum+Number(e.exerciseId!==initialIds[index])*5,0) -
    rows.reduce((sum,e)=>sum+candidateScore(exerciseCatalog[e.exerciseId],profile,usedCounts,e.slotPatterns?.[0],0,e.programmingRole,
      rows.filter(other=>other!==e).map(other=>exerciseCatalog[other.exerciseId])),0)/100;
    scores.set(rows,score);return score;};
  const singleClock=row=>{const key=`${row.exerciseId}:${row.sets.length}`;if(!singleClocks.has(key))singleClocks.set(key,clock([row]));return singleClocks.get(key);};
  // Bounded deterministic search, only after ordinary fitting fails. No rest,
  // effort, schedule, equipment or selected-muscle requirement is relaxed.
  for(let depth=0;depth<3;depth++){
    const next=[];
    for(const rows of beam)for(const [index,current]of rows.entries()){
      const patterns=current.slotPatterns||[exerciseCatalog[current.exerciseId].pattern];
      const posterior=patterns.some(pattern=>['hinge','knee-flexion','hip-extension'].includes(pattern));
      const candidates=allowed.filter(item=>patterns.includes(item.pattern) &&
        (!current.fullBodyBase || posterior || item.kind==='compound') &&
        (profile.experience!=='Beginner'||technicalDemand(item)<=2) &&
        !rows.some((other,i)=>i!==index && other.exerciseId===item.id));
      const alternatives=candidates.map(item=>{
        const replacement=makeProgramExercise(item,profile,{role:current.programmingRole,
          requiredRole:current.requiredRole,slotPatterns:patterns,fullBodyBase:current.fullBodyBase,
          fullBodyProgramming:true,fullBodyLight:session.fullBodyLight});
        replacement.sets=replacement.sets.slice(0,Math.max(minimumWorkingSets(profile,replacement),Math.min(current.sets.length,replacement.sets.length)));
        return replacement;
      });
      const quality=[...alternatives].sort((a,b)=>candidateScore(exerciseCatalog[b.exerciseId],profile,usedCounts)-candidateScore(exerciseCatalog[a.exerciseId],profile,usedCounts)||a.exerciseId.localeCompare(b.exerciseId));
      const quick=[...alternatives].sort((a,b)=>singleClock(a)-singleClock(b)||a.exerciseId.localeCompare(b.exerciseId));
      const pool=new Map([...quality.slice(0,4),...quick.slice(0,4)].map(e=>[e.exerciseId,e]));
      for(const replacement of pool.values()){
        if(replacement.exerciseId===current.exerciseId)continue;
        const attempt=rows.map((row,i)=>i===index?replacement:row);
        const fitted=fitSessionToDuration(orderCustomCompoundWork(structuredClone(attempt),profile,true),budget,profile,session);
        const key=fitted.map(e=>`${e.exerciseId}:${e.sets.length}`).join('|');
        if(seen.has(key))continue;
        seen.add(key);explored++;
        if(rank(fitted)<rank(best))best=fitted;
        next.push(fitted);
      }
    }
    next.sort((a,b)=>rank(a)-rank(b));
    const accepted=next.find(valid);
    if(accepted){Object.defineProperty(accepted,'feasibilitySearch',{value:{explored,substitutions:accepted.filter((e,index)=>e.exerciseId!==initialIds[index]).map(e=>e.exerciseId)}});return accepted;}
    beam=next.slice(0,8);
    if(!beam.length)break;
  }
  Object.defineProperty(best,'feasibilitySearch',{value:{explored,bestAttemptMinutes:clock(best),budget}});
  return best;
}
const IDEAL_SCHEDULES = {
  2: [1, 4],
  3: [0, 2, 4],
  4: [0, 1, 3, 5],
  5: [0, 1, 3, 4, 5],
  6: [0, 1, 2, 4, 5, 6],
};
function combinations(values, count, start = 0, chosen = [], result = []) {
  if (chosen.length === count) {
    result.push([...chosen]);
    return result;
  }
  for (
    let index = start;
    index <= values.length - (count - chosen.length);
    index++
  ) {
    chosen.push(values[index]);
    combinations(values, count, index + 1, chosen, result);
    chosen.pop();
  }
  return result;
}
function selectScheduledDays(
  availableDays,
  frequency,
  profile = null,
  sessions = null,
) {
  const availableIndexes = [...new Set(availableDays)]
    .filter((day) => WEEKDAYS.includes(day))
    .map((day) => WEEKDAYS.indexOf(day))
    .sort((a, b) => a - b);
  const pool =
    availableIndexes.length >= frequency
      ? availableIndexes
      : WEEKDAYS.map((_, index) => index);
  if (pool.length === frequency) return pool.map((index) => WEEKDAYS[index]);
  const ideal = IDEAL_SCHEDULES[frequency] || pool.slice(0, frequency);
  const candidates = combinations(pool, frequency);
  const extraRecovery = ["50–59", "60+"].includes(profile?.ageRange);
  const score = (candidate) => {
    const idealDistance = candidate.reduce(
      (sum, value, index) => sum + Math.abs(value - ideal[index]),
      0,
    );
    const longRuns = candidate.reduce(
      (sum, value, index) =>
        index > 1 &&
        value - candidate[index - 1] === 1 &&
        candidate[index - 1] - candidate[index - 2] === 1
          ? sum + 1
          : sum,
      0,
    );
    const adjacentPairs = candidate.reduce((sum, value, index) => {
      const next =
        index === candidate.length - 1
          ? candidate[0] + 7
          : candidate[index + 1];
      return sum + Number(next - value === 1);
    }, 0);
    const candidateDays = candidate.map((index) => WEEKDAYS[index]);
    const sessionRecovery =
      sessions?.length === frequency
        ? recoveryPenalty(sessions, candidateDays)
        : 0;
    return (
      idealDistance +
      adjacentPairs * (extraRecovery ? 7 : 4) +
      (extraRecovery ? longRuns * 30 : 0) +
      sessionRecovery * 10
    );
  };
  return candidates
    .sort(
      (a, b) => score(a) - score(b) || a.join("").localeCompare(b.join("")),
    )[0]
    .map((index) => WEEKDAYS[index]);
}
function namedSessionFocus(day) {
  const name = String(day?.name || "").toLowerCase();
  if (/lower|legs?/.test(name)) return "lower";
  if (/push/.test(name)) return "push";
  if (/pull/.test(name)) return "pull";
  if (/upper/.test(name)) return "upper";
  if (/full body/.test(name)) return "full";
  return null;
}
export function sessionStructureKey(day) {
  if (day?.customFocus?.length) return day.customFocus.join('-');
  const name = String(day?.name || "").toLowerCase();
  if (/chest\s*(?:&|and)\s*back/.test(name)) return "chest-back";
  if (/shoulders?\s*(?:&|and)\s*arms?/.test(name)) return "shoulders-arms";
  if (/full body/.test(name)) return "full-body";
  if (/torso/.test(name)) return "torso";
  if (/limbs?/.test(name)) return "limbs";
  if (/upper/.test(name)) return "upper";
  if (/lower/.test(name)) return "lower";
  if (/push/.test(name)) return "push";
  if (/pull/.test(name)) return "pull";
  if (/legs?/.test(name)) return "legs";
  if (/chest/.test(name)) return "chest";
  if (/back|posterior/.test(name)) return "back";
  if (/shoulders?/.test(name)) return "shoulders";
  if (/arms?/.test(name)) return "arms";
  return "mixed";
}
function expandedSessionSequence(sequence, count) {
  if (!sequence?.length) return [];
  return Array.from({ length: count }, (_, index) => sequence[index % sequence.length]);
}
function orderSessionsByStructuralSequence(days, sequence) {
  const expected = expandedSessionSequence(sequence, days.length);
  if (!expected.length) return days;
  const queues = new Map();
  for (const day of days) {
    const key = day.structureKey || sessionStructureKey(day);
    if (!queues.has(key)) queues.set(key, []);
    queues.get(key).push(day);
  }
  const ordered = expected.map((key) => queues.get(key)?.shift()).filter(Boolean);
  return ordered.length === days.length ? ordered : days;
}
function structureIdForTemplate(templateId, splitPreferenceId = null) {
  if (splitPreferenceId && TRAINING_STRUCTURES[splitPreferenceId])
    return splitPreferenceId;
  if (/PPLUL|ULPPL/.test(templateId || "")) return "pplul";
  if (/PPL/.test(templateId || "")) return "push-pull-legs";
  if (/ARNOLD/.test(templateId || "")) return "arnold";
  if (/(?:^|-)UL/.test(templateId || "")) return "upper-lower";
  if (/(?:^|-)PP(?:$|-)/.test(templateId || "")) return "push-pull";
  if (/(?:^|-)TL/.test(templateId || "")) return "torso-limbs";
  if (/(?:^|-)BP/.test(templateId || "")) return "body-part";
  if (/(?:^|-)FB/.test(templateId || "")) return "full-body";
  return null;
}
function sequenceForTemplate(templateId, splitPreferenceId = null) {
  if (templateId === "T5-ULPPL")
    return ["upper", "lower", "push", "pull", "legs"];
  if (templateId === "T5-PPLUL")
    return ["push", "pull", "legs", "upper", "lower"];
  const id = structureIdForTemplate(templateId, splitPreferenceId);
  return TRAINING_STRUCTURES[id]?.canonicalSessionSequence || null;
}
function sessionFocus(day) {
  const named = namedSessionFocus(day);
  if (named) return named;
  const patterns = (day?.exercises || [])
    .map((exercise) => exerciseCatalog[exercise.exerciseId]?.pattern)
    .filter(Boolean);
  const count = (values) =>
    patterns.filter((pattern) => values.has(pattern)).length;
  const threshold = Math.max(2, Math.ceil(patterns.length / 2));
  const lower = count(
    new Set([
      "squat",
      "hinge",
      "single-leg",
      "knee-flexion",
      "hip-extension",
      "calf",
      "power-lower",
    ]),
  );
  const push = count(
    new Set([
      "horizontal-push",
      "incline-push",
      "chest-isolation",
      "vertical-push",
      "shoulder-isolation",
      "elbow-extension",
      "power-upper",
    ]),
  );
  const pull = count(
    new Set(["horizontal-pull", "vertical-pull", "elbow-flexion"]),
  );
  if (lower >= threshold) return "lower";
  if (push >= threshold && pull >= threshold) return "upper";
  if (push >= threshold) return "push";
  if (pull >= threshold) return "pull";
  return "mixed";
}
function sessionNameMatchesExercises(day, exercises = day?.exercises || []) {
  if (day?.customFocus) return customFocusSatisfied(day.customFocus, exercises.map(exercise => exerciseCatalog[exercise.exerciseId]), day.customFullBodyAccessories);
  const focus = namedSessionFocus(day);
  if (!focus || !exercises.length) return true;
  const lowerPatterns = new Set([
    "squat",
    "hinge",
    "single-leg",
    "knee-flexion",
    "hip-extension",
    "calf",
    "power-lower",
  ]);
  const pushPatterns = new Set([
    "horizontal-push",
    "incline-push",
    "chest-isolation",
    "vertical-push",
    "shoulder-isolation",
    "elbow-extension",
    "power-upper",
  ]);
  const pullPatterns = new Set([
    "horizontal-pull",
    "vertical-pull",
    "elbow-flexion",
  ]);
  const upperPatterns = new Set([...pushPatterns, ...pullPatterns]);
  const patterns = exercises
    .map((exercise) => exerciseCatalog[exercise.exerciseId]?.pattern)
    .filter(Boolean);
  const count = (set) => patterns.filter((pattern) => set.has(pattern)).length;
  const majority = Math.ceil(patterns.length / 2);
  if (focus === "push") return count(pushPatterns) >= majority;
  if (focus === "pull") return count(pullPatterns) >= majority;
  if (focus === "lower") return count(lowerPatterns) >= majority;
  if (focus === "upper") return count(upperPatterns) >= majority;
  if (focus === "full")
    return count(upperPatterns) > 0 && count(lowerPatterns) > 0;
  return true;
}
function requiredSessionRolesSatisfied(day, exercises = day?.exercises || []) {
  if (day?.customFocus) return customFocusSatisfied(day.customFocus, exercises.map(exercise => exerciseCatalog[exercise.exerciseId]), day.customFullBodyAccessories);
  const focus = namedSessionFocus(day);
  if (!focus || !exercises.length) return true;
  const patterns = new Set(
    exercises
      .map((exercise) => exerciseCatalog[exercise.exerciseId]?.pattern)
      .filter(Boolean),
  );
  const has = (values) => values.some((value) => patterns.has(value));
  if (focus === "pull")
    return has(["horizontal-pull"]) && has(["vertical-pull"]);
  if (focus === "push")
    return has(["horizontal-push", "incline-push"]) && has(["vertical-push"]);
  if (focus === "lower")
    return (
      has(["squat", "single-leg"]) &&
      has(["hinge", "knee-flexion", "hip-extension"])
    );
  if (focus === "upper")
    return (
      has(["horizontal-push", "incline-push", "vertical-push"]) &&
      has(["horizontal-pull", "vertical-pull"])
    );
  if (focus === "full")
    return (
      has(["horizontal-push", "incline-push", "vertical-push"]) &&
      has(["horizontal-pull", "vertical-pull"]) &&
      has(["squat", "single-leg"]) &&
      has(["hinge", "knee-flexion", "hip-extension"])
    );
  return true;
}
function programQualityErrors(program) {
  const errors = [];
  const interchangeableCompoundPatterns = new Set([
    "horizontal-push",
    "vertical-push",
    "horizontal-pull",
    "vertical-pull",
  ]);
  for (const day of program.days || []) {
    const ids = (day.exercises || [])
      .map((exercise) => exercise.exerciseId)
      .filter(Boolean);
    const compoundsByPattern = new Map();
    for (const id of ids) {
      const exercise = exerciseCatalog[id];
      if (
        !exercise ||
        exercise.kind !== "compound" ||
        !interchangeableCompoundPatterns.has(exercise.pattern)
      )
        continue;
      const existing = compoundsByPattern.get(exercise.pattern);
      if (existing)
        errors.push(
          `${day.weekday} contains redundant compound exercises for the same ${exercise.pattern} movement pattern: ${existing.name} and ${exercise.name}. Keep one and use the slot for a different training purpose.`,
        );
      else compoundsByPattern.set(exercise.pattern, exercise);
    }
    if (!sessionNameMatchesExercises(day))
      errors.push(
        `${day.weekday} is named ${day.name}, but its exercises do not match that session focus.`,
      );
  }
  return errors;
}
function recoveryPenalty(days, scheduledDays) {
  let penalty = 0;
  const focusPenalty = (previous, current, gap) => {
    if (previous === current && previous !== "mixed")
      return ["lower", "upper", "full"].includes(previous) ? 4 : 2;
    if (previous === "full" || current === "full") return 2;
    if (
      (previous === "upper" && ["push", "pull"].includes(current)) ||
      (current === "upper" && ["push", "pull"].includes(previous))
    )
      return 1;
    return 0;
  };
  for (let first = 0; first < days.length; first++)
    for (let second = first + 1; second < days.length; second++) {
      const distance = Math.abs(
        WEEKDAYS.indexOf(scheduledDays[second]) -
          WEEKDAYS.indexOf(scheduledDays[first]),
      );
      const gap = Math.min(distance, 7 - distance);
      if (gap > 2) continue;
      const raw = focusPenalty(
        sessionFocus(days[first]),
        sessionFocus(days[second]),
        gap,
      );
      // Consecutive sessions with the same training focus are materially worse
      // than repeating that focus after a full day off. Weight that distinction
      // strongly so the optimizer never "improves" a week by clustering overlap.
      penalty += gap === 1 ? raw * 2 : raw >= 4 ? 1 : raw ? 0.5 : 0;
    }
  return penalty;
}
function overlapRelationship(previousKey, currentKey) {
  if (previousKey === "full-body" && currentKey === "full-body")
    return "full-body-to-full-body";
  if (previousKey === currentKey && ["upper", "lower"].includes(currentKey))
    return `${currentKey}-to-${currentKey}`;
  if (["push", "pull"].includes(previousKey) && currentKey === "upper")
    return `${previousKey}-to-upper`;
  if (previousKey === "legs" && currentKey === "lower")
    return "legs-to-lower";
  if (previousKey === "chest-back" && currentKey === "shoulders-arms")
    return "chest-back-to-shoulders-arms";
  return null;
}
function weekdayGap(previous, current) {
  return (
    (WEEKDAYS.indexOf(current) - WEEKDAYS.indexOf(previous) + 7) % 7
  );
}
function adaptConsecutiveSessionRecovery(days, profile) {
  if (days.length < 2) return days;
  const adjusted = days.map((day) => ({
    ...day,
    exercises: day.exercises.map((exercise) => ({
      ...exercise,
      sets: exercise.sets.map((set) => ({ ...set })),
    })),
  }));
  const volumePolicy = profile.goal === "Build muscle" ? hypertrophyVolumeTargets(profile) : null;
  const priorityMuscles = priorityStimulusMusclesForProfile(profile);
  const priorityMuscle = muscle => priorityMuscles.has(muscle);
  for (let index = 0; index < adjusted.length; index++) {
    const previous = adjusted[(index - 1 + adjusted.length) % adjusted.length];
    const current = adjusted[index];
    if (weekdayGap(previous.weekday, current.weekday) !== 1) continue;
    // Prefer a comparable lower-body movement over repeating the very same
    // demanding lift on adjacent days. This is a soft choice, not a rest rule.
    if(allMuscleFullBody(current.customFocus))for(const [exerciseIndex,exercise]of current.exercises.entries()){
      const original=exerciseCatalog[exercise.exerciseId];
      if(!['squat','hinge','single-leg'].includes(original.pattern) || original.fatigueCost!=='high' ||
         !previous.exercises.some(e=>e.exerciseId===exercise.exerciseId))continue;
      const context=current.exercises.filter(e=>e!==exercise).map(e=>exerciseCatalog[e.exerciseId]);
      const candidates=Object.values(exerciseCatalog).filter(item=>item.pattern===original.pattern &&
        isExerciseAutoGeneratable(item,profile) && (!exercise.fullBodyBase || !item.unilateral) &&
        !current.exercises.some(e=>e.exerciseId===item.id) && !previous.exercises.some(e=>e.exerciseId===item.id) &&
        (profile.experience!=='Beginner'||technicalDemand(item)<=2))
        .sort((a,b)=>candidateScore(b,profile,new Map(),b.pattern,index,exercise.programmingRole,context)-
          candidateScore(a,profile,new Map(),a.pattern,index,exercise.programmingRole,context)||a.id.localeCompare(b.id));
      for(const item of candidates){
        if(candidateScore(item,profile,new Map(),item.pattern,index,exercise.programmingRole,context)<
           candidateScore(original,profile,new Map(),original.pattern,index,exercise.programmingRole,context)-8)break;
        const replacement={...exercise,exerciseId:item.id,loadRequirement:exerciseLoadRequirement(item),defaultIncrement:item.increment};
        const next=current.exercises.map((e,i)=>i===exerciseIndex?replacement:e);
        if(!fullBodyDoseAllows(current,next,profile) || !sessionNameMatchesExercises(current,next) ||
           !requiredSessionRolesSatisfied(current,next) || estimateGeneratedSessionMinutes(next,profile)>Number(profile.sessionMinutes))continue;
        current.exercises=next;break;
      }
    }
    const relationship = overlapRelationship(
      previous.structureKey || sessionStructureKey(previous),
      current.structureKey || sessionStructureKey(current),
    );
    if (!relationship) continue;
    const previousVolume = fractionalVolumeForExercises(previous.exercises);
    const weeklyVolume = volumePolicy ? weeklyStimulusVolume({ days: adjusted }) : null;
    const reducible = current.exercises
      .map((exercise, exerciseIndex) => ({
        exercise,
        exerciseIndex,
        overlap: Object.entries(stimulusProfileForExercise(exercise.exerciseId))
          .reduce((sum, [muscle, credit]) => sum + (previousVolume[muscle] ? credit : 0), 0),
      }))
      .filter(entry => entry.overlap > 0 && entry.exercise.sets.length > minimumWorkingSets(profile, entry.exercise))
      .filter(entry => !volumePolicy || Object.entries(stimulusProfileForExercise(entry.exercise.exerciseId)).every(
        ([muscle, credit]) => (weeklyVolume[muscle] || 0) - credit >=
          (priorityMuscle(muscle) ? volumePolicy[muscle]?.target : volumePolicy[muscle]?.floor),
      ))
      .sort((a, b) => b.overlap - a.overlap || b.exerciseIndex - a.exerciseIndex || a.exercise.exerciseId.localeCompare(b.exercise.exerciseId))[0];
    if (!reducible) continue;
    reducible.exercise.sets.pop();
    current.recoveryAdjustment = {
      relationship,
      strategy: "reduced-overlap-volume",
      previousWeekday: previous.weekday,
    };
    current.estimatedMinutes = estimateGeneratedSessionMinutes(current.exercises, profile);
  }
  return adjusted;
}

function balanceCustomLowerAccessories(program,profile,allowed) {
  if(profile.goal!=='Build muscle'||isFewerHardSets(profile))return;
  for(const day of program.days){
    if(!day.customFocus || allMuscleFullBody(day.customFocus) || !sessionSupportsStimulus(day,'Quads'))continue;
    const knee=day.exercises.filter(e=>stimulusProfileForExercise(e.exerciseId).Quads===1);
    const posterior=day.exercises.filter(e=>['knee-flexion','hip-extension'].includes(exerciseCatalog[e.exerciseId].pattern));
    if(knee.reduce((s,e)=>s+e.sets.length,0)>4 || posterior.length<2 ||
       posterior.reduce((s,e)=>s+e.sets.length,0)<7 || day.exercises.length>=8)continue;
    const item=allowed.find(item=>item.pattern==='knee-extension'&&!day.exercises.some(e=>e.exerciseId===item.id));
    if(!item || !customFocusPatterns(day.customFocus).includes(item.pattern))continue;
    const addition=makeProgramExercise(item,profile,{requiredRole:false});
    addition.sets=addition.sets.slice(0,minimumWorkingSets(profile,addition));
    const next=day.exercises.map(e=>posterior.includes(e)&&e.sets.length>minimumWorkingSets(profile,e)
      ? {...e,sets:e.sets.slice(0,-1)}:e);
    next.push(addition);
    if(estimateGeneratedSessionMinutes(next,profile)>Number(profile.sessionMinutes) || !sessionNameMatchesExercises(day,next) ||
       !requiredSessionRolesSatisfied(day,next))continue;
    day.exercises=orderCustomCompoundWork(next,profile);day.estimatedMinutes=estimateGeneratedSessionMinutes(day.exercises,profile);
  }
}

function balanceCustomBackPlanes(program,profile,allowed) {
  const candidates=allowed.filter(item=>item.pattern==='vertical-pull' && item.kind==='compound')
    .sort((a,b)=>candidateScore(b,profile)-candidateScore(a,profile)||a.id.localeCompare(b.id));
  const policies=profile.goal==='Build muscle'?hypertrophyVolumeTargets(profile):{};
  for(const day of program.days){
    if(!day.customFocus || allMuscleFullBody(day.customFocus) ||
       !day.exercises.some(e=>exerciseCatalog[e.exerciseId].pattern==='horizontal-pull') ||
       day.exercises.some(e=>exerciseCatalog[e.exerciseId].pattern==='vertical-pull' && exerciseCatalog[e.exerciseId].kind==='compound'))continue;
    const index=day.exercises.findIndex(e=>e.exerciseId==='straight-arm-cable-pulldown');
    if(index<0)continue;
    const before=weeklyStimulusVolume(program);
    let accepted=null;
    for(const item of candidates){
      const replacement=makeProgramExercise(item,profile,{requiredRole:day.exercises[index].requiredRole});
      const next=day.exercises.map((e,i)=>i===index?replacement:{...e,sets:[...e.sets]});
      for(let guard=0;guard<8;guard++){
        if(estimateGeneratedSessionMinutes(next,profile)<=Number(profile.sessionMinutes))break;
        const donors=next.filter(e=>!isPriorityExercise(exerciseCatalog[e.exerciseId],profile) && e!==replacement &&
          e.sets.length>minimumWorkingSets(profile,e)).sort((a,b)=>
            Number(exerciseCatalog[b.exerciseId].kind==='isolation')-Number(exerciseCatalog[a.exerciseId].kind==='isolation') ||
            Number(a.requiredRole)-Number(b.requiredRole));
        const source=donors.find(e=>{
          const trial={...program,days:program.days.map(d=>d===day?{...day,exercises:next.map(row=>row===e?{...row,sets:row.sets.slice(0,-1)}:row)}:d)};
          const volume=weeklyStimulusVolume(trial);
          return Object.entries(policies).every(([muscle,policy])=>(volume[muscle]||0)>=Math.min(before[muscle]||0,policy.floor));
        });
        if(!source)break;
        source.sets.pop();
      }
      const proposedVolume=weeklyStimulusVolume({...program,days:program.days.map(d=>d===day?{...day,exercises:next}:d)});
      if(Object.entries(policies).some(([muscle,policy])=>(proposedVolume[muscle]||0)>policy.hardCap))continue;
      if(estimateGeneratedSessionMinutes(next,profile)<=Number(profile.sessionMinutes) &&
         sessionNameMatchesExercises(day,next) && requiredSessionRolesSatisfied(day,next)){accepted=next;break;}
    }
    if(accepted){day.exercises=orderCustomCompoundWork(accepted,profile);day.estimatedMinutes=estimateGeneratedSessionMinutes(day.exercises,profile);}
  }
}
function repairProgramSchedule(program) {
  if (!program || !Array.isArray(program.days) || program.days.length < 2)
    return program;
  if (program.source === "ai-import" || program.scheduleOrderEdited === true) return program;
  const chronological = [...program.days].sort(
    (a, b) => WEEKDAYS.indexOf(a.weekday) - WEEKDAYS.indexOf(b.weekday),
  );
  const scheduledDays = chronological.map((day) => day.weekday);
  const sequence =
    program.trainingStructure?.userRequestedSequence ||
    program.trainingStructure?.canonicalSessionSequence ||
    sequenceForTemplate(program.templateId, program.splitPreference?.id);
  const arranged = orderSessionsByStructuralSequence(chronological, sequence);
  if (arranged.every((day, index) => day === chronological[index]))
    return program;
  return {
    ...program,
    version: Math.max(2, Number(program.version) || 1),
    days: arranged.map((day, index) => ({
      ...day,
      weekday: scheduledDays[index],
    })),
  };
}
function prioritySetBudgets(profile) {
  const frequency = Math.max(2, Math.min(6, Number(profile.daysPerWeek) || 3));
  const bonus =
    profile.goal === "Build muscle" ? (frequency >= 5 ? 3 : 2) : 2;
  return new Map(priorityProgrammingGroupsForProfile(profile).map((group, index) => [
    `${group.source}:${group.key}:${index}`,
    { ...group, remaining: bonus },
  ]));
}
function takePrioritySet(item, budgets) {
  const stimulus = stimulusProfileForExercise(item);
  const priority = [...budgets.entries()].find(([, group]) =>
    group.remaining > 0 &&
    (!group.patterns?.length || group.patterns.includes(item.pattern)) &&
    group.muscles.some(muscle => stimulus[muscle] === 1),
  );
  if (!priority) return false;
  priority[1].remaining -= 1;
  return true;
}
const upperMovementFamily = (pattern) =>
  [
    "horizontal-push",
    "incline-push",
    "chest-isolation",
    "vertical-push",
    "shoulder-isolation",
    "elbow-extension",
    "power-upper",
  ].includes(pattern)
    ? "push"
    : [
          "horizontal-pull",
          "vertical-pull",
          "upper-back-pull",
          "rear-delt",
          "elbow-flexion",
        ].includes(pattern)
      ? "pull"
      : null;
function sequenceMixedUpperExercises(exercises, session, profile) {
  // A soft default for mixed upper sessions. Dedicated body-part, Push, Pull and
  // Arnold sessions keep their authored grouping, where repeated targets may be intentional.
  if (!/^(upper|torso)\b/i.test(session?.name || "") || exercises.length < 3)
    return exercises;
  const remaining = exercises.map((exercise, index) => ({
    exercise,
    index,
    item: exerciseCatalog[exercise.exerciseId],
  }));
  if (
    !remaining.some(
      (row) => upperMovementFamily(row.item?.pattern) === "push",
    ) ||
    !remaining.some((row) => upperMovementFamily(row.item?.pattern) === "pull")
  )
    return exercises;
  const ordered = [remaining.shift()];
  while (remaining.length) {
    const previous = ordered.at(-1);
    const previousFamily = upperMovementFamily(previous.item?.pattern);
    const previousPrimary = previous.item?.muscles?.[0];
    const ranked = remaining
      .map((row, remainingIndex) => {
        const family = upperMovementFamily(row.item?.pattern);
        const sameFamily = family && family === previousFamily;
        const samePrimary =
          row.item?.muscles?.[0] && row.item.muscles[0] === previousPrimary;
        const priority = (profile.priorities || []).includes(
          row.item?.muscles?.[0],
        );
        const score =
          row.index * 4 +
          Number(sameFamily) * 20 +
          Number(samePrimary) * 12 -
          Number(row.exercise.programmingRole === "main") * 3 -
          Number(priority) * 2;
        return { row, remainingIndex, score };
      })
      .sort((a, b) => a.score - b.score || a.row.index - b.row.index);
    const [next] = remaining.splice(ranked[0].remainingIndex, 1);
    ordered.push(next);
  }
  return ordered.map((row) => row.exercise);
}
function resolveTemplateSession(
  session,
  profile,
  allowed,
  usedCounts,
  dayIndex,
  budgets,
) {
  const exercises = [];
  const selected = new Set();
  let slots = session.slots.map((definition) => ({
    ...definition,
    patterns: [...definition.patterns],
  }));
  if (profile.goal === "Athletic performance" && !session.customFocus) {
    const lower = /lower|legs|full body/i.test(session.name);
    const upper = /upper|push/i.test(session.name);
    if (lower || upper)
      slots = [
        slot(lower ? "power-lower" : "power-upper", { role: "power" }),
        ...slots,
      ];
  }
  const chestHypertrophyPriority =
    profile.goal === "Build muscle" &&
    (profile.priorities || []).includes("Chest");
  if (
    chestHypertrophyPriority &&
    /^Push$/i.test(session.name) &&
    slots.filter((definition) => definition.patterns.some((pattern) =>
      ["horizontal-push", "incline-push"].includes(pattern))).length < 2
  ) {
    const firstChest = slots.findIndex((definition) =>
      definition.patterns.some((pattern) =>
        ["horizontal-push", "incline-push"].includes(pattern),
      ),
    );
    if (firstChest >= 0)
      slots.splice(
        firstChest + 1,
        0,
        slot("horizontal-push", { essential: false }),
      );
  }
  if (
    chestHypertrophyPriority &&
    /^Upper(?:\s+[ABC])?$/i.test(session.name) &&
    slots.filter((definition) =>
      definition.patterns.some((pattern) =>
        ["horizontal-push", "incline-push", "chest-isolation"].includes(
          pattern,
        ),
      ),
    ).length < 2
  ) {
    const firstChest = slots.findIndex((definition) =>
      definition.patterns.some((pattern) =>
        ["horizontal-push", "incline-push"].includes(pattern),
      ),
    );
    if (firstChest >= 0)
      slots.splice(
        firstChest + 1,
        0,
        slot("chest-isolation", { essential: false }),
      );
  }
  if (
    profile.goal === "Build muscle" &&
    (profile.priorities || []).includes("Back") &&
    /^Pull$/i.test(session.name) &&
    !slots.some((definition) => definition.patterns.includes("upper-back-pull"))
  ) {
    const lastPull = slots.findLastIndex((definition) => definition.patterns.some(
      (pattern) => ["horizontal-pull", "vertical-pull"].includes(pattern),
    ));
    if (lastPull >= 0) slots.splice(lastPull + 1, 0, slot("upper-back-pull", { essential: false }));
  }
  // Weekly balancing decides whether optional chest work is useful. Deleting it
  // here previously underdosed Balanced push work while retaining every pull.
  if (chestHypertrophyPriority) {
    const firstChest = slots.findIndex((definition) =>
      definition.patterns.some((pattern) =>
        ["horizontal-push", "incline-push"].includes(pattern),
      ),
    );
    const secondChest = slots.findIndex(
      (definition, index) =>
        index > firstChest &&
        !definition.essential &&
        definition.patterns.some((pattern) =>
          ["horizontal-push", "incline-push"].includes(pattern),
        ),
    );
    if (firstChest >= 0 && secondChest > firstChest + 1) {
      const [secondaryPress] = slots.splice(secondChest, 1);
      slots.splice(firstChest + 1, 0, secondaryPress);
    }
  }
  const hasDedicatedInclineSlot = slots.some(
    (definition) =>
      definition.patterns.includes("incline-push") &&
      !definition.patterns.includes("horizontal-push"),
  );
  const hasDedicatedSingleLegSlot=slots.some(definition=>definition.patterns.length===1 && definition.patterns[0]==='single-leg');
  for (const definition of slots) {
    const patterns =
      chestHypertrophyPriority &&
      !hasDedicatedInclineSlot &&
      definition.role === "main" &&
      definition.patterns.includes("horizontal-push")
        ? [...new Set([...definition.patterns, "incline-push"])]
        : definition.patterns;
    const interchangeable = new Set([
      "horizontal-push",
      "vertical-push",
      "horizontal-pull",
      "vertical-pull",
      "squat",
      "hinge",
    ]);
    const usedCompoundPatterns = new Set(
      exercises
        .map((exercise) => exerciseCatalog[exercise.exerciseId])
        .filter(
          (item) =>
            item?.kind === "compound" && interchangeable.has(item.pattern),
        )
        .map((item) => item.pattern),
    );
    if (
      !definition.essential &&
      patterns.every((pattern) => usedCompoundPatterns.has(pattern))
    )
      continue;
    let candidates = allowed.filter(
      (item) =>
        !selected.has(item.id) &&
        (!definition.fullBodyCompound || item.kind === 'compound') &&
        patterns.includes(item.pattern) &&
        !(patterns.length===1 && patterns[0]==='vertical-pull' && item.kind!=='compound') &&
        !(item.kind === "compound" && usedCompoundPatterns.has(item.pattern)) &&
        (profile.experience !== "Beginner" || technicalDemand(item) <= 2),
    );
    if (session.fullBodyProgramming) {
      if (definition.fullBodyBase && patterns.includes('hinge') && profile.exercisePreference==='Prefer machines') {
        const supported=candidates.filter(item=>item.equipment.some(key=>['machines','cables'].includes(key)));
        if(supported.length)candidates=supported;
      }
      if (definition.preferredPatterns?.length) {
        const preferred=candidates.filter(item=>definition.preferredPatterns.includes(item.pattern));
        if(preferred.length)candidates=preferred;
      }
      if (definition.fullBodyBase) {
        const bilateral=candidates.filter(item=>!item.unilateral);
        if(bilateral.length)candidates=bilateral;
      }
      if (definition.fullBodyBase && (session.fullBodyLight || profile.experience==='Beginner')) {
        const stable=candidates.filter(item=>item.stability==='high' && technicalDemand(item)<=2 && item.fatigueCost!=='high');
        if(stable.length)candidates=stable;
      }
      if(definition.fullBodyBase){
        const manageable=candidates.filter(item=>technicalDemand(item)<=2);
        if(manageable.length)candidates=manageable;
      }
      if (definition.role==='main' && profile.goal==='Get stronger' && profile.experience!=='Beginner' && profile.exercisePreference!=='Prefer machines') {
        const barbell=candidates.filter(item=>item.kind==='compound' && item.equipment.includes('barbell'));
        if(barbell.length)candidates=barbell;
      }
    }
    const externallyLoadable = candidates.filter(
      (item) =>
        !item.bodyweight && item.progressionQuality === "load-and-repetition",
    );
    if (externallyLoadable.length) candidates = externallyLoadable;
    const sessionItems = exercises
      .map((exercise) => exerciseCatalog[exercise.exerciseId])
      .filter(Boolean);
    const chosen = [...candidates].sort(
      (a, b) =>
        (Number(a.unilateral && patterns.includes('hinge') && hasDedicatedSingleLegSlot)-
         Number(b.unilateral && patterns.includes('hinge') && hasDedicatedSingleLegSlot))*16 +
        candidateScore(
          b,
          profile,
          usedCounts,
          b.pattern,
          dayIndex,
          definition.role,
          sessionItems,
        ) -
          candidateScore(
            a,
            profile,
            usedCounts,
            a.pattern,
            dayIndex,
            definition.role,
            sessionItems,
          ) || a.name.localeCompare(b.name),
    )[0];
    if (!chosen) continue;
    const prioritySet =
      isPriorityExercise(chosen, profile) && takePrioritySet(chosen, budgets);
    exercises.push(
      makeProgramExercise(chosen, profile, {
        role: definition.role,
        // Full-body priorities are allocated across the whole week below.
        // A local bonus must not become an impossible protected minimum.
        prioritySet:prioritySet && !session.fullBodyProgramming,
        requiredRole: definition.essential,
        slotPatterns: patterns,
        fullBodyBase:definition.fullBodyBase,
        fullBodyProgramming:session.fullBodyProgramming,
        fullBodyLight:session.fullBodyLight,
      }),
    );
    selected.add(chosen.id);
    usedCounts.set(chosen.id, (usedCounts.get(chosen.id) || 0) + 1);
  }
  return session.customFocus ? orderCustomCompoundWork(exercises,profile,allMuscleFullBody(session.customFocus))
    : sequenceMixedUpperExercises(exercises, session, profile);
}
export function stimulusProfileForExercise(itemOrId) {
  const item = typeof itemOrId === "string" ? exerciseCatalog[itemOrId] : itemOrId;
  return stimulusProfileForItem(item);
}

export function weeklyStimulusVolume(program) {
  return accumulateStimulus(
    (program?.days || []).flatMap(day => day.exercises || []),
    exerciseId => exerciseCatalog[exerciseId],
  );
}

export const weeklyFractionalVolume = weeklyStimulusVolume;
export function weeklyDirectVolume(program) {
  const volume = {
    Chest: 0,
    Back: 0,
    Shoulders: 0,
    Biceps: 0,
    Triceps: 0,
    Quads: 0,
    Hamstrings: 0,
    Glutes: 0,
    Core: 0,
    Calves: 0,
  };
  for (const exercise of (program?.days || []).flatMap(
    (day) => day.exercises || [],
  )) {
    const item = exerciseCatalog[exercise.exerciseId];
    if (!item) continue;
    const sets = (exercise.sets || []).filter(
      (set) => set.planned !== false && !set.added,
    ).length;
    if (
      ["horizontal-push", "incline-push", "chest-isolation"].includes(
        item.pattern,
      )
    )
      volume.Chest += sets;
    if (
      ["horizontal-pull", "vertical-pull", "upper-back-pull"].includes(
        item.pattern,
      )
    )
      volume.Back += sets;
    if (
      ["vertical-push", "shoulder-isolation", "rear-delt"].includes(
        item.pattern,
      )
    )
      volume.Shoulders += sets;
    if (item.pattern === "elbow-flexion") volume.Biceps += sets;
    if (item.pattern === "elbow-extension") volume.Triceps += sets;
    if (["squat", "single-leg", "knee-extension"].includes(item.pattern))
      volume.Quads += sets;
    if (["hinge", "knee-flexion"].includes(item.pattern))
      volume.Hamstrings += sets;
    if (["hip-extension", "single-leg"].includes(item.pattern))
      volume.Glutes += sets;
    if (item.pattern === "core") volume.Core += sets;
    if (item.pattern === "calf") volume.Calves += sets;
  }
  return Object.fromEntries(
    Object.entries(volume).map(([muscle, sets]) => [
      muscle,
      Number(sets.toFixed(1)),
    ]),
  );
}
function fractionalVolumeForExercises(exercises) {
  return accumulateStimulus(exercises, exerciseId => exerciseCatalog[exerciseId]);
}
export function programWarnings(program, profile = {}) {
  const warnings = [];
  for (const day of program?.days || []) {
    const volume = fractionalVolumeForExercises(day.exercises);
    for (const [muscle, sets] of Object.entries(volume))
      if (sets > 8)
        warnings.push({
          code: sets > 10 ? "very_high_session_volume" : "high_session_volume",
          day: day.weekday,
          muscle,
          message: `${muscle} receives ${sets} fractional sets in one session.`,
        });
    if ((day.exercises || []).length > 8)
      warnings.push({
        code: "session_complexity",
        day: day.weekday,
        message: `${day.name} contains more than eight exercises.`,
      });
    if (
      profile.experience === "Beginner" &&
      (day.exercises || []).some(
        (exercise) =>
          exerciseCatalog[exercise.exerciseId]?.kind === "compound" &&
          exercise.targetRir === 0,
      )
    )
      warnings.push({
        code: "beginner_failure_compound",
        day: day.weekday,
        message: "A beginner compound is prescribed at 0 RIR.",
      });
  }
  const chronological = [...(program?.days || [])].sort(
    (a, b) => WEEKDAYS.indexOf(a.weekday) - WEEKDAYS.indexOf(b.weekday),
  );
  for (let index = 0; index < chronological.length; index++) {
    const current = chronological[index];
    const next = chronological[(index + 1) % chronological.length];
    if (!next) continue;
    const gap =
      (WEEKDAYS.indexOf(next.weekday) - WEEKDAYS.indexOf(current.weekday) + 7) %
      7;
    if (gap !== 1) continue;
    const a = fractionalVolumeForExercises(current.exercises);
    const b = fractionalVolumeForExercises(next.exercises);
    const overlap = Object.keys(a).reduce(
      (sum, muscle) => sum + Math.min(a[muscle], b[muscle] || 0),
      0,
    );
    if (overlap >= 4)
      warnings.push({
        code: "adjacent_overlap",
        day: next.weekday,
        message: `${current.name} and ${next.name} share ${Number(overlap.toFixed(1))} fractional sets across adjacent days.`,
      });
  }
  return warnings;
}
function initialVolumeCeiling(profile) {
  if (profile.goal === "General fitness") return 8;
  if (profile.goal === "Build muscle")
    return profile.experience === "Beginner"
      ? 14
      : profile.experience === "Advanced"
        ? 20
        : 18;
  if (profile.goal === "Lose fat")
    return profile.experience === "Beginner" ? 10 : 14;
  return profile.goal === "Athletic performance" ? 14 : 16;
}

export function hypertrophyVolumeTargets(profile = {}) {
  return hypertrophyTargetsForProfile(profile);
}

function sessionSupportsStimulus(day, muscle) {
  if (day.customFocus) return customFocusGroups(day.customFocus).some(group => group.includes(muscle));
  const key = day.structureKey || sessionStructureKey(day);
  if (["Chest", "AnteriorDelts", "LateralDelts", "Triceps"].includes(muscle))
    return ["push", "upper", "full-body", "chest", "shoulders", "arms", "chest-back", "shoulders-arms", "torso"].includes(key);
  if (["Back", "Biceps", "RearDelts"].includes(muscle))
    return ["pull", "upper", "full-body", "back", "arms", "chest-back", "shoulders-arms", "torso"].includes(key);
  if (["Quads", "Hamstrings", "Glutes", "Calves"].includes(muscle))
    return ["legs", "lower", "full-body", "limbs"].includes(key);
  return muscle === "Core";
}

function refreshHypertrophyCoverage(program, profile) {
  if (profile.goal !== "Build muscle") return program;
  const allTargets = hypertrophyVolumeTargets(profile);
  const selectedMuscles=program.days.every(day=>day.customFocus?.length)
    ? new Set(program.days.flatMap(day=>customFocusGroups(day.customFocus).flat())) : null;
  const targets=Object.fromEntries(Object.entries(allTargets).filter(([muscle])=>!selectedMuscles || selectedMuscles.has(muscle)));
  const volume = weeklyStimulusVolume(program);
  program.volumeTargets = targets;
  program.coverageConstrained = Object.fromEntries(Object.entries(targets)
    .filter(([muscle, policy]) => (volume[muscle] || 0) < policy.floor)
    .map(([muscle, policy]) => [muscle, {
      actual: volume[muscle] || 0,
      floor: policy.floor,
      reason: coverageConstraintReason(program,profile,muscle),
    }]));
  return program;
}

function coverageConstraintReason(program,profile,muscle) {
  const recorded=program.coverageConstraintReasons?.[muscle] || 'time';
  if(recorded!=='time')return recorded;
  // Probe a useful increment without changing the plan. Spare clock time does
  // not explain a blocked increment when the actual limit is programming dose.
  for(const day of program.days.filter(day=>allMuscleFullBody(day.customFocus))){
    for(const exercise of day.exercises){
      if(!(stimulusProfileForExercise(exerciseCatalog[exercise.exerciseId])[muscle]>0))continue;
      const next=day.exercises.map(row=>row!==exercise?row:{...row,sets:[...row.sets,{...row.sets.at(-1)}]});
      if(estimateGeneratedSessionMinutes(next,profile)<=Number(profile.sessionMinutes||45) && !fullBodyDoseAllows(day,next,profile))return 'workload-policy';
    }
  }
  return recorded;
}

function rebalanceHypertrophyFloors(program, profile, allowed = [], usedCounts = new Map()) {
  if (profile.goal !== "Build muscle") return program;
  const targets = hypertrophyVolumeTargets(profile);
  const fixedTwoSetPolicy = String(profile.effortStyle || "").startsWith("Fewer hard");
  const priorityMuscles = priorityStimulusMusclesForProfile(profile);
  const isPriorityMuscle = muscle => priorityMuscles.has(muscle);
  const majorMuscles = ["Chest", "Back", "Quads", "Hamstrings", "Glutes"];
  let volume = weeklyStimulusVolume(program);
  const mutationWithinVolumePolicy = ({
    addItem = null,
    addSets = 0,
    removeItem = null,
    removeSets = 0,
    protectTargets = [],
  } = {}) => {
    const added = addItem ? stimulusProfileForExercise(addItem) : {};
    const removed = removeItem ? stimulusProfileForExercise(removeItem) : {};
    return stimulusMutationPreservesPolicy({
      volume,
      targets,
      addProfile: added,
      addSets,
      removeProfile: removed,
      removeSets,
      protectedTargetMuscles: protectTargets,
      priorityMuscles: Object.keys(targets).filter(isPriorityMuscle),
    });
  };
  const muscleOrder = Object.keys(targets).sort((a, b) => Number(!majorMuscles.includes(a)) - Number(!majorMuscles.includes(b)) || a.localeCompare(b));
  for (const threshold of ["floor", "target"]) {
  for (const muscle of muscleOrder) {
    const desiredVolume = targets[muscle][threshold];
    let guard = 0;
    while ((volume[muscle] || 0) < desiredVolume && guard++ < 12) {
      const candidates = fixedTwoSetPolicy ? [] : program.days.flatMap((day, dayIndex) => day.exercises.map((exercise, exerciseIndex) => ({ day, dayIndex, exercise, exerciseIndex, item: exerciseCatalog[exercise.exerciseId] })))
        .filter(entry => (stimulusProfileForExercise(entry.item)[muscle] || 0) === 1)
        .filter(entry => entry.exercise.sets.length < 4)
        .sort((a, b) => a.exercise.sets.length - b.exercise.sets.length || Number(a.exercise.programmingRole === "main") - Number(b.exercise.programmingRole === "main") || a.dayIndex - b.dayIndex || a.exerciseIndex - b.exerciseIndex || a.exercise.exerciseId.localeCompare(b.exercise.exerciseId));
      let selected = candidates.find(entry => {
        const nextSets = [...entry.exercise.sets, { ...entry.exercise.sets.at(-1), id: uid("set") }];
        const nextExercises = entry.day.exercises.map(exercise => exercise === entry.exercise ? { ...exercise, sets: nextSets } : exercise);
        return fullBodyDoseAllows(entry.day,nextExercises,profile) && estimateGeneratedSessionMinutes(nextExercises, profile) <= Number(profile.sessionMinutes || 45) &&
          mutationWithinVolumePolicy({ addItem: entry.item, addSets: 1 });
      });
      let donor = null;
      let donorRemoveIndex = null;
      if (!selected) {
        for (const candidate of candidates) {
          const donors = candidate.day.exercises.map((exercise, exerciseIndex) => ({
            exercise,
            exerciseIndex,
            item: exerciseCatalog[exercise.exerciseId],
          })).filter(entry => entry.exercise !== candidate.exercise)
            .filter(entry => entry.exercise.sets.length > minimumWorkingSets(profile, entry.exercise))
            .map(entry => {
              const directMuscle = Object.entries(stimulusProfileForExercise(entry.item)).find(([, credit]) => credit === 1)?.[0];
              const donorThreshold = isPriorityMuscle(muscle)
                ? targets[directMuscle]?.floor
                : targets[directMuscle]?.target;
              return { ...entry, directMuscle, surplus: directMuscle ? (volume[directMuscle] || 0) - (donorThreshold || Infinity) : -Infinity };
            })
            .filter(entry => entry.surplus > 0)
            .sort((a, b) => b.surplus - a.surplus || b.exerciseIndex - a.exerciseIndex || a.exercise.exerciseId.localeCompare(b.exercise.exerciseId));
          donor = donors.find(entry => {
            const nextExercises = candidate.day.exercises.map(exercise => {
              if (exercise === candidate.exercise) return { ...exercise, sets: [...exercise.sets, { ...exercise.sets.at(-1), id: uid("set") }] };
              if (exercise === entry.exercise) return { ...exercise, sets: exercise.sets.slice(0, -1) };
              return exercise;
            });
            return fullBodyDoseAllows(candidate.day,nextExercises,profile) && estimateGeneratedSessionMinutes(nextExercises, profile) <= Number(profile.sessionMinutes || 45) &&
              mutationWithinVolumePolicy({
                addItem: candidate.item,
                addSets: 1,
                removeItem: entry.item,
                removeSets: 1,
                protectTargets: !isPriorityMuscle(muscle) && entry.directMuscle ? [entry.directMuscle] : [],
              });
          }) || null;
          if (donor) { selected = candidate; break; }
          const removable = candidate.day.exercises.map((exercise, exerciseIndex) => ({
            exercise,
            exerciseIndex,
            item: exerciseCatalog[exercise.exerciseId],
          })).filter(entry => entry.exercise !== candidate.exercise && entry.exercise.programmingRole !== "main" && !entry.exercise.requiredRole && !entry.exercise.protectedPrioritySets)
            .filter(entry => mutationWithinVolumePolicy({
              addItem: candidate.item,
              addSets: 1,
              removeItem: entry.item,
              removeSets: entry.exercise.sets.length,
            }))
            .sort((a, b) => b.exerciseIndex - a.exerciseIndex || a.exercise.exerciseId.localeCompare(b.exercise.exerciseId));
          const removed = removable.find(entry => {
            const next = candidate.day.exercises.filter((_, index) => index !== entry.exerciseIndex).map(exercise =>
              exercise === candidate.exercise
                ? { ...exercise, sets: [...exercise.sets, { ...exercise.sets.at(-1), id: uid("set") }] }
                : exercise);
            return fullBodyDoseAllows(candidate.day,next,profile) && estimateGeneratedSessionMinutes(next, profile) <= Number(profile.sessionMinutes || 45) &&
              requiredSessionRolesSatisfied(candidate.day, next) && sessionNameMatchesExercises(candidate.day, next);
          });
          if (removed) {
            selected = candidate;
            donorRemoveIndex = removed.exerciseIndex;
            break;
          }
        }
      }
      if (selected) {
        if (donor) donor.exercise.sets.pop();
        if (Number.isInteger(donorRemoveIndex)) selected.day.exercises.splice(donorRemoveIndex, 1);
        selected.exercise.sets.push({ ...selected.exercise.sets.at(-1), id: uid("set") });
        selected.day.estimatedMinutes = estimateGeneratedSessionMinutes(selected.day.exercises, profile);
      } else {
        const deficit = desiredVolume - (volume[muscle] || 0);
        const directAllowed = allowed.filter(item => (stimulusProfileForExercise(item)[muscle] || 0) === 1);
        const externallyLoadable = directAllowed.filter(item => !item.bodyweight && item.progressionQuality === "load-and-repetition");
        const additionPool = externallyLoadable.length ? externallyLoadable : directAllowed;
        const additions = program.days.flatMap((day, dayIndex) => {
          if (!sessionSupportsStimulus(day, muscle) || day.exercises.length >=
            (allMuscleFullBody(day.customFocus) ? customFullBodyExerciseLimit(profile) : 8)) return [];
          const existing = new Set(day.exercises.map(exercise => exercise.exerciseId));
          const existingPatterns = new Set(day.exercises.map(exercise => exerciseCatalog[exercise.exerciseId]?.pattern).filter(Boolean));
          return additionPool.filter(item => !existing.has(item.id) && !existingPatterns.has(item.pattern) &&
            (!day.customFocus || customFocusPatterns(day.customFocus).includes(item.pattern)))
            .map(item => ({ day, dayIndex, item }));
        }).sort((a, b) =>
          Number(a.item.bodyweight) - Number(b.item.bodyweight) ||
          (usedCounts.get(a.item.id) || 0) - (usedCounts.get(b.item.id) || 0) ||
          a.dayIndex - b.dayIndex || a.item.id.localeCompare(b.item.id));
        const makeAddition = entry => {
          const exercise = makeProgramExercise(entry.item, profile, {
            requiredRole: false,
            slotPatterns: [entry.item.pattern],
            fullBodyProgramming:allMuscleFullBody(entry.day.customFocus),fullBodyLight:entry.day.fullBodyLight,
          });
          const desiredSets = Math.max(minimumWorkingSets(profile, exercise), Math.ceil(deficit));
          exercise.sets = exercise.sets.slice(0, Math.min(exercise.sets.length, desiredSets));
          return exercise;
        };
        let addition = additions.find(entry => {
          entry.exercise = makeAddition(entry);
          return fullBodyDoseAllows(entry.day,[...entry.day.exercises,entry.exercise],profile) && estimateGeneratedSessionMinutes([...entry.day.exercises, entry.exercise], profile) <= Number(profile.sessionMinutes || 45) &&
            mutationWithinVolumePolicy({ addItem: entry.item, addSets: entry.exercise.sets.length });
        });
        if (!addition) {
          for (const entry of additions) {
            const exercise = entry.exercise || makeAddition(entry);
            const donors = entry.day.exercises.map((candidate, exerciseIndex) => ({
              exercise: candidate,
              exerciseIndex,
              item: exerciseCatalog[candidate.exerciseId],
            })).filter(candidate => candidate.exercise.programmingRole !== "main" && !candidate.exercise.requiredRole && !candidate.exercise.protectedPrioritySets)
              .filter(candidate => mutationWithinVolumePolicy({
                addItem: exercise.exerciseId,
                addSets: exercise.sets.length,
                removeItem: candidate.item,
                removeSets: candidate.exercise.sets.length,
              }))
              .sort((a, b) => b.exerciseIndex - a.exerciseIndex || a.exercise.exerciseId.localeCompare(b.exercise.exerciseId));
            const swap = donors.find(candidate => {
              const next = entry.day.exercises.map((current, index) => index === candidate.exerciseIndex ? exercise : current);
              return fullBodyDoseAllows(entry.day,next,profile) && estimateGeneratedSessionMinutes(next, profile) <= Number(profile.sessionMinutes || 45) &&
                requiredSessionRolesSatisfied(entry.day, next) && sessionNameMatchesExercises(entry.day, next);
            });
            if (swap) {
              addition = { ...entry, exercise, swapIndex: swap.exerciseIndex };
              break;
            }
          }
        }
        if (!addition) {
          program.coverageConstraintReasons ||= {};
          program.coverageConstraintReasons[muscle] = directAllowed.length
            ? program.days.some(day => sessionSupportsStimulus(day, muscle)) ? "time" : "split"
            : "equipment-or-restriction";
          break;
        }
        if (Number.isInteger(addition.swapIndex)) addition.day.exercises.splice(addition.swapIndex, 1, addition.exercise);
        else addition.day.exercises.push(addition.exercise);
        addition.day.estimatedMinutes = estimateGeneratedSessionMinutes(addition.day.exercises, profile);
        usedCounts.set(addition.item.id, (usedCounts.get(addition.item.id) || 0) + 1);
      }
      volume = weeklyStimulusVolume(program);
    }
  }
  }
  return refreshHypertrophyCoverage(program, profile);
}
export function conditioningForProfile(profile = {}) {
  if (profile.goal !== "Lose fat") return null;
  const strengthDays = Math.max(
    2,
    Math.min(6, Number(profile.daysPerWeek) || 3),
  );
  const sessionsPerWeek = strengthDays <= 4 ? 2 : 1;
  const durationMinutes =
    strengthDays >= 5 || Number(profile.sessionMinutes) <= 30 ? 20 : 30;
  const olderAdult = profile.ageRange === "60+";
  const modalities =
    profile.environment === "Home gym"
      ? "Brisk walking, cycling, or another low-impact option"
      : "Incline walking, cycling, elliptical, or another low-impact option";
  return {
    sessionsPerWeek,
    durationMinutes,
    intensity: olderAdult
      ? "Easy · conversational pace"
      : "Easy to moderate · conversational pace",
    modalities,
    placement:
      strengthDays >= 5
        ? "After strength or on the easiest rest day"
        : "On rest days or after strength",
    progression: "Add 5 minutes only when recovery and consistency stay good.",
  };
}
function enforceInitialVolumeCeilings(program, profile) {
  const ceiling = initialVolumeCeiling(profile);
  const hardPolicy = profile.goal === "Build muscle" ? hypertrophyVolumeTargets(profile) : null;
  const balancedPolicy = profile.goal === "Build muscle" &&
    !(profile.priorities || []).some(value => value !== "Balanced")
      ? hypertrophyVolumeTargets(profile)
      : null;
  const limitFor = muscle => Math.min(
    balancedPolicy?.[muscle]?.softCap || ceiling,
    hardPolicy?.[muscle]?.hardCap || ceiling,
  );
  let volumes = weeklyFractionalVolume(program);
  let guard = 0;
  while (
    Object.entries(volumes).some(([muscle, value]) => value > limitFor(muscle)) &&
    guard++ < 200
  ) {
    const muscle = Object.entries(volumes)
      .filter(([name, value]) => value > limitFor(name))
      .sort((a, b) => (b[1] - limitFor(b[0])) - (a[1] - limitFor(a[0])) || a[0].localeCompare(b[0]))[0]?.[0];
    const entries = program.days
      .flatMap((day, dayIndex) =>
        day.exercises.map((exercise, exerciseIndex) => ({
          day,
          dayIndex,
          exercise,
          exerciseIndex,
          item: exerciseCatalog[exercise.exerciseId],
        })),
      )
      .filter((entry) => (stimulusProfileForExercise(entry.item)[muscle] || 0) > 0);
    const reducible = entries
      .filter(
        (entry) =>
          entry.exercise.sets.length >
          minimumWorkingSets(profile, entry.exercise),
      )
      .filter((entry) => !hardPolicy || Object.entries(stimulusProfileForExercise(entry.item)).every(
        ([affectedMuscle, credit]) => (volumes[affectedMuscle] || 0) - credit >= (hardPolicy[affectedMuscle]?.floor || 0),
      ))
      .sort(
        (a, b) =>
          Number(a.exercise.programmingRole === "main") -
            Number(b.exercise.programmingRole === "main") ||
          Number((stimulusProfileForExercise(b.item)[muscle] || 0) === 1) -
            Number((stimulusProfileForExercise(a.item)[muscle] || 0) === 1) ||
          b.dayIndex - a.dayIndex ||
          b.exerciseIndex - a.exerciseIndex,
      );
    if (reducible.length) reducible[0].exercise.sets.pop();
    else {
      const removable = entries
        .filter(
          (entry) =>
            entry.day.exercises.length > 2 &&
            entry.exercise.programmingRole !== "main" &&
            !entry.exercise.protectedPrioritySets &&
            sessionNameMatchesExercises(
              entry.day,
              entry.day.exercises.filter(
                (_, index) => index !== entry.exerciseIndex,
              ),
            ) &&
            requiredSessionRolesSatisfied(
              entry.day,
              entry.day.exercises.filter(
                (_, index) => index !== entry.exerciseIndex,
              ),
            ) &&
            (!hardPolicy || Object.entries(stimulusProfileForExercise(entry.item)).every(
              ([affectedMuscle, credit]) => (volumes[affectedMuscle] || 0) - credit * entry.exercise.sets.length >= (hardPolicy[affectedMuscle]?.floor || 0),
            )),
        )
        .sort(
          (a, b) =>
            Number(a.exercise.requiredRole) - Number(b.exercise.requiredRole) ||
            Number((stimulusProfileForExercise(b.item)[muscle] || 0) === 1) -
              Number((stimulusProfileForExercise(a.item)[muscle] || 0) === 1) ||
            b.dayIndex - a.dayIndex ||
            b.exerciseIndex - a.exerciseIndex,
        );
      if (!removable.length) break;
      removable[0].day.exercises.splice(removable[0].exerciseIndex, 1);
    }
    volumes = weeklyFractionalVolume(program);
  }
  for (const day of program.days)
    day.estimatedMinutes = estimateGeneratedSessionMinutes(day.exercises, profile);
  return refreshHypertrophyCoverage(program, profile);
}

function priorityGroupMatchesDirectExercise(group, exercise) {
  const item = exerciseCatalog[exercise?.exerciseId];
  if (!item) return false;
  if (group.patterns?.length && !group.patterns.includes(item.pattern))
    return false;
  const stimulus = stimulusProfileForExercise(item);
  return group.muscles.some((muscle) => stimulus[muscle] === 1);
}

function directPriorityGroupSets(program, group) {
  return program.days.reduce(
    (total, day) =>
      total +
      day.exercises.reduce(
        (dayTotal, exercise) =>
          dayTotal +
          (priorityGroupMatchesDirectExercise(group, exercise)
            ? exercise.sets.length
            : 0),
        0,
      ),
    0,
  );
}

function directPriorityExposureCount(program, group) {
  return program.days.filter((day) =>
    day.exercises.some((exercise) =>
      priorityGroupMatchesDirectExercise(group, exercise),
    ),
  ).length;
}

function distributedPriorityExposureTarget(profile, group) {
  if (group.exposureFrequency !== "distributed") return 0;
  const frequency = Math.max(2, Math.min(6, Number(profile.daysPerWeek) || 3));
  const minutes = Number(profile.sessionMinutes) || 45;
  if (frequency === 2) return 2;
  if (frequency === 3) return minutes >= 60 ? 3 : 2;
  if (minutes >= 90) return Math.min(4, frequency);
  if (minutes >= 45) return Math.min(3, frequency);
  return Math.min(2, frequency);
}

function distributedPriorityExercise(group, profile, program) {
  const existingCounts = new Map();
  for (const day of program.days)
    for (const exercise of day.exercises)
      if (priorityGroupMatchesDirectExercise(group, exercise))
        existingCounts.set(
          exercise.exerciseId,
          (existingCounts.get(exercise.exerciseId) || 0) + 1,
        );
  const allowed = Object.values(exerciseCatalog)
    .filter((item) => isExerciseAutoGeneratable(item, profile))
    .filter((item) =>
      priorityGroupMatchesDirectExercise(group, { exerciseId: item.id }),
    )
    .sort(
      (a, b) =>
        (existingCounts.get(b.id) || 0) - (existingCounts.get(a.id) || 0) ||
        Number(!b.bodyweight && b.progressionQuality === "load-and-repetition") -
          Number(!a.bodyweight && a.progressionQuality === "load-and-repetition") ||
        candidateScore(b, profile, new Map(), b.pattern, 0, "accessory", []) -
          candidateScore(a, profile, new Map(), a.pattern, 0, "accessory", []) ||
        a.name.localeCompare(b.name),
    );
  return allowed[0] || null;
}

function tryAddDistributedPriorityExposure(
  day,
  item,
  profile,
  program,
  baseline = null,
) {
  const addition = makeProgramExercise(item, profile, {
    prioritySet: true,
    requiredRole: false,
    slotPatterns: [item.pattern],
  });
  addition.sets = addition.sets.slice(0, Math.min(2, addition.sets.length));
  addition.protectedPrioritySets = Math.min(1, addition.sets.length);
  const requestedMinutes = Number(profile.sessionMinutes) || 45;
  const originalMinutes = estimateGeneratedSessionMinutes(day.exercises, profile);
  const budget = Math.max(requestedMinutes, originalMinutes);
  const appended = [...day.exercises, addition];
  if (
    appended.length <= 8 &&
    estimateGeneratedSessionMinutes(appended, profile) <= budget &&
    requiredSessionRolesSatisfied(day, appended) &&
    sessionNameMatchesExercises(day, appended)
  ) {
    day.exercises = appended;
    day.estimatedMinutes = estimateGeneratedSessionMinutes(appended, profile);
    return true;
  }

  const targets = hypertrophyVolumeTargets(profile);
  const priorityMuscles = priorityStimulusMusclesForProfile(profile);
  const volume = weeklyStimulusVolume(program);
  const baselineVolume = baseline ? weeklyStimulusVolume(baseline) : {};
  const donorMinimum = (muscle) =>
    priorityMuscles.has(muscle)
      ? targets[muscle]?.target || 0
      : Math.min(
          targets[muscle]?.floor || 0,
          baselineVolume[muscle] ?? targets[muscle]?.floor ?? 0,
        );
  const borrowed = day.exercises.map((exercise) => ({
    ...exercise,
    sets: exercise.sets.map((set) => ({ ...set })),
  }));
  const donorRows = () => borrowed
    .map((exercise, index) => ({
      exercise,
      index,
      item: exerciseCatalog[exercise.exerciseId],
    }))
    .filter(({ exercise, item }) =>
      item &&
      !isPriorityExercise(item, profile) &&
      exercise.sets.length > minimumWorkingSets(profile, exercise),
    )
    .filter(({ item }) =>
      Object.entries(stimulusProfileForExercise(item)).every(
        ([muscle, credit]) =>
          (volume[muscle] || 0) - credit >=
          donorMinimum(muscle),
      ),
    )
    .sort((a, b) =>
      Number(a.exercise.programmingRole === "main") -
        Number(b.exercise.programmingRole === "main") ||
      b.exercise.sets.length - a.exercise.sets.length ||
      b.index - a.index,
    );
  const borrowedVolume = { ...volume };
  let guard = 0;
  while (
    estimateGeneratedSessionMinutes([...borrowed, addition], profile) > budget &&
    guard++ < 12
  ) {
    const donor = donorRows().find(({ item }) =>
      Object.entries(stimulusProfileForExercise(item)).every(
        ([muscle, credit]) =>
          (borrowedVolume[muscle] || 0) - credit >=
          donorMinimum(muscle),
      ),
    );
    if (!donor) break;
    donor.exercise.sets.pop();
    for (const [muscle, credit] of Object.entries(
      stimulusProfileForExercise(donor.item),
    ))
      borrowedVolume[muscle] = (borrowedVolume[muscle] || 0) - credit;
  }
  const withBorrowedTime = [...borrowed, addition];
  if (
    withBorrowedTime.length <= 8 &&
    estimateGeneratedSessionMinutes(withBorrowedTime, profile) <= budget &&
    requiredSessionRolesSatisfied(day, withBorrowedTime) &&
    sessionNameMatchesExercises(day, withBorrowedTime)
  ) {
    day.exercises = withBorrowedTime;
    day.estimatedMinutes = estimateGeneratedSessionMinutes(withBorrowedTime, profile);
    return true;
  }

  const replaceable = day.exercises
    .map((exercise, index) => ({
      exercise,
      index,
      item: exerciseCatalog[exercise.exerciseId],
    }))
    .filter(({ exercise, item }) =>
      item &&
      exercise.programmingRole !== "main" &&
      !exercise.protectedPrioritySets &&
      !isPriorityExercise(item, profile),
    )
    .sort((a, b) => Number(a.exercise.requiredRole) - Number(b.exercise.requiredRole) || b.index - a.index);
  for (const donor of replaceable) {
    const next = day.exercises.map((exercise, index) =>
      index === donor.index ? addition : exercise,
    );
    if (
      estimateGeneratedSessionMinutes(next, profile) <= budget &&
      requiredSessionRolesSatisfied(day, next) &&
      sessionNameMatchesExercises(day, next)
    ) {
      day.exercises = next;
      day.estimatedMinutes = estimateGeneratedSessionMinutes(next, profile);
      return true;
    }
  }
  return false;
}

function ensureDistributedPriorityExposures(
  program,
  profile,
  group,
  baseline = null,
) {
  const target = distributedPriorityExposureTarget(profile, group);
  if (!target || directPriorityExposureCount(program, group) >= target)
    return true;
  const item = distributedPriorityExercise(group, profile, program);
  if (!item) return false;
  const wantedIndexes = target === 1
    ? [0]
    : Array.from({ length: target }, (_, index) =>
        Math.round((index * (program.days.length - 1)) / (target - 1)),
      );
  const candidates = program.days
    .map((day, index) => ({ day, index }))
    .filter(({ day }) =>
      !day.exercises.some((exercise) =>
        priorityGroupMatchesDirectExercise(group, exercise),
      ),
    )
    .sort((a, b) =>
      Math.min(...wantedIndexes.map((index) => Math.abs(a.index - index))) -
        Math.min(...wantedIndexes.map((index) => Math.abs(b.index - index))) ||
      a.index - b.index,
    );
  for (const { day } of candidates) {
    if (directPriorityExposureCount(program, group) >= target) break;
    tryAddDistributedPriorityExposure(day, item, profile, program, baseline);
  }
  return directPriorityExposureCount(program, group) >= target;
}

function prioritizeFirstRelevantExposure(program, profile, group) {
  const relevantDays = program.days.filter((day) =>
    group.muscles.some((muscle) => sessionSupportsStimulus(day, muscle)),
  );
  const first = relevantDays[0];
  if (!first) return false;
  const hasDirect = (day) =>
    day.exercises.some((exercise) =>
      priorityGroupMatchesDirectExercise(group, exercise),
    );
  if (!hasDirect(first)) {
    const source = relevantDays.slice(1).find((day) =>
      day.exercises.some(
        (exercise) =>
          priorityGroupMatchesDirectExercise(group, exercise) &&
          exercise.programmingRole !== "main" &&
          !exercise.requiredRole,
      ),
    );
    const sourceIndex = source?.exercises.findIndex(
      (exercise) =>
        priorityGroupMatchesDirectExercise(group, exercise) &&
        exercise.programmingRole !== "main" &&
        !exercise.requiredRole,
    );
    const targetIndex = first.exercises.findIndex(
      (exercise) =>
        !priorityGroupMatchesDirectExercise(group, exercise) &&
        exercise.programmingRole !== "main" &&
        !exercise.requiredRole,
    );
    if (source && sourceIndex >= 0 && targetIndex >= 0) {
      const originalSourceExercise = source.exercises[sourceIndex];
      const originalTargetExercise = first.exercises[targetIndex];
      const sourceExercise = {
        ...originalSourceExercise,
        sets: originalSourceExercise.sets.slice(
          0,
          originalTargetExercise.sets.length,
        ),
      };
      const targetExercise = {
        ...originalTargetExercise,
        sets: Array.from(
          { length: originalSourceExercise.sets.length },
          (_, index) =>
            originalTargetExercise.sets[index] || {
              ...originalTargetExercise.sets.at(-1),
              id: uid("set"),
            },
        ),
      };
      const nextFirst = first.exercises.map((exercise, index) =>
        index === targetIndex ? sourceExercise : exercise,
      );
      const nextSource = source.exercises.map((exercise, index) =>
        index === sourceIndex ? targetExercise : exercise,
      );
      if (
        new Set(nextFirst.map(exercise => exercise.exerciseId)).size === nextFirst.length &&
        new Set(nextSource.map(exercise => exercise.exerciseId)).size === nextSource.length &&
        estimateGeneratedSessionMinutes(nextFirst, profile) <= Number(profile.sessionMinutes || 45) &&
        estimateGeneratedSessionMinutes(nextSource, profile) <= Number(profile.sessionMinutes || 45) &&
        requiredSessionRolesSatisfied(first, nextFirst) &&
        requiredSessionRolesSatisfied(source, nextSource) &&
        sessionNameMatchesExercises(first, nextFirst) &&
        sessionNameMatchesExercises(source, nextSource)
      ) {
        first.exercises = nextFirst;
        source.exercises = nextSource;
      }
    }
    if (!hasDirect(first)) {
      const targetIndex = first.exercises.findIndex(
        (exercise) =>
          !priorityGroupMatchesDirectExercise(group, exercise) &&
          exercise.programmingRole !== "main" &&
          !exercise.requiredRole,
      );
      const existing = new Set(
        first.exercises.map((exercise) => exercise.exerciseId),
      );
      const allowed = Object.values(exerciseCatalog)
        .filter((item) => isExerciseAutoGeneratable(item, profile))
        .filter((item) => !existing.has(item.id))
        .filter((item) =>
          priorityGroupMatchesDirectExercise(group, { exerciseId: item.id }),
        )
        .sort(
          (a, b) =>
            candidateScore(
              b,
              profile,
              new Map(),
              b.pattern,
              0,
              "accessory",
              first.exercises.map(
                (exercise) => exerciseCatalog[exercise.exerciseId],
              ),
            ) -
              candidateScore(
                a,
                profile,
                new Map(),
                a.pattern,
                0,
                "accessory",
                first.exercises.map(
                  (exercise) => exerciseCatalog[exercise.exerciseId],
                ),
              ) ||
            a.name.localeCompare(b.name),
        );
      if (targetIndex >= 0 && allowed.length) {
        const target = first.exercises[targetIndex];
        const replacement = makeProgramExercise(allowed[0], profile, {
          prioritySet: true,
          requiredRole: false,
          slotPatterns: [allowed[0].pattern],
        });
        replacement.sets = Array.from(
          { length: target.sets.length },
          (_, index) =>
            replacement.sets[index] || {
              ...replacement.sets.at(-1),
              id: uid("set"),
            },
        );
        const next = first.exercises.map((exercise, index) =>
          index === targetIndex ? replacement : exercise,
        );
        if (
          estimateGeneratedSessionMinutes(next, profile) <= Number(profile.sessionMinutes || 45) &&
          requiredSessionRolesSatisfied(first, next) &&
          sessionNameMatchesExercises(first, next)
        ) {
          first.exercises = next;
        }
      }
    }
  }
  const priorityIndex = first.exercises.findIndex((exercise) =>
    priorityGroupMatchesDirectExercise(group, exercise),
  );
  if (priorityIndex < 0) return false;
  let firstAccessoryIndex = 0;
  while (
    firstAccessoryIndex < first.exercises.length &&
    ["main", "power"].includes(
      first.exercises[firstAccessoryIndex].programmingRole,
    )
  ) {
    firstAccessoryIndex += 1;
  }
  if (priorityIndex > firstAccessoryIndex) {
    const [priorityExercise] = first.exercises.splice(priorityIndex, 1);
    first.exercises.splice(firstAccessoryIndex, 0, priorityExercise);
  }
  for (const day of new Set([first, ...relevantDays]))
    day.estimatedMinutes = estimateGeneratedSessionMinutes(day.exercises, profile);
  return true;
}

function addProtectedPrioritySets(program, baseline, profile, group, bonus) {
  const target = directPriorityGroupSets(baseline, group) + bonus;
  const policies = hypertrophyVolumeTargets(profile);
  let guard = 0;
  while (directPriorityGroupSets(program, group) < target && guard++ < 12) {
    const volume = weeklyStimulusVolume(program);
    const candidates = program.days
      .flatMap((day, dayIndex) =>
        day.exercises.map((exercise, exerciseIndex) => ({
          day,
          dayIndex,
          exercise,
          exerciseIndex,
          item: exerciseCatalog[exercise.exerciseId],
        })),
      )
      .filter((entry) => priorityGroupMatchesDirectExercise(group, entry.exercise))
      .filter((entry) => entry.exercise.sets.length < (allMuscleFullBody(entry.day.customFocus)
        ? customFullBodyMaxSets(profile,entry.day.fullBodyLight) : isFewerHardSets(profile)?2
          : String(profile.effortStyle||'').startsWith('More moderate')?4:5))
      .filter((entry) =>
        Object.entries(stimulusProfileForExercise(entry.item)).every(
          ([muscle, credit]) =>
            (volume[muscle] || 0) + credit <=
            (policies[muscle]?.hardCap || initialVolumeCeiling(profile)),
        ),
      )
      .sort((a, b) =>
        a.exercise.sets.length - b.exercise.sets.length ||
        Number(a.exercise.programmingRole === "main") -
          Number(b.exercise.programmingRole === "main") ||
        a.dayIndex - b.dayIndex ||
        a.exerciseIndex - b.exerciseIndex,
      );
    let applied = false;
    for (const candidate of candidates) {
      const addedSet = { ...candidate.exercise.sets.at(-1), id: uid("set") };
      const withAddedSet = candidate.day.exercises.map((exercise) =>
        exercise === candidate.exercise
          ? { ...exercise, sets: [...exercise.sets, addedSet] }
          : exercise,
      );
      if (
        fullBodyDoseAllows(candidate.day,withAddedSet,profile) &&
        estimateGeneratedSessionMinutes(withAddedSet, profile) <= Number(profile.sessionMinutes || 45)
      ) {
        candidate.exercise.sets.push(addedSet);
        candidate.exercise.protectedPrioritySets =
          (candidate.exercise.protectedPrioritySets || 0) + 1;
        applied = true;
      } else {
        const donor = candidate.day.exercises
          .map((exercise, exerciseIndex) => ({
            exercise,
            exerciseIndex,
            item: exerciseCatalog[exercise.exerciseId],
          }))
          .filter((entry) => entry.exercise !== candidate.exercise)
          .filter(
            (entry) =>
              !isPriorityExercise(entry.item, profile) &&
              entry.exercise.sets.length > minimumWorkingSets(profile, entry.exercise),
          )
          .filter((entry) =>
            Object.entries(stimulusProfileForExercise(entry.item)).every(
              ([muscle, credit]) =>
                (volume[muscle] || 0) - credit >= (policies[muscle]?.floor || 0),
            ),
          )
          .sort((a, b) =>
            Number(a.exercise.requiredRole) - Number(b.exercise.requiredRole) ||
            Number(a.exercise.programmingRole === "main") -
              Number(b.exercise.programmingRole === "main") ||
            b.exerciseIndex - a.exerciseIndex,
          ).find(entry=>{
            const next=withAddedSet.map(row=>row.id===entry.exercise.id?{...row,sets:row.sets.slice(0,-1)}:row);
            return fullBodyDoseAllows(candidate.day,next,profile) && estimateGeneratedSessionMinutes(next,profile)<=Number(profile.sessionMinutes||45);
          });
        if (!donor) continue;
        donor.exercise.sets.pop();
        candidate.exercise.sets.push(addedSet);
        candidate.exercise.protectedPrioritySets =
          (candidate.exercise.protectedPrioritySets || 0) + 1;
        applied = true;
      }
      if (applied) {
        candidate.day.estimatedMinutes = estimateGeneratedSessionMinutes(candidate.day.exercises, profile);
        break;
      }
    }
    if (!applied) break;
  }
  reallocateFullBodyPriorityAccessories(program,profile,group,target);
  const actual = directPriorityGroupSets(program, group);
  if (actual < target) {
    program.priorityConstrained ||= {};
    program.priorityConstrained[group.key] = {
      actual,
      target,
      reason: "time-recovery-or-volume",
    };
  }
}

function reallocateFullBodyPriorityAccessories(program,profile,group,target) {
  const policies=hypertrophyVolumeTargets(profile);
  const allowed=Object.values(exerciseCatalog).filter(item=>isExerciseAutoGeneratable(item,profile) &&
    priorityGroupMatchesDirectExercise(group,{exerciseId:item.id}));
  for(let guard=0;guard<4 && directPriorityGroupSets(program,group)<target;guard++){
    const attempts=[];
    for(const [dayIndex,day]of program.days.entries()){
      if(!allMuscleFullBody(day.customFocus))continue;
      const donors=[null,...day.exercises.filter(e=>!e.requiredRole && !e.fullBodyBase && !e.protectedPrioritySets &&
        e.programmingRole!=='power' && !isPriorityExercise(exerciseCatalog[e.exerciseId],profile))];
      for(const donor of donors)for(const item of allowed){
        if(day.exercises.some(e=>e.exerciseId===item.id))continue;
        const addition=makeProgramExercise(item,profile,{requiredRole:false,fullBodyProgramming:true,fullBodyLight:day.fullBodyLight});
        addition.sets=addition.sets.slice(0,Math.max(minimumWorkingSets(profile,addition),Math.min(addition.sets.length,target-directPriorityGroupSets(program,group))));
        const next=orderCustomCompoundWork([...day.exercises.filter(e=>e!==donor).map(e=>({...e,sets:[...e.sets]})),addition],profile,true);
        let borrowed=0;
        while(estimateGeneratedSessionMinutes(next,profile)>Number(profile.sessionMinutes) && borrowed<12){
          const source=next.filter(e=>e!==addition && !isPriorityExercise(exerciseCatalog[e.exerciseId],profile) &&
            e.sets.length>minimumWorkingSets(profile,e))
            .sort((a,b)=>b.sets.length-a.sets.length || Number(a.requiredRole)-Number(b.requiredRole) ||
              Number(a.programmingRole==='main')-Number(b.programmingRole==='main'))[0];
          if(!source)break;
          source.sets.pop();borrowed++;
        }
        if(next.length>customFullBodyExerciseLimit(profile) || !fullBodyDoseAllows(day,next,profile) ||
           !requiredSessionRolesSatisfied(day,next) || !sessionNameMatchesExercises(day,next) ||
           estimateGeneratedSessionMinutes(next,profile)>Number(profile.sessionMinutes))continue;
        const proposed={...program,days:program.days.map(other=>other===day?{...day,exercises:next}:other)};
        const volume=weeklyStimulusVolume(proposed),before=weeklyStimulusVolume(program);
        if(Object.keys(policies).some(muscle=>(volume[muscle]||0)>policies[muscle].hardCap ||
          before[muscle]>0 && !(volume[muscle]>0)))continue;
        attempts.push({day,next,score:((donor?donor.sets.length:0)+borrowed)*10 + Number(item.kind!=='isolation')*4 + dayIndex});
      }
    }
    attempts.sort((a,b)=>a.score-b.score);
    if(!attempts.length)break;
    const {day,next}=attempts[0];day.exercises=next;day.estimatedMinutes=estimateGeneratedSessionMinutes(next,profile);
  }
}

function enforceManualPriorityPostconditions(program, baseline, profile) {
  if (profile.goal !== "Build muscle") return program;
  const groups = priorityProgrammingGroupsForProfile(profile).filter(
    (group) => group.source === "manual",
  );
  if (!groups.length) return program;
  const bonus = Number(profile.daysPerWeek) >= 5 ? 3 : 2;
  for (const group of groups) {
    prioritizeFirstRelevantExposure(program, profile, group);
    ensureDistributedPriorityExposures(program, profile, group, baseline);
    addProtectedPrioritySets(program, baseline, profile, group, bonus);
  }
  for (const day of program.days) {
    day.exercises = fitSessionToDuration(
      day.exercises,
      Number(profile.sessionMinutes) || 45,
      profile,
      day,
    );
    day.estimatedMinutes = estimateGeneratedSessionMinutes(day.exercises, profile);
  }
  for (const group of groups)
    ensureDistributedPriorityExposures(program, profile, group, baseline);
  for (const group of groups) {
    const target = directPriorityGroupSets(baseline, group) + bonus;
    const actual = directPriorityGroupSets(program, group);
    const exposureTarget = distributedPriorityExposureTarget(profile, group);
    const actualExposures = directPriorityExposureCount(program, group);
    if (actual >= target && actualExposures >= exposureTarget) {
      if (program.priorityConstrained) delete program.priorityConstrained[group.key];
      continue;
    }
    program.priorityConstrained ||= {};
    program.priorityConstrained[group.key] = {
      actual,
      target,
      ...(exposureTarget
        ? { actualExposures, targetExposures: exposureTarget }
        : {}),
      reason: "time-recovery-or-volume",
    };
  }
  return refreshHypertrophyCoverage(program, profile);
}

// Custom capability checking resolves only allowed exercises. The definitions
// and resolved sessions are then reused by the actual generator.
function programStructureFor(profile, trainingSafety) {
  const frequency = Math.max(2, Math.min(6, Number(profile.daysPerWeek) || 3));
  const structuralSelection = selectStructuralTemplate(profile, frequency);
  if (structuralSelection.customSessions) {
    const allowed = Object.values(exerciseCatalog).filter(item => isExerciseAutoGeneratable(item, profile));
    const availablePatterns=new Set(allowed.map(item=>item.pattern));
    let fullBodyIndex = 0;
    const fullBodyCount = structuralSelection.customSessions.filter(session => allMuscleFullBody(session.concepts)).length;
    const sessionDefinitions = structuralSelection.customSessions.map(session => customSessionDefinition(session, {
      profile, availablePatterns,fullBodyCount, fullBodyIndex: allMuscleFullBody(session.concepts) ? fullBodyIndex++ : 0,
    }));
    const usedCounts = new Map(), budgets = prioritySetBudgets(profile);
    const resolvedSessions = sessionDefinitions.map((definition, index) => fitCustomSessionWithAlternatives(
      resolveTemplateSession(definition, profile, allowed, usedCounts, index, budgets),
      profile, definition, allowed, usedCounts,
    ));
    // The same deterministic capability gate serves live validation and build.
    // Restrictions/equipment may limit a focus; never swap in another focus.
    const available = (profile.availableDays || []).filter(day => WEEKDAYS.includes(day));
    const conflictIndex = sessionDefinitions.findIndex((day, index) =>
      !sessionNameMatchesExercises(day, resolvedSessions[index]) || resolvedSessions[index].length < 2 ||
      estimateGeneratedSessionMinutes(resolvedSessions[index], profile) > (Number(profile.sessionMinutes) || 45) ||
      !fullBodyDoseAllows(day,resolvedSessions[index],profile) ||
      (day.weekday && available.length && !available.includes(day.weekday)));
    if (conflictIndex !== -1) {
      const error = new Error('Your custom focuses cannot be preserved with this equipment, restrictions, schedule or session length. Clarify the weekly structure before building.');
      error.code = 'custom-split-conflict';
      const day = sessionDefinitions[conflictIndex];
      error.generationDiagnostics={session:day.name,budget:Number(profile.sessionMinutes)||45,
        bestAttemptMinutes:estimateGeneratedSessionMinutes(resolvedSessions[conflictIndex],profile),
        search:resolvedSessions[conflictIndex].feasibilitySearch||null,
        exercises:resolvedSessions[conflictIndex].map(e=>({id:e.exerciseId,sets:e.sets.length,rest:e.restSeconds})),
        availablePatterns:[...availablePatterns]};
      error.clarification = day.weekday && available.length && !available.includes(day.weekday)
        ? { reason: 'available-days', message: `${day.weekday} is not selected as an available day. Adjust your available days or the weekday labels.` }
        : estimateGeneratedSessionMinutes(resolvedSessions[conflictIndex], profile) > (Number(profile.sessionMinutes) || 45)
          ? { reason: 'duration', message: `${day.name} cannot fit the selected session length. Increase the time or simplify that workout's focuses.` }
          : !fullBodyDoseAllows(day,resolvedSessions[conflictIndex],profile)
            ? {reason:'workload',message:`${day.name} cannot fit your selected effort and workload limits. Choose a different effort setting, frequency or session length.`}
            : { reason: 'capability', message: `${day.name} cannot be built faithfully with your current equipment, restrictions and session length. Adjust those settings or this focus.` };
      throw error;
    }
    return { frequency, structuralSelection, templateId: 'CUSTOM',
      template: { name: sessionDefinitions.map(day => day.name).join(' / '), sessions: sessionDefinitions },
      sessionDefinitions, resolvedSessions, usedCounts };
  }
  const baseTemplateId = structuralSelection.templateId;
  const allowedRegions = trainingSafety.constraints.allowedBodyRegions || [];
  const scopedRegion =
    allowedRegions.length === 1 &&
    ["upper_body", "lower_body"].includes(allowedRegions[0])
      ? allowedRegions[0]
      : null;
  if (scopedRegion && profile.trainingSplitChoice === 'other') {
    const error = new Error('Your requested split cannot be preserved under this body-region restriction. Clarify the weekly structure before building.');
    error.code = 'custom-split-conflict';
    error.clarification = { reason: 'restrictions', message: 'This split conflicts with your body-region restriction. Adjust the requested workout focuses or review the restriction.' };
    throw error;
  }
  const scopedSlots =
    scopedRegion === "upper_body"
      ? [
          slot("horizontal-push", { role: "main" }),
          slot("horizontal-pull", { role: "main" }),
          slot("vertical-push"),
          slot("vertical-pull"),
          slot(["shoulder-isolation", "elbow-flexion", "elbow-extension"], {
            essential: false,
          }),
          slot("core", { essential: false }),
        ]
      : scopedRegion === "lower_body"
        ? [
            slot("squat", { role: "main" }),
            slot("hinge", { role: "main" }),
            slot("single-leg"),
            slot("knee-flexion"),
            slot("calf", { essential: false }),
            slot("core", { essential: false }),
          ]
        : null;
  const templateId = scopedRegion
    ? `SAFETY-${scopedRegion === "upper_body" ? "UPPER" : "LOWER"}`
    : baseTemplateId;
  const template = scopedRegion
    ? {
        name:
          scopedRegion === "upper_body"
            ? "Upper-body training"
            : "Lower-body training",
        sessions: Array.from({ length: frequency }, (_, index) => ({
          name: `${scopedRegion === "upper_body" ? "Upper" : "Lower"} ${String.fromCharCode(65 + index)}`,
          slots: scopedSlots,
        })),
      }
    : PROGRAM_TEMPLATES[templateId];
  const requestedSequence =
    structuralSelection.userRequestedSequence ||
    structuralSelection.canonicalSessionSequence ||
    sequenceForTemplate(templateId, structuralSelection.preference?.id);
  const sessionDefinitions = scopedRegion
    ? template.sessions
    : orderSessionsByStructuralSequence(template.sessions, requestedSequence);
  const explicitSequence = structuralSelection.parsedPreference?.explicitSequence;
  const completeWeekRequested = explicitSequence && (profile.trainingSplitChoice === 'other' || explicitSequence.length >= 4 || explicitSequence.length === frequency);
  if (completeWeekRequested && explicitSequence.join('|') !== sessionDefinitions.map(sessionStructureKey).join('|')) {
    const error = new Error(`Your requested split (${profile.trainingPreferences}) cannot be preserved with this ${frequency}-day setup. Edit your preferred split or schedule before building; no different split has been substituted.`);
    error.code = 'custom-split-conflict';
    throw error;
  }
  return { frequency, structuralSelection, templateId, template, sessionDefinitions };
}

let lastCustomSplitValidation = null;
export function customSplitValidation(profile, trainingSafety = null) {
  if (profile.trainingSplitChoice !== 'other') return { valid: true };
  let key;
  try {
    const selection = selectStructuralTemplate(profile, profile.daysPerWeek);
    // One bounded validation cache for equivalent spelling/separators during
    // typing. No generated plan/draft is cached, and raw text is never changed.
    // All other profile and safety inputs remain part of the capability key.
    key = JSON.stringify([{ ...profile, trainingPreferences: selection.customSessions || selection.templateId }, trainingSafety]);
    if (lastCustomSplitValidation?.key === key) return lastCustomSplitValidation.result;
    const safety = trainingSafety || compileProfileTrainingSafety(profile, Object.values(exerciseCatalog));
    // Leave pending safety clarification to its existing separate workflow.
    // Syntax/count already passed above. An unresolved restriction is not a
    // split error: let BUILD open the existing safety clarification, while
    // buildProgram itself still refuses execution until safety is resolved.
    if (!trainingSafetyBlocks(safety.status)) buildProgram(profile);
    const result = Object.freeze({ valid: true });
    lastCustomSplitValidation = { key, result };
    return result;
  } catch (error) {
    if (error.code === 'custom-split-conflict') {
      const detail = error.clarification || (key
        ? { reason: 'capability', message: 'This structure cannot fit your current equipment, restrictions, available days or training limits. Adjust those settings or the requested focuses.' }
        : otherStructureClarification(profile.trainingPreferences, profile.daysPerWeek));
      const result = Object.freeze({ valid: false, ...detail });
      if (key) lastCustomSplitValidation = { key, result };
      return result;
    }
    throw error;
  }
}

export function customSplitIsValid(profile, trainingSafety = null) {
  return customSplitValidation(profile, trainingSafety).valid;
}

function verifyCustomProgram(program, profile) {
  const requested = profile.trainingSplitChoice === 'other'
    ? selectStructuralTemplate(profile, profile.daysPerWeek).customSessions : null;
  if (requested) {
    const fidelityErrors = customWorkoutFidelityErrors(program, requested, id => {
      const item = exerciseCatalog[id];
      return item && isExerciseAutoGeneratable(item, profile) ? item : null;
    }, profile, new Set(Object.values(exerciseCatalog).filter(item=>isExerciseAutoGeneratable(item,profile)).map(item=>item.pattern)));
    const validation = validateProgram(program, profile, { requireProgramQuality: true });
    if (fidelityErrors.length || !validation.valid) {
      const error = new Error(`The custom structure cannot be preserved within the current training limits: ${[...fidelityErrors, ...validation.errors].join(' ')}`);
      error.code = 'custom-split-conflict';
      error.clarification = fidelityErrors.length
        ? { reason: 'focus-mismatch', message: 'The selected muscle groups could not be preserved in every workout. Review the workout blocks and build again.' }
        : { reason: 'training-limits', message: 'This structure cannot meet the current weekly volume, recovery or session limits without changing your focuses. Adjust the structure or training settings.' };
      throw error;
    }
  }
  return program;
}

function completeDurationPlanning(program, profile, definitions, allowed) {
  const band = durationTargetBand(profile.sessionMinutes);
  const policy = profile.goal === 'Build muscle' ? hypertrophyVolumeTargets(profile) : null;
  const ceiling = initialVolumeCeiling(profile);
  const rejected = new Map();
  const definitionsByKey = new Map(definitions.map(day => [sessionStructureKey(day), day]));
  const overlap = (first, second) => {
    const a = fractionalVolumeForExercises(first.exercises);
    const b = fractionalVolumeForExercises(second.exercises);
    return Object.keys(a).reduce((sum, muscle) => sum + Math.min(a[muscle], b[muscle] || 0), 0);
  };
  const limits = (day, next, item, addedSets, volume) => {
    if(!fullBodyDoseAllows(day,next,profile))return 'full-body-workload-limit';
    const stimulus = stimulusProfileForExercise(item);
    const sessionVolume = fractionalVolumeForExercises(day.exercises);
    for (const [muscle, credit] of Object.entries(stimulus)) {
      const limit = Math.min(ceiling, policy?.[muscle]?.softCap || ceiling,
        policy?.[muscle]?.hardCap || ceiling,
        profile.experience === 'Beginner' && policy ? policy[muscle]?.target || ceiling : ceiling);
      if ((volume[muscle] || 0) + credit * addedSets > limit)
        return profile.experience === 'Beginner' ? 'beginner-weekly-volume-limit' : 'weekly-volume-limit';
      // Do not introduce the existing high-session-volume warning merely to
      // consume time. The original base prescription is not removed here.
      if ((sessionVolume[muscle] || 0) + credit * addedSets > 8) return 'per-session-volume-limit';
    }
    if (!sessionNameMatchesExercises(day, next) || !requiredSessionRolesSatisfied(day, next)) return 'split-coverage';
    for (const neighbour of program.days) {
      if (neighbour === day) continue;
      if ((weekdayGap(day.weekday, neighbour.weekday) === 1 || weekdayGap(neighbour.weekday, day.weekday) === 1) &&
          overlap({ ...day, exercises: next }, neighbour) > overlap(day, neighbour)) return 'adjacent-day-recovery';
    }
    if (estimateGeneratedSessionMinutes(next, profile) > band.target) return 'next-useful-increment-exceeds-time';
    return null;
  };
  const tryExtend = (day, volume) => {
    const counts = {};
    const reject = reason => { counts[reason] = (counts[reason] || 0) + 1; };
    const definition = allMuscleFullBody(day.customFocus) ? definitions[program.days.indexOf(day)] : definitionsByKey.get(day.structureKey);
    const patterns = new Set(day.exercises.map(exercise => exerciseCatalog[exercise.exerciseId]?.pattern));
    const existing = new Set(day.exercises.map(exercise => exercise.exerciseId));
    const slots = (definition?.slots || []).filter(slot => !slot.patterns.some(pattern => patterns.has(pattern)));
    const additions = slots.flatMap(slot => allowed
      .filter(item => slot.patterns.includes(item.pattern) && !existing.has(item.id) &&
        (profile.experience !== 'Beginner' || technicalDemand(item) <= 2))
      .map(item => ({ item, slot })))
      .sort((a, b) => Number(b.slot.essential) - Number(a.slot.essential) ||
        Number(isPriorityExercise(b.item, profile)) - Number(isPriorityExercise(a.item, profile)) ||
        candidateScore(b.item, profile) - candidateScore(a.item, profile) || a.item.id.localeCompare(b.item.id));
    if (day.exercises.length >= (allMuscleFullBody(day.customFocus) ? customFullBodyExerciseLimit(profile) : 8)) reject('eight-exercise-complexity-limit');
    else for (const { item, slot } of additions) {
      // Fewer-hard-sets deliberately limits workload; missing optional slots
      // are not permission to bypass that choice with extra exercise blocks.
      if (isFewerHardSets(profile)) { reject('experience-or-effort-set-limit'); continue; }
      const addition = makeProgramExercise(item, profile, { role: slot.role, requiredRole: slot.essential, slotPatterns: slot.patterns,
        fullBodyProgramming:allMuscleFullBody(day.customFocus),fullBodyLight:day.fullBodyLight });
      const next = [...day.exercises, addition];
      const reason = limits(day, next, item, addition.sets.length, volume);
      if (reason) { reject(reason); continue; }
      day.exercises = day.customFocus ? orderCustomCompoundWork(next,profile,allMuscleFullBody(day.customFocus)) : sequenceMixedUpperExercises(next, day, profile);
      return true;
    }
    if (!additions.length) reject('no-missing-compatible-template-role');
    const rows = day.exercises.map((exercise, index) => ({ exercise, index, item: exerciseCatalog[exercise.exerciseId] }))
      .sort((a, b) => Number(isPriorityExercise(b.item, profile)) - Number(isPriorityExercise(a.item, profile)) ||
        a.exercise.sets.length - b.exercise.sets.length || a.index - b.index);
    for (const { exercise, item } of rows) {
      const prescription = trainingPrescription(profile, item, exercise.programmingRole);
      const maxSets = allMuscleFullBody(day.customFocus) ? customFullBodyMaxSets(profile,day.fullBodyLight) : isFewerHardSets(profile) ? 2
        : profile.experience === 'Beginner' || item.kind === 'power' ? prescription.sets
          : String(profile.effortStyle || '').startsWith('More moderate') ? 4
            : !isPriorityExercise(item,profile) ? Math.max(item.kind==='isolation'?3:4,prescription.sets) : 5;
      if (exercise.sets.length >= maxSets) { reject('experience-or-effort-set-limit'); continue; }
      const next = day.exercises.map(row => row !== exercise ? row : {
        ...row, sets: [...row.sets, { id: uid('set'), weight: null, reps: row.repMin, completed: false, rir: null }],
      });
      const reason = limits(day, next, item, 1, volume);
      if (reason) { reject(reason); continue; }
      day.exercises = next;
      return true;
    }
    rejected.set(day.id, counts);
    return false;
  };
  // Distribute useful increments across shorter sessions before extending one
  // day further. No default workout, random padding, or AI call is involved.
  for (let attempt = 0; attempt < 200; attempt++) {
    const short = program.days.filter(day => estimateGeneratedSessionMinutes(day.exercises, profile) < band.lower)
      .sort((a, b) => estimateGeneratedSessionMinutes(a.exercises, profile) - estimateGeneratedSessionMinutes(b.exercises, profile));
    const volume = weeklyStimulusVolume(program);
    if (!short.some(day => tryExtend(day, volume))) break;
  }
  for (const day of program.days) {
    day.estimatedMinutes = estimateGeneratedSessionMinutes(day.exercises, profile);
    day.durationFidelity = durationFidelityResult(day.estimatedMinutes, band.target, Object.keys(rejected.get(day.id) || {}));
    if (day.durationFidelity.status === 'short-justified') day.durationFidelity.constraintCounts = rejected.get(day.id);
    if (day.estimatedMinutes > band.upper) {
      // Existing minimum sets/required roles may exceed compact availability.
      // Never weaken validation or fabricate an estimate to hide that conflict.
      day.durationFidelity.reasons = ['minimum-required-work-exceeds-time'];
    }
  }
  program.durationFidelity = { version: DURATION_PLANNING_VERSION, requestedMinutes: band.target };
  refreshHypertrophyCoverage(program, profile);
  const checked = validateDurationFidelity(program);
  if (!checked.valid) throw new Error(checked.errors.join(' '));
  return program;
}

export function buildProgram(profile, options = {}) {
  const trainingSafety = compileProfileTrainingSafety(
    profile,
    Object.values(exerciseCatalog),
  );
  if (trainingSafetyBlocks(trainingSafety.status))
    throw new Error(trainingSafety.message || "Training restrictions need review.");
  const { frequency, structuralSelection, templateId, template, sessionDefinitions, resolvedSessions, usedCounts: customUsedCounts } = programStructureFor(profile, trainingSafety);
  const available = (profile.availableDays || []).filter(day => WEEKDAYS.includes(day));
  const allowed = Object.values(exerciseCatalog).filter(item => isExerciseAutoGeneratable(item, profile));
  const usedCounts = customUsedCounts || new Map();
  const budgets = prioritySetBudgets(profile);
  const sessions = sessionDefinitions.map((definition, dayIndex) => {
    const resolved = resolvedSessions?.[dayIndex] || resolveTemplateSession(
      definition,
      profile,
      allowed,
      usedCounts,
      dayIndex,
      budgets,
    );
    const fitted = fitSessionToDuration(
      resolved,
      Number(profile.sessionMinutes) || 45,
      profile,
      definition,
    );
    const emphasized =
      frequency === 5 && definition.name === "Upper"
        ? (profile.priorities || []).filter(
            (value) =>
              value !== "Balanced" &&
              fitted.filter(
                (exercise) =>
                  exerciseCatalog[exercise.exerciseId]?.muscles?.[0] === value,
              ).length >= 2,
          )
        : [];
    const emphasis =
      emphasized.length > 1
        ? `${emphasized.slice(0, -1).join(", ")} & ${emphasized.at(-1)}`
        : emphasized[0];
    const name = emphasis ? `Upper · ${emphasis} emphasis` : definition.name;
    const titleParts = workoutDisplayParts(name);
    return {
      id: uid("program-day"),
      weekday: null,
      location: profile.environment === "Home gym" ? "Home" : "Commercial gym",
      type: "workout",
      name,
      workoutName: titleParts.detail ? titleParts.primary : undefined,
      workoutDescriptor: titleParts.detail || undefined,
      structureKey: sessionStructureKey(definition),
      durationPlanningVersion: DURATION_PLANNING_VERSION,
      ...(definition.customFocus ? { customFocus: [...definition.customFocus] } : {}),
      ...(definition.customFullBodyAccessories ? { customFullBodyAccessories: [...definition.customFullBodyAccessories] } : {}),
      ...(definition.fullBodyProgramming ? {fullBodyProgramming:true,fullBodyLight:definition.fullBodyLight} : {}),
      estimatedMinutes: estimateGeneratedSessionMinutes(fitted, profile),
      exercises: fitted,
    };
  });
  const scheduledDays = sessionDefinitions.every(day => day.weekday) ? sessionDefinitions.map(day => day.weekday) : selectScheduledDays(
    available,
    frequency,
    profile,
    sessions,
  );
  const placedSessions = sessions.map((day, index) => ({
    ...day,
    weekday: scheduledDays[index],
  }));
  const days = placedSessions;
  const splitPreference = structuralSelection.preference
    ? {
        id: structuralSelection.preference.id,
        label: structuralSelection.preference.label,
        honored: structuralSelection.preferenceHonored,
        exactFrequencyMatch: structuralSelection.exactFrequencyMatch,
        fidelity: structuralSelection.fidelity,
        fallbackReason: structuralSelection.fallbackReason,
        structureFamily: structuralSelection.structuralFamily,
        userRequestedSequence: structuralSelection.userRequestedSequence,
      }
    : null;
  const parsed = structuralSelection.parsedPreference;
  const trainingStyle =
    parsed &&
    (parsed.structure ||
      parsed.namedProgram ||
      parsed.progression ||
      parsed.periodization ||
      parsed.styleOverlays?.length)
      ? {
          structure: parsed.structure?.id || null,
          styleOverlays: parsed.styleOverlays,
          progression: parsed.progression,
          periodization: parsed.periodization,
          namedProgram: parsed.namedProgram,
          fidelity: structuralSelection.fidelity || parsed.fidelity,
          userRequestedSequence: parsed.userRequestedSequence,
          confidence: parsed.confidence,
          reasonCodes: parsed.reasonCodes,
        }
      : null;
  const generatedProgram = {
      id: uid("program"),
      name: template.name,
      templateId,
      programmingVersion: 3,
      goal: profile.goal,
      goalAtCreation: trainingGoalKey(profile.goal),
      createdAt: new Date().toISOString(),
      version: 1,
      source: structuralSelection.customSessions ? "custom-structure" : "fixed-template",
      profileSnapshot: structuredClone(profile),
      splitPreference,
      trainingStyle,
      trainingStructure: {
        structureFamily:
          structuralSelection.structuralFamily ||
          structureIdForTemplate(templateId),
        canonicalSessionSequence:
          structuralSelection.canonicalSessionSequence ||
          sequenceForTemplate(templateId),
        userRequestedSequence: structuralSelection.userRequestedSequence,
        scheduledSessionSequence: days.map((day) => day.structureKey),
        schedulingFlexibility: structuralSelection.schedulingFlexibility,
        recoveryRelationships: structuralSelection.recoveryRelationships,
        fidelity: structuralSelection.fidelity,
      },
      volumeCeiling: initialVolumeCeiling(profile),
      conditioning: conditioningForProfile(profile),
      includeRecommendedWarmups: profile.recommendedWarmupsEnabled !== false,
      trainingSafety: {
        parserVersion: trainingSafety.parserVersion,
        policyVersion: trainingSafety.policyVersion,
        constraintHash: trainingSafety.constraintHash,
      },
      days,
  };
  rebalanceHypertrophyFloors(generatedProgram, profile, allowed, usedCounts);
  balanceCustomLowerAccessories(generatedProgram,profile,allowed);
  balanceCustomBackPlanes(generatedProgram,profile,allowed);
  generatedProgram.days = adaptConsecutiveSessionRecovery(generatedProgram.days, profile);
  const finalized = enforceInitialVolumeCeilings(generatedProgram, profile);
  const finish = program => {
    for(const day of program.days)if(day.customFocus){
      day.exercises=orderCustomCompoundWork(day.exercises,profile,allMuscleFullBody(day.customFocus));
      day.exercises=fitSessionToDuration(day.exercises,Number(profile.sessionMinutes)||45,profile,day);
    }
    completeDurationPlanning(program, profile, sessionDefinitions, allowed);
    program.generationGuidance=generatedPlanGuidance(program,profile);
    program.trainingBlock = createTrainingBlock(program);
    return verifyCustomProgram(program, profile);
  };
  finalized.trainingBlock = createTrainingBlock(finalized);
  if (options.skipPriorityPostconditions) return finish(finalized);
  const hasManualPriority = priorityProgrammingGroupsForProfile(profile).some(
    (group) => group.source === "manual",
  );
  if (!hasManualPriority || profile.goal !== "Build muscle") return finish(finalized);
  const neutralProfile = {
    ...profile,
    priorities: ["Balanced"],
    prioritySources: {
      ...(profile.prioritySources || {}),
      manual: [],
    },
  };
  const baseline = buildProgram(neutralProfile, {
    skipPriorityPostconditions: true,
  });
  const prioritized = enforceManualPriorityPostconditions(
    finalized,
    baseline,
    profile,
  );
  prioritized.trainingBlock = normalizeTrainingBlock(prioritized);
  return finish(prioritized);
}

const REPLACEMENT_GENERATOR_VERSION = 1;
const replacementSlots = (program) =>
  (program?.days || []).flatMap((day, dayIndex) =>
    (day.exercises || []).map((exercise, exerciseIndex) => ({
      day,
      dayIndex,
      exercise,
      exerciseIndex,
    })),
  );
const replacementHistoryCounts = (workouts = []) => {
  const counts = new Map();
  for (const workout of workouts || [])
    for (const exercise of workout.exercises || [])
      if ((exercise.sets || []).some((set) => set.completed))
        counts.set(
          exercise.exerciseId,
          (counts.get(exercise.exerciseId) || 0) + 1,
        );
  return counts;
};
const correspondingReplacementExercise = (
  currentProgram,
  candidateDay,
  dayIndex,
  exerciseIndex,
) => {
  const currentDay =
    currentProgram?.days?.find((day) => day.weekday === candidateDay.weekday) ||
    currentProgram?.days?.find(
      (day) =>
        candidateDay.structureKey && day.structureKey === candidateDay.structureKey,
    ) ||
    currentProgram?.days?.[dayIndex];
  return currentDay?.exercises?.[exerciseIndex] || null;
};
export function replacementProgramDifference(candidate, currentProgram) {
  const slots = replacementSlots(candidate);
  const changed = slots.filter(({ day, dayIndex, exercise, exerciseIndex }) =>
    exercise.exerciseId !==
    correspondingReplacementExercise(
      currentProgram,
      day,
      dayIndex,
      exerciseIndex,
    )?.exerciseId,
  ).length;
  return {
    changed,
    total: slots.length,
    ratio: slots.length ? changed / slots.length : 0,
  };
}
function replacementVariantSeed(profile, currentProgram, generation) {
  const fingerprint = JSON.stringify({
    goal: profile.goal,
    experience: profile.experience,
    daysPerWeek: profile.daysPerWeek,
    availableDays: profile.availableDays,
    sessionMinutes: profile.sessionMinutes,
    equipment: profile.equipment,
    priorities: profile.priorities,
    exercisePreference: profile.exercisePreference,
    effortStyle: profile.effortStyle,
    templateId: currentProgram?.templateId,
    generation,
    generatorVersion: REPLACEMENT_GENERATOR_VERSION,
  });
  let hash = 2166136261;
  for (const character of fingerprint) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return `replacement-${REPLACEMENT_GENERATOR_VERSION}-${(hash >>> 0).toString(36)}`;
}
export function buildReplacementProgram(
  profile,
  currentProgram,
  workouts = [],
) {
  const program = buildProgram(profile);
  const generation = Math.max(
    1,
    Number(currentProgram?.replacementGeneration || 0) + 1,
  );
  const initialDifference = replacementProgramDifference(program, currentProgram);
  const minimumChanged = Math.min(
    initialDifference.total,
    initialDifference.total <= 1
      ? initialDifference.total
      : Math.max(2, Math.ceil(initialDifference.total * 0.3)),
  );
  const historyCounts = replacementHistoryCounts(workouts);
  const occupied = new Set(
    replacementSlots(program).map(({ exercise }) => exercise.exerciseId),
  );
  const unchangedSlots = replacementSlots(program)
    .filter(({ day, dayIndex, exercise, exerciseIndex }) =>
      exercise.exerciseId ===
      correspondingReplacementExercise(
        currentProgram,
        day,
        dayIndex,
        exerciseIndex,
      )?.exerciseId,
    )
    .sort(
      (a, b) =>
        (historyCounts.get(a.exercise.exerciseId) || 0) -
          (historyCounts.get(b.exercise.exerciseId) || 0) ||
        a.exerciseIndex - b.exerciseIndex ||
        a.dayIndex - b.dayIndex,
    );
  const firstByDay = [];
  const remaining = [];
  const seenDays = new Set();
  for (const slot of unchangedSlots)
    if (!seenDays.has(slot.dayIndex)) {
      seenDays.add(slot.dayIndex);
      firstByDay.push(slot);
    } else remaining.push(slot);
  const orderedSlots = [...firstByDay, ...remaining];
  let difference = initialDifference;
  for (const { exercise, dayIndex, exerciseIndex } of orderedSlots) {
    if (difference.changed >= minimumChanged) break;
    const current = exerciseCatalog[exercise.exerciseId];
    if (!current) continue;
    occupied.delete(exercise.exerciseId);
    const alternatives = compatibleReplacementCandidates(
      exercise,
      profile,
      [...occupied],
    ).filter(
      (item) =>
        !occupied.has(item.id) &&
        item.kind === current.kind &&
        item.pattern === current.pattern,
    );
    if (!alternatives.length) {
      occupied.add(exercise.exerciseId);
      continue;
    }
    const topAlternatives = alternatives.slice(0, Math.min(3, alternatives.length));
    const replacement =
      topAlternatives[
        (generation + dayIndex + exerciseIndex - 1) % topAlternatives.length
      ];
    const replaced = { ...exercise, exerciseId: replacement.id, restSeconds: replacement.restSeconds };
    const nextExercises = program.days[dayIndex].exercises.map(row => row === exercise ? replaced : row);
    const timeLimit = allMuscleFullBody(program.days[dayIndex].customFocus)
      ? Number(profile.sessionMinutes) || 45 : durationTargetBand(profile.sessionMinutes).upper;
    if (estimateGeneratedSessionMinutes(nextExercises, profile) > timeLimit) {
      occupied.add(exercise.exerciseId);
      continue;
    }
    exercise.exerciseId = replacement.id;
    exercise.restSeconds = replacement.restSeconds;
    exercise.defaultIncrement = replacement.increment;
    occupied.add(replacement.id);
    difference = replacementProgramDifference(program, currentProgram);
  }
  const safety = compileProfileTrainingSafety(profile, Object.values(exerciseCatalog));
  completeDurationPlanning(program, profile, programStructureFor(profile, safety).sessionDefinitions,
    Object.values(exerciseCatalog).filter(item => isExerciseAutoGeneratable(item, profile)));
  program.trainingBlock = createTrainingBlock(program);
  return verifyCustomProgram({
    ...program,
    source: "personalized-replacement",
    generatorVersion: REPLACEMENT_GENERATOR_VERSION,
    replacementGeneration: generation,
    variantSeed: replacementVariantSeed(profile, currentProgram, generation),
    replacementSummary: {
      ...difference,
      minimumChanged,
      limitedBySafeAlternatives: difference.changed < minimumChanged,
    },
  }, profile);
}
export function validateProgram(program, profile = null, options = {}) {
  const errors = [];
  let recoveryConflict;
  if (!program || !Array.isArray(program.days))
    return { valid: false, errors: ["Program is missing days."] };
  const trainingSafety = profile && options.ignoreTrainingSafety !== true
    ? compileProfileTrainingSafety(profile, Object.values(exerciseCatalog))
    : null;
  if (trainingSafety && trainingSafetyBlocks(trainingSafety.status))
    errors.push(trainingSafety.message || "Training restrictions need review.");
  if (trainingSafety && !trainingSafetyBlocks(trainingSafety.status))
    for (const day of program.days || [])
      for (const exercise of day.exercises || []) {
        const item = exerciseCatalog[exercise.exerciseId] || exercise.importedExercise;
        if (item && !exerciseAllowedByTrainingSafety(item, trainingSafety))
          errors.push(`${item.name} conflicts with the current training restrictions.`);
        const minimumRir =
          trainingSafety.constraints.minRirByExerciseId?.[exercise.exerciseId];
        if (
          item &&
          Number.isFinite(minimumRir) &&
          Number(exercise.targetRir) < minimumRir
        )
          errors.push(
            `${item.name} must stay at least ${minimumRir} reps in reserve because of the current training restrictions.`,
          );
      }
  if (
    profile?.goal === "Lose fat" &&
    options.allowImportedExercises !== true &&
    // Scratch workouts have no generator-provided conditioning block.
    !(program.source === "manual" && !program.conditioning) &&
    program.source !== "ai-import"
  ) {
    const conditioning = program.conditioning;
    if (
      !conditioning ||
      !Number.isInteger(conditioning.sessionsPerWeek) ||
      conditioning.sessionsPerWeek < 1 ||
      conditioning.sessionsPerWeek > 3 ||
      !Number.isInteger(conditioning.durationMinutes) ||
      conditioning.durationMinutes < 10 ||
      conditioning.durationMinutes > 60 ||
      !String(conditioning.intensity || "").trim() ||
      !String(conditioning.modalities || "").trim() ||
      !String(conditioning.placement || "").trim()
    )
      errors.push(
        "Fat-loss program is missing a valid conditioning prescription.",
      );
  }
  const allowImportedExercises =
    options.allowImportedExercises === true || program.source === "ai-import";
  const allowSingleExercise =
    allowImportedExercises || program.source === "manual";
  if (
    profile?.daysPerWeek &&
    program.days.length !== Number(profile.daysPerWeek)
  )
    errors.push("Workout day count does not match profile.");
  const allowedDays = new Set(
    profile?.availableDays?.length ? profile.availableDays : WEEKDAYS,
  );
  const seenDays = new Set();
  const seenInstanceIds = new Set();
  const seenSupersetIds = new Set();
  for (const day of program.days) {
    if (!day.id || seenInstanceIds.has(day.id))
      errors.push(
        `Invalid or duplicate program day ID: ${day.id || "missing"}.`,
      );
    else seenInstanceIds.add(day.id);
    if (
      !WEEKDAYS.includes(day.weekday) ||
      !allowedDays.has(day.weekday) ||
      seenDays.has(day.weekday)
    )
      errors.push(`Invalid scheduled day: ${day.weekday}`);
    seenDays.add(day.weekday);
    const minimumExercises = allowSingleExercise ? 1 : 2;
    const maximumExercises = allowImportedExercises ? 30 : 8;
    if (
      !Array.isArray(day.exercises) ||
      day.exercises.length < minimumExercises ||
      day.exercises.length > maximumExercises
    )
      errors.push(`Invalid workload on ${day.weekday}.`);
    const inferredLocation =
      profile?.environment === "Home gym" ? "Home" : "Commercial gym";
    const location = day.location || inferredLocation;
    if (
      !["Commercial gym", "Home"].includes(location) ||
      (profile?.environment === "Commercial gym" &&
        location !== "Commercial gym") ||
      (profile?.environment === "Home gym" && location !== "Home")
    )
      errors.push(`Invalid training location on ${day.weekday}.`);
    const validationProfile =
      options.ignoreTrainingSafety === true
        ? { ...profile, ignoreTrainingSafety: true }
        : profile;
    const dayProfile =
      validationProfile?.environment === "Both" && location === "Home"
        ? {
            ...validationProfile,
            equipment: (validationProfile.equipment || []).filter(
              (value) => value !== "full gym",
            ),
          }
        : validationProfile;
    const seen = new Set();
    for (const exercise of day.exercises || []) {
      const item = exerciseCatalog[exercise.exerciseId];
      const customImportedExercise =
        !item &&
        Boolean(exercise.importedName) &&
        ((allowImportedExercises || program.source === "manual") &&
          String(exercise.exerciseId || "").startsWith("imported-custom-") ||
          (exercise.exerciseSource === "custom" &&
            exercise.importedExercise?.id === exercise.exerciseId));
      if (
        (!item && !customImportedExercise) ||
        (!allowImportedExercises && seen.has(exercise.exerciseId))
      )
        errors.push(`Invalid or duplicate exercise on ${day.weekday}.`);
      if (!exercise.id || seenInstanceIds.has(exercise.id))
        errors.push(
          `Invalid or duplicate program exercise ID: ${exercise.id || "missing"}.`,
        );
      else seenInstanceIds.add(exercise.id);
      if (!allowImportedExercises && isExerciseGloballyBlocked(item || exercise))
        errors.push(
          `${globallyBlockedExerciseLabel(item || exercise)} is not available in Rook programs.`,
        );
      else if (
        !allowImportedExercises &&
        item &&
        dayProfile &&
        !isExerciseAllowed(item, dayProfile)
      )
        errors.push(
          `${item.name} is incompatible with the equipment available on ${day.weekday}.`,
        );
      seen.add(exercise.exerciseId);
      const min = exercise.repMin ?? exercise.repRange?.[0];
      const max = exercise.repMax ?? exercise.repRange?.[1];
      const validRest =
        (allowImportedExercises && exercise.restSeconds === null) ||
        (exercise.restSeconds >= 30 && exercise.restSeconds <= 300);
      const partialAllowed=allowImportedExercises && options.allowPartialImported && exercise.partialPrescription;
      if (
        !Array.isArray(exercise.sets) ||
        (!partialAllowed && exercise.sets.length < 1) ||
        exercise.sets.length > (allowImportedExercises ? 20 : 6) ||
        (!partialAllowed && !(allowImportedExercises && (hasOpenRepTarget(exercise)||hasUnspecifiedRepTarget(exercise)&&exerciseMeasure(exercise)!=='seconds')) && !(min > 0 && max >= min)) ||
        (!partialAllowed && Boolean(exercise.partialPrescription)) ||
        !(exercise.defaultIncrement > 0) ||
        !validRest ||
        (exercise.targetRir !== undefined &&
          exercise.targetRir !== null &&
          !(exercise.targetRir >= 0 && exercise.targetRir <= 4))
      )
        errors.push(`Invalid prescription for ${exercise.exerciseId}.`);
      for (const set of exercise.sets || []) {
        if (!set.id || seenInstanceIds.has(set.id))
          errors.push(`Invalid or duplicate set ID: ${set.id || "missing"}.`);
        else seenInstanceIds.add(set.id);
        if (
          set.weight !== null &&
          set.weight !== undefined &&
          (!Number.isFinite(Number(set.weight)) || Number(set.weight) < 0)
        )
          errors.push(`Invalid set weight for ${exercise.exerciseId}.`);
      }
    }
    for (const error of validateSupersetExercises(day.exercises || []))
      errors.push(error);
    for (const supersetId of new Set(
      (day.exercises || [])
        .map((exercise) => exercise.supersetId)
        .filter(Boolean),
    )) {
      if (seenSupersetIds.has(supersetId))
        errors.push(
          "This plan has an invalid superset. Remove and recreate the pairing.",
        );
      seenSupersetIds.add(supersetId);
    }
    const calculatedMinutes = estimateWorkoutMinutes(day, profile || program.profileSnapshot || {}, program);
    const availableMinutes = Number(
      profile?.sessionMinutes || day.estimatedMinutes,
    );
    const durationLimit = Math.max(
      availableMinutes + 5,
      Math.ceil(availableMinutes * 1.15),
    );
    if (
      !Number.isFinite(Number(day.estimatedMinutes)) ||
      Math.abs(Number(day.estimatedMinutes) - calculatedMinutes) > 5 ||
      calculatedMinutes > durationLimit
    )
      errors.push(`Estimated duration is incompatible on ${day.weekday}.`);
  }
  if (!allowImportedExercises)
    for (const [muscle, sets] of Object.entries(weeklyFractionalVolume(program))) {
      const hardCap = profile?.goal === "Build muscle"
        ? hypertrophyVolumeTargets(profile)[muscle]?.hardCap || 20
        : 20;
      if (sets > hardCap)
        errors.push(`${muscle} exceeds the hard weekly volume limit of ${hardCap}.`);
    }
  // Generated minimum-volume targets describe the generator's output. An
  // explicitly edited preview may deliberately remove work, just like Edit
  // plan; structural, restriction and maximum-volume checks still apply.
  if (!allowImportedExercises && profile?.goal === "Build muscle" && program.volumeTargets && (!program.userEdited || options.requireProgramQuality)) {
    const volume = weeklyStimulusVolume(program);
    const targets = hypertrophyVolumeTargets(profile);
    const requestedMuscles=program.days.every(day=>day.customFocus?.length)
      ? new Set(program.days.flatMap(day=>customFocusGroups(day.customFocus).flat())) : null;
    for (const [muscle, policy] of Object.entries(targets)) {
      if(requestedMuscles && !requestedMuscles.has(muscle))continue;
      const constrained = program.coverageConstrained?.[muscle];
      if ((volume[muscle] || 0) < policy.floor &&
          (!constrained || constrained.actual !== (volume[muscle] || 0) || constrained.floor !== policy.floor || !constrained.reason))
        errors.push(`${muscle} is below its weekly floor without a recorded constraint reason.`);
    }
  }
  if (
    program.source === "fixed-template" &&
    (!PROGRAM_TEMPLATES[program.templateId] ||
      PROGRAM_TEMPLATES[program.templateId].sessions.length !==
        program.days.length)
  )
    errors.push("Fixed program structure is invalid.");
  if (
    !options.preserveSchedule &&
    program.source !== "ai-import" &&
    program.days.length > 1
  ) {
    const chronological = [...program.days].sort(
      (a, b) => WEEKDAYS.indexOf(a.weekday) - WEEKDAYS.indexOf(b.weekday),
    );
    const focusVariety = new Set(chronological.map(sessionFocus));
    for (let index = 0; index < chronological.length; index++) {
      const current = chronological[index];
      const next = chronological[(index + 1) % chronological.length];
      const distance =
        (WEEKDAYS.indexOf(next.weekday) -
          WEEKDAYS.indexOf(current.weekday) +
          7) %
        7;
      const currentFocus = sessionFocus(current);
      const nextFocus = sessionFocus(next);
      if (
        focusVariety.size > 1 &&
        distance === 1 &&
        currentFocus === nextFocus &&
        ["upper", "lower", "full", "push", "pull"].includes(currentFocus)
      ) {
        errors.push(
          `Recovery conflict: consecutive ${currentFocus} sessions across ${current.weekday} to ${next.weekday}.`,
        );
        recoveryConflict=[current.weekday,next.weekday];
        break;
      }
    }
  }
  if (options.requireProgramQuality)
    errors.push(...programQualityErrors(program));
  return { valid: errors.length === 0, errors, ...(recoveryConflict && {recoveryConflict}) };
}
function resolveCatalogId(value) {
  if (exerciseCatalog[value]) return value;
  const slug = (text) =>
    String(text)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  return (
    Object.values(exerciseCatalog).find(
      (item) => slug(item.name) === slug(value),
    )?.id || null
  );
}
export function normalizedExerciseName(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLocaleLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}
function compactExerciseName(value) {
  return normalizedExerciseName(value).replace(/\s+/g, "");
}
const EXECUTION_MODIFIER_PREFIX =
  /^(?:(?:slow\s+)?eccentric|ekscentricn(?:i|a|o)|tempo|paused?)\s+/u;
const EXECUTION_MODIFIER_SUFFIXES = [
  /\s+(?:(?:\d+(?:[.,]\d+)?\s*(?:s|sec|seconds?|sek|sekund(?:a|e|i)?))\s+)?(?:isometric|iso|izometricn(?:i|a|o)|izometricen)\s+(?:hold|zadrzek|zadrzevanje)(?:\s+\d+(?:[.,]\d+)?\s*(?:s|sec|seconds?|sek|sekund(?:a|e|i)?))?$/u,
  /\s+(?:paused?|with\s+(?:a\s+)?pause|s\s+pavzo|s\s+premorom|z\s+zadrzkom)$/u,
  /\s+(?:(?:\d+\s+){1,3})?tempo(?:\s+(?:\d+\s*){1,4})?$/u,
  /\s+(?:(?:slow\s+)?eccentric|ekscentricn(?:i|a|o)(?:\s+del)?)$/u,
];
export function exerciseNameWithoutExecutionModifier(value) {
  const normalized = normalizedExerciseName(value);
  if (!normalized) return "";
  let candidate = normalized.replace(EXECUTION_MODIFIER_PREFIX, "");
  for (const pattern of EXECUTION_MODIFIER_SUFFIXES)
    candidate = candidate.replace(pattern, "");
  return candidate.trim().replace(/\s+/g, " ");
}
const IMPORTED_EXERCISE_NAMES_REQUIRING_REVIEW = new Set([
  "balance",
  "ravnotezje",
]);
export function importedExerciseNameNeedsReview(value) {
  return IMPORTED_EXERCISE_NAMES_REQUIRING_REVIEW.has(
    normalizedExerciseName(value),
  );
}
function pluralizedExerciseName(value) {
  const words = normalizedExerciseName(value).split(" ").filter(Boolean);
  if (!words.length) return "";
  const last = words.at(-1);
  if (/[^aeiou]y$/u.test(last)) words[words.length - 1] = `${last.slice(0, -1)}ies`;
  else if (/(?:ss|x|z|ch|sh)$/u.test(last)) words[words.length - 1] = `${last}es`;
  else if (!/s$/u.test(last)) words[words.length - 1] = `${last}s`;
  return words.join(" ");
}
function catalogExerciseNames(item) {
  return [item?.name, ...(item?.aliases || [])].filter(Boolean);
}
export function exerciseMatchesQuery(item, query) {
  const normalizedQuery = normalizedExerciseName(query);
  if (!normalizedQuery) return true;
  const compactQuery = compactExerciseName(query);
  return catalogExerciseNames(item).some(
    (value) => {
      const normalizedValue = normalizedExerciseName(value);
      const pluralValue = pluralizedExerciseName(value);
      return (
        normalizedValue.includes(normalizedQuery) ||
        pluralValue.includes(normalizedQuery) ||
        normalizedQuery
          .split(" ")
          .filter(Boolean)
          .every((token) => normalizedValue.includes(token)) ||
        compactExerciseName(normalizedValue).includes(compactQuery) ||
        compactExerciseName(pluralValue).includes(compactQuery)
      );
    },
  );
}
// Ranking only: callers retain query membership and all eligibility filters.
export function rankExerciseSearch(candidates, query) {
  const normalized = normalizedExerciseName(query);
  if (!normalized) return candidates;
  const compact = compactExerciseName(normalized);
  const tokens = normalized.split(' ');
  const forms = value => [normalizedExerciseName(value), pluralizedExerciseName(value)];
  const queryForms = new Set(forms(query).map(compactExerciseName));
  const whole = value => forms(value).some(form => queryForms.has(compactExerciseName(form)));
  const tier = item => {
    if (whole(item.name)) return 0;
    if ((item.aliases || []).some(whole)) return 1;
    const names = catalogExerciseNames(item);
    if (names.some(name => forms(name).some(form => form.startsWith(normalized) || compactExerciseName(form).startsWith(compact)))) return 2;
    if (names.some(name => tokens.every(token => normalizedExerciseName(name).includes(token)))) return 3;
    return 4;
  };
  // Whole-query equivalence only, not the importer's broader modifier rules.
  // Prefer a unique canonical target only within a tied relevance tier.
  const catalog = Object.values(exerciseCatalog);
  const primary = catalog.filter(item => whole(item.name));
  const fullMatches = primary.length ? primary : catalog.filter(item => (item.aliases || []).some(whole));
  const canonical = fullMatches.filter(item => !item.id.startsWith('wg-'));
  const target = canonical.length === 1 ? canonical[0].id : fullMatches.length === 1 ? fullMatches[0].id : null;
  return candidates.map((item, index) => ({ item, index, tier: tier(item) }))
    .sort((a, b) => a.tier - b.tier || Number(b.item.id === target) - Number(a.item.id === target) || a.index - b.index)
    .map(entry => entry.item);
}
const exerciseSearchMuscles = new Map([
  ...CUSTOM_EXERCISE_MUSCLES.map(muscle => [normalizedExerciseName(muscle), muscle]),
  ...CUSTOM_FOCUS_ALIASES.core.map(alias => [alias, 'Core']),
]);

// Explicit interactive search, distinct from strict importer identity matching.
export function searchExercises(candidates, query, options) {
  return createExerciseSearchIndex(candidates, options)(query);
}
// Prepared local search. Exact names and aliases retain their existing order;
// small typo suggestions are considered when there is no complete exact name.
export function createExerciseSearchIndex(items, { searchMuscles = false } = {}) {
  if(!items.length)return()=>[];
  const prepared = new Map();
  const name = value => {
    const normalized = normalizedExerciseName(value);
    const plural = pluralizedExerciseName(value);
    return { normalized, plural, compact: normalized.replace(/\s+/g, ''), pluralCompact: plural.replace(/\s+/g, ''), typoForms:[...new Set([normalized,...(normalized.split(' ').at(-1)?.length>=4?[plural]:[])])].map(prepareTypoText) };
  };
  const prepare = item => {
    if (!prepared.has(item)) prepared.set(item, { item, primary: name(item.name), aliases: (item.aliases || []).filter(Boolean).map(name) });
    return prepared.get(item);
  };
  const entries = items.map(prepare);
  const canonical = Object.values(exerciseCatalog).map(prepare);
  return (query, occupied = new Set()) => {
    const normalized = normalizedExerciseName(query);
    const available = entries.filter(entry => !occupied.has(entry.item.id));
    if (!normalized) return available.map(entry => entry.item);
    const muscle = searchMuscles && exerciseSearchMuscles.get(normalized);
    if (muscle) {
      const primary = [], secondary = [];
      for (const { item } of available) {
        const position = item.muscles?.indexOf(muscle) ?? -1;
        if (position === 0) primary.push(item);
        else if (position > 0) secondary.push(item);
      }
      return primary.concat(secondary);
    }
    const compact = normalized.replace(/\s+/g, ''), tokens = normalized.split(' ');
    const queryForms = new Set([compact, pluralizedExerciseName(query).replace(/\s+/g, '')]);
    const whole = form => queryForms.has(form.compact) || queryForms.has(form.pluralCompact);
    const names = entry => [entry.primary, ...entry.aliases];
    const primary = canonical.filter(entry => whole(entry.primary));
    const fullMatches = primary.length ? primary : canonical.filter(entry => entry.aliases.some(whole));
    const targets = fullMatches.filter(entry => !entry.item.id.startsWith('wg-'));
    const target = targets.length === 1 ? targets[0].item.id : fullMatches.length === 1 ? fullMatches[0].item.id : null;
    const matches = form => form.normalized.includes(normalized) || form.plural.includes(normalized) ||
      tokens.every(token => form.normalized.includes(token)) || form.compact.includes(compact) || form.pluralCompact.includes(compact);
    const tier = entry => {
      if (whole(entry.primary)) return 0;
      if (entry.aliases.some(whole)) return 1;
      const forms = names(entry);
      if (forms.some(form => form.normalized.startsWith(normalized) || form.plural.startsWith(normalized) || form.compact.startsWith(compact) || form.pluralCompact.startsWith(compact))) return 2;
      if (forms.some(form => tokens.every(token => form.normalized.includes(token)))) return 3;
      return 4;
    };
    const strict=available.filter(entry => names(entry).some(matches));
    const ranked=strict
      .map((entry, index) => ({ item: entry.item, index, tier: tier(entry) }))
      .sort((a,b) => a.tier - b.tier || Number(b.item.id === target) - Number(a.item.id === target) || a.index - b.index)
      .map(entry => entry.item);
    if(strict.some(entry=>names(entry).some(whole))||compact.length<4||normalized.length>128)return ranked;
    const matched=new Set(strict),typoQuery=prepareTypoText(normalized),typoCache=new Map();
    const suggestions=available.filter(entry=>!matched.has(entry)).map((entry,index)=>({item:entry.item,index,score:Math.min(...names(entry).map((form,i)=>Math.min(...form.typoForms.map(name=>typoNameScore(name,typoQuery,typoCache)))+Number(i>0)))}))
      .filter(entry=>Number.isFinite(entry.score)).sort((a,b)=>a.score-b.score||a.index-b.index).map(entry=>entry.item);
    // A partial match that only crosses a removed word boundary ("squatt"
    // inside "squat thrust") must not outrank a corrected whole word (Squat).
    const textual=new Set(strict.filter(entry=>names(entry).some(form=>form.normalized.includes(normalized)||form.plural.includes(normalized)||tokens.every(token=>form.normalized.includes(token)))).map(entry=>entry.item));
    return ranked.filter(item=>textual.has(item)).concat(suggestions,ranked.filter(item=>!textual.has(item)));
  };
}
function importedSourceName(value) {
  const cleaned = String(value || "")
    .trim()
    .replace(/^\s*(?:[-*•◦]+|\d+[.)])\s*/, "");
  const setWord =
    "(?:sets?|series|s[eé]ries?|serie|serije?|serii|zestawy|s[aä]tze?|seturi|подход(?:а|ов|ы)?|серии|세트|セット|[组組])";
  const prescription = cleaned.search(
    new RegExp(
      `\\s*(?:[-–—:|]\\s*)?(?:\\d+\\s*(?:x|×)\\s*\\d+|\\d+\\s*${setWord}(?=\\s|\\d|$)|${setWord}\\s*[:=]?\\s*\\d+)`,
      "iu",
    ),
  );
  return (prescription >= 0 ? cleaned.slice(0, prescription) : cleaned)
    .replace(/[\s:|–—-]+$/g, "")
    .trim();
}
function stripImportedExerciseClassification(value) {
  return importedSourceName(value)
    .replace(
      /\s*\(\s*(?:compound(?:\s+exercise)?|isolation(?:\s+exercise)?|accessory(?:\s+exercise)?|warm[- ]?up|core)\s*\)?\s*$/iu,
      "",
    )
    .trim();
}
export function splitImportedExerciseLabel(value) {
  const cleaned = stripImportedExerciseClassification(value);
  if (!cleaned || matchImportedExerciseName(cleaned).exerciseId)
    return { name: cleaned, note: null };
  const annotated = cleaned.match(/^(.+?)\s*\(\s*([^()]*)\)?\s*$/u);
  if (!annotated) return { name: cleaned, note: null };
  const name = annotated[1].trim();
  const note = annotated[2].trim();
  if (!name || !note || !matchImportedExerciseName(name).exerciseId)
    return { name: cleaned, note: null };
  return { name, note };
}
export function cleanImportedExerciseLabel(value) {
  return splitImportedExerciseLabel(value).name;
}
export function authoritativeImportedExerciseNames(sourceText, proposedNames) {
  return findImportedOccurrences(sourceText, proposedNames).map(
    (item) => item.name,
  );
}
function searchableImportedSource(value) {
  const raw = String(value || "");
  let normalized = "";
  const map = [];
  for (let index = 0; index < raw.length;) {
    const point = raw.codePointAt(index);
    const character = String.fromCodePoint(point);
    const width = character.length;
    const folded = character
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLocaleLowerCase();
    for (const part of folded) {
      if (/\p{L}|\p{N}/u.test(part)) {
        normalized += part;
        map.push(index);
      } else if (normalized && normalized.at(-1) !== " ") {
        normalized += " ";
        map.push(index);
      }
    }
    index += width;
  }
  return { raw, normalized, map };
}
function findImportedOccurrences(sourceText, proposedNames) {
  const source = searchableImportedSource(sourceText);
  let cursor = 0;
  return proposedNames.map((value) => {
    const proposed = importedSourceName(value);
    const target = normalizedExerciseName(proposed);
    if (!target)
      throw new Error("Imported exercise is missing its source name.");
    let index = source.normalized.indexOf(target, cursor);
    while (index >= 0) {
      const before = source.normalized[index - 1];
      const after = source.normalized[index + target.length];
      if ((!before || before === " ") && (!after || after === " ")) break;
      index = source.normalized.indexOf(target, index + 1);
    }
    if (index < 0)
      throw new Error(
        `Imported exercise "${proposed}" was not found exactly in the source plan. Exercise names and qualifiers must be preserved.`,
      );
    const rawStart = source.map[index];
    const rawLast = source.map[index + target.length - 1];
    const rawEnd =
      rawLast + String.fromCodePoint(source.raw.codePointAt(rawLast)).length;
    cursor = index + target.length;
    return {
      name: source.raw.slice(rawStart, rawEnd).trim(),
      rawStart,
      rawEnd,
    };
  });
}
function explicitKgPrescription(source, setCount, defaultUnit = null) {
  const text = String(source);
  const normalizeLoad = (value, unit) => {
    const numeric = Number(String(value).trim().replace(",", "."));
    if (!Number.isFinite(numeric)) return NaN;
    return Number(
      ((unit === "lb" ? numeric * KG_PER_LB : numeric)).toFixed(2),
    );
  };
  const normalizedUnit = (value) =>
    /^(?:lb|lbs)$/iu.test(String(value || ""))
      ? "lb"
      : /^(?:kg|kgs)$/iu.test(String(value || ""))
        ? "kg"
        : defaultUnit === "lb" || defaultUnit === "kg"
          ? defaultUnit
          : null;
  const sharedRepsSequence = text.match(
    /(\d+(?:[.,]\d+)?(?:\s*\/\s*\d+(?:[.,]\d+)?){1,19})\s*(kg|kgs|lb|lbs)?\s*(?:[x×*]\s*)?\d+\s*(?:reps?|repov|ponovitev|ponovitve|ponavljanj|wdh|repeticiones?)\b/iu,
  );
  const sharedUnit = normalizedUnit(sharedRepsSequence?.[2]);
  const sharedValues =
    sharedRepsSequence && sharedUnit
      ? sharedRepsSequence[1]
          .split("/")
          .map((value) => normalizeLoad(value, sharedUnit))
      : [];
  const explicitSlash = text.match(
    /(\d+(?:[.,]\d+)?(?:\s*\/\s*\d+(?:[.,]\d+)?){1,19})\s*(kg|kgs|lb|lbs)\b/iu,
  );
  const slashUnit = normalizedUnit(explicitSlash?.[2]);
  const slashValues =
    explicitSlash && slashUnit
      ? explicitSlash[1]
          .split("/")
          .map((value) => normalizeLoad(value, slashUnit))
      : [];
  const directValues = [
    ...text.matchAll(/(\d+(?:[.,]\d+)?)\s*(kg|kgs|lb|lbs)\b/giu),
  ].map((match) => normalizeLoad(match[1], normalizedUnit(match[2])));
  const groupedSetValues = [
    ...text.matchAll(
      /(\d+)\s*(?:sets?|seti|seta|serije?|seriji|serij|serti|series?|satz|satze|sätze)\b[^\n;]*?(\d+(?:[.,]\d+)?)\s*(kg|kgs|lb|lbs)\b/giu,
    ),
  ].flatMap((match) =>
    Array.from({ length: Number(match[1]) }, () =>
      normalizeLoad(match[2], normalizedUnit(match[3])),
    ),
  );
  if (
    groupedSetValues.length === Number(setCount) &&
    groupedSetValues.every((value) => Number.isFinite(value) && value >= 0)
  )
    return groupedSetValues.every((value) => value === groupedSetValues[0])
      ? { weightKg: groupedSetValues[0], setWeightsKg: null }
      : { weightKg: null, setWeightsKg: groupedSetValues };
  const values = sharedValues.length
    ? sharedValues
    : slashValues.length
      ? slashValues
      : directValues;
  if (
    !values.length ||
    values.some((value) => !Number.isFinite(value) || value < 0)
  )
    return { weightKg: null, setWeightsKg: null };
  if (values.length === 1) return { weightKg: values[0], setWeightsKg: null };
  if (values.length === Number(setCount))
    return { weightKg: null, setWeightsKg: values };
  if (values.every((value) => value === values[0]))
    return { weightKg: values[0], setWeightsKg: null };
  return { weightKg: null, setWeightsKg: null };
}
export function authoritativeImportedWeights(
  sourceText,
  proposedExercises,
  defaultUnit = null,
) {
  const source = String(sourceText || "");
  const workingLoadText = (value) =>
    String(value || "")
      .split(/\r?\n/u)
      .filter(
        (line) =>
          !/^\s*(?:[-*•]\s*)?(?:ogrevaln\p{L}*|warm[ -]?up|ramp[ -]?up|ramp\s+sets?)\b/iu.test(
            line,
          ),
      )
      .join("\n");
  const occurrences = findImportedOccurrences(
    source,
    proposedExercises.map((value) => value.sourceName),
  );
  return proposedExercises.map((value, index) => {
    const occurrence = occurrences[index];
    const lineStart =
      Math.max(
        source.lastIndexOf("\n", occurrence.rawStart),
        source.lastIndexOf(";", occurrence.rawStart),
      ) + 1;
    const newline = source.indexOf("\n", occurrence.rawEnd);
    const semicolon = source.indexOf(";", occurrence.rawEnd);
    const lineEnd = Math.min(
      ...[newline, semicolon].filter((position) => position >= 0),
      source.length,
    );
    const previous = occurrences[index - 1];
    const next = occurrences[index + 1];
    const start =
      previous && previous.rawStart >= lineStart
        ? occurrence.rawStart
        : lineStart;
    const end = next && next.rawStart < lineEnd ? next.rawStart : lineEnd;
    const inline = explicitKgPrescription(
      workingLoadText(source.slice(start, end)),
      value.sets,
      defaultUnit,
    );
    if (inline.weightKg !== null || inline.setWeightsKg !== null) return inline;
    const nextOccurrence = occurrences[index + 1];
    const blankLine = source.slice(occurrence.rawEnd).search(/\r?\n\s*\r?\n/u);
    const blockEnd = Math.min(
      nextOccurrence?.rawStart ?? source.length,
      blankLine >= 0 ? occurrence.rawEnd + blankLine : source.length,
    );
    return explicitKgPrescription(
      workingLoadText(source.slice(occurrence.rawEnd, blockEnd)),
      value.sets,
      defaultUnit,
    );
  });
}
export function matchImportedExerciseName(value) {
  const match=matchImportCatalogName(value,exerciseCatalog,{loadRequirement:exerciseLoadRequirement});
  if(match.exerciseId)return {exerciseId:match.exerciseId,status:match.status};
  // The approved Notes-only execution modifiers describe prescription, not
  // exercise identity. History intentionally never applies this stripping.
  const normalized=normalizedExerciseName(value),base=exerciseNameWithoutExecutionModifier(normalized);
  if(!/[()]/u.test(String(value||''))&&base&&base!==normalized){
    const resolved=matchImportedExerciseName(base);
    if(resolved.exerciseId)return {...resolved,status:'alias'};
  }
  return {exerciseId:null,status:'unresolved'};
}
export function importedCustomId(value) {
  let hash = 2166136261;
  for (const character of normalizedExerciseName(value)) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return `imported-custom-${(hash >>> 0).toString(36)}`;
}
function removeInterchangeableCompoundDuplicates(days) {
  const interchangeablePatterns = new Set([
    "horizontal-push",
    "vertical-push",
    "horizontal-pull",
    "vertical-pull",
  ]);
  return days.map((day) => {
    const seen = new Set();
    const removable = new Set();
    for (const exercise of day.exercises || []) {
      const item = exerciseCatalog[exercise.exerciseId];
      if (
        !item ||
        item.kind !== "compound" ||
        !interchangeablePatterns.has(item.pattern)
      )
        continue;
      if (seen.has(item.pattern)) removable.add(exercise.id);
      else seen.add(item.pattern);
    }
    if (!removable.size || day.exercises.length - removable.size < 2)
      return day;
    const exercises = day.exercises.filter(
      (exercise) => !removable.has(exercise.id),
    );
    return {
      ...day,
      exercises,
      estimatedMinutes: estimateSessionMinutes(exercises),
    };
  });
}
export function normalizeGeneratedProgram(raw, profile, options = {}) {
  if (!raw?.days) throw new Error("AI plan did not contain days.");
  const preserve = options.preservePrescription === true;
  const expertReview = options.expertReview === true;
  const normalizedSessions = raw.days.map((day) => {
    if (!Array.isArray(day.exercises))
      throw new Error(
        `AI plan is missing exercises for ${day.weekday || "a day"}.`,
      );
    const exercises = day.exercises.map((value, index) => {
      const importedLabel = preserve
        ? splitImportedExerciseLabel(value.sourceName)
        : { name: null, note: null };
      const importedName = importedLabel.name;
      const importedMatch = preserve
        ? matchImportedExerciseName(importedName)
        : null;
      const exerciseId = preserve
        ? importedMatch.exerciseId || importedCustomId(importedName)
        : resolveCatalogId(value.exerciseId);
      const item = exerciseCatalog[exerciseId];
      if (
        !preserve &&
        isExerciseGloballyBlocked(
          item || { exerciseId, importedName, name: value.exerciseId },
        )
      )
        throw new Error(
          `${globallyBlockedExerciseLabel(item || { exerciseId, importedName, name: value.exerciseId })} is not available in Rook programs. Replace it with another exercise.`,
        );
      if (!item && !preserve)
        throw new Error(`Unknown exercise: ${value.exerciseId}`);
      if (!item && !importedName)
        throw new Error("Imported exercise is missing its source name.");
      const explicitProgrammingRole = ["main", "accessory", "power"].includes(
        value.programmingRole,
      )
        ? value.programmingRole
        : null;
      const programmingRole = preserve
        ? undefined
        : item?.kind === "power"
          ? "power"
          : explicitProgrammingRole === "main" ||
              explicitProgrammingRole === "accessory"
            ? explicitProgrammingRole
            : inferredProgrammingRole(day.exercises, index, (exercise) =>
                exerciseCatalog[resolveCatalogId(exercise.exerciseId)],
              );
      const fallback = item
        ? trainingPrescription(profile, item, programmingRole)
        : { targetRir: null };
      const count = Number(value.sets);
      if(preserve)normalizePartialTargets(value,value.measure||item?.measure);
      const partial = preserve && options.deferImportedSafetyReview && value.partialPrescription;
      const openReps = preserve && (hasOpenRepTarget(value)||hasUnspecifiedRepTarget(value));
      const repMin = openReps || partial && value.repMin == null ? null : Number(value.repMin);
      const repMax = openReps || partial && value.repMax == null ? null : Number(value.repMax);
      const targetRir =
        !preserve && item?.kind === "power"
          ? null
          : preserve &&
              (value.targetRir === null || value.targetRir === undefined)
            ? null
            : Number(value.targetRir ?? fallback.targetRir);
      const importedRestWasProvided =
        value.restSeconds !== null && value.restSeconds !== undefined;
      const restSeconds = preserve
        ? importedRestWasProvided
          ? Number(value.restSeconds)
          : partial || hasUnspecifiedRepTarget(value) || loggingUnit(value)==='round' ? null : item?.restSeconds || 90
        : Number(value.restSeconds);
      const commonWeight =
        preserve && value.weightKg !== null && value.weightKg !== undefined
          ? Number(value.weightKg)
          : null;
      const setWeights =
        preserve && Array.isArray(value.setWeightsKg)
          ? value.setWeightsKg
          : null;
      if (
        !Number.isInteger(count) ||
        (count < 1 && !(partial && value.sets == null)) ||
        count > (preserve ? 20 : 6) ||
        (!openReps && !partial && (!Number.isInteger(repMin) ||
        repMin < 1 ||
        !Number.isInteger(repMax) ||
        repMax < repMin)) ||
        (targetRir !== null &&
          (!Number.isInteger(targetRir) || targetRir < 0 || targetRir > 4)) ||
        (restSeconds !== null && !Number.isFinite(restSeconds)) ||
        (commonWeight !== null &&
          (!Number.isFinite(commonWeight) || commonWeight < 0)) ||
        (setWeights &&
          (setWeights.length !== count ||
            setWeights.some(
              (weight) =>
                weight !== null &&
                (!Number.isFinite(Number(weight)) || Number(weight) < 0),
            )))
      )
        throw new Error(
          `AI returned an invalid prescription for ${exerciseId}.`,
        );
      if (
        !preserve &&
        isFewerHardSets(profile) &&
        (count !== fallback.sets ||
          repMin !== fallback.repMin ||
          repMax !== fallback.repMax)
      )
        throw new Error(
          `${item.name} must use ${fallback.sets} sets of ${fallback.repMin}–${fallback.repMax} for the selected Fewer hard sets approach.`,
        );
      const importedExercise =
        preserve && !item
          ? {
              id: exerciseId,
              name: importedName,
              source: "imported",
              pattern: null,
              muscles: null,
              equipment: null,
              measure: value.measure || null,
            }
          : null;
      return {
        id: uid("program-exercise"),
        ...(preserve&&hasUnspecifiedRepTarget(value)?{repTarget:'unspecified'}:{}),
        ...(preserve&&loggingUnit(value)==='round'?{importedRoundPrescription:{count:value.importedRoundPrescription.count}}:{}),
        ...(partial ? {partialPrescription:{...partial,weight:commonWeight,setType:value.setType}} : {}),
        exerciseId,
        loadRequirement: exerciseLoadRequirement(
          item || {
            ...value,
            exerciseId,
            importedName,
            importedExercise,
          },
        ),
        programmingRole,
        effortMode:
          !preserve && item?.kind === "power" ? "velocity-quality" : undefined,
        importedName,
        originalImportedName: importedName,
        exerciseSource: preserve
          ? item
            ? "catalog"
            : "imported-custom"
          : "catalog",
        importedExercise,
        measure: preserve ? value.measure || item?.measure || null : item?.measure,
        matchStatus: preserve
          ? importedExerciseNameNeedsReview(importedName)
            ? "needs-name-review"
            : !item
              ? "original"
              : importedMatch.status
          : undefined,
        failureTarget: preserve ? Boolean(value.failureTarget) : false,
        notes: preserve
          ? [
              ...new Set(
                [importedLabel.note, value.notes && String(value.notes)].filter(
                  Boolean,
                ),
              ),
            ].join(" · ") || null
          : null,
        sets: Array.from({ length: count }, (_, index) => ({
          id: uid("set"),
          weight: setWeights
            ? setWeights[index] === null
              ? null
              : Number(setWeights[index])
            : commonWeight,
          weightProvenance:
            preserve &&
            Number(setWeights ? setWeights[index] : commonWeight) > 0
              ? "imported"
              : null,
          reps: repMin,
          completed: false,
          rir: null,
          ...(preserve && value.setType === 'amrap' ? { setType: 'amrap' } : {}),
        })),
        repMin,
        repMax,
        targetRir,
        restSeconds,
        defaultIncrement: item?.increment || 1,
      };
    });
    const location =
      day.location ||
      (profile.environment === "Home gym" ? "Home" : "Commercial gym");
    const normalizedWorkoutName = normalizeWorkoutName(day.name, day.weekday);
    const titleParts = workoutDisplayParts(normalizedWorkoutName, day.weekday);
    const importedWarmupItems = preserve
      ? (day.warmup?.items || []).slice(0, 12).map((item) => {
          const label = String(item.label || item.name || item.sourceName || "")
            .trim()
            .slice(0, 80);
          const match = matchImportedExerciseName(label);
          return {
            id: uid("warmup-item"),
            exerciseId: match.exerciseId || null,
            label: label || "Warm-up movement",
            sets: Math.max(1, Math.min(10, Number(item.sets) || 1)),
            reps:
              Number(item.reps) > 0
                ? Math.min(100, Number(item.reps))
                : null,
            seconds:
              Number(item.seconds) > 0
                ? Math.min(1800, Number(item.seconds))
                : null,
            minutes: Number(item.minutes) > 0 ? Number(item.minutes) : null,
            prescriptionText: item.prescriptionText || null,
            sourceText: item.sourceText || null,
            notes: item.notes ? String(item.notes).slice(0, 160) : null,
            provenance: "imported",
          };
        })
      : [];
    return {
      id: uid("program-day"),
      weekday: day.weekday,
      location,
      type: "workout",
      name: normalizedWorkoutName,
      originalImportedWorkoutName: preserve ? normalizedWorkoutName : undefined,
      workoutName: titleParts.detail ? titleParts.primary : undefined,
      workoutDescriptor: titleParts.detail || undefined,
      structureKey: sessionStructureKey(day),
      estimatedMinutes: estimateSessionMinutes(exercises),
      warmupPlan: importedWarmupItems.length
        ? {
            mode: "custom",
            provenance: "imported",
            items: importedWarmupItems,
            ...(day.warmup?.instructions?.length?{instructions:[...day.warmup.instructions]}:{}),
            rampUpSets: [],
          }
        : undefined,
      exercises,
    };
  });
  const sortedSessions = preserve
    ? normalizedSessions
    : [...normalizedSessions].sort(
        (a, b) => WEEKDAYS.indexOf(a.weekday) - WEEKDAYS.indexOf(b.weekday),
      );
  const days =
    options.repairInterchangeableCompounds === true
      ? removeInterchangeableCompoundDuplicates(sortedSessions)
      : sortedSessions;
  // Generated provider plans share generated timing, including after local
  // repairs. The preserve/import branch deliberately retains its own contract.
  if (!preserve) for (const day of days) {
    day.durationPlanningVersion = DURATION_PLANNING_VERSION;
    day.estimatedMinutes = estimateGeneratedSessionMinutes(day.exercises, profile);
  }
  const structuralSelection = preserve
    ? null
    : selectStructuralTemplate(profile, Number(profile.daysPerWeek));
  const parsed = structuralSelection?.parsedPreference;
  const splitPreference = structuralSelection?.preference
    ? {
        id: structuralSelection.preference.id,
        label: structuralSelection.preference.label,
        honored: structuralSelection.preferenceHonored,
        exactFrequencyMatch: structuralSelection.exactFrequencyMatch,
        fidelity: structuralSelection.fidelity,
        fallbackReason: structuralSelection.fallbackReason,
        structureFamily: structuralSelection.structuralFamily,
        userRequestedSequence: structuralSelection.userRequestedSequence,
      }
    : null;
  const trainingStyle =
    parsed &&
    (parsed.structure ||
      parsed.namedProgram ||
      parsed.progression ||
      parsed.periodization ||
      parsed.styleOverlays?.length)
      ? {
          structure: parsed.structure?.id || null,
          styleOverlays: parsed.styleOverlays,
          progression: parsed.progression,
          periodization: parsed.periodization,
          namedProgram: parsed.namedProgram,
          fidelity: structuralSelection.fidelity || parsed.fidelity,
          userRequestedSequence: parsed.userRequestedSequence,
          confidence: parsed.confidence,
          reasonCodes: parsed.reasonCodes,
        }
      : null;
  const program = {
    id: uid("program"),
    name: String(raw.name || "Personalized Plan"),
    goal: profile.goal,
    goalAtCreation: preserve ? null : trainingGoalKey(profile.goal),
    createdAt: new Date().toISOString(),
    version: 1,
    source: "ai",
    profileSnapshot: structuredClone(profile),
    splitPreference,
    trainingStyle,
    trainingStructure: structuralSelection
      ? {
          structureFamily:
            structuralSelection.structuralFamily ||
            structureIdForTemplate(structuralSelection.templateId),
          canonicalSessionSequence:
            structuralSelection.canonicalSessionSequence ||
            sequenceForTemplate(structuralSelection.templateId),
          userRequestedSequence: structuralSelection.userRequestedSequence,
          scheduledSessionSequence: days.map((day) => day.structureKey),
          schedulingFlexibility: structuralSelection.schedulingFlexibility,
          recoveryRelationships: structuralSelection.recoveryRelationships,
          fidelity: structuralSelection.fidelity,
        }
      : null,
    conditioning: preserve ? null : conditioningForProfile(profile),
    days,
  };
  if (!preserve)
    for (const day of program.days)
      normalizeTimedExercises(day.exercises, true);
  const validationProfile = expertReview
    ? null
    : preserve
      ? { ...profile, sessionMinutes: null }
      : profile;
  const result = validateProgram(program, validationProfile, {
    preserveSchedule: preserve || expertReview,
    requireProgramQuality: !preserve && !expertReview,
    allowImportedExercises: preserve,
    ignoreTrainingSafety: preserve && options.deferImportedSafetyReview === true,
    allowPartialImported: preserve && options.deferImportedSafetyReview === true,
  });
  if (!result.valid) throw new Error(result.errors.join(" "));
  return program;
}
const rawExerciseName = (value) =>
  value.originalImportedName ||
  value.importedName ||
  value.importedExercise?.name ||
  exerciseCatalog[value.exerciseId]?.name ||
  "Unknown exercise";
export const exerciseName = (value) =>
  splitImportedExerciseLabel(rawExerciseName(value)).name;
export const exerciseNote = (value) => {
  const imported = splitImportedExerciseLabel(rawExerciseName(value));
  return (
    [...new Set([imported.note, value?.notes && String(value.notes)].filter(Boolean))].join(
      " · ",
    ) || null
  );
};
export const EXERCISE_PERSONAL_NOTE_MAX_LENGTH = 120;
export function normalizeExercisePersonalNote(note) {
  const normalized = String(note || "").trim();
  return normalized
    ? normalized.slice(0, EXERCISE_PERSONAL_NOTE_MAX_LENGTH)
    : null;
}
export const exercisePersonalNote = (value) =>
  normalizeExercisePersonalNote(value?.personalNote);

// Personal notes on one exercise. `personalNotes` holds every note; the legacy
// `personalNote` field mirrors the pinned note so older clients, backups and
// history corrections keep reading and editing the note under the exercise
// name. When the two disagree, the mirror wins for the pinned note.
export const EXERCISE_PERSONAL_NOTES_MAX = 10;
export const LEGACY_PERSONAL_NOTE_ID = "pinned-note";
const NOTE_SCOPES = new Set(["workout", "template"]);

function normalizedNoteEntry(entry) {
  const text = normalizeExercisePersonalNote(entry?.text);
  if (!text || typeof entry?.id !== "string" || !entry.id) return null;
  return {
    id: entry.id,
    text,
    ...(NOTE_SCOPES.has(entry.scope) ? { scope: entry.scope } : {}),
    ...(entry.pinned ? { pinned: true } : {}),
  };
}

export function exercisePersonalNotes(exercise) {
  const mirror = exercisePersonalNote(exercise);
  if (!Array.isArray(exercise?.personalNotes))
    return mirror ? [{ id: LEGACY_PERSONAL_NOTE_ID, text: mirror, pinned: true }] : [];
  const seen = new Set();
  let pinSeen = false;
  const notes = exercise.personalNotes
    .map(normalizedNoteEntry)
    .filter((note) => note && !seen.has(note.id) && seen.add(note.id))
    .map((note) => {
      if (!note.pinned) return note;
      if (pinSeen) { const { pinned, ...rest } = note; return rest; }
      pinSeen = true;
      return note;
    });
  const pinned = notes.find((note) => note.pinned);
  if (pinned && !mirror) return notes.filter((note) => note !== pinned);
  if (pinned) { pinned.text = mirror; return notes; }
  if (!mirror) return notes;
  const id = seen.has(LEGACY_PERSONAL_NOTE_ID) ? uid("note") : LEGACY_PERSONAL_NOTE_ID;
  return [{ id, text: mirror, pinned: true }, ...notes];
}

export const pinnedExercisePersonalNote = (exercise) =>
  exercisePersonalNotes(exercise).find((note) => note.pinned) || null;

function writeExercisePersonalNotes(exercise, notes) {
  if (!exercise) return;
  const pinned = notes.find((note) => note.pinned);
  if (notes.length) exercise.personalNotes = notes.map((note) => ({ ...note }));
  else delete exercise.personalNotes;
  if (pinned) exercise.personalNote = pinned.text;
  else delete exercise.personalNote;
}

function activeNoteContext(state, activeExerciseId) {
  const active = state?.activeWorkout;
  const exercise = active?.exercises?.find((item) => item.id === activeExerciseId);
  if (!exercise) return null;
  const restartExercise = active.restartSnapshot?.exercises?.find(
    (item) => item.id === activeExerciseId,
  );
  const programDay = state.program?.days?.find((day) => day.id === active.programDayId);
  const templateExercise = programDay?.exercises?.find((item) => item.id === activeExerciseId);
  // A note saved before scopes existed kept the old behaviour: it followed the
  // planned workout whenever the exercise belonged to one.
  const fallbackScope = templateExercise ? "template" : "workout";
  const notes = exercisePersonalNotes(exercise).map((note) => ({
    ...note,
    scope: note.scope === "template" && templateExercise ? "template"
      : note.scope ? "workout" : fallbackScope,
  }));
  const templateNotes = templateExercise
    ? exercisePersonalNotes(templateExercise).map((note) => ({ ...note, scope: "template" }))
    : [];
  return { active, exercise, restartExercise, templateExercise, notes, templateNotes };
}

function commitNoteContext(context, notes, templateNotes) {
  writeExercisePersonalNotes(context.exercise, notes);
  writeExercisePersonalNotes(context.restartExercise, notes);
  if (context.templateExercise) writeExercisePersonalNotes(context.templateExercise, templateNotes);
  context.active.updatedAt = Date.now();
}

const withPin = (notes, id) =>
  notes.map(({ pinned, ...note }) => (note.id === id ? { ...note, pinned: true } : note));

// Adds a note, or changes the text, scope or pin of an existing one. New notes
// stay with this session unless the person chooses the planned workout.
export function saveActiveExerciseNote(state, activeExerciseId, { id, text, scope, pinned } = {}) {
  const context = activeNoteContext(state, activeExerciseId);
  if (!context) return { saved: false, error: "This exercise is no longer in the workout." };
  const normalized = normalizeExercisePersonalNote(text);
  if (!normalized) return { saved: false, error: "Write a note first." };
  const existing = id ? context.notes.find((note) => note.id === id) : null;
  if (id && !existing) return { saved: false, error: "This note was removed. Add it again." };
  if (!existing && context.notes.length >= EXERCISE_PERSONAL_NOTES_MAX)
    return { saved: false, error: `You can keep up to ${EXERCISE_PERSONAL_NOTES_MAX} notes per exercise.` };
  const nextScope = scope === "template" && context.templateExercise ? "template"
    : scope === undefined && existing ? existing.scope : "workout";
  const nextPinned = pinned === undefined ? Boolean(existing?.pinned) : Boolean(pinned);
  const note = { id: existing?.id || uid("note"), text: normalized, scope: nextScope };
  let notes = existing
    ? context.notes.map((item) => (item.id === note.id ? { ...note, ...(item.pinned ? { pinned: true } : {}) } : item))
    : [...context.notes, note];
  if (nextPinned) notes = withPin(notes, note.id);
  else notes = notes.map((item) => (item.id === note.id ? note : item));

  let templateNotes = context.templateNotes.filter((item) => item.id !== note.id);
  if (nextScope === "template") {
    const before = context.templateNotes.find((item) => item.id === note.id);
    const templatePinned = pinned === undefined && before ? Boolean(before.pinned) : nextPinned;
    const templateNote = { ...note, ...(templatePinned ? { pinned: true } : {}) };
    templateNotes = before
      ? context.templateNotes.map((item) => (item.id === note.id ? templateNote : item))
      : [...templateNotes, templateNote];
    if (templatePinned) templateNotes = withPin(templateNotes, note.id);
  }
  commitNoteContext(context, notes, templateNotes);
  return { saved: true, note: notes.find((item) => item.id === note.id), scope: nextScope };
}

export function removeActiveExerciseNote(state, activeExerciseId, noteId) {
  const context = activeNoteContext(state, activeExerciseId);
  const note = context?.notes.find((item) => item.id === noteId);
  if (!note) return { saved: false, error: "This note was already removed." };
  commitNoteContext(
    context,
    context.notes.filter((item) => item.id !== noteId),
    note.scope === "template" ? context.templateNotes.filter((item) => item.id !== noteId) : context.templateNotes,
  );
  return { saved: true, scope: note.scope };
}

// Only one note sits under the exercise name. Pinning a note for this session
// leaves the planned workout's own pinned note in place for next time.
export function pinActiveExerciseNote(state, activeExerciseId, noteId, pinned = true) {
  const context = activeNoteContext(state, activeExerciseId);
  const note = context?.notes.find((item) => item.id === noteId);
  if (!note) return { saved: false, error: "This note was removed." };
  const unpin = (items) => items.map((item) => {
    if (item.id !== noteId) return item;
    const { pinned: _, ...rest } = item;
    return rest;
  });
  const notes = pinned ? withPin(context.notes, noteId) : unpin(context.notes);
  const templateNotes = note.scope !== "template" ? context.templateNotes
    : pinned ? withPin(context.templateNotes, noteId) : unpin(context.templateNotes);
  commitNoteContext(context, notes, templateNotes);
  return { saved: true, scope: note.scope };
}

// Legacy single-note API: edits the pinned note in its existing scope.
export function saveActiveExercisePersonalNote(state, activeExerciseId, note) {
  const context = activeNoteContext(state, activeExerciseId);
  if (!context) return { saved: false, scope: null };
  const pinned = context.notes.find((item) => item.pinned);
  const normalized = normalizeExercisePersonalNote(note);
  if (!normalized) {
    if (pinned) removeActiveExerciseNote(state, activeExerciseId, pinned.id);
    return { saved: true, scope: pinned?.scope || (context.templateExercise ? "template" : "workout"), note: null };
  }
  const result = saveActiveExerciseNote(state, activeExerciseId, pinned
    ? { id: pinned.id, text: normalized }
    : { text: normalized, scope: context.templateExercise ? "template" : "workout", pinned: true });
  return { saved: result.saved, scope: result.scope, note: normalized };
}
export function templateForToday(program, date = new Date(), selectedDay) {
  if (!program) return null;
  return (
    program.days.find(
      (day) => day.weekday === (selectedDay || weekday(date)),
    ) || null
  );
}
export function workoutAdjustmentForDate(state, date, template) {
  if (!template) return null;
  const day = isoDay(calendarDate(date));
  const current = state.todayAdaptation;
  if (current?.date === day && current.programDayId === template.id) return current;
  const saved = state.workoutOccurrenceOverrides?.[day]?.[template.id]?.sessionAdjustment;
  if (saved?.schemaVersion !== 1 || saved.programId !== state.program?.id ||
      saved.baseProgramVersion !== Number(state.program?.version || 1) ||
      saved.originalWorkout?.trainingBlock?.phase !== template.trainingBlock?.phase ||
      !saved.workout?.exercises?.length) return null;
  return { ...saved, date: day };
}
export function adaptedTemplateForToday(state, date = new Date(), plannedTemplate) {
  const repeat=repeatTemplate(state,isoDay(date));if(repeat)return repeat;
  const combined=combinedTemplate(state,isoDay(date));
  if(combined)return combined;
  const template = plannedTemplate === undefined ? plannedWorkoutForDate(state, date) : plannedTemplate;
  const adaptation = workoutAdjustmentForDate(state, date, template);
  if (!adaptation) return template;
  if (
    adaptation.schemaVersion === 1 &&
    Array.isArray(adaptation.workout?.exercises) &&
    adaptation.workout.exercises.length
  )
    return {
      ...structuredClone(adaptation.workout),
      ...(adaptation.programId ? {trainingBlock:template.trainingBlock} : {}),
      logicalSessionId: template.logicalSessionId,
      originalScheduledDate: template.originalScheduledDate,
      flexibleWeekMoved: template.flexibleWeekMoved,
      adapted: true,
      todayOnlyAdjustment: {
        id: adaptation.id,
        mode: adaptation.mode,
        date: adaptation.date,
        appliedAt: adaptation.appliedAt,
        requestedMinutes: adaptation.requestedMinutes ?? null,
        temporaryEquipment: adaptation.temporaryEquipment || null,
        gymProfileId: adaptation.gymProfileId || null,
        gymProfileName: adaptation.gymProfileName || null,
        gymProfileMissing: Boolean(adaptation.gymProfileMissing),
        changes: structuredClone(adaptation.changes || []),
        originalWorkout: structuredClone(adaptation.originalWorkout || template),
      },
    };
  const setTargets = new Map(
    (adaptation.setTargets || []).map((item) => [
      item.exerciseId,
      Number(item.sets),
    ]),
  );
  const source = new Map(
    template.exercises.map((exercise) => [exercise.exerciseId, exercise]),
  );
  const exercises = (adaptation.exerciseIds || [])
    .map((exerciseId) => {
      const existing = source.get(exerciseId);
      const base = existing
        ? structuredClone(existing)
        : exerciseCatalog[exerciseId] &&
            isExerciseAllowed(exerciseCatalog[exerciseId], state.profile)
          ? makeProgramExercise(exerciseCatalog[exerciseId], state.profile, {
              role:
                exerciseCatalog[exerciseId].kind === "compound"
                  ? "main"
                  : "accessory",
            })
          : null;
      if (!base) return null;
      const requestedSets = setTargets.get(exerciseId);
      if (Number.isFinite(requestedSets))
        base.sets = base.sets.slice(
          0,
          Math.max(1, Math.min(base.sets.length, requestedSets)),
        );
      return applyAdjustmentPrescription(base, adaptation.prescriptionTargets?.find(item => item.exerciseId === exerciseId));
    })
    .filter(Boolean);
  return exercises.length
    ? {
        ...structuredClone(template),
        adapted: true,
        estimatedMinutes:
          Number(adaptation.estimatedMinutes) ||
          estimatePersonalWorkoutMinutes(state, { ...template, exercises }),
        exercises: cleanAdjustmentSupersets(exercises),
        durationCalibration: adaptation.durationCalibration,
      }
    : template;
}
export function optionalStrengthForDate(state, date = new Date()) {
  return (
    (state.optionalSessions || []).find(
      (session) =>
        session.kind === "Strength" &&
        session.status === "planned" &&
        session.date === isoDay(date) &&
        (!session.workout?.repeatedFromWorkoutId || session.date === isoDay()) &&
        Array.isArray(session.workout?.exercises),
    )?.workout || null
  );
}
export function previousExercise(workouts, exerciseId, importRole = null, entryId = null) {
  for (const workout of [...workouts].reverse()) {
    const found = workout.exercises.find(
      (item) =>
        item.exerciseId === exerciseId &&
        (!importRole || item.importRole === importRole) &&
        (!entryId || item.id === entryId) &&
        item.sets.some((set) => set.completed),
    );
    if (found) return found;
  }
  return null;
}
// Only machines and pulleys have a load scale specific to the location.
export function gymSpecificExercise(exercise) {
  const item = exerciseCatalog[exercise.exerciseId] || exercise.importedExercise || exercise;
  return [item.equipment].flat().some(key => key === 'machines' || key === 'cables');
}

export function gymHistory(state, history, exercise, gymId = state?.preparationGymId || workoutGymId(state, state?.activeWorkout)) {
  if (!state || !gymId || !gymSpecificExercise(exercise)) return history;
  return history.filter(workout => workoutGymId(state, workout) === gymId);
}

export function previousExerciseForWorkout(workouts, exercise, slot) {
  if (!slot) return previousExercise(workouts, exercise.exerciseId);
  for (const workout of [...workouts].reverse()) {
    const entry = exerciseInPlannedSlot(workout, slot);
    if (entry?.exerciseId === exercise.exerciseId && entry.sets.some(set => set.completed))
      return entry;
  }
  return null;
}
export function warmupForWorkout(workout, profile, program = null) {
  const warmupPlan = workout?.warmupPlan;
  if (warmupPlan?.mode === "none") return null;
  const includeRecommendedWarmups =
    program?.includeRecommendedWarmups ??
    profile?.recommendedWarmupsEnabled !== false;
  const includeRampUpSets = profile?.rampUpSetsEnabled !== false;
  if (warmupPlan?.mode === "custom" && !workout.useRookWarmup)
    return customWarmupForWorkout(workout, {
      ...warmupPlan,
      items: includeRecommendedWarmups ? warmupPlan.items : [],
      rampUpSets: includeRampUpSets ? warmupPlan.rampUpSets : [],
    });
  return generateWarmup(workout, profile, exerciseCatalog, {
    includeRecommendedWarmups,
    includeRampUpSets,
  });
}
function customWarmupForWorkout(workout, plan) {
  const general = (plan.items || []).map((item, index) => ({
    ...item,
    id: item.id || `custom-warmup-${index}`,
    label: String(item.label || item.name || 'Warm-up movement'),
    prescriptionText: warmupPrescriptionLabel(item),
    minutes: Number(item.seconds) > 0 ? Number(item.seconds) * (Number(item.sets) || 1) / 60 : Number(item.minutes) > 0 && !(item.provenance === 'imported' && Number(item.minutes) === 1 && !item.sourceText) ? Number(item.minutes) : null,
    custom: true,
    completed: false,
  }));
  const rampUpSets = (plan.rampUpSets || [])
    .map((entry, index) => {
      const exerciseIndex = (workout.exercises || []).findIndex(
        (exercise) => exercise.id === entry.targetExerciseEntryId,
      );
      if (exerciseIndex < 0) return null;
      const exercise = workout.exercises[exerciseIndex];
      const item = exerciseCatalog[exercise.exerciseId];
      return {
        exerciseId: exercise.exerciseId,
        exerciseInstanceId: exercise.id,
        exerciseIndex,
        exerciseName: exerciseName(exercise),
        movementFamily: item?.pattern || null,
        sets: (entry.sets || []).map((set, setIndex) => ({
          id: set.id || `custom-ramp-${index}-${setIndex}`,
          reps: Math.max(1, Number(set.reps) || 1),
          loadPercent:
            set.loadKind === "percent_working" ? Number(set.loadValue) : null,
          weight:
            set.loadKind === "absolute" ? Number(set.loadValue) : null,
          loadInstruction:
            set.loadKind === "instruction" ? set.loadInstruction : null,
          completed: false,
        })),
      };
    })
    .filter((entry) => entry?.sets.length);
  const stageIndexes = new Set([
    ...(general.length && workout.exercises?.length ? [0] : []),
    ...rampUpSets.map((entry) => entry.exerciseIndex),
  ]);
  const stages = [...stageIndexes]
    .sort((a, b) => a - b)
    .map((exerciseIndex) => {
      const exercise = workout.exercises[exerciseIndex];
      const ramps = rampUpSets.filter(
        (entry) => entry.exerciseIndex === exerciseIndex,
      );
      return {
        id: `custom-warmup-stage-${exercise.id}`,
        exerciseId: exercise.exerciseId,
        exerciseInstanceId: exercise.id,
        exerciseIndex,
        exerciseName: exerciseName(exercise),
        general: exerciseIndex === 0 ? general : [],
        ...(exerciseIndex===0&&plan.instructions?.length?{instructions:[...plan.instructions]}:{}),
        movementPreparation: [],
        rampUpSets: ramps,
        estimatedMinutes: exerciseIndex === 0 && general.some(item => item.minutes === null) ? null : Math.max(
          1,
          (exerciseIndex === 0
            ? general.reduce((sum, item) => sum + item.minutes, 0)
            : 0) + Math.ceil(ramps.reduce((sum, entry) => sum + entry.sets.length, 0) * 0.5),
        ),
        completed: false,
        skipped: false,
      };
    });
  if (!stages.length) return null;
  return {
    generatorVersion: 3,
    source: "custom",
    general,
    ...(plan.instructions?.length?{instructions:[...plan.instructions]}:{}),
    movementPreparation: [],
    rampUpSets,
    stages,
    nonRampMinutes: general.reduce((sum, item) => sum + item.minutes, 0),
    estimatedMinutes: stages.some(stage => stage.estimatedMinutes === null) ? null : stages.reduce((sum, stage) => sum + stage.estimatedMinutes, 0),
    safetyMessage: null,
    conservative: false,
    skipped: false,
  };
}
export function materializeWarmupPlan(workout, profile, program = null) {
  const generated = generateWarmup(workout, profile, exerciseCatalog, {
    includeRecommendedWarmups:
      program?.includeRecommendedWarmups ??
      profile?.recommendedWarmupsEnabled !== false,
    includeRampUpSets: profile?.rampUpSetsEnabled !== false,
  });
  return {
    mode: "custom",
    provenance: "generated-materialized",
    items: [
      ...(generated?.general || []),
      ...(generated?.movementPreparation || []),
    ].map((item) => ({
      id: uid("warmup-item"),
      exerciseId: item.exerciseId || null,
      label: item.label,
      minutes: Math.max(1, Number(item.minutes) || 1),
      sets: null,
      reps: null,
      seconds: null,
      provenance: "generated-materialized",
    })),
    rampUpSets: (generated?.rampUpSets || []).map((entry) => ({
      id: uid("warmup-ramp"),
      targetExerciseEntryId: entry.exerciseInstanceId,
      provenance: "generated-materialized",
      sets: entry.sets.map((set) => ({
        id: uid("warmup-ramp-set"),
        reps: set.reps,
        loadKind: set.loadInstruction ? "instruction" : "percent_working",
        loadValue: set.loadInstruction ? null : set.loadPercent,
        loadInstruction: set.loadInstruction || null,
      })),
    })),
  };
}
export function refreshWorkoutWarmup(workout, profile, program = null) {
  if (!workout) return workout;
  const previous = workout.warmup;
  const next = warmupForWorkout(workout, profile, program);
  if (next) {
    const previousStages = previous?.stages || [];
    const previousFirstStage = previousStages.find(stage => stage.exerciseIndex === 0);
    const previousRampSets = new Map(
      // Stages are canonical after JSON reload; legacy top-level copies may lag.
      [...(previous?.rampUpSets || []), ...previousStages.flatMap(stage => stage.rampUpSets || [])].flatMap((entry) =>
        (entry.sets || []).map((set) => [`${entry.exerciseInstanceId || entry.exerciseId}:${set.id}`, Boolean(set.completed)]),
      ),
    );
    const previousItems = new Map(
      (previous?.stages || []).flatMap((stage) =>
        [...(stage.general || []), ...(stage.movementPreparation || [])].map(
          (item) => [item.id, Boolean(item.completed)],
        ),
      ),
    );
    for (const stage of next.stages || []) {
      const priorStage = previousStages.find((item) => item.id === stage.id);
      if (priorStage) {
        stage.completed = Boolean(priorStage.completed);
        stage.skipped = Boolean(priorStage.skipped);
      } else if (stage.exerciseIndex === 0 && !previousStages.length) {
        stage.completed = Boolean(previous?.completed);
        stage.skipped = Boolean(previous?.skipped);
      }
      for (const entry of stage.rampUpSets || [])
        for (const set of entry.sets || []) {
          const key = `${entry.exerciseInstanceId || entry.exerciseId}:${set.id}`;
          const legacyKey = `${entry.exerciseId}:${set.id}`;
          if (previousRampSets.has(key) || previousRampSets.has(legacyKey))
            set.completed = previousRampSets.get(key) ?? previousRampSets.get(legacyKey);
        }
      const preparation = [...(stage.general || []), ...(stage.movementPreparation || [])];
      for (const item of preparation)
        if (previousItems.has(item.id))
          item.completed = previousItems.get(item.id);
      // The first exercise can change after the session-wide warm-up is done.
      // Keep that exit if the new first stage has no new preparation or ramps.
      if (!priorStage && stage.exerciseIndex === 0 && previousFirstStage?.completed &&
          !stage.rampUpSets?.length && preparation.length && preparation.every(item => item.completed))
        stage.completed = true;
    }
  }
  workout.warmup = next;
  return workout;
}

function workoutWarmupProfile(state, workout) {
  return workout.temporaryPlanAdjustment || workout.adjustment?.temporaryEquipment?.length || workout.recoveredMove
    ? effectiveGymContext(state, workout).profile
    : state.profile;
}

export function setWorkoutWarmupSource(state, sessionId, useRookWarmup, now = Date.now()) {
  const active = state.activeWorkout;
  if (!active || active.id !== sessionId || active.warmupPlan?.mode !== "custom")
    throw new Error("This workout changed. Reopen Workout options to change its warm-up.");
  if (Boolean(active.useRookWarmup) === useRookWarmup) return state;

  // Regenerate for the current exercise queue, restoring checks only from
  // the checklist being switched to.
  const workout = {
    ...active,
    useRookWarmup,
    warmup: active.alternateWarmup || null,
    alternateWarmup: active.warmup || null,
    updatedAt: now,
  };
  refreshWorkoutWarmup(workout, workoutWarmupProfile(state, workout), state.program);
  if (useRookWarmup && !workout.warmup?.stages?.length)
    throw new Error("ROOK has no warm-up steps for this workout with your current preferences.");
  return { ...state, activeWorkout: workout };
}

export function startWorkout(state, template, startedAt = Date.now()) {
  const today = isoDay(startedAt);
  state = expireUnstartedRepeat(state, today);
  if (isRepeatAdjustment(template?.todayOnlyAdjustment) && template.todayOnlyAdjustment.date !== today)
    throw new WorkoutStartError("This repeat was scheduled for another day. Return to Today and choose a workout.");
  if(trainingRestForDate(state,today)&&state.program?.days?.some(day=>day.id===template?.id))
    throw new WorkoutStartError('This is a planned rest week. Change your week choice before starting a plan workout.');
  const extraRepeat = Boolean(template?.optionalSessionId && template.repeatedFromWorkoutId);
  if (extraRepeat) {
    const saved = additionalRepeatForDate(state, today);
    if (!saved || saved.optionalSessionId !== template.optionalSessionId ||
        state.workouts?.some(workout => workout.optionalSessionId === saved.optionalSessionId))
      throw new WorkoutStartError('This repeat is no longer scheduled for today.');
    template = saved;
  }
  const recovered=Boolean(template?.recoveredMove);
  if(recovered){
    const saved=recoveredWorkoutForDate(state,today);
    if(!saved||saved.optionalSessionId!==template.optionalSessionId||state.workouts?.some(w=>w.optionalSessionId===saved.optionalSessionId&&w.completedAt))
      throw new WorkoutStartError('This one-off workout is no longer scheduled for today.');
    template=saved;
    const gym=effectiveGymContext(state,template).profile;
    if(template.exercises.some(e=>!planEditorExerciseAllowed(exerciseCatalog[e.exerciseId]||(e.importedExercise?.id===e.exerciseId?e.importedExercise:null),gym)))
      throw new WorkoutStartError('This one-off workout no longer matches your equipment or restrictions.');
  }
  if(isRepeatAdjustment(state.todayAdaptation) && template?.todayOnlyAdjustment?.id!==state.todayAdaptation.id)throw new WorkoutStartError('Finish or cancel the pending repeated workout first.');
  const combined=combinedAdjustment(state);
  if(combined&&template?.todayOnlyAdjustment?.id===combined.id&&template.exercises.some(e=>!planEditorExerciseAllowed(exerciseCatalog[e.exerciseId]||(e.importedExercise?.id===e.exerciseId?e.importedExercise:null),effectiveGymContext(state,{}).profile)))
    throw new WorkoutStartError('Your equipment or restrictions changed. Cancel and review the combined workout again before starting.');
  if(state.activeOptionalSession || combined && template?.todayOnlyAdjustment?.id!==combined.id)
    throw new WorkoutStartError('Finish or cancel the temporary workout before starting another session.');
  if (state.activeWorkout)
    throw new WorkoutStartError("A workout is already in progress. Resume or finish it first.");
  const supersetErrors = validateSupersetExercises(template?.exercises || []);
  if (supersetErrors.length) throw new WorkoutStartError(supersetErrors[0]);
  const trainingSafety = compileProfileTrainingSafety(
    state.profile,
    Object.values(exerciseCatalog),
  );
  if (trainingSafetyBlocks(trainingSafety.status))
    throw new WorkoutStartError(trainingSafety.message || "Training restrictions need review.");
  const effortConflict = (template.exercises || []).find((exercise) => {
    const minimumRir =
      trainingSafety.constraints.minRirByExerciseId?.[exercise.exerciseId];
    return Number.isFinite(minimumRir) && Number(exercise.targetRir) < minimumRir;
  });
  if (effortConflict) {
    const item = exerciseCatalog[effortConflict.exerciseId];
    const minimumRir =
      trainingSafety.constraints.minRirByExerciseId[effortConflict.exerciseId];
    throw new WorkoutStartError(
      `${item?.name || "This exercise"} must stay at least ${minimumRir} reps in reserve because of the current training restrictions.`,
    );
  }
  const prohibited = (template.exercises || []).find((exercise) => {
    const item = exerciseCatalog[exercise.exerciseId] || exercise.importedExercise;
    return item && !exerciseAllowedByTrainingSafety(item, trainingSafety);
  });
  if (prohibited)
    throw new WorkoutStartError(
      `${exerciseName(prohibited)} conflicts with the current training restrictions.`,
    );
  const occurrence=currentWeekSchedule(state,state.selectedDate || today,{includeDuration:false}).find(item=>item.workoutId===template.id && (!template.logicalSessionId || (item.logicalSessionId || `${item.workoutId}:${item.originalDate}`)===template.logicalSessionId));
  const logicalSessionId=template.logicalSessionId || (occurrence ? `${occurrence.workoutId}:${occurrence.originalDate}` : null);
  const canonicalPlanDate = (extraRepeat ? today : template.recoveredMove?.date) || occurrence?.scheduledDate || template.todayOnlyAdjustment?.date || state.selectedDate || today;
  const normalHistory = normalProgressionHistory(state.workouts);
  const source = {...template, programDayId:template.id};
  const gymId = workoutGymId(state, template);
  const workout = {
    id: uid("active"),
    ...workoutGymSnapshot(state, template),
    ...(extraRepeat ? {source:'repeat', repeatedFromWorkoutId:template.repeatedFromWorkoutId} : {}),
    ...(isRepeatAdjustment(template.todayOnlyAdjustment)?{source:'repeat',repeatedFromWorkoutId:template.todayOnlyAdjustment.sourceWorkoutId}:{}),
    templateId: template.weekday,
    programDayId: template.id,
    canonicalPlanDate,
    workoutDateKey: isoDay(startedAt),
    sourcePlanSlotId:
      logicalSessionId || template.trainingBlock?.blockWorkoutId ||
      (template.id ? `${template.id}:${canonicalPlanDate}` : null),
    optionalSessionId: template.optionalSessionId || null,
    ...(recovered ? {recoveredMove:structuredClone(template.recoveredMove)} : {}),
    ...(logicalSessionId ? { logicalSessionId, originalScheduledDate: template.originalScheduledDate || occurrence?.originalDate || canonicalPlanDate, flexibleWeekMoved: template.flexibleWeekMoved || occurrence?.moved || false } : {}),
    ...(template.temporaryPlanAdjustment ? { temporaryPlanAdjustment: structuredClone(template.temporaryPlanAdjustment) } : {}),
    name: template.name,
    workoutName: template.workoutName,
    workoutDescriptor: template.workoutDescriptor,
    originalImportedWorkoutName: template.originalImportedWorkoutName,
    startedAt,
    updatedAt: startedAt,
    lastMeaningfulWorkoutActivityAt:null,
    excludedIdleMs:0,
    timeZoneAtStart:
      Intl.DateTimeFormat().resolvedOptions().timeZone || null,
    utcOffsetMinutesAtStart: new Date(startedAt).getTimezoneOffset(),
    exerciseIndex: 0,
    rest: null,
    handledSupersetRestRounds: [],
    adapted: Boolean(template.optionalSessionId || template.adapted || template.temporaryPlanAdjustment),
    ...(template.trainingBlock
      ? { trainingBlock: structuredClone(template.trainingBlock) }
      : {}),
    ...(template.todayOnlyAdjustment
      ? {
          adjustment: structuredClone(template.todayOnlyAdjustment),
          originalPlannedWorkout: structuredClone(
            template.todayOnlyAdjustment.originalWorkout,
          ),
        }
      : {}),
    warmupPlan: template.warmupPlan
      ? structuredClone(template.warmupPlan)
      : { mode: "auto" },
    exercises: template.exercises.map((base) => {
      const definition = applySavedExerciseLoggingMode(state.profile, preparedExercise(base));
      const slot = plannedExerciseSlot(state.program, base, source);
      const loadRequirement = exerciseLoadRequirement(base);
      const localHistory = gymHistory(state, normalHistory, base, gymId);
      const otherGymLoad = base.nextBlockStartingLoad && gymSpecificExercise(base) &&
        gymId !== (base.nextBlockStartingLoad.gymProfileId || state.profile.legacyGymProfileId || state.defaultGymProfileId);
      const reviewedStart = !otherGymLoad && base.nextBlockStartingLoad && template.trainingBlock && base.nextBlockStartingLoad.blockId === template.trainingBlock.blockId &&
        !localHistory.some(session => session.completedAt && session.trainingBlock?.blockId === template.trainingBlock?.blockId &&
          (slot ? [exerciseInPlannedSlot(session, slot)] : session.exercises || []).some(item => item?.exerciseId === base.exerciseId && item.sets?.some(set => set.completed)))
        ? base.nextBlockStartingLoad.weight : null;
      const repeatedPrescription=template.exercises.filter(e=>e.exerciseId===base.exerciseId).length>1;
      const previous = slot ? previousExerciseForWorkout(localHistory, base, slot)
        : previousExercise(localHistory, base.exerciseId, base.importRole, repeatedPrescription?base.id:null);
      const compatiblePrevious = previous &&
        loggingModeOf(previous) === loggingModeOf(definition) &&
        exerciseMeasure(previous) === exerciseMeasure(base) &&
        exerciseLoadRequirement(previous) === loadRequirement ? previous : null;
      const completedPreviousSets =
        compatiblePrevious?.sets.filter((set) => set.completed) || [];
      return {
        ...definition,
        templatePrescription:reusableExerciseDefinition(base,{prescribed:true}),
        sets: definition.sets.map((set, index) => {
          const candidatePreviousSet = completedPreviousSets[index];
          const targetWeight = otherGymLoad && set.weight === base.nextBlockStartingLoad.weight ? null : set.weight;
          // Keep the logged count, even if the plan changes the load. When
          // there is no corresponding set, history may lower the default.
          // Today-only adjustments have already previewed their defaults.
          const priorRepSet = candidatePreviousSet ?? (template.todayOnlyAdjustment ? null : completedPreviousSets.at(-1));
          const loggedReps = Number(priorRepSet?.reps);
          const compatibleReps = setTypeOf(priorRepSet) === setTypeOf(set) && Number.isFinite(loggedReps) && loggedReps > 0;
          const previousReps = !compatibleReps ? null : candidatePreviousSet ? loggedReps : Math.min(base.repMin, loggedReps);
          const previousSet =
            candidatePreviousSet &&
            setTypeOf(candidatePreviousSet) === setTypeOf(set) &&
            !(slot && !otherGymLoad && plannedLoadChanged(targetWeight, compatiblePrevious, index))
              ? candidatePreviousSet
              : null;
          const weight = loadRequirement === "none"
            ? null
            : recovered || hasUnspecifiedRepTarget(base) ? targetWeight ?? null : reviewedStart ?? previousSet?.weight ?? targetWeight ?? null;
          return {
            ...set,
            id: uid("set"),
            planned: true,
            added: false,
            completed: false,
            weight,
            weightProvenance:
              loadRequirement === "none" ? null : recovered || hasUnspecifiedRepTarget(base) ? set.weightProvenance ?? (weight!=null?'explicit-plan':null) : reviewedStart != null ? "next-block-review" : Number(previousSet?.weight) > 0 || loadRequirement === 'optional' && previousSet && previousSet.rawImport?.version !== 2 && Object.hasOwn(previousSet,'weight') && (previousSet.weight === null || previousSet.weight === 0)
                ? "history"
                : Number(weight) > 0
                  ? set.weightProvenance || "explicit-plan"
                  : null,
            reps: recovered ? set.reps ?? (hasOpenRepTarget(base)||hasUnspecifiedRepTarget(base) ? null : base.repMin) : hasOpenRepTarget(base)||hasUnspecifiedRepTarget(base) ? null : reviewedStart != null || isDeloadWorkout(template) ? base.repMin : previousReps ?? base.repMin,
            rir: null,
          };
        }),
        loadRequirement,
      };
    }),
  };
  normalizeAdvancedLoggingState({ activeWorkout: workout, workouts: [] });
  const prepared = refreshWorkoutWarmup(workout, workoutWarmupProfile(state, workout), state.program);
  prepared.restartSnapshot = sessionStartSnapshot(prepared);
  return prepared;
}
export function activeWorkoutCanRestart(workout) {
  const snapshot = restartBaseline(workout);
  if (!snapshot) return false;
  if (Boolean(workout.useRookWarmup) !== Boolean(snapshot.useRookWarmup) ||
      Number(workout.exerciseIndex || 0) !== 0 || workout.rest ||
      workout.handledSupersetRestRounds?.length || workout.removedUpNextExercises?.length) return true;
  return (
    JSON.stringify(workout.exercises) !== JSON.stringify(snapshot.exercises) ||
    JSON.stringify(workout.warmup || null) !==
      JSON.stringify(snapshot.warmup || null)
  );
}
export function restartActiveWorkout(state, restartedAt = Date.now()) {
  const active = state.activeWorkout;
  if (!activeWorkoutCanRestart(active)) return state;
  const snapshot = restartBaseline(active);
  // Restored instances must not coexist with removal tombstones or Undo data.
  const {removedUpNextExercises,unreviewedIdleSince,exerciseReplacements,loggingSetupChoices,useRookWarmup,alternateWarmup, ...session}=active;
  return {
    ...state,
    activeWorkout: {
      ...session,
      startedAt: restartedAt,
      updatedAt: restartedAt,
      lastMeaningfulWorkoutActivityAt:null,
      excludedIdleMs:0,
      timingRecoveryIds:[],
      exerciseIndex: 0,
      rest: null,
      handledSupersetRestRounds: [],
      restartSnapshot: snapshot,
      exercises: structuredClone(snapshot.exercises),
      warmup: snapshot.warmup ? structuredClone(snapshot.warmup) : null,
      ...(snapshot.useRookWarmup ? { useRookWarmup: true } : {}),
    },
  };
}

export function completedWorkoutCanResume(state, workoutId) {
  if (state?.activeWorkout || state?.activeOptionalSession ||
      isRepeatAdjustment(state?.todayAdaptation) || combinedAdjustment(state) || !workoutId) return false;
  const workout = (state.workouts || []).find((item) => item.id === workoutId);
  if (
    !workout ||
    // The photo blob belongs to this completed ID in a separate store. Resume
    // must not remove its owner and attach it to a newly completed session.
    workout.photoId || workout.source === 'outside-app' ||
    !Array.isArray(workout.exercises) ||
    workoutSetSummary(workout).completed !== 0
  )
    return false;
  return !(state.workoutCorrections || []).some(
    (item) =>
      item?.type === "resume-empty-completion" &&
      item.targetCompletedWorkoutId === workoutId,
  );
}

export function resumeCompletedWorkout(
  state,
  workoutId,
  resumedAt = Date.now(),
  operationId = `resume:${workoutId}`,
) {
  const existing = (state.workoutCorrections || []).find(
    (item) =>
      item?.type === "resume-empty-completion" &&
      (item.operationId === operationId ||
        item.targetCompletedWorkoutId === workoutId),
  );
  if (existing) return state;
  if (!completedWorkoutCanResume(state, workoutId)) return state;
  const workoutIndex = state.workouts.findIndex(
    (item) => item.id === workoutId,
  );
  const completed = state.workouts[workoutIndex];
  const elapsedSeconds = Math.max(0, Number(completed.durationSeconds) || 0);
  const replacementId = uid("active");
  const frozen = structuredClone(completed);
  const active = structuredClone(completed);
  for (const key of [
    "completedAt",
    "endedAt",
    "durationSeconds",
    "status",
    "endedEarly",
    "plannedSetCount",
    "completedPlannedSetCount",
    "completedSetCount",
    "supersedesCompletionId",
    "sessionFeedback",
  ])
    delete active[key];
  active.id = replacementId;
  active.startedAt = resumedAt - elapsedSeconds * 1000;
  active.updatedAt = resumedAt;
  active.lastMeaningfulWorkoutActivityAt=resumedAt;
  active.excludedIdleMs=0;
  delete active.unreviewedIdleSince;
  active.resumedAt = resumedAt;
  active.resumedFromCompletionId = completed.id;
  active.resumeOperationId = operationId;
  active.exerciseIndex = Math.max(
    0,
    active.exercises.findIndex((exercise) =>
      (exercise.sets || []).some((set) => !set.completed),
    ),
  );
  active.rest = null;
  active.handledSupersetRestRounds = [];
  active.restartSnapshot = sessionStartSnapshot(active);
  const correction = {
    id: uid("workout-correction"),
    type: "resume-empty-completion",
    targetCompletedWorkoutId: completed.id,
    replacementActiveWorkoutId: replacementId,
    operationId,
    createdAt: new Date(resumedAt).toISOString(),
    completedWorkout: frozen,
  };
  const optionalSessions = (state.optionalSessions || []).map((optional) =>
    optional.id === active.optionalSessionId
      ? { ...optional, status: "active", completedAt: null }
      : optional,
  );
  return {
    ...state,
    activeWorkout: active,
    optionalSessions,
    selectedDay: active.templateId || state.selectedDay,
    selectedDate: workoutPerformedDate(active) || state.selectedDate,
    workouts: state.workouts.filter((_, index) => index !== workoutIndex),
    workoutCorrections: [...(state.workoutCorrections || []), correction],
  };
}
// Missing legacy prescription metadata is not fabricated. Known differences
// start a new evidence context; exercise IDs remain the variation authority.
export function progressionSetupMatches(left, right) {
  if (left.exerciseId !== right.exerciseId ||
      exerciseMeasure(left) !== exerciseMeasure(right) ||
      exerciseLoadRequirement(left) !== exerciseLoadRequirement(right) ||
      loggingModeOf(left) !== loggingModeOf(right) ||
      Boolean(left.supersetId) !== Boolean(right.supersetId) ||
      (left.importRole || null) !== (right.importRole || null)) return false;
  return true;
}
export function progressionContextMatches(left, right) {
  if(!progressionSetupMatches(left,right))return false;
  return ['repMin', 'repMax', 'targetRir'].every((key, index) => {
    const a = left[key] ?? (index < 2 ? left.repRange?.[index] : null);
    const b = right[key] ?? (index < 2 ? right.repRange?.[index] : null);
    return a == null || b == null || Number(a) === Number(b);
  });
}
export const progressionTargetsComparable=(left,right,leftContext,rightContext)=>progressionContextMatches(left,right)||
  progressionSetupMatches(left,right)&&sameBlockPrescription(leftContext,rightContext);
const progressionWorkout=(state,history,exercise)=>state?.activeWorkout?.exercises?.includes(exercise)?state.activeWorkout:
  [...history].reverse().find(workout=>workout.exercises?.includes(exercise));
const progressionRir = set => set.rir == null || set.rir === '' ||
  !Number.isFinite(Number(set.rir)) ? null : Number(set.rir);

// Shared factual observations for the existing next-step rules and the
// on-demand progression review. Building evidence never changes saved records.
export function collectProgressionEvidence(exercise, history, state=null) {
  const min = exercise.repMin ?? exercise.repRange?.[0];
  const max = exercise.repMax ?? exercise.repRange?.[1];
  if (!(min > 0) || !(max >= min)) return null;
  const timed = exerciseMeasure(exercise) === "seconds";
  const catalogItem = exerciseCatalog[exercise.exerciseId];
  const loadRequirement = exerciseLoadRequirement(exercise);
  const contextCache=new Map();
  const owner = progressionWorkout(state, history, exercise);
  const context=trainingBlockExerciseContext(state,exercise,owner,contextCache);
  const slot = plannedExerciseSlot(state?.program, exercise, owner);
  const restBoundaries=trainingRestBoundaries(state);
  let recoveryEpoch=0,restCursor=0;
  const appearances = progressionHistory(history)
    .map((workout, index) => ({
      workout,
      index,
      // A known slot with a different variation interrupts evidence instead of
      // silently recovering an older appearance of the original exercise.
      item: slot ? exerciseInPlannedSlot(workout, slot)
        : (exercise.id && workout.exercises?.find(item => item.id === exercise.id)) ||
        (workout.exercises?.filter(item=>item.exerciseId===exercise.exerciseId).length===1
          ? workout.exercises.find(item=>item.exerciseId===exercise.exerciseId) : null),
      ambiguous: !slot && workout.exercises?.filter(item=>item.exerciseId===exercise.exerciseId).length>1,
    }))
    .filter((entry) => entry.item || entry.ambiguous)
    .flatMap(entry=>{
      while(restCursor<restBoundaries.length&&restBoundaries[restCursor]<=Date.parse(entry.workout.completedAt)){recoveryEpoch++;restCursor++;}
      const blockContext=entry.item&&trainingBlockExerciseContext(state,entry.item,entry.workout,contextCache);
      if(isDeloadWorkout(entry.workout)||blockContext?.phase==='deload'){recoveryEpoch++;return [];}
      return [{...entry,blockContext,recoveryEpoch}];
    });
  const observations = appearances
    .map((entry) => {
      if(!entry.item)return {...entry,completed:[]};
      const planned = (entry.item.sets || []).filter(
        (set) =>
          set.planned !== false && !set.added && progressionComparableSet(set),
      );
      const completed = planned.filter(
        (set) =>
          set.completed && effectiveSetReps(entry.item, set) != null &&
          Number(effectiveSetReps(entry.item, set)) > 0 &&
          (timed || Number.isInteger(Number(effectiveSetReps(entry.item, set)))),
      );
      const complete =
        planned.length > 0 && completed.length === planned.length;
      // Stored weights are already canonical kilograms. On optional-load
      // exercises zero and no added load represent the same BW setup.
      const loads = completed.map((set) =>
        loadRequirement === 'none' || set.weight === null ||
        set.weight === undefined ||
        set.weight === "" ||
        !Number.isFinite(Number(set.weight)) || Number(set.weight) < 0 ||
        (loadRequirement === 'required' && Number(set.weight)===0) ||
        (loadRequirement === "optional" && Number(set.weight) === 0)
          ? null
          : Number(set.weight),
      );
      const hasLoad =
        loads.length > 0 && loads.every((value) => value !== null);
      const loadKey = hasLoad ? loads.join("|") : null;
      const loadKinds = completed.map(set => set.rawImport?.loadKind ||
        (loadRequirement === "none" ? "none" : loadRequirement === "optional" &&
          (catalogItem?.bodyweight || entry.item.importedExercise?.bodyweight) ? "added" : "external"));
      const effortOkay = completed.every(
        (set) =>
          set.rir === null ||
          set.rir === undefined ||
          set.rir === "" ||
          !Number.isFinite(Number(set.rir)) ||
          exercise.targetRir === null ||
          exercise.targetRir === undefined ||
          Number(set.rir) >= Number(exercise.targetRir),
      );
      const ownEffortOkay=completed.every(set=>progressionRir(set)==null||entry.item.targetRir==null||progressionRir(set)>=Number(entry.item.targetRir));
      const effortRecorded = completed.every(
        (set) => set.rir !== null && set.rir !== undefined && set.rir !== "" && Number.isFinite(Number(set.rir)),
      );
      return {
        ...entry,
        planned,
        completed,
        complete,
        hasNoLoad: loads.every(value => value === null),
        positions: planned.map(set => entry.item.sets.indexOf(set)).join("|"),
        loadKinds: loadKinds.join("|"),
        hasLoad,
        loadKey,
        uniformLoad: hasLoad && new Set(loads).size===1,
        weight: hasLoad ? loads[0] : null,
        allAtTop:
          complete &&
          completed.every((set) => Number(effectiveSetReps(entry.item, set)) >= max),
        anyBelowMin:
          complete &&
          completed.some((set) => Number(effectiveSetReps(entry.item, set)) < min),
        topReps: completed.length
          ? Math.max(...completed.map((set) => Number(effectiveSetReps(entry.item, set))))
          : null,
        totalReps: completed.reduce((sum,set)=>sum+Number(effectiveSetReps(entry.item,set)),0),
        effortOkay:effortOkay&&ownEffortOkay,
        ownEffortOkay,currentEffortOkay:effortOkay,
        effortRecorded,
        // Conservative advice thresholds, not measurements of form or readiness.
        // A one-rep miss is rep-building work; review needs a repeated broad miss.
        nearTarget: complete && completed.every((set) => Number(effectiveSetReps(entry.item, set)) >= min - 1),
        broadlyBelow: complete && completed.filter((set) => Number(effectiveSetReps(entry.item, set)) <= min - 2).length > completed.length / 2,
        date: new Date(
          entry.workout.completedAt || entry.workout.endedAt || NaN,
        ),
      };
    })
    .filter((entry) => entry.completed.length);
  recoveryEpoch+=restBoundaries.length-restCursor;
  return {min, max, timed, catalogItem, loadRequirement, appearances, observations,context,recoveryEpoch,slot};
}

export function progressionFor(exercise, history, profile = null, state=null) {
  const owner=progressionWorkout(state,history,exercise);
  const currentContext=trainingBlockExerciseContext(state,exercise,owner);
  if(isDeloadWorkout(owner)||currentContext?.phase==='deload')return {
    type:'hold',title:'Planned deload',
    detail:'Follow the reduced set target and leave the planned reps in reserve. Deload results are logged separately from normal progression; no load increase is suggested.',
  };
  const evidence = collectProgressionEvidence(exercise, history,state);
  if (!evidence) return null;
  const {min, max, timed, catalogItem, loadRequirement, appearances, observations,context,recoveryEpoch,slot} = evidence;
  if (!observations.length) return null;
  const latest = observations.at(-1);
  if (!latest.complete || latest.index !== appearances.at(-1)?.index ||
      !progressionTargetsComparable(latest.item, exercise,latest.blockContext,context)) return null;
  if (slot && (exercise.templatePrescription || slot.exercise).sets.some(
    (set, index) => plannedLoadChanged(set.weight, latest.item, index),
  )) return null;
  const requested=exercise.sets?.filter(set=>set.planned!==false&&!set.added&&progressionComparableSet(set));
  if(requested && requested.length!==latest.planned.length){
    if(!sameBlockPrescription(latest.blockContext,context))return null;
    return {type:'hold',title:requested.length>latest.planned.length?'Build this week’s volume':'Follow this week’s set target',
      detail:`The block changes this exercise from ${latest.planned.length} to ${requested.length} working sets. Keep a manageable load and complete the new set target before considering an increase.`};
  }
  if(sameBlockPrescription(latest.blockContext,context)&&latest.ownEffortOkay&&!latest.currentEffortOkay)return {
    type:'hold',title:'Follow this week’s effort target',
    detail:'This week calls for more reps in reserve than your last normal workout. Keep a manageable load and meet the new effort target before considering an increase.',
  };
  if (loadRequirement === "optional" && !latest.hasLoad && !latest.hasNoLoad) return null;
  const structurallyComparable = observations.filter(
    (entry) => entry.complete && entry.planned.length === latest.planned.length &&
      entry.positions === latest.positions && entry.loadKinds === latest.loadKinds &&
      progressionTargetsComparable(entry.item, latest.item,entry.blockContext,latest.blockContext),
  );
  const comparable = structurallyComparable.filter((entry) => {
    if (loadRequirement === "none") return true;
    if (loadRequirement === "optional" && !latest.hasLoad)
      return entry.hasNoLoad;
    return entry.loadKey !== null && entry.loadKey === latest.loadKey;
  });
  const candidate = comparable.at(-2);
  const previous = candidate?.index===appearances.at(-2)?.index ? candidate : null;
  // Underperformance needs consecutive evidence, not an old matching load
  // recovered across changed/partial sessions. Compare effort per working set
  // when recorded; missing effort never becomes a fabricated RIR value.
  const previousAppearance = appearances.at(-2);
  const underperformancePrevious = previous && previous.index === previousAppearance?.index &&
    latest.recoveryEpoch===recoveryEpoch&&previous.recoveryEpoch===latest.recoveryEpoch&&progressionContextMatches(previous.item,latest.item)&&progressionContextMatches(latest.item,exercise)&&
    latest.completed.every((set, index) => progressionRir(set) === progressionRir(previous.completed[index]))
      ? previous : null;
  const previousWithoutLoad = structurallyComparable
    .filter((entry) => !entry.hasLoad)
    .at(-2);
  if (
    loadRequirement === "required" &&
    !latest.hasLoad &&
    previousWithoutLoad &&
    previousWithoutLoad.index===appearances.at(-2)?.index &&
    latest.allAtTop &&
    previousWithoutLoad.allAtTop
  )
    return {
      type: "hold",
      title: "Log a working load first",
      detail:
        "The rep target was reached twice, but no external load was logged. Keep the prescription and record the load before increasing it.",
    };
  if (underperformancePrevious && (timed
    ? latest.anyBelowMin && underperformancePrevious.anyBelowMin
    : latest.broadlyBelow && underperformancePrevious.broadlyBelow &&
      latest.effortOkay && underperformancePrevious.effortOkay))
    return {
      type: "hold",
      title: timed ? "Reduce the hold target slightly" : loadRequirement !== "required" && !latest.hasLoad ? "Review the variation" : "Review the load",
      detail: timed
        ? `Two comparable sessions stayed below ${min} seconds. Use a slightly easier variation and rebuild.`
        : loadRequirement !== "required" && !latest.hasLoad
          ? `Most sets were at least two reps below ${min} in both sessions. Consider an easier variation.`
          : `Most sets were at least two reps below ${min} in both sessions. Consider a lighter load.`,
    };
  const sameSetup = loadRequirement !== "required" && !latest.hasLoad ? "same variation" : "same load";
  if (!timed && !latest.effortOkay)
    return {
      type: "hold",
      title: sameSetup === "same variation" ? "Hold the variation" : "Hold the load",
      detail: "Logged effort was higher than planned. Prioritize your target reps in reserve before adding reps or weight.",
    };
  if (!timed && latest.broadlyBelow && underperformancePrevious &&
      latest.completed.filter((set, index) =>
        Number(effectiveSetReps(underperformancePrevious.item, underperformancePrevious.completed[index])) -
        Number(effectiveSetReps(latest.item, set)) >= 2).length > latest.completed.length / 2)
    return {
      type: "hold",
      title: sameSetup === "same variation" ? "Repeat this variation" : "Repeat this load",
      detail: `Last session was below your recent performance. Repeat the ${sameSetup === "same variation" ? "variation" : "load"} before increasing.`,
    };
  const effortUnconfirmed = exercise.targetRir !== null && exercise.targetRir !== undefined &&
    (!latest.effortRecorded || !previous?.effortRecorded);
  const progressionEvidence = effortUnconfirmed
    ? `Rep target reached twice. Effort wasn't fully logged; progress only if it stayed within target.`
    : `Two complete sessions reached ${max} reps${exercise.targetRir !== null && exercise.targetRir !== undefined ? " at the logged target effort" : ""}.`;
  if (
    previous &&
    latest.allAtTop &&
    previous.allAtTop &&
    latest.effortOkay &&
    previous.effortOkay
  ) {
    if (loadRequirement === "required" && !latest.hasLoad)
      return {
        type: "hold",
        title: "Log a working load first",
        detail:
          "The target was reached, but no external load was logged. Keep the prescription and record the load before increasing it.",
      };
    if (timed)
      return {
        type: "progress",
        title: "Ready to progress",
        detail: `Two complete sessions reached ${max} seconds. Increase the hold gradually.`,
        evidenceExposures: 2,
      };
    if (loadRequirement !== "required" && !latest.hasLoad)
      return {
        type: "progress",
        title: "Ready for a harder variation",
        detail:
          loadRequirement === "none" &&
          catalogItem?.equipment?.includes("resistance bands")
            ? `${progressionEvidence} Increase band resistance or progress the variation gradually.`
            : `${progressionEvidence} Progress the variation gradually.`,
        evidenceExposures: 2,
      };
    if (!latest.hasLoad)
      return {
        type: "hold",
        title: "Log a working load first",
        detail:
          "The rep target was reached, but no external load was logged. Keep the prescription and record the load before increasing it.",
      };
    if(!latest.uniformLoad)return {
      type:'hold',title:'Keep your load pattern',
      detail:'Both sessions reached the rep target with different loads across sets. Keep those set-by-set loads; review each load separately before increasing.',
    };
    const equipmentKey = catalogItem?.equipment?.find((value) =>
      Object.hasOwn(profile?.increments || {}, value),
    );
    const increment = Number(
      profile?.increments?.[equipmentKey] ||
        exercise.defaultIncrement ||
        exercise.increment,
    );
    const lowerPattern = [
      "squat",
      "hinge",
      "single-leg",
      "knee-flexion",
      "hip-extension",
      "calf",
    ].includes(catalogItem?.pattern);
    const jumpLimit = lowerPattern ? 0.1 : 0.075;
    if (
      !(increment > 0) ||
      increment / Math.max(latest.weight, 0.01) > jumpLimit
    )
      return {
        type: "hold",
        title: "Use a smaller increment",
        detail: `Two sessions reached the top of the range, but the available ${increment > 0 ? `${displayWeight(increment,profile?.units)} ${weightUnit(profile?.units)}` : 'next'} jump is too large for this load. Keep building or choose a smaller real increment.`,
      };
    return {
      type: "progress",
      title: effortUnconfirmed ? "Consider a small increase" : "Ready to progress",
      detail: progressionEvidence,
      weight: Number((latest.weight + increment).toFixed(2)),
      fromWeight: latest.weight,
      evidenceExposures: 2,
    };
  }
  if (!timed && latest.allAtTop && (loadRequirement !== "required" || latest.hasLoad))
    return {
      type: "hold",
      title: "Repeat to confirm",
      detail: `You reached the rep target last workout. Repeat at the ${sameSetup} to confirm before increasing.`,
    };
  if(timed)return {
    type:'hold',title:latest.allAtTop?'Repeat to confirm':'Build hold time',
    detail:latest.allAtTop
      ? `You reached ${max} seconds in every hold last workout. Repeat the same setup before progressing.`
      : `Keep the same setup. Build gradually toward ${max} seconds per hold without losing control.`,
  };
  // A plateau needs an uninterrupted like-for-like window, and progress in
  // later sets counts too. A flat best set alone is not evidence of a stall.
  const completeRecent = [];
  for(let i=appearances.length-1;i>=0;i--){
    const entry=comparable.find(item=>item.index===appearances[i].index&&item.recoveryEpoch===recoveryEpoch&&
      progressionContextMatches(item.item,latest.item)&&progressionContextMatches(latest.item,exercise));
    if(!entry || !entry.effortOkay || entry.completed.some((set,index)=>progressionRir(set)!==progressionRir(latest.completed[index])))break;
    completeRecent.unshift(entry);
  }
  const plateauWindow = completeRecent.slice(
    -Math.max(4, completeRecent.length >= 6 ? 6 : 4),
  );
  const firstDate = plateauWindow[0]?.date;
  const lastDate = plateauWindow.at(-1)?.date;
  const spanDays =
    firstDate &&
    lastDate &&
    Number.isFinite(firstDate.getTime()) &&
    Number.isFinite(lastDate.getTime())
      ? (lastDate - firstDate) / 86400000
      : 0;
  const adherence = appearances.length
    ? completeRecent.length / appearances.length
    : 0;
  if (
    plateauWindow.length >= 4 &&
    adherence >= 0.8 &&
    (plateauWindow.length >= 6 || spanDays >= 14)
  ) {
    const first = plateauWindow[0];
    const noLoadGain = plateauWindow.every(
      (entry) =>
        entry.weight === null ||
        first.weight === null ||
        entry.weight <= first.weight,
    );
    const noRepGain = plateauWindow.every(
      (entry) => entry.totalReps <= first.totalReps && entry.completed.every((set,index)=>
        Number(effectiveSetReps(entry.item,set))<=Number(effectiveSetReps(first.item,first.completed[index]))),
    );
    if (noLoadGain && noRepGain)
      return {
        type: "stalled",
        title: "Progress has slowed",
        detail:
          "At least four comparable complete exposures across two weeks show no rep or load gain. Review recovery or use a small exercise adjustment.",
      };
  }
  if (!timed && (loadRequirement !== "required" || latest.hasLoad)) {
    const recentReps = latest.completed.map(set => Number(effectiveSetReps(latest.item, set)));
    // One small step at the same load can still be useful when a later set
    // missed by two reps, so long as the chosen set is already near target.
    const ordinal = recentReps.findIndex(reps => reps >= min - 1 && reps < max);
    const candidate = requested?.[ordinal];
    const repIncrease = candidate && loggingModeOf(exercise) !== "per_side" && recentReps.every(reps => reps >= min - 2)
      ? {setIndex:exercise.sets.indexOf(candidate), from:recentReps[ordinal], to:recentReps[ordinal] + 1,
         load:loadRequirement !== "none" && Number(latest.completed[ordinal].weight) > 0 ? Number(latest.completed[ordinal].weight) : null}
      : null;
    return latest.nearTarget || repIncrease ? {
      type: "hold",
      title: "Build reps first",
      detail: `Keep the ${sameSetup}. Aim for one more rep on a set below ${max}${exercise.targetRir !== null && exercise.targetRir !== undefined ? ", within your target effort" : ""}.`,
      ...(repIncrease && {repIncrease}),
    } : {
      type: "hold",
      title: sameSetup === "same variation" ? "Repeat this variation" : "Repeat this load",
      detail: `Keep the ${sameSetup}${exercise.targetRir !== null && exercise.targetRir !== undefined ? " and stay within your target effort" : ""}. Recheck after another session.`,
    };
  }
  return null;
}
export function workoutSetSummary(workout) {
  const entries = workout?.exercises?.flatMap((exercise, exerciseIndex) =>
    (exercise.sets || []).map((set, setIndex) => ({ exercise, exerciseIndex, set, setIndex }))) || [];
  const sets = entries.map(({ set }) => set);
  const planned = sets.filter((set) => set.planned !== false && !set.added);
  const completed = sets.filter((set) => set.completed);
  // Finish counts every active-session set (including additions). Use that same
  // collection and completion flag for recovery navigation, not input validity.
  const unfinished = entries.find(({ set }) => !set.completed);
  return {
    total: sets.length,
    planned: planned.length,
    completedPlanned: planned.filter((set) => set.completed).length,
    completed: completed.length,
    extras: sets.filter((set) => set.added).length,
    firstIncomplete: unfinished ? {
      exerciseId: unfinished.exercise.id, exerciseIndex: unfinished.exerciseIndex,
      setId: unfinished.set.id, setIndex: unfinished.setIndex,
    } : null,
  };
}
function exerciseObservation(exercise) {
  const completed = (exercise?.sets || []).filter(
    (set) => set.completed && Number.isFinite(Number(set.reps)) &&
      (set.rawImport?.version !== 2 || progressionComparableSet(set)),
  );
  if (!completed.length) return null;
  const weighted = completed.filter(
    (set) =>
      set.weight !== null &&
      set.weight !== undefined &&
      Number.isFinite(Number(set.weight)),
  );
  if (!weighted.length)
    return {
      weight: null,
      reps: Math.max(...completed.map((set) => Number(set.reps))),
    };
  const weight = Math.max(...weighted.map((set) => Number(set.weight)));
  return {
    weight,
    reps: Math.max(
      ...weighted
        .filter((set) => Number(set.weight) === weight)
        .map((set) => Number(set.reps)),
    ),
  };
}
export function recentExerciseProgress(workouts) {
  const histories = new Map();
  for (const workout of (workouts || []).filter(workout=>!isDeloadWorkout(workout)))
    for (const exercise of workout.exercises || []) {
      const observation = exerciseObservation(exercise);
      if (!observation) continue;
      const key = exercise.exerciseId;
      if (!histories.has(key)) histories.set(key, []);
      histories
        .get(key)
        .push({ ...observation, exercise, completedAt: workout.completedAt });
    }
  const results = [];
  for (const [exerciseId, values] of histories) {
    if (values.length < 2) continue;
    const previous = values.at(-2);
    const latest = values.at(-1);
    let result = null;
    if (
      latest.weight !== null &&
      previous.weight !== null &&
      latest.weight > previous.weight
    )
      result = {
        type: "weight",
        deltaWeight: Number((latest.weight - previous.weight).toFixed(2)),
        weight: latest.weight,
        reps: latest.reps,
      };
    else if (latest.weight === previous.weight && latest.reps > previous.reps)
      result = {
        type: "reps",
        deltaReps: latest.reps - previous.reps,
        weight: latest.weight,
        reps: latest.reps,
      };
    if (result)
      results.push({
        exerciseId,
        exercise: latest.exercise,
        completedAt: latest.completedAt,
        ...result,
      });
  }
  return results.sort(
    (a, b) => new Date(b.completedAt || 0) - new Date(a.completedAt || 0),
  );
}
export function possibleFatigueSignal(workouts,state=null) {
  const observations = new Map();
  const recoveryBoundary=trainingRestBoundaries(state).at(-1);
  for (const workout of workouts || []) {
    if(recoveryBoundary!=null&&Date.parse(workout.completedAt)<=recoveryBoundary)continue;
    if(isDeloadWorkout(workout)){
      for(const exercise of workout.exercises || [])observations.delete(exercise.exerciseId);
      continue;
    }
    for (const exercise of workout.exercises || []) {
      const item = exerciseCatalog[exercise.exerciseId];
      if (item?.stability !== "high") continue;
      const observation = exerciseObservation(exercise);
      if (!observation) continue;
      if (!observations.has(exercise.exerciseId))
        observations.set(exercise.exerciseId, []);
      observations
        .get(exercise.exerciseId)
        .push({ ...observation, exercise, completedAt: workout.completedAt });
    }
  }
  const decliningExerciseIds = [...observations.entries()]
    .filter(([, values]) => {
      if (values.length < 2) return false;
      const previous = values.at(-2);
      const latest = values.at(-1);
      if(!progressionContextMatches(latest.exercise,previous.exercise)||
        latest.exercise.sets.filter(progressionComparableSet).length!==previous.exercise.sets.filter(progressionComparableSet).length)return false;
      return latest.weight !== null && previous.weight !== null
        ? latest.weight < previous.weight ||
            (latest.weight === previous.weight && latest.reps < previous.reps)
        : latest.reps < previous.reps;
    })
    .map(([exerciseId]) => exerciseId);
  return decliningExerciseIds.length >= 2
    ? {
        type: "possible-fatigue",
        decliningExerciseIds,
        message:
          "Performance declined across at least two stable exercises. This may reflect short-term fatigue; review sleep, stress and recovery before changing the program.",
      }
    : null;
}
export const SESSION_NOTE_MAX_LENGTH = 500;
export function normalizeSessionNote(value) {
  const note = String(value || "").trim();
  return note ? note.slice(0, SESSION_NOTE_MAX_LENGTH) : null;
}
export function completeWorkout(state, timing = null) {
  if (!state.activeWorkout) return state;
  if(isCombinedAdjustment(state.activeWorkout.adjustment) && !workoutSetSummary(state.activeWorkout).completed) return cancelCombinedWorkout(state);
  if (state.activeWorkout.source === 'freestyle' && !workoutSetSummary(state.activeWorkout).completed) return state;
  if(state.activeWorkout.exercises.some(hasUnspecifiedRepTarget)&&!workoutSetSummary(state.activeWorkout).completed)return {...state,activeWorkout:null};
  const recordedAt=Date.now(),endedAt=timing?.endedAt??recordedAt;
  if(timing&&(!Number.isFinite(endedAt)||endedAt<state.activeWorkout.startedAt||endedAt>recordedAt||!Number.isFinite(timing.durationSeconds)||timing.durationSeconds<1||timing.durationSeconds*1000>endedAt-state.activeWorkout.startedAt+1000))throw Error('Review the workout end and duration before finishing.');
  const summary = workoutSetSummary(state.activeWorkout);
  const endedEarly = summary.completed < summary.total;
  const completedActiveWorkout = structuredClone(state.activeWorkout);
  completedActiveWorkout.reusableStructure=reusableWorkoutStructure(state.activeWorkout);
  delete completedActiveWorkout.restartSnapshot;
  delete completedActiveWorkout.unreviewedIdleSince;
  delete completedActiveWorkout.exerciseReplacements;
  delete completedActiveWorkout.loggingSetupChoices;
  if (summary.completed > 0) delete completedActiveWorkout.alternateWarmup;
  if (completedActiveWorkout.source === 'freestyle') completedActiveWorkout.exercises = completedActiveWorkout.exercises.filter(exercise => exercise.sets.some(set => set.completed));
  const session = {
    ...completedActiveWorkout,
    id: uid("workout"),
    endedAt,
    durationSeconds:timing?.durationSeconds??Math.max(1,workoutElapsedSeconds(state.activeWorkout,endedAt,Math.round)),
    completedAt: new Date(endedAt).toISOString(),
    ...(timing?{completionRecordedAt:new Date(recordedAt).toISOString(),timingReviewedAt:timing.timingReviewedAt}:{}),
    workoutDateKey: workoutPerformedDate({...completedActiveWorkout,completedAt:new Date(endedAt).toISOString()}),
    status: endedEarly ? "ended-early" : "completed",
    endedEarly,
    plannedSetCount: summary.planned,
    completedPlannedSetCount: summary.completedPlanned,
    completedSetCount: summary.completed,
    ...(state.activeWorkout.resumedFromCompletionId
      ? { supersedesCompletionId: state.activeWorkout.resumedFromCompletionId }
      : {}),
  };
  const optionalSessions = (state.optionalSessions || []).map((optional) =>
    optional.id === state.activeWorkout.optionalSessionId
      ? { ...optional, status: "completed", completedAt: session.completedAt }
      : optional,
  );
  const next = {
    ...state,
    activeWorkout: null,
    optionalSessions,
    workouts: [...state.workouts, session],
  };
  if(isCombinedAdjustment(session.adjustment)) {
    session.combinedSourcesResolved=!session.removedUpNextExercises?.length && !endedEarly && summary.completedPlanned>0 && summary.completedPlanned===summary.planned;
    next.todayAdaptation=null;
    // Schedule resolution is derived from this single factual record. Do not
    // award either source a completed block slot or change the weekly template.
    return next;
  }
  if(isRepeatAdjustment(session.adjustment)){next.todayAdaptation=null;return next;}
  if (session.source === 'freestyle' || session.source === 'repeat') return next;
  return resolveTrainingBlockSkips(advanceTrainingBlockAfterWorkout(next, session), temporaryPlanBlockSkipRecords(next, session).filter(record => record.blockId === next.program?.trainingBlock?.id));
}
export function optionalSessionElapsedSeconds(session, now = Date.now()) {
  if (!session) return 0;
  const accumulated = Math.max(
    0,
    Number(session.accumulatedSeconds) || 0,
  );
  if (session.status !== "active") return accumulated;
  const runningSince = Number(session.runningSince ?? session.startedAt);
  if (!Number.isFinite(runningSince)) return accumulated;
  return accumulated + Math.max(0, Number(now) - runningSince) / 1000;
}
export function optionalSessionTiming(session, now = Date.now()) {
  const elapsedSeconds = optionalSessionElapsedSeconds(session, now);
  return { elapsedSeconds, ...(isConditioning(session) && session.format === 'intervals' ? intervalProgress(session.intervals, elapsedSeconds) : {}) };
}
export function canStartOptionalSession(state, date = isoDay(), now = Date.now()) {
  return date === isoDay(new Date(now)) && !combinedAdjustment(state) &&
    !isRepeatAdjustment(state.todayAdaptation) && !state.activeWorkout &&
    !state.activeOptionalSession;
}
export function startOptionalSession(
  state,
  {
    date = isoDay(),
    kind,
    activity,
    duration,
    intensity = "Easy",
    intent,
    format = 'steady',
    intervals,
  },
  now = Date.now(),
) {
  if (
    !canStartOptionalSession(state, date, now) ||
    !["Cardio", "Mobility", "Conditioning"].includes(kind)
  )
    return state;
  let configuration = {};
  if (kind === 'Conditioning') {
    if (intent !== 'conditioning') return state;
    try { configuration = conditioningConfiguration({ activity, intensity, format, intervals, durationSeconds: Number(duration) * 60 }); } catch { return state; }
  } else if (kind === 'Cardio' && !LIGHT_CARDIO_INTENSITIES.includes(intensity)) return state;
  const targetMinutes = Math.max(
    1,
    Math.min(180, Math.round(Number(duration) || 15)),
  );
  return {
    ...state,
    activeOptionalSession: {
      id: uid("optional-session"),
      date,
      kind,
      intent: kind === 'Conditioning' ? 'conditioning' : kind === 'Cardio' ? 'recoveryCardio' : 'recoveryMobility',
      activity: String(
        activity || (kind === "Cardio" ? "Light cardio" : "Mobility / recovery"),
      ).slice(0, 60),
      duration: targetMinutes,
      format: 'steady',
      ...configuration,
      intensity: kind !== "Mobility" ? String(intensity || "Easy") : "Easy",
      status: "active",
      startedAt: Number(now),
      runningSince: Number(now),
      accumulatedSeconds: 0,
    },
  };
}
export function pauseOptionalSession(state, now = Date.now()) {
  const session = state.activeOptionalSession;
  if (!session || session.status !== "active") return state;
  return {
    ...state,
    activeOptionalSession: {
      ...session,
      status: "paused",
      accumulatedSeconds: optionalSessionElapsedSeconds(session, now),
      runningSince: null,
      pausedAt: Number(now),
    },
  };
}
export function resumeOptionalSession(state, now = Date.now()) {
  const session = state.activeOptionalSession;
  if (!session || session.status !== "paused" || state.activeWorkout)
    return state;
  return {
    ...state,
    activeOptionalSession: {
      ...session,
      status: "active",
      runningSince: Number(now),
      resumedAt: Number(now),
    },
  };
}
export function finishOptionalSession(state, now = Date.now()) {
  const session = state.activeOptionalSession;
  if (!session || !["active", "paused"].includes(session.status)) return state;
  const completed = {
    ...session,
    status: "completed",
    elapsedSeconds: Math.max(
      0,
      Math.round(optionalSessionElapsedSeconds(session, now)),
    ),
    completedAt: new Date(now).toISOString(),
    runningSince: null,
  };
  delete completed.pausedAt;
  if (isConditioning(session) && session.format === 'intervals') completed.completedRounds = optionalSessionTiming(session, now).completedRounds;
  return {
    ...state,
    activeOptionalSession: null,
    optionalSessions: [
      ...(state.optionalSessions || []).filter((item) => item.id !== session.id),
      completed,
    ],
  };
}
export function cancelOptionalSession(state, now = Date.now()) {
  if (!state.activeOptionalSession) return state;
  return {
    ...state,
    activeOptionalSession: null,
  };
}
function replacementMetadata(source) {
  if (typeof source === "string") return exerciseCatalog[source] || null;
  if (!source) return null;
  return (
    exerciseCatalog[source.exerciseId] ||
    (source.importedExercise?.pattern
      ? source.importedExercise
      : source.pattern
        ? source
        : null)
  );
}
export function compatibleReplacementCandidates(
  source,
  profile,
  programExerciseIds = [],
  options = {},
) {
  const current = replacementMetadata(source);
  if (!current) return [];
  const ranked = rankSubstitutionCandidates({
    source: { ...current, repMin: source?.repMin, repMax: source?.repMax },
    candidates: options.candidates || Object.values(exerciseCatalog),
    profile,
    isAllowed: isExerciseAllowed,
    autoGeneratable: isExerciseAutoGeneratable,
    strictIntent: true,
    excludedExerciseIds: options.excludedExerciseIds,
    programExerciseIds,
    preferences: options.preferences,
    gymProfileId: options.gymProfileId,
  });
  const loadable = ranked.filter(
    ({ exercise }) =>
      !exercise.bodyweight && exercise.progressionQuality === "load-and-repetition",
  );
  const hasExplicitPreference = ranked.some(({ preferred }) => preferred);
  return (hasExplicitPreference || !loadable.length ? ranked : loadable).map(
    ({ exercise }) => exercise,
  );
}
export function userSelectableReplacementCandidates(
  source,
  profile,
  excludedExerciseIds = [],
  options = {},
) {
  const current = replacementMetadata(source) || {
    id: typeof source === "string" ? source : source?.exerciseId,
  };
  return rankSubstitutionCandidates({
    source: { ...current, repMin: source?.repMin, repMax: source?.repMax },
    candidates: options.candidates || Object.values(exerciseCatalog),
    profile,
    isAllowed: isExerciseAllowed,
    autoGeneratable: isExerciseAutoGeneratable,
    strictIntent: false,
    excludedExerciseIds,
    preferences: options.preferences,
    gymProfileId: options.gymProfileId,
  }).map(({ exercise }) => exercise);
}
export function replacementCandidates(
  source,
  profile,
  programExerciseIds = [],
  options = {},
) {
  return compatibleReplacementCandidates(
    source,
    profile,
    programExerciseIds,
    options,
  ).slice(0, 4);
}
export function missedPlannedWorkouts(state, date = new Date()) {
  if (!state.program) return [];
  return missedFlexibleSessions(state, isoDay(calendarDate(date))).map(item => ({
    logicalSessionId:item.logicalSessionId, originalDate:item.originalDate,
    date:item.scheduledDate, weekday:weekday(calendarDate(item.scheduledDate)), workoutName:item.workout.name,
  }));
}
export function coachContext(state) {
  const scheduledToday =
    adaptedTemplateForToday(state) || optionalStrengthForDate(state);
  const today = state.activeWorkout || scheduledToday;
  const currentDate = isoDay();
  const uniqueExercises = Object.values(
    (state.program?.days || [])
      .flatMap((day) => day.exercises)
      .reduce((map, item) => ({ ...map, [item.exerciseId]: item }), {}),
  );
  return {
    currentDate,
    blockReview: state.program?.trainingBlock ? {
      blockId: state.program.trainingBlock.id,
      status: state.program.trainingBlock.completed ? "completed-review-available" : "in-progress",
      nextBlockApplied: !state.program.trainingBlock.completed && (state.completedTrainingBlocks || []).length > 0,
      currentWeek: state.program.trainingBlock.currentWeek,
      totalWeeks: state.program.trainingBlock.totalWeeks,
    } : null,
    currentWeekday: weekday(),
    todayStatus: {
      date: currentDate,
      weekday: weekday(),
      type: state.activeWorkout
        ? "active-workout"
        : scheduledToday
          ? "planned-workout"
          : state.program ? "rest-day" : "open-training-day",
      workoutId: today?.programDayId || today?.id || null,
      workoutName: today?.name || null,
    },
    profile: {
      ageRange: state.profile.ageRange,
      sex: state.profile.sex,
      goal: state.profile.goal,
      experience: state.profile.experience,
      availableDays: state.profile.availableDays,
      sessionMinutes: state.profile.sessionMinutes,
      environment: state.profile.environment,
      equipment: state.profile.equipment,
      priorities: state.profile.priorities,
      confirmedPhysiquePriorities: confirmedPhysiquePriorities(
        state.profile,
      ).map((item) => ({
        priorityId: item.priorityId,
        label: PHYSIQUE_PRIORITY_OPTIONS[item.priorityId].label,
      })),
      avoid: state.profile.avoid,
      trainingPreferences: state.profile.trainingPreferences,
      exercisePreference: state.profile.exercisePreference,
      effortStyle: state.profile.effortStyle,
      followUpAnswers: state.profile.followUpAnswers,
    },
    program: state.program
      ? {
          id: state.program.id,
          name: state.program.name,
          goal: state.program.goal,
          source: state.program.source || null,
          version: Number(state.program.version || 1),
          days: state.program.days.map((day) => ({
            id: day.id,
            weekday: day.weekday,
            name: day.name,
            estimatedMinutes: day.estimatedMinutes,
            exercises: day.exercises.map((item) => ({
              exerciseEntryId: item.id,
              exerciseId: item.exerciseId,
              name: exerciseName(item),
              target: [item.repMin, item.repMax],
              sets: item.sets.length,
              prescription: reusableExerciseDefinition(item,{prescribed:true}),
            })),
          })),
        }
      : null,
    savedWorkouts: (state.savedWorkoutTemplates || []).map(template => ({
      id: template.id,
      name: template.name,
      exerciseCount: template.exercises.length,
      prescription: structuredClone(template.exercises),
    })),
    availableExercises: Object.values(exerciseCatalog)
      .filter((item) => isExerciseAutoGeneratable(item, state.profile))
      .map((item) => ({
        exerciseId: item.id,
        name: item.name,
        pattern: item.pattern,
        muscles: item.muscles,
        kind: item.kind,
        fatigueCost: item.fatigueCost,
        stability: item.stability,
      })),
    currentWeekSchedule: currentWeekSchedule(state).map((item) => ({
      workoutId: item.workoutId,
      name: item.workout.name,
      originalDate: item.originalDate,
      scheduledDate: item.scheduledDate,
      moved: item.moved,
      focus: sessionFocus(item.workout),
      completed: state.workouts.some(
        (workout) =>
          workout.completedAt &&
          workout.programDayId === item.workoutId &&
          weekKey(workoutPlanDate(workout)) === weekKey(),
      ),
      active: state.activeWorkout?.programDayId === item.workoutId,
    })),
    today: today
      ? {
          id: today.id,
          name: today.name,
          estimatedMinutes:
            today.estimatedMinutes || estimateSessionMinutes(today.exercises),
          exercises: today.exercises.map((item) => ({
            exerciseId: item.exerciseId,
            name: exerciseName(item),
            sets: item.sets,
          })),
        }
      : null,
    recentWorkouts: state.workouts.slice(-8).map((workout) => ({
      id: workout.id,
      planDate: workoutPlanDate(workout),
      performedDate: workoutPerformedDate(workout),
      completedAt: workout.completedAt,
      name: workout.name,
      completedSetCount: workoutSetSummary(workout).completed,
      resumable: completedWorkoutCanResume(state, workout.id),
      sessionNote: normalizeSessionNote(workout.sessionNote)
        ? {
            text: normalizeSessionNote(workout.sessionNote),
            source: "user-authored-session-note",
            reliability: "subjective-context-only",
          }
        : null,
      exercises: workout.exercises.map((item) => ({
        exerciseId: item.exerciseId,
        name: exerciseName(item),
        sets: item.sets.filter((set) => set.completed),
      })),
    })),
    progressionResults: uniqueExercises.map((item) => ({
      exerciseId: item.exerciseId,
      name: exerciseName(item),
      result: nextWorkoutAdvice(item, state.workouts, state.profile,state),
    })),
    fatigueSignal: possibleFatigueSignal(state.workouts,state),
    missedWorkouts: missedPlannedWorkouts(state),
    preferences: {
      units: state.profile.units,
      rirEnabled: state.profile.rirEnabled,
    },
    conversationHistory: state.conversations
      .filter(
        (entry) =>
          (entry.conversationId || "legacy") ===
          state.activeCoachConversationId,
      )
      .slice(-12)
      .map((entry) => ({
        user: entry.user,
        coach: entry.reply?.text || null,
        action: entry.reply?.action || null,
        actionResult: entry.actionResult || null,
        ...(entry.requestContext?{requestedDay:{date:entry.requestContext.date,occurrenceId:entry.requestContext.occurrenceId,unresolved:entry.requestContext.unresolved}}:{}),
      })),
  };
}
function adaptationCoverageGroup(exercise) {
  const pattern =
    exerciseCatalog[exercise.exerciseId]?.pattern ||
    exercise.importedExercise?.pattern;
  if (
    [
      "horizontal-push",
      "incline-push",
      "vertical-push",
      "power-upper",
    ].includes(pattern)
  )
    return "push";
  if (["horizontal-pull", "vertical-pull"].includes(pattern)) return "pull";
  if (["squat", "single-leg", "power-lower"].includes(pattern))
    return "knee-dominant";
  if (["hinge", "hip-extension", "knee-flexion"].includes(pattern))
    return "posterior-chain";
  return null;
}
function adaptationValue(exercise, profile, locked) {
  const item = exerciseCatalog[exercise.exerciseId];
  if (!item) return locked ? 1000 : 0;
  const freeWeight = item.equipment.some((value) =>
    ["barbell", "dumbbells"].includes(value),
  );
  const machine = item.equipment.some((value) =>
    ["machines", "cables"].includes(value),
  );
  return (
    (locked ? 1000 : 0) +
    (item.kind === "compound" ? 30 : 0) +
    (exercise.programmingRole === "main" ? 12 : 0) +
    (isPriorityExercise(item, profile) ? 14 : 0) +
    (profile.goal === "Get stronger" &&
    item.kind === "compound" &&
    item.equipment.includes("barbell")
      ? 8
      : 0) +
    (profile.exercisePreference === "Prefer free weights" && freeWeight
      ? 5
      : 0) +
    (profile.exercisePreference === "Prefer machines" && machine ? 5 : 0) +
    (item.fatigueCost === "high" ? -3 : 0) +
    (item.stability === "high" ? 2 : 0)
  );
}
function withSetCount(exercise, count) {
  const copy = structuredClone(exercise);
  copy.sets = copy.sets.slice(
    0,
    Math.max(1, Math.min(copy.sets.length, count)),
  );
  return copy;
}
function coverageAwareAdaptation(exercises, limit, profile, lockedIds, estimate, {strict, preserveSelection}) {
  const moderate = limit >= estimate(exercises) * 0.75;
  const originalSets = exercises.reduce((sum,row) => sum + row.sets.length, 0);
  const maxRemoved = moderate ? Math.max(1, Math.floor(originalSets * 0.25)) : Infinity;
  let removedSets = 0;
  const rows = exercises.map((exercise, index) => ({ exercise, index,
    group: adaptationCoverageGroup(exercise), value: adaptationValue(exercise, profile, lockedIds.has(exercise.exerciseId)),
    sets: exercise.sets.length }));
  const selected = new Map(rows.map(row => [row.exercise.id || row.index, row]));
  const materialized = () => [...selected.values()].sort((a,b) => a.index-b.index)
    .map(row => withSetCount(row.exercise, row.sets));
  const units = () => {
    const groups = new Map();
    for (const row of selected.values()) {
      const key = row.exercise.supersetId || row.exercise.id || row.index;
      groups.set(key, [...(groups.get(key) || []), row]);
    }
    return [...groups.values()].sort((a,b) => Math.max(...a.map(row=>row.value))-Math.max(...b.map(row=>row.value)) || b[0].index-a[0].index);
  };
  const floor = row => Math.min(row.exercise.sets.length, Math.max(1,
    (exerciseCatalog[row.exercise.exerciseId]?.kind === 'compound' ? 2 : 1) + (Number(row.exercise.protectedPrioritySets) || 0)));
  // Start with the full workout and remove lower-priority sets one at a time.
  while (estimate(materialized()) > limit) {
    const candidates = units();
    const reducible = candidates.filter(unit => unit.every(row => !lockedIds.has(row.exercise.exerciseId) && row.sets > floor(row)));
    // Try the usual modest cut first. A time ceiling can require a bigger cut.
    const preferred = reducible.find(unit => removedSets + unit.length <= maxRemoved &&
      (!moderate || unit.every(row => row.exercise.programmingRole !== 'main')));
    const reduction = preferred || ((strict || preserveSelection) ? reducible[0] : null);
    if (reduction) { reduction.forEach(row => row.sets--); removedSets += reduction.length; continue; }
    if (preserveSelection || (moderate && !strict)) break;
    const removable = candidates.find(unit => {
      if (selected.size <= unit.length || unit.some(row => lockedIds.has(row.exercise.exerciseId) || row.exercise.programmingRole === 'main' || row.exercise.protectedPrioritySets)) return false;
      return unit.every(row => row.exercise.requiredRole === false || !['push','pull','knee-dominant','posterior-chain'].includes(row.group) ||
        [...selected.values()].some(other => !unit.includes(other) && other.group === row.group));
    });
    if (removable) { removable.forEach(row => selected.delete(row.exercise.id || row.index)); continue; }
    // For a tight budget, keep one working set rather than losing a main lift.
    const minimumReduction = strict && candidates.find(unit => unit.every(row => !lockedIds.has(row.exercise.exerciseId) &&
      row.sets > 1 + (Number(row.exercise.protectedPrioritySets) || 0)));
    if (minimumReduction) { minimumReduction.forEach(row => row.sets--); continue; }
    break;
  }
  // Removing a whole exercise can free time for higher-priority sets.
  if (strict && selected.size < rows.length) {
    for (const unit of units().reverse()) {
      while (unit.every(row => row.sets < row.exercise.sets.length)) {
        unit.forEach(row => row.sets++);
        if (estimate(materialized()) <= limit) continue;
        unit.forEach(row => row.sets--);
        break;
      }
    }
  }
  return materialized();
}

export function fitWorkoutToTimeBudget(state, source, minutes, exercises = source.exercises, {strict = false, preserveSelection = false} = {}) {
  const locked = new Set(
    source === state.activeWorkout
      ? source.exercises
          .filter(
            (exercise, index) =>
              index === source.exerciseIndex ||
              exercise.sets.some((set) => set.completed),
          )
          .map((exercise) => exercise.exerciseId)
      : [],
  );
  const timing = createWorkoutDurationEstimator(state, source);
  const estimate = rows => timing.estimate({ ...source, exercises: cleanAdjustmentSupersets(rows.map(row => ({...row}))) });
  const fitted = coverageAwareAdaptation(exercises, minutes, state.profile, locked, estimate, {strict, preserveSelection});
  return {
    exerciseIds: fitted.map(exercise => exercise.exerciseId),
    setTargets: fitted.map(exercise => ({exerciseId:exercise.exerciseId,sets:exercise.sets.length})),
    estimatedMinutes: estimate(fitted),
    durationCalibration: {scale:timing.scale,sampleCount:timing.sampleCount},
  };
}

export function adaptTodayProposal(state, minutes, date = new Date(), {strict = false} = {}) {
  const targetDate = isoDay(date);
  const active = targetDate === isoDay() ? state.activeWorkout : null;
  const source = active || adaptedTemplateForToday(state, date);
  if (!source) return null;
  const fitted = fitWorkoutToTimeBudget(state, source, minutes, source.exercises, {strict});
  const keep = new Set(fitted.exerciseIds);
  const dayLabel =
    targetDate === isoDay()
      ? "TODAY"
      : new Intl.DateTimeFormat("en", { weekday: "long" })
          .format(new Date(date))
          .toUpperCase();
  return {
    type: "adapt-today",
    label: `APPLY TO ${dayLabel}`,
    ...fitted,
    skippedExerciseIds: source.exercises
      .map((item) => item.exerciseId)
      .filter((id) => !keep.has(id)),
    minutes: Number(minutes),
    requestedMinutes: Number(minutes),
    workoutId: active?.id || null,
    baseProgramVersion: Number(state.program?.version || 1),
    baseAdaptationId: state.todayAdaptation?.id || null,
    baseWorkoutUpdatedAt: active?.updatedAt || null,
    programDayId: source.programDayId || source.id,
    targetDate,
  };
}
export function proposeOptionalStrengthWorkout(
  state,
  message,
  date = new Date(),
) {
  const lower = String(message || "").toLocaleLowerCase();
  // A named personal workout must use the deterministic original-prescription
  // review. The generic optional generator cannot stand in for that workout.
  const comparable=value=>String(value||'').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const ownWorkoutNames=[...(state.program?.days||[]),...(state.savedWorkoutTemplates||[])].map(item=>comparable((item.workoutName||item.name||'').split(/\s*[—–(]/u)[0])).filter(Boolean);
  if(ownWorkoutNames.some(name=>(` ${comparable(message)} `).includes(` ${name} `)))return null;
  const mentionsToday = /\b(?:today|tonight|danes|dans|nocoj)\b/u.test(lower);
  const wantsTraining =
    /\b(?:train|training|workout|lift|trenir\p{L}*|vadb\p{L}*)\b/u.test(lower);
  if (
    !mentionsToday ||
    !wantsTraining ||
    state.activeWorkout ||
    plannedWorkoutForDate(state, date) ||
    optionalStrengthForDate(state, date)
  )
    return null;
  const allowed = Object.values(exerciseCatalog).filter((item) =>
    isExerciseAutoGeneratable(item, state.profile),
  );
  if (allowed.length < 2) return null;
  const next = currentWeekSchedule(state, date).find(
    (item) => item.scheduledDate > isoDay(date),
  );
  const nextIds = new Set(
    next?.workout.exercises.map((exercise) => exercise.exerciseId) || [],
  );
  const allowedById = new Map(allowed.map((item) => [item.id, item]));
  const balancedSlots = [
    [
      "machine-chest-press",
      "dumbbell-bench-press",
      "push-up",
      "barbell-bench-press",
    ],
    [
      "chest-supported-row",
      "seated-cable-row",
      "one-arm-dumbbell-row",
      "lat-pulldown",
      "pull-up",
    ],
    [
      "goblet-squat",
      "bodyweight-split-squat",
      "reverse-lunge",
      "leg-curl",
      "bodyweight-squat",
    ],
    ["cable-lateral-raise", "lateral-raise", "reverse-crunch", "plank"],
  ];
  const selected = balancedSlots
    .map(
      (ids) =>
        ids
          .map((id) => allowedById.get(id))
          .filter(Boolean)
          .sort(
            (a, b) => Number(nextIds.has(a.id)) - Number(nextIds.has(b.id)),
          )[0],
    )
    .filter(Boolean);
  const selectedIds = new Set(selected.map((item) => item.id));
  const selectedPatterns = new Set(selected.map((item) => item.pattern));
  for (const item of [...allowed].sort(
    (a, b) =>
      Number(nextIds.has(a.id)) - Number(nextIds.has(b.id)) ||
      a.name.localeCompare(b.name),
  )) {
    if (selected.length >= 4) break;
    if (selectedIds.has(item.id) || selectedPatterns.has(item.pattern))
      continue;
    selected.push(item);
    selectedIds.add(item.id);
    selectedPatterns.add(item.pattern);
  }
  if (selected.length < 2) return null;
  const minutes = Math.max(
    20,
    Math.min(45, Number(state.profile.sessionMinutes) || 35),
  );
  const slovenian = /\b(?:danes|dans|počitek|rad|trenir\p{L}*)\b/u.test(lower);
  return {
    type: "add-today-workout",
    label: "APPLY TO TODAY",
    name: slovenian ? "Opcijski trening" : "Optional workout",
    exerciseIds: selected.map((item) => item.id),
    minutes,
    explanation: slovenian
      ? "Lažji opcijski trening za današnji prost dan. Redni tedenski plan ostane nespremenjen."
      : "A lighter optional session for today. Your recurring weekly plan stays unchanged.",
  };
}
const weekdayTokens = {
  mon: "Mon",
  monday: "Mon",
  tue: "Tue",
  tuesday: "Tue",
  wed: "Wed",
  wednesday: "Wed",
  thu: "Thu",
  thursday: "Thu",
  fri: "Fri",
  friday: "Fri",
  sat: "Sat",
  saturday: "Sat",
  sun: "Sun",
  sunday: "Sun",
};
function mentionedWeekdays(text) {
  const matches =
    String(text)
      .toLowerCase()
      .match(
        /\b(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/g,
      ) || [];
  return matches.map((value) => weekdayTokens[value]);
}
function schedulePenalty(schedule) {
  const ordered = [...schedule].sort((a, b) =>
    a.scheduledDate.localeCompare(b.scheduledDate),
  );
  return recoveryPenalty(
    ordered.map((item) => item.workout),
    ordered.map((item) => weekday(item.scheduledDate)),
  );
}
export function proposeWeekScheduleChange(state, message, date = new Date()) {
  const schedule = currentWeekSchedule(state, date);
  if (!schedule.length) return null;
  const lower = String(message || "").toLowerCase();
  const days = mentionedWeekdays(lower);
  const dates = WEEKDAYS.map((day) => isoDay(weekDate(day, date))).filter(
    (value) => value >= isoDay(),
  );
  const occupied = new Set(schedule.map((item) => item.scheduledDate));
  const completed = new Set(
    (state.workouts || [])
      .filter(
        (workout) =>
          workout.completedAt &&
          weekKey(workoutPlanDate(workout)) === weekKey(date),
      )
      .map((workout) => workout.programDayId),
  );
  const movable = (item) =>
    !completed.has(item.workoutId) &&
    state.activeWorkout?.programDayId !== item.workoutId;
  let unavailable = [];
  let requestedFrom = null;
  let requestedTo = null;
  const moveMatch = lower.match(
    /move\s+(?:the\s+)?([a-z]+)(?:'s)?(?:\s+workout)?\s+to\s+([a-z]+)/,
  );
  if (moveMatch) {
    requestedFrom = weekdayTokens[moveMatch[1]];
    requestedTo = weekdayTokens[moveMatch[2]];
  } else if (
    /can(?:not|'t)\s+train/.test(lower) &&
    /\bbut\b/.test(lower) &&
    days.length >= 2
  ) {
    requestedFrom = days[0];
    requestedTo = days.at(-1);
  } else if (
    /tomorrow/.test(lower) &&
    /rest day|need.*rest|can(?:not|'t).*train/.test(lower)
  )
    requestedFrom = weekday(new Date(Date.now() + 86400000));
  else if (/weekend/.test(lower) && /can(?:not|'t)/.test(lower))
    unavailable = ["Sat", "Sun"];
  else if (/can(?:not|'t)\s+train/.test(lower))
    unavailable = [...new Set(days)];
  if (requestedFrom) unavailable = [requestedFrom];
  const changes = [];
  const working = schedule.map((item) => ({ ...item }));
  const moveItem = (item, preferredDay = null) => {
    const blocked = new Set(
      unavailable.map((day) => isoDay(weekDate(day, date))),
    );
    const free = dates.filter(
      (candidate) =>
        candidate !== item.scheduledDate &&
        !blocked.has(candidate) &&
        !working.some(
          (other) =>
            other.workoutId !== item.workoutId &&
            other.scheduledDate === candidate,
        ),
    );
    if (!free.length) return false;
    const preferred = preferredDay
      ? isoDay(weekDate(preferredDay, date))
      : null;
    const ranked = free
      .map((candidate) => {
        const candidateSchedule = working.map((other) =>
          other.workoutId === item.workoutId
            ? { ...other, scheduledDate: candidate }
            : other,
        );
        return {
          candidate,
          penalty: schedulePenalty(candidateSchedule),
          preferred: candidate === preferred ? 0 : 1,
        };
      })
      .sort(
        (a, b) =>
          a.penalty - b.penalty ||
          a.preferred - b.preferred ||
          a.candidate.localeCompare(b.candidate),
      );
    const chosen = ranked[0]?.candidate;
    if (!chosen) return false;
    changes.push({
      workoutId: item.workoutId,
      fromDate: item.scheduledDate,
      toDate: chosen,
    });
    item.scheduledDate = chosen;
    return true;
  };
  if (requestedFrom) {
    const item = working.find(
      (entry) => weekday(entry.scheduledDate) === requestedFrom,
    );
    if (!item || !movable(item) || !moveItem(item, requestedTo)) return null;
  } else
    for (const item of working.filter((entry) =>
      unavailable.includes(weekday(entry.scheduledDate)),
    ))
      if (movable(item) && !moveItem(item)) return null;
  if (!changes.length) return null;
  const usedRequested =
    requestedTo && changes[0].toDate === isoDay(weekDate(requestedTo, date));
  const explanation = usedRequested
    ? "The requested move fits the remaining week without adding a worse same-focus recovery conflict."
    : requestedTo
      ? "I chose the closest safer open day because the requested date would create a worse recovery layout or was already occupied."
      : "I moved the affected uncompleted sessions to the best available open days this week.";
  return {
    type: "week-schedule-change",
    label: "APPLY TO THIS WEEK",
    changes,
    explanation,
    weekKey: weekKey(date),
  };
}
export function requestedCoachWorkoutDate(message, today = new Date()) {
  const reference = coachWorkoutDayReference(message);
  if (!reference) return null;
  if (reference.date) return reference.date;
  if (reference.weekday) {
    const target = weekDate(reference.weekday, today);
    if (isoDay(target) < isoDay(today)) target.setDate(target.getDate() + 7);
    return isoDay(target);
  }
  const target = new Date(today);
  target.setDate(target.getDate() + reference.offset);
  return isoDay(target);
}

export function deterministicCoach(state, message) {
  const lower = message.toLowerCase();
  const requestedMinutes = requestedCoachWorkoutMinutes(message);
  const latestApplied = [...(state.conversations || [])]
    .reverse()
    .find(
      (entry) =>
        (entry.conversationId || "legacy") ===
          state.activeCoachConversationId &&
        entry.actionResult?.status === "applied",
    );
  const gratitude =
    /\b(?:hvala|thanks|thank you|najbolj\p{L}*|super|top)\b/u.test(lower);
  const newRequest =
    /\b(?:premak\p{L}*|prestav\p{L}*|spremen\p{L}*|dodaj\p{L}*|odstran\p{L}*|move|change|add|remove|danes|jutri|today|tomorrow|trening|workout)\b/u.test(
      lower,
    );
  if (latestApplied && gratitude && !newRequest)
    return {
      text: /\b(?:hvala|najbolj\p{L}*|super|top)\b/u.test(lower)
        ? "Ni za kaj \u2014 sprememba je \u017ee potrjena in velja. Ni je treba \u0161e enkrat potrditi."
        : "You're welcome \u2014 the change is already applied. You do not need to confirm it again.",
      action: null,
      source: "deterministic",
      final: true,
    };
  const wantsResume =
    /\b(?:resume|reopen|reset|restart|nadaljuj\p{L}*|odpri\p{L}*|reset\p{L}*|ponovno\p{L}*)\b/u.test(
      lower,
    ) ||
    /(?:pomotoma|po nesreči).{0,40}(?:zaključ\p{L}*|konč\p{L}*)/u.test(lower);
  const resumable = [...(state.workouts || [])]
    .reverse()
    .find((workout) => completedWorkoutCanResume(state, workout.id));
  if (wantsResume && resumable) {
    const slovenian = /\b(?:pomotoma|po nesreči|zaključ\p{L}*|trening|vadb\p{L}*)\b/u.test(
      lower,
    );
    return {
      text: slovenian
        ? "Ta prazen trening lahko varno znova odprem. Preglej dejanje spodaj; plan in drugi zaključeni treningi ostanejo nespremenjeni."
        : "I can safely reopen that empty workout. Review the action below; your plan and other completed workouts stay unchanged.",
      action: {
        type: "resume-empty-completed-workout",
        label: "RESUME WORKOUT",
        targetCompletedWorkoutId: resumable.id,
        trainingDate: workoutPerformedDate(resumable),
        expectedCompletedAt: resumable.completedAt,
        operationId: `coach-resume:${resumable.id}:${resumable.completedAt}`,
      },
      source: "deterministic",
      final: true,
    };
  }
  if (requestedMinutes != null) {
    const requestedDate = requestedCoachWorkoutDate(message);
    const today = isoDay();
    const target = requestedDate ? new Date(requestedDate+'T12:00:00') : new Date();
    const withinWindow = !requestedDate || (Number.isFinite(target.getTime()) && isoDay(target) === requestedDate &&
      requestedDate >= today && Date.parse(requestedDate)-Date.parse(today) <= 28*86400000);
    const action = withinWindow ? adaptTodayProposal(state, requestedMinutes, target, {strict: true}) : null;
    if (action)
      return {
        text: action.estimatedMinutes > requestedMinutes
          ? `Keeping the essential work takes about ${action.estimatedMinutes} minutes. That exceeds your ${requestedMinutes}-minute limit.`
          : "I kept the highest-priority work within your estimated time limit. Review the changes below.",
        action,
        source: "deterministic",
      };
    if (requestedDate) return {
      text: withinWindow ? "There is no scheduled workout on that day to shorten." : "Choose a workout date within the next 28 days.",
      action: null,
      source: "deterministic",
    };
  }
  const optionalWorkout = proposeOptionalStrengthWorkout(state, message);
  if (optionalWorkout)
    return {
      text: /\b(?:danes|dans|počitek|rad|trenir\p{L}*)\b/u.test(lower)
        ? "Pripravil sem lažji opcijski trening za danes. Preden ga dodam, ga lahko pregledaš spodaj."
        : "I prepared a lighter optional workout for today. Review it below before adding it.",
      action: optionalWorkout,
      source: "deterministic",
    };
  const scheduleAction = proposeWeekScheduleChange(state, message);
  if (scheduleAction)
    return {
      text: scheduleAction.explanation,
      action: scheduleAction,
      source: "deterministic",
    };
  const plannedExercises =
    state.program?.days.flatMap((day) => day.exercises) || [];
  const candidates = [
    ...plannedExercises,
    ...Object.values(exerciseCatalog).filter(
      (item) =>
        !plannedExercises.some((exercise) => exercise.exerciseId === item.id),
    ),
  ];
  const nameFor = (item) => item.name || exerciseName(item);
  const referenced = candidates
    .filter((item) => {
      const name = nameFor(item).toLowerCase();
      return (
        lower.includes(name) ||
        name.split(" ").some((word) => word.length > 5 && lower.includes(word))
      );
    })
    .sort((a, b) => nameFor(b).length - nameFor(a).length)[0];
  if (referenced) {
    const exerciseId = referenced.exerciseId || referenced.id;
    const name = nameFor(referenced);
    const history = previousExercise(gymHistory(state, state.workouts, {exerciseId}), exerciseId);
    if (!history)
      return {
        text: `You do not have a completed ${name} session yet, so there is no performance history to evaluate. Log the first session and I can assess the next target.`,
        source: "deterministic",
      };
    const planned =
      plannedExercises.find((item) => item.exerciseId === exerciseId) ||
      history;
    const recommendation = nextWorkoutAdvice(
      planned,
      state.workouts,
      state.profile,
      state,
    );
    if (recommendation?.weight)
      return {
        text: `${name}: ${recommendation.detail} The next load to consider is ${displayWeight(recommendation.weight, state.profile.units)} ${weightUnit(state.profile.units)}.`,
        source: "deterministic",
      };
    return {
      text:
        recommendation?.detail ||
        `Your latest ${name} work is logged, but it does not yet trigger a load increase. Keep building within the programmed rep range.`,
      source: "deterministic",
    };
  }
  return {
    text: "AI Coach is not configured, so I cannot provide a reasoned answer to that question. Workout logging and data-based progression remain fully available offline.",
    source: "offline",
  };
}
export function coachActionConflict(state, action) {
  if(combinedAdjustment(state) && action?.type!=='combine-workouts')return 'combined-workout-pending';
  if (action?.type === 'adapt-today') {
    if (action.baseProgramVersion != null && Number(action.baseProgramVersion) !== Number(state.program?.version || 1)) return 'program-changed';
    if (Object.hasOwn(action,'baseAdaptationId') && action.baseAdaptationId !== (state.todayAdaptation?.id || null)) return 'workout-changed';
  }
  if (action?.type === "resume-empty-completed-workout") {
    const target = state.workouts.find(
      (workout) => workout.id === action.targetCompletedWorkoutId,
    );
    if (!target || !completedWorkoutCanResume(state, target.id))
      return "workout-changed";
    if (
      action.expectedCompletedAt &&
      target.completedAt !== action.expectedCompletedAt
    )
      return "workout-changed";
    if (action.trainingDate && workoutPerformedDate(target) !== action.trainingDate)
      return "workout-changed";
    return null;
  }
  if (
    action?.type === "program-exercise-change" &&
    Number.isFinite(Number(action.baseProgramVersion)) &&
    Number(state.program?.version || 1) !== Number(action.baseProgramVersion)
  )
    return "program-changed";
  if (action?.type !== "adapt-today" || !action.workoutId) return null;
  if (!state.activeWorkout || state.activeWorkout.id !== action.workoutId)
    return "workout-changed";
  const base = Number(action.baseWorkoutUpdatedAt);
  return Number.isFinite(base) && Number(state.activeWorkout.updatedAt) !== base
    ? "workout-changed"
    : null;
}
export function applyCoachAction(state, action) {
  if (!action) return state;
  if (coachActionConflict(state, action)) return state;
  if (action.type === "resume-empty-completed-workout") {
    const resumed = resumeCompletedWorkout(
      state,
      action.targetCompletedWorkoutId,
      Date.now(),
      action.operationId,
    );
    if (resumed !== state) Object.assign(state, resumed);
  }
  if (action.type === "add-today-workout") {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(action.targetDate || ""))
      ? action.targetDate
      : isoDay();
    const target = new Date(`${date}T12:00:00`);
    if (
      !Number.isFinite(target.getTime()) ||
      date < isoDay() ||
      (date === isoDay() && state.activeWorkout) ||
      plannedWorkoutForDate(state, target) ||
      optionalStrengthForDate(state, target)
    )
      return state;
    const ids = [...new Set(action.exerciseIds || [])]
      .filter(
        (id) =>
          exerciseCatalog[id] &&
          isExerciseAllowed(exerciseCatalog[id], state.profile),
      )
      .slice(0, 6);
    if (ids.length < 2) return state;
    const optionalSessionId = uid("optional-strength");
    const exercises = ids.map((id) =>
      makeProgramExercise(exerciseCatalog[id], state.profile),
    );
    const workout = {
      id: uid("optional-workout"),
      optionalSessionId,
      weekday: weekday(target),
      location:
        state.profile.environment === "Home gym" ? "Home" : "Commercial gym",
      type: "workout",
      name: String(action.name || "Optional workout").slice(0, 60),
      estimatedMinutes: estimateSessionMinutes(exercises),
      exercises,
    };
    state.optionalSessions ||= [];
    state.optionalSessions.push({
      id: optionalSessionId,
      date,
      kind: "Strength",
      activity: workout.name,
      duration: Number(action.minutes) || workout.estimatedMinutes,
      intensity: "Coach planned",
      status: "planned",
      createdAt: Date.now(),
      workout,
    });
    state.selectedDay = weekday(target);
    state.selectedDate = date;
  }
  if (action.type === "adapt-today") {
    if (action.prescriptionTargets?.some(item => !validAdjustmentPrescription(item))) return state;
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(
      String(action.targetDate || ""),
    )
      ? action.targetDate
      : isoDay();
    const target = new Date(`${targetDate}T12:00:00`);
    if (state.activeWorkout && targetDate === isoDay()) {
      if (action.workoutId && action.workoutId !== state.activeWorkout.id)
        return state;
      const currentExerciseId =
        state.activeWorkout.exercises[state.activeWorkout.exerciseIndex]?.id;
      const requested = new Set(action.exerciseIds || []);
      const setTargets = new Map(
        (action.setTargets || []).map((item) => [
          item.exerciseId,
          Number(item.sets),
        ]),
      );
      const originalIds = new Set(
        state.activeWorkout.exercises.map((item) => item.exerciseId),
      );
      let exercises = state.activeWorkout.exercises
        .filter(
          (item, index) =>
            requested.has(item.exerciseId) ||
            index === state.activeWorkout.exerciseIndex ||
            item.sets.some((set) => set.completed),
        )
        .map((item) => {
          const completed = item.sets.reduce((last, set, index) => set.completed ? index + 1 : last, 0);
          const requestedSets = setTargets.get(item.exerciseId);
          if (Number.isFinite(requestedSets))
            item.sets = item.sets.slice(
              0,
              Math.max(1, completed, Math.min(item.sets.length, requestedSets)),
            );
          return item;
        });
      for (const exerciseId of action.exerciseIds || []) {
        if (originalIds.has(exerciseId)) continue;
        const item = exerciseCatalog[exerciseId];
        if (!item || !isExerciseAllowed(item, state.profile)) continue;
        const added = makeProgramExercise(item, state.profile, {
          role: item.kind === "compound" ? "main" : "accessory",
        });
        const requestedSets = setTargets.get(exerciseId);
        if (Number.isFinite(requestedSets))
          added.sets = added.sets.slice(
            0,
            Math.max(1, Math.min(added.sets.length, requestedSets)),
          );
        added.sets = added.sets.map((set) => ({
          ...set,
          planned: true,
          added: false,
          completed: false,
          rir: null,
        }));
        exercises.push(added);
      }
      if (!exercises.length) return state;
      const timing = createWorkoutDurationEstimator(state, {
        ...state.activeWorkout, durationCalibration: action.durationCalibration || state.activeWorkout.durationCalibration,
      });
      exercises = cleanAdjustmentSupersets(exercises.map(item => applyAdjustmentPrescription(item,
        action.prescriptionTargets?.find(target => target.exerciseId === item.exerciseId))));
      state.activeWorkout.exercises = exercises;
      state.activeWorkout.durationCalibration = {scale:timing.scale,sampleCount:timing.sampleCount};
      const restoredIndex = exercises.findIndex(
        (item) => item.id === currentExerciseId,
      );
      state.activeWorkout.exerciseIndex =
        restoredIndex >= 0 ? restoredIndex : 0;
      state.activeWorkout.adapted = true;
      state.activeWorkout.adaptation = {
        requestedMinutes: Number(action.requestedMinutes || action.minutes),
        estimatedMinutes: timing.estimate({ ...state.activeWorkout, exercises }),
        appliedAt: Date.now(),
      };
      refreshWorkoutWarmup(state.activeWorkout, state.profile, state.program);
    } else {
      const template = plannedWorkoutForDate(state, target);
      if (
        !template ||
        (action.programDayId && action.programDayId !== template.id)
      )
        return state;
      const actual = new Set(
        template.exercises.map((exercise) => exercise.exerciseId),
      );
      const exerciseIds = [...new Set(action.exerciseIds || [])].filter(
        (id) =>
          actual.has(id) ||
          (exerciseCatalog[id] &&
            isExerciseAllowed(exerciseCatalog[id], state.profile)),
      );
      const setTargets = (action.setTargets || [])
        .filter((item) => exerciseIds.includes(item.exerciseId))
        .map((item) => ({
          exerciseId: item.exerciseId,
          sets: Math.max(
            1,
            Math.min(
              actual.has(item.exerciseId)
                ? template.exercises.find(
                    (exercise) => exercise.exerciseId === item.exerciseId,
                  ).sets.length
                : 3,
              Number(item.sets) || 1,
            ),
          ),
        }));
      if (!exerciseIds.length) return state;
      const targets = new Map(
        setTargets.map((item) => [item.exerciseId, item.sets]),
      );
      const selectedExercises = exerciseIds.map((id) => {
        const existing = template.exercises.find(
          (exercise) => exercise.exerciseId === id,
        );
        const base = existing
          ? structuredClone(existing)
          : makeProgramExercise(exerciseCatalog[id], state.profile, {
              role:
                exerciseCatalog[id].kind === "compound" ? "main" : "accessory",
            });
        return applyAdjustmentPrescription(withSetCount(base, targets.get(id) || base.sets.length),
          action.prescriptionTargets?.find(item => item.exerciseId === id));
      });
      const timing = createWorkoutDurationEstimator(state, {
        ...template, durationCalibration: action.durationCalibration || template.durationCalibration,
      });
      const estimatedMinutes = timing.estimate({ ...template, exercises: cleanAdjustmentSupersets(selectedExercises) });
      state.todayAdaptation = {
        id: uid("adaptation"),
        date: targetDate,
        programDayId: template.id,
        exerciseIds,
        setTargets,
        prescriptionTargets: action.prescriptionTargets ? structuredClone(action.prescriptionTargets) : undefined,
        durationCalibration: {scale:timing.scale,sampleCount:timing.sampleCount},
        minutes: Number(action.requestedMinutes || action.minutes),
        requestedMinutes: Number(action.requestedMinutes || action.minutes),
        estimatedMinutes,
        appliedAt: Date.now(),
      };
      state.selectedDay = weekday(target);
      state.selectedDate = targetDate;
    }
  }
  if (action.type === "week-schedule-change")
    applyWeekScheduleChanges(state, action.changes);
  if (action.type === "program-exercise-change")
    applyProgramExerciseChanges(state, action.changes);
  if (action.type === "replace-exercise" && state.activeWorkout) {
    const gymContext = effectiveGymContext(state, state.activeWorkout);
    const index = state.activeWorkout.exercises.findIndex(
      (item) => item.exerciseId === action.fromExerciseId,
    );
    const replacement = exerciseCatalog[action.toExerciseId];
    if (
      index >= 0 &&
      !state.activeWorkout.exercises[index].sets.some((set) => set.completed) &&
      replacement &&
      replacementCandidates(action.fromExerciseId, gymContext.profile, [], {
        preferences: state.substitutionPreferences,
        gymProfileId: gymContext.id,
      }).some(
        (item) => item.id === replacement.id,
      )
    ) {
      const currentSupersetId =
        state.activeWorkout.exercises[index].supersetId;
      state.activeWorkout.exercises[index] = makeProgramExercise(
        replacement,
        state.profile,
      );
      if (currentSupersetId)
        state.activeWorkout.exercises[index].supersetId = currentSupersetId;
      refreshWorkoutWarmup(state.activeWorkout, state.profile, state.program);
      state.activeWorkout.updatedAt = Date.now();
    }
  }
  return state;
}
export function consistencyForCurrentWeek(state, date = new Date()) {
  const start = isoDay(weekDate("Mon", date));
  const end = isoDay(weekDate("Sun", date));
  // Reservations remove actionable prompts, not the week's planned denominator.
  const planned = effectiveWeekSchedule(state, date, {includeCombined:true}).length;
  const attendance = (state.workouts || []).filter(workout => {
    const planDate = workoutPerformedDate(workout);
    return workout.completedAt && !workout.historicalImport && workout.source !== 'freestyle' &&
      planDate >= start && planDate <= end &&
      (workout.source === 'outside-app' || workoutSetSummary(workout).completed > 0);
  });
  const completed = withoutSupersededOutsideCompletions(attendance).length;
  return { completed: Math.min(planned, completed), planned };
}
