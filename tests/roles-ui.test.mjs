import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dateLabel} from '../src/core/core.js';
import {chooseDashboardDate,energyHero,renderEnergyHero} from '../src/ui/dashboard.js';
import {firebaseSettings} from '../src/ui/firebase-ui.js';
import {
  notesForDate,
  notesForTarget,
  upcomingNotes,
  renderDayNotesCard,
  renderUpcomingNotesCard,
  renderLogNotes,
  renderTrainerClientsCard,
  renderTrainerClientsMenu,
  renderTrainerClientsNav,
  renderAdminUsersList,
  formatClientLoadProgress,
  renderClientLoadOverlay,
} from '../src/ui/roles-ui.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=name=>`<svg data-icon="${name}"></svg>`;
const button=(text,action,cls='',ico='',extra='')=>`<button class="button ${cls}" data-action="${action}" ${extra}>${text}</button>`;
const card=(title,subtitle,body,tools='',cls='')=>`<section class="card ${cls}"><h2>${title}</h2><p>${subtitle}</p>${tools}${body}</section>`;

test('chooseDashboardDate allows future dates only when allowFuture is true',()=>{
  assert.throws(()=>chooseDashboardDate('2026-12-05','2026-12-01'));
  assert.equal(chooseDashboardDate('2026-12-05','2026-12-01',{allowFuture:true}),'2026-12-05');
  assert.equal(chooseDashboardDate('2026-12-01','2026-12-01',{allowFuture:true}),null);
  assert.throws(()=>chooseDashboardDate('2026-02-30','2026-12-01',{allowFuture:true}));
});

test('renderEnergyHero hides target-setting button in readOnly mode',()=>{
  const h=energyHero([],{});
  assert.match(renderEnergyHero(h,{readOnly:false}),/data-action="new-profile"/);
  assert.doesNotMatch(renderEnergyHero(h,{readOnly:true}),/data-action="new-profile"/);
});

test('CoachNotes filtering separates day-level, target-level, and upcoming notes and ignores deleted rows',()=>{
  const notes=[
    {id:'1',date:'2026-12-01',text:'Day note',target_kind:'',target_id:'',created_at:'2026-12-01T08:00:00Z',deleted:false},
    {id:'2',date:'2026-12-01',text:'Meal note',target_kind:'WebMeals',target_id:'m1',created_at:'2026-12-01T09:00:00Z',deleted:false},
    {id:'3',date:'2026-12-03',text:'Future later',target_kind:'',target_id:'',created_at:'2026-12-01T10:00:00Z',deleted:false},
    {id:'4',date:'2026-12-02',text:'Future soon',target_kind:'',target_id:'',created_at:'2026-12-01T10:00:00Z',deleted:false},
    {id:'5',date:'2026-12-02',text:'Deleted future',target_kind:'',target_id:'',created_at:'2026-12-01T10:00:00Z',deleted:true},
  ];
  assert.deepEqual(notesForDate(notes,'2026-12-01').map(n=>n.id),['1']);
  assert.deepEqual(notesForTarget(notes,'WebMeals','m1').map(n=>n.id),['2']);
  assert.deepEqual(upcomingNotes(notes,'2026-12-01').map(n=>n.id),['4','3']);
});

