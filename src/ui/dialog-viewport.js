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
  let scheduled=false,lastHeight=null,lastTop=null,lastKeyboard=null;
  // iOS Safari can leave window.scrollY > 0 after the keyboard closes on the phone layout's overflow:hidden page.
  // On wider screens the document itself scrolls, so a non-zero scrollY is the user's reading position: keep it.
  const resetStuckScroll=()=>{
    if(!((win.scrollY||win.pageYOffset||0)>0))return;
    if(win.getComputedStyle&&win.getComputedStyle(doc.documentElement).overflowY!=='hidden')return;
    win.scrollTo?.(0,0);
  };
  const update=()=>{
    scheduled=false;
    const bounds=viewportBounds(win),root=doc.documentElement;
    const heightPx=Math.round(bounds.height),topPx=Math.round(bounds.top);
    const wasKeyboard=lastKeyboard;
    // Only write CSS variables/classes when viewport bounds actually change so keystrokes do not invalidate document styles.
    if(heightPx!==lastHeight){lastHeight=heightPx;root.style.setProperty('--dialog-viewport',heightPx+'px');}
    if(topPx!==lastTop){lastTop=topPx;root.style.setProperty('--dialog-viewport-top',topPx+'px');}
    if(bounds.keyboard!==lastKeyboard){lastKeyboard=bounds.keyboard;root.classList.toggle('keyboard-open',bounds.keyboard);}
    if(wasKeyboard&&!bounds.keyboard)resetStuckScroll();
    const field=doc.activeElement;
    // Only fields that bring up the keyboard; a <select> opens a picker, scrolling for it only made the sheet jump.
    const container=activeScrollContainer(field);
    if(!container)return;
    const suggestion=field.closest('.name-field-group')?.querySelector('.inline-suggestions:not([hidden]) .suggestion-button');
    const delta=fieldScrollDelta(field.getBoundingClientRect(),container.getBoundingClientRect(),bounds,suggestion?.getBoundingClientRect().bottom);
    if(delta)container.scrollTop+=delta;
  };
  const schedule=()=>{if(!scheduled){scheduled=true;win.requestAnimationFrame(update);}};
  win.visualViewport?.addEventListener('resize',schedule);
  win.visualViewport?.addEventListener('scroll',schedule);
  win.addEventListener('resize',schedule);
  doc.addEventListener('focusin',schedule);
  doc.addEventListener('input',schedule);
  // Synchronously on focus (before the keyboard animates): measure first to avoid layout thrash,
  // then mark the page as editing and lift the field into the upper part of the sheet.
  doc.addEventListener('focusin',e=>{
    const field=e.target;if(!isSheetEditable(field))return;
    const container=field.closest('dialog[open]')?field.closest('.quick-content,.editor-fields'):null;
    const delta=container?focusLiftDelta(field.getBoundingClientRect(),container.getBoundingClientRect(),win.visualViewport?.height||win.innerHeight):0;
    doc.documentElement.classList.add('field-focus');
    if(delta)container.scrollTop+=delta;
  });
  doc.addEventListener('focusout',()=>{win.setTimeout(()=>{const f=doc.activeElement;if(!isSheetEditable(f)){doc.documentElement.classList.remove('field-focus');if(!lastKeyboard)resetStuckScroll();}},150);});
  update();
}
