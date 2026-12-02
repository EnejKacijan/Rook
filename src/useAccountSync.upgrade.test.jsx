import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach,expect,it,vi} from 'vitest';
import {createReturningUserFixture} from './demoFixture.js';
import {hydrateStoredState,saveState,serializeState,startWorkout} from './domain.js';
import {readLocalState,PRIMARY_KEY} from './localStateStorage.js';
import {ensureAccountSyncLedger,readAccountSyncLedger,updateAccountSyncLedger} from './accountSyncOutbox.js';
import {planSyncReconciliation,syncEntities} from './accountSyncModel.js';
import {resolveAccountStartup} from './accountStartup.js';
import {saveWorkoutTemplate,templateDraft} from './savedWorkouts.js';
import {applyFlexibleWeek,missedFlexibleSessions,proposeFlexibleWeek} from './flexibleWeek.js';
import {createCustomExercise} from './customExercises.js';
import {useAccountSync} from './useAccountSync.js';
import {ACCOUNT_CLOUD_READ_TIMEOUT_MS} from './accountSyncTiming.js';
import {authenticateEmailAccount} from './emailAccountAuth.js';

const firebase=vi.hoisted(()=>({client:null,cloud:null,link:vi.fn()}));
vi.mock('./firebaseSyncClient.js',()=>({
  firebaseConfigurationStatus:()=> 'ready',
  firebaseConfigured:()=>true,
  getFirebaseSyncClient:async()=>firebase.client,
  createFirebaseSyncAdapter:()=>firebase.cloud,
  resolveFirebaseIdentity:async client=>({user:client.auth.currentUser,created:false}),
  linkGoogleAnonymousAccount:(...args)=>firebase.link(...args),
  linkProviderAnonymousAccount:(...args)=>firebase.link(...args),
}));

globalThis.IS_REACT_ACT_ENVIRONMENT=true;
let root,host;
afterEach(()=>{
  if(root)act(()=>root.unmount());
  host?.remove();root=null;host=null;
  localStorage.clear();
  firebase.client=null;firebase.cloud=null;firebase.link.mockReset();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

function cloud() {
  let profileId=null,offline=true;
  const entities=new Map(),writes=[];
  return {
    entities,writes,
    setOnline:()=>{offline=false;},
    async read(){
      if(offline)throw Object.assign(new Error('Firestore offline'),{code:'unavailable'});
      return {profileId,accountSchemaVersion:profileId?1:null,entities:new Map(entities)};
    },
    async establish(uid,id){if(profileId&&profileId!==id)throw Error('Lineage conflict');profileId=id;},
    async write(uid,id,proposal,mutationId){
      if(profileId!==id)throw Error('Lineage conflict');
      const prior=entities.get(proposal.key);
      if(prior?.lastMutationId===mutationId)return prior;
      const record={syncSchemaVersion:1,profileId:id,domain:proposal.entity?.domain||proposal.key.split(':')[0],
        entityId:proposal.entity?.entityId||JSON.parse(proposal.key.slice(proposal.key.indexOf(':')+1)),
        ordinal:proposal.entity?.ordinal??prior?.ordinal??null,revision:(prior?.revision||0)+1,
        lastMutationId:mutationId,deleted:proposal.operation==='delete',digest:proposal.operation==='delete'?null:proposal.entity.digest,
        value:proposal.operation==='delete'?null:proposal.entity.value};
      entities.set(proposal.key,record);writes.push(proposal.key);return record;
    },
  };
}

function memoryStorage(){
  const values=new Map();
  return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),
    removeItem:key=>values.delete(key),get length(){return values.size;},key:index=>[...values.keys()][index]??null};
}

async function waitForState(read,expected,timeout=3000) {
  const until=Date.now()+timeout;
  while(Date.now()<until){
    await act(async()=>{await new Promise(resolve=>setTimeout(resolve,25));});
    if(read().state===expected)return;
  }
  throw new Error(`Expected ${expected}; got ${JSON.stringify({state:read().state,category:read().category,pendingCount:read().pendingCount})}`);
}

