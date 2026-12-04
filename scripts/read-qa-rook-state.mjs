import { decodeStoredPrimary } from '../src/localStateStorage.js';
import { expandIndexedPrimary, isIndexedPrimary } from '../src/workoutHistoryPersistence.js';

const INDEXED_PREFIX = 'rook-workout-history-v1:';

// Reads the persisted snapshot in the current test browser, including rows
// still in the crash-safe journal. No app hooks or authenticated writes.
export async function readQaRookState(page) {
  const raw = await page.evaluate(() => localStorage.getItem('lift-v2-state'));
  if (!isIndexedPrimary(raw)) return JSON.parse(decodeStoredPrimary(raw, null));
  const { state, refs, pending } = JSON.parse(expandIndexedPrimary(raw).slice(INDEXED_PREFIX.length));
  const records = new Map(pending);
  const missing = refs.filter(([, key]) => !records.has(key)).map(([, key]) => key);
  if (missing.length) {
    const storedRecords = await page.evaluate(async keys => {
      const database = await new Promise((resolve, reject) => {
        const request = indexedDB.open('rook-workout-history');
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        const store = database.transaction('workouts', 'readonly').objectStore('workouts');
        return await Promise.all(keys.map(key => new Promise((resolve, reject) => {
          const request = store.get(key);
          request.onsuccess = () => resolve([key, request.result?.workout]);
          request.onerror = () => reject(request.error);
        })));
      } finally { database.close(); }
    }, missing);
    for (const [key, record] of storedRecords) records.set(key, record);
  }
  return {
    ...state,
    workouts: refs.map(([id, key]) => {
      const record = records.get(key);
      if (record?.id !== id) throw new Error('Missing workout in QA storage snapshot: ' + id);
      return record;
    }),
  };
}
