const DATABASE = 'rook-workout-history';
const VERSION = 1;
const WORKOUTS = 'workouts';

const storageError = (code, cause) => Object.assign(
  new Error(`ROOK workout storage failed (${code}).`, { cause }),
  { code },
);
const record = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const validId = value => typeof value === 'string' && value.length > 0;
const validWorkout = value => record(value) && validId(value.id) && Array.isArray(value.exercises) &&
  value.exercises.every(exercise => record(exercise) && Array.isArray(exercise.sets) && exercise.sets.every(record));

function openDatabase(factory, databaseName) {
  if (!factory) return Promise.reject(storageError('history-storage-unavailable'));
  return new Promise((resolve, reject) => {
    let request;
    try { request = factory.open(databaseName, VERSION); }
    catch (error) { reject(storageError('history-open-failed', error)); return; }
    let openError;
    request.onupgradeneeded = () => {
      if (openError) { request.transaction.abort(); return; }
      try { request.result.createObjectStore(WORKOUTS, { keyPath: 'key' }); }
      catch (error) { openError = error; request.transaction.abort(); }
    };
    request.onblocked = () => {
      openError = storageError('history-storage-busy');
      reject(openError);
    };
    request.onerror = () => reject(storageError('history-open-failed', openError || request.error));
    request.onsuccess = () => {
      const database = request.result;
      if (openError) { database.close(); return; }
      database.onversionchange = () => database.close();
      resolve(database);
    };
  });
}

function runTransaction(database, mode, operation) {
  return new Promise((resolve, reject) => {
    const transaction = mode === 'readwrite'
      ? database.transaction(WORKOUTS, mode, { durability: 'strict' })
      : database.transaction(WORKOUTS, mode);
    let result, failure;
    const abort = error => {
      failure = error;
      try { transaction.abort(); } catch { /* The browser may already have aborted. */ }
    };
    // Queue follow-up requests inside IDB events so WebKit keeps the transaction active.
    const onResult = (request, callback) => {
      request.onsuccess = () => {
        try { callback(request.result); } catch (error) { abort(error); }
      };
    };
    transaction.onabort = () => reject(failure || transaction.error || storageError('history-transaction-aborted'));
    transaction.oncomplete = () => failure ? reject(failure) : resolve(result);
    try { result = operation(transaction.objectStore(WORKOUTS), onResult); }
    catch (error) { abort(error); }
  });
}

function uniqueKeys(keys) {
  if (!keys || typeof keys === 'string' || typeof keys[Symbol.iterator] !== 'function')
    throw storageError('history-invalid-key');
  const unique = new Set(keys);
  if ([...unique].some(key => !validId(key))) throw storageError('history-invalid-key');
  return unique;
}

function validateRecord(row, key) {
  if (row?.key !== key || !validWorkout(row.workout)) throw storageError('history-invalid-record');
}

/** Immutable history rows. A caller can publish references after put() commits. */
export async function openWorkoutHistoryStore({ indexedDB, databaseName = DATABASE } = {}) {
  const database = await openDatabase(indexedDB === undefined ? globalThis.indexedDB : indexedDB, databaseName);
  return {
    async read(keys) {
      const unique = uniqueKeys(keys);
      if (!unique.size) return new Map();
      return runTransaction(database, 'readonly', (store, onResult) => {
        const found = new Map();
        for (const key of unique) {
          onResult(store.get(key), row => {
            if (row === undefined) return;
            validateRecord(row, key);
            found.set(key, row.workout);
          });
        }
        return found;
      });
    },

    async put(records) {
      if (!(records instanceof Map)) throw storageError('history-invalid-record');
      if (!records.size) return;
      // Take a snapshot before awaiting the transaction's read requests.
      const entries = structuredClone(records);
      for (const [key, workout] of entries) if (!validId(key) || !validWorkout(workout)) {
        throw storageError('history-invalid-record');
      }
      return runTransaction(database, 'readwrite', (store, onResult) => {
        for (const [key, workout] of entries) {
          onResult(store.get(key), current => {
            if (current === undefined) { store.add({ key, workout }); return; }
            validateRecord(current, key);
            if (JSON.stringify(current.workout) !== JSON.stringify(workout)) throw storageError('history-record-conflict');
          });
        }
      });
    },

    async remove(keys) {
      const unique = uniqueKeys(keys);
      if (!unique.size) return;
      return runTransaction(database, 'readwrite', store => {
        for (const key of unique) store.delete(key);
      });
    },

    clear() {
      return runTransaction(database, 'readwrite', store => { store.clear(); });
    },

    close() { database.close(); },
  };
}