it('upgrades a populated local profile in place while Firestore is offline, then backs it up once and reloads',async()=>{
  localStorage.clear();
  // Keep the historical fixture independent of the date the suite is run.
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-01T12:00:00'));
  let state=createReturningUserFixture(1);
  vi.useRealTimers();
  state.program.trainingBlock.startDate='2026-09-28';
  state.program.createdAt='2026-09-28T00:00:00';
  const missed=missedFlexibleSessions(state,'2026-10-01');
  expect(missed.length).toBeGreaterThan(0);
  const proposal=proposeFlexibleWeek(state,{mode:'move',sessionId:missed[0].logicalSessionId,toDate:'2026-10-02'},'2026-10-01');
  expect(proposal.status).toBe('ready');
  state=applyFlexibleWeek(state,proposal).state;
  state=saveWorkoutTemplate(state,{...templateDraft(state.workouts[0],state),name:'My saved workout'},{id:'saved-workout-id'});
  expect(createCustomExercise(state,{id:'custom-exercise-id',name:'My cable station',equipment:['cables'],primaryMuscle:'back'}).status).toBe('created');
  state.workouts[0].photoId='local-photo-id';
  state.activeWorkout=startWorkout(state,state.program.days[0]);
  state.profile.units='lb';
  state.profile.restTimerNotificationsEnabled=true;
  state.dataSafety.lastBackupCreatedAt='2026-09-28T12:00:00.000Z';
  state=hydrateStoredState(state);
  expect(saveState(state,{storage:localStorage,reason:'existing-profile-test'})).toBe(true);
  const before=readLocalState(localStorage,hydrateStoredState).state,raw=localStorage.getItem(PRIMARY_KEY),profileId=state.profile.id;
  expect(serializeState(state)).toBe(raw);
  ensureAccountSyncLedger(localStorage,profileId,{accountUid:'anonymous-uid'});
  firebase.client={auth:{currentUser:{uid:'anonymous-uid',isAnonymous:true}},
    authApi:{onAuthStateChanged:()=>()=>{}}};
  firebase.cloud=cloud();
  firebase.link.mockImplementation(async client=>{
    const user={uid:client.auth.currentUser.uid,isAnonymous:false,email:'owner@example.com'};
    client.auth.currentUser=user;
    return {status:'linked',uid:user.uid,user};
  });
  let current;
  const Harness=()=>{current=useAccountSync({state,update:vi.fn(),persistenceFailed:false});return null;};
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
  await act(async()=>root.render(<Harness/>));
  await waitForState(()=>current,'offline');
  expect(current.canSecure).toBe(true);
  let result;
  await act(async()=>{result=await current.secureWithGoogle();});
  expect(result).toMatchObject({status:'linked',uid:'anonymous-uid'});
  expect(firebase.link).toHaveBeenCalledOnce();
  expect(localStorage.getItem(PRIMARY_KEY)).toBe(raw);
  expect(readLocalState(localStorage,hydrateStoredState).state).toEqual(before);
  expect(current.linked).toBe(true);
  await waitForState(()=>current,'offline');
  firebase.cloud.setOnline();
  await act(async()=>window.dispatchEvent(new Event('online')));
  await waitForState(()=>current,'synced',5000);
  expect(current.pendingCount).toBe(0);
  expect(firebase.cloud.entities.size).toBe(syncEntities(before).size);
  expect([...firebase.cloud.entities.values()].filter(item=>item.domain==='workouts').every(item=>!('photoId' in item.value))).toBe(true);
  expect(new Set(firebase.cloud.writes).size).toBe(firebase.cloud.writes.length);
  expect(readAccountSyncLedger(localStorage,profileId)).toMatchObject({accountUid:'anonymous-uid',pending:[]});
  expect(planSyncReconciliation({localEntities:syncEntities(before),cloudEntities:firebase.cloud.entities,
    acknowledged:new Map(Object.entries(readAccountSyncLedger(localStorage,profileId).acknowledged))}).blocked).toEqual([]);
  expect(readLocalState(localStorage,hydrateStoredState).state).toEqual(before);
  const cleanDevice=memoryStorage();
  const fresh=await resolveAccountStartup({status:'empty'}, {
    storage:cleanDevice,configured:()=>true,getClient:async()=>firebase.client,getAdapter:()=>firebase.cloud,
    resolveIdentity:async()=>({user:firebase.client.auth.currentUser,created:false}),
    readLocal:store=>readLocalState(store,hydrateStoredState),
    save:(next,options)=>saveState(next,{...options,storage:cleanDevice}),
  });
  expect(fresh.status).toBe('ready');
  expect(fresh.state.profile.id).toBe(profileId);
  expect(fresh.state.profile.onboardingComplete).toBe(true);
  expect(fresh.state.program.id).toBe(before.program.id);
  expect(fresh.state.flexibleWeek).toEqual(before.flexibleWeek);
  expect(fresh.state.activeWorkout.id).toBe(before.activeWorkout.id);
  expect(fresh.state.workouts.map(item=>item.id)).toEqual(before.workouts.map(item=>item.id));
  expect(fresh.state.savedWorkoutTemplates.map(item=>item.id)).toEqual(['saved-workout-id']);
  expect(fresh.state.customExercises.map(item=>item.id)).toEqual(['custom-exercise-id']);
  expect(fresh.state.workouts[0].photoId).toBeUndefined();
  await act(async()=>root.unmount());root=null;
  root=createRoot(host);
  await act(async()=>root.render(<Harness/>));
  await waitForState(()=>current,'synced',5000);
  expect(firebase.cloud.writes.length).toBe(firebase.cloud.entities.size);
  const after=readLocalState(localStorage,hydrateStoredState).state;
  expect(after.profile.id).toBe(profileId);
  expect(after.program).toEqual(before.program);
  expect(after.flexibleWeek).toEqual(before.flexibleWeek);
  expect(after.activeWorkout).toEqual(before.activeWorkout);
  expect(after.workouts.map(item=>item.id)).toEqual(before.workouts.map(item=>item.id));
  expect(after.savedWorkoutTemplates.map(item=>item.id)).toEqual(['saved-workout-id']);
  expect(after.customExercises.map(item=>item.id)).toEqual(['custom-exercise-id']);
  expect(after.workouts[0].photoId).toBe('local-photo-id');
  expect(after.profile).toEqual(before.profile);
  expect(after.profile.onboardingComplete).toBe(true);
});

