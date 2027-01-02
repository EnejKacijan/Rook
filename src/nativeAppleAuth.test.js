import { expect,it,vi } from 'vitest';
import { nativeAppleAvailable,nativeGoogleAuthApi } from './nativeGoogleAuth.js';

const env={VITE_ROOK_NATIVE_ACCOUNT_SYNC_ROLLOUT:'true',VITE_ROOK_APPLE_SIGN_IN_ROLLOUT:'true',VITE_ROOK_APPLE_TEAM_ID:'ABC123DE45'};
const platform={isNative:true,isIOSNative:true,hasPlugin:()=>true};
function setup(user=null){
  const auth={currentUser:user};
  class OAuthProvider {constructor(providerId){this.providerId=providerId;} credential(value){return {providerId:this.providerId,...value};}}
  const authApi={OAuthProvider,signInWithCredential:vi.fn(async()=>({user:auth.currentUser={uid:'apple-owner',isAnonymous:false,email:'relay@privaterelay.appleid.com'}})),
    linkWithCredential:vi.fn(async original=>({user:auth.currentUser={...original,isAnonymous:false}})),signOut:vi.fn()};
  const plugin={configuration:vi.fn(async()=>({appleEnabled:true,appleTeamId:env.VITE_ROOK_APPLE_TEAM_ID})),
    signInWithApple:vi.fn(async()=>({idToken:'synthetic-apple-token',rawNonce:'x'.repeat(43)})),signIn:vi.fn()};
  let scope='profile-one';
  return {auth,authApi,plugin,provider:new OAuthProvider('apple.com'),changeScope:()=>{scope='profile-two';},
    api:nativeGoogleAuthApi(authApi,auth,{env,platform,plugin,scope:()=>scope})};
}
it('holds Apple until the native rollout, owner Team ID and plugin are present',()=>{
  expect(nativeAppleAvailable({env,platform})).toBe(true);
  for(const override of [{VITE_ROOK_APPLE_SIGN_IN_ROLLOUT:'false'},{VITE_ROOK_APPLE_TEAM_ID:''},{VITE_ROOK_NATIVE_ACCOUNT_SYNC_ROLLOUT:'false'}])
    expect(nativeAppleAvailable({env:{...env,...override},platform})).toBe(false);
  expect(nativeAppleAvailable({env,platform:{...platform,isIOSNative:false}})).toBe(false);
});
it('passes the native Apple token and original nonce to the same Firebase session',async()=>{
  const x=setup();expect(await x.api.signInWithPopup(x.auth,x.provider)).toMatchObject({user:{uid:'apple-owner'}});
  expect(x.authApi.signInWithCredential).toHaveBeenCalledWith(x.auth,{providerId:'apple.com',idToken:'synthetic-apple-token',rawNonce:'x'.repeat(43)});
  expect(x.plugin.signIn).not.toHaveBeenCalled();
});
it('keeps the anonymous UID when linking Apple and never signs in a different profile on collision',async()=>{
  const original={uid:'same-anonymous-uid',isAnonymous:true},x=setup(original);
  expect(await x.api.linkWithPopup(original,x.provider)).toMatchObject({user:{uid:original.uid}});
  expect(x.authApi.signInWithCredential).not.toHaveBeenCalled();
  const y=setup(original);y.authApi.linkWithCredential.mockRejectedValueOnce({code:'auth/credential-already-in-use'});
  await expect(y.api.linkWithPopup(original,y.provider)).rejects.toMatchObject({code:'auth/credential-already-in-use'});
  expect(y.auth.currentUser).toBe(original);expect(y.authApi.signInWithCredential).not.toHaveBeenCalled();
});
it.each([undefined,'short','not a nonce'.repeat(5)])('rejects an invalid nonce before Firebase exchange: %s',async rawNonce=>{
  const x=setup();x.plugin.signInWithApple.mockResolvedValueOnce({idToken:'synthetic',rawNonce});
  await expect(x.api.signInWithPopup(x.auth,x.provider)).rejects.toMatchObject({code:'auth/invalid-credential'});
  expect(x.authApi.signInWithCredential).not.toHaveBeenCalled();
});
it('rejects a packaged Apple team/configuration mismatch before opening authorization',async()=>{
  const x=setup();x.plugin.configuration.mockResolvedValueOnce({appleEnabled:true,appleTeamId:'OTHERTEAM1'});
  await expect(x.api.signInWithPopup(x.auth,x.provider)).rejects.toMatchObject({code:'auth/operation-not-allowed'});
  expect(x.plugin.signInWithApple).not.toHaveBeenCalled();
});
it('quietly cancels and drops stale Apple responses after a profile change',async()=>{
  const x=setup();x.plugin.signInWithApple.mockRejectedValueOnce({code:'native-auth-cancelled'});
  await expect(x.api.signInWithPopup(x.auth,x.provider)).rejects.toMatchObject({code:'auth/popup-closed-by-user'});
  x.plugin.signInWithApple.mockImplementationOnce(async()=>{x.changeScope();return {idToken:'old',rawNonce:'x'.repeat(43)};});
  await expect(x.api.signInWithPopup(x.auth,x.provider)).rejects.toMatchObject({code:'auth-failed'});
  expect(x.authApi.signInWithCredential).not.toHaveBeenCalled();
});
