import { describe, expect, it, vi } from 'vitest';
import { dataReliabilityFixture } from './dataReliability.fixture.js';
import { hydrateStoredState, readStartupState, saveState, serializeState } from './domain.js';
import {
  INSTALL_META_KEY, PRIMARY_KEY, RECOVERY_KEY, checkpointCurrentLocalState, decodeStoredPrimary,
  deleteLocalState, initializeWorkoutHistory, isLocalSyncSnapshotCurrent, portableStoredPrimary,
  readLocalSyncSnapshot, readRecovery, restoreLocalCheckpoint, storageDiagnostics,
} from './localStateStorage.js';
import { expandIndexedPrimary, isCompactIndexedPrimary, isIndexedCheckpoint, isIndexedPrimary, makeIndexedCheckpoint } from './workoutHistoryPersistence.js';

function localStorageCopy(entries) {
  const values = new Map(entries);
  return {
    values,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: key => values.delete(key),
  };
}

function fixture() {
  const state = dataReliabilityFixture();
  const raw = serializeState(state);
  const storage = localStorageCopy([[PRIMARY_KEY, raw]]);
  const rows = new Map();
  const database = {
    read: vi.fn(async keys => new Map(keys.filter(key => rows.has(key)).map(key => [key, structuredClone(rows.get(key))]))),
    put: vi.fn(async records => { for (const [key, row] of records) rows.set(key, structuredClone(row)); }),
    clear: vi.fn(async () => rows.clear()),
    close: vi.fn(),
  };
  const open = async () => database;
  const initialize = (target = storage) => initializeWorkoutHistory(target, hydrateStoredState, {open});
  const archive = (target = storage) => JSON.parse(expandIndexedPrimary(target.getItem(PRIMARY_KEY)).slice('rook-workout-history-v1:'.length));
  return {state, raw, storage, rows, database, initialize, archive};
}

