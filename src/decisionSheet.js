// A top-layer dialog can also be opened above the editor's nested sheets.
let current=null;
export function askDecision({title,body,confirm='Continue',cancel='Cancel',destructive=false,signal}){
  if(current||signal?.aborted||typeof document==='undefined')return Promise.resolve(false);
  const el=document.createElement('dialog');
  if(typeof el.showModal!=='function')return Promise.resolve(Boolean(window.confirm(title+'\n\n'+body)));
  const before=document.activeElement;
  el.className='rook-decision sheet';
  el.setAttribute('aria-labelledby','decision-title');
  el.setAttribute('aria-describedby','decision-detail');
  el.setAttribute('data-appearance',before?.closest?.('[data-appearance]')?.dataset.appearance||document.documentElement.dataset.appearance||'');
  function add(tag,cl,content,id){
    const node=document.createElement(tag);node.className=cl;node.textContent=content;
    if(id)node.id=id;
    el.append(node);return node;
  }
  add('p','eyebrow','ROOK');
  add('h2','',title,'decision-title');
  add('p','sheet-footnote',body,'decision-detail');
  const accept=add('button',destructive?'button danger':'button primary',confirm);
  const keep=add('button','button secondary',cancel);
  document.body.append(el);current=el;
  return new Promise(resolve=>{
    const finish=value=>{
      if(current!==el)return;
      signal?.removeEventListener('abort',abort);
      current=null;el.close();el.remove();
      if(before?.isConnected)before.focus?.({preventScroll:true});
      resolve(value);
    };
    const abort=()=>finish(false);
    accept.onclick=()=>finish(true);keep.onclick=abort;
    el.oncancel=e=>{e.preventDefault();abort();};
    el.onkeydown=e=>e.stopPropagation();
    el.onclick=e=>{if(e.target===el&&e.clientY<el.getBoundingClientRect().top)abort();};
    signal?.addEventListener('abort',abort,{once:true});
    try{el.showModal();keep.focus({preventScroll:true});}catch{abort();}
  });
}
export function confirmEdit(body,confirm='Remove',cancel='Cancel'){
  return askDecision({title:confirm==='Discard'?'Discard changes?':confirm+'?',body,confirm,cancel,destructive:true});
}
