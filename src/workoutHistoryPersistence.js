import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { openWorkoutHistoryStore } from './workoutHistoryStore.js';
import { packStoredText, unpackStoredText } from './storageTextCompression.js';

const PREFIX = 'rook-workout-history-v1:';
const CHECKPOINT_PREFIX = 'rook-workout-checkpoint-v1:';
const COMPACT_MARKER = 'gz:';
const repositories = new WeakMap();
const encoder = new TextEncoder();
const LOCK = 'rook-workout-history-db-v1';
const runLocked = operation => globalThis.navigator?.locks?.request
  ? globalThis.navigator.locks.request(LOCK, operation) : operation();
const hash = text => bytesToHex(sha256(encoder.encode(text)));
const error = code => Object.assign(new Error('Saved workout history is unavailable.'), { code });

export const isIndexedPrimary = value => typeof value === 'string' && value.startsWith(PREFIX);
export const isIndexedCheckpoint = value => typeof value === 'string' && value.startsWith(CHECKPOINT_PREFIX);
export const isCompactIndexedPrimary = value => isIndexedPrimary(value) && value.startsWith(PREFIX + COMPACT_MARKER);
export const indexedHistoryAvailable = storage => Boolean(storage && repositories.has(storage));

function expandedIndexedText(raw, prefix, errorCode) {
  if (typeof raw !== 'string' || !raw.startsWith(prefix + COMPACT_MARKER)) return raw;
  try {
    const packed = JSON.parse(raw.slice(prefix.length + COMPACT_MARKER.length));
    return prefix + unpackStoredText(packed, errorCode);
  } catch { throw error(errorCode); }
}

function compactIndexedText(raw, prefix, errorCode, level) {
  if (typeof raw !== 'string' || !raw.startsWith(prefix)) return raw;
  const expanded = expandedIndexedText(raw, prefix, errorCode);
  const packed = packStoredText(expanded.slice(prefix.length), level);
  if (!packed) return raw;
  const compact = prefix + COMPACT_MARKER + JSON.stringify(packed);
  return compact.length < raw.length ? compact : raw;
}

export const expandIndexedPrimary = raw => expandedIndexedText(raw, PREFIX, 'history-invalid');
export const compactIndexedPrimary = (raw, level = 1) => compactIndexedText(raw, PREFIX, 'history-invalid', level);
export const compactIndexedCheckpoint = (raw, level = 1) => compactIndexedText(raw, CHECKPOINT_PREFIX, 'recovery-invalid', level);

function parsePrimary(raw) {
  try {
    const { state, refs, pending, workoutsIndex } = JSON.parse(expandIndexedPrimary(raw).slice(PREFIX.length));
    if (!state?.profile?.id || Object.hasOwn(state, 'workouts') || !Array.isArray(refs) || !Array.isArray(pending))
      throw error('history-invalid');
    const ids = new Set(), keys = new Map(), writes = new Map();
    for (const [id, key] of refs) {
      if (typeof id !== 'string' || !id || typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key) ||
          ids.has(id) || keys.has(key)) throw error('history-invalid');
      ids.add(id);
      keys.set(key, id);
    }
    for (const [key, record] of pending) {
      if (!keys.has(key) || record?.id !== keys.get(key) || writes.has(key) || hash(JSON.stringify(record)) !== key)
        throw error('history-invalid');
      writes.set(key, record);
    }
    const fieldCount = Object.keys(state).length;
    if (!Number.isInteger(workoutsIndex) || workoutsIndex < 0 || workoutsIndex > fieldCount) throw error('history-invalid');
    return { state, refs, writes, workoutsIndex };
  } catch {
    throw error('history-invalid');
  }
}

function parseCheckpoint(raw) {
  try {
    const expanded = expandedIndexedText(raw, CHECKPOINT_PREFIX, 'recovery-invalid');
    const checkpoint = JSON.parse(expanded.slice(CHECKPOINT_PREFIX.length));
    if (!isIndexedPrimary(checkpoint.primary) || !Number.isSafeInteger(checkpoint.generation) || checkpoint.generation < 0 ||
        !Number.isFinite(Date.parse(checkpoint.createdAt))) throw error('recovery-invalid');
    return checkpoint;
  } catch { throw error('recovery-invalid'); }
}

export function readIndexedCheckpoint(raw) {
  return parseCheckpoint(raw);
}

export const makeIndexedCheckpoint = (primary, generation, createdAt) =>
  CHECKPOINT_PREFIX + JSON.stringify({ primary, generation, createdAt });

function cachedRecord(repo, key, id, pending) {
  const record = repo?.confirmed.get(key)?.record ?? pending.get(key);
  if (record?.id !== id) throw error('history-missing');
  return record;
}

export function readIndexedPrimary(raw, storage) {
  const { state, refs, writes, workoutsIndex } = parsePrimary(raw);
  const repo = repositories.get(storage);
  const fields = Object.entries(state);
  fields.splice(workoutsIndex, 0, ['workouts', refs.map(([id, key]) => cachedRecord(repo, key, id, writes))]);
  return Object.fromEntries(fields);
}

