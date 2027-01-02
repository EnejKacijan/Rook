// @vitest-environment node
import {it,expect,vi} from 'vitest';
import {Readable} from 'node:stream';
import {deleteOwnAccount} from '../server/accountDeletion.mjs';
function sample(provider='password',extra={}){
  const decoded={uid:'owner',auth_time:900,firebase:{sign_in_provider:provider}};
  const auth={verifyIdToken:vi.fn(async()=>decoded),getUser:vi.fn(async()=>({providerData:provider==='anonymous'?[]:[{providerId:provider}]})),deleteUser:vi.fn()};
  const account={get:async()=>({exists:true,data:()=>({profileId:'a'})})},marker={id:'barrier'};
  const tx={get:async ref=>ref.get(),set:vi.fn()};
  const db={collection:name=>({doc:id=>{expect(id).toBe('owner');return name==='rookAccounts'?account:marker;}}),runTransaction:fn=>fn(tx),recursiveDelete:vi.fn()};
  const revoke=vi.fn();
  const run=()=>{
    const request=Readable.from([JSON.stringify({profileId:'a',confirmation:'DELETE',...extra})]);
    request.headers={authorization:'Bearer fixture','content-type':'application/json'};
    return deleteOwnAccount(request,{now:()=>1000000,connect:async()=>({auth,db}),revoke});
  };
  return {run,auth,db,tx,revoke,decoded,marker,account};
}
it.each(['anonymous','google.com','password','apple.com'])('deletes only the verified caller, installing the barrier first for %s',async provider=>{
  const {run,auth,db,tx,revoke,marker,account}=sample(provider,provider==='apple.com'?{appleCode:'one-time'}:{});
  expect(await run()).toEqual({deleted:true});
  expect(tx.set).toHaveBeenCalledWith(marker,{blocked:true});
  expect(tx.set.mock.invocationCallOrder[0]).toBeLessThan(db.recursiveDelete.mock.invocationCallOrder[0]);
  expect(db.recursiveDelete).toHaveBeenCalledWith(account);
  expect(db.recursiveDelete.mock.invocationCallOrder[0]).toBeLessThan(auth.deleteUser.mock.invocationCallOrder[0]);
  expect(auth.deleteUser).toHaveBeenCalledWith('owner');
  expect(revoke).toHaveBeenCalledTimes(provider==='apple.com'?1:0);
});
it.each([{uid:'another'},{confirmation:'no'},{profileId:'changed'}])('declines incorrect confirmation or changed profile %j',async extra=>{
  const {run,auth,db}=sample('password',extra);
  await expect(run()).rejects.toThrow();expect(auth.deleteUser).not.toHaveBeenCalled();expect(db.recursiveDelete).not.toHaveBeenCalled();
});
it('requires recent login and Apple revocation before clearing anything',async()=>{
  for(const provider of ['google.com','apple.com']){
    const {run,auth,tx}=sample(provider);
    if(provider==='google.com')auth.verifyIdToken.mockResolvedValue({uid:'owner',auth_time:1});
    await expect(run()).rejects.toThrow();expect(tx.set).not.toHaveBeenCalled();
  }
});
it('preserves the sign-in for retry after storage interruption',async()=>{
  const {run,auth,db}=sample();db.recursiveDelete.mockRejectedValueOnce(Error('busy'));
  await expect(run()).rejects.toThrow();expect(auth.deleteUser).not.toHaveBeenCalled();
  expect(await run()).toEqual({deleted:true});expect(auth.deleteUser).toHaveBeenCalledTimes(1);
});
