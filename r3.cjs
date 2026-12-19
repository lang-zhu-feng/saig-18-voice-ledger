const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict'),crypto=require('node:crypto')
const {chromium}=require('playwright')
const py=process.env.PYTHON_EXE||'python'
const port=process.env.TEST_PORT||28118,url='http://127.0.0.1:'+port+'/'
const id='09-'+new Date().toISOString().replace(/\D/g,'')
const temp=fs.mkdtempSync(path.join(__dirname,'tests','.tmp-'))
const folder=path.join(__dirname,'验证',id),shots=path.join(__dirname,'截图',id)
for(const d of [folder,shots])fs.mkdirSync(d,{recursive:true})
const log=[],errors=[]
console.log('证据目录',id)
let service,browser
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
function ok(test,result=true){console.log('通过',test);log.push({test,result})}
async function start(){
 service=cp.spawn(py,['-B','-u','launch.py'],{cwd:__dirname,env:{...process.env,PORT:String(port),SAIG_CHECK:'0',SAIG_HEADLESS:'1',SAIG_DATA:temp,LOCAL_ONLY:'1',PYTHONUTF8:'1'},windowsHide:true,stdio:['ignore','inherit','inherit']})
 for(let i=0;i<70;i++){
  if(service.exitCode!==null)throw Error('独立端口不可用')
  if(fs.existsSync(path.join(temp,'store.sqlite')))try{if((await (await fetch(url+'health')).json()).revision===9)return}catch{}
  await wait(200)
 }
 throw Error('服务未启动')
}
async function stop(){
 if(service&&service.exitCode===null){const done=new Promise(r=>service.once('exit',r));service.kill();await done}
}
async function page(width){
 const p=await browser.newPage({viewport:{width,height:900}})
 p.setDefaultTimeout(14000);p.on('pageerror',e=>errors.push(e.name))
 await p.goto(url);await p.waitForSelector('#signin')
 return p
}
async function shot(p,name){
 await p.waitForTimeout(180)
 await p.evaluate(()=>{document.querySelector('#toast').hidden=true;scrollTo(0,0)})
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' 页面超宽')
 assert.equal(await p.locator('#joinCode').count(),0)
 await p.screenshot({path:path.join(shots,name+'.png'),fullPage:true})
}
async function call(p,op,data={},expected=200){
 const {status,body}=await p.evaluate(async({op,data})=>{
  const r=await fetch('/api/'+op,{method:'POST',headers:{'Content-Type':'application/json','X-Session':token()},body:JSON.stringify(data)})
  return {status:r.status,body:await r.json()}
 },{op,data})
 assert.equal(status,expected,op+' 状态码错误')
 return body
}
const secret=crypto.randomBytes(14).toString('hex')
async function enter(p,name,mode='login',code=''){
 if(mode!=='login')await p.click('[data-mode="'+mode+'"]')
 await p.fill('#handle',name);await p.fill('#secret',secret)
 if(mode!=='login')await p.fill('#repeat',secret)
 if(mode==='join')await p.fill('#invite',code)
 await p.click('#signin')
}
async function first(){
 const a=await page(1366),b=await page(360),other=await page(390)
 await shot(a,'01-本机入口')
 await call(b,'report',{},403)
 await b.click('[data-mode=register]')
 await b.fill('#handle','!');await b.fill('#secret','a');await b.fill('#repeat','b');await b.click('#signin')
 await b.waitForSelector('#err-repeat');assert.equal(await b.locator('.fieldError').count(),3)
 assert.equal(await b.evaluate(()=>document.activeElement.id),'handle')
 await shot(b,'02-注册逐项提示')
 await b.fill('#handle','厨房账号');assert.equal(await b.locator('.fieldError').count(),2)
 await enter(a,'新店账本','register');await a.waitForSelector('#record')
 assert.equal((await call(a,'report',{week:true})).entries.length,0)
 assert.equal((await call(a,'region')).city,'')
 assert.equal(await a.locator('#trialStart,#sample,saig-collaboration').count(),0)
 await call(a,'sample',{},404)
 await enter(other,'新店账本','register');await other.waitForSelector('#err-handle');assert.equal(await other.inputValue('#handle'),'新店账本')
 await other.fill('#handle','隔壁店铺');await other.click('#signin');await other.waitForSelector('#record')
 ok('空库新注册、三处错误同时标注、首错聚焦、修正清除、重名后更换、无样例或试读')
 await shot(a,'03-收工记账')
 await a.context().grantPermissions([],{origin:url})
 await a.click('#record');await a.waitForFunction(()=>document.querySelector('#voiceTip').textContent.includes('权限未获允许'))
 await shot(a,'04-权限拒绝')
 await a.route('**/api/voice',r=>r.abort(),{times:1});await a.click('#record')
 await a.waitForFunction(()=>document.querySelector('#voiceTip').textContent.includes('本机服务'))
 await a.route('**/api/voice',r=>r.fulfill({json:{ready:false}}),{times:1});await a.click('#record')
 await a.waitForFunction(()=>document.querySelector('#voiceTip').textContent.includes('未安装'))
 await a.evaluate(()=>{window.realMic=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('','NotFoundError')}})
 await a.click('#record');await a.waitForFunction(()=>document.querySelector('#voiceTip').textContent.includes('找不到麦克风'))
 await a.evaluate(()=>{navigator.mediaDevices.getUserMedia=window.realMic})
 const silent=fs.readFileSync('tests/audio/1.wav');silent.fill(0,44)
 await a.setInputFiles('#wav',{name:'silent.wav',mimeType:'audio/wav',buffer:silent})
 await a.waitForFunction(()=>document.querySelector('#voiceTip').textContent.includes('没有检测'))
 await a.fill('#phrase','进了两斤肉一共三十元');await a.click('#parse');await a.waitForSelector('#post')
 a.once('dialog',d=>d.accept())
 await a.setInputFiles('#wav',{name:'bad.wav',mimeType:'audio/wav',buffer:Buffer.from('bad')})
 await a.waitForFunction(()=>document.querySelector('#origin').textContent.includes('原明细已保留'))
 assert.equal(await a.inputValue('#pay0'),'30')
 await a.reload();await a.waitForSelector('#record')
 await a.context().grantPermissions(['microphone'],{origin:url})
 await a.click('#record');await a.waitForFunction(()=>document.querySelector('#meter').value>1)
 await a.waitForFunction(()=>document.querySelector('#elapsed').innerText.startsWith('00:08'))
 await a.click('#record');await a.waitForSelector('#post')
 const phrase=await a.inputValue('#phrase')
 const firstPass=await a.locator('.entry').count()===2&&!await a.locator('#resolve').count()
 console.log('首次合成音结果',firstPass,phrase)
 if(!firstPass){
  assert(await a.isDisabled('#post'));await shot(a,'05a-识别未全')
  // Preserve the model output. Only correct a misheard first verb, like an owner editing the transcript.
  assert.match(phrase,/^..四碗面/)
  await a.fill('#phrase','卖了'+phrase.slice(2));await a.click('#parse');await a.waitForSelector('#pay1')
 }
 const unclear=await call(a,'parse',{phrase:'带了四碗面每碗十块又进了两斤肉一共三十元'})
 assert(unclear.questions.some(q=>q.includes('漏记')))
 assert.equal(await a.inputValue('#pay0'),'40');assert.equal(await a.inputValue('#pay1'),'30')
 assert.equal((await call(a,'report')).entries.length,0)
 await shot(a,'05-首次收音核对')
 await a.fill('#qty0','-1');await a.fill('#unit0','');await a.fill('#product1','');await a.fill('#pay1','0');await a.click('#post')
 assert.equal(await a.locator('#review .fieldError').count(),4)
 await a.fill('#qty0','4');await a.fill('#unit0','碗');await a.fill('#product1','肉');await a.fill('#pay1','30')
 assert.equal(await a.locator('.fieldError').count(),0)
 await a.route('**/api/post',async r=>{await r.fetch();await r.abort()},{times:1})
 await a.click('#post');await a.waitForFunction(()=>document.querySelector('#submitError')?.textContent.includes('未收到'))
 await a.click('#post');await a.waitForSelector('#day')
 const ledger=await call(a,'report')
 assert.equal(ledger.entries.length,2);assert.equal(ledger.inc,4000);assert.equal(ledger.cost,3000)
 await shot(a,'06-第一批日报')
 assert.equal((await call(other,'report')).entries.length,0)
 await call(other,'void',{id:ledger.entries[0].id},409)
 ok('拒绝、无设备、缺组件、服务中断、静音、坏录音保留原草稿、恢复收音、4 项校验、回执丢失重试，跨店隔离',{source:'Edge 虚拟麦克风实际录制 tests/audio/10.wav 合成音',phrase,firstPass,correction:!firstPass,rows:2,inc:4000,cost:3000})
 await a.click('#logout');await a.waitForSelector('#signin')
 await a.fill('#handle','新店账本');await a.fill('#secret',secret+'x');await a.click('#signin');await a.waitForSelector('#err-secret')
 await a.fill('#secret',secret);await a.click('#signin');await a.waitForSelector('#record')
 assert.equal((await call(a,'report')).entries.length,2)
 await a.click('[data-tab=team]');await a.click('#makeInvite')
 const invite=await a.innerText('#joinCode')
 await enter(b,'厨房账号','join','invalid');await b.waitForSelector('#err-invite')
 await b.fill('#invite',invite);await b.click('#signin');await b.waitForSelector('#orders')
 await call(other,'join',{handle:'另一成员',secret,repeat:secret,invite},400)
 await a.click('#reloadTeam');await a.waitForSelector('#revoke0')
 await shot(a,'07-店员授权')
 for(const op of ['report','parse','audio','post','void','team','invite','revoke','forecast','setRegion','prep','dispatch'])await call(b,op,{},403)
 ok('密码登录修正、邀请码纠正和单次使用、独立备料员 12 项权限拦截')
 return {a,b,other}
}

