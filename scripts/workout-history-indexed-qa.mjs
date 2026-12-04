import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { preview } from 'vite';
import { webkit, devices } from 'playwright-core';

import { AIService } from '../src/aiService.js';
import { blankState, hydrateStoredState, isoDay, startWorkout, weekday } from '../src/domain.js';
import { applyWorkoutToday, proposeWorkoutToday } from '../src/useWorkoutToday.js';
import { readIndexedCheckpoint } from '../src/workoutHistoryPersistence.js';
import { readRecovery } from '../src/localStateStorage.js';

// Run after npm run build, or set ROOK_HISTORY_QA_URL to a running build.
// The fixtures and storage probes run in isolated WebKit contexts.
const PRIMARY = 'lift-v2-state';
const SPLIT_PREFIX = 'rook-workout-history-v1:';
const DB_NAME = 'rook-workout-history';
const DB_STORE = 'workouts';
const fixedDate = new Date('2026-12-03T12:30:00+01:00');
const notes = [
  'Wednesday - Functional training',
  'BOSU Balance - 2 × 45 s',
  'Y Balance Reach - 2 × 5',
  'Monster Walk - 3 × 8',
  'Pogo Jumps - 3 × 20',
  'Lateral Skater Hops - 3 × 12',
  'Forward Single-Leg Hops - 2 × 6',
  'Single-Leg RDL - 3 × 10 16 kg',
  'Step-down - 3 × 10',
  'Single-Leg Sit-to-Stand - 2 × 8',
  'Single-Leg Glute Bridge - 2 × 12',
  'Hanging Leg Raises - 2 × 10',
].join('\n');

async function makePlanFixture() {
  const NativeDate = globalThis.Date;
  let clock = new NativeDate('2026-11-11T12:30:00');
  globalThis.Date = class FixtureDate extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [clock.getTime()])); }
    static now() { return clock.getTime(); }
  };
  try {
    const blank = blankState();
    const imported = await AIService.importTrainingPlan(blank.profile, notes, { review: true });
    let state = hydrateStoredState({ ...blank, program: imported.program });
    Object.assign(state.profile, { onboardingComplete: true, showExerciseImages: false });
    state.program.trainingBlock.startDate = '2026-11-09';
    state.program.rotationStartDate = '2026-11-09';
    state.program.createdAt = '2026-11-09T12:00:00';
    state.selectedDate = isoDay();
    state.selectedDay = weekday();
    const workout = startWorkout(state, state.program.days[0]);
    workout.id = 'qa-functional-original';
    workout.completedAt = '2026-11-11T12:30:00';
    for (const exercise of workout.exercises) for (const set of exercise.sets) {
      set.completed = true;
      if (!set.reps) set.reps = 5;
    }
    state.workouts = [workout];
    clock = new NativeDate('2026-12-02T12:30:00');
    const proposal = proposeWorkoutToday(state, { workoutId: workout.id, displacedToDate: '2026-12-03' });
    assert.equal(proposal.status, 'ready', proposal.error);
    state = applyWorkoutToday(state, proposal, { persist: () => true });
    clock = new NativeDate('2026-12-03T12:30:00');
    state.selectedDate = isoDay();
    state.selectedDay = weekday();
    return state;
  } finally { globalThis.Date = NativeDate; }
}

const source = await makePlanFixture();

function makeHistory(count) {
  const state = structuredClone(source);
  const recent = state.workouts[0];
  state.workouts = Array.from({ length: count }, (_, index) => {
    const workout = structuredClone(recent);
    const completed = new Date(Date.UTC(2026, 8, 1 - index * 3, 18));
    const date = completed.toISOString().slice(0, 10);
    const id = 'archived-session-' + String(index + 1).padStart(3, '0');
    Object.assign(workout, {
      id,
      name: 'Archived workout ' + (index + 1),
      sessionNote: 'Zapis vadbe ' + (index + 1) + ' · 45°',
      completedAt: completed.toISOString(),
      startedAt: completed.getTime() - 3_600_000,
      updatedAt: completed.getTime(),
      canonicalPlanDate: date,
      workoutDateKey: date,
      originalScheduledDate: date,
      logicalSessionId: workout.programDayId + ':' + date,
      sourcePlanSlotId: workout.programDayId + ':' + date,
      durationSeconds: 3600,
    });
    workout.exercises[0].sets[0].reps = 35 + (index % 10);
    return workout;
  }).reverse();
  return state;
}

