import test from 'node:test';
import assert from 'node:assert/strict';
import {dateLabel} from '../src/core/core.js';
import {
  notesSeenKey,
  readNotesSeen,
  writeNotesSeen,
  isNoteUnread,
  countUnreadNotes,
  unreadNoteIds,
  latestNoteTimestamp,
  noteTargetLabel,
  groupClientNotes,
  trainerHistoryNotes,
  canEnterToSend,
  trainerComposerHint,
  shouldSubmitOnEnter,
  formatBadgeCount,
  renderNotesFabButton,
  renderTrainerNotesHistory,
  renderTrainerNotesPanel,
  renderClientNotesPanel,
} from '../src/ui/notes-fab.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=name=>`<svg data-icon="${name}"></svg>`;

test('notesSeen storage helpers read, write, and swallow storage errors',()=>{
  const map=new Map();
  const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
  assert.equal(notesSeenKey('u1'),'gymbro.v2.notesSeen.u1');
  assert.equal(readNotesSeen(storage,'u1'),'');
  assert.equal(writeNotesSeen(storage,'u1','2026-12-02T09:00:00Z'),true);
  assert.equal(readNotesSeen(storage,'u1'),'2026-12-02T09:00:00Z');

  const broken={getItem(){throw Error('blocked');},setItem(){throw Error('quota');}};
  assert.equal(readNotesSeen(broken,'u1'),'');
  assert.equal(writeNotesSeen(broken,'u1','2026-12-02T09:00:00Z'),false);
});

test('unread counting filters by active notes, other authors, and updated_at > lastSeen',()=>{
  const notes=[
    {id:'n1',date:'2026-12-01',text:'Old note',author_uid:'coach-1',updated_at:'2026-12-01T08:00:00Z',deleted:false},
    {id:'n2',date:'2026-12-02',text:'New note',author_uid:'coach-1',updated_at:'2026-12-02T10:00:00Z',deleted:false},
    {id:'n3',date:'2026-12-02',text:'Own note',author_uid:'client-1',updated_at:'2026-12-02T11:00:00Z',deleted:false},
    {id:'n4',date:'2026-12-02',text:'Deleted note',author_uid:'coach-1',updated_at:'2026-12-02T12:00:00Z',deleted:true},
  ];
  assert.equal(countUnreadNotes(notes,{currentUid:'client-1',lastSeen:''}),2);
  assert.equal(countUnreadNotes(notes,{currentUid:'client-1',lastSeen:'2026-12-01T09:00:00Z'}),1);
  assert.deepEqual([...unreadNoteIds(notes,{currentUid:'client-1',lastSeen:'2026-12-01T09:00:00Z'})],['n2']);
  assert.equal(isNoteUnread(notes[2],{currentUid:'client-1',lastSeen:''}),false);
  assert.equal(isNoteUnread(notes[3],{currentUid:'client-1',lastSeen:''}),false);
  assert.equal(latestNoteTimestamp(notes,{currentUid:'client-1',lastSeen:'2026-12-02T09:30:00Z'}),'2026-12-02T10:00:00Z');
  assert.equal(latestNoteTimestamp(notes,{currentUid:'client-1',lastSeen:'2026-12-03T09:30:00Z'}),'2026-12-03T09:30:00Z');
  assert.equal(isNoteUnread(notes[1],{lastSeen:'2026-12-02T17:00:00+07:00'}),false);
});

