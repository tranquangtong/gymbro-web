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
  return `<article class="coach-note-item" data-note-id="${esc(note.id)}"><header class="coach-note-head"><div class="coach-note-meta"><strong>${author}</strong>${dateText}</div>${actions}</header><p class="coach-note-text">${esc(note.text)}</p></article>`;
}

export function renderDayNotesCard({date,notes,canEditNote=()=>false,esc,dateLabel,card}){
  const list=notes||[];
  if(!list.length)return '';
  const body=`<div class="coach-note-list">${list.map(n=>renderNoteItem(n,{canEdit:Boolean(canEditNote(n)),esc,dateLabel})).join('')}</div>`;
  return card('Nhận xét HLV',dateLabel(date),body,'','coach-notes-card');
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

export function formatClientLoadProgress(progress){
  const total=Number(progress?.total);
  if(!Number.isFinite(total)||total<=0){
    return {determinate:false,done:0,total:0,percent:null,text:''};
  }
  const safeTotal=Math.floor(total);
  const rawDone=Number(progress?.done);
  const done=Number.isFinite(rawDone)?Math.max(0,Math.min(safeTotal,Math.floor(rawDone))):0;
  const percent=Math.round((done/safeTotal)*100);
  return {determinate:true,done,total:safeTotal,percent,text:`${done}/${safeTotal} mục`};
}

export function renderClientLoadOverlay({label='',progress=null,esc}){
  const p=formatClientLoadProgress(progress);
  const title=label?`Đang tải dữ liệu của ${esc(label)}…`:'Đang tải dữ liệu…';
  const ariaBar=p.determinate?` aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p.percent}"`:'';
  const fillStyle=p.determinate?` style="width:${p.percent}%"`:'';
  return `<div class="load-top-bar ${p.determinate?'determinate':'indeterminate'}" role="progressbar" aria-label="${title}"${ariaBar}><span class="load-top-bar-fill"${fillStyle}></span></div>`
    +`<div class="load-status-card" role="status" aria-live="polite"><span class="btn-spinner" aria-hidden="true"></span><div class="load-status-body"><strong class="load-status-title">${title}</strong><small class="load-status-meta"${p.text?'':' hidden'}>${esc(p.text)}</small></div></div>`;
}

function openOwnerButton({text,action,cls,extra,opening,disabled,button}){
  if(opening){
    return button('<span class="btn-spinner" aria-hidden="true"></span>Đang mở…',action,`${cls} is-loading`.trim(),'',`${extra} disabled aria-disabled="true" aria-busy="true"`);
  }
  const disabledAttr=disabled?' disabled aria-disabled="true"':'';
  return button(text,action,cls,'arrow',`${extra}${disabledAttr}`);
}

export function renderTrainerClientsCard({clients=[],loading=false,currentOwnerUid='',openingUid='',esc,card,button}){
  const tools=button('Làm mới','trainer-refresh-clients','small','refresh','type="button"');
  const subtitle=loading?'Đang tải danh sách học viên…':`${clients.length} học viên được gán`;
  const hasOpening=Boolean(openingUid);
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
        :openOwnerButton({
          text:'Xem',
          action:'trainer-open-client',
          cls:'small primary',
          extra:`type="button" data-uid="${esc(c.uid)}" data-email="${esc(c.email||'')}" data-name="${esc(c.display_name||'')}"`,
          opening:openingUid===c.uid,
          disabled:hasOpening,
          button,
        });
      return `<div class="log-row trainer-client-row"><div class="log-info"><strong>${esc(label)}</strong><small>${esc(sub)}</small></div>${actionBtn}</div>`;
    }).join('');
  }
  return card('Học viên của tôi',subtitle,body,tools,'trainer-clients-card');
}

