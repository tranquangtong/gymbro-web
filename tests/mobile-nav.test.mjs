import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const css=readFileSync(new URL('../assets/style.css',import.meta.url),'utf8');
const app=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');

test('phone layout docks the notes FAB half off the left edge with a 44px tap width',()=>{
  assert.match(css,/--notes-left:calc\(env\(safe-area-inset-left\) - 28px\)/);
  assert.match(css,/\.notes-fab-btn::after\{[^}]*left:50%;right:-16px\}/);
});

test('phone layout hides the back-to-top button',()=>{
  assert.match(css,/@media \(max-width:620px\)\{\s*\/\*[^*]*\*\/\s*\.scroll-top\{display:none\}/);
});

// Runs the real handler from app.js against a minimal DOM.
function tapTab({phone=true,target='history',current='history',scrollTop=500,reduced=false}={}){
  const source=app.match(/document\.addEventListener\('click',e=>\{\n  const link=e\.target\.closest\?\.\('\.nav-link\[data-route\]'\);[\s\S]*?\n\}\);/)?.[0];
  assert.ok(source,'active-tab click handler exists');
  let handler,prevented=false,scrolled=null;
  const document={addEventListener:(_,fn)=>{handler=fn;}};
  const shell={scrollTop,scrollTo:options=>{scrolled=options;}};
  new Function('document','phoneChart','route','$','matchMedia',source)(document,{matches:phone},()=>current,()=>shell,()=>({matches:reduced}));
  handler({target:{closest:()=>({dataset:{route:target}})},preventDefault:()=>{prevented=true;}});
  return {prevented,scrolled};
}

test('tapping the active tab scrolls to top, honouring reduced motion',()=>{
  assert.deepEqual(tapTab(),{prevented:true,scrolled:{top:0,behavior:'smooth'}});
  assert.deepEqual(tapTab({reduced:true}).scrolled,{top:0,behavior:'auto'});
});

test('other tabs, the top of the page and desktop keep default link behaviour',()=>{
  for(const options of [{target:'dashboard'},{scrollTop:0},{phone:false}])
    assert.deepEqual(tapTab(options),{prevented:false,scrolled:null});
});