test('Client sees coach notes read-only with escaped text and no edit/delete/add controls',()=>{
  const notes=[{id:'n1',date:'2026-12-02',text:'Tập <script>alert(1)</script> 3x10',author_uid:'coach-1',author_name:'<b>HLV A</b>',target_kind:'',target_id:'',deleted:false}];
  const dayHtml=renderDayNotesCard({date:'2026-12-02',notes,canWrite:false,canEditNote:()=>false,esc,dateLabel,button,card});
  assert.match(dayHtml,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(dayHtml,/<script>/);
  assert.match(dayHtml,/&lt;b&gt;HLV A&lt;\/b&gt;/);
  assert.doesNotMatch(dayHtml,/data-action="note-(open|edit|delete)"/);

  assert.equal(renderDayNotesCard({date:'2026-12-02',notes:[],canWrite:false,canEditNote:()=>false,esc,dateLabel,button,card}),'');

  const upcomingHtml=renderUpcomingNotesCard({notes,canEditNote:()=>false,esc,dateLabel,card});
  assert.match(upcomingHtml,/Lịch HLV sắp tới/);
  assert.doesNotMatch(upcomingHtml,/data-action="note-(edit|delete)"/);
});

test('Trainer sees edit/delete controls only on own notes and no inline day add button',()=>{
  const own={id:'n1',date:'2026-12-01',text:'Own note',author_uid:'coach-1',author_name:'HLV A',target_kind:'WebWorkouts',target_id:'w1',deleted:false};
  const other={id:'n2',date:'2026-12-01',text:'Other note',author_uid:'admin-1',author_name:'Admin',target_kind:'WebWorkouts',target_id:'w1',deleted:false};
  const canEditNote=n=>n.author_uid==='coach-1';

  assert.equal(renderDayNotesCard({date:'2026-12-01',notes:[],canWrite:true,canEditNote,esc,dateLabel,button,card}),'');
  const dayHtml=renderDayNotesCard({date:'2026-12-01',notes:[own,other],canWrite:true,canEditNote,esc,dateLabel,button,card});
  assert.doesNotMatch(dayHtml,/data-action="note-open"/);
  assert.match(dayHtml,/data-note-id="n1"/);
  assert.match(dayHtml,/data-action="note-edit" data-id="n1"/);
  assert.doesNotMatch(dayHtml,/data-action="note-edit" data-id="n2"/);

  const logHtml=renderLogNotes({notes:[own,other],canEditNote,esc,dateLabel});
  assert.match(logHtml,/data-action="note-edit" data-id="n1"/);
  assert.match(logHtml,/data-action="note-delete" data-id="n1"/);
  assert.doesNotMatch(logHtml,/data-action="note-edit" data-id="n2"/);
  assert.doesNotMatch(logHtml,/data-action="note-delete" data-id="n2"/);
});

test('Admin user list renders Admin badge with two trainer selects (no role select) for self, role select for trainer, and role+trainer selects for client',()=>{
  const users=[
    {uid:'u-admin',email:'admin@example.com',role:'admin',trainer_uid:'u-coach'},
    {uid:'u-coach',email:'coach@example.com',role:'trainer',trainer_uid:null},
    {uid:'u-client',email:'client@example.com',role:'client',trainer_uid:'u-coach'},
  ];
  const html=renderAdminUsersList({users,currentUid:'u-admin',canManageRoles:true,esc,button});
  assert.match(html,/role-badge admin">Admin<\/span>/);
  assert.doesNotMatch(html,/admin-role-select" data-uid="u-admin"/);
  assert.match(html,/<span>HLV 1<\/span><select class="admin-trainer-select" data-uid="u-admin" data-slot="1" data-current="u-coach"[^>]*><option value="">Chưa gán<\/option><option value="u-coach" selected>coach@example\.com<\/option><\/select>/);
  assert.match(html,/<span>HLV 2<\/span><select class="admin-trainer-select" data-uid="u-admin" data-slot="2" data-current=""[^>]*><option value="">Chưa gán<\/option><\/select>/);
  assert.match(html,/admin-role-select" data-uid="u-coach"/);
  assert.doesNotMatch(html,/admin-trainer-select" data-uid="u-coach"/);
  assert.match(html,/admin-role-select" data-uid="u-client"/);
  assert.match(html,/admin-trainer-select" data-uid="u-client" data-slot="1" data-current="u-coach"/);
  assert.match(html,/admin-trainer-select" data-uid="u-client" data-slot="2" data-current=""/);
  assert.doesNotMatch(html,/data-action="admin-owner"[^>]*data-uid="u-admin"/);
  assert.equal((html.match(/data-action="admin-owner"/g)||[]).length,2);
});

test('Admin user list prefills HLV 1 / HLV 2 from trainer_uids (with trainer_uid fallback) and excludes the other slot trainer',()=>{
  const users=[
    {uid:'u-admin',email:'admin@example.com',role:'admin',trainer_uids:[]},
    {uid:'t1',email:'t1@example.com',role:'trainer'},
    {uid:'t2',email:'t2@example.com',role:'trainer'},
    {uid:'t3',email:'t3@example.com',role:'trainer'},
    {uid:'c-two',email:'two@example.com',role:'client',trainer_uids:['t1','t2'],trainer_uid:'t1'},
    {uid:'c-one',email:'one@example.com',role:'client',trainer_uids:['t2'],trainer_uid:'t2'},
    {uid:'c-legacy',email:'legacy@example.com',role:'client',trainer_uid:'t3'},
  ];
  const html=renderAdminUsersList({users,currentUid:'u-admin',canManageRoles:true,esc,button});
  const selectHtml=(uid,slot)=>{
    const m=html.match(new RegExp(`<select class="admin-trainer-select" data-uid="${uid}" data-slot="${slot}"[^>]*>[\\s\\S]*?<\\/select>`));
    assert.ok(m,`select missing for ${uid} slot ${slot}`);
    return m[0];
  };

  const two1=selectHtml('c-two',1);
  assert.match(two1,/data-current="t1"/);
  assert.match(two1,/<option value="t1" selected>t1@example\.com<\/option>/);
  assert.match(two1,/<option value="t3">t3@example\.com<\/option>/);
  assert.doesNotMatch(two1,/value="t2"/);

  const two2=selectHtml('c-two',2);
  assert.match(two2,/data-current="t2"/);
  assert.match(two2,/<option value="t2" selected>t2@example\.com<\/option>/);
  assert.match(two2,/<option value="t3">t3@example\.com<\/option>/);
  assert.doesNotMatch(two2,/value="t1"/);

  const one1=selectHtml('c-one',1);
  assert.match(one1,/data-current="t2"/);
  assert.match(one1,/<option value="t1">t1@example\.com<\/option>/);
  assert.match(one1,/<option value="t2" selected>t2@example\.com<\/option>/);
  assert.match(one1,/<option value="t3">t3@example\.com<\/option>/);

  const one2=selectHtml('c-one',2);
  assert.match(one2,/data-current=""/);
  assert.match(one2,/<option value="t1">t1@example\.com<\/option>/);
  assert.match(one2,/<option value="t3">t3@example\.com<\/option>/);
  assert.doesNotMatch(one2,/value="t2"/);

  const leg1=selectHtml('c-legacy',1);
  assert.match(leg1,/data-current="t3"/);
  assert.match(leg1,/<option value="t3" selected>t3@example\.com<\/option>/);

  const leg2=selectHtml('c-legacy',2);
  assert.match(leg2,/data-current=""/);
  assert.doesNotMatch(leg2,/value="t3"/);
});

test('Legacy admin rows render account access without role or assignment selects',()=>{
  const users=[{uid:'self',email:'admin@example.com'},{uid:'client',email:'client@example.com'}];
  const html=renderAdminUsersList({users,currentUid:'self',canManageRoles:false,esc,button});
  assert.doesNotMatch(html,/<select\b/);
  assert.match(html,/data-action="admin-owner"[^>]*data-uid="client"/);
  assert.doesNotMatch(html,/data-action="admin-owner"[^>]*data-uid="self"/);
});

test('Trainer clients card lists clients with Xem button and exit button for active client',()=>{
  const html=renderTrainerClientsCard({
    clients:[
      {uid:'c1',email:'c1@example.com',display_name:'Client 1'},
      {uid:'c2',email:'c2@example.com',display_name:''},
    ],
    currentOwnerUid:'c1',
    esc,
    card,
    button,
  });
  assert.match(html,/Học viên của tôi/);
  assert.match(html,/data-action="exit-client-view"/);
  assert.match(html,/data-action="trainer-open-client"[^>]*data-uid="c2"/);
});

test('firebaseSettings hides edit/import controls in readOnly mode and does not render trainer clients card',()=>{
  const state={
    connected:true,
    localPending:2,
    accountProfile:{},
    repo:{title:'Khách hàng · dữ liệu UID c1',readOnly:true,s:{auth:{currentUser:{email:'coach@example.com',emailVerified:true}},sessionExpiresAt:Date.now()+86400000}},
  };
  const html=firebaseSettings({state,profile:{},fmt:v=>String(v??'—'),esc,card,button,heading:()=>''});
  assert.doesNotMatch(html,/trainer-clients-card/);
  assert.match(html,/data-action="exit-client-view"/);
  assert.doesNotMatch(html,/data-action="new-profile"/);
  assert.doesNotMatch(html,/id="migration-file"/);
  assert.doesNotMatch(html,/data-action="upload-local"/);
  const appSource=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
  assert.doesNotMatch(appSource,/renderTrainerClientsCard/);
});

test('renderTrainerClientsNav renders closed trigger and open dropdown with ARIA, clients, active mark, refresh, and exit',()=>{
  const clients=[
    {uid:'c1',email:'c1@example.com',display_name:'Client 1'},
    {uid:'c2',email:'c2@example.com',display_name:''},
  ];
  const closed=renderTrainerClientsNav({clients,open:false,currentOwnerUid:'coach-1',viewingClient:false,esc,icon});
  assert.match(closed,/id="trainer-clients-button"/);
  assert.match(closed,/DS Học Viên/);
  assert.match(closed,/data-action="trainer-clients-toggle"/);
  assert.match(closed,/aria-haspopup="menu"/);
  assert.match(closed,/aria-expanded="false"/);
  assert.match(closed,/aria-controls="trainer-clients-menu"/);
  assert.doesNotMatch(closed,/role="menu"/);

  const openedViewing=renderTrainerClientsNav({clients,open:true,currentOwnerUid:'c1',viewingClient:true,esc,icon});
  assert.match(openedViewing,/aria-expanded="true"/);
  assert.match(openedViewing,/is-viewing/);
  assert.match(openedViewing,/id="trainer-clients-menu"[^>]*role="menu"/);
  assert.match(openedViewing,/role="menuitem"[^>]*data-action="trainer-refresh-clients"/);
  assert.match(openedViewing,/role="menuitem"[^>]*class="trainer-clients-item is-active"[^>]*aria-current="true"/);
  assert.match(openedViewing,/Đang xem/);
  assert.match(openedViewing,/role="menuitem"[^>]*data-action="trainer-open-client" data-uid="c2" data-email="c2@example\.com" data-name=""/);
  assert.match(openedViewing,/role="menuitem"[^>]*data-action="exit-client-view"[^>]*>.*Quay về dữ liệu của tôi/);

  const openedOwn=renderTrainerClientsNav({clients,open:true,currentOwnerUid:'coach-1',viewingClient:false,esc,icon});
  assert.doesNotMatch(openedOwn,/data-action="exit-client-view"/);
  assert.doesNotMatch(openedOwn,/Đang xem/);
});

test('renderTrainerClientsMenu handles loading, empty, opening spinner, and escapes untrusted fields',()=>{
  const loadingHtml=renderTrainerClientsMenu({clients:[],loading:true,esc,icon});
  assert.match(loadingHtml,/Đang tải danh sách học viên…/);
  assert.match(loadingHtml,/data-action="trainer-refresh-clients"[^>]*disabled aria-disabled="true" aria-busy="true"/);

  const emptyHtml=renderTrainerClientsMenu({clients:[],loading:false,esc,icon});
  assert.match(emptyHtml,/Chưa có học viên nào được gán/);

  const openingHtml=renderTrainerClientsMenu({
    clients:[
      {uid:'c1',email:'c1@example.com',display_name:'<script>alert(1)</script>'},
      {uid:'c2',email:'c2@example.com',display_name:'Client 2'},
    ],
    openingUid:'c1',
    viewingClient:true,
    esc,
    icon,
  });
  assert.doesNotMatch(openingHtml,/<script>/);
  assert.match(openingHtml,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(openingHtml,/data-action="trainer-open-client" data-uid="c1"[^>]*disabled aria-disabled="true" aria-busy="true"/);
  assert.match(openingHtml,/btn-spinner[^>]*><\/span>Đang mở…/);
  assert.match(openingHtml,/data-action="trainer-open-client" data-uid="c2"[^>]*disabled aria-disabled="true"/);
  assert.doesNotMatch(openingHtml,/data-uid="c2"[^>]*aria-busy="true"/);
  assert.match(openingHtml,/data-action="exit-client-view" disabled aria-disabled="true"/);
});

test('trainer-open-client handler sets 30-day history range and navigates to history',()=>{
  const appSource=readFileSync(new URL('../src/app.js',import.meta.url),'utf8');
  const match=appSource.match(/if\(a==='trainer-open-client'\)\{[\s\S]*?\r?\n  \}/);
  assert.ok(match,'trainer-open-client handler should exist in src/app.js');
  const block=match[0];
  assert.match(block,/state\.historyFrom=shiftDate\(today\(\),-29\)/);
  assert.match(block,/state\.historyTo=today\(\)/);
  assert.match(block,/location\.hash='history'/);
  assert.doesNotMatch(block,/location\.hash='dashboard'/);
});

test('formatClientLoadProgress computes determinate percent/text and falls back to indeterminate',()=>{
  assert.deepEqual(formatClientLoadProgress(null),{determinate:false,done:0,total:0,percent:null,text:''});
  assert.deepEqual(formatClientLoadProgress({done:1,total:0}),{determinate:false,done:0,total:0,percent:null,text:''});
  assert.deepEqual(formatClientLoadProgress({done:3,total:5}),{determinate:true,done:3,total:5,percent:60,text:'3/5 mục'});
  assert.deepEqual(formatClientLoadProgress({done:9,total:5}),{determinate:true,done:5,total:5,percent:100,text:'5/5 mục'});
  assert.deepEqual(formatClientLoadProgress({done:-2,total:5}),{determinate:true,done:0,total:5,percent:0,text:'0/5 mục'});
});

test('renderClientLoadOverlay renders indeterminate and determinate progress with escaped label',()=>{
  const indet=renderClientLoadOverlay({label:'<client>@example.com',progress:null,esc});
  assert.match(indet,/load-top-bar indeterminate/);
  assert.doesNotMatch(indet,/aria-valuenow=/);
  assert.match(indet,/Đang tải dữ liệu của &lt;client&gt;@example\.com…/);
  assert.doesNotMatch(indet,/<client>/);
  assert.match(indet,/load-status-meta" hidden/);

  const det=renderClientLoadOverlay({label:'client@example.com',progress:{done:3,total:5},esc});
  assert.match(det,/load-top-bar determinate/);
  assert.match(det,/aria-valuenow="60"/);
  assert.match(det,/style="width:60%"/);
  assert.match(det,/3\/5 mục/);
});

test('Trainer clients card disables all Xem buttons and shows spinner on the opening client',()=>{
  const html=renderTrainerClientsCard({
    clients:[
      {uid:'c1',email:'c1@example.com',display_name:'Client 1'},
      {uid:'c2',email:'c2@example.com',display_name:'Client 2'},
      {uid:'c3',email:'c3@example.com',display_name:'Client 3'},
    ],
    currentOwnerUid:'c1',
    openingUid:'c2',
    esc,
    card,
    button,
  });
  assert.match(html,/data-action="trainer-open-client"[^>]*data-uid="c2"[^>]*disabled aria-disabled="true" aria-busy="true"><span class="btn-spinner" aria-hidden="true"><\/span>Đang mở…<\/button>/);
  assert.match(html,/data-action="trainer-open-client"[^>]*data-uid="c3"[^>]*disabled aria-disabled="true">Xem<\/button>/);
  assert.doesNotMatch(html,/data-uid="c3"[^>]*aria-busy="true"/);
});

test('Admin user list disables all Mở dữ liệu buttons and shows spinner on the opening user',()=>{
  const users=[
    {uid:'u-admin',email:'admin@example.com',role:'admin'},
    {uid:'u-coach',email:'coach@example.com',role:'trainer'},
    {uid:'u-client',email:'client@example.com',role:'client'},
  ];
  const html=renderAdminUsersList({users,currentUid:'u-admin',canManageRoles:true,openingUid:'u-client',esc,button});
  assert.match(html,/data-action="admin-owner"[^>]*data-uid="u-client"[^>]*disabled aria-disabled="true" aria-busy="true"><span class="btn-spinner" aria-hidden="true"><\/span>Đang mở…<\/button>/);
  assert.match(html,/data-action="admin-owner"[^>]*data-uid="u-coach"[^>]*disabled aria-disabled="true">Mở dữ liệu<\/button>/);
  assert.doesNotMatch(html,/data-uid="u-coach"[^>]*aria-busy="true"/);
});