async function regionAndKitchen({a,b,other}){
 const sent=[],forecasts=[]
 a.on('request',r=>{if(r.url().includes('/api/setRegion'))sent.push(Object.keys(r.postDataJSON()))})
 await a.click('[data-tab=prep]');await a.waitForSelector('#map')
 await a.click('#locate');await a.waitForFunction(()=>document.querySelector('#areaHint').textContent.includes('拒'))
 assert.equal(sent.length,0)
 await a.selectOption('#province',{label:'湖北省'});await a.selectOption('#city','420100')
 await shot(a,'08-手选城市')
 async function save(){
  const result=a.waitForResponse(r=>r.url().endsWith('/api/forecast'))
  await a.click('#saveArea')
  const w=await (await result).json()
  forecasts.push(w)
  await a.waitForFunction(()=>!document.querySelector('#weather').textContent.includes('正在获取'))
  return w
 }
 await a.fill('#bowls','50');await a.fill('#st0','1.2')
 const amounts=[]
 async function verifyWeather(key,w){
  if(!w.source)return
  await a.waitForSelector('#out table')
  assert.equal(w.city,key)
  const need=(await a.locator('.supplies h2').first().textContent()).trim()
  assert.equal(need,w.prob>=60?'5.550 kg':'6.300 kg')
  amounts.push({area:w.area,prob:w.prob,need})
  await shot(a,'08-'+w.area+'在线备料')
 }
 const wh=await save();await verifyWeather('420100',wh)
 await a.click('#editArea')
 const geo={longitude:121.47,latitude:31.23}
 // Browser override uses public city centre, never the user's device.
 await a.context().setGeolocation(geo);await a.context().grantPermissions(['microphone','geolocation'],{origin:url})
 await a.click('#locate');await a.waitForFunction(()=>document.querySelector('#city').value==='310000')
 assert.equal(sent.length,1)
 const sh=await save();await verifyWeather('310000',sh)
 assert.deepEqual(sent,[['city'],['city']])
 assert.equal((await call(a,'region')).city,'310000')
 assert.equal((await call(other,'region')).city,'')
 if(wh.source&&sh.source){assert.notDeepEqual(wh.center,sh.center);assert.equal(wh.area,'武汉市');assert.equal(sh.area,'上海市')}
 await a.setViewportSize({width:390,height:900})
 await a.click('#editArea');await a.waitForSelector('#map')
 await a.selectOption('#province',{label:'湖北省'});await a.selectOption('#city','420100')
 await a.click('#zin');await a.waitForTimeout(100)
 const point=await a.locator('#map').evaluate(e=>({x:e.clientWidth/2+(.778)*Math.min(e.clientWidth/68,e.clientHeight/48)*10.2,y:e.clientHeight/2+.364*1.15*Math.min(e.clientWidth/68,e.clientHeight/48)*10.2}))
 await a.locator('#map').click({position:point})
 assert.equal(await a.inputValue('#city'),'420200')
 await shot(a,'09-地图手动纠正')
 await a.route('**/api/forecast',r=>r.abort())
 await a.click('#saveArea')
 await a.waitForFunction(()=>document.querySelector('#weather').textContent.includes('不可用'))
 assert.equal(await a.inputValue('#prob'),'')
 await a.fill('#prob','121');await a.fill('#bowls','0');await a.fill('#st0','-1');await a.fill('#st1','1.5678');await a.click('#calc')
 await a.waitForSelector('#err-st1')
 assert.equal(await a.locator('.fieldError').count(),4)
 assert.equal(await a.evaluate(()=>document.activeElement.id),'prob')
 await shot(a,'10-天气离线与逐项校验')
 await a.fill('#prob','59');await a.fill('#bowls','50');await a.fill('#st0','1.2');await a.fill('#st1','0');await a.click('#calc');await a.waitForSelector('#sendPlan')
 assert.match(await a.innerText('.supplies'),/6.300/)
 await a.fill('#prob','60');await a.click('#calc');await a.waitForSelector('#sendPlan')
 assert.match(await a.innerText('.supplies'),/5.550/)
 await a.fill('#st0','2.2');await a.click('#calc');await a.waitForSelector('#sendPlan')
 assert.match(await a.innerText('.supplies'),/4.550/)
 await shot(a,'11-手填备料')
 ok('拒绝后手选、公开城市中心定位测试、地图点选黄石、城市隔离、预报失败后清空、4 项纠错及备料',{forecasts,amounts,submittedKeys:sent,manualKg:[6.3,5.55,4.55]})
 a.once('dialog',d=>d.accept());await a.click('#sendPlan')
 await b.waitForSelector('#act0');await shot(b,'12-备料员收到清单')
 assert.equal((await call(other,'tasks')).tasks.length,0)
 await b.click('#act0')
 await a.waitForFunction(()=>document.querySelector('#orders').textContent.includes('备料中'))
 b.once('dialog',d=>d.accept());await b.click('#act0')
 await a.waitForFunction(()=>document.querySelector('#orders').textContent.includes('已备齐'))
 await shot(a,'13-备齐回执')
 await stop();await start()
 await b.reload();await b.waitForFunction(()=>document.querySelector('#orders')?.textContent.includes('已备齐'))
 assert.equal((await call(a,'region')).city,'420200')
 assert.equal((await call(a,'report')).entries.length,2)
 await a.click('[data-tab=team]');await a.waitForSelector('#revoke0')
 a.once('dialog',d=>d.accept());await a.click('#revoke0')
 await b.waitForSelector('#signin')
 await enter(b,'厨房账号');await b.waitForSelector('#err-secret')
 await call(b,'tasks',{},403)
 const sql=JSON.parse(cp.execFileSync(py,['-B','-c',`
import json,sqlite3,sys
db=sqlite3.connect(sys.argv[1])
def n(q):return db.execute(q).fetchone()[0]
print(json.dumps(dict(rows=n("select count(*) from ledger"),finished=n("select count(*) from kitchen where finished is not null"),revoked=n("select count(*) from accounts where enabled=0"),invites=n("select count(*) from invites"),cities=n("select count(*) from regions"))))`,path.join(temp,'store.sqlite')],{encoding:'utf8',windowsHide:true}))
 assert.deepEqual(sql,{rows:2,finished:1,revoked:1,invites:0,cities:1})
 ok('独立备料员收单、接单、完成，两端重启持久化、撤权退出、再次登录被拒，SQL 核验',sql)
}
;(async()=>{
 try{
  await start()
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+path.resolve('tests/audio/10.wav')+'%noloop','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']})
  await regionAndKitchen(await first())
  assert.deepEqual(errors,[])
  fs.writeFileSync(path.join(folder,'实测记录.json'),JSON.stringify({id,port,edge:browser.version(),width:[360,390,1366],tests:log},null,2))
 }catch(e){console.error(e.name,e.message.slice(0,350),e.stack?.split('\n').filter(x=>x.includes('r3.cjs')).join('\n'),errors);process.exitCode=1}
 finally{
  if(browser)await browser.close()
  await stop()
  if(path.dirname(temp)===path.resolve(__dirname,'tests')&&path.basename(temp).startsWith('.tmp-'))fs.rmSync(temp,{force:true,recursive:true,maxRetries:4})
 }
})()