function packLegacy(raw) {
  const bytes = Buffer.from(raw);
  return 'rook-gzip-v1:' + JSON.stringify({
    bytes: bytes.length,
    checksum: createHash('sha256').update(bytes).digest('hex'),
    payload: gzipSync(bytes, { level: 1 }).toString('base64'),
  });
}

function stats(workout) {
  return {
    id: workout.id, name: workout.name, note: workout.sessionNote,
    workoutDateKey: workout.workoutDateKey, canonicalPlanDate: workout.canonicalPlanDate,
    sets: workout.exercises.map(exercise => exercise.sets.map(set => ({
      reps: set.reps, weight: set.weight ?? null, completed: set.completed,
    }))),
  };
}

async function readPrimary(page) {
  return page.evaluate(key => localStorage.getItem(key), PRIMARY);
}

function indexedSnapshot(raw) {
  assert(raw?.startsWith(SPLIT_PREFIX), 'Expected an indexed history primary');
  const encoded = raw.slice(SPLIT_PREFIX.length);
  const packed = encoded.startsWith('gz:') ? JSON.parse(encoded.slice(3)) : null;
  const unpacked = packed ? gunzipSync(Buffer.from(packed.payload, 'base64')) : null;
  if (packed) {
    assert.equal(unpacked.length, packed.bytes);
    assert.equal(createHash('sha256').update(unpacked).digest('hex'), packed.checksum);
  }
  const data = JSON.parse(unpacked?.toString('utf8') ?? encoded);
  assert(data.state && Array.isArray(data.refs) && Array.isArray(data.pending));
  assert(!Object.hasOwn(data.state, 'workouts'), 'Completed workouts must be outside the main state');
  return { raw, ...data };
}

async function snapshot(page) {
  return indexedSnapshot(await readPrimary(page));
}

async function dbRows(page) {
  return page.evaluate(({ name, store }) => new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onerror = () => reject(request.error);
    request.onupgradeneeded = () => {
      request.transaction.abort();
      reject(new Error('The history database was not initialized by the application'));
    };
    request.onsuccess = () => {
      const connection = request.result;
      try {
        const transaction = connection.transaction(store, 'readonly');
        const rows = transaction.objectStore(store).getAll();
        rows.onerror = () => reject(rows.error);
        transaction.oncomplete = () => { connection.close(); resolve(rows.result); };
        transaction.onabort = () => { connection.close(); reject(transaction.error); };
      } catch (error) {
        connection.close();
        reject(error);
      }
    };
  }), { name: DB_NAME, store: DB_STORE });
}

function assertSavedHistory(primary, records, workouts) {
  assert.deepEqual(primary.refs.map(([id]) => id), workouts.map(workout => workout.id), 'Preserves order and identities');
  assert.equal(new Set(primary.refs.map(([, key]) => key)).size, workouts.length);
  const byKey = new Map(records.map(row => [row.key, row.workout]));
  for (const [index, [id, key]] of primary.refs.entries()) {
    assert.equal(byKey.get(key)?.id, id, 'Every manifest pointer has a matching committed record');
    assert.deepEqual(stats(byKey.get(key)), stats(workouts[index]), 'Preserves completed set and date values');
  }
}

async function getHistoryWrites(page) {
  return page.evaluate(() => window.__rookQaHistoryInsertions);
}

async function waitForWrites(page, expected) {
  await page.waitForFunction(count => window.__rookQaHistoryInsertions.length >= count, expected);
  assert.equal((await getHistoryWrites(page)).length, expected);
}

