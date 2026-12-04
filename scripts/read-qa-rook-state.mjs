import { decodeStoredPrimary } from '../src/localStateStorage.js';

// Reads the persisted snapshot in the current test browser, including rows
// still in the crash-safe journal. No app hooks or authenticated writes.
export async function readQaRookState(page) {
  const snapshot = await page.evaluate(async () => {
    const raw = localStorage.getItem('lift-v2-state');
    const prefix = 'rook-workout-history-v1:';
    if (!raw?.startsWith(prefix)) return { raw };
    const { state, refs, pending } = JSON.parse(raw.slice(prefix.length));
    const records = new Map(pending);
    const missing = refs.filter(([, key]) => !records.has(key));
    if (missing.length) {
      const database = await new Promise((resolve, reject) => {
        const request = indexedDB.open('rook-workout-history');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        const store = database.transaction('workouts', 'readonly').objectStore('workouts');
        await Promise.all(missing.map(([, key]) => new Promise((resolve, reject) => {
          const request = store.get(key);
          request.onsuccess = () => {
            if (request.result) records.set(key, request.result.workout);
            resolve();
          };
          request.onerror = () => reject(request.error);
        })));
      } finally { database.close(); }
    }
    return {
      state: {
        ...state,
        workouts: refs.map(([id, key]) => {
          const record = records.get(key);
          if (record?.id !== id) throw new Error('Missing workout in QA storage snapshot: ' + id);
          return record;
        }),
      },
    };
  });
  return snapshot.state ?? JSON.parse(decodeStoredPrimary(snapshot.raw, null));
}
