// Native dialogs and fixed sheets are positioned in the layout viewport on iOS.
// The keyboard changes the visual viewport's height AND offset, so height alone is not enough.
export function viewportBounds(win){
  const view=win.visualViewport;
  return {height:view?.height||win.innerHeight,top:Math.max(0,view?.offsetTop||0),
    // visualViewport.height shrinks both with the keyboard and with zoom; multiplying by scale undoes
    // the zoom, so a keyboard is still detected when Safari has zoomed in (it used to require scale 1).
    keyboard:!!view&&win.innerHeight-view.height*(view.scale||1)>120};
}
export function fieldScrollDelta(field,container,viewport,suggestionBottom=field.bottom){
  const top=Math.max(container.top,viewport.top)+10;
  const bottom=Math.min(container.bottom,viewport.top+viewport.height)-12;
  if(bottom<=top)return 0;
  // A tall textarea already spanning the visible window should not snap back to its top while typing.
  if(field.top<top&&field.bottom>bottom)return 0;
  if(field.top<top)return field.top-top;
  // Keep the input visible first; show a suggestion when there is enough room.
  const end=Math.min(suggestionBottom,field.bottom+64);
  if(end>bottom)return Math.min(end-bottom,Math.max(0,field.top-top));
  return 0;
}
// Top-anchored sheets: when a field low on the screen is tapped, lift it to the top of its scroll area
// before the keyboard opens, so the keyboard never covers it and iOS has no reason to pan the page.
// Returns how far to scroll the container (0 when the field already sits in the upper part).
export function focusLiftDelta(field,container,viewHeight,gap=12){
  if(field.bottom<=viewHeight*0.42)return 0;
  return Math.max(0,field.top-(container.top+gap));
}
// Replace the word that ends at the caret (iOS QuickType / Vietnamese candidate) with the tapped suggestion.
export function replaceWordBeforeCaret(value,caret,text){
  const end=Math.max(0,Math.min(caret??value.length,value.length));let start=end;
  while(start>0&&!/\s/.test(value[start-1]))start--;
  const next=value.slice(0,start)+text+value.slice(end);
  return {value:next,caret:start+text.length};
}
const TEXT_FIELD='input:not([type]),input[type=text],input[type=search],textarea';
// iOS Safari sometimes fires insertReplacementText for a tapped keyboard suggestion but leaves the field
// unchanged (seen in modal sheets). If nothing changed by the next task, apply the replacement ourselves.
export function installSuggestionFallback(win=window,doc=document){
  doc.addEventListener('beforeinput',e=>{
    if(e.inputType!=='insertReplacementText')return;
    const field=e.target;if(!field?.matches?.(TEXT_FIELD)||field.readOnly||field.disabled)return;
    const text=e.data??e.dataTransfer?.getData?.('text/plain');if(!text)return;
    const before=field.value,caret=field.selectionEnd??before.length;
    win.setTimeout(()=>{
      if(field.value!==before||doc.activeElement!==field)return;
      const next=replaceWordBeforeCaret(before,caret,text);if(next.value===before)return;
      field.value=next.value;try{field.setSelectionRange(next.caret,next.caret);}catch{}
      field.dispatchEvent(new win.Event('input',{bubbles:true}));
    },0);
  },true);
}
const EDITABLE='input:not([type=file]):not([type=hidden]):not([type=date]):not([type=checkbox]):not([type=radio]),textarea';
function activeScrollContainer(field){
  if(!field?.matches?.(EDITABLE))return null;
  if(field.closest('dialog[open]'))return field.closest('.quick-content,.editor-fields');
  if(field.closest('.notes-fab-root.is-open'))return null;
  return field.closest('.shell');
}
function isSheetEditable(field){
  return Boolean(field?.matches?.(EDITABLE)&&(field.closest('dialog[open]')||field.closest('.notes-fab-root.is-open')));
}
export function installDialogViewport(win=window,doc=document){
  let scheduled=false,lastHeight=null,lastTop=null,lastKeyboard=null,typingOnly=false,composing=false;
  const update=()=>{
    scheduled=false;const typing=typingOnly;typingOnly=false;
    const bounds=viewportBounds(win),root=doc.documentElement;
    const heightPx=Math.round(bounds.height),topPx=Math.round(bounds.top);
    const wasKeyboard=lastKeyboard;
    // Only write CSS variables/classes when viewport bounds actually change so keystrokes do not invalidate document styles.
    if(heightPx!==lastHeight){lastHeight=heightPx;root.style.setProperty('--dialog-viewport',heightPx+'px');}
    if(topPx!==lastTop){lastTop=topPx;root.style.setProperty('--dialog-viewport-top',topPx+'px');}
    if(bounds.keyboard!==lastKeyboard){lastKeyboard=bounds.keyboard;root.classList.toggle('keyboard-open',bounds.keyboard);}
    // iOS Safari can leave window.scrollY > 0 after the keyboard closes on an overflow:hidden body.
    if(wasKeyboard&&!bounds.keyboard&&((win.scrollY||win.pageYOffset||0)>0))win.scrollTo?.(0,0);
    const field=doc.activeElement;
    // Only fields that bring up the keyboard; a <select> opens a picker, scrolling for it only made the sheet jump.
    const container=activeScrollContainer(field);
    if(!container)return;
    // While typing, iOS keeps a pending QuickType/Vietnamese word on the field; scrolling its container then
    // drops the tapped suggestion. Only rescue a field that went off-screen; never chase the suggestion list.
    if(typing&&composing)return;
    const suggestion=typing?null:field.closest('.name-field-group')?.querySelector('.inline-suggestions:not([hidden]) .suggestion-button');
    const delta=fieldScrollDelta(field.getBoundingClientRect(),container.getBoundingClientRect(),bounds,suggestion?.getBoundingClientRect().bottom);
    if(delta)container.scrollTop+=delta;
  };
  const schedule=(fromInput=false)=>{if(!scheduled){scheduled=true;typingOnly=fromInput===true;win.requestAnimationFrame(update);}else if(fromInput!==true)typingOnly=false;};
  const layoutChange=()=>schedule(false);
  win.visualViewport?.addEventListener('resize',layoutChange);
  win.visualViewport?.addEventListener('scroll',layoutChange);
  win.addEventListener('resize',layoutChange);
  doc.addEventListener('focusin',layoutChange);
  doc.addEventListener('input',e=>{composing=Boolean(e?.isComposing);schedule(true);});
  doc.addEventListener('compositionstart',()=>{composing=true;});
  doc.addEventListener('compositionend',()=>{composing=false;});
  // Synchronously on focus (before the keyboard animates): measure first to avoid layout thrash,
  // then mark the page as editing and lift the field into the upper part of the sheet.
  doc.addEventListener('focusin',e=>{
    const field=e.target;if(!isSheetEditable(field))return;
    const container=field.closest('dialog[open]')?field.closest('.quick-content,.editor-fields'):null;
    const delta=container?focusLiftDelta(field.getBoundingClientRect(),container.getBoundingClientRect(),win.visualViewport?.height||win.innerHeight):0;
    doc.documentElement.classList.add('field-focus');
    if(delta)container.scrollTop+=delta;
  });
  doc.addEventListener('focusout',()=>{win.setTimeout(()=>{const f=doc.activeElement;if(!isSheetEditable(f)){doc.documentElement.classList.remove('field-focus');if(!lastKeyboard&&((win.scrollY||win.pageYOffset||0)>0))win.scrollTo?.(0,0);}},150);});
  update();
}
// On-device keyboard event log (open the app with ?debug-input=1, turn off with ?debug-input=0).
// Shows what iOS sends when a keyboard suggestion is tapped, plus any DOM/selection/viewport change the page
// makes in between (those can make iOS drop a tapped suggestion). Rendering is debounced so the log itself
// does not touch the DOM while you type.
export function installInputDebug(win=window,doc=document){
  let on=false;
  try{const q=new URLSearchParams(win.location.search).get('debug-input');if(q!==null)win.localStorage.setItem('gymbro.debugInput',q==='1'?'1':'0');on=win.localStorage.getItem('gymbro.debugInput')==='1';}catch{}
  if(!on)return false;
  const lines=[],panel=doc.createElement('pre'),MAX=22;let timer=0,muts=[];
  panel.setAttribute('aria-hidden','true');
  panel.style.cssText='position:fixed;left:4px;right:4px;top:calc(env(safe-area-inset-top) + 4px);z-index:2147483647;margin:0;padding:6px;max-height:40vh;overflow:hidden;background:rgba(0,0,0,.88);color:#7f7;font:10px/1.3 ui-monospace,Menlo,monospace;white-space:pre-wrap;pointer-events:none;border-radius:8px';
  const render=()=>{timer=0;const host=doc.querySelector('dialog[open]')||doc.body;if(panel.parentNode!==host)host.appendChild(panel);panel.textContent=lines.join('\n');};
  const push=line=>{lines.push(line);while(lines.length>MAX)lines.shift();if(timer)win.clearTimeout(timer);timer=win.setTimeout(render,700);};
  const ms=()=>Math.round(performance.now()%100000);
  const desc=n=>!n?'?':n.nodeType===3?'#text<'+desc(n.parentNode)+'>':(n.tagName||'').toLowerCase()+(n.id?'#'+n.id:'')+(typeof n.className==='string'&&n.className?'.'+n.className.trim().split(/\s+/).slice(0,2).join('.'):'');
  const flushMuts=()=>{if(!muts.length)return;const seen=new Map();for(const m of muts){const k=m.type[0]+':'+desc(m.target)+(m.attributeName?'@'+m.attributeName:'');seen.set(k,(seen.get(k)||0)+1);}muts=[];push('   MUT '+[...seen].slice(0,6).map(([k,n])=>k+(n>1?'×'+n:'')).join(' '));};
  try{new win.MutationObserver(list=>{for(const m of list)if(m.target!==panel&&!panel.contains(m.target))muts.push(m);}).observe(doc.documentElement,{subtree:true,childList:true,attributes:true,characterData:true});}catch{}
  const short=v=>{const s=JSON.stringify(v);return s.length>34?'…'+s.slice(-32):s;};
  const log=e=>{
    flushMuts();const t=e.target,v=typeof t?.value==='string'?short(t.value)+' ['+t.selectionStart+','+t.selectionEnd+']':'';
    const extra=[e.inputType&&e.inputType.replace('Content',''),e.data!=null&&'d='+JSON.stringify(e.data),e.key&&'k='+JSON.stringify(e.key)+'/'+e.keyCode,e.isComposing&&'comp',e.type==='beforeinput'&&e.defaultPrevented&&'PREVENTED'].filter(Boolean).join(' ');
    push(ms()+' '+e.type.replace('before','b4')+' '+extra+' '+v);
  };
  for(const type of ['keydown','beforeinput','input','compositionstart','compositionupdate','compositionend','focusin','focusout'])doc.addEventListener(type,log,true);
  doc.addEventListener('selectionchange',()=>{const a=doc.activeElement;if(typeof a?.value==='string'){flushMuts();push(ms()+' sel ['+a.selectionStart+','+a.selectionEnd+']');}});
  const vv=win.visualViewport;if(vv)for(const type of ['resize','scroll'])vv.addEventListener(type,()=>{flushMuts();push(ms()+' vv-'+type+' h='+Math.round(vv.height)+' top='+Math.round(vv.offsetTop));});
  // Mutations that happen after the last event (e.g. in a rAF) still show up shortly after.
  win.setInterval?.(flushMuts,250);
  push('debug on · modal='+Boolean(doc.querySelector?.('dialog[open]:modal'))+' · '+String(win.navigator.userAgent).replace(/^.*?\(/,'('));render();
  return true;
}
