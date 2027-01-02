import { applySyncDownloads, classifySyncBootstrap, planSyncReconciliation, syncEntities, syncMutationId } from './accountSyncModel.js';
import { captureAccountSyncMutations, ensureAccountSyncLedger, readAccountSyncLedger, updateAccountSyncLedger } from './accountSyncOutbox.js';

import {workoutPerformedDate} from './workoutDates.js';

// Use only an authenticated snapshot of the same training profile. Avoid
// copying workout titles, notes, names or account identifiers into UI status.
function workoutSummary(entities) {
  let count=0,last=null;
  for(const entry of entities.values()){
    if(entry.deleted||entry.domain!=='workouts'||!entry.value)continue;
    count++;
    const date=workoutPerformedDate(entry.value);
    if(date&&(!last||date>last))last=date;
  }
  return {count,last};
}
const asMap = value => new Map(Object.entries(value || {}));
const time = () => new Date().toISOString();
const status = (state, extra = {}) => ({ state, ...extra });
const blockedCloudError = error => ['permission-denied', 'unauthenticated', 'invalid-argument', 'resource-exhausted', 'lineage-conflict', 'revision-conflict'].includes(error?.code);
const acknowledgesMutation = (record, profileId, proposal, mutationId) => record?.profileId === profileId
  && record.lastMutationId === mutationId && record.revision === proposal.baseRevision + 1
  && record.deleted === (proposal.operation === 'delete') && record.digest === (proposal.entity?.digest ?? null);

export function accountSyncIssueCode(error, fallback) {
  if (error?.name === 'QuotaExceededError') return 'local-storage-full';
  if (error?.name === 'SecurityError') return 'local-storage-unavailable';
  const code = error?.code;
  return typeof code === 'string' && code !== 'unknown' ? code : fallback;
}

const cloudReadFailure = (error, pendingCount) => status(blockedCloudError(error) ? 'needs-attention' : 'offline', {
  pendingCount, category: accountSyncIssueCode(error, 'cloud-read-failed'),
});

