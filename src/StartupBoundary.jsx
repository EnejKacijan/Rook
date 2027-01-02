import {AnimatedDetails} from './AnimatedDetails.jsx';
import {ScrollBoundary} from './ScrollBoundary.jsx';
import React, {useEffect,useRef,useState} from 'react';
import { hydrateStoredState } from './domain.js';
import { restoreLocalCheckpoint, deleteLocalState, storageDiagnostics, inspectStorageProtection } from './localStateStorage.js';
import { clearAllWorkoutMedia } from './workoutPhotos.js';
import './startupRecovery.css';
import { AccountAccessOptions } from './AccountAccessOptions.jsx';
import { finishLaunch } from './launchMotion.js';

function StartupProviderRestore({startup,busy,setBusy,setError,onRetry}) {
  const pending=useRef(false);
  if(!startup.restoreWithGoogle && !startup.restoreWithProvider)return null;
  return <AccountAccessOptions providers={startup.accountProviders || ['google.com']} treatment="secondary" prefix="RESTORE WITH" busy={busy} allowRegistration={false}
    onReset={startup.resetPasswordWithEmail}
    onEmail={startup.restoreWithEmail?async details=>{
      if(pending.current)return;pending.current=true;setBusy(true);setError('');
      try{await startup.restoreWithEmail(details);onRetry();}finally{pending.current=false;setBusy(false);}
    }:undefined}
    onChoose={async id=>{
      if(pending.current)return;
      pending.current=true;setBusy(true);setError('');
      try { await (startup.restoreWithProvider ? startup.restoreWithProvider(id) : startup.restoreWithGoogle());onRetry(); }
      catch(failure){if(failure?.code!=='auth/popup-closed-by-user')setError(failure?.message||'Could not open your account. No local data was replaced.');}
      finally{pending.current=false;setBusy(false);}
    }}/>;
}

export function StorageDiagnosticView() {
  const [value,setValue]=useState(()=>storageDiagnostics());
  const inspect=async()=>{await inspectStorageProtection();setValue(storageDiagnostics());};
  return <AnimatedDetails className="storage-diagnostics" onOpenChange={open=>{if(open)inspect();}}>
    <summary>Local storage diagnostics</summary>
    <p>Technical status only. No workout contents or messages. Nothing is uploaded.</p>
    <ScrollBoundary as="pre" tabIndex="0">{JSON.stringify(value,null,2)}</ScrollBoundary>
    <p>Local copies can be lost with device or browser data. Keep a ROOK backup file somewhere safe.</p>
  </AnimatedDetails>;
}

export function StartupRecovery({loading=false,onRetry,restoreError=false,startup={},renderImport}) {
  const [action,setAction]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const missing=startup.code==='primary-missing';
  const perform=async()=>{
    setBusy(true);setError('');
    try {
      if(action==='restore')restoreLocalCheckpoint(globalThis.localStorage,hydrateStoredState);
      else await deleteLocalState({clearPhotos:clearAllWorkoutMedia,reason:'start-over:user-confirmed'});
      setAction(null);onRetry();
    } catch { setError(action==='restore'?'The backup could not be restored. Its recovery copy is still available. Try again.':'Deletion did not finish. Some data may already have been removed. Try again to finish, or import a backup.'); }
    finally {setBusy(false);}
  };
  if(action==='import'&&renderImport)return renderImport({close:()=>setAction(null),onRestored:()=>{setAction(null);onRetry();}});
  // Do not mark the live region busy: its loading message must be announced
  // now, rather than deferred until the whole screen is removed.
  return <main className={`fatal-error-screen startup-recovery${loading?' startup-loading':''}`} role={loading?'status':'alert'}>
    <p className="eyebrow">ROOK</p>
    {loading&&<span className="startup-loading-spinner" aria-hidden="true"/>}
    <h1>{loading?'Opening your saved data…':missing&&!startup.recovery?'Your local ROOK data is no longer available.':restoreError?'ROOK couldn’t safely reopen your data.':'ROOK couldn’t load your local data.'}</h1>
    {!loading&&<>
      <p>{startup.code==='delete-incomplete'?'Your requested deletion did not finish. Retry Start over to finish deleting, or import a backup.':startup.code==='restore-error'?'An interrupted restore could not be safely reopened. Retry before importing a backup or starting over.':missing?'ROOK was previously used here, but its main saved state is missing.':"Your saved data couldn’t be read safely. ROOK has not replaced it."}</p>
      {startup.recovery&&<p>We found a local backup from {new Date(startup.recovery.createdAt).toLocaleString()}. It may not include your latest changes. Workout photos are stored separately.</p>}
      {action==='restore'||action==='delete'?<section className="startup-confirm" aria-label="Confirm recovery action">
        <h2>{action==='restore'?'Restore this local backup?':'Start over?'}</h2>
        <p>{action==='restore'?'This replaces the main saved state with this backup. The recovery copy is kept.':'This deletes remaining local ROOK data, including recovery copies and photos. Import a backup instead if you have one.'}</p>
        <button disabled={busy} className="button primary" onClick={perform}>{busy?'PLEASE WAIT…':action==='restore'?'RESTORE LOCAL BACKUP':'DELETE DATA & START OVER'}</button>
        <button disabled={busy} className="button quiet" onClick={()=>setAction(null)}>CANCEL</button>
      </section>:<div className="startup-recovery-actions">
        <button className="button primary" onClick={onRetry}>TRY AGAIN</button>
        <StartupProviderRestore {...{startup,busy,setBusy,setError,onRetry}}/>
        {startup.recovery&&<button className="button secondary" onClick={()=>setAction('restore')}>RESTORE LOCAL BACKUP</button>}
        {renderImport&&<button className="button secondary" onClick={()=>setAction('import')}>IMPORT BACKUP</button>}
        <button className="button quiet" onClick={()=>setAction('delete')}>START OVER</button>
      </div>}
      {error&&<p role="alert">{error}</p>}
      <StorageDiagnosticView/>
    </>}
  </main>;
}

