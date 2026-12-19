const $=q=>document.querySelector(q),all=q=>Array.from(document.querySelectorAll(q)),E=x=>String(x??'').replace(/[&<>"']/g,i=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[i])),yuan=v=>'¥'+(Number(v)/100).toFixed(2),uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16))).map(x=>x.toString(16).padStart(2,'0')).join('');
let who='guest',tt;const area=new URLSearchParams(location.search).get('view')||'home',sKey='s'+location.port+area;
const token=()=>sessionStorage.getItem(sKey)||'';
async function api(task,data={},signal=AbortSignal.timeout(task==='audio'?45000:15000)){
 let res;try{res=await fetch('/api/'+task,{method:'POST',signal,headers:{'Content-Type':'application/json','X-Session':token()},body:JSON.stringify(data)})}catch(e){throw Error(e.name==='TimeoutError'?'本机服务超时，请稍后重试。':'连接不到本机服务，请确认启动窗口在运行后重试。')}
 const a=await res.json();if(!res.ok)throw Object.assign(Error(a.error||'操作未成功'),{status:res.status,fields:a.fields});return a
}
function say(s,error=false){let b=$('#toast');b.textContent=s;b.hidden=false;b.className=error?'bad':'';clearTimeout(tt);tt=setTimeout(()=>b.hidden=true,4500)}
function click(sel,fn){const b=$(sel);if(!b)return;b.onclick=async e=>{e.preventDefault();b.disabled=true;try{await fn(e)}catch(ex){say(ex.message,true)}finally{b.disabled=false}}}
function field(id,label,value='',type='text',attrs=''){return '<label>'+E(label)+'<input id="'+id+'" type="'+type+'" value="'+E(value)+'" '+attrs+'></label>'}
function take(id){return $('#'+id).value.trim()}
function blobSave(raw,filename,type='text/plain;charset=utf-8'){
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([raw],{type}));a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
function table(head,body){return '<div class="scroll"><table><thead><tr>'+head.map(h=>'<th>'+E(h)+'</th>').join('')+'</tr></thead><tbody>'+body.map(r=>'<tr>'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'}
function tabs(options,sel,fn){
 $('#tabs').innerHTML=Object.entries(options).map(([k,v])=>
  '<button data-tab="'+k+'"'+(sel===k?' class="active" aria-current="page"':'')+'>'+E(v)+'</button>'
 ).join('')
 all('[data-tab]').forEach(b=>b.onclick=()=>Promise.resolve(fn(b.dataset.tab)).catch(e=>say(e.message,true)))
}
function unmark(el){
 if(!el)return
 el.removeAttribute('aria-invalid');el.removeAttribute('aria-describedby')
 document.getElementById('err-'+el.id)?.remove()
}
function mark(errors,focus=true){
 let first
 for(const [id,msg] of Object.entries(errors)){
  const el=document.getElementById(id)
  if(!el)continue
  first??=el;unmark(el)
  el.setAttribute('aria-invalid','true');el.setAttribute('aria-describedby','err-'+id)
  el.insertAdjacentHTML('afterend','<small class="fieldError" id="err-'+id+'">'+E(msg)+'</small>')
 }
 if(first&&focus){first=all('[aria-invalid=true]').find(el=>el.id in errors)||first;first.focus({preventScroll:true});first.scrollIntoView({block:'center'})}
 return !!first
}
document.addEventListener('input',e=>{if(e.target.getAttribute('aria-invalid'))unmark(e.target)},true)
let profile={},checkMode=false
function login(mode=checkMode?'old':'login',handle=''){
 const join=mode==='join',legacy=mode==='old',create=join||mode==='register'
 const titles={login:'登录',register:'创建店主账号',join:'加入为备料员',old:'使用旧凭据'}
 $('#main').innerHTML='<div class="welcome"><section class="hero"><small>陶仙居　/　店铺账本</small><h1>说一笔，记一笔。</h1><p>核对收支，看清本周销量，再按天气与库存安排明日备料。</p><div class="private">本机保存 · 语音离线识别</div></section>'+
 '<form class="box stack" novalidate id="account"><div class="row modes">'+['login','register','join'].map(k=>'<button type="button" data-mode="'+k+'" class="'+(k===mode?'':'ghost')+'">'+titles[k]+'</button>').join('')+'</div>'+
 '<p>'+(join?'请向店主索取一次性邀请码。加入后只可接收和确认备料清单。':create?'从空账本开始。请设置专用账号名，无需手机号或真实姓名。':legacy?'输入原本机的工作凭据。':'已有账号请登录。首次使用请创建店主账号。')+'</p>'+
 (legacy?field('code','旧工作凭据','','password','autocomplete="off"'):
 field('handle','账号',handle,'text','autocomplete="username" placeholder="3–24 个汉字、字母、数字、_ 或 -"')+
 field('secret','密码','','password','placeholder="8–64 个字符" autocomplete="'+(create?'new-password':'current-password')+'"')+
 (create?field('repeat','确认密码','','password','autocomplete="new-password"'):'')+
 (join?field('invite','店主邀请码','','password','autocomplete="off"'):''))
 +'<div class="danger" role="alert" id="loginError"></div><button id="signin" type="submit">'+(create?join?'加入并查看清单':'创建并开始记账':'登录')+'</button>'+
 (mode==='login'&&profile.legacy?'<button class="tiny ghost" data-mode="old" type="button">使用旧凭据登录</button>':'')+'</form></div>'
 all('[data-mode]').forEach(b=>b.onclick=()=>login(b.dataset.mode,$('#handle')?.value))
 $('#account').onsubmit=async ev=>{
  ev.preventDefault()
  const btn=$('#signin')
  if(btn.disabled)return
  btn.disabled=true
  const data=Object.fromEntries(all('#account input').map(el=>[el.id,el.value]))
  const lock=all('#account input,#account button')
  lock.forEach(el=>el.disabled=true)
  $('#loginError').textContent=''
  try{
   const a=await api(legacy?'login':mode,data)
   sessionStorage.setItem(sKey,a.token)
   location.reload()
  }catch(e){
   lock.forEach(el=>el.disabled=false)
   if(!mark(e.fields||{}))$('#loginError').textContent=e.message
   btn.disabled=false
  }
 }
}
async function boot(start){
 const code=location.hash.slice(1)
 if(code){history.replaceState(null,'',location.pathname+location.search);const a=await api('login',{code});sessionStorage.setItem(sKey,a.token)}
 profile=await api('me');who=profile.role;window.businessDay=profile.today;checkMode=!!profile.check
 if(who!=='guest'){
  $('#logout').hidden=false
  click('#logout',async()=>{
   if(posting||work)return say('请等待当前操作结束。')
   if((hasInput()||trial)&&!confirm('未提交内容将清空，确定退出？'))return
   await api('logout');sessionStorage.removeItem(sKey);if(stream)stopAudio();clearClip();sheet=trial=null;screen='out';location.reload()
  })
 }
 await start()
}
window.addEventListener('unhandledrejection',()=>say('操作中断，请检查本机连接后重试。',true))
async function teamPage(){
 main.innerHTML='<div class="heading spread"><h1>备料员授权</h1><button class="ghost" id="reloadTeam">刷新成员</button></div><section class="box stack"><h2>邀请备料员</h2><p>在同一台电脑的独立浏览器打开本机首页，选“加入为备料员”，设置自己的账号和密码，输入店主提供的一次性邀请码。只可查看本店备料清单和更新进度。</p><div class="row"><button id="makeInvite">生成邀请码</button><button id="cancelInvite" class="ghost" hidden>取消邀请</button></div><div id="issued" role="status"></div></section><section class="box spaced stack"><h2>已授权成员</h2><div id="members"></div><button class="ghost" id="goPrep">前往明日备料 →</button></section>'
 const host=$('#members')
 let issued=''
 async function loadTeam(){
  const data=await api('team')
  if(host!==$('#members'))return
  if(!data.pending)issued=''
  $('#cancelInvite').hidden=!data.pending
  $('#issued').textContent=issued?'仅本次显示，15 分钟内有效，请勿投屏。':data.pending?'有未使用的邀请，重新生成会使旧码失效。':''
  if(issued)$('#issued').insertAdjacentHTML('beforeend','<div><code id="joinCode">'+E(issued)+'</code></div>')
  host.innerHTML=data.members.map((m,i)=>'<div class="spread member"><b>'+E(m.handle)+'</b><button class="ghost" id="revoke'+i+'">撤销授权</button></div>').join('')||'尚无备料员。也可以只为自己计算，不发单。'
  data.members.forEach((m,i)=>click('#revoke'+i,async()=>{
   if(!confirm('撤销后该备料员将退出，不能再登录此账号。确定撤销？'))return
   await api('revoke',{id:m.id});await loadTeam()
  }))
 }
 click('#goPrep',()=>visit('prep'));click('#reloadTeam',loadTeam)
 click('#makeInvite',async()=>{issued=(await api('invite')).code;await loadTeam()})
 click('#cancelInvite',async()=>{await api('cancelInvite');await loadTeam()})
 await loadTeam()
}
