import {active,MEALS} from '../core/core.js';
import {renderNoteItem} from './roles-ui.js';

export const NOTES_SEEN_PREFIX='gymbro.v2.notesSeen.';

export function notesSeenKey(uid){
  return `${NOTES_SEEN_PREFIX}${uid||''}`;
}

export function readNotesSeen(storage,uid){
  if(!storage||!uid)return '';
  try{
    const v=storage.getItem(notesSeenKey(uid));
    return typeof v==='string'?v:'';
  }catch{
    return '';
  }
}

export function writeNotesSeen(storage,uid,timestamp){
  if(!storage||!uid||!timestamp)return false;
  try{
    storage.setItem(notesSeenKey(uid),String(timestamp));
    return true;
  }catch{
    return false;
  }
}

export function noteTimestamp(note){
  return String(note?.updated_at||note?.created_at||'');
}

function compareTimestamp(a,b){
  const sa=String(a||''),sb=String(b||'');
  if(sa===sb)return 0;
  if(!sa)return -1;
  if(!sb)return 1;
  const pa=Date.parse(sa),pb=Date.parse(sb);
  if(Number.isFinite(pa)&&Number.isFinite(pb))return pa-pb;
  return sa<sb?-1:1;
}

export function isNoteUnread(note,{currentUid='',lastSeen=''}={}){
  if(!note)return false;
  if(note.deleted===true||String(note.deleted).toLowerCase()==='true')return false;
  if(currentUid&&note.author_uid===currentUid)return false;
  if(!lastSeen)return true;
  const ts=noteTimestamp(note);
  if(!ts)return false;
  return compareTimestamp(ts,lastSeen)>0;
}

export function unreadNoteIds(notes,{currentUid='',lastSeen=''}={}){
  const ids=new Set();
  for(const note of active(notes||[])){
    if(isNoteUnread(note,{currentUid,lastSeen})&&note.id)ids.add(note.id);
  }
  return ids;
}

export function countUnreadNotes(notes,{currentUid='',lastSeen=''}={}){
  let count=0;
  for(const note of active(notes||[])){
    if(isNoteUnread(note,{currentUid,lastSeen}))count++;
  }
  return count;
}

export function latestNoteTimestamp(notes,{currentUid='',lastSeen=''}={}){
  let best=lastSeen;
  for(const note of active(notes||[])){
    const ts=noteTimestamp(note);
    if(isNoteUnread(note,{currentUid,lastSeen:best})&&ts)best=ts;
  }
  return best;
}

export function noteTargetLabel(note,data={}){
  const kind=note?.target_kind||'',id=note?.target_id||'';
  if(!kind||!id)return 'Cả ngày';
  const rows=Array.isArray(data?.[kind])?data[kind]:[];
  const row=rows.find(r=>r.id===id);
  if(kind==='WebMeals'){
    if(!row)return 'Ăn uống';
    const skipped=String(row.skipped).toLowerCase()==='true';
    const mealName=MEALS[row.meal]||'Bữa ăn';
    const name=skipped?`Đã bỏ ${mealName.toLowerCase()}`:(row.food||mealName);
    return `Ăn uống: ${name}`;
  }
  if(kind==='WebWorkouts'){
    if(!row)return 'Tập luyện';
    const name=row.kind==='rest'?'Ngày nghỉ':(row.exercise||'Bài tập');
    return `Tập luyện: ${name}`;
  }
  return 'Cả ngày';
}

function sortNewestFirst(a,b){
  const byTs=compareTimestamp(noteTimestamp(b),noteTimestamp(a));
  if(byTs!==0)return byTs;
  const byDate=String(b.date||'').localeCompare(String(a.date||''));
  if(byDate!==0)return byDate;
  return String(b.id||'').localeCompare(String(a.id||''));
}

export function groupClientNotes(notes,todayDate){
  const list=active(notes||[]);
  const upcoming=[];
  const past=[];
  for(const note of list){
    if(note.date&&todayDate&&note.date>todayDate)upcoming.push(note);
    else past.push(note);
  }
  upcoming.sort(sortNewestFirst);
  past.sort(sortNewestFirst);
  return {upcoming,past};
}