async function openLocalAccount(link,{google=false,weeks=0}={}){
  localStorage.clear();
  const state=hydrateStoredState(createReturningUserFixture(weeks));
  expect(saveState(state,{storage:localStorage,reason:'existing-profile-test'})).toBe(true);
  const raw=localStorage.getItem(PRIMARY_KEY);
  ensureAccountSyncLedger(localStorage,state.profile.id,{accountUid:'anonymous-uid'});
  firebase.client={auth:{currentUser:google?{uid:'anonymous-uid',isAnonymous:false,email:'owner@example.test',emailVerified:true,providerData:[{providerId:'google.com'}]}:{uid:'anonymous-uid',isAnonymous:true}},authApi:{onAuthStateChanged:()=>()=>{}}};
  firebase.cloud=cloud();firebase.link.mockImplementation(link);
  let current;
  const Harness=()=>{current=useAccountSync({state,update:vi.fn(),persistenceFailed:false});return null;};
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
  await act(async()=>root.render(<Harness/>));
  await waitForState(()=>current,'offline');
  return {sync:()=>current,raw,state};
}

it('adds a password to a populated Google account and restores the same workouts after email sign-in on a clean device',async()=>{
  vi.stubEnv('VITE_ROOK_EMAIL_PASSWORD_ROLLOUT','true');
  const {sync,raw,state}=await openLocalAccount(async()=>{},{google:true,weeks:1}),client=firebase.client;
  const owner=client.auth.currentUser,ledgerBefore=localStorage.getItem('rook-account-sync-ledger-v1');
  expect(state.workouts.length).toBeGreaterThan(0);expect(sync().canAddPassword).toBe(true);
  client.authApi.EmailAuthProvider={credential:(email,password)=>({email,password,providerId:'password'})};
  client.authApi.linkWithCredential=vi.fn(async user=>({user:client.auth.currentUser={...user,providerData:[...user.providerData,{providerId:'password'}]}}));
  client.authApi.createUserWithEmailAndPassword=vi.fn();
  await act(async()=>expect(await sync().addPassword({password:'Synthetic linked password 8'})).toMatchObject({status:'password-added',uid:owner.uid}));
  expect(sync().hasPassword).toBe(true);expect(sync().canAddPassword).toBe(false);expect(sync().providerName).toBe('Google & Email');
  expect(client.authApi.createUserWithEmailAndPassword).not.toHaveBeenCalled();expect(firebase.link).not.toHaveBeenCalled();
  expect(localStorage.getItem(PRIMARY_KEY)).toBe(raw);expect(localStorage.getItem('rook-account-sync-ledger-v1')).toBe(ledgerBefore);
  for(let i=0;i<localStorage.length;i++)expect(localStorage.getItem(localStorage.key(i))).not.toContain('Synthetic linked password 8');
  firebase.cloud.setOnline();await act(async()=>window.dispatchEvent(new Event('online')));await waitForState(()=>sync(),'synced',5000);
  expect(readAccountSyncLedger(localStorage,state.profile.id).accountUid).toBe(owner.uid);
  const linkedUser=client.auth.currentUser;client.auth.currentUser=null;
  client.authApi.signInWithEmailAndPassword=vi.fn(async(auth,email,password)=>{
    expect(email).toBe(owner.email);expect(password).toBe('Synthetic linked password 8');return {user:auth.currentUser=linkedUser};
  });
  const signedIn=await authenticateEmailAccount(client,{email:owner.email,password:'Synthetic linked password 8'});
  expect(signedIn.user.uid).toBe(owner.uid);
  const cleanDevice=memoryStorage(),restored=await resolveAccountStartup({status:'empty'},{
    storage:cleanDevice,configured:()=>true,getClient:async()=>client,getAdapter:()=>firebase.cloud,
    resolveIdentity:async()=>({user:client.auth.currentUser,created:false}),
    readLocal:store=>readLocalState(store,hydrateStoredState),save:(next,options)=>saveState(next,{...options,storage:cleanDevice}),
  });
  expect(restored.status).toBe('ready');expect(restored.state.profile.id).toBe(state.profile.id);
  expect(restored.state.program).toEqual(state.program);expect(restored.state.workouts).toEqual(state.workouts);
  expect(readAccountSyncLedger(cleanDevice,state.profile.id).accountUid).toBe(owner.uid);
});