async function configure(browser, url, raw, { saturate = false, disabled = false } = {}) {
  const context = await browser.newContext({
    ...devices['iPhone 14'], timezoneId: 'Europe/Ljubljana', serviceWorkers: 'block',
  });
  const origin = new URL(url).origin;
  await context.route(requestUrl => requestUrl.origin !== origin, route => route.abort());
  await context.route('**/api/**', route => route.fulfill({ json: { available: false } }));
  await context.addInitScript(({ primary, database, store, seed, saturate, disabled }) => {
    window.__rookQaHistoryInsertions = [];
    const historyAdd = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function(record, ...args) {
      if (this.name === store) window.__rookQaHistoryInsertions.push({ key: record.key, id: record.workout?.id });
      return historyAdd.call(this, record, ...args);
    };
    const open = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function(name, ...args) {
      if (name === database && (disabled || sessionStorage.getItem('rook-qa-history-blocked')))
        throw new DOMException('QA blocked history database', 'SecurityError');
      return open.call(this, name, ...args);
    };
    const databaseTransaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function(stores, mode, ...args) {
      if (this.name === database && mode === 'readwrite' && sessionStorage.getItem('rook-qa-history-write-blocked'))
        throw new DOMException('QA blocked a history commit', 'QuotaExceededError');
      return databaseTransaction.call(this, stores, mode, ...args);
    };
    if (localStorage.getItem(primary)) return;
    localStorage.setItem(primary, seed);
    if (!saturate) return;
    let low = 0, high = 6 * 1024 * 1024, rejects = 0;
    while (high - low > 512) {
      const probe = Math.floor((high + low) / 2);
      try {
        localStorage.setItem('rook-qa-quota-padding', 'x'.repeat(probe));
        low = probe;
      } catch (error) {
        if (error.name !== 'QuotaExceededError') throw error;
        high = probe;
        rejects++;
      }
    }
    const pad = Math.max(0, low - 8192);
    localStorage.setItem('rook-qa-quota-padding', 'x'.repeat(pad));
    window.__rookQaQuotaProbe = { pad, rejects };
  }, { primary: PRIMARY, database: DB_NAME, store: DB_STORE, seed: raw, saturate, disabled });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => {
    // WebKit can report our deliberate third-party request block as a
    // page error when a production build tries anonymous account setup.
    if (/identitytoolkit\.googleapis\.com\/v1\/accounts:signUp\?\S+ due to access control checks\.?$/.test(error.message)) return;
    errors.push(error.message);
  });
  page.setDefaultTimeout(15000);
  await page.clock.setFixedTime(fixedDate);
  await page.goto(url);
  return { context, page, errors };
}

async function migrated(page) {
  await page.waitForFunction(({ primary, prefix }) => localStorage.getItem(primary)?.startsWith(prefix),
    { primary: PRIMARY, prefix: SPLIT_PREFIX }, { timeout: 30000 });
  await page.locator('.today-screen').waitFor();
  return snapshot(page);
}

