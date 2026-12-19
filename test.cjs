const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const python=process.env.PYTHON_EXE||'python', n=+fs.readFileSync(path.join(__dirname,'number'),'utf8').trim(), dir=fs.mkdtempSync(path.join(__dirname,'tests','.tmp-')),port=process.env.TEST_PORT||26318,base='http://127.0.0.1:'+port+'/',log=[],errors=[];
const runId='09-回归-'+new Date().toISOString().replace(/[-:TZ.]/g,'')
const outdir=path.join(__dirname,'验证',runId),shotdir=path.join(__dirname,'截图',runId)
console.log('本轮证据',runId)
for(const d of [outdir,shotdir])fs.mkdirSync(d,{recursive:true});
let proc,browser
const sleep=t=>new Promise(r=>setTimeout(r,t))
async function stop(){if(!proc||proc.exitCode!==null)return;const done=new Promise(r=>proc.on('exit',r));proc.kill();await done}
async function start(){proc=cp.spawn(python,['-B','-u','launch.py'],{cwd:__dirname,env:{...process.env,SAIG_HEADLESS:'1',SAIG_CHECK:'1',SAIG_DATA:dir,LOCAL_ONLY:'1',PYTHONUTF8:'1',PORT:String(port)},windowsHide:true,stdio:['ignore','inherit','inherit']});for(let i=0;i<80;i++){if(proc.exitCode!==null)throw Error('启动失败或端口已占用')
 if(fs.existsSync(path.join(dir,'cook_b.key')))try{const r=await fetch(base+'health');if((await r.json()).revision===9)return}catch{}await sleep(180)}throw Error('启动失败')}