function addRecords(values, repo) {
  const result = new Map();
  for (const record of values) {
    const json = JSON.stringify(record), key = hash(json);
    if (!repo.confirmed.has(key)) result.set(key, { record, json });
  }
  return result;
}

async function commitRecords(repo, records) {
  const unconfirmed = [...records].filter(([key]) => !repo.confirmed.has(key));
  if (!unconfirmed.length) return;
  await repo.store.put(new Map(unconfirmed.map(([key, { record }]) => [key, record])));
  for (const [key, { json }] of unconfirmed)
    repo.confirmed.set(key, { json, record: JSON.parse(json) });
}

export async function stageIndexedWorkouts(storage, workouts, { isCurrent = () => true } = {}) {
  const repo = repositories.get(storage);
  if (repo && workouts?.length) await runLocked(() => isCurrent() && commitRecords(repo, addRecords(workouts, repo)));
}

export function buildIndexedPrimary(storage, state, previousRaw) {
  const repo = repositories.get(storage);
  if (!repo) throw error('history-store-unavailable');

  const previous = isIndexedPrimary(previousRaw) ? parsePrimary(previousRaw) : null;
  const previousKeys = new Map(previous?.refs);
  const refs = [], pending = new Map(), ids = new Set();
  for (const workout of state.workouts || []) {
    if (typeof workout?.id !== 'string' || !workout.id || ids.has(workout.id)) throw error('history-invalid');
    ids.add(workout.id);
    const previousKey = previousKeys.get(workout.id);
    const previousValue = repo.confirmed.get(previousKey);
    const json = JSON.stringify(workout);
    const key = previousValue?.json === json ? previousKey : hash(json);
    refs.push([workout.id, key]);
    if (!repo.confirmed.has(key)) pending.set(key, { record: JSON.parse(json), json });
  }
  const { workouts, ...rest } = state;
  const workoutsIndex = Object.keys(state).indexOf('workouts');
  const raw = PREFIX + JSON.stringify({ state: rest, workoutsIndex: workoutsIndex < 0 ? Object.keys(rest).length : workoutsIndex,
    refs, pending: [...pending].map(([key, value]) => [key, value.record]) });
  return { raw, pending };
}

export function flushIndexedWorkouts(storage, pending, isCurrent) {
  const repo = repositories.get(storage);
  if (!repo || !pending.size) return;
  // The committed primary remains the durable journal until a later write can
  // omit these records. A failed or interrupted IDB write is retried on load.
  repo.tail = repo.tail.then(() => runLocked(() => isCurrent() && commitRecords(repo, pending))).catch(() => {});
}

async function prime(repo, primary) {
  if (!isIndexedPrimary(primary)) return;
  const { refs, writes } = parsePrimary(primary);
  const keys = refs.map(([, key]) => key).filter(key => !repo.confirmed.has(key));
  const found = await repo.store.read(keys);
  for (const [key, record] of found) {
    const json = JSON.stringify(record);
    if (hash(json) === key) repo.confirmed.set(key, { record, json });
  }
  const pending = new Map();
  for (const [id, key] of refs) {
    const record = cachedRecord(repo, key, id, writes);
    if (!repo.confirmed.has(key)) {
      const json = JSON.stringify(record);
      pending.set(key, { record, json });
    }
  }
  return pending;
}

/** Start with the two live roots. Portable profile archives carry their own
 * history, and interrupted cross-store transactions are recovered first. */
export async function prepareIndexedHistory(storage, primary, recovery, { open = openWorkoutHistoryStore, isCurrent } = {}) {
  let repo = repositories.get(storage);
  try {
    if (!repo) {
      repo = { store: await open(), confirmed: new Map(), tail: Promise.resolve() };
      repositories.set(storage, repo);
    }
  } catch { return false; }
  for (const root of [isIndexedCheckpoint(recovery) ? readRecoveryRoot(recovery) : null, primary]) {
    try {
      const pending = await prime(repo, root);
      // Replay the committed journal before startup normalization can
      // replace its reference with a different version of the same workout.
      if (pending?.size) await runLocked(() => isCurrent() && commitRecords(repo, pending));
    } catch { /* The actual root reader verifies complete history or enters recovery. */ }
  }
  return true;
}

function readRecoveryRoot(recovery) {
  try { return parseCheckpoint(recovery).primary; } catch { return null; }
}

export async function clearIndexedHistory(storage, { open = openWorkoutHistoryStore, required = false } = {}) {
  const repo = repositories.get(storage);
  if (!required && !repo && !globalThis.indexedDB && open === openWorkoutHistoryStore) return;
  if (!globalThis.navigator?.locks?.request) await repo?.tail;
  await runLocked(async () => {
    const store = repo?.store ?? await open();
    try { await store.clear(); }
    finally { repositories.delete(storage); store.close(); }
  });
}
