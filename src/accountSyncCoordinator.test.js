import { describe, expect, it, vi } from 'vitest';
import { syncEntities } from './accountSyncModel.js';
import { readAccountSyncLedger, recordAccountSyncDeleteIntent } from './accountSyncOutbox.js';
import { syncAccountOnce } from './accountSyncCoordinator.js';
import { PLAN_HISTORY_RECENT_LIMIT } from './planHistory.js';
import { TRAINING_BLOCK_ARCHIVE_LIMIT } from './trainingBlocks.js';

class MemoryStorage {
  values = new Map();
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) { this.values.set(key, String(value)); }
  removeItem(key) { this.values.delete(key); }
}
const workout = (id, reps = 8) => ({ id, exercises: [{ id: `exercise-${id}`, sets: [{ id: `set-${id}`, reps, completed: true }] }] });
const state = (profileId = 'profile-a', workouts = [workout('w1')]) => ({ schemaVersion: 3, profile: { id: profileId, onboardingComplete: true }, program: { days: [] }, workouts });
const wrap = (local, generation = 1) => ({ status: 'ready', state: local, generation });
function fakeCloud(profileId = null, entities = new Map()) {
  let anchor = profileId;
  const records = new Map(entities);
  const calls = { read: 0, establish: 0, write: 0 };
  return {
    calls, records,
    async read() { calls.read++; return { profileId: anchor, accountSchemaVersion: anchor ? 1 : null, entities: new Map(records) }; },
    async establish(uid, id) { calls.establish++; if (anchor && anchor !== id) throw Object.assign(new Error('conflict'), { code: 'lineage-conflict' }); anchor = id; },
    async write(uid, id, proposal, mutationId) {
      calls.write++;
      if (anchor !== id) throw Object.assign(new Error('conflict'), { code: 'lineage-conflict' });
      const old = records.get(proposal.key);
      if (old?.lastMutationId === mutationId) return old;
      if ((old?.revision || 0) !== proposal.baseRevision) throw Object.assign(new Error('conflict'), { code: 'revision-conflict' });
      const record = { syncSchemaVersion: 1, profileId: id, domain: proposal.entity?.domain || proposal.key.split(':')[0], entityId: proposal.entity?.entityId || JSON.parse(proposal.key.split(':').slice(1).join(':')), ordinal: proposal.entity?.ordinal ?? old?.ordinal ?? null, revision: (old?.revision || 0) + 1, lastMutationId: mutationId, deleted: proposal.operation === 'delete', digest: proposal.entity?.digest || null, value: proposal.entity?.value || null };
      records.set(proposal.key, record);
      return record;
    },
  };
}
const cloudRecords = local => new Map([...syncEntities(local)].map(([key, entity]) => [key, { ...entity, profileId: local.profile.id, revision: 1, syncSchemaVersion: 1, lastMutationId: 'existing', deleted: false }]));
const run = (storage, local, cloud, options = {}) => syncAccountOnce({ storage, local: wrap(local, options.generation || 1), accountUid: options.accountUid === undefined ? 'auth-a' : options.accountUid, newlyCreatedAnonymous: options.newlyCreatedAnonymous ?? true, cloud, checkpoint: options.checkpoint || vi.fn(), commitRemote: options.commitRemote || vi.fn(async () => true), isCurrent: options.isCurrent || (() => true), isAccountCurrent: options.isAccountCurrent || (() => true) });

