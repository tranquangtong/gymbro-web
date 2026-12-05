const MAX_REMEMBERED=3;

export function accountInitials(name='',email=''){
  const base=String(name||email||'').trim();
  if(!base)return '';
  return base.replace(/@.*/,'').split(/\s+/).filter(Boolean).map(w=>w[0]).slice(-2).join('').toUpperCase();
}

export function renderAccountFace({name='',email='',photo='',esc,icon}){
  const safePhoto=/^https:\/\//.test(String(photo||''))?String(photo):'';
  if(safePhoto)return `<img class="avatar-img" src="${esc(safePhoto)}" alt="" referrerpolicy="no-referrer" loading="eager">`;
  const initials=accountInitials(name,email);
  return initials?`<span class="avatar-initials">${esc(initials)}</span>`:`<span class="avatar-initials">${icon('user')}</span>`;
}

export function otherAccounts(accounts=[],currentUid=''){
  if(!Array.isArray(accounts))return [];
  const seen=new Set();
  const out=[];
  for(const acc of accounts){
    if(!acc||typeof acc!=='object')continue;
    const uid=String(acc.uid||'').trim();
    const email=String(acc.email||'').trim();
    if(!uid||!email||uid===currentUid||seen.has(uid))continue;
    seen.add(uid);
    out.push({
      uid,
      email,
      display_name:String(acc.display_name||'').trim(),
      photo_url:String(acc.photo_url||'').trim(),
      last_used:acc.last_used,
    });
    if(out.length>=MAX_REMEMBERED)break;
  }
  return out;
}

function renderSwitchRow({acc,switchingUid='',busy=false,esc,icon}){
  const isSwitching=Boolean(switchingUid&&switchingUid===acc.uid);
  const label=acc.display_name||acc.email;
  const face=renderAccountFace({name:acc.display_name,email:acc.email,photo:acc.photo_url,esc,icon});
  const sub=isSwitching
    ?'<small class="account-switch-status"><span class="btn-spinner" aria-hidden="true"></span>Đang chuyển…</small>'
    :(acc.display_name?`<small>${esc(acc.email)}</small>`:'');
  const dis=busy?' disabled aria-disabled="true"':'';
  const busyAttr=isSwitching?' aria-busy="true"':'';
  return `<div class="account-switch-row${isSwitching?' is-switching':''}"><button type="button" role="menuitem" class="account-switch-btn" data-action="account-switch" data-uid="${esc(acc.uid)}" data-email="${esc(acc.email)}"${dis}${busyAttr}><span class="account-mini-avatar">${face}</span><span class="account-switch-info"><strong>${esc(label)}</strong>${sub}</span></button><button type="button" class="account-forget" data-action="account-forget" data-uid="${esc(acc.uid)}" data-email="${esc(acc.email)}" aria-label="Xóa ${esc(acc.email)} khỏi danh sách" title="Xóa khỏi danh sách"${dis}>×</button></div>`;
}

export function renderAccountMenu({
  user=null,
  currentUid='',
  mode='',
  signed=false,
  open=false,
  admin=false,
  coachPlan=false,
  readOnly=false,
  accounts=[],
  switchingUid='',
  esc,
  icon,
}){
  const name=user?.name||user?.email||'';
  const face=renderAccountFace({name:user?.name||'',email:user?.email||'',photo:user?.photo||'',esc,icon});
  const others=otherAccounts(accounts,signed?currentUid:'');
  const busy=Boolean(switchingUid);
  const isAdding=switchingUid==='__add__';
  const item=(action,ico,label,extra='')=>`<button type="button" role="menuitem" class="account-item" data-action="${action}" ${extra}${busy?' disabled aria-disabled="true"':''}>${icon(ico)}<span>${label}</span></button>`;
  const addItem=`<button type="button" role="menuitem" class="account-item account-add${isAdding?' is-switching':''}" data-action="account-add"${busy?' disabled aria-disabled="true"':''}${isAdding?' aria-busy="true"':''}>${isAdding?'<span class="btn-spinner" aria-hidden="true"></span><span>Đang chuyển…</span>':`${icon('user')}<span>+ Thêm tài khoản</span>`}</button>`;
  const otherSection=(signed||others.length)
    ?`<div class="account-section" role="group" aria-label="Tài khoản khác"><div class="account-section-label">Tài khoản khác</div>${others.map(acc=>renderSwitchRow({acc,switchingUid,busy,esc,icon})).join('')}${signed?addItem:''}</div><div class="account-sep" role="separator"></div>`
    :'';
  const menu=!open?'':`<div class="account-menu" role="menu" aria-label="Tài khoản"><div class="account-head"><span class="account-ring big"><span class="account-avatar">${face}</span></span><div class="account-id"><strong>${esc(user?.name||'Chưa đăng nhập')}</strong>${user?.email?`<small>${esc(user.email)}</small>`:''}<span class="account-sync"><i class="status-dot"></i>${esc(mode)}</span></div></div>`
    +otherSection
    +(signed
      ?item('account-view','user','Xem hồ sơ')
        +(readOnly?'':item('new-profile','scale','Hồ sơ & mục tiêu tập luyện'))
        +item('account-refresh','refresh','Làm mới dữ liệu')
        +(coachPlan?item('account-coach-plan','gym','Giáo Án HLV'):'')
        +(admin?item('account-admin','settings','Quản trị'):'')
        +`<div class="account-sep" role="separator"></div>`
        +item('disconnect','logout','Đăng xuất','data-danger="true"')
      :item('firebase-login','cloud','Đăng nhập Google'))
    +`</div>`;
  return `<button type="button" id="account-button" class="account-button" aria-haspopup="menu" aria-expanded="${open}" aria-label="Tài khoản${name?': '+esc(name):''}" title="${esc(name||'Tài khoản')}"><span class="account-ring"><span class="account-avatar">${face}</span></span></button>${menu}`;
}

export function renderRememberedAccountsCard({accounts=[],switchingUid='',esc,icon}){
  const list=otherAccounts(accounts,'');
  if(!list.length)return '';
  const busy=Boolean(switchingUid);
  const rows=list.map(acc=>{
    const isSwitching=Boolean(switchingUid&&switchingUid===acc.uid);
    const label=acc.display_name||acc.email;
    const face=renderAccountFace({name:acc.display_name,email:acc.email,photo:acc.photo_url,esc,icon});
    const dis=busy?' disabled aria-disabled="true"':'';
    const busyAttr=isSwitching?' aria-busy="true"':'';
    const btnContent=isSwitching?'<span class="btn-spinner" aria-hidden="true"></span>Đang chuyển…':'Đăng nhập lại';
    return `<div class="remembered-row${isSwitching?' is-switching':''}"><span class="account-mini-avatar">${face}</span><div class="remembered-info"><strong>${esc(label)}</strong>${acc.display_name?`<small>${esc(acc.email)}</small>`:''}</div><div class="remembered-actions"><button type="button" class="button small remembered-login${isSwitching?' is-loading':''}" data-action="account-switch" data-uid="${esc(acc.uid)}" data-email="${esc(acc.email)}"${dis}${busyAttr}>${btnContent}</button><button type="button" class="account-forget" data-action="account-forget" data-uid="${esc(acc.uid)}" data-email="${esc(acc.email)}" aria-label="Xóa ${esc(acc.email)} khỏi danh sách" title="Xóa khỏi danh sách"${dis}>×</button></div></div>`;
  }).join('');
  return `<div class="remembered-accounts" aria-label="Tài khoản đã đăng nhập"><p class="section-label">Tài khoản gần đây</p><div class="remembered-list">${rows}</div></div>`;
}
