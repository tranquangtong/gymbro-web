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
// Shows what iOS sends when a keyboard suggestion is tapped; drawn inside the open dialog so it stays on top.
export function installInputDebug(win=window,doc=document){
  let on=false;
  try{const q=new URLSearchParams(win.location.search).get('debug-input');if(q!==null)win.localStorage.setItem('gymbro.debugInput',q==='1'?'1':'0');on=win.localStorage.getItem('gymbro.debugInput')==='1';}catch{}
  if(!on)return false;
  const lines=[],panel=doc.createElement('pre');
  panel.setAttribute('aria-hidden','true');
  panel.style.cssText='position:fixed;left:4px;right:4px;top:calc(env(safe-area-inset-top) + 4px);z-index:2147483647;margin:0;padding:6px;max-height:34vh;overflow:hidden;background:rgba(0,0,0,.85);color:#7f7;font:11px/1.35 ui-monospace,Menlo,monospace;white-space:pre-wrap;pointer-events:none;border-radius:8px';
  const show=()=>{const host=doc.querySelector('dialog[open]')||doc.body;if(panel.parentNode!==host)host.appendChild(panel);panel.textContent=lines.join('\n');};
  const log=(e)=>{
    const t=e.target,v=typeof t?.value==='string'?JSON.stringify(t.value)+' ['+t.selectionStart+','+t.selectionEnd+']':'';
    const extra=[e.inputType&&'it='+e.inputType,e.data!=null&&'data='+JSON.stringify(e.data),e.key&&'key='+JSON.stringify(e.key)+'/'+e.keyCode,e.isComposing&&'composing',e.dataTransfer&&'dt='+JSON.stringify(e.dataTransfer.getData?.('text/plain')),e.cancelable===false&&e.type==='beforeinput'&&'nocancel'].filter(Boolean).join(' ');
    lines.push((performance.now()/1000).toFixed(2)+' '+e.type+' '+extra+' → '+v);if(lines.length>16)lines.shift();show();
    if(e.type==='beforeinput')win.setTimeout(()=>{lines.push('   +0ms → '+(typeof t?.value==='string'?JSON.stringify(t.value):''));if(lines.length>16)lines.shift();show();},0);
  };
  for(const type of ['keydown','keyup','beforeinput','input','compositionstart','compositionupdate','compositionend','focusin','focusout'])doc.addEventListener(type,log,true);
  lines.push('input debug on · modal='+Boolean(doc.querySelector('dialog[open]:modal'))+' · '+win.navigator.userAgent.replace(/^.*?\(/,'('));show();
  return true;
}