it('blocks password enrollment when local account ownership or the rollout does not match',async()=>{
  vi.stubEnv('VITE_ROOK_EMAIL_PASSWORD_ROLLOUT','true');
  const {sync,raw}=await openLocalAccount(async()=>{},{google:true}),client=firebase.client;
  client.authApi.linkWithCredential=vi.fn();
  const ledger=JSON.parse(localStorage.getItem('rook-account-sync-ledger-v1'));ledger.accountUid='different-owner';localStorage.setItem('rook-account-sync-ledger-v1',JSON.stringify(ledger));
  await expect(sync().addPassword({password:'Synthetic linked password 8'})).rejects.toThrow('Reopen');
  expect(client.authApi.linkWithCredential).not.toHaveBeenCalled();expect(localStorage.getItem(PRIMARY_KEY)).toBe(raw);
  ledger.accountUid=client.auth.currentUser.uid;localStorage.setItem('rook-account-sync-ledger-v1',JSON.stringify(ledger));
  vi.stubEnv('VITE_ROOK_EMAIL_PASSWORD_ROLLOUT','false');
  await expect(sync().addPassword({password:'Synthetic linked password 8'})).rejects.toThrow('Reopen');expect(client.authApi.linkWithCredential).not.toHaveBeenCalled();
});

it('preserves Google ownership and stored training after a recent-login rejection, Google confirmation, and retry',async()=>{
  vi.stubEnv('VITE_ROOK_EMAIL_PASSWORD_ROLLOUT','true');
  const {sync,raw,state}=await openLocalAccount(async()=>{},{google:true,weeks:1}),client=firebase.client;
  client.authApi.EmailAuthProvider={credential:(email,password)=>({email,password,providerId:'password'})};
  client.authApi.GoogleAuthProvider=class {setCustomParameters(){}};
  client.authApi.reauthenticateWithPopup=vi.fn(async user=>({user}));
  client.authApi.linkWithCredential=vi.fn().mockRejectedValueOnce({code:'auth/requires-recent-login'})
    .mockImplementationOnce(async user=>({user:client.auth.currentUser={...user,providerData:[...user.providerData,{providerId:'password'}]}}));
  await act(async()=>expect(sync().addPassword({password:'Synthetic linked password 8'})).rejects.toMatchObject({code:'auth/requires-recent-login'}));
  expect(localStorage.getItem(PRIMARY_KEY)).toBe(raw);expect(sync().canAddPassword).toBe(true);
  await act(async()=>sync().confirmPasswordAccount());await act(async()=>sync().addPassword({password:'Synthetic linked password 8'}));
  expect(sync().hasPassword).toBe(true);expect(localStorage.getItem(PRIMARY_KEY)).toBe(raw);
  expect(readAccountSyncLedger(localStorage,state.profile.id).accountUid).toBe(client.auth.currentUser.uid);
});