export function formatBadgeCount(count){
  const n=Number(count);
  if(!Number.isFinite(n)||n<=0)return '';
  return n>99?'99+':String(Math.floor(n));
}

export function renderNotesFabButton({mode,unreadCount=0,open=false,icon,esc}){
  const badgeText=mode==='client'?formatBadgeCount(unreadCount):'';
  const ariaLabel=mode==='trainer'
    ?'Nhận xét cho ngày đang chọn'
    :unreadCount>0
      ?`Nhận xét từ huấn luyện viên (${unreadCount} chưa đọc)`
      :'Nhận xét từ huấn luyện viên';
  const title=mode==='trainer'?'Nhận xét HLV':'Hộp thư nhận xét HLV';
  const badge=mode==='client'
    ?`<span class="notes-fab-badge" aria-live="polite" aria-atomic="true">${esc(badgeText)}</span>`
    :'';
  return `<button type="button" id="notes-fab-btn" class="notes-fab-btn" data-action="notes-fab-toggle" aria-label="${esc(ariaLabel)}" title="${esc(title)}" aria-haspopup="dialog" aria-expanded="${open}" aria-controls="notes-fab-panel">${icon('comment')}${badge}</button>`;
}

export function trainerHistoryNotes(notes){
  return active(notes||[]).sort(sortNewestFirst);
}

export function canEnterToSend(win=globalThis){
  if(!win||typeof win.matchMedia!=='function')return false;
  return Boolean(win.matchMedia('(pointer: fine)')?.matches)&&!('ontouchstart' in win);
}

export function trainerComposerHint(enterToSend){
  return enterToSend
    ?'Nhấn Enter để gửi, Shift+Enter để xuống dòng'
    :'Nhấn nút Gửi để gửi';
}

export function shouldSubmitOnEnter(e,{enterToSend=false,composing=false}={}){
  if(!enterToSend||!e)return false;
  if(composing||e.isComposing||e.keyCode===229)return false;
  return e.key==='Enter'&&!e.shiftKey&&!e.ctrlKey&&!e.altKey&&!e.metaKey;
}

export function renderTrainerNotesList({notes=[],canEditNote=()=>false,esc,dateLabel}){
  if(!notes.length)return '<p class="notes-fab-empty">Chưa có nhận xét nào cho ngày này.</p>';
  return `<div class="coach-note-list">${notes.map(n=>renderNoteItem(n,{canEdit:Boolean(canEditNote(n)),esc,dateLabel,showDate:false})).join('')}</div>`;
}

function renderTrainerHistoryRow(note,{selectedDate='',data={},esc,dateLabel}){
  const isCurrent=Boolean(selectedDate&&note.date===selectedDate);
  const dateText=note.date?esc(dateLabel(note.date)):'';
  const target=noteTargetLabel(note,data);
  const currentTag=isCurrent?'<span class="notes-history-current">Đang chọn</span>':'';
  return `<button type="button" class="notes-history-item${isCurrent?' is-current':''}"${isCurrent?' aria-current="true"':''} data-action="notes-fab-jump" data-note-id="${esc(note.id||'')}" data-date="${esc(note.date||'')}" data-target-kind="${esc(note.target_kind||'')}" data-target-id="${esc(note.target_id||'')}">`
    +`<span class="notes-history-meta"><span class="notes-history-date">${dateText}</span>${currentTag}</span>`
    +(target?`<span class="notes-history-target">${esc(target)}</span>`:'')
    +`<span class="notes-history-text">${esc(note.text)}</span>`
    +`</button>`;
}

export function renderTrainerNotesHistory({allNotes=[],selectedDate='',data={},esc,dateLabel}){
  const list=trainerHistoryNotes(allNotes);
  const body=list.length
    ?`<div class="notes-history-list">${list.map(n=>renderTrainerHistoryRow(n,{selectedDate,data,esc,dateLabel})).join('')}</div>`
    :'<p class="notes-fab-empty">Chưa có nhận xét nào.</p>';
  return `<section class="notes-fab-history" aria-label="Lịch sử nhận xét"><h3 class="notes-fab-history-title">Lịch sử nhận xét</h3>${body}</section>`;
}