test('noteTargetLabel formats day, meal, workout, and fallback labels',()=>{
  const data={
    WebMeals:[
      {id:'m1',meal:'lunch',food:'Cơm gà xé',skipped:false},
      {id:'m2',meal:'breakfast',food:'',skipped:true},
    ],
    WebWorkouts:[
      {id:'w1',kind:'strength',exercise:'Squat'},
      {id:'w2',kind:'rest',exercise:'Ngày nghỉ'},
    ],
  };
  assert.equal(noteTargetLabel({target_kind:'',target_id:''},data),'Cả ngày');
  assert.equal(noteTargetLabel({target_kind:'WebMeals',target_id:'m1'},data),'Ăn uống: Cơm gà xé');
  assert.equal(noteTargetLabel({target_kind:'WebMeals',target_id:'m2'},data),'Ăn uống: Đã bỏ bữa sáng');
  assert.equal(noteTargetLabel({target_kind:'WebMeals',target_id:'missing'},data),'Ăn uống');
  assert.equal(noteTargetLabel({target_kind:'WebWorkouts',target_id:'w1'},data),'Tập luyện: Squat');
  assert.equal(noteTargetLabel({target_kind:'WebWorkouts',target_id:'w2'},data),'Tập luyện: Ngày nghỉ');
  assert.equal(noteTargetLabel({target_kind:'WebWorkouts',target_id:'missing'},data),'Tập luyện');
});

test('groupClientNotes splits Sắp tới (date > today) and Đã qua (date <= today), newest first',()=>{
  const notes=[
    {id:'a',date:'2026-12-01',updated_at:'2026-12-01T08:00:00Z',deleted:false},
    {id:'b',date:'2026-12-02',updated_at:'2026-12-02T09:00:00Z',deleted:false},
    {id:'c',date:'2026-12-04',updated_at:'2026-12-02T07:00:00Z',deleted:false},
    {id:'d',date:'2026-12-05',updated_at:'2026-12-02T12:00:00Z',deleted:false},
    {id:'e',date:'2026-12-05',updated_at:'2026-12-02T13:00:00Z',deleted:true},
  ];
  const grouped=groupClientNotes(notes,'2026-12-02');
  assert.deepEqual(grouped.upcoming.map(n=>n.id),['d','c']);
  assert.deepEqual(grouped.past.map(n=>n.id),['b','a']);
});

test('formatBadgeCount and renderNotesFabButton render accessible FAB and polite live badge',()=>{
  assert.equal(formatBadgeCount(0),'');
  assert.equal(formatBadgeCount(4),'4');
  assert.equal(formatBadgeCount(120),'99+');

  const trainerBtn=renderNotesFabButton({mode:'trainer',unreadCount:5,open:false,icon,esc});
  assert.match(trainerBtn,/id="notes-fab-btn"/);
  assert.match(trainerBtn,/aria-label="Nhận xét cho ngày đang chọn"/);
  assert.doesNotMatch(trainerBtn,/notes-fab-badge/);

  const clientBtn=renderNotesFabButton({mode:'client',unreadCount:3,open:false,icon,esc});
  assert.match(clientBtn,/aria-live="polite"/);
  assert.match(clientBtn,/>3<\/span>/);
  assert.match(clientBtn,/3 chưa đọc/);
});

test('renderTrainerNotesPanel shows selected-date header, history before composer, no day list, and own edit/delete controls',()=>{
  const own={id:'n1',date:'2026-12-05',text:'Tăng <b>protein</b>',author_uid:'coach-1',author_name:'HLV A'};
  const other={id:'n2',date:'2026-12-05',text:'Note admin',author_uid:'admin-1',author_name:'Admin'};
  const html=renderTrainerNotesPanel({
    date:'2026-12-05',
    allNotes:[own,other],
    canEditNote:n=>n.author_uid==='coach-1',
    esc,
    dateLabel,
    icon,
  });
  assert.match(html,new RegExp(`Nhận xét cho ${dateLabel('2026-12-05')}`));
  assert.doesNotMatch(html,/type="date"/);
  assert.doesNotMatch(html,/notes-fab-trainer-list/);
  assert.match(html,/maxlength="2000"/);
  assert.match(html,/>Gửi<\/button>/);
  assert.match(html,/&lt;b&gt;protein&lt;\/b&gt;/);
  assert.match(html,/data-action="note-edit" data-id="n1"/);
  assert.match(html,/data-action="note-delete" data-id="n1"/);
  assert.doesNotMatch(html,/data-action="note-edit" data-id="n2"/);
  assert.doesNotMatch(html,/data-action="note-delete" data-id="n2"/);
  assert.doesNotMatch(html,/<button\b[^>]*>(?:(?!<\/button>).)*<button\b/s);
  assert.ok(html.indexOf('notes-fab-trainer-history')<html.indexOf('id="notes-fab-form"'));
});