it('registers email in place, verifies it and refreshes the Firebase token without changing training data',async()=>{
  const {sync,raw,state}=await openLocalAccount(async()=>{}),client=firebase.client;
  client.authApi.EmailAuthProvider={credential:(email,password)=>({email,password,providerId:'password'})};
  client.authApi.linkWithCredential=vi.fn(async before=>({user:client.auth.currentUser={...before,isAnonymous:false,email:'synthetic@example.test',emailVerified:false,providerData:[{providerId:'password'}],getIdToken:vi.fn(async()=> 'refreshed-token')}}));
  client.authApi.sendEmailVerification=vi.fn(async()=>{});client.authApi.reload=vi.fn(async user=>{user.emailVerified=true;});
  await act(async()=>expect(await sync().registerWithEmail({email:'synthetic@example.test',password:'synthetic-password-8'})).toMatchObject({status:'linked',uid:'anonymous-uid'}));
  expect(sync().providerName).toBe('Email');expect(sync().emailVerified).toBe(false);
  await act(async()=>sync().verifyEmail());expect(client.authApi.sendEmailVerification).toHaveBeenCalledWith(client.auth.currentUser);
  await act(async()=>expect(await sync().refreshEmailVerification()).toEqual({verified:true}));
  expect(sync().emailVerified).toBe(true);expect(client.auth.currentUser.getIdToken).toHaveBeenCalledWith(true);
  expect(localStorage.getItem(PRIMARY_KEY)).toBe(raw);expect(localStorage.getItem(PRIMARY_KEY)).not.toContain('synthetic-password-8');
  expect(readAccountSyncLedger(localStorage,state.profile.id).accountUid).toBe('anonymous-uid');expect(firebase.link).not.toHaveBeenCalled();
});
it('keeps email registration collisions separate from the existing local anonymous profile',async()=>{
  const {sync,raw}=await openLocalAccount(async()=>{}),client=firebase.client;
  client.authApi.EmailAuthProvider={credential:()=>({providerId:'password'})};client.authApi.linkWithCredential=vi.fn(async()=>{throw {code:'auth/email-already-in-use'};});
  await act(async()=>expect(await sync().registerWithEmail({email:'synthetic@example.test',password:'synthetic-password-8'})).toMatchObject({status:'existing-account-conflict'}));
  expect(client.auth.currentUser).toMatchObject({uid:'anonymous-uid',isAnonymous:true});expect(localStorage.getItem(PRIMARY_KEY)).toBe(raw);expect(sync().linked).toBe(false);
});