// A single bounded pass. Callers schedule another pass after a local write,
// foreground, reconnect, or a retry deadline. This never runs inside the
// synchronous logger write path and never publishes a cloud state directly.
export async function syncAccountOnce({ storage, local, accountUid, newlyCreatedAnonymous = false, cloud, checkpoint, commitRemote, isCurrent = () => true, isAccountCurrent = () => true }) {
  if (!local || local.status !== 'ready' || !local.state?.profile?.id) return status('local-unavailable');
  const profileId = local.state.profile.id;
  const startingGeneration = local.generation;
  // Even creating/scanning a sidecar is a write. An old pass must not create its
  // ledger in a freshly selected local-first namespace that has no ledger yet.
  if (!isCurrent(startingGeneration)) return status('retry', { category: 'local-changed' });
  let ledger;
  try {
    ledger = ensureAccountSyncLedger(storage, profileId);
    if (accountUid && ledger.accountUid && ledger.accountUid !== accountUid) return status('needs-attention', { category: 'account-identity-conflict' });
    captureAccountSyncMutations(storage, local.state, startingGeneration);
    ledger = readAccountSyncLedger(storage, profileId);
  } catch (error) { return status('needs-attention', { category: accountSyncIssueCode(error, 'local-sync-ledger') }); }
  if (!accountUid) return status('auth-unavailable', { pendingCount: ledger.pending.length });
  if (!isCurrent(startingGeneration)) return status('retry', { category: 'local-changed' });
  let remote;
  try { remote = await cloud.read(accountUid); }
  catch (error) { return cloudReadFailure(error, ledger.pending.length); }
  if (!isCurrent(startingGeneration)) return status('retry', { category: 'local-changed' });
  if (remote.accountSchemaVersion != null && remote.accountSchemaVersion !== 1) return status('needs-attention', { category: 'cloud-schema-unsupported' });
  const classification = classifySyncBootstrap({ localState: local.state, cloudProfileId: remote.profileId, cloudEntities: remote.entities, accountVerified: true });
  if (['different-lineage', 'cloud-identity-missing', 'cloud-recovery-required'].includes(classification)) return status('needs-attention', { category: classification });
  if (classification === 'empty') return status('waiting-for-training');
  if (!ledger.accountUid && !remote.profileId && !newlyCreatedAnonymous) return status('needs-attention', { category: 'unverified-account-binding' });
  if (!ledger.accountUid) ledger = ensureAccountSyncLedger(storage, profileId, { accountUid });
  if (classification === 'upload-local-after-checkpoint') {
    try {
      await checkpoint();
      if (!isCurrent(startingGeneration)) return status('retry', { category: 'local-changed' });
      await cloud.establish(accountUid, profileId);
      remote = await cloud.read(accountUid);
      if (remote.profileId !== profileId) return status('needs-attention', { category: 'different-lineage' });
    } catch (error) {
      const category = accountSyncIssueCode(error, 'bootstrap-failed');
      return status(blockedCloudError(error) || category.startsWith('local-storage-') ? 'needs-attention' : 'offline', { category, pendingCount: ledger.pending.length });
    }
  }
  if (!isCurrent(startingGeneration)) return status('retry', { category: 'local-changed' });
  // A cloud transaction may have committed immediately before a crash. The
  // mutation ID lets us acknowledge it without replaying or duplicating work.
  const acknowledged = asMap(ledger.acknowledged);
  const completedPending = ledger.pending.filter(item => remote.entities.get(item.proposal.key)?.lastMutationId === item.mutationId);
  for (const item of completedPending) {
    const entity = remote.entities.get(item.proposal.key);
    if (!acknowledgesMutation(entity, profileId, item.proposal, item.mutationId)) return status('needs-attention', { category: 'cloud-ack-mismatch', pendingCount: ledger.pending.length });
    acknowledged.set(item.proposal.key, { revision: entity.revision, digest: entity.digest });
  }
  const localEntities = syncEntities(local.state);
  const plan = planSyncReconciliation({ localEntities, cloudEntities: remote.entities, acknowledged, explicitDeletes: new Set(ledger.deleteIntents) });
  const archived = new Set(plan.archived);
  const missingIntent = ledger.missingIntent.filter(key => !archived.has(key));
  if (plan.blocked.length || plan.conflicts.length || missingIntent.length) return status('needs-attention', { category: plan.blocked[0]?.reason || plan.conflicts[0]?.reason || 'delete-intent-missing', pendingCount: ledger.pending.length,
    ...(accountUid===ledger.accountUid && remote.profileId===profileId && isAccountCurrent() && {
      comparison:{device:workoutSummary(localEntities),cloud:workoutSummary(remote.entities)}
    }) });
  if (completedPending.length) {
    const completed = new Set(completedPending.map(item => item.mutationId));
    ledger = updateAccountSyncLedger(storage, profileId, current => ({
      ...current,
      acknowledged: Object.fromEntries(acknowledged),
      pending: current.pending.filter(item => !completed.has(item.mutationId)),
    }));
  }
  if (archived.size) ledger = updateAccountSyncLedger(storage, profileId, current => ({
    ...current, missingIntent, pending: current.pending.filter(item => !archived.has(item.proposal.key)),
  }));
  if (plan.discarded.length) {
    const discarded = new Set(plan.discarded.map(item => item.key));
    const tombstones = new Set(plan.discarded.filter(item => item.revision > 0).map(item => item.key));
    ledger = updateAccountSyncLedger(storage, profileId, current => ({
      ...current,
      pending: current.pending.filter(item => !discarded.has(item.proposal.key)),
      // An absent document can still be created by an earlier first upload.
      // Keep the user's delete intent until there is a tombstone or they add it back.
      deleteIntents: current.deleteIntents.filter(key => !tombstones.has(key)),
    }));
  }
  if (plan.settled.length) {
    const settled = new Set(plan.settled.map(item => item.key));
    for (const item of plan.settled) {
      const entity = remote.entities.get(item.key);
      acknowledged.set(item.key, { revision: item.revision, digest: entity?.digest ?? null });
    }
    ledger = updateAccountSyncLedger(storage, profileId, current => ({
      ...current,
      acknowledged: Object.fromEntries(acknowledged),
      pending: current.pending.filter(item => !settled.has(item.proposal.key)),
      deleteIntents: current.deleteIntents.filter(key => !settled.has(key)),
    }));
  }
  if (plan.download.length) {
    try {
      await checkpoint();
      if (!isCurrent(startingGeneration)) return status('retry', { category: 'local-changed' });
      // Re-read the exact remote revisions just before applying local changes.
      let fresh;
      try { fresh = await cloud.read(accountUid); }
      catch (error) { return cloudReadFailure(error, ledger.pending.length); }
      if (fresh.profileId !== profileId || plan.download.some(item => fresh.entities.get(item.key)?.revision !== item.entity.revision || fresh.entities.get(item.key)?.digest !== item.entity.digest)) return status('retry', { category: 'cloud-changed' });
      if (!isCurrent(startingGeneration)) return status('retry', { category: 'local-changed' });
      const merged = applySyncDownloads(local.state, plan.download);
      if (!await commitRemote(merged, startingGeneration)) return status('needs-attention', { category: 'local-merge-save-failed' });
      if (!isAccountCurrent()) return status('retry', { category: 'account-changed' });
      ledger = updateAccountSyncLedger(storage, profileId, current => {
        const next = { ...current.acknowledged };
        for (const item of plan.download) next[item.key] = { revision: item.entity.revision, digest: item.entity.digest };
        return { ...current, acknowledged: next, pending: current.pending.filter(item => !plan.download.some(done => done.key === item.proposal.key)) };
      });
      return status('retry', { category: 'remote-applied', pendingCount: ledger.pending.length });
    } catch (error) { return status('needs-attention', { category: accountSyncIssueCode(error, 'remote-merge-failed') }); }
  }
  for (const item of plan.upload) {
    if (!isCurrent(startingGeneration)) return status('retry', { category: 'local-changed' });
    const existing = ledger.pending.find(pending => pending.proposal.key === item.key && pending.proposal.operation === item.operation && pending.proposal.entity?.digest === item.entity?.digest && pending.proposal.baseRevision === item.baseRevision);
    const mutationId = existing?.mutationId || syncMutationId({ profileId, deviceId: ledger.deviceId, generation: startingGeneration, proposal: item });
    try {
      ledger = updateAccountSyncLedger(storage, profileId, current => {
        // A previous attempt can still appear in the cloud while this write starts.
        // Its receipt differentiates that late acknowledgement from a different edit.
        const without = current.pending.filter(pending => pending.proposal.key !== item.key || (pending.attempted && pending.mutationId !== mutationId));
        return { ...current, pending: [...without, { generation: startingGeneration, mutationId, proposal: item, attempted: true }] };
      });
      const written = await cloud.write(accountUid, profileId, item, mutationId);
      // A response may arrive after sign-out or switching away and back. The
      // next current pass can acknowledge its mutation ID; this old one cannot.
      if (!isCurrent(startingGeneration)) return status('retry', { category: 'local-changed' });
      if (!acknowledgesMutation(written, profileId, item, mutationId)) throw Object.assign(new Error('Cloud acknowledgement mismatch.'), { code: 'cloud-ack-mismatch' });
      ledger = updateAccountSyncLedger(storage, profileId, current => ({
        ...current,
        acknowledged: { ...current.acknowledged, [item.key]: { revision: written.revision, digest: written.digest } },
        pending: current.pending.filter(pending => pending.proposal.key !== item.key || pending.proposal.baseRevision > item.baseRevision),
        deleteIntents: current.deleteIntents.filter(key => key !== item.key),
      }));
    } catch (error) {
      const category = accountSyncIssueCode(error, 'cloud-write-failed');
      if (category === 'revision-conflict') return status('retry', { category: 'cloud-changed', pendingCount: ledger.pending.length });
      return status(blockedCloudError(error) || category === 'cloud-ack-mismatch' || category.startsWith('local-storage-') ? 'needs-attention' : 'offline', { category, pendingCount: ledger.pending.length });
    }
  }
  if (!isCurrent(startingGeneration)) return status('retry', { category: 'local-changed' });
  if (ledger.pending.length) return status('needs-attention', { category: 'pending-cloud-confirmation', pendingCount: ledger.pending.length, lastSuccessAt: ledger.lastSuccessAt });
  ledger = updateAccountSyncLedger(storage, profileId, current => ({ ...current, lastSuccessAt: time(), failureCount: 0, retryAfter: null }));
  return status('synced', { pendingCount: 0, lastSuccessAt: ledger.lastSuccessAt });
}
