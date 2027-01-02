import {it,expect,vi} from 'vitest';
import {privateAIRequest,permissionForAI,revokeAIConsent,isAdultProfile} from './aiPrivacy.js';
import {AIService} from './aiService.js';
import {restQueue} from './restNotifications.js';
import {presentNativeFile} from './platformFileActions.js';
import {deleteAccount,isDeletedProfile} from './accountDeletion.js';
import {availableAccountProviders} from './accountProviders.js';
import {createReturningUserFixture} from './demoFixture.js';
import {coachContext} from './domain.js';

it.each(['coach','training-safety','plan','follow-ups','replacements','import-plan','interpret-import','combine-intent','physique-review'])('requires consent and supports withdrawal for %s',async operation=>{
  const ask=vi.fn().mockResolvedValue(false);
  await expect(permissionForAI(operation,'a',null,ask)).rejects.toMatchObject({code:'ai-declined'});
  ask.mockResolvedValue(true);const permit=await permissionForAI(operation,'a',null,ask);
  permit();await permissionForAI(operation,'a',null,ask);
  expect(ask).toHaveBeenCalledTimes(operation==='physique-review'?3:2);
  ask.mockResolvedValue(false);
  await expect(permissionForAI(operation,'b',null,ask)).rejects.toMatchObject({code:'ai-declined'});
  revokeAIConsent();expect(permit).toThrow();
  await expect(permissionForAI(operation,'a',null,ask)).rejects.toThrow();
});
it('does not transfer decisions between categories and stops a late answer after cancellation',async()=>{
  await permissionForAI('coach','a',null,async()=>true);
  await expect(permissionForAI('import-plan','a',null,async()=>false)).rejects.toThrow();
  const controller=new AbortController();
  await expect(permissionForAI('plan','a',controller.signal,async()=>{controller.abort();return true;})).rejects.toThrow();
  await expect(permissionForAI('plan','a',null,async()=>false)).rejects.toThrow();
});
it.each([{},null,{ageRange:'Under 18'},{ageRange:'unknown'}])('prevents photo transfer for %j',async profile=>{
  expect(isAdultProfile(profile)).toBe(false);
  await expect(AIService.reviewPhysique(profile,[{angle:'front',dataUrl:'not a photo'}])).rejects.toMatchObject({code:'age-required'});
});
it('removes nested profile names without removing exercise names or touching local state',()=>{
  const state=createReturningUserFixture(2);
  state.profile.name='SYNTHETIC_NAME';
  const data=privateAIRequest('coach',{profile:state.profile,items:[{profileSnapshot:state.profile}],context:coachContext(state),exercise:{name:'Cable Fly'}});
  expect(data).not.toContain('SYNTHETIC_NAME');expect(data).toContain('Cable Fly');expect(state.profile.name).toBe('SYNTHETIC_NAME');
});
it('schedules the last rest only, replaces and cancels, including after a failed bridge call',async()=>{
  const replace=vi.fn().mockRejectedValueOnce(Error('denied')).mockResolvedValue(undefined);
  const sync=restQueue({replace}),now=Date.now();
  await sync(now+10000);sync(now+30000);await sync(now+60000);await sync(null);await sync(now-5);
  expect(replace.mock.calls.map(([p])=>p)).toEqual([{endsAt:now+10000},{endsAt:now+60000},{},{}]);
});
it('chunks large backups and always cleans up a failed write',async()=>{
  const bytes=new Uint8Array(1800000);bytes.fill(43);bytes[1700000]=88;
  const file={size:bytes.length,name:'large.zip',slice:(a,b)=>({arrayBuffer:()=>bytes.slice(a,b).buffer})};
  const parts=[],append=async({data})=>parts.push(Buffer.from(data,'base64'));
  const filesystem={writeFile:append,appendFile:append,mkdir:async()=>{},getUri:async()=>({uri:'file://sample'}),deleteFile:vi.fn()};
  const options={platform:{isIOSNative:true,hasPlugin:()=>true},filesystem,share:{share:vi.fn()}};
  await presentNativeFile(file,options);
  expect(parts).toHaveLength(3);expect(Buffer.concat(parts).equals(Buffer.from(bytes))).toBe(true);
  filesystem.appendFile=async()=>{throw Error('space');};
  await expect(presentNativeFile(file,options)).rejects.toThrow('space');
  expect(filesystem.deleteFile).toHaveBeenCalledTimes(2);expect(options.share.share).toHaveBeenCalledTimes(1);
});
it('hides native Google until Apple is ready, retaining the email option',()=>{
  const platform={isIOSNative:true,isNative:true,hasPlugin:()=>true};
  const env={VITE_ROOK_NATIVE_ACCOUNT_SYNC_ROLLOUT:'true',VITE_ROOK_FIREBASE_APP_ID:'1:123:web:app',VITE_ROOK_GOOGLE_IOS_CLIENT_ID:'123-ios.apps.googleusercontent.com',VITE_ROOK_GOOGLE_WEB_CLIENT_ID:'123-web.apps.googleusercontent.com',VITE_ROOK_EMAIL_PASSWORD_ROLLOUT:'true'};
  expect(availableAccountProviders({platform,env})).toEqual(['password']);
  Object.assign(env,{VITE_ROOK_APPLE_SIGN_IN_ROLLOUT:'true',VITE_ROOK_APPLE_TEAM_ID:'ABCDE12345'});
  expect(availableAccountProviders({platform,env})).toEqual(['google.com','apple.com','password']);
});
it('does not erase or detach a local profile before server confirmation',async()=>{
  const user={uid:'guest',isAnonymous:true,getIdToken:async()=> 'demo'},client={auth:{currentUser:user},authApi:{signOut:vi.fn()}};
  const send=vi.fn(async()=>({ok:false})),args={client,user,current:()=>true,profileId:'a',send};
  await expect(deleteAccount({...args,current:()=>false})).rejects.toThrow();expect(send).not.toHaveBeenCalled();
  await expect(deleteAccount(args)).rejects.toThrow();expect(isDeletedProfile('a')).toBe(false);
  send.mockResolvedValue({ok:true,json:async()=>({deleted:true})});
  await deleteAccount(args);expect(isDeletedProfile('a')).toBe(true);expect(isDeletedProfile('b')).toBe(false);
  expect(client.authApi.signOut).toHaveBeenCalledTimes(1);
});
