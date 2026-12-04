import { describe, expect, it, vi } from 'vitest';
import { openWorkoutHistoryStore } from './workoutHistoryStore.js';

function openRequest() {
  const request = {};
  const indexedDB = { open: vi.fn(() => request) };
  return { indexedDB, request };
}

describe('workout history storage lifecycle', () => {
  it('distinguishes an unavailable browser database', async () => {
    await expect(openWorkoutHistoryStore({ indexedDB: null }))
      .rejects.toMatchObject({ code: 'history-storage-unavailable' });
  });

  it('closes a connection that arrives after a blocked open was rejected', async () => {
    const { indexedDB, request } = openRequest();
    const result = openWorkoutHistoryStore({ indexedDB });
    expect(indexedDB.open).toHaveBeenCalledWith('rook-workout-history', 1);
    request.onblocked();
    await expect(result).rejects.toMatchObject({ code: 'history-storage-busy' });
    request.result = { close: vi.fn() };
    request.onsuccess();
    expect(request.result.close).toHaveBeenCalledOnce();
  });

  it('creates an immutable key store and releases it on version change', async () => {
    const { indexedDB, request } = openRequest();
    const result = openWorkoutHistoryStore({ indexedDB });
    request.result = { close: vi.fn(), createObjectStore: vi.fn() };
    request.onupgradeneeded();
    expect(request.result.createObjectStore).toHaveBeenCalledWith('workouts', { keyPath: 'key' });
    request.onsuccess();
    await result;
    request.result.onversionchange();
    expect(request.result.close).toHaveBeenCalledOnce();
  });

  it('resolves a save only after strict transaction completion', async () => {
    const { indexedDB, request } = openRequest();
    const pending = openWorkoutHistoryStore({ indexedDB });
    const lookup = {};
    const objectStore = { get: vi.fn(() => lookup), add: vi.fn() };
    const transaction = { objectStore: vi.fn(() => objectStore) };
    request.result = { transaction: vi.fn(() => transaction) };
    request.onsuccess();
    const store = await pending;
    const workout = { id: 'legs', exercises: [{ sets: [{ reps: 8 }] }] };
    const tracked = vi.fn();
    const saved = store.put(new Map([['history-key', workout]])).then(tracked);
    expect(request.result.transaction).toHaveBeenCalledWith('workouts', 'readwrite', { durability: 'strict' });
    workout.exercises[0].sets[0].reps = 12;
    lookup.onsuccess();
    expect(objectStore.add).toHaveBeenCalledWith({
      key: 'history-key', workout: { id: 'legs', exercises: [{ sets: [{ reps: 8 }] }] },
    });
    await Promise.resolve();
    expect(tracked).not.toHaveBeenCalled();
    transaction.oncomplete();
    await saved;
    expect(tracked).toHaveBeenCalledOnce();
  });
});
