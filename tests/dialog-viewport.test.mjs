import test from 'node:test';
import assert from 'node:assert/strict';
import {viewportBounds,fieldScrollDelta,installDialogViewport,focusLiftDelta} from '../src/ui/dialog-viewport.js';
test('iOS keyboard tracks both visible height and Safari pan without treating pinch zoom as keyboard',()=>{
 const win={innerHeight:800,visualViewport:{height:340,offsetTop:96,scale:1}};
 assert.deepEqual(viewportBounds(win),{height:340,top:96,keyboard:true});
 win.visualViewport.scale=2;assert.equal(viewportBounds(win).keyboard,false);
 assert.deepEqual(viewportBounds({innerHeight:700}),{height:700,top:0,keyboard:false});
 // Pinch zoom alone (no keyboard) is not a keyboard; a keyboard while Safari has zoomed in still is.
 assert.equal(viewportBounds({innerHeight:800,visualViewport:{height:400,offsetTop:0,scale:2}}).keyboard,false);
 assert.equal(viewportBounds({innerHeight:800,visualViewport:{height:(800-330)/1.1,offsetTop:120,scale:1.1}}).keyboard,true);
});
test('Focused field and first suggestion scroll above keyboard without moving the page',()=>{
 const view={top:100,height:340},container={top:170,bottom:380};
 assert.equal(fieldScrollDelta({top:350,bottom:394},container,view),26);
 assert.equal(fieldScrollDelta({top:250,bottom:294},container,view,410),0);
 assert.equal(fieldScrollDelta({top:310,bottom:354},container,view,410),42);
 assert.equal(fieldScrollDelta({top:150,bottom:194},container,view),-30);
 assert.equal(fieldScrollDelta({top:200,bottom:244},{top:450,bottom:500},view),0);
});
test('Resize, viewport pan and input all remeasure the current focused field after layout',()=>{
 const listeners={},properties={},classes={},queue=[];
 const container={scrollTop:0,getBoundingClientRect:()=>({top:160,bottom:340})};
 const field={matches:()=>true,closest:s=>s==='dialog[open]'?{}:s==='.quick-content,.editor-fields'?container:null,getBoundingClientRect:()=>({top:330,bottom:374})};
 const doc={activeElement:field,documentElement:{style:{setProperty:(k,v)=>properties[k]=v},classList:{toggle:(k,v)=>classes[k]=v}},addEventListener:(k,v)=>listeners['doc:'+k]=v};
 const win={innerHeight:800,visualViewport:{height:360,offsetTop:70,scale:1,addEventListener:(k,v)=>listeners['view:'+k]=v},addEventListener:(k,v)=>listeners[k]=v,requestAnimationFrame:f=>queue.push(f)};
 installDialogViewport(win,doc);
 assert.equal(properties['--dialog-viewport-top'],'70px');assert.equal(classes['keyboard-open'],true);assert.equal(container.scrollTop,46);
 for(const event of ['view:resize','view:scroll','resize','doc:focusin','doc:input'])assert.equal(typeof listeners[event],'function');
 listeners['view:scroll']();listeners['doc:input']();assert.equal(queue.length,1);
 doc.activeElement=null;win.visualViewport.height=800;win.visualViewport.offsetTop=0;queue.shift()();
 assert.equal(classes['keyboard-open'],false);assert.equal(container.scrollTop,46);
});
test('A field low on the screen is lifted to the top of the sheet before the keyboard opens',()=>{
 const container={top:120,bottom:640};
 assert.equal(focusLiftDelta({top:180,bottom:224},container,664),0,'already in the upper part: no scroll');
 assert.equal(focusLiftDelta({top:500,bottom:640},container,664),368,'lifted to container top + 12');
 assert.equal(focusLiftDelta({top:110,bottom:400},{top:120,bottom:640},664),0,'never scrolls backwards');
});
test('Unchanged viewport bounds skip redundant root style writes on input, and focusin reads layout before adding field-focus',()=>{
 const listeners={},events=[],queue=[];let setPropCalls=0,toggleCalls=0;
 const container={scrollTop:0,getBoundingClientRect:()=>{events.push('read-container');return {top:120,bottom:640};}};
 const field={matches:()=>true,closest:s=>s==='dialog[open]'?{}:s==='.quick-content,.editor-fields'?container:null,getBoundingClientRect:()=>{events.push('read-field');return {top:500,bottom:640};}};
 const doc={
  activeElement:field,
  documentElement:{
   style:{setProperty:()=>{setPropCalls++;}},
   classList:{toggle:()=>{toggleCalls++;},add:cls=>events.push('add:'+cls),remove(){}}
  },
  addEventListener:(k,v)=>{(listeners['doc:'+k]??=[]).push(v);}
 };
 const win={innerHeight:800,visualViewport:{height:360,offsetTop:70,scale:1,addEventListener(){}},addEventListener(){},requestAnimationFrame:f=>queue.push(f),setTimeout(){}};
 installDialogViewport(win,doc);
 assert.equal(setPropCalls,2);assert.equal(toggleCalls,1);
 // Typing when viewport did not move must not re-write CSS custom properties or toggle keyboard-open.
 listeners['doc:input'].forEach(fn=>fn({target:field}));
 queue.shift()();
 assert.equal(setPropCalls,2,'no redundant style.setProperty writes on unchanged bounds');
 assert.equal(toggleCalls,1,'no redundant classList.toggle writes on unchanged bounds');
 // Focusin must measure field & container rects BEFORE mutating documentElement.classList.
 events.length=0;container.scrollTop=0;
 listeners['doc:focusin'].forEach(fn=>fn({target:field}));
 assert.deepEqual(events,['read-field','read-container','add:field-focus']);
 assert.ok(container.scrollTop>0);
});
test('iOS Safari edge cases: negative offsetTop clamps to 0, tall textarea stays put, shell scrolls, and keyboard close resets stuck window scroll',()=>{
 // Overscroll bounce can report negative offsetTop; clamp to 0 so dialogs never slide off-screen.
 assert.equal(viewportBounds({innerHeight:800,visualViewport:{height:800,offsetTop:-18,scale:1}}).top,0);
 // Tall textarea spanning the visible window must not snap back to its top while typing.
 assert.equal(fieldScrollDelta({top:120,bottom:520},{top:150,bottom:400},{top:0,height:420}),0);
 // Page-level input inside .shell scrolls .shell above the keyboard, and closing keyboard resets window.scrollY.
 const listeners={},queue=[],scrolled=[];
 const shell={scrollTop:0,getBoundingClientRect:()=>({top:0,bottom:360})};
 const pageField={matches:()=>true,closest:s=>s==='.shell'?shell:null,getBoundingClientRect:()=>({top:330,bottom:380})};
 const doc={
  activeElement:pageField,
  documentElement:{style:{setProperty(){}},classList:{toggle(){},add(){},remove(){}}},
  addEventListener:(k,v)=>{(listeners['doc:'+k]??=[]).push(v);}
 };
 const win={
  innerHeight:800,scrollY:92,
  scrollTo:(x,y)=>scrolled.push([x,y]),
  visualViewport:{height:360,offsetTop:0,scale:1,addEventListener:(k,v)=>listeners['view:'+k]=v},
  addEventListener(){},requestAnimationFrame:f=>queue.push(f),setTimeout(fn){fn();}
 };
 installDialogViewport(win,doc);
 assert.ok(shell.scrollTop>0,'page input inside .shell is scrolled above the keyboard');
 assert.equal(scrolled.length,0,'do not reset scroll while keyboard is open');
 win.visualViewport.height=800;doc.activeElement=null;
 listeners['view:resize']();queue.shift()();
 assert.deepEqual(scrolled,[[0,0]],'closing keyboard resets stuck iOS window scroll');
});
test('Typing does not scroll the sheet to chase the suggestion list, and composing never scrolls',()=>{
 const listeners={},queue=[];
 const container={scrollTop:0,getBoundingClientRect:()=>({top:120,bottom:400})};
 const suggestion={getBoundingClientRect:()=>({bottom:460})};
 const field={matches:()=>true,closest:s=>s==='dialog[open]'?{}:s==='.quick-content,.editor-fields'?container:s==='.name-field-group'?{querySelector:()=>suggestion}:null,getBoundingClientRect:()=>({top:300,bottom:344})};
 const doc={activeElement:field,documentElement:{style:{setProperty(){}},classList:{toggle(){},add(){},remove(){}}},addEventListener:(k,v)=>{(listeners['doc:'+k]??=[]).push(v);}};
 const win={innerHeight:800,visualViewport:{height:420,offsetTop:0,scale:1,addEventListener:(k,v)=>listeners['view:'+k]=v},addEventListener(){},requestAnimationFrame:f=>queue.push(f),setTimeout(){}};
 installDialogViewport(win,doc);
 const initial=container.scrollTop;
 listeners['doc:input'].forEach(fn=>fn({target:field,isComposing:false}));queue.shift()();
 assert.equal(container.scrollTop,initial,'input alone does not scroll for suggestions');
 listeners['view:resize']();queue.shift()();
 assert.ok(container.scrollTop>initial,'a real viewport change still reveals the suggestion');
});
test('A tapped iOS keyboard suggestion that Safari did not apply replaces the word before the caret',async()=>{
 const {replaceWordBeforeCaret,installSuggestionFallback}=await import('../src/ui/dialog-viewport.js');
 assert.deepEqual(replaceWordBeforeCaret('mieng',5,'miếng'),{value:'miếng',caret:5});
 assert.deepEqual(replaceWordBeforeCaret('com ga',6,'gà'),{value:'com gà',caret:6});
 assert.deepEqual(replaceWordBeforeCaret('banh mi thit',7,'mì'),{value:'banh mì thit',caret:7});
 const listeners={},timers=[],inputs=[];
 const field={value:'mieng',selectionEnd:5,matches:()=>true,setSelectionRange(a){this.caret=a;},dispatchEvent:e=>inputs.push(e.type)};
 const doc={activeElement:field,addEventListener:(k,v)=>listeners[k]=v};
 const win={setTimeout:f=>timers.push(f),Event:class{constructor(type){this.type=type;}}};
 installSuggestionFallback(win,doc);
 listeners.beforeinput({inputType:'insertText',data:'g',target:field});assert.equal(timers.length,0);
 listeners.beforeinput({inputType:'insertReplacementText',data:'miếng',target:field});timers.shift()();
 assert.equal(field.value,'miếng');assert.equal(field.caret,5);assert.deepEqual(inputs,['input']);
 // Safari applied it itself: leave the field alone.
 field.value='mieng';listeners.beforeinput({inputType:'insertReplacementText',data:'miếng',target:field});field.value='miếng';timers.shift()();
 assert.deepEqual(inputs,['input']);
});
test('Keyboard debug log stays off unless ?debug-input=1 turns it on',async()=>{
 const {installInputDebug}=await import('../src/ui/dialog-viewport.js');
 const store=new Map(),listeners={};
 const mk=search=>({location:{search},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},navigator:{userAgent:'x (iPhone)'},setTimeout(){}});
 const el={style:{},setAttribute(){},appendChild(){},textContent:''};
 const doc={createElement:()=>({...el}),querySelector:()=>null,body:{appendChild(){}},addEventListener:(k,v)=>listeners[k]=v};
 assert.equal(installInputDebug(mk(''),doc),false);assert.equal(Object.keys(listeners).length,0);
 assert.equal(installInputDebug(mk('?debug-input=1'),doc),true);assert.ok(listeners.beforeinput);
 assert.equal(installInputDebug(mk(''),doc),true,'flag persists for the installed PWA');
 assert.equal(installInputDebug(mk('?debug-input=0'),doc),false);
});