async function api(op,data={},token='',status=200){
 const r=await fetch(base+'api/'+op,{method:'POST',headers:{'Content-Type':'application/json','X-Session':token},body:JSON.stringify(data)}),a=await r.json();
 assert.equal(r.status,status,op+': '+JSON.stringify(a).slice(0,140));return a
}
const login=async name=>(await api('login',{code:fs.readFileSync(path.join(dir,name+'.key'),'ascii')})).token
async function page(url='',name='',width=1366){
 const p=await browser.newPage({viewport:{width,height:width<600?865:930}});p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(9000)
 if(name)await p.addInitScript(([k,v])=>{sessionStorage.setItem(k,v)},['s'+port+(new URL(base+url).searchParams.get('view')||'home'),await login(name)])
 await p.goto(base+url);await p.waitForFunction(()=>!document.querySelector('#main').textContent.includes('正在连接'));return p
}
async function shot(p,s){
 await p.waitForTimeout(350);await p.evaluate(()=>{document.querySelector('#toast').hidden=true;window.scrollTo(0,0)})
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),s+' 超宽')
 await p.screenshot({path:path.join(shotdir,s+'.png'),fullPage:true})
}
function save(s,data){fs.writeFileSync(path.join(outdir,s),JSON.stringify(data,null,2))}
function ok(name,info=''){log.push({name,info});console.log('✓',name,info)}
async function run(fn){
 try{
  await start()
  const verify=cp.spawnSync('cmd.exe',['/d','/c','启动.cmd'],{cwd:__dirname,windowsHide:true,env:{...process.env,PORT:String(port),SAIG_HEADLESS:'1',SAIG_CHECK:'1',SAIG_DATA:dir},timeout:9000})
  assert.equal(verify.status,0,'启动脚本复用失败')
  ok('启动.cmd 无界面复用独立端口和临时库')
  browser=await chromium.launch({...(process.env.CHROME?{executablePath:process.env.CHROME}:{channel:'msedge'}),headless:true,args:['--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+path.resolve('tests/audio/10.wav')+'%noloop','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding']});
  ok('浏览器及窗口宽度',{browser:process.env.CHROME?'自选 Chromium':'Edge',version:browser.version(),width:[360,390,1280,1366]})
  await fn()
  assert.deepEqual(errors,[]);save('实测记录.json',{n,at:new Date().toISOString(),mode:'本机独立临时 SQLite 库 · Chromium · 模拟业务数据',tests:log})
 }catch(e){console.error(e,errors);process.exitCode=1}
 finally{if(browser)await browser.close();await stop()
  if(path.dirname(dir)===path.resolve(__dirname,'tests')&&path.basename(dir).startsWith('.tmp-'))fs.rmSync(dir,{recursive:true,force:true,maxRetries:4})}
}
run(async()=>{
 const o=await login('owner'),other=await login('second'),cases=JSON.parse(fs.readFileSync('cases.json','utf8'))
 const report=await api('report',{},o);let results=[],success=0
 for(const [i,[phrase,expected]] of cases.entries()){
  const f='tests/audio/'+(i+1)+'.wav',wav=fs.readFileSync(f).toString('base64'),at=Date.now(),actual=await api('audio',{wav},o)
  const fields=actual.lines.map(z=>[z.side,z.product,z.qty,z.unit,z.total])
  const rate=[[1200],[null],[1500],[450],[200],[null],[1800],[null],[350],[1000,null]][i]
  const prices=actual.lines.map(x=>x.price)
  const passed=JSON.stringify(fields)===JSON.stringify(expected)&&!actual.questions.length&&actual.date===report.today&&JSON.stringify(prices)===JSON.stringify(rate)
  success+=Number(passed);results.push({f,phrase,expected,heard:actual.phrase,fields,rate,prices,date:actual.date,passed,ms:Date.now()-at})
 }
 save('十句合成音.json',results);ok('十句 Windows 合成音首次转写和业务字段判断，未用真人录音',success+'/10');assert(success>=9)
 await api('sample',{},'',403)
 const p=await page('','owner');await shot(p,'01-语音记账')
 const m=await page('','owner',360)
 await m.click('#sample');await m.waitForSelector('#post')
 assert.match(await m.textContent('#preview'),/40.00.*30.00.*10.00/)
 assert.equal((await api('report',{},o)).entries.length,0)
 await m.fill('#qty0','5');assert(await m.isDisabled('#post'));await m.click('#fix0')
 assert.equal(await m.inputValue('#pay0'),'50.00');await shot(m,'06-手机纠错')
 m.once('dialog',d=>d.accept());await m.click('#reset');await m.waitForSelector('#sample')
 await m.evaluate(async wav=>{
   const ctx=new AudioContext()
   const input=await ctx.decodeAudioData(Uint8Array.from(atob(wav),v=>v.charCodeAt(0)).buffer)
   window.audioTest=ctx
   navigator.mediaDevices.getUserMedia=async()=>{
    await ctx.resume()
    const dest=ctx.createMediaStreamDestination(),tone=ctx.createBufferSource()
    tone.buffer=input;tone.connect(dest)
    tone.onended=()=>window.testEnd=true
    tone.start(ctx.currentTime+.35);return dest.stream
   }
 },fs.readFileSync('tests/audio/10.wav').toString('base64'))
 await m.click('#record');await m.waitForFunction(()=>document.querySelector('#meter').value>5)
 await shot(m,'07-模拟麦克风输入')
 await m.waitForFunction(()=>window.testEnd);await m.waitForTimeout(350);await m.click('#record');await m.waitForSelector('#post')
 assert.equal(await m.inputValue('#pay0'),'40');assert.equal(await m.inputValue('#pay1'),'30')
 await m.evaluate(()=>window.audioTest.close());await m.close()
 ok('360px 合成 WAV 一键转写、未确认零入账、纠正数量与金额，Web Audio 虚拟麦克风实测电平和 PCM 录制后转写',{input:'10.wav，非真人或硬件麦克风',sales:40,purchases:30})
 await p.evaluate(()=>{
  const schedule=window.setTimeout.bind(window)
  window.setTimeout=(f,ms,...args)=>schedule(f,ms===18000?120:ms,...args)
  navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>{
   window.latePermission=()=>resolve({getTracks:()=>[{stop:()=>{window.released=true}}]})
  })
 })
 await p.click('#record')
 await p.waitForFunction(()=>document.querySelector('#voiceTip').innerText.includes('授权超时'))
 assert(await p.isEnabled('#record'));assert(await p.isEnabled('#sample'))
 await p.evaluate(()=>window.latePermission())
 await p.waitForFunction(()=>window.released===true)
 assert.equal((await api('report',{},o)).entries.length,0)
 ok('模拟长时间未授权，缩短计时复验超时恢复、延迟到达的流被释放，账本仍为空')
 await p.evaluate(()=>Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:async()=>{throw new DOMException('denied','NotAllowedError')}}))
 await p.click('#record');await p.waitForFunction(()=>document.querySelector('#voiceTip').innerText.includes('重试'))
 assert((await p.innerText('#record')).includes('重新录音'))
 ok('模拟麦克风拒绝后，显示权限设置和重试引导，再使用 WAV')
 
 await p.setInputFiles('#wav','tests/audio/10.wav');await p.waitForSelector('#post');assert.equal(await p.inputValue('#pay0'),'40');assert.equal(await p.inputValue('#pay1'),'30')
 assert((await p.innerText('#voiceTip')).includes('2 笔，尚未入账'));await shot(p,'02-核对两笔');await p.click('#post');await p.waitForSelector('#day');await shot(p,'03-日报')
 const cur=await api('report',{},o);assert.equal(cur.inc,4000);assert.equal(cur.cost,3000);assert.equal(cur.net,1000);assert.equal((await api('report',{},other)).entries.length,0)
 await api('void',{id:cur.entries[0].id},other,409);await api('report',{},'',403)
 await p.click('[data-tab=weekly]');await p.waitForSelector('tbody');await shot(p,'04-周报')
 const w=await api('report',{week:true},o);let sum=0,cost=0
 for(let i=0;i<7;i++){
  const d=new Date(Date.parse(w.start)+86400000*i).toISOString().slice(0,10),r=await api('report',{date:d},o);sum+=r.inc;cost+=r.cost
 }assert.equal(w.inc,sum);assert.equal(w.cost,cost);ok('本周 7 个日报合计与周报一致，第二位店主不可读写',{sum,cost})
 await p.click('[data-day="'+cur.start+'"]');await p.waitForSelector('#day');assert.equal(await p.inputValue('#day'),cur.start)
 await p.click('[data-tab=prep]');await p.waitForFunction(()=>document.querySelector('#out table')||document.querySelector('#weather')?.textContent.includes('不可用'),null,{timeout:16000})
 const online=await p.isVisible('#out table')
 if(!online){await p.fill('#prob','10');await p.click('#calc');await p.waitForSelector('#out table')}
 await shot(p,'05-天气与备料')
 const weather=online?await api('forecast',{},o):{source:'预报不可用，手动输入',prob:10},wet=await api('prep',{prob:weather.prob,stocks:[1.2,0,0]},o),dry=await api('prep',{prob:weather.prob>=60?0:100,stocks:[1.2,0,0]},o)
 assert.notEqual(wet.detail[0].need,dry.detail[0].need);save(online?'天气联调.json':'手填天气.json',{weather,fromApi:wet,contrast:dry})
 ok(online?'真实武汉预报和人工对照导致不同建议':'在线天气本轮不可用，手填晴雨对照测试',{weather,need:wet.detail[0].need,other:dry.detail[0].need})
 await p.fill('#prob','100');await p.fill('#st0','99');await p.click('#calc');await p.waitForSelector('#out table')
 assert.match(await p.textContent('.supplies'),/鲜面0.000 kg/)
 await p.route('**/api/forecast',route=>route.abort())
 await p.click('[data-tab=prep]');await p.waitForFunction(()=>document.querySelector('#weather')?.textContent.includes('不可用'))
 await p.fill('#prob','0');await p.click('#calc');await p.waitForSelector('#out table')
 await shot(p,'08-离线手填备料')
 ok('从周报点选日报、库存充足时补料为零、预报失败手填降水概率后重算')
 const batch=await api('parse',{phrase:'卖了十碗面每碗十二块又进了五斤肉一共六十'},o)
 await api('post',batch,o);assert((await api('post',batch,o)).repeated)
 await api('void',{id:cur.entries[0].id},o);await p.close();await stop();await start()
 const check=await api('report',{},o);assert.equal(check.inc,16000);assert.equal(check.cost,6000)
 assert((await api('parse',{phrase:'卖了十碗面，每碗五块一共六十'},o)).questions.length)
 for(const [phrase,total] of [['卖了一个卤蛋十元一个',1000],['卖了十碗面十二元一碗',12000],['卖了一份饭八块五',850]]){
   const a=await api('parse',{phrase},o);assert.equal(a.lines[0].total,total);assert.deepEqual(a.questions,[])
 }
 for(const phrase of ['卖了三碗面每碗十元两杯豆浆每杯五块','卖了两碗面和三个卤蛋一共二十元','卖了三斤肉每公斤八块','昨天卖了一碗面共十元今天进了两斤肉总计三十元'])assert((await api('parse',{phrase},o)).questions.length)
 ok('尾置单价、角分、混合多品、单位冲突、跨日表达等 7 例均符合预期')
 const second=await page('','second',390)
 await second.click('[data-tab=daily]');await second.waitForSelector('#day')
 assert.equal(await second.locator('tbody tr').count(),0)
 await second.click('[data-tab=book]');await second.fill('#phrase','卖了四碗面每碗十元又进了两斤肉一共三十元')
 await second.focus('#parse');await second.keyboard.press('Enter');await second.waitForSelector('#post')
 await second.fill('#qty0','6');await second.fill('#pay0','60')
 await second.click('#del1')
 assert.equal(await second.inputValue('#qty0'),'6')
 assert.equal(await second.inputValue('#pay0'),'60')
 second.once('dialog',d=>d.dismiss())
 await second.click('[data-tab=weekly]');await second.waitForTimeout(130)
 assert.equal(await second.inputValue('#pay0'),'60')
 await second.context().setOffline(true);await second.click('#post');await second.waitForTimeout(160)
 assert.equal(await second.inputValue('#pay0'),'60')
 await second.context().setOffline(false);await second.click('#post');await second.waitForSelector('#day')
 assert.equal((await api('report',{},other)).inc,6000)
 assert.equal((await api('report',{},o)).inc,16000)
 assert(await second.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
 await second.reload();await second.click('[data-tab=daily]');await second.waitForSelector('tbody tr')
 assert((await second.innerText('tbody')).includes('60.00'))
 await second.close();ok('390px 店主乙独立账本、键盘核对、改价后删另一行、取消切页、离线重试与刷新读回')
 ok('批次幂等、冲突总价追问、撤销与持久化复测通过')
 await checkNew(o,other)
 await checkTrial(o)
})

function audit(o){
 const query=String.raw`
import json,sqlite3,sys
db=sqlite3.connect(sys.argv[1])
db.row_factory=sqlite3.Row
def rows(q):return [dict(r) for r in db.execute(q,sys.argv[2:])]
print(json.dumps(dict(
    days=rows("""select sale_day,sum(case when side='销售' then total else 0 end) inc,
            sum(case when side='采购' then total else 0 end) cost,count(*) valid
            from ledger where owner='owner' and voided is null and sale_day between ? and ?
            group by sale_day order by sale_day"""),
    links=[dict(r) for r in db.execute("""select a.id old,b.id new,a.total was,b.total now,
              a.voided is not null obsolete,b.voided is null active
              from corrections c join ledger a on a.id=c.original join ledger b on b.id=c.replacement""")],
    tickets=[dict(r) for r in db.execute('select target,items,sent,accepted,finished from kitchen')]
)))
`
 return JSON.parse(cp.execFileSync(python,['-B','-c',query,path.join(dir,'store.sqlite'),o.start,o.end],{encoding:'utf8',windowsHide:true}))
}
async function checkNew(o,other){
 const cook=await login('cook_a'),cookB=await login('cook_b')
 const t=await api('report',{},o)
 const p=await page('','owner',390)
 p.setDefaultTimeout(16000)
 await p.context().grantPermissions([],{origin:base})
 await p.click('#record')
 await p.waitForFunction(()=>document.querySelector('#voiceTip').textContent.includes('重试'))
 assert.equal(await p.evaluate(async()=>(await navigator.permissions.query({name:'microphone'})).state),'denied')
 await shot(p,'09-浏览器拒绝授权')
 await p.context().grantPermissions(['microphone'],{origin:base})
 assert.equal(await p.evaluate(async()=>(await navigator.permissions.query({name:'microphone'})).state),'granted')
 let bodies=[]
 await p.route('**/api/audio',async route=>{
  const bytes=Buffer.from(route.request().postDataJSON().wav,'base64')
  bodies.push(bytes)
  if(bodies.length===1)await route.abort()
  else await route.continue()
 })
 await p.click('#record')
 await p.waitForFunction(()=>document.querySelector('#meter').value>5)
 const peak=await p.locator('#meter').evaluate(e=>e.value)
 await p.waitForFunction(()=>/00:08/.test(document.querySelector('#elapsed').textContent))
 await p.click('#record');await p.waitForSelector('#retry')
 await shot(p,'10-断线保留原音')
 assert.equal((await api('report',{},o)).entries.length,t.entries.length)
 await p.click('#retry');await p.waitForSelector('#post')
 assert.equal(bodies.length,2);assert(bodies[0].equals(bodies[1]))
 const heard=await p.inputValue('#phrase')
 console.log('设备录制转写',heard)
 assert.equal(await p.inputValue('#pay0'),'40')
 assert.equal(await p.inputValue('#pay1'),'30')
 assert(await p.evaluate(()=>document.querySelector('#player').duration>7))
 ok('浏览器权限拒绝后允许，浏览器虚拟音频设备送入 10.wav，实际录制 PCM，断线后同一段重试成功',{peak,bytes:bodies[0].length,sha256:require('node:crypto').createHash('sha256').update(bodies[0]).digest('hex'),heard,identical:true,source:'合成音，非硬件实录'})
 await p.fill('#qty0','5');assert(await p.isDisabled('#post'));await p.click('#fix0')
 assert.equal(await p.inputValue('#pay0'),'50.00')
 const before=(await api('report',{},o)).entries.length
 assert.equal(before,t.entries.length)
 // Interrupt the response after the database commit, then repeat from the same UI.
 await p.route('**/api/post',async route=>{await route.fetch();await route.abort()},{times:1})
 await p.click('#post');await p.waitForFunction(()=>document.querySelector('#submitError')?.textContent.includes('未收到'))
 const added=await api('report',{},o)
 assert.equal(added.entries.length,before+2)
 await p.click('#post');await p.waitForSelector('#day')
 const current=await api('report',{},o)
 assert.deepEqual(current,added)
 const original=current.entries.find(x=>x.total===5000&&!x.voided)
 assert(original)
 await p.click('#c'+original.id);await p.fill('#qty0','6');await p.click('#fix0')
 await shot(p,'11-更正错账')
 const modify={batch:'correction-sample-18',replace:original.id,date:current.start,lines:[{...original,qty:'6',total:6000}]}
 await api('post',modify,other,409)
 await api('post',{...modify,lines:[{...original,total:3}]},o,400)
 assert.deepEqual(await api('report',{},o),current)
 await p.click('#post');await p.waitForSelector('#day');await shot(p,'12-更正后日报')
 await api('post',modify,o,409)
 const updated=await api('report',{},o)
 assert.equal(updated.inc,t.inc+6000);assert.equal(updated.cost,t.cost+3000)
 assert.equal(updated.entries.filter(x=>x.replaces===original.id).length,1)
 assert.equal((await api('report',{},other)).inc,6000)
 ok('提交回执丢失后重试只增两笔；销售从 50 更正为 60，跨店、金额冲突、过时提交均拦截',{before:t.inc,after:updated.inc,cost:updated.cost})
 await p.click('[data-tab=book]')
 await p.setInputFiles('#wav',{name:'broken.wav',mimeType:'audio/wav',buffer:Buffer.from('bad')})
 await p.waitForSelector('#retry')
 await p.click('#manual');await p.fill('#product0','卤蛋');await p.fill('#qty0','2');await p.fill('#unit0','个');await p.fill('#pay0','4')
 assert(await p.isEnabled('#post'))
 await p.click('#add');assert.equal(await p.inputValue('#pay0'),'4')
 p.once('dialog',d=>d.accept());await p.click('#reset')
 await p.fill('#phrase','卖了四碗面每碗十元一共五十元');await p.click('#parse')
 await p.waitForSelector('#resolve');assert(await p.isDisabled('#post'))
 await p.click('#keep0');assert(await p.isDisabled('#post'));await p.click('#resolve');assert(await p.isEnabled('#post'))
 p.once('dialog',d=>d.accept());await p.click('#reset')
 assert.deepEqual(await api('report',{},o),updated)
 for(const [phrase,pay] of [['进了三斤半肉每斤十六块五毛',5775],['卖了两碗面每碗八元五角三分',1706],['卖了两碗面每碗八元五分',1610]]){
  const parsed=await api('parse',{phrase},o);assert.deepEqual(parsed.questions,[]);assert.equal(parsed.lines[0].total,pay)
 }
 ok('损坏音频可手填、漏项可补、保留总价需再核对，放弃未入账；半斤与角分 3 例正确')
 await p.close()
 await checkKitchen(o,other,cook,cookB)
}

async function checkKitchen(o,other,cook,cookB){
 const a=await page('','owner',1366)
 const b=await page('','',360)
 await b.fill('#code',fs.readFileSync(path.join(dir,'cook_a.key'),'ascii'))
 await b.click('#signin');await b.waitForSelector('#orders')
 assert.equal(await b.locator('[data-tab]').count(),0)
 await b.waitForFunction(()=>document.querySelector('#orders').textContent.includes('暂无'))
 for(const op of ['trial','report','post','void','prep','parse','audio','sample','dispatch','forecast','withdraw'])await api(op,{},cook,403)
 await api('tasks',{},'',403);await api('advance',{},o,403)
 const cold=await api('prep',{prob:60,stocks:[1.2,0,0],bowls:50},other)
 assert.equal(cold.history.length,0);assert.equal(cold.detail[0].need,'5.550')
 const second=await page('','second',360)
 await second.route('**/api/forecast',route=>route.abort())
 await second.click('[data-tab=prep]');await second.fill('#prob','60');await second.click('#calc')
 await second.waitForSelector('#bowls');await second.fill('#bowls','50');await second.click('#calc');await second.waitForSelector('#out table')
 assert.match(await second.innerText('.supplies'),/5.550/)
 await shot(second,'13-空账本手估');await second.close()
 await a.route('**/api/forecast',route=>route.abort())
 await a.click('[data-tab=prep]')
 async function calculate(prob,stock){
  await a.fill('#prob',String(prob));await a.fill('#st0',String(stock));await a.click('#calc')
  await a.waitForSelector('#out table')
  return a.innerText('.supplies')
 }
 const low=await calculate(59,1.2),high=await calculate(60,1.2),extra=await calculate(60,2.2)
 assert.match(high,/-757 克/);assert.match(extra,/-1000 克/)
 await shot(a,'14-天气与库存差额')
 const input={prob:60,stocks:['2.2','0','0']}
 const plan=await api('prep',input,o)
 assert.equal(plan.detail[0].need,'4.618')
 const request={...input,target:plan.target,items:plan.detail.map(x=>[x.product,x.need])}
 await api('dispatch',{...request,items:[['自填',1]]},o,409)
 async function send(){
  a.once('dialog',d=>d.accept());await a.click('#sendPlan');await a.waitForSelector('#act0')
  await b.waitForSelector('#act0')
 }
 await send()
 const prior=(await api('tasks',{},cook)).tasks[0]
 a.once('dialog',d=>d.accept());await a.click('#act0')
 await b.waitForFunction(()=>document.querySelector('#orders').textContent.includes('暂无'))
 await api('advance',{ticket:prior.ticket,step:'accept'},cook,409)
 await send()
 await shot(b,'15-独立备料员收单')
 const task=(await api('tasks',{},cook)).tasks[0]
 assert.deepEqual(Object.keys(task).sort(),['accepted','finished','items','sent','target','ticket'])
 assert.deepEqual(task.items,request.items)
 assert.equal((await api('dispatch',request,o)).repeated,true)
 assert.notEqual(prior.ticket,task.ticket)
 for(const token of [other,cookB])assert.deepEqual((await api('tasks',{},token)).tasks,[])
 await api('advance',{step:'accept',ticket:task.ticket},cookB,409)
 await api('advance',{step:'done',ticket:task.ticket},cook,409)
 await b.click('#act0')
 await a.waitForFunction(()=>document.querySelector('#orders').textContent.includes('备料中'))
 await api('withdraw',{ticket:task.ticket},o,409)
 b.once('dialog',d=>d.accept());await b.click('#act0')
 await a.waitForFunction(()=>document.querySelector('#orders').textContent.includes('已备齐'))
 await shot(a,'16-店主收到备齐回执')
 await b.reload();await b.waitForFunction(()=>document.querySelector('#orders')?.textContent.includes('已备齐'))
 await b.click('#logout');await b.waitForSelector('#signin')
 await b.close();await a.close()
 ok('店主甲与甲店备料员独立会话，撤回、二次发单、接单、备齐、刷新读回；乙店无清单，备料员不能读取账本或语音',{low,high,extra,items:task.items,otherStore:0})
 await stop();await start()
 const w=await api('report',{week:true},o)
 const db=audit(w)
 assert.equal(db.days.reduce((s,d)=>s+d.inc,0),w.inc)
 assert.equal(db.days.reduce((s,d)=>s+d.cost,0),w.cost)
 assert.equal(db.links.length,1);assert.equal(db.links[0].was,5000);assert.equal(db.links[0].now,6000)
 assert(db.links[0].obsolete&&db.links[0].active)
 assert.equal(db.tickets.length,1);assert(db.tickets[0].finished)
 assert((await api('tasks',{},cook)).tasks[0].finished)
 assert.equal((await api('report',{},other)).inc,6000)
 save('数据库核对.json',{db,week:{start:w.start,end:w.end,inc:w.inc,cost:w.cost}})
 ok('重启后独立 SQL 核验周报、更正链与备齐回执',{inc:w.inc,cost:w.cost})
}

async function checkTrial(o){
 const before=await api('report',{},o)
 const p=await page('','owner',1280)
 await p.click('#trialStart');await p.waitForSelector('#trialCard')
 await p.evaluate(()=>{
  const ctx=new AudioContext()
  window.stageWav=async wav=>{
   window.ended=false
   const input=await ctx.decodeAudioData(Uint8Array.from(atob(wav),v=>v.charCodeAt(0)).buffer)
   navigator.mediaDevices.getUserMedia=async()=>{
    await ctx.resume()
    const dest=ctx.createMediaStreamDestination(),tone=ctx.createBufferSource()
    tone.buffer=input;tone.connect(dest);tone.onended=()=>window.ended=true
    tone.start(ctx.currentTime+.30);return dest.stream
   }
  }
 })
 const trials=[]
 for(let i=1;i<=10;i++){
  await p.evaluate(wav=>window.stageWav(wav),fs.readFileSync('tests/audio/'+i+'.wav').toString('base64'))
  const response=p.waitForResponse(r=>r.url().endsWith('/api/audio'))
  await p.click('#record');await p.waitForFunction(()=>window.ended,null,{timeout:14000});await p.waitForTimeout(300);await p.click('#record')
  const result=await (await response).json()
  assert.equal(result.index,i-1);assert(!result.batch)
  trials.push(result)
  await p.waitForSelector(i===10?'#scoreSave':'#nextTrial')
  assert(await p.isDisabled('#record'));assert.equal(await p.locator('#post').count(),0)
  if(i<10)await p.click('#nextTrial')
 }
 await shot(p,'17-十句试读合成音')
 const download=p.waitForEvent('download');await p.click('#scoreSave')
 const score=JSON.parse(fs.readFileSync(await (await download).path(),'utf8'))
 assert.deepEqual(score.results,trials.map(t=>t.passed))
 assert.equal(score.passed,trials.filter(t=>t.passed).length)
 assert.deepEqual(Object.keys(score).sort(),['date','mode','passed','results','total'])
 save('试读合成音.json',{input:'Web Audio 流，Windows 合成 WAV 1–10，非真人',score,trials})
 assert.deepEqual(await api('report',{},o),before)
 const wrong=await api('audio',{trial:1,wav:fs.readFileSync('tests/audio/1.wav').toString('base64')},o)
 assert.equal(wrong.passed,false)
 await p.close()
 ok('10 段合成音逐句通过浏览器录制、试读首次判定、下载核验；错题音频未通过，账本不变',{passed:score.passed,total:10})
 assert(score.passed>=9)
}