describe('local-first account sync passes', () => {
  it('does not create an old sidecar when the selected local-first profile has no ledger yet', async () => {
    const storage = new MemoryStorage();
    expect(await run(storage, state(), fakeCloud(), { isCurrent: () => false })).toMatchObject({ state: 'retry', category: 'local-changed' });
    expect([...storage.values]).toEqual([]);
  });
  it('does not acknowledge a delayed upload into a newly selected profile', async () => {
    const storage = new MemoryStorage(), local = state(), cloud = fakeCloud();
    let current = true, switchedLedger;
    const write = cloud.write;
    cloud.write = async (...args) => {
      const result = await write(...args);
      current = false;
      // Model a completed namespace switch while the old server request returns.
      storage.setItem('rook-account-sync-ledger-v1', JSON.stringify({ version: 1, profileId: 'profile-b', accountUid: 'auth-b' }));
      switchedLedger = [...storage.values];
      return result;
    };
    expect(await run(storage, local, cloud, { isCurrent: () => current })).toMatchObject({ state: 'retry', category: 'local-changed' });
    expect([...storage.values]).toEqual(switchedLedger);
  });
  it('does not acknowledge a download after its account epoch has ended', async () => {
    const storage = new MemoryStorage(), local = state(), remote = state('profile-a', [workout('w1'), workout('remote')]);
    const cloud = fakeCloud('profile-a', cloudRecords(remote));
    let current = true, before;
    const commitRemote = vi.fn(async () => { current = false; before = [...storage.values]; return true; });
    const result = await run(storage, local, cloud, { commitRemote, isAccountCurrent: () => current });
    expect(commitRemote).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ state: 'retry', category: 'account-changed' });
    expect([...storage.values]).toEqual(before);
  });
  it('bootstraps populated local data only after a checkpoint and uploads each stable entity once', async () => {
    const storage = new MemoryStorage(), local = state(), cloud = fakeCloud(), checkpoint = vi.fn();
    expect((await run(storage, local, cloud, { checkpoint })).state).toBe('synced');
    expect(checkpoint).toHaveBeenCalledOnce();
    expect(cloud.calls.write).toBe(syncEntities(local).size);
    expect(cloud.records.get('workouts:"w1"').value.id).toBe('w1');
    expect((await run(storage, local, cloud)).state).toBe('synced');
    expect(cloud.calls.write).toBe(syncEntities(local).size);
  });
  it('keeps local data and a durable outbox when offline, then uploads once after reload', async () => {
    const storage = new MemoryStorage(), local = state();
    const offline = { async read() { throw Object.assign(new Error('offline'), { code: 'unavailable' }); } };
    expect((await run(storage, local, offline)).state).toBe('offline');
    expect(readAccountSyncLedger(storage, 'profile-a').pending.length).toBeGreaterThan(0);
    const cloud = fakeCloud();
    expect((await run(storage, local, cloud)).state).toBe('synced');
    expect(readAccountSyncLedger(storage, 'profile-a').pending).toHaveLength(0);
    const count = cloud.calls.write;
    expect((await run(storage, local, cloud)).state).toBe('synced');
    expect(cloud.calls.write).toBe(count);
  });
  it('clears a queued item that disappeared before any upload was attempted', async () => {
    const storage = new MemoryStorage(), cloud = fakeCloud(), initial = state();
    expect((await run(storage, initial, cloud)).state).toBe('synced');
    const offline = { async read() { throw Object.assign(new Error('offline'), { code: 'unavailable' }); } };
    const queued = { ...initial, planVersions: [{ id: 'expired-version' }] };
    expect((await run(storage, queued, offline, { generation: 2 })).state).toBe('offline');
    expect(readAccountSyncLedger(storage, 'profile-a').pending).toMatchObject([
      { attempted: false, proposal: { key: 'planVersions:"expired-version"' } },
    ]);
    const writes = cloud.calls.write;
    expect((await run(storage, initial, cloud, { generation: 3 })).state).toBe('synced');
    expect(readAccountSyncLedger(storage, 'profile-a').pending).toEqual([]);
    expect(cloud.calls.write).toBe(writes);
  });
  it('preserves an unconfirmed attempted mutation and the last genuine backup time', async () => {
    const storage = new MemoryStorage(), cloud = fakeCloud(), initial = state();
    const lastSuccessAt = '2026-01-01T10:00:00.000Z';
    expect((await run(storage, initial, cloud)).state).toBe('synced');
    const ledger = readAccountSyncLedger(storage, 'profile-a');
    storage.setItem('rook-account-sync-ledger-v1', JSON.stringify({ ...ledger, lastSuccessAt }));
    const offline = { ...cloud, async write() { throw Object.assign(new Error('offline'), { code: 'unavailable' }); } };
    const queued = { ...initial, planVersions: [{ id: 'expired-version' }] };
    expect((await run(storage, queued, offline, { generation: 2 })).state).toBe('offline');
    const [attempted] = readAccountSyncLedger(storage, 'profile-a').pending;
    expect(attempted).toMatchObject({ attempted: true, proposal: { key: 'planVersions:"expired-version"' } });
    expect(await run(storage, initial, cloud, { generation: 3 })).toEqual({ state: 'needs-attention', category: 'pending-cloud-confirmation', pendingCount: 1, lastSuccessAt });
    expect(readAccountSyncLedger(storage, 'profile-a')).toMatchObject({ lastSuccessAt, pending: [attempted] });
  });
  it('backs up a large change even when local storage cannot hold a duplicate upload payload', async () => {
    const storage = new MemoryStorage(), cloud = fakeCloud(), initial = state();
    expect((await run(storage, initial, cloud)).state).toBe('synced');
    const setItem = storage.setItem.bind(storage);
    storage.setItem = (key, value) => {
      if (key === 'rook-account-sync-ledger-v1' && value.length > 3000) throw new DOMException('Full', 'QuotaExceededError');
      setItem(key, value);
    };
    const changed = state('profile-a', [{ ...workout('w1'), notes: 'training notes '.repeat(400) }]);
    const offline = { async read() { throw Object.assign(new Error('offline'), { code: 'unavailable' }); } };
    expect((await run(storage, changed, offline, { generation: 2 })).state).toBe('offline');
    const [queued] = readAccountSyncLedger(storage, 'profile-a').pending;
    expect(queued.proposal.entity).toEqual({ digest: syncEntities(changed).get('workouts:"w1"').digest });
    expect((await run(storage, changed, cloud, { generation: 2 })).state).toBe('synced');
    expect(cloud.records.get('workouts:"w1"').value).toEqual(changed.workouts[0]);
    expect(readAccountSyncLedger(storage, 'profile-a').pending).toHaveLength(0);
  });
  it('reuses an older outbox receipt when the server accepted a write before the connection dropped', async () => {
    const storage = new MemoryStorage(), cloud = fakeCloud(), initial = state();
    expect((await run(storage, initial, cloud)).state).toBe('synced');
    const changed = state('profile-a', [workout('w1', 9)]);
    const interrupted = { ...cloud, async write(...args) {
      await cloud.write(...args);
      throw Object.assign(new Error('Response lost'), { code: 'unknown' });
    } };
    expect(await run(storage, changed, interrupted, { generation: 2 })).toMatchObject({ category: 'cloud-write-failed' });
    const ledger = readAccountSyncLedger(storage, 'profile-a');
    const [queued] = ledger.pending;
    expect(queued.attempted).toBe(true);
    queued.proposal.entity = syncEntities(changed).get(queued.proposal.key);
    storage.setItem('rook-account-sync-ledger-v1', JSON.stringify(ledger));
    const writes = cloud.calls.write;
    expect((await run(storage, changed, cloud, { generation: 2 })).state).toBe('synced');
    expect(cloud.calls.write).toBe(writes);
    expect(readAccountSyncLedger(storage, 'profile-a').pending).toHaveLength(0);
  });
  it.each([
    [{ profileId: 'other-profile' }, 'cloud-ack-mismatch'],
    [{ revision: 3 }, 'cloud-ack-mismatch'],
    [{ digest: 'different-digest' }, 'cloud-ack-mismatch'],
    [{ value: workout('w1', 123) }, 'invalid-cloud-record'],
  ])('does not acknowledge an interrupted upload with a mismatched receipt %j', async (changes, category) => {
    const storage = new MemoryStorage(), cloud = fakeCloud(), initial = state();
    expect((await run(storage, initial, cloud)).state).toBe('synced');
    const changed = state('profile-a', [workout('w1', 9)]), key = 'workouts:"w1"';
    const interrupted = { ...cloud, async write(...args) {
      await cloud.write(...args);
      throw Object.assign(new Error('Response lost'), { code: 'unknown' });
    } };
    expect((await run(storage, changed, interrupted, { generation: 2 })).state).toBe('offline');
    const before = readAccountSyncLedger(storage, 'profile-a');
    cloud.records.set(key, { ...cloud.records.get(key), ...changes });
    expect(await run(storage, changed, cloud, { generation: 2 })).toMatchObject({ state: 'needs-attention', category });
    expect(readAccountSyncLedger(storage, 'profile-a')).toMatchObject({ acknowledged: before.acknowledged, pending: before.pending, lastSuccessAt: before.lastSuccessAt });
  });
  it('retries the latest edit after an earlier unconfirmed write arrives between reading and writing', async () => {
    const storage = new MemoryStorage(), cloud = fakeCloud(), initial = state();
    expect((await run(storage, initial, cloud)).state).toBe('synced');
    const edited = state('profile-a', [workout('w1', 9)]);
    const latest = state('profile-a', [workout('w1', 10)]);
    let lateUpload;
    const interrupted = { ...cloud, async write(...args) {
      lateUpload = args;
      throw Object.assign(new Error('Response lost'), { code: 'unknown' });
    } };
    expect((await run(storage, edited, interrupted, { generation: 2 })).state).toBe('offline');
    const racing = { ...cloud, async write(...args) {
      await cloud.write(...lateUpload);
      return cloud.write(...args);
    } };
    expect(await run(storage, latest, racing, { generation: 3 })).toMatchObject({ state: 'retry', category: 'cloud-changed' });
    const pending = readAccountSyncLedger(storage, 'profile-a').pending;
    expect(pending).toHaveLength(2);
    expect(pending[0]).toMatchObject({ attempted: true, mutationId: lateUpload[3] });
    expect((await run(storage, latest, cloud, { generation: 3 })).state).toBe('synced');
    const saved = cloud.records.get('workouts:"w1"');
    expect(saved).toMatchObject({ value: latest.workouts[0], revision: 3 });
    expect(saved.lastMutationId).not.toBe(pending[1].mutationId);
    expect(readAccountSyncLedger(storage, 'profile-a').pending).toHaveLength(0);
  });
  it('still blocks a genuine conflicting edit discovered after a revision retry', async () => {
    const storage = new MemoryStorage(), cloud = fakeCloud(), initial = state();
    expect((await run(storage, initial, cloud)).state).toBe('synced');
    const other = {...workout('w1',9),startedAt:'2026-10-10'}, latest = state('profile-a', [{...workout('w1',10),startedAt:'2026-10-11'}]), key = 'workouts:"w1"';
    const racing = { ...cloud, async write(...args) {
      const entity = syncEntities(state('profile-a', [other])).get(key);
      await cloud.write('auth-a', 'profile-a', { key, entity, operation: 'upsert', baseRevision: 1 }, 'another-device');
      return cloud.write(...args);
    } };
    expect(await run(storage, latest, racing, { generation: 2 })).toMatchObject({ state: 'retry', category: 'cloud-changed' });
    const writes = cloud.calls.write;
    expect(await run(storage, latest, cloud, { generation: 2 })).toMatchObject({ state: 'needs-attention', category: 'concurrent-entity-change',
      comparison:{device:{count:1,last:'2026-10-11'},cloud:{count:1,last:'2026-10-10'}} });
    expect(cloud.calls.write).toBe(writes);
    expect(cloud.records.get(key).value).toEqual(other);
    expect(latest.workouts[0].exercises[0].sets[0].reps).toBe(10);
  });
  it('distinguishes browser storage exhaustion from an unspecified remote read failure', async () => {
    const storage = new MemoryStorage(), local = state(), cloud = fakeCloud();
    const noSpace = new MemoryStorage();
    noSpace.setItem = () => { throw new DOMException('Full', 'QuotaExceededError'); };
    expect(await run(noSpace, local, cloud)).toMatchObject({ state: 'needs-attention', category: 'local-storage-full' });
    expect(cloud.calls).toEqual({ read: 0, establish: 0, write: 0 });
    const failedRead = { async read() { throw Object.assign(new Error('unknown'), { code: 'unknown' }); } };
    expect(await run(storage, local, failedRead)).toMatchObject({ state: 'offline', category: 'cloud-read-failed' });
  });
  it('keeps the outbox retryable if connection drops during initial account creation', async () => {
    const storage = new MemoryStorage(), local = state(), cloud = fakeCloud();
    const interrupted = { ...cloud, establish: async () => { throw Object.assign(new Error('offline'), { code: 'unavailable' }); } };
    expect((await run(storage, local, interrupted)).state).toBe('offline');
    expect(readAccountSyncLedger(storage, 'profile-a').pending.length).toBeGreaterThan(0);
    expect((await run(storage, local, cloud)).state).toBe('synced');
  });
  it('auth absence and blank cloud never reset an established local profile', async () => {
    const storage = new MemoryStorage(), local = state(), cloud = fakeCloud();
    expect((await run(storage, local, cloud, { accountUid: null })).state).toBe('auth-unavailable');
    expect(cloud.calls.read).toBe(0);
    expect(local.workouts).toHaveLength(1);
    const wrong = fakeCloud('other-profile');
    expect((await run(storage, local, wrong)).category).toBe('different-lineage');
    expect(local.profile.id).toBe('profile-a');
  });
  it('rejects an old account response when Auth changes during the cloud read', async () => {
    const storage = new MemoryStorage(), local = state(), cloud = fakeCloud();
    let sameAccount = true;
    const read = cloud.read;
    cloud.read = async (...args) => { const result = await read(...args); sameAccount = false; return result; };
    const result = await run(storage, local, cloud, { isCurrent: () => sameAccount });
    expect(result).toMatchObject({ state: 'retry', category: 'local-changed' });
    expect(cloud.calls.establish).toBe(0);
    expect(cloud.calls.write).toBe(0);
  });
  it('does not bind populated local data to a pre-existing empty UID without proof of ownership', async () => {
    const storage = new MemoryStorage(), local = state(), cloud = fakeCloud();
    const result = await run(storage, local, cloud, { newlyCreatedAnonymous: false });
    expect(result).toMatchObject({ state: 'needs-attention', category: 'unverified-account-binding' });
    expect(cloud.calls.establish).toBe(0);
    expect(cloud.calls.write).toBe(0);
    expect(readAccountSyncLedger(storage, 'profile-a').accountUid).toBeNull();
  });
  it('blocks account B before any cloud read after this device was bound to account A', async () => {
    const storage = new MemoryStorage(), local = state(), cloud = fakeCloud();
    expect((await run(storage, local, cloud, { accountUid: 'auth-a' })).state).toBe('synced');
    const before = cloud.calls.read;
    expect((await run(storage, local, cloud, { accountUid: 'auth-b' })).category).toBe('account-identity-conflict');
    expect(cloud.calls.read).toBe(before);
    expect(local.workouts[0].id).toBe('w1');
  });
  it('blocks a same-workout conflict before any write', async () => {
    const storage = new MemoryStorage(), local = state('profile-a', [workout('w1', 9)]);
    const cloud = fakeCloud('profile-a', cloudRecords(state('profile-a', [workout('w1', 10)])));
    expect((await run(storage, local, cloud)).state).toBe('needs-attention');
    expect(cloud.calls.write).toBe(0);
  });
  it('downloads a different stable workout with checkpoint and no ID regeneration', async () => {
    const storage = new MemoryStorage(), local = state('profile-a', [workout('local')]);
    const cloud = fakeCloud('profile-a', cloudRecords(state('profile-a', [workout('local'), workout('remote')])));
    const checkpoint = vi.fn(), commitRemote = vi.fn(async merged => { expect(merged.workouts.map(item => item.id)).toEqual(['local', 'remote']); return true; });
    const result = await run(storage, local, cloud, { checkpoint, commitRemote });
    expect(result).toMatchObject({ state: 'retry', category: 'remote-applied' });
    expect(checkpoint).toHaveBeenCalledOnce();
    expect(commitRemote).toHaveBeenCalledOnce();
  });
  it.each([
    ['cloud-read-timeout', 'offline'],
    ['permission-denied', 'needs-attention'],
  ])('reports %s during the merge re-read without touching local workouts', async (code, expectedState) => {
    const storage = new MemoryStorage(), local = state('profile-a', [workout('local')]);
    const remote = state('profile-a', [workout('local'), workout('remote')]);
    const cloud = fakeCloud('profile-a', cloudRecords(remote)), read = cloud.read;
    cloud.read = vi.fn().mockImplementationOnce(read).mockRejectedValueOnce(Object.assign(new Error(code), { code }));
    const checkpoint = vi.fn(), commitRemote = vi.fn();
    expect(await run(storage, local, cloud, { checkpoint, commitRemote })).toMatchObject({ state: expectedState, category: code });
    expect(cloud.read).toHaveBeenCalledTimes(2);
    expect(checkpoint).toHaveBeenCalledOnce();
    expect(commitRemote).not.toHaveBeenCalled();
    expect(local.workouts.map(item => item.id)).toEqual(['local']);
  });
  it('requires an explicit tombstone intent for a deleted completed workout', async () => {
    const storage = new MemoryStorage(), original = state();
    const cloud = fakeCloud();
    await run(storage, original, cloud);
    const without = state('profile-a', []);
    expect((await run(storage, without, cloud, { generation: 2 })).category).toBe('delete-intent-missing');
    recordAccountSyncDeleteIntent(storage, 'profile-a', 'workouts', 'w1');
    expect((await run(storage, without, cloud, { generation: 2 })).state).toBe('synced');
    expect(cloud.records.get('workouts:"w1"')).toMatchObject({ deleted: true, revision: 2, value: null });
    const afterUnrelatedEdit = { ...without, weightCheckins: [{ localDate: '2026-09-28', weightKg: 77.7 }] };
    expect((await run(storage, afterUnrelatedEdit, cloud, { generation: 3 })).state).toBe('synced');
    expect(readAccountSyncLedger(storage, 'profile-a').missingIntent).toEqual([]);
    expect(cloud.records.get('workouts:"w1"').revision).toBe(2);
    expect(cloud.records.get('weightCheckins:"2026-09-28"')).toMatchObject({ revision: 1, deleted: false });
  });
  it('does not resurrect a deletion after an in-flight first upload lands late', async () => {
    const storage = new MemoryStorage(), original = state(), cloud = fakeCloud(), removed = state('profile-a', []);
    expect((await run(storage, removed, cloud)).state).toBe('synced');
    let lateUpload;
    const offlineWrite = { ...cloud, async write(...args) {
      lateUpload = args;
      throw Object.assign(new Error('offline'), { code: 'unavailable' });
    } };
    expect((await run(storage, original, offlineWrite, { generation: 2 })).state).toBe('offline');
    recordAccountSyncDeleteIntent(storage, 'profile-a', 'workouts', 'w1');
    const first = await run(storage, removed, cloud, { generation: 3 });
    expect(first.state).toBe('synced');
    expect(cloud.records.has('workouts:"w1"')).toBe(false);
    expect(readAccountSyncLedger(storage, 'profile-a').deleteIntents).toEqual(['workouts:"w1"']);
    // The server may have accepted the first transaction before its response
    // was lost. A later read must tombstone that exact record, not download it.
    await cloud.write(...lateUpload);
    expect((await run(storage, removed, cloud, { generation: 3 })).state).toBe('synced');
    expect(cloud.records.get('workouts:"w1"').deleted).toBe(true);
    expect(readAccountSyncLedger(storage, 'profile-a').deleteIntents).toEqual([]);
  });
  it('clears a retained delete intent when the same local item is explicitly added back', async () => {
    const storage = new MemoryStorage(), cloud = fakeCloud(), removed = state('profile-a', []);
    expect((await run(storage, removed, cloud)).state).toBe('synced');
    recordAccountSyncDeleteIntent(storage, 'profile-a', 'workouts', 'w1');
    expect((await run(storage, removed, cloud, { generation: 2 })).state).toBe('synced');
    expect(readAccountSyncLedger(storage, 'profile-a').deleteIntents).toEqual(['workouts:"w1"']);
    expect((await run(storage, state(), cloud, { generation: 3 })).state).toBe('synced');
    expect(readAccountSyncLedger(storage, 'profile-a').deleteIntents).toEqual([]);
    expect(cloud.records.get('workouts:"w1"').deleted).toBe(false);
  });
  it('keeps same-session and separate-active conflicts instead of overwriting', async () => {
    const original = state();original.activeWorkout = workout('active-a');
    const storage = new MemoryStorage(), cloud = fakeCloud();
    await run(storage, original, cloud);
    const other = structuredClone(original);other.activeWorkout = workout('active-b');
    const remote = cloud.records.get('activeWorkout:"root"');
    cloud.records.set('activeWorkout:"root"', { ...remote, revision: 2, value: workout('active-c'), digest: syncEntities({ ...original, activeWorkout: workout('active-c') }).get('activeWorkout:"root"').digest, lastMutationId: 'other-device' });
    expect((await run(storage, other, cloud, { generation: 2 })).category).toBe('concurrent-entity-change');
  });
  it('converges independent workout IDs from two devices without deduplicating by date or name', async () => {
    const cloud = fakeCloud(), a = new MemoryStorage(), b = new MemoryStorage();
    const base = state('profile-a', [workout('original')]);
    expect((await run(a, base, cloud)).state).toBe('synced');
    expect((await run(b, base, cloud)).state).toBe('synced');
    const deviceA = state('profile-a', [workout('original'), workout('device-a')]);
    expect((await run(a, deviceA, cloud, { generation: 2 })).state).toBe('synced');
    const deviceB = state('profile-a', [workout('original'), workout('device-b')]);
    let merged;
    expect((await run(b, deviceB, cloud, { generation: 2, commitRemote: async value => { merged = value; return true; } })).category).toBe('remote-applied');
    expect(merged.workouts.map(item => item.id)).toEqual(['original', 'device-a', 'device-b']);
    expect((await run(b, merged, cloud, { generation: 3 })).state).toBe('synced');
    expect([...cloud.records.keys()].filter(key => key.startsWith('workouts:'))).toHaveLength(3);
  });
  it('downloads a tombstone to a stale device instead of reuploading its removed workout', async () => {
    const cloud = fakeCloud(), a = new MemoryStorage(), b = new MemoryStorage(), base = state();
    await run(a, base, cloud); await run(b, base, cloud);
    recordAccountSyncDeleteIntent(a, 'profile-a', 'workouts', 'w1');
    expect((await run(a, state('profile-a', []), cloud, { generation: 2 })).state).toBe('synced');
    let merged;
    expect((await run(b, base, cloud, { generation: 2, commitRemote: async value => { merged = value; return true; } })).category).toBe('remote-applied');
    expect(merged.workouts).toEqual([]);
    expect(cloud.records.get('workouts:"w1"').deleted).toBe(true);
  });
});