async function testFullJourney(browser, url) {
  const workoutCount = Math.floor(3.75 * 1024 * 1024 / JSON.stringify(source.workouts[0]).length);
  const fixture = makeHistory(workoutCount);
  const oldRaw = JSON.stringify(fixture).replace(/[\u0080-\uFFFF]/g,
    char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
  assert(oldRaw.length > 3 * 1024 * 1024);
  const { context, page, errors } = await configure(browser, url, oldRaw, { saturate: true });
  try {
    assert((await page.evaluate(() => window.__rookQaQuotaProbe))?.rejects > 0, 'Actual WebKit quota hit; page errors '+errors.join('; '));
    const before = await migrated(page);
    assert(before.raw.length < oldRaw.length / 8, 'The main record shrinks after migration');
    await waitForWrites(page, fixture.workouts.length);
    const records = await dbRows(page);
    assert.equal(records.length, fixture.workouts.length);
    assertSavedHistory(before, records, fixture.workouts);

    await context.setOffline(true);
    await page.getByRole('button', { name: 'START WORKOUT', exact: true }).click();
    await page.locator('.workout-screen').waitFor();
    const started = await snapshot(page);
    assert.equal(started.state.activeWorkout.exercises.length, 11);
    assert.equal(started.state.activeWorkout.originalScheduledDate, '2026-12-02');
    assert.equal(started.state.activeWorkout.canonicalPlanDate, '2026-12-03');
    assert.deepEqual(started.refs, before.refs);
    assert.equal((await getHistoryWrites(page)).length, fixture.workouts.length);
    await page.getByRole('button', { name: 'Log set 1', exact: true }).click();
    await page.getByRole('button', { name: 'Undo logged set 1', exact: true }).waitFor();
    const logged = await snapshot(page);
    assert.deepEqual(logged.refs, before.refs);
    assert.equal(logged.state.activeWorkout.exercises[0].sets[0].completed, true);
    assert(logged.raw.length < oldRaw.length / 8);
    assert.equal((await getHistoryWrites(page)).length, fixture.workouts.length, 'Logging a set does not write historical rows');
    assert.deepEqual(await dbRows(page), records);

    await context.setOffline(false);
    await page.reload();
    await page.getByRole('button', { name: 'RESUME WORKOUT', exact: true }).click();
    await page.getByRole('button', { name: 'Undo logged set 1', exact: true }).waitFor();
    assert.equal((await getHistoryWrites(page)).length, 0, 'Reload does not remigrate existing history');
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Finish', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'FINISH ANYWAY', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.workout-screen'));
    const finished = await snapshot(page);
    assert(!finished.state.activeWorkout);
    assert.equal(finished.refs.length, fixture.workouts.length + 1);
    assert.deepEqual(finished.refs.filter(([id]) => before.refs.some(([old]) => old === id)), before.refs);
    assert(finished.raw.length < oldRaw.length / 8);
    await waitForWrites(page, 1);
    const committed = await dbRows(page);
    assert.equal(committed.length, fixture.workouts.length + 1);
    const oldKeys = new Set(records.map(record => record.key));
    assert.deepEqual(committed.filter(record => oldKeys.has(record.key)), records);
    const added = committed.find(record => !oldKeys.has(record.key));
    assert.equal(added.workout.exercises[0].sets[0].completed, true);
    const insertion = (await getHistoryWrites(page))[0];
    assert.deepEqual(insertion, { key: added.key, id: added.workout.id });
    await context.setOffline(false);
    await page.reload();
    const reloaded = await migrated(page);
    assert.deepEqual(reloaded.refs, finished.refs);
    assert.deepEqual(await dbRows(page), committed);
    const beforeBlocked = await readPrimary(page);
    await page.evaluate(() => sessionStorage.setItem('rook-qa-history-blocked', 'true'));
    await page.reload();
    await page.locator('.startup-recovery:not(.startup-loading)[role="alert"]').waitFor();
    assert.equal(await readPrimary(page), beforeBlocked, 'Unavailable indexed history must never replace local data');
    await page.evaluate(() => sessionStorage.removeItem('rook-qa-history-blocked'));
    await page.getByRole('button', { name: 'TRY AGAIN', exact: true }).click();
    const recovered = await migrated(page);
    assert.deepEqual(recovered.refs, reloaded.refs);
    assert.deepEqual(await dbRows(page), committed);
    assert.deepEqual(errors, []);
    console.log('PASS WebKit legacy migration of ' + fixture.workouts.length + ' large workouts, actual local quota, offline moved workout, single DB insert, restart, blocked DB and retry');
  } finally { await context.close(); }
}