test('renderClientNotesPanel groups notes, highlights unread, escapes text, and omits edit/create controls',()=>{
  const notes=[
    {id:'u1',date:'2026-12-05',text:'<script>x</script>',author_uid:'coach-1',author_name:'<b>HLV</b>',target_kind:'',target_id:'',updated_at:'2026-12-02T10:00:00Z',deleted:false},
    {id:'p1',date:'2026-12-01',text:'Tốt lắm',author_uid:'coach-1',author_name:'HLV',target_kind:'WebMeals',target_id:'m1',updated_at:'2026-12-01T10:00:00Z',deleted:false},
  ];
  const groups=groupClientNotes(notes,'2026-12-02');
  const html=renderClientNotesPanel({
    groups,
    data:{WebMeals:[{id:'m1',meal:'lunch',food:'Phở bò'}]},
    unreadIds:new Set(['u1']),
    esc,
    dateLabel,
    icon,
  });
  assert.match(html,/Sắp tới/);
  assert.match(html,/Đã qua/);
  assert.match(html,/notes-inbox-item is-unread" data-action="notes-fab-jump" data-note-id="u1"/);
  assert.match(html,/&lt;script&gt;x&lt;\/script&gt;/);
  assert.doesNotMatch(html,/<script>/);
  assert.match(html,/&lt;b&gt;HLV&lt;\/b&gt;/);
  assert.match(html,/Ăn uống: Phở bò/);
  assert.match(html,/Cả ngày/);
  assert.doesNotMatch(html,/data-action="note-(open|edit|delete)"/);
  assert.doesNotMatch(html,/<textarea/);
});

test('trainerHistoryNotes filters active notes and sorts newest first',()=>{
  const notes=[
    {id:'n1',date:'2026-12-01',text:'Old',updated_at:'2026-12-01T08:00:00Z',deleted:false},
    {id:'n2',date:'2026-12-03',text:'Newest',updated_at:'2026-12-03T10:00:00Z',deleted:false},
    {id:'n3',date:'2026-12-02',text:'Deleted',updated_at:'2026-12-04T10:00:00Z',deleted:true},
    {id:'n4',date:'2026-12-02',text:'Middle',updated_at:'2026-12-02T09:00:00Z',deleted:false},
  ];
  assert.deepEqual(trainerHistoryNotes(notes).map(n=>n.id),['n2','n4','n1']);
});

test('renderTrainerNotesHistory renders empty state, marks the currently selected day, and gates edit/delete without nested buttons',()=>{
  const emptyHtml=renderTrainerNotesHistory({allNotes:[],selectedDate:'2026-12-05',data:{},esc,dateLabel});
  assert.match(emptyHtml,/Lịch sử nhận xét/);
  assert.match(emptyHtml,/Chưa có nhận xét nào\./);
  assert.doesNotMatch(emptyHtml,/data-action="notes-fab-jump"/);

  const notes=[
    {id:'h1',date:'2026-12-01',text:'Giữ <b>nhịp</b> đều',author_uid:'admin-1',target_kind:'',target_id:'',updated_at:'2026-12-01T08:00:00Z',deleted:false},
    {id:'h2',date:'2026-12-05',text:'Tăng đạm bữa trưa',author_uid:'coach-1',target_kind:'WebMeals',target_id:'m1',updated_at:'2026-12-05T10:00:00Z',deleted:false},
    {id:'h3',date:'2026-12-05',text:'Đã xóa',author_uid:'coach-1',target_kind:'',target_id:'',updated_at:'2026-12-05T11:00:00Z',deleted:true},
  ];
  const html=renderTrainerNotesHistory({
    allNotes:notes,
    selectedDate:'2026-12-05',
    data:{WebMeals:[{id:'m1',meal:'lunch',food:'Cơm gà'}]},
    canEditNote:n=>n.author_uid==='coach-1',
    esc,
    dateLabel,
  });
  assert.match(html,/Lịch sử nhận xét/);
  assert.match(html,/<div class="notes-history-item is-current"><button type="button" class="notes-history-jump" aria-current="true" data-action="notes-fab-jump" data-note-id="h2" data-date="2026-12-05" data-target-kind="WebMeals" data-target-id="m1"/);
  assert.match(html,/<div class="notes-history-item"><button type="button" class="notes-history-jump" data-action="notes-fab-jump" data-note-id="h1" data-date="2026-12-01"/);
  assert.match(html,/Đang chọn/);
  assert.match(html,/Ăn uống: Cơm gà/);
  assert.match(html,/Cả ngày/);
  assert.match(html,/&lt;b&gt;nhịp&lt;\/b&gt;/);
  assert.doesNotMatch(html,/Đã xóa/);
  assert.match(html,/data-action="note-edit" data-id="h2"/);
  assert.match(html,/data-action="note-delete" data-id="h2"/);
  assert.doesNotMatch(html,/data-action="note-edit" data-id="h1"/);
  assert.doesNotMatch(html,/data-action="note-delete" data-id="h1"/);
  assert.doesNotMatch(html,/<button\b[^>]*>(?:(?!<\/button>).)*<button\b/s);
  assert.ok(html.indexOf('data-note-id="h2"')<html.indexOf('data-note-id="h1"'));
});

test('canEnterToSend, trainerComposerHint, and shouldSubmitOnEnter handle desktop vs mobile and IME',()=>{
  const desktopWin={matchMedia:q=>({matches:q==='(pointer: fine)'})};
  const touchWin={matchMedia:q=>({matches:q==='(pointer: fine)'}),ontouchstart:null};
  const coarseWin={matchMedia:()=>({matches:false})};
  assert.equal(canEnterToSend(desktopWin),true);
  assert.equal(canEnterToSend(touchWin),false);
  assert.equal(canEnterToSend(coarseWin),false);
  assert.equal(canEnterToSend(null),false);

  assert.equal(trainerComposerHint(true),'Nhấn Enter để gửi, Shift+Enter để xuống dòng');
  assert.equal(trainerComposerHint(false),'Nhấn nút Gửi để gửi');

  assert.equal(shouldSubmitOnEnter({key:'Enter',shiftKey:false,isComposing:false,keyCode:13},{enterToSend:true}),true);
  assert.equal(shouldSubmitOnEnter({key:'Enter',shiftKey:true,isComposing:false,keyCode:13},{enterToSend:true}),false);
  assert.equal(shouldSubmitOnEnter({key:'Enter',shiftKey:false,isComposing:true,keyCode:13},{enterToSend:true}),false);
  assert.equal(shouldSubmitOnEnter({key:'Enter',shiftKey:false,isComposing:false,keyCode:229},{enterToSend:true}),false);
  assert.equal(shouldSubmitOnEnter({key:'Enter',shiftKey:false,isComposing:false,keyCode:13},{enterToSend:true,composing:true}),false);
  assert.equal(shouldSubmitOnEnter({key:'Enter',shiftKey:false,isComposing:false,keyCode:13},{enterToSend:false}),false);

  const desktopPanel=renderTrainerNotesPanel({date:'2026-12-05',allNotes:[],canEditNote:()=>false,esc,dateLabel,icon,enterToSend:true});
  assert.match(desktopPanel,/Nhấn Enter để gửi, Shift\+Enter để xuống dòng/);
  assert.match(desktopPanel,/Lịch sử nhận xét/);
  assert.match(desktopPanel,/Chưa có nhận xét nào\./);

  const mobilePanel=renderTrainerNotesPanel({date:'2026-12-05',allNotes:[],canEditNote:()=>false,esc,dateLabel,icon,enterToSend:false});
  assert.match(mobilePanel,/Nhấn nút Gửi để gửi/);
});
