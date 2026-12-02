import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accountInitials,
  renderAccountFace,
  otherAccounts,
  renderAccountMenu,
  renderRememberedAccountsCard,
} from '../src/ui/account-menu.js';

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=name=>`<svg data-icon="${name}"></svg>`;

test('accountInitials derives up to two uppercase initials from name or email',()=>{
  assert.equal(accountInitials('Tran Quang Tong','t@example.com'),'QT');
  assert.equal(accountInitials('Tong','t@example.com'),'T');
  assert.equal(accountInitials('','minh.anh@example.com'),'M');
  assert.equal(accountInitials('',''),'');
});

test('renderAccountFace renders https photo, rejects non-https photo, and falls back to initials or icon',()=>{
  const photoHtml=renderAccountFace({name:'A B',email:'a@b.com',photo:'https://example.com/p.jpg',esc,icon});
  assert.match(photoHtml,/<img class="avatar-img" src="https:\/\/example\.com\/p\.jpg"/);

  const unsafeHtml=renderAccountFace({name:'A B',email:'a@b.com',photo:'javascript:alert(1)',esc,icon});
  assert.doesNotMatch(unsafeHtml,/<img/);
  assert.match(unsafeHtml,/avatar-initials">AB<\/span>/);

  const emptyHtml=renderAccountFace({name:'',email:'',photo:'',esc,icon});
  assert.match(emptyHtml,/data-icon="user"/);
});

test('otherAccounts excludes current uid, deduplicates, drops invalid rows, and caps at 3',()=>{
  const list=[
    {uid:'u1',email:'u1@example.com',display_name:'User 1'},
    {uid:'u2',email:'u2@example.com',display_name:'User 2'},
    {uid:'u2',email:'u2-dup@example.com',display_name:'Dup'},
    {uid:'',email:'no-uid@example.com'},
    {uid:'u3',email:''},
    {uid:'u4',email:'u4@example.com',display_name:'User 4'},
    {uid:'u5',email:'u5@example.com',display_name:'User 5'},
    {uid:'u6',email:'u6@example.com',display_name:'User 6'},
  ];
  const others=otherAccounts(list,'u1');
  assert.deepEqual(others.map(a=>a.uid),['u2','u4','u5']);
});

test('renderAccountMenu renders closed trigger and signed-in menu with other accounts, add item, and standard actions',()=>{
  const closed=renderAccountMenu({
    user:{name:'User 1',email:'u1@example.com',photo:''},
    currentUid:'u1',
    mode:'Cloudflare · tự đồng bộ',
    signed:true,
    open:false,
    accounts:[
      {uid:'u1',email:'u1@example.com',display_name:'User 1'},
      {uid:'u2',email:'u2@example.com',display_name:'User 2'},
    ],
    esc,
    icon,
  });
  assert.match(closed,/id="account-button"/);
  assert.match(closed,/aria-expanded="false"/);
  assert.doesNotMatch(closed,/class="account-menu"/);

  const opened=renderAccountMenu({
    user:{name:'User 1',email:'u1@example.com',photo:''},
    currentUid:'u1',
    mode:'Cloudflare · tự đồng bộ',
    signed:true,
    open:true,
    admin:true,
    readOnly:true,
    accounts:[
      {uid:'u1',email:'u1@example.com',display_name:'User 1'},
      {uid:'u2',email:'u2@example.com',display_name:'User 2'},
      {uid:'u3',email:'u3@example.com',display_name:''},
    ],
    esc,
    icon,
  });
  assert.match(opened,/Tài khoản khác/);
  assert.doesNotMatch(opened,/data-action="account-switch" data-uid="u1"/);
  assert.match(opened,/data-action="account-switch" data-uid="u2" data-email="u2@example\.com"/);
  assert.match(opened,/data-action="account-forget" data-uid="u2" data-email="u2@example\.com" aria-label="Xóa u2@example\.com khỏi danh sách"/);
  assert.match(opened,/data-action="account-switch" data-uid="u3" data-email="u3@example\.com"/);
  assert.match(opened,/data-action="account-add"[^>]*>.*\+ Thêm tài khoản/);
  assert.match(opened,/data-action="account-view"/);
  assert.match(opened,/data-action="account-refresh"/);
  assert.match(opened,/data-action="account-admin"/);
  assert.match(opened,/data-action="disconnect"/);
  assert.doesNotMatch(opened,/data-action="new-profile"/);
});

test('renderAccountMenu shows loading state on switching account or add-account item and disables controls',()=>{
  const switchingRow=renderAccountMenu({
    user:{name:'User 1',email:'u1@example.com'},
    currentUid:'u1',
    mode:'Cloudflare · tự đồng bộ',
    signed:true,
    open:true,
    accounts:[
      {uid:'u2',email:'u2@example.com',display_name:'User 2'},
      {uid:'u3',email:'u3@example.com',display_name:'User 3'},
    ],
    switchingUid:'u2',
    esc,
    icon,
  });
  assert.match(switchingRow,/data-action="account-switch" data-uid="u2"[^>]*disabled aria-disabled="true" aria-busy="true"/);
  assert.match(switchingRow,/btn-spinner[^>]*><\/span>Đang chuyển…/);
  assert.match(switchingRow,/data-action="account-switch" data-uid="u3"[^>]*disabled aria-disabled="true"/);
  assert.doesNotMatch(switchingRow,/data-uid="u3"[^>]*aria-busy="true"/);
  assert.match(switchingRow,/data-action="account-forget" data-uid="u2"[^>]*disabled aria-disabled="true"/);
  assert.match(switchingRow,/data-action="account-add" disabled aria-disabled="true"/);

  const adding=renderAccountMenu({
    user:{name:'User 1',email:'u1@example.com'},
    currentUid:'u1',
    mode:'Cloudflare · tự đồng bộ',
    signed:true,
    open:true,
    accounts:[{uid:'u2',email:'u2@example.com',display_name:'User 2'}],
    switchingUid:'__add__',
    esc,
    icon,
  });
  assert.match(adding,/data-action="account-add" disabled aria-disabled="true" aria-busy="true"><span class="btn-spinner" aria-hidden="true"><\/span><span>Đang chuyển…<\/span>/);
});

test('renderAccountMenu signed-out state lists remembered accounts and Google login button',()=>{
  const html=renderAccountMenu({
    user:null,
    currentUid:'',
    mode:'Chưa đăng nhập',
    signed:false,
    open:true,
    accounts:[{uid:'u1',email:'u1@example.com',display_name:'User 1'}],
    esc,
    icon,
  });
  assert.match(html,/Tài khoản khác/);
  assert.match(html,/data-action="account-switch" data-uid="u1"/);
  assert.match(html,/data-action="firebase-login"/);
  assert.doesNotMatch(html,/data-action="account-add"/);
  assert.doesNotMatch(html,/data-action="disconnect"/);
});

test('renderRememberedAccountsCard renders quick sign-in rows, loading state, and empty when no accounts',()=>{
  assert.equal(renderRememberedAccountsCard({accounts:[],esc,icon}),'');

  const html=renderRememberedAccountsCard({
    accounts:[
      {uid:'u1',email:'u1@example.com',display_name:'User 1'},
      {uid:'u2',email:'u2@example.com',display_name:'User 2'},
    ],
    switchingUid:'u1',
    esc,
    icon,
  });
  assert.match(html,/Tài khoản gần đây/);
  assert.match(html,/data-action="account-switch" data-uid="u1" data-email="u1@example\.com" disabled aria-disabled="true" aria-busy="true"><span class="btn-spinner" aria-hidden="true"><\/span>Đang chuyển…<\/button>/);
  assert.match(html,/data-action="account-switch" data-uid="u2" data-email="u2@example\.com" disabled aria-disabled="true">Đăng nhập lại<\/button>/);
  assert.match(html,/data-action="account-forget" data-uid="u2" data-email="u2@example\.com" aria-label="Xóa u2@example\.com khỏi danh sách"/);
});

test('account menu and remembered accounts card escape all untrusted text',()=>{
  const xssAccounts=[{uid:'u<1>',email:'a"b@example.com',display_name:'<script>alert(1)</script>',photo_url:'https://example.com/a"b.png'}];
  const menuHtml=renderAccountMenu({
    user:{name:'<b>Me</b>',email:'me@example.com',photo:''},
    currentUid:'self',
    mode:'<i>mode</i>',
    signed:true,
    open:true,
    accounts:xssAccounts,
    esc,
    icon,
  });
  assert.doesNotMatch(menuHtml,/<script>|<b>Me<\/b>|<i>mode<\/i>/);
  assert.match(menuHtml,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(menuHtml,/&lt;b&gt;Me&lt;\/b&gt;/);
  assert.match(menuHtml,/&lt;i&gt;mode&lt;\/i&gt;/);
  assert.match(menuHtml,/Xóa a&quot;b@example\.com khỏi danh sách/);

  const cardHtml=renderRememberedAccountsCard({accounts:xssAccounts,esc,icon});
  assert.doesNotMatch(cardHtml,/<script>/);
  assert.match(cardHtml,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(cardHtml,/Xóa a&quot;b@example\.com khỏi danh sách/);
});