async function testCompactUpgrade(browser, url) {
  const fixture = makeHistory(35);
  const { context, page, errors } = await configure(browser, url, packLegacy(JSON.stringify(fixture)));
  try {
    const loaded = await migrated(page);
    await waitForWrites(page, fixture.workouts.length);
    assertSavedHistory(loaded, await dbRows(page), fixture.workouts);
    assert.deepEqual(errors, []);
    console.log('PASS WebKit upgrade from gzip local state');
  } finally { await context.close(); }
}

async function testUnavailableBeforeMigration(browser, url) {
  const fixture = makeHistory(8);
  const start = packLegacy(JSON.stringify(fixture));
  const { context, page, errors } = await configure(browser, url, start, { disabled: true });
  try {
    await page.locator('.today-screen').waitFor();
    const loaded = await readPrimary(page);
    assert(!loaded.startsWith(SPLIT_PREFIX), 'Legacy snapshot stays authoritative if migration is unavailable');
    await page.getByRole('button', { name: 'START WORKOUT', exact: true }).click();
    await page.locator('.workout-screen').waitFor();
    assert(!(await readPrimary(page)).startsWith(SPLIT_PREFIX));
    assert.deepEqual(errors, []);
    console.log('PASS WebKit without IndexedDB: legacy compressed storage still logs');
  } finally { await context.close(); }
}

