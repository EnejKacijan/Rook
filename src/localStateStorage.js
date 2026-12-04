import { buildIndexedPrimary, clearIndexedHistory, flushIndexedWorkouts, indexedHistoryAvailable, isIndexedCheckpoint,
  isIndexedPrimary, makeIndexedCheckpoint, prepareIndexedHistory, readIndexedCheckpoint, readIndexedPrimary,
  stageIndexedWorkouts, compactIndexedPrimary, compactIndexedCheckpoint, expandIndexedPrimary,
  isCompactIndexedPrimary } from './workoutHistoryPersistence.js';
import { packStoredText, unpackStoredText } from './storageTextCompression.js';
import {STREAK_PRESENTATION_KEY} from './trainingStreak.js';
import {assertWorkoutTemplates} from './workoutTemplateSchema.js';
import {intentionalNoPlan} from './trainingStyle.js';
import { FIRST_RUN_ACCOUNT_CLAIM_KEY } from './firstRunAccountClaim.js';
import { isConditioning, conditioningConfiguration } from './optionalActivity.js';

// Application data lives only in PRIMARY and the bounded recovery checkpoint.
// Metadata never contains names, exercises, notes, messages, or state payloads.
export const PRIMARY_KEY = 'lift-v2-state';
export const INSTALL_META_KEY = 'rook-install-meta-v1';
export const RECOVERY_KEY = 'rook-recovery-v1';
export const JOURNAL_KEY = 'rook-restore-journal-v1';
export const MAX_RECOVERY_CHARS = 524288;
const CHECKPOINT_INTERVAL = 60000;
const COMPACT_PRIMARY_AT = 1024 * 1024;
const COMPACT_PRIMARY_PREFIX = 'rook-gzip-v1:';
const LEGACY_EVIDENCE_KEYS = ['lift-funnel-events-v1','lift-funnel-once-v1'];
const build = typeof __ROOK_BUILD_ID__ === 'undefined' ? 'development' : __ROOK_BUILD_ID__;
const version = typeof __ROOK_APP_VERSION__ === 'undefined' ? '1.0.0' : __ROOK_APP_VERSION__;
const sessions = new WeakMap();
const savedListeners = new Set();
let lastDiagnostic = {};
const stamp = () => new Date().toISOString();
const fail = (code) => { throw Object.assign(new Error(`Saved ROOK data could not be safely loaded or written (${code}).`), { code }); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// Cheap, lossless shape checks on writes; full migrations run at hydration and
// checkpoint creation, not on every +/- tap. Missing legacy fields remain legal.
export function assertStateShape(state) {
  if (!state || ![2, 3].includes(state.schemaVersion)) fail('schema-error');
  if (!object(state.profile)) fail('validation-error');
  assertWorkoutTemplates(state.savedWorkoutTemplates);
  for (const key of ['workouts','planVersions','customExercises','workoutCorrections','optionalSessions','conversations','weightCheckins','programChangeHistory','completedTrainingBlocks','gymProfiles','exerciseAliases','substitutionPreferences','importedMeasurementSources'])
    if (state[key] != null && (!Array.isArray(state[key]) || state[key].some(item => !object(item)))) fail('validation-error');
  for (const key of ['weekScheduleOverrides','workoutOccurrenceOverrides','progressFocusOverrideByPlanId'])
    if (state[key] != null && !object(state[key])) fail('validation-error');
  const plans = [state.program, ...(state.planVersions || []).map(v => v?.program), ...(state.completedTrainingBlocks || []).map(b => b?.program)].filter(Boolean);
  const workouts = [state.activeWorkout, ...(state.workouts || []), ...(state.optionalSessions || []).map(s => s?.workout)].filter(Boolean);
  for (const plan of plans) {
    if (!Array.isArray(plan.days)) fail('validation-error');
    workouts.push(...plan.days);
  }
  for (const workout of workouts)
    if (!workout || !Array.isArray(workout.exercises) || workout.exercises.some(e => !e || !Array.isArray(e.sets) || e.sets.some(s => !object(s)))) fail('validation-error');
  if (state.profile.onboardingComplete && !state.program && !intentionalNoPlan(state)) fail('validation-error');
  if (state.activeOptionalSession != null && (!object(state.activeOptionalSession) || !(['Cardio','Mobility'].includes(state.activeOptionalSession.kind) || isConditioning(state.activeOptionalSession)) || !Number.isFinite(Number(state.activeOptionalSession.startedAt)))) fail('validation-error');
  for (const session of [state.activeOptionalSession, ...(state.optionalSessions || [])].filter(item => item?.kind === 'Conditioning')) {
    if (!isConditioning(session)) fail('validation-error');
    try { conditioningConfiguration({ ...session, durationSeconds: session.duration * 60 }); } catch { fail('validation-error'); }
  }
  for (const entry of state.weightCheckins || []) if (!/^\d{4}-\d{2}-\d{2}$/.test(entry.localDate) || !Number.isFinite(Number(entry.weightKg)) || Number(entry.weightKg) < 10 || Number(entry.weightKg) > 700) fail('validation-error');
  for (const entry of state.customExercises || []) if (!entry.id || !String(entry.name || '').trim()) fail('validation-error');
  for (const entry of state.completedTrainingBlocks || []) if (!entry.id || !Array.isArray(entry.weeks)) fail('validation-error');
  for (const entry of state.planVersions || []) if (!entry.id || !entry.program) fail('validation-error');
}

export function hasEstablishedData(state) {
  return !!(state?.program || state?.activeWorkout || state?.activeOptionalSession || state?.workouts?.length || state?.optionalSessions?.length || state?.planVersions?.length || state?.conversations?.length || state?.savedWorkoutTemplates?.length);
}

const continuity = state => ({
  initialized: state?.profile?.onboardingComplete === true,
  profileId: state?.profile?.id,
  established: hasEstablishedData(state),
  noPlanReceipt: JSON.stringify(state?.profile?.noPlanReceipt ?? null),
  // A first-run user's only established data can be an active session.
  // Explicitly canceling it must not be mistaken for profile loss.
  activeOnlyNoPlan: Boolean(state?.activeWorkout || state?.activeOptionalSession) && intentionalNoPlan(state) &&
    !hasEstablishedData({ ...state, activeWorkout: null, activeOptionalSession: null }),
  emptyNoPlan: !hasEstablishedData(state) && intentionalNoPlan(state),
});
function assertContinuity(previous, next) {
  if (previous?.initialized && !next.initialized) fail('profile-reset-blocked');
  if (previous?.initialized && previous.profileId && previous.profileId !== next.profileId) fail('profile-identity-changed');
  if (previous?.established && !next.established && !(previous.activeOnlyNoPlan && next.emptyNoPlan &&
      previous.initialized && next.initialized && previous.noPlanReceipt === next.noPlanReceipt)) fail('empty-write-blocked');
}
// Shared by the durable writer and the React state owner: rejecting a write
// must not still publish an uninitialized profile and render onboarding.
export function assertStateContinuity(previous, next) { assertContinuity(continuity(previous), continuity(next)); }

// Validate the handoff again before mounting the domain owner. A delayed
// ready/empty result must not publish an older profile even if its save would
// later be rejected. The existing render boundary offers a safe reload.
export function assertHydrationCurrent(startup, storage = globalThis.localStorage) {
  const session = sessions.get(storage);
  if (!['ready','empty'].includes(startup.status) || session?.status !== startup.status) fail('stale-hydration');
  const meta = parseMeta(storage.getItem(INSTALL_META_KEY));
  if (meta?.deletePending || storage.getItem(JOURNAL_KEY) !== null || storage.getItem(PRIMARY_KEY) !== session.raw || (startup.status === 'ready' && startup.generation !== (meta?.generation || 0)) || (startup.status === 'empty' && meta?.everInitialized)) fail('stale-hydration');
}

export function isPersistedReplacement(raw, storage = globalThis.localStorage) {
  const session = sessions.get(storage);
  return session?.replacement === true && (session.serialized ?? session.raw) === raw && storage.getItem(PRIMARY_KEY) === session.raw;
}

function parseMeta(raw) {
  if (raw === null) return null;
  let meta;
  try { meta = JSON.parse(raw); } catch { fail('metadata-error'); }
  if (meta?.version !== 1 || !Number.isSafeInteger(meta.generation) || meta.generation < 0 || typeof meta.everInitialized !== 'boolean') fail('metadata-error');
  return meta;
}

function remember(outcome, extra = {}) {
  lastDiagnostic = { ...lastDiagnostic, appVersion: version, build, lastEventAt: stamp(), outcome, ...extra };
}
export function recordStartupOutcome(code) { remember(code, { startupOutcome: code }); }
// Later startup stages can fail after readLocalState has established a session.
// A failed UI/account handoff must revoke that authority too, without changing
// primary, backup or disk metadata. Only a fresh successful read can reopen it.
export function invalidateStartupSession(code, stage, storage) {
  try {
    storage ??= globalThis.localStorage;
    sessions.set(storage, { ...sessions.get(storage), status: 'error' });
  } catch { /* Storage may itself be inaccessible. Diagnostics stay in memory. */ }
  remember(code, { startupOutcome: code, startupStage: stage });
}
export function subscribeLocalStateSaved(listener) {
  savedListeners.add(listener);
  return () => savedListeners.delete(listener);
}
export function localRecoverySummary(storage, hydrate) {
  try { const recovery = readRecovery(storage, hydrate); return recovery ? { createdAt: recovery.createdAt, generation: recovery.generation } : undefined; } catch { return undefined; }
}

function decode(raw, hydrate) {
  let parsed;
  try { parsed = JSON.parse(raw); } catch { fail('parse-error'); }
  assertStateShape(parsed);
  try { return hydrate(parsed); } catch (error) { throw Object.assign(new Error('migration-error', { cause: error }), { code: 'migration-error' }); }
}

function hasLegacyUseEvidence(storage) {
  const names = ['onboarding_completed','first_plan_viewed','first_workout_started','first_workout_completed'];
  for (const key of LEGACY_EVIDENCE_KEYS) {
    const raw = storage.getItem(key);
    if (raw === null) continue;
    let entries;
    try { entries = JSON.parse(raw); } catch { return true; }
    if (!Array.isArray(entries)) return true;
    if (entries.some(entry => names.includes(typeof entry === 'string' ? entry : entry?.name) || (entry?.name === 'app_open' && entry?.properties?.path === 'returning'))) return true;
  }
  return false;
}

const compactPrimary = stored => stored?.startsWith(COMPACT_PRIMARY_PREFIX);
function encodeStoredPrimary(raw, level = 1) {
  const packed = packStoredText(raw, level);
  if (!packed) return raw;
  const stored = COMPACT_PRIMARY_PREFIX + JSON.stringify(packed);
  return stored.length < raw.length ? stored : raw;
}

export function decodeStoredPrimary(stored, storage = globalThis.localStorage) {
  if (isIndexedPrimary(stored)) return JSON.stringify(readIndexedPrimary(stored, storage));
  if (!compactPrimary(stored)) return stored;
  try {
    return unpackStoredText(JSON.parse(stored.slice(COMPACT_PRIMARY_PREFIX.length)), 'primary-invalid');
  } catch { fail('primary-invalid'); }
}

export function portableStoredPrimary(stored, storage) {
  return isIndexedPrimary(stored) ? encodeStoredPrimary(decodeStoredPrimary(stored, storage)) : stored;
}

export async function initializeWorkoutHistory(storage, hydrate, options) {
  const primary = storage.getItem(PRIMARY_KEY);
  const metadata = storage.getItem(INSTALL_META_KEY);
  const recovery = storage.getItem(RECOVERY_KEY);
  const isCurrent = () => storage.getItem(PRIMARY_KEY) === primary && storage.getItem(RECOVERY_KEY) === recovery &&
    !parseMeta(storage.getItem(INSTALL_META_KEY))?.deletePending;
  if (!await prepareIndexedHistory(storage, primary, recovery, { ...options, isCurrent }) || !primary || isIndexedPrimary(primary)) return;
  // Legacy bytes remain authoritative until every historical row is durable.
  if (readLocalState(storage, hydrate).status !== 'ready') return;
  const state = JSON.parse(decodeStoredPrimary(primary, storage));
  if (!state.workouts?.length) return;
  await stageIndexedWorkouts(storage, state.workouts, { isCurrent });
  const archive = buildIndexedPrimary(storage, state, primary);
  if (archive.pending.size || storage.getItem(PRIMARY_KEY) !== primary || storage.getItem(INSTALL_META_KEY) !== metadata ||
      storage.getItem(JOURNAL_KEY) !== null || parseMeta(metadata)?.deletePending) return;
  let stored = preferredPrimary(archive.raw, primary, true);
  try { storage.setItem(PRIMARY_KEY, stored); }
  catch (error) {
    if (!quotaExceeded(error)) throw error;
    const smaller = compactIndexedPrimary(stored, 6);
    if (smaller === stored) throw error;
    storage.setItem(PRIMARY_KEY, stored = smaller);
  }
  if (storage.getItem(PRIMARY_KEY) !== stored) fail('write-verification-failed');
}

function checkpointForPrimary(primary, generation, storage) {
  if (isIndexedPrimary(primary)) {
    readIndexedPrimary(primary, storage);
    return compactIndexedCheckpoint(makeIndexedCheckpoint(expandIndexedPrimary(primary), generation, stamp()));
  }
  const raw = decodeStoredPrimary(primary, storage);
  return encodeCheckpoint(raw, JSON.parse(raw).schemaVersion, generation);
}

function encodeCheckpoint(raw, schemaVersion, generation) {
  const pack = level => {
    const packed = packStoredText(raw, level);
    if (!packed) fail('recovery-too-large');
    return JSON.stringify({ version: 1, schemaVersion, generation, createdAt: stamp(), encoding: 'gzip-base64', ...packed });
  };
  let envelope = pack(1);
  if (envelope.length > MAX_RECOVERY_CHARS) envelope = pack(6);
  if (envelope.length > MAX_RECOVERY_CHARS) fail('recovery-too-large');
  return envelope;
}

export function readRecovery(storage, hydrate) {
  const raw = storage.getItem(RECOVERY_KEY);
  if (raw === null) return null;
  try {
    if (isIndexedCheckpoint(raw)) {
      const { primary, generation, createdAt } = readIndexedCheckpoint(raw);
      const value = decodeStoredPrimary(primary, storage);
      return { raw: value, state: decode(value, hydrate), generation, createdAt };
    }
    if (raw.length > MAX_RECOVERY_CHARS) fail('recovery-invalid');
    const e = JSON.parse(raw);
    if (e.version !== 1 || e.encoding !== 'gzip-base64' || !Number.isSafeInteger(e.generation) || e.generation < 0 || !Number.isFinite(Date.parse(e.createdAt))) fail('recovery-invalid');
    const value = unpackStoredText(e, 'recovery-invalid'), state = decode(value, hydrate);
    if (e.schemaVersion !== JSON.parse(value).schemaVersion) fail('recovery-invalid');
    return { raw: value, state, generation: e.generation, createdAt: e.createdAt };
  } catch { fail('recovery-invalid'); }
}

// Cloud bootstrap/recovery must have a verified local copy before any remote
// entity is allowed to update the primary state. No network call is made here.
export function checkpointCurrentLocalState(storage = globalThis.localStorage, hydrate) {
  const current = readLocalState(storage, hydrate);
  if (current.status !== 'ready') fail('checkpoint-source-unavailable');
  const primary = storage.getItem(PRIMARY_KEY);
  const generation = current.generation;
  const envelope = checkpointForPrimary(primary, generation, storage);
  writeCheckpoint(storage, envelope);
  const verified = readRecovery(storage, hydrate);
  if (verified?.raw !== decodeStoredPrimary(primary, storage) || verified.generation !== generation) fail('checkpoint-verification-failed');
  return { generation, profileId: current.state.profile.id };
}

export function readLocalState(storage, hydrate) {
  let raw, meta, recovery;
  try {
    raw = storage.getItem(PRIMARY_KEY);
    meta = parseMeta(storage.getItem(INSTALL_META_KEY));
    if (meta?.deletePending) fail('delete-incomplete');
    if (raw !== null) {
      const serialized = decodeStoredPrimary(raw, storage);
      const state = decode(serialized, hydrate);
      if (!state.profile.onboardingComplete) {
        // Valid JSON is not proof of a new user. Preserve both copies when an
        // older/default writer has removed an established profile lifecycle.
        // A false value is a receipt from a validated first-run/explicit
        // replacement. Legacy metadata lacks it and needs checkpoint evidence.
        if (meta?.profileInitialized !== false) recovery = readRecovery(storage, hydrate);
        if (meta?.profileInitialized || recovery?.state.profile.onboardingComplete) fail('profile-reset-blocked');
      }
      sessions.set(storage, { status: 'ready', raw, ...(raw !== serialized && { serialized }), continuity: continuity(state), established: hasEstablishedData(state), planSignature: JSON.stringify([state.program,state.planVersions]), lastCheckpointAt: 0 });
      remember('ready', { startupOutcome: 'ready', startupStage: 'ready', lastSuccessfulReadAt: stamp(), schemaVersion: state.schemaVersion, serializedChars: serialized.length });
      return { status: 'ready', state, generation: meta?.generation || 0 };
    }
    recovery = readRecovery(storage, hydrate);
    if (recovery || meta?.everInitialized || storage.getItem(JOURNAL_KEY) !== null || (!meta?.explicitDeleteAt && hasLegacyUseEvidence(storage))) fail('primary-missing');
    sessions.set(storage, { status: 'empty', raw: null, lastCheckpointAt: 0 });
    recordStartupOutcome(meta?.explicitDeleteAt ? 'explicitly-deleted' : 'empty');
    return { status: 'empty' };
  } catch (error) {
    sessions.set(storage, { ...sessions.get(storage), status: 'error' });
    // Read failures do not write/delete ANY storage. Diagnostic error details
    // stay in memory until a later successful operation or manual inspection.
    try { recovery ||= readRecovery(storage, hydrate); } catch { /* Never offer unvalidated bytes. */ }
    const code = error.code || (error.name === 'SecurityError' ? 'storage-unavailable' : 'read-error');
    recordStartupOutcome(code);
    return { status: 'error', code, error, ...(recovery ? { recovery: { createdAt: recovery.createdAt, generation: recovery.generation } } : {}) };
  }
}

// Read-only cloud worker snapshot. Unlike startup hydration, this must not
// replace the writer's in-memory session or checkpoint cadence on every tap.
export function readLocalSyncSnapshot(storage = globalThis.localStorage, hydrate) {
  const meta = parseMeta(storage.getItem(INSTALL_META_KEY));
  const storedRaw = storage.getItem(PRIMARY_KEY);
  if (meta?.deletePending || storage.getItem(JOURNAL_KEY) !== null || storedRaw === null) fail('sync-source-unavailable');
  const session = sessions.get(storage);
  const raw = (session?.raw === storedRaw && session.serialized) || decodeStoredPrimary(storedRaw, storage);
  const state = decode(raw, hydrate);
  if (!state.profile?.id) fail('sync-profile-missing');
  return { status: 'ready', state, generation: meta?.generation || 0, raw, storedRaw };
}
export function isLocalSyncSnapshotCurrent(snapshot, storage = globalThis.localStorage) {
  try {
    const meta = parseMeta(storage.getItem(INSTALL_META_KEY));
    return !meta?.deletePending && storage.getItem(JOURNAL_KEY) === null && (meta?.generation || 0) === snapshot.generation && storage.getItem(PRIMARY_KEY) === snapshot.storedRaw;
  } catch { return false; }
}

const quotaExceeded = error => error?.name === 'QuotaExceededError';

function preferredPrimary(candidate, prior, indexed) {
  if (indexed) return isCompactIndexedPrimary(prior) || compactPrimary(prior) || candidate.length >= COMPACT_PRIMARY_AT
    ? compactIndexedPrimary(candidate) : candidate;
  return compactPrimary(prior) || candidate.length >= COMPACT_PRIMARY_AT ? encodeStoredPrimary(candidate) : candidate;
}

function writeCheckpoint(storage, checkpoint) {
  try { storage.setItem(RECOVERY_KEY, checkpoint); }
  catch (error) {
    if (!quotaExceeded(error) || !isIndexedCheckpoint(checkpoint)) throw error;
    const smaller = compactIndexedCheckpoint(checkpoint, 6);
    if (smaller === checkpoint) throw error;
    storage.setItem(RECOVERY_KEY, smaller);
  }
}

function replaceWithSmaller(storage, key, expected, smaller) {
  if (smaller.length >= expected.length) return false;
  if (storage.getItem(key) !== expected) fail('state-changed');
  try { storage.setItem(key, smaller); }
  catch (error) { if (quotaExceeded(error)) return false; throw error; }
  if (storage.getItem(key) !== smaller) fail('write-verification-failed');
  return true;
}

function writeMeta(storage, meta) { storage.setItem(INSTALL_META_KEY, JSON.stringify(meta)); }

export function persistLocalState(source, { storage, hydrate, reason = 'user-change', replacement = false, preserveRecovery = false, expectedGeneration } = {}) {
  let writeStage = 'validation';
  try {
    storage ??= globalThis.localStorage;
    let raw = typeof source === 'string' ? source : undefined;
    const parsed = raw === undefined ? source : JSON.parse(raw);
    const json = () => raw ??= JSON.stringify(parsed);
    assertStateShape(parsed);
    if (replacement && !['backup-restore:user-confirmed','cloud-recovery:user-confirmed','profile-switch:user-confirmed','history-delete:user-confirmed','recovery-used'].includes(reason)) fail('replacement-intent-required');
    let meta;
    try { meta = parseMeta(storage.getItem(INSTALL_META_KEY)); } catch (error) { if (!replacement) throw error; }
    if (meta?.deletePending && !replacement) fail('delete-incomplete');
    if (!replacement && storage.getItem(JOURNAL_KEY) !== null) fail('restore-in-progress');
    const originalPrior = storage.getItem(PRIMARY_KEY);
    let prior = originalPrior;
    const session = sessions.get(storage);
    let priorJson;
    const readPriorJson = () => priorJson ??= (session?.raw === prior && session?.serialized) || decodeStoredPrimary(prior, storage);
    // History deletion uses the same cross-store transaction, but its intent
    // permits removing that workout only, never replacing the owning profile.
    if (replacement && reason === 'history-delete:user-confirmed') assertStateContinuity(decode(readPriorJson(), hydrate), parsed);
    if (!replacement && session?.status === 'error') fail('hydration-required');
    if (expectedGeneration !== undefined && expectedGeneration !== (meta?.generation || 0)) fail('state-changed');
    if (!replacement && session && session.raw !== prior) fail('state-changed');
    if (!replacement && prior === null && (meta?.everInitialized || storage.getItem(RECOVERY_KEY) !== null)) fail('primary-missing');
    if (!replacement && isIndexedPrimary(prior) && !indexedHistoryAvailable(storage)) fail('history-store-unavailable');
    const planSignature = JSON.stringify([parsed.program,parsed.planVersions]);
    if (!session || session.planSignature !== planSignature || replacement) decode(json(), hydrate);
    let archive;
    if (indexedHistoryAvailable(storage)) {
      try { archive = buildIndexedPrimary(storage, parsed, replacement ? null : prior); }
      catch (error) {
        if (isIndexedPrimary(prior) || error?.code !== 'history-invalid') throw error;
      }
    }
    // A failed legacy migration can keep using its existing format. Never
    // put an unstaged historical dataset into the small workout journal.
    if (!isIndexedPrimary(prior) && archive?.pending.size > 1) archive = null;
    const stillCurrent = stored => !parseMeta(storage.getItem(INSTALL_META_KEY))?.deletePending && storage.getItem(PRIMARY_KEY) === stored;
    const candidate = archive?.raw ?? json();
    const preferred = !replacement && archive && isCompactIndexedPrimary(prior) && expandIndexedPrimary(prior) === candidate
      ? prior : preferredPrimary(candidate, prior, Boolean(archive));
    // An initialized app cannot autosave a default state over established data.
    let previous;
    if (prior !== null && prior !== candidate && !replacement) {
      if (!session) {
        const source = readLocalState(storage, hydrate);
        if (source.status !== 'ready') fail('hydration-required');
        previous = source.state;
      }
      assertContinuity(session?.continuity || continuity(previous), continuity(parsed));
    }
    if (!replacement && meta?.profileInitialized && !parsed.profile.onboardingComplete) fail('profile-reset-blocked');
    if (meta?.everInitialized && (prior === preferred || !archive && session?.raw === prior && session?.serialized === candidate)) {
      if (archive) flushIndexedWorkouts(storage, archive.pending, () => stillCurrent(prior));
      sessions.set(storage, { ...session, raw: prior });
      return true;
    }
    const generation = (meta?.generation || 0) + 1;
    // Do not announce first onboarding as committed before PRIMARY succeeds.
    // Explicit replacement may intentionally import an uninitialized profile.
    const profileInitialized = replacement ? Boolean(parsed.profile.onboardingComplete) : meta?.profileInitialized ?? session?.continuity?.initialized ?? previous?.profile?.onboardingComplete;
    const nextMeta = { ...meta, version: 1, everInitialized: true, profileInitialized, generation, committedGeneration: meta?.committedGeneration ?? (meta?.writePending ? 0 : meta?.generation || 0), appVersion: version, build, schemaVersion: parsed.schemaVersion, serializedChars: candidate.length, lastWriteReason: reason, writePending: true, deletePending: false };
    // Repack the current verified primary and recovery records in place.
    // Both replacements are lossless and must shrink to free space.
    const reclaimSpace = () => {
      let reclaimed = false;
      if (prior !== null) {
        const indexed = isIndexedPrimary(prior);
        const serialized = indexed ? null : readPriorJson();
        const packed = indexed ? compactIndexedPrimary(prior, 6) : encodeStoredPrimary(serialized, 6);
        if (replaceWithSmaller(storage, PRIMARY_KEY, prior, packed)) {
          sessions.set(storage, { ...sessions.get(storage), raw: packed, ...(serialized && { serialized }) });
          prior = packed;
          reclaimed = true;
        }
      }
      const recovery = storage.getItem(RECOVERY_KEY);
      let packedRecovery = recovery;
      if (isIndexedCheckpoint(recovery)) {
        try { packedRecovery = compactIndexedCheckpoint(recovery, 6); }
        catch (error) { if (error?.code !== 'recovery-invalid') throw error; }
      }
      if (recovery !== null && replaceWithSmaller(storage, RECOVERY_KEY, recovery, packedRecovery)) reclaimed = true;
      return reclaimed;
    };
    const writeBeforePrimary = write => {
      try { write(); } catch (error) {
        if (!quotaExceeded(error) || replacement || !reclaimSpace()) throw error;
        write();
      }
    };
    writeStage = 'metadata';
    writeBeforePrimary(() => writeMeta(storage, nextMeta));
    let checkpointAt = session?.lastCheckpointAt || 0;
    if (prior !== null && !preserveRecovery && (!checkpointAt || Date.now() - checkpointAt >= CHECKPOINT_INTERVAL)) {
      writeStage = 'checkpoint';
      let checkpoint;
      try {
        if (!isIndexedPrimary(prior)) previous ||= decode(readPriorJson(), hydrate);
        checkpoint = checkpointForPrimary(prior, nextMeta.committedGeneration, storage);
      } catch (error) {
        if (!replacement) throw error;
      }
      if (checkpoint) {
        try { writeBeforePrimary(() => writeCheckpoint(storage, checkpoint)); }
        catch (error) {
          if (!quotaExceeded(error) || replacement) throw error;
          // Reaching the quota may delay a periodic checkpoint, provided
          // a verified recovery copy of this profile is already durable.
          let savedRecovery;
          try { savedRecovery = readRecovery(storage, hydrate); } catch { throw error; }
          if (savedRecovery?.state.profile.id !== parsed.profile.id || !hasEstablishedData(savedRecovery.state)) throw error;
        }
        checkpointAt = Date.now();
      }
    }
    writeStage = 'primary';
    let stored = prior === originalPrior ? preferred : preferredPrimary(candidate, prior, Boolean(archive));
    try { storage.setItem(PRIMARY_KEY, stored); } catch (error) {
      if (!quotaExceeded(error) || replacement) throw error;
      const smaller = archive ? compactIndexedPrimary(stored, 6) : encodeStoredPrimary(candidate, 6);
      const reclaimed = reclaimSpace();
      if (smaller.length >= stored.length && !reclaimed) throw error;
      if (smaller.length < stored.length) stored = smaller;
      storage.setItem(PRIMARY_KEY, stored);
    }
    if (storage.getItem(PRIMARY_KEY) !== stored) fail('write-verification-failed');
    const serialized = archive ? replacement ? json() : null : stored !== candidate ? candidate : null;
    sessions.set(storage, { status: 'ready', raw: stored, ...(serialized && { serialized }), continuity: continuity(parsed), established: hasEstablishedData(parsed), planSignature, lastCheckpointAt: checkpointAt, replacement });
    if (archive) flushIndexedWorkouts(storage, archive.pending, () => stillCurrent(stored));
    const completed = { ...nextMeta, profileInitialized: Boolean(parsed.profile.onboardingComplete), committedGeneration: generation, writePending: false, lastSuccessfulWriteAt: stamp(), lastSuccessfulReadAt: lastDiagnostic.lastSuccessfulReadAt || meta?.lastSuccessfulReadAt || null, startupOutcome: lastDiagnostic.startupOutcome || meta?.startupOutcome || 'ready' };
    remember('saved', { writeStage: null, lastSuccessfulWriteAt: completed.lastSuccessfulWriteAt, generation, lastWriteReason: reason });
    // PRIMARY is already durable. Failure of optional final diagnostics must not
    // falsely report the successfully verified data write as lost.
    try { writeMeta(storage, completed); } catch { remember('saved-metadata-pending'); }
    for (const listener of savedListeners) {
      try { listener({ profileId: parsed.profile.id, generation }); } catch { /* Optional sync must never undo a verified local write. */ }
    }
    return true;
  } catch (error) {
    if (storage && ['state-changed','primary-missing'].includes(error?.code)) sessions.set(storage, { ...sessions.get(storage), status: 'error' });
    remember(error?.name === 'QuotaExceededError' ? 'quota-error' : error?.code || 'write-error', { writeStage });
    return false;
  }
}

export function restoreLocalCheckpoint(storage, hydrate) {
  if (storage.getItem(JOURNAL_KEY) !== null) fail('restore-in-progress');
  const recovery = readRecovery(storage, hydrate);
  if (!recovery) fail('recovery-missing');
  if (!persistLocalState(recovery.raw, { storage, hydrate, reason: 'recovery-used', replacement: true, preserveRecovery: true })) fail('recovery-write-failed');
  remember('recovery-used');
}

export function forgetStorageSession(storage) { sessions.delete(storage); }

// Cross-store restore/recovery/delete must not run against each other in two
// same-origin windows. Unsupported contexts retain journal-based recovery.
export function withStorageTransaction(operation, locks = globalThis.navigator?.locks) {
  return typeof locks?.request === 'function'
    ? locks.request('rook-state-photo-transaction-v1', { mode: 'exclusive' }, operation)
    : operation();
}

export function deleteLocalState(options = {}) {
  return withStorageTransaction(() => deleteLocalStateLocked(options));
}
async function deleteLocalStateLocked({ storage = globalThis.localStorage, clearPhotos, clearProfiles, reason = 'delete-local-data:user-confirmed' } = {}) {
  // Explicit action only: retain a tiny deletion receipt even after all user
  // content is gone. Partial deletion stays recoverable, never claims success.
  let meta;
  try { meta = parseMeta(storage.getItem(INSTALL_META_KEY)); } catch { meta = null; }
  const intent = { version: 1, generation: (meta?.generation || 0) + 1, everInitialized: true, deletePending: true, explicitDeleteAt: stamp(), lastWriteReason: reason, build, appVersion: version };
  writeMeta(storage, intent);
  await clearPhotos?.();
  await clearIndexedHistory(storage, { required: isIndexedPrimary(storage.getItem(PRIMARY_KEY)) || isIndexedCheckpoint(storage.getItem(RECOVERY_KEY)) });
  for (const key of [PRIMARY_KEY, RECOVERY_KEY, JOURNAL_KEY, FIRST_RUN_ACCOUNT_CLAIM_KEY, STREAK_PRESENTATION_KEY, ...LEGACY_EVIDENCE_KEYS]) storage.removeItem(key);
  await clearProfiles?.(storage);
  writeMeta(storage, { ...intent, everInitialized: false, deletePending: false });
  sessions.delete(storage);
  remember('explicitly-deleted', { explicitDeleteAt: intent.explicitDeleteAt, lastWriteReason: reason });
}

export function storageDiagnostics(storage) {
  let meta = {}, primaryChars = null, recoveryChars = null, primaryFormat = null;
  try {
    storage ??= globalThis.localStorage;
    const stored = parseMeta(storage.getItem(INSTALL_META_KEY)) || {};
    // Whitelist even metadata read from disk: never echo arbitrary injected keys.
    for (const key of ['generation','committedGeneration','schemaVersion']) if (Number.isSafeInteger(stored[key])) meta[key] = stored[key];
    for (const key of ['everInitialized','profileInitialized','writePending','deletePending']) if (typeof stored[key] === 'boolean') meta[key] = stored[key];
    for (const key of ['lastSuccessfulWriteAt','lastSuccessfulReadAt','explicitDeleteAt']) if (typeof stored[key] === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(stored[key])) meta[key] = stored[key];
    if (['ready','empty','parse-error','primary-invalid','history-invalid','history-missing','schema-error','migration-error','primary-missing','recovery-used','explicitly-deleted'].includes(stored.startupOutcome)) meta.startupOutcome = stored.startupOutcome;
    if (['granted','not-granted','unsupported','unavailable','requested'].includes(stored.persistentStorage?.result)) meta.persistentStorage = { result: stored.persistentStorage.result, requested: !!stored.persistentStorage.requestedAt };
    if (stored.storageEstimate) meta.storageEstimate = Object.fromEntries(['usage','quota'].map(key => [key,Number.isFinite(stored.storageEstimate[key])?stored.storageEstimate[key]:null]));
    const primary = storage.getItem(PRIMARY_KEY);
    primaryChars = primary?.length ?? 0;
    if (primary !== null) primaryFormat = isCompactIndexedPrimary(primary) ? 'indexed-compressed' :
      isIndexedPrimary(primary) ? 'indexed' : compactPrimary(primary) ? 'legacy-compressed' : 'legacy';
    recoveryChars = storage.getItem(RECOVERY_KEY)?.length ?? 0;
  } catch { /* A diagnostic view must work even when storage is unavailable. */ }
  return { ...meta, ...lastDiagnostic, appVersion: version, build, primaryChars, recoveryChars, primaryFormat, approximateWebStorageBytes: primaryChars === null ? null : (primaryChars + recoveryChars) * 2 };
}

export async function inspectStorageProtection({ request = false, storage, api = globalThis.navigator?.storage, secure = globalThis.isSecureContext } = {}) {
  const result = { available: !!api, result: 'unsupported', requested: false, estimate: null };
  let meta;
  try { storage ??= globalThis.localStorage; meta = parseMeta(storage.getItem(INSTALL_META_KEY)); } catch { /* Diagnostic only. */ }
  try {
    if (typeof api?.estimate === 'function') {
      const estimate = await api.estimate();
      result.estimate = { usage: Number.isFinite(estimate.usage) ? estimate.usage : null, quota: Number.isFinite(estimate.quota) ? estimate.quota : null };
    }
  } catch { result.estimate = null; }
  try {
    if (secure && typeof api?.persisted === 'function') {
      result.result = (await api.persisted()) ? 'granted' : 'not-granted';
      if (request && result.result !== 'granted' && typeof api.persist === 'function') {
        // Record intent first, so reopen/retry cannot repeatedly request it.
        // Re-read after every await: diagnostics must not overwrite a newer
        // state generation, restore, or explicit-deletion receipt.
        meta = parseMeta(storage.getItem(INSTALL_META_KEY));
        if (meta?.everInitialized && !meta.deletePending && !meta.persistentStorage?.requestedAt) {
          meta = { ...meta, persistentStorage: { result: 'requested', requestedAt: stamp() } };
          writeMeta(storage, meta);
          result.requested = true;
          result.result = (await api.persist()) ? 'granted' : 'not-granted';
        }
      }
    }
  } catch { result.result = 'unavailable'; }
  remember(lastDiagnostic.outcome || 'storage-inspected', { persistentStorage: { result: result.result, requested: result.requested }, storageEstimate: result.estimate });
  try {
    const current = parseMeta(storage.getItem(INSTALL_META_KEY));
    if (current?.everInitialized && !current.deletePending) writeMeta(storage, { ...current, persistentStorage: { ...current.persistentStorage, result: result.result, checkedAt: stamp() }, storageEstimate: result.estimate });
  } catch { /* Never block use for diagnostic metadata. */ }
  return result;
}