it('keeps the same local account after popup cancellation or provider failure',async()=>{
  const {sync,raw,state}=await openLocalAccount(async()=>{throw Object.assign(new Error('Canceled'),{code:'auth/popup-closed-by-user'});});
  await expect(sync().secureWithGoogle()).rejects.toMatchObject({code:'auth/popup-closed-by-user'});
  firebase.link.mockImplementationOnce(async()=>{throw Object.assign(new Error('Network'),{code:'auth/network-request-failed'});});
  await expect(sync().secureWithGoogle()).rejects.toMatchObject({code:'auth/network-request-failed'});
  expect(localStorage.getItem(PRIMARY_KEY)).toBe(raw);
  expect(readLocalState(localStorage,hydrateStoredState).state.profile.id).toBe(state.profile.id);
  expect(firebase.client.auth.currentUser).toMatchObject({uid:'anonymous-uid',isAnonymous:true});
  expect(sync().canSecure).toBe(true);
});

it('does not merge an already-used Google credential, and a different account can retry',async()=>{
  const {sync,raw,state}=await openLocalAccount(async()=>({status:'existing-account-conflict',uid:'anonymous-uid'}));
  expect(await sync().secureWithGoogle()).toMatchObject({status:'existing-account-conflict'});
  expect(sync().linked).toBe(false);
  expect(localStorage.getItem(PRIMARY_KEY)).toBe(raw);
  firebase.link.mockImplementationOnce(async client=>{
    client.auth.currentUser={uid:'anonymous-uid',isAnonymous:false,email:'another@example.com'};
    return {status:'linked',uid:'anonymous-uid',user:client.auth.currentUser};
  });
  await act(async()=>expect(await sync().secureWithGoogle()).toMatchObject({status:'linked'}));
  expect(sync().linked).toBe(true);
  expect(readLocalState(localStorage,hydrateStoredState).state.profile.id).toBe(state.profile.id);
});

it('rejects a stale provider callback and prevents rapid duplicate account actions',async()=>{
  let resolveLink;
  const {sync,raw}=await openLocalAccount(()=>new Promise(resolve=>{resolveLink=resolve;}));
  const first=sync().secureWithGoogle();
  await expect(sync().secureWithGoogle()).rejects.toThrow(/current account action/);
  expect(firebase.link).toHaveBeenCalledOnce();
  firebase.client.auth.currentUser={uid:'different-uid',isAnonymous:false};
  resolveLink({status:'linked',uid:'anonymous-uid',user:{uid:'anonymous-uid',isAnonymous:false}});
  await expect(first).rejects.toThrow(/Account changed during linking/);
  expect(localStorage.getItem(PRIMARY_KEY)).toBe(raw);
  expect(sync().linked).toBe(false);
});