export function renderTrainerNotesPanel({date,notes=[],allNotes=[],data={},canEditNote=()=>false,esc,dateLabel,icon,draft='',enterToSend=false}){
  const title=`Nhận xét cho ${dateLabel(date)}`;
  const listHtml=renderTrainerNotesList({notes,canEditNote,esc,dateLabel});
  const historyHtml=renderTrainerNotesHistory({allNotes,selectedDate:date,data,esc,dateLabel});
  const hint=trainerComposerHint(enterToSend);
  return `<div class="notes-fab-panel-inner">`
    +`<header class="notes-fab-head"><div class="notes-fab-head-text"><p class="eyebrow">NHẬN XÉT HLV</p><h2 id="notes-fab-title">${esc(title)}</h2></div><button type="button" class="close-button notes-fab-close" data-action="notes-fab-close" aria-label="Đóng">${icon('close')}</button></header>`
    +`<div class="notes-fab-body"><div class="notes-fab-trainer-list">${listHtml}</div>`
    +`<form id="notes-fab-form" class="notes-fab-form" data-date="${esc(date)}"><label class="field notes-fab-field"><span class="sr-only">Nội dung nhận xét</span><textarea id="notes-fab-text" name="text" rows="3" maxlength="2000" required placeholder="Viết nhận xét cho ngày này…">${esc(draft)}</textarea></label><p class="notes-fab-hint">${esc(hint)}</p><div class="form-error" id="notes-fab-error" role="alert"></div><div class="notes-fab-actions"><button type="submit" class="button primary notes-fab-submit">Gửi</button></div></form>`
    +`<div class="notes-fab-trainer-history">${historyHtml}</div></div>`
    +`</div>`;
}

function renderClientNoteRow(note,{data,unread,esc,dateLabel}){
  const author=esc(note.author_name||'Huấn luyện viên');
  const dateText=note.date?esc(dateLabel(note.date)):'';
  const target=esc(noteTargetLabel(note,data));
  const unreadTag=unread?'<span class="notes-inbox-new">Mới</span>':'';
  return `<button type="button" class="notes-inbox-item${unread?' is-unread':''}" data-action="notes-fab-jump" data-note-id="${esc(note.id)}" data-date="${esc(note.date||'')}" data-target-kind="${esc(note.target_kind||'')}" data-target-id="${esc(note.target_id||'')}">`
    +`<span class="notes-inbox-meta"><strong>${author}</strong><span class="notes-inbox-date">${dateText}</span>${unreadTag}</span>`
    +`<span class="notes-inbox-target">${target}</span>`
    +`<span class="notes-inbox-text">${esc(note.text)}</span>`
    +`</button>`;
}

export function renderClientNotesPanel({groups={upcoming:[],past:[]},data={},unreadIds=new Set(),esc,dateLabel,icon}){
  const upcoming=groups.upcoming||[],past=groups.past||[];
  const sections=[];
  if(upcoming.length){
    sections.push(`<section class="notes-inbox-group" aria-label="Sắp tới"><h3 class="notes-inbox-group-title">Sắp tới</h3><div class="notes-inbox-list">${upcoming.map(n=>renderClientNoteRow(n,{data,unread:unreadIds.has(n.id),esc,dateLabel})).join('')}</div></section>`);
  }
  if(past.length){
    sections.push(`<section class="notes-inbox-group" aria-label="Đã qua"><h3 class="notes-inbox-group-title">Đã qua</h3><div class="notes-inbox-list">${past.map(n=>renderClientNoteRow(n,{data,unread:unreadIds.has(n.id),esc,dateLabel})).join('')}</div></section>`);
  }
  const body=sections.length?sections.join(''):'<p class="notes-fab-empty">Chưa có nhận xét nào.</p>';
  return `<div class="notes-fab-panel-inner">`
    +`<header class="notes-fab-head"><div class="notes-fab-head-text"><p class="eyebrow">HỘP THƯ</p><h2 id="notes-fab-title">Nhận xét HLV</h2></div><button type="button" class="close-button notes-fab-close" data-action="notes-fab-close" aria-label="Đóng">${icon('close')}</button></header>`
    +`<div class="notes-fab-body">${body}</div>`
    +`</div>`;
}
