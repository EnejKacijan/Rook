import { stageIndexedWorkouts } from './workoutHistoryPersistence.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import { hydrateStoredState, saveState, serializeState } from './domain.js';
import { checkpointCurrentLocalState, isLocalSyncSnapshotCurrent, readLocalSyncSnapshot, subscribeLocalStateSaved } from './localStateStorage.js';
import { createFirebaseSyncAdapter, firebaseConfigurationStatus, firebaseConfigured, getFirebaseSyncClient, linkGoogleAnonymousAccount, linkProviderAnonymousAccount, resolveFirebaseIdentity } from './firebaseSyncClient.js';
import { availableAccountProviders, accountProviderName } from './accountProviders.js';
import { accountSyncIssueCode, syncAccountOnce } from './accountSyncCoordinator.js';
import { ensureAccountSyncLedger, readAccountSyncLedger, updateAccountSyncLedger } from './accountSyncOutbox.js';
import { newSeparateProfileSlot, readProfileSlot,
  separateProfileSlot, switchProfileSlot } from './accountProfileSlots.js';
import { activeProfileSlot, PROFILE_SWITCHING_KEY } from './profileSlotKeys.js';
import { openProtectedAccount, protectedProfileAccess } from './accountProfileAccess.js';
import { clearFirstRunAccountClaim, readFirstRunAccountClaim } from './firstRunAccountClaim.js';
import { signInFirstRunAccount } from './firstRunAccountSignIn.js';
import { ACCOUNT_SYNC_SCHEMA } from './accountSyncModel.js';
import { readAccountCloudWithDeadline } from './accountSyncTiming.js';
import {authenticateEmailAccount,linkEmailAnonymousAccount,resetEmailAccountPassword,canAddGoogleAccountPassword,addGoogleAccountPassword,confirmGooglePasswordAccount,getEmailPasswordRequirements} from './emailAccountAuth.js';

import { deleteAccount, deletionProvider, isDeletedProfile } from './accountDeletion.js';
export const ACCOUNT_SIGNED_OUT_KEY = 'rook-account-signed-out-v1';
const INITIAL_DEBOUNCE_MS = 15000;
const MAX_RETRY_MS = 5 * 60 * 1000;
const SLOW_SYNC_FEEDBACK_MS = 8000;
const retryDelay = failures => Math.min(MAX_RETRY_MS, 2000 * 2 ** Math.min(failures, 7)) * (.8 + Math.random() * .4);
const syncInProgress = state => ['connecting', 'syncing', 'retry'].includes(state);
const matchesSavedSyncState = (snapshot, state) => {
  if (snapshot.state.profile.id !== state.profile.id) return false;
  const serialized = serializeState(state);
  // An older but valid saved state can hydrate to the same current profile
  // even when its bytes differ. Writes still require the original generation.
  return serialized === snapshot.raw || serialized === serializeState(snapshot.state);
};
const safelyConfigured = () => { try { return firebaseConfigured(); } catch { return false; } };
const hasSavedParent = slot => Boolean(slot?.parentProfileId && (slot.kind === 'separate'
  || (slot.kind === 'account' && slot.creation === 'verified-empty-account')));