export function StartupAccountRecovery({startup={},onRetry,onContinueGuest,renderImport}) {
  const [importing,setImporting]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  if(importing&&renderImport)return renderImport({close:()=>setImporting(false),onRestored:()=>{setImporting(false);onRetry();}});
  const guest=startup.status==='guest-setup' && startup.verifiedEmpty===true &&
    !startup.cloudFound && startup.guestChoice?.uid && typeof startup.guestChoice.matches==='function' && onContinueGuest;
  if(guest){
    const returning=startup.setupAlreadyStarted;
    return <main className="fatal-error-screen startup-recovery" aria-labelledby="guest-start-title">
      <p className="eyebrow">ROOK · GUEST</p>
      <h1 id="guest-start-title">{returning?'Finish your setup':'Welcome back'}</h1>
      <p>{returning?'Your setup is saved on this device. Continue where you left off.':'You can start training as a guest. No sign-in needed.'}</p>
      <div className="startup-recovery-actions">
        <button type="button" className="button primary" disabled={busy} onClick={onContinueGuest}>
          {returning?'CONTINUE SETUP':'CONTINUE AS GUEST'}
        </button>
        {(startup.restoreWithGoogle||startup.restoreWithProvider||renderImport)&&
          <p className="guest-restore-label">Already have training history?</p>}
        <StartupProviderRestore {...{startup,busy,setBusy,setError,onRetry}}/>
        {renderImport&&<button type="button" className="button quiet" disabled={busy} onClick={()=>setImporting(true)}>IMPORT BACKUP</button>}
      </div>
      {error&&<p role="alert">{error}</p>}
    </main>;
  }
  const conflict=startup.code==='account-identity-conflict';
  return <main className="fatal-error-screen startup-recovery" role="alert">
    <p className="eyebrow">ROOK ACCOUNT</p>
    <h1>{startup.cloudFound?'Your training data was found.':conflict?'Your saved account needs review.':'We couldn’t check your training data.'}</h1>
    <p>{startup.cloudFound?'ROOK has not replaced the data on this device. Retry when your account and connection are available.':conflict?'ROOK kept the existing profile separate from this account. No data was replaced.':'ROOK has not treated an uncertain account or cloud result as a new profile.'}</p>
    <div className="startup-recovery-actions">
      <button type="button" className="button primary" disabled={busy} onClick={onRetry}>TRY AGAIN</button>
      {startup.restoreCloud&&<button type="button" className="button secondary" disabled={busy} onClick={async()=>{
        setBusy(true);setError('');
        try { await startup.restoreCloud(); onRetry(); }
        catch(failure) { setError(failure?.message||'Could not safely restore account data. No local data was replaced.'); }
        finally { setBusy(false); }
      }}>{busy?'RESTORING…':'RESTORE DATA'}</button>}
      <StartupProviderRestore {...{startup,busy,setBusy,setError,onRetry}}/>
      {renderImport&&<button type="button" className="button secondary" disabled={busy} onClick={()=>setImporting(true)}>IMPORT BACKUP</button>}
    </div>
    {error&&<p role="alert">{error}</p>}
  </main>;
}

// The domain app (and every autosave effect) exists only after safe hydration.
export function StartupBoundary({load,children,renderImport}) {
  const [startup,setStartup]=useState({status:'loading'});
  const [attempt,setAttempt]=useState(0);
  const [guestChoice,setGuestChoice]=useState(null);
  const request=useRef(0);
  useEffect(()=>{
    const id=++request.current;
    Promise.resolve().then(()=>id===request.current?load({guestChoice}):undefined).then(result=>{
      if(id===request.current)setStartup(result);
    },error=>{if(id===request.current)setStartup({status:'error',error});});
    return()=>{request.current++;};
  },[load,attempt,guestChoice]);
  const check=choice=>{setStartup({status:'loading'});setGuestChoice(choice);setAttempt(n=>n+1);};
  const retry=()=>check(null);
  // A recovery screen is a real result: reveal it at once, never behind the
  // launch surface. The hydrated app hands off by itself.
  const unverified=(startup.status==='empty'||startup.state?.profile?.onboardingComplete===false)&&startup.firstRunVerified!==true;
  const recoveryShown=startup.status!=='loading'&&(!['ready','empty'].includes(startup.status)||unverified);
  useEffect(()=>{if(recoveryShown)finishLaunch();},[recoveryShown]);
  if(startup.status==='account-recovery'||startup.status==='guest-setup')
    return <StartupAccountRecovery startup={startup} renderImport={renderImport} onRetry={retry}
      onContinueGuest={()=>check(startup.guestChoice)}/>;
  if(!['ready','empty'].includes(startup.status))return <StartupRecovery startup={startup} renderImport={renderImport} loading={startup.status==='loading'} onRetry={retry}/>;
  if((startup.status==='empty'||startup.state?.profile?.onboardingComplete===false)&&startup.firstRunVerified!==true)return <StartupAccountRecovery startup={{code:'first-run-unverified'}} renderImport={renderImport} onRetry={retry}/>;
  return children(startup);
}
