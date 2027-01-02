import {ApiError,readJsonBody} from './aiSecurity.mjs';

async function services(){
  const env=process.env;
  const projectId=env.ROOK_FIREBASE_PROJECT_ID;
  if(projectId!=='rook-1d2c8'||env.FIREBASE_AUTH_EMULATOR_HOST||env.FIRESTORE_EMULATOR_HOST||
    !(env.ROOK_FIREBASE_SERVICE_ACCOUNT_JSON||env.GOOGLE_APPLICATION_CREDENTIALS))throw new Error('Configuration required');
  const [{getApps,initializeApp,cert,applicationDefault},{getAuth},{getFirestore}]=await Promise.all([
    import('firebase-admin/app'),import('firebase-admin/auth'),import('firebase-admin/firestore')
  ]);
  let app=getApps().find(item=>item.name==='rook-account-deletion');
  if(!app){
    const value=env.ROOK_FIREBASE_SERVICE_ACCOUNT_JSON?JSON.parse(env.ROOK_FIREBASE_SERVICE_ACCOUNT_JSON):null;
    if(value&&value.project_id!==projectId)throw new Error('Configuration mismatch');
    app=initializeApp({projectId,credential:value?cert(value):applicationDefault()},'rook-account-deletion');
  }
  return {auth:getAuth(app),db:getFirestore(app)};
}

async function revokeApple(idToken,code,accessToken){
  const key=process.env.ROOK_FIREBASE_WEB_API_KEY;
  const redirectUri=process.env.ROOK_APPLE_REDIRECT_URI;
  if(!key||code&&(!redirectUri||new URL(redirectUri).protocol!=='https:'))throw new Error('Configure Apple revocation first');
  const response=await fetch('https://identitytoolkit.googleapis.com/v2/accounts:revokeToken?key='+encodeURIComponent(key),{
    method:'POST',headers:{'content-type':'application/json'},redirect:'error',signal:AbortSignal.timeout(10000),
    body:JSON.stringify({providerId:'apple.com',tokenType:code?'CODE':'ACCESS_TOKEN',token:code||accessToken,idToken,...(code&&{redirectUri})}),
  });
  if(!response.ok)throw new Error('Apple revocation failed');
}

// Only delete the verified caller's data. Install the write barrier before
// recursive deletion, including on retries after an interrupted request.
export async function deleteOwnAccount(request,{connect=services,revoke=revokeApple,now=Date.now}={}){
  const token=/^Bearer ([^\s]+)$/.exec(request.headers.authorization||'')?.[1];
  if(!token)throw new ApiError(401,'sign-in-required','Sign in before deleting your account.');
  const body=await readJsonBody(request,8192);
  if(body?.confirmation!=='DELETE' || Object.keys(body).some(k=>!['confirmation','appleCode','appleAccessToken','profileId'].includes(k))
      ||typeof body.profileId!=='string'||!body.profileId)throw new ApiError(400,'confirmation','Confirm the profile to delete.');
  const {auth,db}=await connect();
  let decoded;
  try{decoded=await auth.verifyIdToken(token,true);}
  catch{throw new ApiError(401,'sign-in-required','Sign in again.');}
  const {uid,auth_time}=decoded;
  if(!uid||uid.includes('/'))throw new ApiError(401,'identity','Invalid account.');
  const user=await auth.getUser(uid);
  const guest=decoded.firebase?.sign_in_provider==='anonymous'&&!user.providerData.length;
  if(!guest&&(!Number.isFinite(auth_time)||Math.abs(now()/1000-auth_time)>300))
    throw new ApiError(401,'recent-login','Confirm your sign-in again.');
  const account=db.collection('rookAccounts').doc(uid);
  const barrier=db.collection('rookDeletedAccounts').doc(uid);
  const before=await account.get();
  if(before.exists&&before.data().profileId!==body.profileId)
    throw new ApiError(409,'profile-changed','Check the active profile.');
  if(user.providerData.some(p=>p.providerId==='apple.com')){
    if(decoded.firebase?.sign_in_provider!=='apple.com')throw new ApiError(401,'apple-login','Confirm with Apple.');
    if(typeof body.appleCode==='string'&&body.appleCode)await revoke(token,body.appleCode);
    else if(typeof body.appleAccessToken==='string'&&body.appleAccessToken)await revoke(token,null,body.appleAccessToken);
    else throw new ApiError(400,'apple-code','Confirm deletion with Apple on iOS.');
  }
  await db.runTransaction(async tx=>{
    const current=await tx.get(account);
    if(current.exists&&current.data().profileId!==body.profileId)throw new ApiError(409,'profile-changed','The profile changed.');
    tx.set(barrier,{blocked:true});
  });
  await db.recursiveDelete(account);
  await auth.deleteUser(uid);
  return {deleted:true};
}