async function testInterruptedCommit(browser, url) {
  const fixture = makeHistory(8);
  const { context, page, errors } = await configure(browser, url, packLegacy(JSON.stringify(fixture)));
  try {
    await migrated(page);
    await waitForWrites(page, fixture.workouts.length);
    await page.getByRole('button', { name: 'START WORKOUT', exact: true }).click();
    await page.getByRole('button', { name: 'Log set 1', exact: true }).click();
    await page.getByRole('button', { name: 'Undo logged set 1', exact: true }).waitFor();
    await page.evaluate(() => sessionStorage.setItem('rook-qa-history-write-blocked', 'true'));
    await page.getByRole('button', { name: 'Finish', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'FINISH ANYWAY', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.workout-screen'));
    const pending = await snapshot(page);
    assert.equal(pending.pending.length, 1);
    const [key, workout] = pending.pending[0];
    assert.equal(workout.exercises[0].sets[0].completed, true);
    assert(!(await dbRows(page)).some(record => record.key === key));
    await page.evaluate(() => sessionStorage.removeItem('rook-qa-history-write-blocked'));
    await page.reload();
    const loaded = await migrated(page);
    await page.waitForFunction(() => window.__rookQaHistoryInsertions.length >= 1);
    assert.deepEqual(loaded.refs.map(([id]) => id), pending.refs.map(([id]) => id));
    const latestKey = loaded.refs.find(([id]) => id === workout.id)?.[1];
    let records, newest;
    for (let attempt = 0; attempt < 20; attempt++) {
      records = await dbRows(page);
      newest = records.find(record => record.key === latestKey);
      if (newest) break;
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    assert.deepEqual(records.find(record => record.key === key)?.workout, workout);
    assert.deepEqual(stats(newest.workout), stats(workout));
    assert.equal(new Set(records.map(record => record.workout.id)).size, fixture.workouts.length + 1);
    // Hydration can normalize a field and generate a new immutable version
    // of the same workout. No previously completed workout may be rewritten.
    assert.deepEqual([...new Set((await getHistoryWrites(page)).map(row => row.id))], [workout.id]);
    assert.deepEqual(errors, []);
    console.log('PASS WebKit completed workout survives interrupted IndexedDB write and commits on restart');
  } finally { await context.close(); }
}


const PRESSURE_PADDING = 'rook-qa-extra-origin-data';
const RECOVERY = 'rook-recovery-v1';

function largeCoachHistory() {
  const replay = 'Add a controlled warm-up and rest between your work sets. '.repeat(16);
  return Array.from({ length: 560 }, (_, index) => {
    const details = Array.from({ length: 19 }, (_, part) =>
      createHash('sha256').update('coach QA ' + index + ':' + part).digest('hex')).join(' ');
    return { id: 'coach-qa-' + index, conversationId: 'coach-qa', user: 'Review my gym session.',
      createdAt: fixedDate.getTime() - (index + 1) * 60_000, reply: { text: replay + details } };
  });
}

async function fillStorageAfterMigration(page, headroom) {
  return page.evaluate(({ key, headroom }) => {
    let available = 0, rejected = 6 * 1024 * 1024;
    let quotaExceptions = 0;
    while (rejected - available > 1) {
      const probe = Math.floor((rejected + available) / 2);
      try {
        localStorage.setItem(key, 'x'.repeat(probe));
        available = probe;
      } catch (error) {
        if (error.name !== 'QuotaExceededError') throw error;
        rejected = probe;
        quotaExceptions++;
      }
    }
    const padding = available - headroom;
    localStorage.setItem(key, 'x'.repeat(padding));
    window.__rookQaPressureWriteErrors = [];
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      try { return setItem.call(this, key, value); }
      catch (error) {
        if (error.name === 'QuotaExceededError' && this === localStorage) window.__rookQaPressureWriteErrors.push(key);
        throw error;
      }
    };
    return { padding, quotaExceptions };
  }, { key: PRESSURE_PADDING, headroom });
}

function legacyRecovery(state) {
  const packed = JSON.parse(packLegacy(JSON.stringify(state)).slice('rook-gzip-v1:'.length));
  return JSON.stringify({ version: 1, schemaVersion: state.schemaVersion, generation: 0,
    createdAt: fixedDate.toISOString(), encoding: 'gzip-base64', ...packed });
}

async function testQuotaAfterMigration(browser, url, headroom, { large = false } = {}) {
  const fixture = makeHistory(8);
  if (large) fixture.conversations = largeCoachHistory();
  const { context, page, errors } = await configure(browser, url, packLegacy(JSON.stringify(fixture)));
  try {
    const before = await migrated(page);
    if (large) {
      assert(JSON.stringify(before.state).length > 1024 * 1024, 'Large current state stays outside completed workout history');
      assert.deepEqual(before.state.conversations, fixture.conversations);
    }
    const previousRows = await dbRows(page);
    assertSavedHistory(before, previousRows, fixture.workouts);
    const olderRecovery = large ? legacyRecovery({ ...fixture, conversations: fixture.conversations.slice(0, 220) }) : null;
    if (olderRecovery) await page.evaluate(({ key, raw }) => localStorage.setItem(key, raw), { key: RECOVERY, raw: olderRecovery });

    // Fill the now-migrated origin, so the space reclaimed by moving legacy
    // history into IndexedDB cannot make this case pass on its own.
    const { padding, quotaExceptions } = await fillStorageAfterMigration(page, headroom);
    assert(quotaExceptions > 0 && padding > 0, 'Actual WebKit quota reached');
    const beforeClick = await readPrimary(page);
    assert(beforeClick.startsWith(SPLIT_PREFIX));
    // Exercise the checkpoint write as well as the next workout state write.
    await page.clock.setFixedTime(new Date(fixedDate.getTime() + 61_000));
    await context.setOffline(true);
    await page.getByRole('button', { name: 'START WORKOUT', exact: true }).click();
    const screen = page.locator('.workout-screen');
    const quotaMessage = page.getByText('ROOK is out of local storage space.', { exact: false });
    await screen.or(quotaMessage).waitFor();
    const failedWrites = await page.evaluate(() => window.__rookQaPressureWriteErrors);
    assert(await screen.isVisible(), 'The indexed workout starts with ' + headroom + ' bytes of origin headroom: ' + failedWrites.join(', '));
    const started = await snapshot(page);
    const savedRecovery = await page.evaluate(key => localStorage.getItem(key), RECOVERY);
    if (olderRecovery) {
      assert(failedWrites.includes(RECOVERY), 'The current checkpoint cannot fit even after compaction');
      assert.equal(savedRecovery, olderRecovery, 'Preserves the verified older recovery snapshot');
      const verified = readRecovery({ getItem: () => savedRecovery }, hydrateStoredState);
      assert.deepEqual(verified.state.workouts.map(workout => workout.id), before.refs.map(([id]) => id));
      assert.deepEqual(started.state.conversations, fixture.conversations);
    } else {
      const checkpoint = readIndexedCheckpoint(savedRecovery);
      assert.deepEqual(indexedSnapshot(checkpoint.primary).refs.map(([id]) => id), before.refs.map(([id]) => id));
    }
    assert.equal(started.state.activeWorkout.originalScheduledDate, '2026-12-02');
    assert.equal(started.state.activeWorkout.canonicalPlanDate, '2026-12-03');
    assert.deepEqual(started.refs, before.refs);
    assert.deepEqual(await dbRows(page), previousRows);

    await page.getByRole('button', { name: 'Log set 1', exact: true }).click();
    await page.getByRole('button', { name: 'Undo logged set 1', exact: true }).waitFor();
    const logged = await snapshot(page);
    assert.equal(logged.state.activeWorkout.exercises[0].sets[0].completed, true);
    assert.deepEqual(logged.refs, before.refs);

    await context.setOffline(false);
    await page.reload();
    await page.getByRole('button', { name: 'RESUME WORKOUT', exact: true }).click();
    await page.getByRole('button', { name: 'Undo logged set 1', exact: true }).waitFor();
    assert.deepEqual((await snapshot(page)).refs, before.refs);
    assert.deepEqual(await dbRows(page), previousRows);
    assert.equal(await page.evaluate(key => localStorage.getItem(key).length, PRESSURE_PADDING), padding,
      'Quota recovery must not delete unrelated origin data');

    await context.setOffline(true);
    await page.getByRole('button', { name: 'Finish', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'FINISH ANYWAY', exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.workout-screen'));
    const finished = await snapshot(page);
    assert(!finished.state.activeWorkout);
    if (large) assert.deepEqual(finished.state.conversations, fixture.conversations);
    assert.equal(finished.refs.length, previousRows.length + 1);
    assert.deepEqual(finished.refs.filter(([id]) => before.refs.some(([old]) => old === id)), before.refs);
    await waitForWrites(page, 1);
    const committed = await dbRows(page);
    const knownRows = new Set(previousRows.map(record => record.key));
    assert.deepEqual(committed.filter(record => knownRows.has(record.key)), previousRows);
    const added = committed.find(record => !knownRows.has(record.key));
    assert.equal(added.workout.exercises[0].sets[0].completed, true);
    assert.deepEqual(errors, []);
    console.log('PASS WebKit ' + (large ? 'large state, ' : '') + 'quota after migration with ' + headroom + ' bytes of headroom: offline start/set/finish, resume, prior history and unrelated data preserved');
  } finally { await context.close(); }
}

const suppliedUrl = process.env.ROOK_HISTORY_QA_URL;
const server = suppliedUrl ? null : await preview({
  build: { outDir: process.env.ROOK_HISTORY_QA_DIST || 'dist' },
  preview: { host: '127.0.0.1', port: 0 },
});
const url = suppliedUrl || 'http://127.0.0.1:' + server.httpServer.address().port;
const browser = await webkit.launch();
try {
  const mode = process.env.ROOK_HISTORY_QA_MODE || 'all';
  if (mode === 'all' || mode === 'journey') await testFullJourney(browser, url);
  if (mode === 'all' || mode === 'gzip') await testCompactUpgrade(browser, url);
  if (mode === 'all' || mode === 'unavailable') await testUnavailableBeforeMigration(browser, url);
  if (mode === 'all' || mode === 'interrupted') await testInterruptedCommit(browser, url);
  if (mode === 'all' || mode === 'pressure') {
    for (const headroom of [2048, 0]) await testQuotaAfterMigration(browser, url, headroom);
    await testQuotaAfterMigration(browser, url, 2048, { large: true });
  }
} finally {
  await browser.close();
  if (server) await new Promise(resolve => server.httpServer.close(resolve));
}