describe('indexed workout history', () => {
  it('migrates ordered historical rows, preserves the active workout and retains a portable state', async () => {
    const {state, database, storage, raw, archive, initialize} = fixture();
    await initialize();
    expect(isIndexedPrimary(storage.getItem(PRIMARY_KEY))).toBe(true);
    expect(archive().state.workouts).toBeUndefined();
    expect(archive().state.activeWorkout.id).toBe(state.activeWorkout.id);
    expect(archive().refs.map(([id]) => id)).toEqual(state.workouts.map(workout => workout.id));
    expect(archive().pending).toEqual([]);
    expect(decodeStoredPrimary(storage.getItem(PRIMARY_KEY), storage)).toBe(raw);
    expect(decodeStoredPrimary(portableStoredPrimary(storage.getItem(PRIMARY_KEY), storage), storage)).toBe(raw);

    readStartupState(storage);
    const changed = structuredClone(state);
    changed.activeWorkout.exercises[0].sets[0].reps = 7;
    expect(saveState(changed, {storage})).toBe(true);
    expect(database.put).toHaveBeenCalledTimes(1);
    expect(isIndexedCheckpoint(storage.getItem(RECOVERY_KEY))).toBe(true);
    expect(readRecovery(storage, hydrateStoredState).state.activeWorkout.id).toBe(state.activeWorkout.id);
    expect(readStartupState(storage).state).toEqual(hydrateStoredState(changed));
  });

  it('retains a completed workout across an interrupted database transaction and replay', async () => {
    const {state, database, rows, storage, archive, initialize} = fixture();
    await initialize();
    readStartupState(storage);
    database.put.mockRejectedValueOnce(new Error('interrupted'));
    const added = {...structuredClone(state.workouts[0]), id:'new-completion'};
    added.exercises[0].sets[0].reps = 23;
    const saved = {...state, workouts:[...state.workouts, added], activeWorkout:null};
    expect(saveState(saved, {storage})).toBe(true);
    expect(archive().pending).toHaveLength(1);
    await vi.waitFor(() => expect(database.put).toHaveBeenCalledTimes(2));
    expect(rows.size).toBe(state.workouts.length);

    const reopened = localStorageCopy(storage.values);
    await initialize(reopened);
    const reopenedWorkout = readStartupState(reopened).state.workouts.at(-1);
    expect(reopenedWorkout.id).toBe(added.id);
    expect(reopenedWorkout.exercises[0].sets[0].reps).toBe(23);
    expect(rows.size).toBe(state.workouts.length + 1);
    expect(saveState(saved, {storage:reopened})).toBe(true);
    expect(archive(reopened).pending).toEqual([]);
    const snapshot = readLocalSyncSnapshot(reopened, hydrateStoredState);
    expect(snapshot.raw).toBe(serializeState(saved));
    expect(isLocalSyncSnapshotCurrent(snapshot, reopened)).toBe(true);
  });

  it('rejects altered pending data and offers the previously verified checkpoint', async () => {
    const {state, database, storage, archive, initialize} = fixture();
    await initialize();
    readStartupState(storage);
    database.put.mockRejectedValueOnce(new Error('interrupted'));
    expect(saveState({ ...state, workouts:[...state.workouts, {...state.workouts[0], id:'added'}] }, {storage})).toBe(true);
    await vi.waitFor(() => expect(database.put).toHaveBeenCalledTimes(2));
    const broken = archive();
    broken.pending[0][1].exercises[0].sets[0].reps = 99;
    storage.setItem(PRIMARY_KEY,'rook-workout-history-v1:'+JSON.stringify(broken));
    const reopened = localStorageCopy(storage.values);
    await initialize(reopened);
    expect(readStartupState(reopened)).toMatchObject({status:'error', code:'history-invalid', recovery:{generation:0}});
    restoreLocalCheckpoint(reopened, hydrateStoredState);
    expect(readStartupState(reopened).state.workouts).toHaveLength(state.workouts.length);
  });

  it('keeps the original source if database staging fails and validates stale migration input', async () => {
    const failed = fixture();
    failed.database.put.mockRejectedValueOnce(new Error('unavailable'));
    await expect(failed.initialize()).rejects.toThrow('unavailable');
    expect(failed.storage.getItem(PRIMARY_KEY)).toBe(failed.raw);
    expect(readStartupState(failed.storage).status).toBe('ready');

    const stale = fixture();
    stale.database.put.mockImplementationOnce(async () => stale.storage.setItem(PRIMARY_KEY, stale.raw+' '));
    await stale.initialize();
    expect(stale.storage.getItem(PRIMARY_KEY)).toBe(stale.raw+' ');
  });

  it('never overwrites the newer primary from another open tab', async () => {
    const {state, storage, initialize} = fixture();
    await initialize();
    const otherTab = { ...storage };
    await initialize(otherTab);
    const first = readStartupState(storage), second = readStartupState(otherTab);
    const workout = { ...state.workouts[0], id:'finished-in-other-tab' };
    const current = { ...first.state, workouts:[...first.state.workouts, workout] };
    expect(saveState(current, {storage})).toBe(true);
    const committed = storage.getItem(PRIMARY_KEY);
    second.state.profile.name = 'stale edit';
    expect(saveState(second.state, {storage:otherTab})).toBe(false);
    expect(storage.getItem(PRIMARY_KEY)).toBe(committed);
    expect(readStartupState(storage).state.workouts.at(-1).id).toBe(workout.id);
  });

  it('fits a compact checkpoint when the existing large indexed primary fills local storage', async () => {
    const {state, storage, initialize} = fixture();
    // Representative large imported plan text that remains outside the workout archive.
    state.program.importMetadata = {sourceNotes:'Day A: Train with 2 reps in reserve. '.repeat(33000)};
    storage.setItem(PRIMARY_KEY, serializeState(state));
    await initialize();
    const uncompressed = expandIndexedPrimary(storage.getItem(PRIMARY_KEY));
    expect(uncompressed.length).toBeGreaterThan(1_200_000);
    storage.setItem(PRIMARY_KEY, uncompressed);
    readStartupState(storage);
    const capacity = uncompressed.length + 10_000;
    const setItem = storage.setItem;
    const quotaWrite = (key, value) => {
      const remaining = capacity - [...storage.values].reduce((sum, [name, existing]) => sum + (name === key ? 0 : existing.length), 0);
      if (value.length > remaining) throw new DOMException('Full', 'QuotaExceededError');
      setItem(key, value);
    };
    expect(() => quotaWrite(RECOVERY_KEY, makeIndexedCheckpoint(uncompressed, 0, new Date().toISOString()))).toThrow('Full');
    storage.setItem = quotaWrite;
    const changed = structuredClone(state);
    changed.activeWorkout.exercises[0].sets[0].reps = 11;
    expect(saveState(changed, {storage})).toBe(true);
    expect(isCompactIndexedPrimary(storage.getItem(PRIMARY_KEY))).toBe(true);
    expect(storageDiagnostics(storage).primaryFormat).toBe('indexed-compressed');
    expect(storage.getItem(RECOVERY_KEY)).toMatch(/^rook-workout-checkpoint-v1:gz:/);
    expect(readRecovery(storage, hydrateStoredState).raw).toBe(serializeState(state));
    const reopened = localStorageCopy(storage.values);
    await initialize(reopened);
    expect(readStartupState(reopened).state).toEqual(hydrateStoredState(changed));
  });

  it.each([true, false])('only delays a full checkpoint with verified recovery present (%s)', async (hasRecovery) => {
    const {state, storage, rows, initialize} = fixture();
    await initialize();
    if (hasRecovery) checkpointCurrentLocalState(storage, hydrateStoredState);
    else readStartupState(storage);
    const prior = storage.getItem(PRIMARY_KEY), recovery = storage.getItem(RECOVERY_KEY);
    const setItem = storage.setItem;
    storage.setItem = (key, value) => {
      if (key === RECOVERY_KEY) throw new DOMException('Full', 'QuotaExceededError');
      setItem(key, value);
    };
    const changed = structuredClone(state);
    changed.activeWorkout.exercises[0].sets[0].reps = 12;
    expect(saveState(changed, {storage})).toBe(hasRecovery);
    expect(storage.getItem(RECOVERY_KEY)).toBe(recovery);
    expect(decodeStoredPrimary(storage.getItem(PRIMARY_KEY), storage)).toBe(hasRecovery ? serializeState(changed) : decodeStoredPrimary(prior, storage));
    expect(rows.size).toBe(state.workouts.length);
    expect(() => checkpointCurrentLocalState(storage, hydrateStoredState)).toThrow('Full');
  });

  it('keeps an indexed cloud checkpoint readable and deletes the database before discarding the local receipt', async () => {
    const {state, rows, storage, database, initialize} = fixture();
    await initialize();
    const result = checkpointCurrentLocalState(storage, hydrateStoredState);
    expect(result.profileId).toBe(state.profile.id);
    expect(readRecovery(storage, hydrateStoredState).state.workouts).toHaveLength(state.workouts.length);
    database.clear.mockRejectedValueOnce(new Error('interrupted'));
    await expect(deleteLocalState({storage})).rejects.toThrow('interrupted');
    expect(JSON.parse(storage.getItem(INSTALL_META_KEY)).deletePending).toBe(true);
    expect(storage.getItem(PRIMARY_KEY)).toBeTruthy();
    expect(rows.size).toBe(state.workouts.length);
    await initialize();
    await deleteLocalState({storage});
    expect(rows.size).toBe(0);
    expect(storage.getItem(PRIMARY_KEY)).toBeNull();
    expect(storage.getItem(RECOVERY_KEY)).toBeNull();
  });
});