export function useAccountSync({ state, update, persistenceFailed }) {
  const [sync, setSync] = useState(() => {
    const configuration = firebaseConfigurationStatus();
    return { state: configuration === 'ready' ? 'connecting' : configuration === 'project-mismatch' ? 'needs-attention' : 'not-configured',
      category: configuration, locked: globalThis.localStorage?.getItem(ACCOUNT_SIGNED_OUT_KEY) === 'true' };
  });
  const latest = useRef({ state, persistenceFailed, update });
  const scheduleRef = useRef(null);
  const requestSyncRef = useRef(null);
  const [retryAttempt, setRetryAttempt] = useState(null);
  latest.current = { state, persistenceFailed, update };
  const clientRef = useRef(null);
  const accountActions = useRef({ epoch: 0, busy: false });
  useEffect(() => () => { accountActions.current.epoch++; accountActions.current.busy = false; }, []);
  const accountAction = useCallback(async operation => {
    if (accountActions.current.busy) throw new Error('Please wait for the current account action.');
    const epoch = ++accountActions.current.epoch, profileId = latest.current.state.profile.id, client = clientRef.current;
    accountActions.current.busy = true;
    const current = () => accountActions.current.epoch === epoch && latest.current.state.profile.id === profileId && clientRef.current === client;
    try { return await operation(current); }
    finally { if (accountActions.current.epoch === epoch) accountActions.current.busy = false; }
  }, []);
  const secureWithProvider = useCallback((providerId = 'google.com',link) => accountAction(async current => {
    const storage = globalThis.localStorage, client = clientRef.current, user = client?.auth.currentUser;
    const profileId = latest.current.state.profile.id;
    const ledger = readAccountSyncLedger(storage, profileId);
    const snapshot = readLocalSyncSnapshot(storage, hydrateStoredState);
    if (!client || !user?.isAnonymous || !latest.current.state.profile.onboardingComplete
      || latest.current.persistenceFailed || ledger?.accountUid !== user.uid
      || snapshot.state.profile.id !== profileId || serializeState(latest.current.state) !== snapshot.raw
      || storage.getItem(ACCOUNT_SIGNED_OUT_KEY) === 'true' || storage.getItem(PROFILE_SWITCHING_KEY) === 'true')
      throw new Error('Save this profile and finish account setup before connecting an account.');
    const result = await (link?link(client,current):providerId === 'google.com' ? linkGoogleAnonymousAccount(client) : linkProviderAnonymousAccount(client, providerId));
    if (!current() || client.auth.currentUser?.uid !== user.uid
      || readAccountSyncLedger(storage, profileId)?.accountUid !== user.uid
      || readLocalSyncSnapshot(storage, hydrateStoredState).state.profile.id !== profileId)
      throw new Error('Account changed during linking. Reopen this profile to continue.');
    if (result.status === 'linked') {
      setSync(previous => ({ ...previous, state: 'syncing', linked: true, email: result.user.email || null }));
      scheduleRef.current?.(0);
    }
    return result;
  }), [accountAction]);
  const secureWithGoogle = useCallback(() => secureWithProvider('google.com'), [secureWithProvider]);
  const registerWithEmail=useCallback(details=>secureWithProvider('password',(client,isCurrent)=>linkEmailAnonymousAccount(client,details,{isCurrent})),[secureWithProvider]);
  const getRegistrationPasswordRequirements=useCallback(password=>getEmailPasswordRequirements(clientRef.current,password),[]);
  const passwordAccountAction=useCallback((operation,details)=>accountAction(async current=>{
    const client=clientRef.current,user=client?.auth.currentUser,storage=globalThis.localStorage;
    const profileId=latest.current.state.profile.id;
    const ownerCurrent=()=>{
      try {
        const latestState=latest.current.state,snapshot=readLocalSyncSnapshot(storage,hydrateStoredState);
        return current() && safelyConfigured() && availableAccountProviders().includes('password') &&
          latestState.profile.onboardingComplete && latestState.profile.id===profileId && !latest.current.persistenceFailed &&
          client?.auth.currentUser?.uid===user?.uid && !user?.isAnonymous &&
          readAccountSyncLedger(storage,profileId)?.accountUid===user?.uid &&
          snapshot.state.profile.id===profileId && snapshot.raw===serializeState(latestState) &&
          storage.getItem(ACCOUNT_SIGNED_OUT_KEY)!=='true' && storage.getItem(PROFILE_SWITCHING_KEY)!=='true';
      } catch { return false; }
    };
    if(!ownerCurrent())throw new Error('Reopen your saved Google profile before adding a password.');
    const result=await (operation==='confirm'?confirmGooglePasswordAccount(client,{isCurrent:ownerCurrent})
      :addGoogleAccountPassword(client,details,{isCurrent:ownerCurrent}));
    if(!ownerCurrent())throw new Error('Your account changed. Reopen password settings.');
    // Auth provider metadata changed; the training owner and sync ledger do not.
    setSync(previous=>({...previous,linked:true,email:client.auth.currentUser.email}));
    return result;
  }),[accountAction]);
  const addPassword=useCallback(details=>passwordAccountAction('add',details),[passwordAccountAction]);
  const confirmPasswordAccount=useCallback(()=>passwordAccountAction('confirm'),[passwordAccountAction]);
  const signOutAccount = useCallback(() => accountAction(async () => {
    const client = clientRef.current, user = client?.auth.currentUser;
    const ledger = readAccountSyncLedger(globalThis.localStorage, latest.current.state.profile.id);
    if (!client || !user || user.isAnonymous || ledger?.accountUid !== user.uid) throw new Error('This account cannot be signed out safely.');
    globalThis.localStorage.setItem(ACCOUNT_SIGNED_OUT_KEY, 'true');
    if (globalThis.localStorage.getItem(ACCOUNT_SIGNED_OUT_KEY) !== 'true') throw new Error('Could not save sign-out protection.');
    setSync(current => ({ ...current, state: 'signed-out', locked: true, email: null }));
    try { await client.authApi.signOut(client.auth); }
    catch (error) {
      // Still lock the local profile until the original UID is verified again.
      throw error;
    }
  }), [accountAction]);
  const signIn = useCallback((allowAnother, providerId = 'google.com',authenticate) => accountAction(async current => {
    const client = clientRef.current;
    const result = await openProtectedAccount({ storage: globalThis.localStorage, client,
      profileId: latest.current.state.profile.id, allowAnother, isCurrent: current, providerId,authenticate,
      readCloud: uid => createFirebaseSyncAdapter(client).read(uid) });
    if (!current()) return result;
    if (result.status === 'switched-account') {
      globalThis.location.reload();
      return result;
    }
    setSync(current => ({ ...current, state: 'connecting', locked: false, linked: true, email: result.user.email || null }));
    scheduleRef.current?.(0);
    return result;
  }), [accountAction]);
  const signInToThisDevice = useCallback((providerId = 'google.com') => signIn(false, providerId), [signIn]);
  const signInWithAnotherAccount = useCallback((providerId = 'google.com') => signIn(true, providerId), [signIn]);
  const signInToThisDeviceWithEmail=useCallback(details=>signIn(false,'password',(client,isCurrent)=>authenticateEmailAccount(client,{...details,intent:'sign-in'},{isCurrent})),[signIn]);
  const signInWithAnotherEmail=useCallback(details=>signIn(true,'password',(client,isCurrent)=>authenticateEmailAccount(client,{...details,intent:'sign-in'},{isCurrent})),[signIn]);
  const useSeparateProfile = useCallback(() => accountAction(async current => {
    const storage = globalThis.localStorage, protectedProfileId = latest.current.state.profile.id;
    const access = protectedProfileAccess(storage, protectedProfileId, current);
    const savedSeparate = separateProfileSlot(storage, protectedProfileId);
    // A previously secured or signed-out second profile is also protected;
    // the unsigned route can only reopen an unsigned local profile.
    const target = savedSeparate && !savedSeparate.ownerUid
      && savedSeparate.bundle[ACCOUNT_SIGNED_OUT_KEY] !== 'true'
      ? savedSeparate : newSeparateProfileSlot(protectedProfileId);
    await switchProfileSlot({ storage, sourceProfileId: protectedProfileId, target,
      rememberSeparateFor: protectedProfileId, isCurrent: access.current });
    globalThis.location.reload();
    return { status: 'separate-profile' };
  }), [accountAction]);
  const switchToSavedProfile = useCallback(() => accountAction(async current => {
    const storage = globalThis.localStorage, active = activeProfileSlot(storage);
    if (!hasSavedParent(active) || active.profileId !== latest.current.state.profile.id)
      throw new Error('No separate profile is currently open.');
    const target = readProfileSlot(storage, active.parentProfileId);
    if (!target?.ownerUid) throw new Error('The saved account profile needs review before opening.');
    const snapshot = readLocalSyncSnapshot(storage, hydrateStoredState);
    await switchProfileSlot({ storage, sourceProfileId: active.profileId, target, targetSignedOut: true,
      isCurrent: () => current() && isLocalSyncSnapshotCurrent(snapshot, storage) });
    globalThis.location.reload();
    return { status: 'saved-profile-locked' };
  }), [accountAction]);
  const signInFirstRunWithProvider = useCallback((providerId = 'google.com',authenticate) => accountAction(async current => {
    const result = await signInFirstRunAccount({ client: clientRef.current, storage: globalThis.localStorage,
      getState: () => latest.current.state, isCurrent: current, providerId,authenticate });
    if (result.status === 'new-account')
      setSync(previous => ({ ...previous, state: 'signed-in-new-account', linked: true, email: result.email }));
    else if (result.status === 'restored')
      update(() => result.restored, { persistedState: result.restored, planVersion: false });
    return result;
  }), [accountAction, update]);
  const signInFirstRunWithGoogle = useCallback(() => signInFirstRunWithProvider('google.com'), [signInFirstRunWithProvider]);
  const signInFirstRunWithEmail=useCallback(details=>signInFirstRunWithProvider('password',(client,isCurrent)=>authenticateEmailAccount(client,details,{isCurrent})),[signInFirstRunWithProvider]);
  const resetPasswordWithEmail=useCallback(email=>accountAction(()=>resetEmailAccountPassword(clientRef.current,email)),[accountAction]);
  const verifyEmail=useCallback(()=>accountAction(async current=>{
    const client=clientRef.current,user=client?.auth.currentUser;
    if(!user||user.isAnonymous||!user.providerData?.some(p=>p.providerId==='password'))throw new Error('Sign in with your email account first.');
    await client.authApi.sendEmailVerification(user);
    if(!current()||client.auth.currentUser?.uid!==user.uid)throw new Error('Your account changed.');
  }),[accountAction]);
  const refreshEmailVerification=useCallback(()=>accountAction(async current=>{
    const client=clientRef.current,user=client?.auth.currentUser;
    if(!user||user.isAnonymous)throw new Error('Sign in first.');
    await client.authApi.reload(user);
    if(!current()||client.auth.currentUser?.uid!==user.uid)throw new Error('Your account changed.');
    await user.getIdToken(true);
    if(!current()||client.auth.currentUser?.uid!==user.uid)throw new Error('Your account changed.');
    setSync(value=>({...value}));return {verified:user.emailVerified===true};
  }),[accountAction]);
  const detachFirstRunAccountAfterBackup = useCallback(() => {
    const claim = readFirstRunAccountClaim(globalThis.localStorage);
    if (claim?.profileId === latest.current.state.profile.id)
      clearFirstRunAccountClaim(globalThis.localStorage, claim.uid, claim.profileId);
    // A restored backup is not implicitly linked to the signed-in account.
  }, []);
  useEffect(() => {
    if(isDeletedProfile(state.profile.id)){
      setSync({state:'local-only',linked:false,locked:false});return;
    }
    if (!safelyConfigured()) return;
    setRetryAttempt(null);
    const canSync = state.profile.onboardingComplete;
    const storage = globalThis.localStorage;
    let closed = false, running = false, rerun = false, timer = null, failures = 0, authUnsubscribe = null, retryPending = false;
    let adapter = null, uid = null, newlyCreatedAnonymous = false, identityPromise = null, retryFeedbackTimer = null;
    const finishRetry = result => {
      if (closed || !retryPending || syncInProgress(result.state)) return;
      retryPending = false;
      clearTimeout(retryFeedbackTimer);
      setRetryAttempt({ state: result.state, category: result.category });
    };
    const show = result => {
      if (closed) return;
      finishRetry(result);
      const user = clientRef.current?.auth.currentUser;
      const profileId = latest.current.state.profile.id;
      let lastSuccessAt = result.lastSuccessAt;
      if (!lastSuccessAt && user?.uid) {
        try {
          const ledger = readAccountSyncLedger(storage, profileId);
          if (ledger?.accountUid === user.uid) lastSuccessAt = ledger.lastSuccessAt;
        } catch { /* The issue status is still useful if the ledger cannot be read. */ }
      }
      setSync(current => ({ ...result, lastSuccessAt, locked: current.locked, linked: Boolean(user && !user.isAnonymous), email: user?.email || null }));
    };
    const schedule = (delay = INITIAL_DEBOUNCE_MS) => {
      if (closed) return;
      clearTimeout(timer);
      timer = setTimeout(run, delay);
    };
    scheduleRef.current = schedule;
    requestSyncRef.current = () => {
      if (closed || retryPending) return;
      retryPending = true;
      setRetryAttempt({ state: 'syncing' });
      retryFeedbackTimer = setTimeout(() => {
        if (!closed && retryPending) setRetryAttempt({ state: 'syncing', slow: true });
      }, SLOW_SYNC_FEEDBACK_MS);
      schedule(0);
    };
    const ensureIdentity = () => {
      if (!canSync || !adapter || uid || accountActions.current.busy || storage.getItem(ACCOUNT_SIGNED_OUT_KEY) === 'true'
        || storage.getItem(PROFILE_SWITCHING_KEY) === 'true') return Promise.resolve();
      identityPromise ||= (async () => {
        const epoch = accountActions.current.epoch, profileId = latest.current.state.profile.id;
        const claim = readFirstRunAccountClaim(storage);
        const identity = await resolveFirebaseIdentity(clientRef.current, { allowAnonymous: !claim });
        if (claim && identity.user?.uid !== claim.uid)
          throw Object.assign(new Error('First-run account identity changed.'), { code: 'account-identity-conflict' });
        if (closed || epoch !== accountActions.current.epoch || accountActions.current.busy
          || profileId !== latest.current.state.profile.id || storage.getItem(ACCOUNT_SIGNED_OUT_KEY) === 'true'
          || storage.getItem(PROFILE_SWITCHING_KEY) === 'true') return;
        uid = identity.user?.uid || null;
        newlyCreatedAnonymous = identity.created;
        if (identity.created && uid) ensureAccountSyncLedger(storage, latest.current.state.profile.id, { accountUid: uid });
      })().finally(() => { identityPromise = null; });
      return identityPromise;
    };
    const run = async () => {
      if (closed || !canSync) return;
      if (running) { rerun = true; return; }
      running = true;
      const epoch = accountActions.current.epoch;
      try {
        if (accountActions.current.busy || storage.getItem(PROFILE_SWITCHING_KEY) === 'true') {
          finishRetry({ state: 'needs-attention', category: 'account-action-in-progress' });
          return;
        }
        if (storage.getItem(ACCOUNT_SIGNED_OUT_KEY) === 'true') { show({ state: 'signed-out' }); return; }
        if (latest.current.persistenceFailed) { show({ state: 'needs-attention', category: 'local-save-failed' }); return; }
        let snapshot;
        try { snapshot = readLocalSyncSnapshot(storage, hydrateStoredState); }
        catch { show({ state: 'needs-attention', category: 'local-read-failed' }); return; }
        if (!matchesSavedSyncState(snapshot, latest.current.state)) {
          finishRetry({ state: 'needs-attention', category: 'local-save-pending' });
          schedule(1000);
          return;
        }
        try { await ensureIdentity(); }
        catch (error) {
          if (closed || epoch !== accountActions.current.epoch) {
            finishRetry({ state: 'auth-unavailable', category: 'account-changed' });
            return;
          }
          failures++;
          show({ state: error?.code === 'auth/network-request-failed' ? 'offline' : 'needs-attention', category: accountSyncIssueCode(error, 'auth-unavailable') });
          schedule(retryDelay(failures));
          return;
        }
        const expectedUid = uid;
        const sameAccount = () => !closed && epoch === accountActions.current.epoch && !accountActions.current.busy
          && expectedUid && clientRef.current?.auth.currentUser?.uid === expectedUid
          && storage.getItem(ACCOUNT_SIGNED_OUT_KEY) !== 'true'
          && storage.getItem(PROFILE_SWITCHING_KEY) !== 'true';
        const claim = readFirstRunAccountClaim(storage);
        if (claim) {
          if (!sameAccount() || claim.uid !== expectedUid || claim.profileId !== snapshot.state.profile.id) {
            show({ state: 'needs-attention', category: 'account-identity-conflict' }); return;
          }
          const claimRemote = await adapter.read(expectedUid);
          if (!sameAccount()) {
            finishRetry({ state: 'auth-unavailable', category: 'account-changed' });
            return;
          }
          if (!isLocalSyncSnapshotCurrent(snapshot, storage)) { schedule(1000); return; }
          if (!(claimRemote?.entities instanceof Map) ||
              (claimRemote.profileId !== null && claimRemote.profileId !== claim.profileId) ||
              (claimRemote.profileId === null && (claimRemote.accountSchemaVersion !== null || claimRemote.entities.size)) ||
              (claimRemote.profileId && (claimRemote.accountSchemaVersion !== ACCOUNT_SYNC_SCHEMA ||
                [...claimRemote.entities.values()].some(record => record?.syncSchemaVersion !== ACCOUNT_SYNC_SCHEMA)))) {
            show({ state: 'needs-attention', category: 'account-identity-conflict' }); return;
          }
          ensureAccountSyncLedger(storage, claim.profileId, { accountUid: expectedUid });
          clearFirstRunAccountClaim(storage, expectedUid, claim.profileId);
        }
        const result = await syncAccountOnce({
          storage, local: snapshot, accountUid: expectedUid, newlyCreatedAnonymous, cloud: adapter || { async read() { throw Object.assign(new Error('Offline'), { code: 'auth-unavailable' }); } },
          checkpoint: () => checkpointCurrentLocalState(storage, hydrateStoredState),
          isCurrent: () => sameAccount() && isLocalSyncSnapshotCurrent(snapshot, storage),
          isAccountCurrent: sameAccount,
          commitRemote: async merged => {
            const isCurrent = () => sameAccount() && isLocalSyncSnapshotCurrent(snapshot, storage) && matchesSavedSyncState(snapshot, latest.current.state);
            if (!isCurrent()) return false;
            await stageIndexedWorkouts(storage, merged.workouts, { isCurrent });
            if (!isCurrent()) return false;
            if (!saveState(merged, { reason: 'cloud-reconcile', expectedGeneration: snapshot.generation })) return false;
            latest.current.update(() => merged, { persistedState: merged, planVersion: false });
            return true;
          },
        });
        if (!sameAccount()) {
          finishRetry({ state: 'auth-unavailable', category: 'account-changed' });
          return;
        }
        show(result);
        if (['offline', 'auth-unavailable'].includes(result.state)) {
          failures++;
          try { updateAccountSyncLedger(storage, snapshot.state.profile.id, current => ({ ...current, failureCount: failures, retryAfter: new Date(Date.now() + retryDelay(failures)).toISOString() })); } catch { /* Status remains local-only. */ }
          schedule(retryDelay(failures));
        } else if (result.state === 'retry' || result.state === 'syncing') {
          failures = 0; schedule(result.category === 'remote-applied' ? 1000 : 2000);
        } else if (result.state === 'synced') failures = 0;
      } catch (error) { show({ state: 'needs-attention', category: accountSyncIssueCode(error, 'sync-unexpected') }); }
      finally { running = false; if (rerun) { rerun = false; schedule(1000); } }
    };
    const saved = subscribeLocalStateSaved(event => {
      if (event.profileId === latest.current.state.profile.id) {
        show({ state: 'syncing' });
        schedule(retryPending ? 0 : INITIAL_DEBOUNCE_MS);
      }
    });
    const foreground = () => { if (document.visibilityState === 'visible') schedule(0); };
    const online = () => schedule(0);
    window.addEventListener('online', online);
    window.addEventListener('focus', online);
    document.addEventListener('visibilitychange', foreground);
    (async () => {
      try {
        const client = await getFirebaseSyncClient();
        if (!client || closed) return;
        clientRef.current = client;
        const cloud = createFirebaseSyncAdapter(client);
        adapter = { ...cloud, read: uid => readAccountCloudWithDeadline(() => cloud.read(uid)) };
        authUnsubscribe = client.authApi.onAuthStateChanged(client.auth, user => {
          if (closed || accountActions.current.busy || user?.uid !== client.auth.currentUser?.uid
            || storage.getItem(PROFILE_SWITCHING_KEY) === 'true') return;
          uid = user?.uid || null;
          const bound = (() => { try { return readAccountSyncLedger(storage, latest.current.state.profile.id)?.accountUid; } catch { return null; } })();
          if (bound && user?.uid && bound !== user.uid) {
            try { storage.setItem(ACCOUNT_SIGNED_OUT_KEY, 'true'); } catch { /* Keep this mount locked even if storage is unavailable. */ }
            finishRetry({ state: 'needs-attention', category: 'account-identity-conflict' });
            setSync(current => ({ ...current, state: 'needs-attention', category: 'account-identity-conflict', locked: true }));
          }
          else if (canSync && user?.uid && storage.getItem(ACCOUNT_SIGNED_OUT_KEY) !== 'true') schedule(0);
          else if (canSync) show({ state: 'auth-unavailable' });
        });
        if (canSync) {
          try { await ensureIdentity(); }
          catch (error) { show({ state: error?.code === 'auth/network-request-failed' ? 'offline' : 'needs-attention', category: accountSyncIssueCode(error, 'auth-unavailable') }); }
          if (!closed) schedule(0);
        } else {
          const claim = readFirstRunAccountClaim(storage);
          show({ state: claim?.uid === client.auth.currentUser?.uid && claim?.profileId === latest.current.state.profile.id
            ? 'signed-in-new-account' : 'recovery-available' });
        }
      } catch { show({ state: 'needs-attention', category: 'auth-unavailable' }); }
    })();
    schedule(0);
    return () => {
      closed = true; clearTimeout(timer); clearTimeout(retryFeedbackTimer); saved(); authUnsubscribe?.();
      clientRef.current = null;
      scheduleRef.current = null;
      requestSyncRef.current = null;
      window.removeEventListener('online', online);
      window.removeEventListener('focus', online);
      document.removeEventListener('visibilitychange', foreground);
    };
  }, [state.profile.onboardingComplete, state.profile.id]);
  const separate = hasSavedParent(activeProfileSlot());
  let canSecure = false;
  try {
    const user = clientRef.current?.auth.currentUser;
    canSecure = Boolean(state.profile.onboardingComplete && !persistenceFailed && !sync.locked && user?.isAnonymous
      && readAccountSyncLedger(globalThis.localStorage, state.profile.id)?.accountUid === user.uid
      && globalThis.localStorage.getItem(ACCOUNT_SIGNED_OUT_KEY) !== 'true'
      && globalThis.localStorage.getItem(PROFILE_SWITCHING_KEY) !== 'true');
  } catch { /* Unreadable local account metadata cannot authorize linking. */ }
  const accountUser=clientRef.current?.auth.currentUser;
  const linkedProvider = accountUser?.providerData?.[0]?.providerId || 'google.com';
  const hasPassword=Boolean(accountUser?.providerData?.some(provider=>provider.providerId==='password'));
  const hasGoogle=Boolean(accountUser?.providerData?.some(provider=>provider.providerId==='google.com'));
  let canAddPassword=false;
  try {canAddPassword=Boolean(safelyConfigured() && availableAccountProviders().includes('password') && state.profile.onboardingComplete &&
    !persistenceFailed && !sync.locked && canAddGoogleAccountPassword(accountUser) &&
    readAccountSyncLedger(globalThis.localStorage,state.profile.id)?.accountUid===accountUser.uid &&
    globalThis.localStorage.getItem(ACCOUNT_SIGNED_OUT_KEY)!=='true' && globalThis.localStorage.getItem(PROFILE_SWITCHING_KEY)!=='true');}catch{/* Fail closed. */}
  const retrySync = sync.linked && !sync.locked && state.profile.onboardingComplete ? requestSyncRef.current : undefined;
  const canDelete=()=>{
    try{return Boolean(accountUser?.uid&&!sync.locked&&!latest.current.persistenceFailed&&
      !latest.current.state.activeWorkout&&!latest.current.state.activeOptionalSession&&
      latest.current.state.profile.id===state.profile.id&&clientRef.current?.auth.currentUser?.uid===accountUser.uid&&
      !isDeletedProfile(state.profile.id)&&readAccountSyncLedger(localStorage,state.profile.id)?.accountUid===accountUser.uid&&
      localStorage.getItem(PROFILE_SWITCHING_KEY)!=='true'&&localStorage.getItem(ACCOUNT_SIGNED_OUT_KEY)!=='true');}
    catch{return false;}
  };
  const deleteOwnAccount=password=>accountAction(current=>deleteAccount({client:clientRef.current,user:accountUser,profileId:state.profile.id,password,current:()=>current()&&canDelete()}));
  return { ...sync,...(canDelete()&&{deleteOwnAccount,deletionProvider:deletionProvider(accountUser)}), retryAttempt, retrySync, providerName: hasGoogle&&hasPassword?'Google & Email':accountProviderName(linkedProvider), hasPassword, canAddPassword, addPassword, confirmPasswordAccount,
    emailVerified:accountUser?.emailVerified===true, providers: availableAccountProviders(),
    accountCreatedAt:sync.linked && !accountUser?.isAnonymous ? accountUser?.metadata?.creationTime || null : null,
    enabled: safelyConfigured(), separate, canSecure, secureWithGoogle, secureWithProvider, signOutAccount, signInToThisDevice, signInWithAnotherAccount,
    useSeparateProfile, switchToSavedProfile, signInFirstRunWithGoogle, signInFirstRunWithProvider, detachFirstRunAccountAfterBackup,
    registerWithEmail,getRegistrationPasswordRequirements,signInFirstRunWithEmail,signInToThisDeviceWithEmail,signInWithAnotherEmail,resetPasswordWithEmail,verifyEmail,refreshEmailVerification };
}
