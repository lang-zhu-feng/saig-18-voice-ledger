const {isolated,register,fs,path,cp,assert,pause,py,stamp}=require('./release-tools.cjs')
const run='09-独立版-'+stamp(),shots=path.join('截图',run),results=path.join('验证',run)
for(const d of [shots,results])fs.mkdirSync(d,{recursive:true})
const rows=[],port=process.env.TEST_PORT||0
console.log(run)
async function verify({dir,root,data,url,env,page,restart,browser}){
 assert(!fs.existsSync(path.join(root,'model')))
 assert(!fs.existsSync(path.join(root,'vendor')))
 assert(!fs.existsSync(path.join(root,'tests')))
 const check=cp.spawnSync('cmd.exe',['/D','/c','启动.cmd'],{cwd:root,env,windowsHide:true,timeout:15000})
 assert.equal(check.status,0)
 const different=path.join(dir,'other-store')
 const blocked=cp.spawnSync('cmd.exe',['/D','/c','启动.cmd'],{cwd:root,env:{...env,SAIG_DATA:different},windowsHide:true,timeout:15000,encoding:'utf8'})
 assert.equal(blocked.status,1)
 assert.match(blocked.stderr,/数据目录/)
 assert(!fs.existsSync(different))
 const p=await page()
 const validate=async(name,capture=false)=>{
  await p.waitForTimeout(80)
  const test=await p.evaluate(()=>{
   const visible=el=>el.getBoundingClientRect().width>0
   const fields=[...document.querySelectorAll('button:not([disabled]),input:not([hidden]),select,textarea')].filter(visible)
   const xOverflow=fields.filter(el=>el.getBoundingClientRect().right>innerWidth+1||el.getBoundingClientRect().left< -1).map(el=>el.id||el.textContent)
   const paired=fields.filter((el,i)=>fields.slice(i+1).some(next=>{
    const a=el.getBoundingClientRect(),b=next.getBoundingClientRect()
    return Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2
   })).map(el=>el.id||el.textContent)
   const clipped=[...document.querySelectorAll('.scroll,.atlas,.weekBars,.inputs,.tri')].filter(visible).filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className)
   return {overflow:Math.max(0,document.documentElement.scrollWidth-innerWidth),xOverflow,paired,clipped,unreachable:fields.filter(e=>e.tabIndex<0).length}
  })
  assert.deepEqual(test,{overflow:0,xOverflow:[],paired:[],clipped:[],unreachable:0},name+' '+JSON.stringify(test))
  if(capture){
   assert.equal(await p.locator('#joinCode').count(),0)
   await p.screenshot({path:path.join(shots,name+'.png'),fullPage:true})
  }
  return test
 }
 const go=async dest=>{
  await p.locator('[data-tab='+dest+']').press('Enter')
  await p.waitForSelector({weekly:'.weekBars',daily:'#day',book:'#record',prep:'#map',team:'#makeInvite'}[dest])
 }
 await validate('首次启动',true)
 await p.click('[data-mode=register]');await p.fill('#handle','!');await p.fill('#secret','');await p.fill('#repeat','a')
 await p.press('#repeat','Enter');await p.waitForSelector('#err-repeat')
 assert.equal(await p.locator('.fieldError').count(),3)
 await p.emulateMedia({colorScheme:'dark'})
 await p.setViewportSize({width:320,height:720})
 await validate('首次注册错误',true)
 await p.reload();await p.waitForSelector('#signin')
 const passwd=await register(p,'青禾小铺')
 assert.equal((await p.evaluate(()=>api('report',{week:true}))).entries.length,0)
 assert.equal(await p.locator('#sample,#trialStart,[data-mode=old],a[href^="http"]').count(),0)
 await p.press('#record','Enter')
 await p.waitForFunction(()=>document.querySelector('#voiceTip').textContent.includes('未安装'))
 await validate('缺模型可键入',true)
 let total=0
 for(const width of [320,390,1280]){
  await p.setViewportSize({width,height:width===1280?720:844})
  for(const scheme of ['light','dark']){
   await p.emulateMedia({colorScheme:scheme})
   const key=width+'-'+scheme+'-'
   console.log(key)
   await go('book')
   const background=await p.evaluate(()=>getComputedStyle(document.body).backgroundColor)
   assert.equal(background,scheme==='dark'?'rgb(16, 26, 28)':'rgb(242, 245, 242)')
   assert.doesNotMatch(await p.innerText('body'),/演示|演练|示例录音|试读|总系统/)
   await validate(key+'收工记账',true)
   await p.focus('#phrase');await p.keyboard.insertText('卖了四碗面每碗十元又进了两斤肉一共三十元')
   await p.keyboard.press('Tab')
   assert.equal(await p.evaluate(()=>document.activeElement.id),'parse')
   assert(await p.evaluate(()=>parseFloat(getComputedStyle(document.activeElement).outlineWidth)>=2))
   await p.keyboard.press('Enter');await p.waitForSelector('#post')
   assert.equal(await p.inputValue('#pay0'),'40');assert.equal(await p.inputValue('#pay1'),'30')
   await p.fill('#qty0','5');await p.press('#post','Enter')
   assert.equal(await p.evaluate(()=>document.activeElement.id),'pay0')
   await validate(key+'冲突',width!==390)
   await p.press('#fix0','Enter')
   assert.equal(await p.inputValue('#pay0'),'50.00')
   await validate(key+'核对',width===390)
   await p.press('#post','Enter');await p.waitForSelector('#day')
   total+=5000
   const r=await p.evaluate(()=>api('report'))
   assert.equal(r.inc,total)
   await validate(key+'日报',true)
   const current=r.entries.find(e=>e.total===5000&&!e.voided)
   await p.press('#c'+current.id,'Enter')
   await p.fill('#qty0','6');await p.press('#fix0','Enter')
   await validate(key+'更正')
   await p.press('#post','Enter');await p.waitForSelector('#day')
   total+=1000
   assert.equal((await p.evaluate(()=>api('report'))).inc,total)
   await go('weekly');await validate(key+'周报',width!==390)
   await p.press('[data-day="'+r.today+'"]','Enter');await p.waitForSelector('#day')
   assert.equal(await p.inputValue('#day'),r.today)
   await go('prep')
   await p.selectOption('#province',{label:'湖北省'})
   await p.selectOption('#city','420100')
   await p.focus('#map');await p.keyboard.press('ArrowLeft');await p.keyboard.press('ArrowRight');await p.keyboard.press('Enter')
   assert.equal(await p.inputValue('#city'),'420100')
   await validate(key+'地图',true)
   const mapBefore=await p.locator('#map').evaluate(c=>c.toDataURL())
   await p.emulateMedia({colorScheme:scheme==='dark'?'light':'dark'})
   await pause(150)
   assert(await p.locator('#map').evaluate((c,v)=>c.toDataURL()!==v,mapBefore))
   await p.emulateMedia({colorScheme:scheme})
   await p.press('#editArea','Enter')
   await p.fill('#prob','60');await p.fill('#bowls','50');await p.fill('#st0','1.2')
   await p.press('#calc','Enter');await p.waitForSelector('#sendPlan')
   assert.match(await p.innerText('.supplies'),/5.550/)
   const layout=await validate(key+'备料',true)
   await go('team');await validate(key+'授权')
   rows.push({width,scheme,background,incomeCents:total,stockKg:1.2,needKg:5.55,layout})
  }
 }

 await p.click('#makeInvite')
 const b=await page(390,844,'dark')
 await register(b,'备料厨房',await p.innerText('#joinCode'))
 const denied=await b.evaluate(async()=>{try{await api('report');return false}catch(e){return e.status}})
 assert.equal(denied,403)
 await go('prep');await p.click('#editArea');await p.fill('#prob','60');await p.fill('#bowls','50')
 await p.fill('#st0','1.2');await p.click('#calc')
 p.once('dialog',d=>d.accept());await p.click('#sendPlan')
 await b.waitForSelector('#act0')
 await b.screenshot({path:path.join(shots,'授权后备料员.png'),fullPage:true})
 await b.press('#act0','Enter')
 await p.waitForFunction(()=>document.querySelector('#orders').textContent.includes('备料中'))
 b.once('dialog',d=>d.accept());await b.press('#act0','Enter')
 await p.waitForFunction(()=>document.querySelector('#orders').textContent.includes('已备齐'))
 await validate('完成回执',true)
 const before=await p.evaluate(()=>api('report'))
 const state=await p.evaluate(()=>api('tasks'))
 await restart()
 await p.reload();await p.waitForSelector('#record')
 assert.deepEqual(await p.evaluate(()=>api('report')),before)
 assert.deepEqual(await b.evaluate(()=>api('tasks')),state)
 await p.click('#logout');await p.waitForSelector('#signin')
 await p.fill('#handle','青禾小铺');await p.fill('#secret',passwd);await p.press('#secret','Enter')
 await p.waitForSelector('#record')
 await go('daily');assert.equal((await p.evaluate(()=>api('report'))).inc,total)
 await p.emulateMedia({media:'print',colorScheme:'dark'})
 const paper=await p.evaluate(()=>({background:getComputedStyle(document.body).backgroundColor,scheme:getComputedStyle(document.documentElement).colorScheme}))
 assert.equal(paper.background,'rgb(255, 255, 255)')
 await p.emulateMedia({media:'screen',colorScheme:'light'})
 await go('team')
 p.once('dialog',d=>d.accept());await p.click('#revoke0')
 await b.waitForSelector('#signin')
 const db=JSON.parse(cp.execFileSync(py,['-B','-c',`
import json,sys,sqlite3
with sqlite3.connect(sys.argv[1]) as db:
 def scalar(q):return db.execute(q).fetchone()[0]
 print(json.dumps(dict(
  integrity=scalar("pragma integrity_check"),
  sales=scalar("select sum(total) from ledger where side='销售' and voided is null"),
  cost=scalar("select sum(total) from ledger where side='采购' and voided is null"),
  obsolete=scalar("select count(*) from ledger where voided is not null"),
  replacements=scalar("select count(*) from corrections"),
  complete=scalar("select count(*) from kitchen where finished is not null"),
  revoked=scalar("select count(*) from accounts where enabled=0"))))`,path.join(data,'store.sqlite')],{encoding:'utf8',windowsHide:true}))
 assert.deepEqual(db,{integrity:'ok',sales:36000,cost:18000,obsolete:6,replacements:6,complete:1,revoked:1})
 assert.equal(fs.readdirSync(data).filter(f=>f.endsWith('.key')).length,0)
 await p.click('#logout')
 await p.waitForSelector('#signin')
 await restart({restore:true})
 assert.notEqual(data,env.SAIG_DATA)
 const restored=await page(390,844,'light')
 await restored.fill('#handle','青禾小铺')
 await restored.fill('#secret',passwd)
 await restored.press('#secret','Enter')
 await restored.waitForSelector('#record')
 assert.deepEqual(await restored.evaluate(()=>api('report')),before)
 assert.deepEqual(await restored.evaluate(()=>api('tasks')),state)
 await restored.close()
 fs.writeFileSync(path.join(results,'验收.json'),JSON.stringify({run,port:env.PORT,edge:browser.version(),paper,db,rows,
  tested:['源码白名单副本，不含模型、旧数据库、第三方库与测试目录','启动.cmd 同目录复用，异库同端口拒绝复用','空账本注册、三个错误与首错聚焦、缺模型恢复','键盘录入、金额冲突、核对、确认、更正、周报回查','城市列表和地图方向键，主题热切换重绘，手填预报','备料员不能看账，独立会话收单及备齐','进程重启恢复、重新登录、撤销权限、独立 SQLite 核对','停服复制数据目录后从副本启动，原账号重新登录，核对日报与备齐回执']},null,2))
 console.log('OK',db)
}
isolated(port,verify,{clean:true}).catch(e=>{console.error(e);process.exitCode=1})