it('keeps the saved profile after reload interrupts a pending provider callback',async()=>{
  let resolveLink;
  const {sync,raw,state}=await openLocalAccount(()=>new Promise(resolve=>{resolveLink=resolve;}));
  const pending=sync().secureWithGoogle();
  await act(async()=>root.unmount());root=null;
  firebase.client.auth.currentUser={uid:'anonymous-uid',isAnonymous:false,email:'owner@example.com'};
  resolveLink({status:'linked',uid:'anonymous-uid',user:firebase.client.auth.currentUser});
  await expect(pending).rejects.toThrow(/Account changed during linking/);
  expect(localStorage.getItem(PRIMARY_KEY)).toBe(raw);
  expect(readLocalState(localStorage,hydrateStoredState).state.profile.id).toBe(state.profile.id);
  const startup=await resolveAccountStartup(readLocalState(localStorage,hydrateStoredState),{storage:localStorage});
  expect(startup.status).toBe('ready');
  expect(startup.state.profile.onboardingComplete).toBe(true);
});

it('never starts Google linking from an unreadable local profile',async()=>{
  const {sync}=await openLocalAccount(async()=>({status:'linked'}));
  localStorage.setItem(PRIMARY_KEY,'{invalid');
  await expect(sync().secureWithGoogle()).rejects.toThrow();
  expect(firebase.link).not.toHaveBeenCalled();
  expect(localStorage.getItem(PRIMARY_KEY)).toBe('{invalid');
});

it('retains the last acknowledged sync for the signed-in account and retries immediately on request',async()=>{
  const state=hydrateStoredState(createReturningUserFixture(1));
  expect(saveState(state,{storage:localStorage,reason:'sync-retry-fixture'})).toBe(true);
  const uid='same-account', lastSuccessAt='2026-10-11T12:00:00Z';
  ensureAccountSyncLedger(localStorage,state.profile.id,{accountUid:uid});
  updateAccountSyncLedger(localStorage,state.profile.id,ledger=>({...ledger,lastSuccessAt}));
  firebase.client={auth:{currentUser:{uid,isAnonymous:false,email:'owner@example.test',providerData:[{providerId:'password'}]},authStateReady:async()=>{}},
    authApi:{onAuthStateChanged:()=>()=>{}}};
  firebase.cloud=cloud();
  let current;
  const update=vi.fn(), Harness=()=>{current=useAccountSync({state,update,persistenceFailed:false});return null;};
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
  await act(async()=>root.render(<Harness/>));
  await waitForState(()=>current,'offline');
  expect(current.lastSuccessAt).toBe(lastSuccessAt);
  firebase.cloud.setOnline();
  act(()=>current.retrySync());
  expect(current.retryAttempt?.state).toBe('syncing');
  await waitForState(()=>current,'synced');
  expect(current.retryAttempt?.state).toBe('synced');
  expect(current.pendingCount).toBe(0);
  expect(current.lastSuccessAt).not.toBe(lastSuccessAt);
});

it('retries a rejected cloud read once and preserves the local workout data',async()=>{
  const uid='same-account', state=hydrateStoredState(createReturningUserFixture(1));
  expect(saveState(state,{storage:localStorage,reason:'sync-denied-fixture'})).toBe(true);
  ensureAccountSyncLedger(localStorage,state.profile.id,{accountUid:uid});
  const read=vi.fn(async()=>{throw Object.assign(new Error('Permission denied'),{code:'permission-denied'});});
  firebase.client={auth:{currentUser:{uid,isAnonymous:false,providerData:[{providerId:'password'}]},authStateReady:async()=>{}},
    authApi:{onAuthStateChanged:()=>()=>{}}};
  firebase.cloud={...cloud(),read};
  let current;
  const update=vi.fn(), Harness=()=>{current=useAccountSync({state,update,persistenceFailed:false});return null;};
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
  await act(async()=>root.render(<Harness/>));
  await waitForState(()=>current,'needs-attention');
  expect(current.category).toBe('permission-denied');
  const initialReads=read.mock.calls.length, raw=localStorage.getItem(PRIMARY_KEY);
  act(()=>{current.retrySync();current.retrySync();});
  expect(current.retryAttempt?.state).toBe('syncing');
  await waitForState(()=>current.retryAttempt,'needs-attention');
  expect(current.retryAttempt.category).toBe('permission-denied');
  expect(read).toHaveBeenCalledTimes(initialReads+1);
  expect(firebase.cloud.writes).toEqual([]);
  expect(localStorage.getItem(PRIMARY_KEY)).toBe(raw);
});

