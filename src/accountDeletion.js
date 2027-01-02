import { aiFetch } from './aiTransport.js';
import { createAccountProvider } from './accountProviders.js';
import { revokeAIConsent } from './aiPrivacy.js';

export const deletedProfileKey=profileId=>'rook-local-after-delete:'+profileId;
export function isDeletedProfile(id){
  try{return localStorage.getItem(deletedProfileKey(id))==='yes';}catch{return true;}
}
export function deletionProvider(user){
  const has=id=>user.providerData?.some(p=>p.providerId===id);
  if(user.isAnonymous)return 'guest';
  return has('apple.com')?'apple.com':has('google.com')?'google.com':has('password')?'password':null;
}
export async function deleteAccount({client,user,profileId,password,current,send=aiFetch}){
  const {auth,authApi:api}=client;
  const check=()=>{if(!current()||!user?.uid||auth.currentUser?.uid!==user.uid)
    throw Error('Your account changed. Reopen Account & sync.');};
  check();
  const provider=deletionProvider(user);
  let proof={};
  if(!provider)throw Error('Sign in before deleting your account.');
  if(provider==='password'){
    await api.reauthenticateWithCredential(user,api.EmailAuthProvider.credential(user.email,password));
  }else if(provider!=='guest'){
    const result=await api.reauthenticateWithPopup(user,createAccountProvider(api,provider));
    if(result.user.uid!==user.uid)throw Error('Verify the same account.');
    if(provider==='apple.com'){
      if(result.appleCode)proof={appleCode:result.appleCode};
      else {
        const appleAccessToken=api.OAuthProvider.credentialFromResult(result)?.accessToken;
        if(!appleAccessToken)throw Error('Confirm with Apple again.');
        proof={appleAccessToken};
      }
    }
  }
  check();
  const token=await user.getIdToken(true);
  check();
  const response=await send('/api/account/delete',{method:'POST',redirect:'error',
    headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    body:JSON.stringify({confirmation:'DELETE',profileId,...proof})});
  if(!response.ok||!(await response.json()).deleted)
    throw Error('Deletion could not be confirmed. Reopen Account & sync and try again.');
  check();
  try{localStorage.setItem(deletedProfileKey(profileId),'yes');revokeAIConsent();}
  finally{await api.signOut(auth);}
}
