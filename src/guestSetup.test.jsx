import React, {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {StartupBoundary} from './StartupBoundary.jsx';
import {resolveAccountStartup} from './accountStartup.js';
import {blankState, hydrateStoredState, saveState} from './domain.js';
import {INSTALL_META_KEY, JOURNAL_KEY, PRIMARY_KEY, RECOVERY_KEY, readLocalState} from './localStateStorage.js';
import {FIRST_RUN_ACCOUNT_CLAIM_KEY} from './firstRunAccountClaim.js';
import {ACTIVE_PROFILE_SLOT_KEY, PROFILE_SWITCHING_KEY, PROFILE_SWITCH_JOURNAL_KEY} from './profileSlotKeys.js';
import {ACCOUNT_SYNC_LEDGER_KEY} from './accountSyncOutbox.js';
import {syncEntities} from './accountSyncModel.js';
import {createReturningUserFixture} from './demoFixture.js';

const empty=()=>({profileId:null,accountSchemaVersion:null,entities:new Map()});
const user=()=>({uid:'guest-fixture',isAnonymous:true});
function harness(started=false){
  const values=new Map();
  const storage={
    getItem:key=>values.get(key)??null,
    setItem:vi.fn((key,value)=>values.set(key,value)),
    removeItem:vi.fn(key=>values.delete(key)),
  };
  if(started){
    const state=blankState();
    Object.assign(state.profile,{name:'Guest fixture',units:'lb',daysPerWeek:5});
    expect(saveState(state,{storage,reason:'first-run:user-confirmed'})).toBe(true);
    storage.setItem.mockClear();storage.removeItem.mockClear();
  }
  const client={auth:{currentUser:user()},authApi:{GoogleAuthProvider:class {},signInWithPopup:vi.fn()}};
  const read=vi.fn(async()=>empty());
  const options={storage,configured:()=>true,getClient:async()=>client,
    resolveIdentity:vi.fn(async()=>({user:client.auth.currentUser,created:false})),
    getAdapter:()=>({read}),save:vi.fn(),checkpoint:vi.fn(),timeoutMs:1000};
  const load=(args={})=>resolveAccountStartup(readLocalState(storage,hydrateStoredState),{...options,...args});
  const untouched=()=>{
    expect(options.save).not.toHaveBeenCalled();expect(options.checkpoint).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();expect(storage.removeItem).not.toHaveBeenCalled();
  };
  return {values,load,read,options,client,untouched};
}
const changedKeys=[PRIMARY_KEY,INSTALL_META_KEY,RECOVERY_KEY,JOURNAL_KEY,ACCOUNT_SYNC_LEDGER_KEY,
  FIRST_RUN_ACCOUNT_CLAIM_KEY,ACTIVE_PROFILE_SLOT_KEY,PROFILE_SWITCH_JOURNAL_KEY,
  PROFILE_SWITCHING_KEY,'rook-account-signed-out-v1'];
const block=result=>{
  expect(['error','account-recovery']).toContain(result.status);
  expect(result.firstRunVerified).not.toBe(true);
  expect(result.guestChoice).toBeUndefined();
};

describe.each([false,true])('returning guest with local setup = %s',started=>{
  it('rechecks the same guest and returns the original setup without an implicit save',async()=>{
    const h=harness(started),before=new Map(h.values);
    const screen=await h.load();
    expect(screen).toMatchObject({status:'guest-setup',verifiedEmpty:true,setupAlreadyStarted:started});
    const result=await h.load({guestChoice:screen.guestChoice});
    expect(result).toMatchObject({status:started?'ready':'empty',firstRunVerified:true,accountUid:user().uid});
    if(started)expect(result.state.profile).toMatchObject({name:'Guest fixture',units:'lb',daysPerWeek:5});
    expect(h.read).toHaveBeenCalledTimes(2);
    expect(h.options.resolveIdentity).toHaveBeenLastCalledWith(h.client,{allowAnonymous:false});
    expect(h.values).toEqual(before);h.untouched();
  });
  it.each(changedKeys)('will not continue with a different stored %s',async key=>{
    const h=harness(started),screen=await h.load();
    h.values.set(key,'true');
    const before=new Map(h.values);
    block(await h.load({guestChoice:screen.guestChoice}));
    expect(h.values).toEqual(before);h.untouched();
  });
  it.each(changedKeys)('stops if %s changes during the network read',async key=>{
    const h=harness(started),screen=await h.load();
    h.read.mockImplementationOnce(async()=>{h.values.set(key,'changed');return empty();});
    block(await h.load({guestChoice:screen.guestChoice}));
    expect(h.values.get(key)).toBe('changed');h.untouched();
  });
  it.each([
    ['signed out',null],['different guest',{...user(),uid:'other'}],
    ['linked during setup',{...user(),isAnonymous:false}],['unknown provider',{uid:user().uid}],
  ])('does not continue when the identity is %s',async(_,nextUser)=>{
    const h=harness(started),screen=await h.load();
    h.client.auth.currentUser=nextUser;
    block(await h.load({guestChoice:screen.guestChoice}));h.untouched();
  });
  it.each(['change uid','link','sign out'])('detects an in-flight identity change (%s)',async which=>{
    const h=harness(started),screen=await h.load();
    h.read.mockImplementationOnce(async()=>{
      if(which==='change uid')h.client.auth.currentUser.uid='changed';
      if(which==='link')h.client.auth.currentUser.isAnonymous=false;
      if(which==='sign out')h.client.auth.currentUser=null;
      return empty();
    });
    block(await h.load({guestChoice:screen.guestChoice}));h.untouched();
  });
  it('stops when the cloud gains training history between the two checks',async()=>{
    const h=harness(started),screen=await h.load(),s=createReturningUserFixture(2);
    const entities=new Map([...syncEntities(s)].map(([k,e])=>[k,{...e,profileId:s.profile.id,syncSchemaVersion:1,revision:1,deleted:false}]));
    const remote={profileId:s.profile.id,accountSchemaVersion:1,entities};
    h.read.mockResolvedValueOnce(remote);
    const result=await h.load({guestChoice:screen.guestChoice});
    block(result);expect(result.cloudFound).toBe(true);h.untouched();
  });
  it.each(['offline','timeout','bad response','orphan','future schema','empty document','config off'])('preserves local storage on %s',async reason=>{
    const h=harness(started),screen=await h.load(),before=new Map(h.values);
    if(reason==='offline')h.read.mockRejectedValueOnce(Error('offline'));
    if(reason==='timeout'){h.options.timeoutMs=10;h.read.mockImplementationOnce(()=>new Promise(()=>{}));}
    if(reason==='bad response')h.read.mockResolvedValueOnce({profileId:null,entities:[]});
    if(reason==='orphan')h.read.mockResolvedValueOnce({...empty(),entities:new Map([['history',{syncSchemaVersion:1}]])});
    if(reason==='future schema')h.read.mockResolvedValueOnce({...empty(),profileId:'a',accountSchemaVersion:999});
    if(reason==='empty document')h.read.mockResolvedValueOnce({...empty(),profileId:'a',accountSchemaVersion:1});
    if(reason==='config off')h.options.configured=()=>false;
    block(await h.load({guestChoice:screen.guestChoice}));
    expect(h.values).toEqual(before);h.untouched();
  });
});

globalThis.IS_REACT_ACT_ENVIRONMENT=true;
let root,host;
afterEach(()=>{if(root)act(()=>root.unmount());root=null;host?.remove();vi.restoreAllMocks();});
const mount=async(load,renderImport)=>{
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
  const mounted=vi.fn(s=><p>{s.state?.profile?.name||'First run'}</p>);
  await act(async()=>root.render(<React.StrictMode><StartupBoundary load={load} renderImport={renderImport}>{mounted}</StartupBoundary></React.StrictMode>));
  return mounted;
};
const button=label=>[...host.querySelectorAll('button')].find(el=>el.textContent.trim()===label);
const click=label=>act(async()=>button(label).click());
it.each([false,true])('provides a normal guest choice without a warning (setup=%s)',async started=>{
  const h=harness(started), mounted=await mount(h.load);
  expect(host.querySelector('[role=alert]')).toBeNull();
  expect(host.textContent).not.toMatch(/couldn’t check|TRY AGAIN|START OVER|DELETE DATA/);
  expect(button('RESTORE WITH GOOGLE')).toBeTruthy();
  expect(mounted).not.toHaveBeenCalled();
  await click(started?'CONTINUE SETUP':'CONTINUE AS GUEST');
  expect(host.textContent).toContain(started?'Guest fixture':'First run');
  expect(h.read).toHaveBeenCalledTimes(2);h.untouched();
});
it('keeps a genuine failure visible until the user checks again, without reusing the choice',async()=>{
  const h=harness(true),mounted=await mount(h.load);
  h.read.mockRejectedValueOnce(Error('offline'));
  await click('CONTINUE SETUP');
  expect(host.querySelector('[role=alert]')).not.toBeNull();
  expect(button('CONTINUE SETUP')).toBeUndefined();
  await click('TRY AGAIN');
  expect(button('CONTINUE SETUP')).toBeTruthy();
  expect(mounted).not.toHaveBeenCalled();h.untouched();
});
it('keeps the original profile when importing is cancelled',async()=>{
  const h=harness(true),mounted=await mount(h.load,({close})=><button onClick={close}>Cancel import</button>);
  await click('IMPORT BACKUP');await click('Cancel import');
  expect(button('CONTINUE SETUP')).toBeTruthy();expect(mounted).not.toHaveBeenCalled();h.untouched();
});
it('disables competing actions while a provider is being restored',async()=>{
  const h=harness(true);let reject;
  h.client.authApi.signInWithPopup.mockImplementationOnce(()=>new Promise((_,fail)=>{reject=fail;}));
  const mounted=await mount(h.load,()=>null);
  await click('RESTORE WITH GOOGLE');
  expect(button('CONTINUE SETUP').disabled).toBe(true);
  expect(button('IMPORT BACKUP').disabled).toBe(true);
  await act(async()=>reject(Object.assign(Error('cancelled'),{code:'auth/popup-closed-by-user'})));
  expect(button('CONTINUE SETUP').disabled).toBe(false);
  expect(mounted).not.toHaveBeenCalled();h.untouched();
});
it('never accepts a guest choice without explicit evidence',async()=>{
  const mounted=await mount(async()=>({status:'guest-setup',guestChoice:{uid:'fake',matches:()=>true}}));
  expect(host.querySelector('[role=alert]')).not.toBeNull();
  expect(button('CONTINUE AS GUEST')).toBeUndefined();expect(mounted).not.toHaveBeenCalled();
});