describe('bounded history sync', () => {
  it.each([
    ['planVersions', PLAN_HISTORY_RECENT_LIMIT + 1, 'timestamp'],
    ['completedTrainingBlocks', TRAINING_BLOCK_ARCHIVE_LIMIT, 'completedAt'],
  ])('keeps an evicted %s record in the cloud while uploading a newer local entry', async (domain, limit, dateField) => {
    const current = state();
    current[domain] = Array.from({length: limit + 1}, (_, index) => ({
      id: 'archive-' + index,
      [dateField]: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
      ...(domain === 'planVersions' ? {source: index === 0 ? 'Initial plan' : 'Manual edit'} : {weeks: []}),
    }));
    const first = {...current, [domain]:current[domain].slice(0, limit)};
    const next = {...current, [domain]:current[domain].filter((_, index) => index !== (domain === 'planVersions' ? 1 : 0))};
    const evicted = domain + ':' + JSON.stringify(domain === 'planVersions' ? 'archive-1' : 'archive-0');
    const storage = new MemoryStorage(), cloud = fakeCloud();
    expect((await run(storage, first, cloud)).state).toBe('synced');
    const savedArchive = structuredClone(cloud.records.get(evicted));
    expect((await run(storage, next, cloud, {generation: 2})).state).toBe('synced');
    expect(cloud.records.get(evicted)).toEqual(savedArchive);
    expect(cloud.records.get(domain + ':' + JSON.stringify('archive-' + limit)).deleted).toBe(false);
    expect(readAccountSyncLedger(storage, 'profile-a')).toMatchObject({pending: [], missingIntent: []});
    expect((await run(storage, next, cloud, {generation: 2})).state).toBe('synced');
    cloud.records.set(evicted, {...savedArchive, revision: savedArchive.revision + 1});
    expect((await run(storage, next, cloud, {generation: 2})).category).toBe('concurrent-entity-change');
  });
});
