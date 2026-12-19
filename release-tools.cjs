// Local verification only. Never start the production database or request online weather.
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process')
const crypto=require('node:crypto'), assert=require('node:assert/strict')
const {chromium}=require('playwright')
const pause=ms=>new Promise(r=>setTimeout(r,ms))
const py=process.env.PYTHON_EXE||'python'
const stamp=()=>new Date().toISOString().replace(/\D/g,'')
async function isolated(port,fn,{clean=false,voice=false}={}){
 const free=require('node:net').createServer()
 await new Promise((resolve,reject)=>{free.once('error',reject);free.listen(+port,'127.0.0.1',resolve)})
 port=free.address().port
 await new Promise(r=>free.close(r))
 const dir=fs.mkdtempSync(path.join(__dirname,'tests','.tmp-'))
 const root=clean?dir:__dirname, data=path.join(dir,'private')
 const url='http://127.0.0.1:'+port+'/'
 const env={...process.env,SAIG_DATA:data,SAIG_CHECK:'0',PORT:String(port),SAIG_HEADLESS:'1',SAIG_OFFLINE:'1',PYTHONUTF8:'1'}
 const errors=[]
 let proc,browser
 async function stop(){
  if(proc&&proc.exitCode===null){
   const stopped=new Promise(resolve=>proc.once('exit',resolve))
   proc.kill();await stopped
  }
 }
 async function start(){
  proc=cp.spawn(py,['-B','-u','launch.py'],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','inherit']})
  let output=''
  proc.stdout.on('data',s=>output+=s)
  for(let i=0;i<120;i++){
   if(proc.exitCode!==null)throw Error('启动失败或端口冲突')
   if(output.includes('仅本机')&&fs.existsSync(path.join(env.SAIG_DATA,'store.sqlite'))){
    const info=await (await fetch(url+'health')).json()
    assert.equal(info.revision,9);return
   }
   await pause(150)
  }
  throw Error('独立启动超时')
 }
 try{
  if(clean)for(const name of ['accounts.py','base.py','settings.py','storage.py','server.py','speech.py','launch.py','core.js','app.js','region.js','index.html','style.css','cities.json','outline.json','启动.cmd','运行环境.cmd']){
   fs.copyFileSync(path.join(__dirname,name),path.join(root,name))
  }
  await start()
  const wav=path.resolve(__dirname,'tests/audio/10.wav')
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--disable-background-timer-throttling','--disable-renderer-backgrounding',...(voice?['--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture='+wav+'%noloop']:[])]})
  async function page(width=1280,height=720,colorScheme='light'){
   const p=await browser.newPage({viewport:{width,height},colorScheme,deviceScaleFactor:1,locale:'zh-CN'})
   p.setDefaultTimeout(10000)
   p.on('pageerror',e=>errors.push(e.name))
   p.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))errors.push('非本地请求')})
   await p.goto(url);await p.waitForSelector('#signin')
   return p
  }
  await fn({dir,root,data,url,env,wav,browser,page,restart:async({restore=false}={})=>{
   await stop()
   if(restore){
    const copy=path.join(dir,'restored')
    fs.cpSync(data,copy,{recursive:true,errorOnExist:true,force:false})
    env.SAIG_DATA=copy
   }
   await start()
  }})
  assert.deepEqual(errors,[])
 }finally{
  try{if(browser)await browser.close()}finally{await stop()}
  if(path.dirname(dir)===path.resolve(__dirname,'tests')&&path.basename(dir).startsWith('.tmp-'))fs.rmSync(dir,{force:true,recursive:true,maxRetries:5})
 }
}
async function register(p,name,invite){
 const secret=crypto.randomBytes(12).toString('hex')
 await p.click(invite?'[data-mode=join]':'[data-mode=register]')
 await p.fill('#handle',name);await p.fill('#secret',secret);await p.fill('#repeat',secret)
 if(invite)await p.fill('#invite',invite)
 await p.press('#repeat','Enter')
 await p.waitForSelector(invite?'#orders':'#record')
 return secret
}
module.exports={isolated,register,fs,path,cp,assert,pause,py,stamp}
