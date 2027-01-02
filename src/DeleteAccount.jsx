import {useState,useRef} from 'react';
import {askDecision} from './decisionSheet.js';
export function DeleteAccount({sync,onBackup,busy,setBusy}){
  const [open,setOpen]=useState(false),[error,setError]=useState('');
  const password=useRef(null);
  if(!sync?.deleteOwnAccount||!sync.deletionProvider)return null;
  const guest=sync.deletionProvider==='guest';
  const remove=async()=>{
    if(busy)return;
    const ok=await askDecision({title:'Permanently delete account?',body:'Your sign-in and synced training data will be permanently deleted. You will keep this device’s local copy. This can’t be undone.',confirm:'Delete account',destructive:true});
    if(!ok)return;
    setError('');setBusy(true);
    try{
      await sync.deleteOwnAccount(password.current?.value||'');
      window.location.reload();
    }catch{
      setError('ROOK couldn’t confirm deletion. Check your connection and account, then try again. Your local copy is still here.');
    }finally{if(password.current)password.current.value='';setBusy(false);}
  };
  if(!open)return <button className="list-row" type="button" disabled={busy} onClick={()=>setOpen(true)}>
    <span><strong className="danger-text">Delete account</strong><small>Remove your {guest?'guest account':'sign-in'} and synced data</small></span>
  </button>;
  return <section className="account-delete-panel" aria-label="Delete account">
    <strong>Delete {guest?'guest account':sync.email||'account'}?</strong>
    <p>Removes your account and synced training history. This profile stays on this device with sync off. To remove local data, use Data &amp; backup separately. Copies on other devices and saved backups remain.</p>
    {onBackup&&<button type="button" className="text-button" disabled={busy} onClick={onBackup}>Back up ROOK first</button>}
    {sync.deletionProvider==='password'?<input aria-label="Current password" ref={password} autoComplete="current-password" type="password" placeholder="Current password" disabled={busy}/>:!guest&&<p>Verify with {sync.deletionProvider==='apple.com'?'Apple':'Google'} after confirmation.</p>}
    {error&&<p role="alert">{error}</p>}
    <button type="button" disabled={busy} className="button danger" onClick={remove}>Delete account</button>
    <button type="button" disabled={busy} className="button secondary" onClick={()=>{setOpen(false);setError('');}}>Keep account</button>
  </section>;
}