export function renderTrainerClientsMenu({
  clients=[],
  loading=false,
  currentOwnerUid='',
  viewingClient=false,
  openingUid='',
  esc,
  icon,
  menuId='trainer-clients-menu',
}={}){
  const hasOpening=Boolean(openingUid);
  const dis=hasOpening?' disabled aria-disabled="true"':'';
  const refreshDis=loading||hasOpening?' disabled aria-disabled="true"':'';
  const countText=loading&&!clients.length?'Đang tải…':`${clients.length} học viên`;
  const refreshBtn=`<button type="button" role="menuitem" class="trainer-clients-refresh${loading?' is-loading':''}" data-action="trainer-refresh-clients" aria-label="Làm mới danh sách học viên"${refreshDis}${loading?' aria-busy="true"':''}>${loading?'<span class="btn-spinner" aria-hidden="true"></span>':icon('refresh')}<span>Làm mới</span></button>`;
  const head=`<div class="trainer-clients-head"><div class="trainer-clients-head-text"><strong>Học viên của tôi</strong><small>${esc(countText)}</small></div>${refreshBtn}</div>`;

  let listHtml='';
  if(loading&&!clients.length){
    listHtml='<p class="trainer-clients-empty" role="status">Đang tải danh sách học viên…</p>';
  }else if(!clients.length){
    listHtml='<p class="trainer-clients-empty">Chưa có học viên nào được gán cho bạn. Liên hệ quản trị viên để gán học viên.</p>';
  }else{
    listHtml=`<div class="trainer-clients-list" role="none">${clients.map(c=>{
      const activeClient=Boolean(currentOwnerUid&&c.uid===currentOwnerUid);
      const isOpening=Boolean(openingUid&&openingUid===c.uid);
      const label=c.display_name||c.email||c.uid;
      const sub=c.display_name&&c.email?c.email:`UID: ${c.uid}`;
      if(activeClient){
        return `<button type="button" role="menuitem" class="trainer-clients-item is-active" data-action="trainer-clients-close" aria-current="true"${dis}><span class="trainer-clients-info"><strong>${esc(label)}</strong><small>${esc(sub)}</small></span><span class="chip trainer-clients-active-chip">Đang xem</span></button>`;
      }
      const busyAttr=isOpening?' aria-busy="true"':'';
      const right=isOpening?'<span class="trainer-clients-status"><span class="btn-spinner" aria-hidden="true"></span>Đang mở…</span>':'';
      return `<button type="button" role="menuitem" class="trainer-clients-item${isOpening?' is-loading':''}" data-action="trainer-open-client" data-uid="${esc(c.uid)}" data-email="${esc(c.email||'')}" data-name="${esc(c.display_name||'')}"${dis}${busyAttr}><span class="trainer-clients-info"><strong>${esc(label)}</strong><small>${esc(sub)}</small></span>${right}</button>`;
    }).join('')}</div>`;
  }

  const exitSection=viewingClient
    ?`<div class="trainer-clients-sep" role="separator"></div><button type="button" role="menuitem" class="trainer-clients-exit" data-action="exit-client-view"${dis}>${icon('arrow')}<span>Quay về dữ liệu của tôi</span></button>`
    :'';

  return `<div id="${esc(menuId)}" class="trainer-clients-menu" role="menu" aria-label="Danh sách học viên">${head}${listHtml}${exitSection}</div>`;
}

export function renderTrainerClientsNav({
  clients=[],
  loading=false,
  open=false,
  currentOwnerUid='',
  viewingClient=false,
  openingUid='',
  esc,
  icon,
  buttonId='trainer-clients-button',
  menuId='trainer-clients-menu',
  triggerClass='nav-link trainer-nav-trigger',
  textClass='nav-text',
}={}){
  const activeCls=open?' active':'';
  const viewingCls=viewingClient?' is-viewing':'';
  const trigger=`<button type="button" id="${esc(buttonId)}" class="${esc(triggerClass)}${viewingCls}${activeCls}" data-action="trainer-clients-toggle" aria-haspopup="menu" aria-expanded="${open}" aria-controls="${esc(menuId)}" title="DS Học Viên">${icon('users')}<span class="${esc(textClass)}">DS Học Viên</span><span class="trainer-nav-caret" aria-hidden="true">${icon('chevron')}</span></button>`;
  const menu=open?renderTrainerClientsMenu({clients,loading,currentOwnerUid,viewingClient,openingUid,esc,icon,menuId}):'';
  return trigger+menu;
}

export function renderAdminUsersList({users=[],currentUid='',canManageRoles=false,openingUid='',esc,button}){
  const trainers=users.filter(u=>u.role==='trainer');
  const hasOpening=Boolean(openingUid);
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
      }
      if(!isTrainer){
        const assigned=Array.isArray(u.trainer_uids)
          ?[...new Set(u.trainer_uids.filter(Boolean))].slice(0,2)
          :(u.trainer_uid?[u.trainer_uid]:[]);
        const slots=[assigned[0]||'',assigned[1]||''];
        controls+=slots.map((current,i)=>{
          const other=slots[1-i],slotNum=i+1;
          const options='<option value="">Chưa gán</option>'+trainers
            .filter(t=>!other||t.uid!==other)
            .map(t=>`<option value="${esc(t.uid)}"${current===t.uid?' selected':''}>${esc(t.email||t.display_name||t.uid)}</option>`)
            .join('');
          return `<label class="admin-control"><span>HLV ${slotNum}</span><select class="admin-trainer-select" data-uid="${esc(u.uid)}" data-slot="${slotNum}" data-current="${esc(current)}" aria-label="HLV ${slotNum} của ${esc(label)}">${options}</select></label>`;
        }).join('');
      }
    }
    const openBtn=isSelf?'':openOwnerButton({
      text:'Mở dữ liệu',
      action:'admin-owner',
      cls:'small',
      extra:`type="button" data-uid="${esc(u.uid)}" data-email="${esc(u.email||'')}" data-name="${esc(u.display_name||'')}"`,
      opening:openingUid===u.uid,
      disabled:hasOpening,
      button,
    });
    return `<div class="log-row admin-user-row"><div class="log-info"><strong>${esc(label)}</strong><small>UID: ${esc(u.uid)}</small></div><div class="admin-user-controls">${controls}${openBtn}</div></div>`;
  }).join('');
}
