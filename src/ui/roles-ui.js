import {active} from '../core/core.js';

const sortByCreated=(a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||''))||String(a.id||'').localeCompare(String(b.id||''));

export function notesForDate(notes,date){
  return active(notes||[]).filter(n=>n.date===date&&!n.target_kind).sort(sortByCreated);
}

export function notesForTarget(notes,targetKind,targetId){
  if(!targetKind||!targetId)return [];
  return active(notes||[]).filter(n=>n.target_kind===targetKind&&n.target_id===targetId).sort(sortByCreated);
}

export function upcomingNotes(notes,fromDate){
  return active(notes||[])
    .filter(n=>n.date&&n.date>fromDate)
    .sort((a,b)=>String(a.date).localeCompare(String(b.date))||sortByCreated(a,b));
}

export function renderNoteItem(note,{canEdit=false,esc,dateLabel,showDate=true}={}){
  const author=esc(note.author_name||'Huấn luyện viên');
  const dateText=showDate&&note.date?`<span class="coach-note-date">${esc(dateLabel(note.date))}</span>`:'';
  const actions=canEdit
    ?`<div class="coach-note-actions"><button type="button" class="text-button coach-note-action" data-action="note-edit" data-id="${esc(note.id)}">Sửa</button><button type="button" class="text-button coach-note-action danger" data-action="note-delete" data-id="${esc(note.id)}">Xóa</button></div>`
    :'';
  return `<article class="coach-note-item"><header class="coach-note-head"><div class="coach-note-meta"><strong>${author}</strong>${dateText}</div>${actions}</header><p class="coach-note-text">${esc(note.text)}</p></article>`;
}

export function renderDayNotesCard({date,notes,canWrite=false,canEditNote=()=>false,esc,dateLabel,button,card}){
  const list=notes||[];
  if(!canWrite&&!list.length)return '';
  const tools=canWrite?button('Thêm nhận xét','note-open','small','comment',`type="button" data-date="${esc(date)}" data-target-kind="" data-target-id=""`):'';
  const body=list.length
    ?`<div class="coach-note-list">${list.map(n=>renderNoteItem(n,{canEdit:Boolean(canEditNote(n)),esc,dateLabel})).join('')}</div>`
    :'<p class="card-sub">Chưa có nhận xét nào cho ngày này.</p>';
  return card('Nhận xét HLV',dateLabel(date),body,tools,'coach-notes-card');
}

export function renderUpcomingNotesCard({notes,canEditNote=()=>false,esc,dateLabel,card}){
  const list=notes||[];
  if(!list.length)return '';
  const body=`<div class="coach-note-list">${list.map(n=>renderNoteItem(n,{canEdit:Boolean(canEditNote(n)),esc,dateLabel,showDate:true})).join('')}</div>`;
  return card('Lịch HLV sắp tới',`${list.length} ghi chú sắp tới`,body,'','coach-upcoming-card');
}

export function renderLogNotes({notes,canEditNote=()=>false,esc,dateLabel}){
  const list=notes||[];
  if(!list.length)return '';
  return `<div class="log-notes" aria-label="Nhận xét HLV">${list.map(n=>renderNoteItem(n,{canEdit:Boolean(canEditNote(n)),esc,dateLabel,showDate:true})).join('')}</div>`;
}

export function renderTrainerClientsCard({clients=[],loading=false,currentOwnerUid='',esc,card,button}){
  const tools=button('Làm mới','trainer-refresh-clients','small','refresh','type="button"');
  const subtitle=loading?'Đang tải danh sách học viên…':`${clients.length} học viên được gán`;
  let body;
  if(loading&&!clients.length){
    body='<p class="card-sub">Đang tải danh sách học viên…</p>';
  }else if(!clients.length){
    body='<p class="card-sub">Chưa có học viên nào được gán cho bạn. Liên hệ quản trị viên để gán học viên.</p>';
  }else{
    body=clients.map(c=>{
      const activeClient=c.uid===currentOwnerUid;
      const label=c.display_name||c.email||c.uid;
      const sub=c.display_name&&c.email?c.email:`UID: ${c.uid}`;
      const actionBtn=activeClient
        ?`<div class="trainer-client-actions"><span class="chip">Đang xem</span>${button('Quay về dữ liệu của tôi','exit-client-view','small','arrow','type="button"')}</div>`
        :button('Xem','trainer-open-client','small primary','arrow',`type="button" data-uid="${esc(c.uid)}" data-email="${esc(c.email||'')}" data-name="${esc(c.display_name||'')}"`);
      return `<div class="log-row trainer-client-row"><div class="log-info"><strong>${esc(label)}</strong><small>${esc(sub)}</small></div>${actionBtn}</div>`;
    }).join('');
  }
  return card('Học viên của tôi',subtitle,body,tools,'trainer-clients-card');
}

export function renderAdminUsersList({users=[],currentUid='',canManageRoles=false,esc,button}){
  const trainers=users.filter(u=>u.role==='trainer');
  return users.map(u=>{
    const isSelf=u.uid===currentUid||u.role==='admin';
    const isTrainer=u.role==='trainer';
    const label=u.email||u.display_name||u.uid;
    let controls='';
    if(canManageRoles){
      if(isSelf){
        controls='<span class="chip role-badge admin">Admin</span>';
      }else{
        controls+=`<label class="admin-control"><span>Vai trò</span><select class="admin-role-select" data-uid="${esc(u.uid)}" aria-label="Vai trò của ${esc(label)}"><option value="client" ${!isTrainer?'selected':''}>Học viên</option><option value="trainer" ${isTrainer?'selected':''}>Huấn luyện viên</option></select></label>`;
        if(!isTrainer){
          const options=`<option value="">Chưa gán</option>`+trainers.map(t=>`<option value="${esc(t.uid)}" ${u.trainer_uid===t.uid?'selected':''}>${esc(t.email||t.display_name||t.uid)}</option>`).join('');
          controls+=`<label class="admin-control"><span>Huấn luyện viên</span><select class="admin-trainer-select" data-uid="${esc(u.uid)}" aria-label="Huấn luyện viên của ${esc(label)}">${options}</select></label>`;
        }
      }
    }
    return `<div class="log-row admin-user-row"><div class="log-info"><strong>${esc(label)}</strong><small>UID: ${esc(u.uid)}</small></div><div class="admin-user-controls">${controls}${isSelf?'':button('Mở dữ liệu','admin-owner','small','arrow',`type="button" data-uid="${esc(u.uid)}"`)}</div></div>`;
  }).join('');
}