it('syncs a valid older local snapshot when its hydrated contents match the open profile',async()=>{
  const uid='same-account', state=hydrateStoredState(createReturningUserFixture(1));
  expect(saveState(state,{storage:localStorage,reason:'sync-local-format-fixture'})).toBe(true);
  ensureAccountSyncLedger(localStorage,state.profile.id,{accountUid:uid});
  const formatted=JSON.stringify(JSON.parse(localStorage.getItem(PRIMARY_KEY)),null,2);
  expect(formatted).not.toBe(serializeState(state));
  localStorage.setItem(PRIMARY_KEY,formatted);
  firebase.client={auth:{currentUser:{uid,isAnonymous:false,providerData:[{providerId:'password'}]},authStateReady:async()=>{}},
    authApi:{onAuthStateChanged:()=>()=>{}}};
  firebase.cloud=cloud();
  firebase.cloud.setOnline();
  let current;
  const update=vi.fn(), Harness=()=>{current=useAccountSync({state,update,persistenceFailed:false});return null;};
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
  await act(async()=>root.render(<Harness/>));
  await waitForState(()=>current,'synced');
  expect(firebase.cloud.writes.length).toBeGreaterThan(0);
  expect(localStorage.getItem(PRIMARY_KEY)).toBe(formatted);
});

it('times out a stalled cloud read and completes a fresh manual retry when the connection returns',async()=>{
  const uid='same-account', state=hydrateStoredState(createReturningUserFixture(1));
  expect(saveState(state,{storage:localStorage,reason:'sync-stalled-read-fixture'})).toBe(true);
  ensureAccountSyncLedger(localStorage,state.profile.id,{accountUid:uid});
  const transport=cloud();
  const read=vi.fn(transport.read);
  firebase.client={auth:{currentUser:{uid,isAnonymous:false,providerData:[{providerId:'password'}]},authStateReady:async()=>{}},
    authApi:{onAuthStateChanged:()=>()=>{}}};
  firebase.cloud={...transport,read};
  let current;
  const update=vi.fn(), Harness=()=>{current=useAccountSync({state,update,persistenceFailed:false});return null;};
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
  await act(async()=>root.render(<Harness/>));
  await waitForState(()=>current,'offline');
  vi.useFakeTimers();
  let releaseRead;
  read.mockImplementationOnce(()=>new Promise(resolve=>{releaseRead=resolve;}));
  act(()=>current.retrySync());
  await act(async()=>vi.advanceTimersByTimeAsync(8000));
  expect(current.retryAttempt).toEqual({state:'syncing',slow:true});
  const raw=localStorage.getItem(PRIMARY_KEY);
  await act(async()=>vi.advanceTimersByTimeAsync(ACCOUNT_CLOUD_READ_TIMEOUT_MS-7999));
  expect(current.retryAttempt).toEqual({state:'offline',category:'cloud-read-timeout'});
  expect(firebase.cloud.writes).toEqual([]);
  expect(localStorage.getItem(PRIMARY_KEY)).toBe(raw);
  transport.setOnline();
  act(()=>current.retrySync());
  await act(async()=>vi.advanceTimersByTimeAsync(1));
  expect(current.retryAttempt?.state).toBe('synced');
  expect(current.pendingCount).toBe(0);
  const writes=[...firebase.cloud.writes];
  await act(async()=>releaseRead({profileId:null,accountSchemaVersion:null,entities:new Map()}));
  expect(firebase.cloud.writes).toEqual(writes);
  expect(current.state).toBe('synced');
  expect(localStorage.getItem(PRIMARY_KEY)).toBe(raw);
});
