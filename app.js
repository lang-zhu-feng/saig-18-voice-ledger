const main=$('#main')
let sheet,screen='book',stream,ac,src,node,chunks=[],timer,clock,activeMs=0,heardAt=0,started=0,work=false,receipt=null
let lastHeard='',audioData=null, clipURL='', posting=false, cancelling, revision=null
function clearClip(){
 if(clipURL){
  const player=$('#player')
  if(player){player.pause();player.removeAttribute('src');player.load()}
  URL.revokeObjectURL(clipURL)
 }
 clipURL='';audioData=null
}
function stage(index){
 all('.steps li').forEach((b,i)=>{b.className=i===index?'here':i<index?'past':''})
}
function stopAudio(){
 clearTimeout(timer);clearInterval(clock)
 if(node){node.onaudioprocess=null;node.disconnect()}if(src)src.disconnect()
 node=src=null;chunks=[]
 if($('#meter')){$('#meter').value=0;$('#record').classList.remove('recording');$('#level').textContent='录音已结束'}
 if(stream)stream.getTracks().forEach(t=>t.stop())
 if(ac&&ac.state!=='closed')ac.close()
 stream=null
}
function pcm(){
 const frames=new Float32Array(chunks.reduce((s,a)=>s+a.length,0));let pos=0
 for(let c of chunks){frames.set(c,pos);pos+=c.length}
 const l=frames.length,ab=new ArrayBuffer(44+l*2),v=new DataView(ab)
 const t=(at,s)=>[...s].forEach((ch,i)=>v.setUint8(at+i,ch.charCodeAt(0)))
 const n=(at,z)=>v.setUint32(at,z,true),s=(at,z)=>v.setUint16(at,z,true)
 t(0,'RIFF');n(4,36+l*2);t(8,'WAVEfmt ');n(16,16);s(20,1);s(22,1);n(24,ac.sampleRate);n(28,ac.sampleRate*2);s(32,2);s(34,16);t(36,'data');n(40,l*2)
 frames.forEach((x,i)=>v.setInt16(44+2*i,Math.max(-1,Math.min(1,x))*32767,true));return ab
}
function voiceTip(text){const el=$('#voiceTip');if(el)el.textContent=text}
function signal(){
 const now=performance.now(),seconds=Math.max(0,Math.floor((now-started)/1000))
 $('#elapsed').textContent='00:'+String(seconds).padStart(2,'0')+' / 00:43'
 $('#level').textContent=heardAt&&now-heardAt<650?'检测到声音':seconds>2?'未检测到声音，请检查静音或靠近麦克风':'等待声音'
}
async function transcribe(ab,source){
 if(ab.byteLength>11000000)throw Error('文件过大，请选择 11 MB 以内的短音频')
 if(ab!==audioData){
  clearClip();audioData=ab;clipURL=URL.createObjectURL(new Blob([ab],{type:'audio/wav'}))
  if(!trial){$('#player').src=clipURL;$('#clip').hidden=false;$('#origin').textContent=source}
 }
 stage(1)
 $('#retry').hidden=true
 $('#player').pause()
 const btn=$('#record')
 $('#level').textContent='正在转写'
 voiceTip('本机正在识别。请稍候，完成后核对下方明细。')
 const b=new Uint8Array(ab);
 let raw='';for(let i=0;i<b.length;i+=16384)raw+=String.fromCharCode(...b.subarray(i,i+16384))
 $('#record').textContent='正在本地转写…'
 try{
 const answer=await api('audio',{wav:btoa(raw),trial:trial?.results.length})
 if(trial){scoreTrial(answer);return}
 if(btn!==$('#record'))return
 $('#level').textContent='识别完成'
 lastHeard=answer.phrase;sheet=answer;$('#phrase').value=sheet.phrase;review()
 $('#retry').hidden=!answer.questions.length
 voiceTip('已识别 '+sheet.lines.length+' 笔，尚未入账。'+(sheet.questions.length?'识别不清，请回听、改字后重新解析，或直接补全明细。':'请核对下方金额，再点“确认入账”。'))
 }finally{if(btn.isConnected&&!$('#nextTrial')&&!$('#scoreSave'))btn.textContent='● 开始录音'}
}
async function mic(){
 if(stream){
  const ab=pcm();stopAudio()
  if(!activeMs)throw Error('没有检测到声音，请检查输入设备和音量后重新录音。')
  await transcribe(ab,'本次录音');return
 }
 if(!window.isSecureContext)throw Error('当前页面不是安全环境，请从本机 127.0.0.1 地址重新打开。')
 if(!navigator.mediaDevices?.getUserMedia)throw Error('当前浏览器不支持收音，请改用新版 Edge 或 Chrome。')
 $('#level').textContent='检查语音服务'
 voiceTip('正在连接本机识别服务，随后请求麦克风权限。')
 const voice=await api('voice',{},AbortSignal.timeout(3500))
 if(!voice.ready)throw Error('本机语音组件未安装，请运行“安装依赖与模型.cmd”后重启。')
 const btn=$('#record')
 let expired=false,deadline
 $('#player').pause()
 $('#cancelMic').hidden=false
 try{
  $('#level').textContent='正在请求权限';$('#elapsed').textContent='00:00 / 00:43'
  $('#record').textContent='等待麦克风授权…'
  voiceTip('请在浏览器弹窗选择“允许”，看到录音提示后再说话。')
  ac=new AudioContext()
  const request=navigator.mediaDevices.getUserMedia({audio:{noiseSuppression:true,echoCancellation:true,autoGainControl:true}}).then(input=>{
   if(expired||btn!==$('#record')){input.getTracks().forEach(t=>t.stop());return null}
   return input
  })
  const input=await Promise.race([request,new Promise((_,reject)=>{
   cancelling=()=>{expired=true;reject(Error('已取消授权等待。'))}
  }),new Promise((_,reject)=>{
   deadline=setTimeout(()=>{expired=true;reject(Error('等待麦克风授权超时，请在地址栏允许麦克风，或打开 WAV。'))},18000)
  })])
  clearTimeout(deadline)
  if(!input)return
  $('#cancelMic').hidden=true
  stream=input
  await Promise.race([ac.resume(),new Promise((_,reject)=>{deadline=setTimeout(()=>{expired=true;reject(Error('浏览器音频未启动，请检查输入设备。'))},4000)})])
  clearTimeout(deadline)
  input.getAudioTracks()[0].onended=()=>{if(stream===input)$('#record').click()}
  src=ac.createMediaStreamSource(stream);chunks=[];node=ac.createScriptProcessor(4096,1,1)
  activeMs=heardAt=0;started=performance.now()
  node.onaudioprocess=e=>{
   if(!stream)return
   const frame=new Float32Array(e.inputBuffer.getChannelData(0));chunks.push(frame)
   let power=0
   for(const x of frame)power+=x*x
   const rms=Math.sqrt(power/frame.length)
   $('#meter').value=Math.min(100,Math.round(260*Math.sqrt(rms)))
   if(rms>.001){heardAt=performance.now();activeMs+=frame.length*1000/ac.sampleRate}
  }
  $('#record').classList.add('recording')
  signal();clock=setInterval(signal,180)
  src.connect(node);node.connect(ac.destination);$('#record').textContent='■  结束录音并识别';voiceTip('正在录音。说完请点上方“结束录音并识别”。');timer=setTimeout(()=>$('#record')?.click(),43000)
 }catch(e){
  if(btn!==$('#record'))return
  stopAudio()
  if(expired)throw e
  if(e.name==='NotFoundError')throw Error('找不到麦克风，请检查电脑输入设备，或选择 WAV。')
  if(e.name==='NotReadableError')throw Error('麦克风可能被占用，请关闭其他录音程序。')
  throw Error('麦克风权限未获允许，请在地址栏左侧网站设置中允许麦克风，或打开 WAV。')
 }finally{clearTimeout(deadline);cancelling=null;$('#cancelMic').hidden=true}
}

function blank(){return {side:'销售',qty:'',unit:'',product:'',price:null,total:null}}
function cents(v){return v===''?null:Math.round(Number(v)*100)}
function editedLines(){
 return sheet.lines.map((r,i)=>({
  side:take('side'+i),product:take('product'+i),qty:take('qty'+i),unit:take('unit'+i),
  price:cents(take('price'+i)),total:cents(take('pay'+i))
 }))
}
const amount=r=>Math.round(Math.round(Number(r.qty)*1000)*r.price/1000)
function recalc(show=false){
 const lines=editedLines(),errors={}
 let inc=0,cost=0
 if(!take('dt')||take('dt')>businessDay)errors.dt='请选择今天或更早的营业日。'
 lines.forEach((r,i)=>{
  const expected=amount(r)
  if(!r.product||[...r.product].length>36)errors['product'+i]='品名请填 1–36 个字符。'
  if(!/^\d{1,6}(\.\d{1,3})?$/.test(r.qty)||+r.qty<=0)errors['qty'+i]='填正数，最多六位整数与三位小数。'
  if(!r.unit||[...r.unit].length>8)errors['unit'+i]='单位请填 1–8 个字符。'
  for(const key of ['price','pay']){
   const raw=take(key+i)
   if(key==='price'&&!raw&&!$('#'+key+i).validity.badInput)continue
   if(!/^\d{1,7}(\.\d{1,2})?$/.test(raw)||+raw<=0)errors[key+i]='填 0.01–9999999.99 元，最多两位小数。'
  }
  const conflict=r.price!==null&&!errors['price'+i]&&!errors['qty'+i]&&expected!==r.total
  $('#fix'+i).hidden=!conflict
  $('#fix'+i).textContent='按单价改为 '+yuan(expected)
  $('#keep'+i).hidden=!conflict||!r.total
  if(conflict)errors['pay'+i]='总价不符，请重算或清空单价。'
  if(r.side==='销售')inc+=r.total||0
  else cost+=r.total||0
 })
 const any=Object.keys(errors).length
 $('#preview').innerHTML=any?'<div class="danger">还有 '+any+' 项需修正</div>':'<b>销售 '+yuan(inc)+'</b><span>采购 '+yuan(cost)+'</span><b>差额 '+yuan(inc-cost)+'</b>'
 $('#post').disabled=!!((checkMode&&any)||!lines.length||sheet.questions.length||posting)
 if(show||$('#review').dataset.touched==='1'){
  $('#review').dataset.touched='1'
  all('#review [aria-invalid]').forEach(unmark)
  mark(errors,show)
 }
 return !any
}
function review(){
 stage(2)
 delete $('#review').dataset.touched
 const moneyInput=(key,label,val)=>field(key,label,val==null?'':val/100,'number','step=".01" inputmode="decimal"')
 const allow=!revision
 $('#review').hidden=false
 $('#review').innerHTML='<div class="spread"><div><h2>'+(revision?'更正流水 #'+revision.id:'核对明细 · '+sheet.lines.length+' 笔')+'</h2><small>'+(revision?'确认后原流水保留并退出合计，新流水计入所选日期。':'尚未入账，请逐笔检查品名、方向和金额。')+'</small></div>'+field('dt','营业日',sheet.date,'date','max="'+window.businessDay+'"')+'</div>'+
 (sheet.phrase?'<div class="original"><b>'+($('#player')?.getAttribute('src')&&sheet.phrase===lastHeard?'录音转写':'记账原文')+'</b><span>'+E(sheet.phrase)+'</span></div>':'')+
 (sheet.questions.length?'<div class="warn" role="alert">'+E(sheet.questions.join(' '))+'<div>请改文字后重新解析，或核对下方每一笔，补齐遗漏再确认。</div><button class="ghost tiny" id="resolve">我已逐项核对，采用下方明细</button></div>':'')+
 sheet.lines.map((r,i)=>'<section class="entry"><div class="inputs"><label>方向<select id="side'+i+'"><option>销售</option><option '+(r.side==='采购'?'selected':'')+'>采购</option></select></label>'+
 field('product'+i,'品名',r.product,'text','maxlength="36"')+field('qty'+i,'数量',r.qty,'number','step=".001" inputmode="decimal"')+field('unit'+i,'单位',r.unit,'text','maxlength="8"')+
 moneyInput('price'+i,'单价 / 元（选填）',r.price)+moneyInput('pay'+i,'总价 / 元',r.total)+
 (allow?'<button class="ghost tiny" id="del'+i+'">移除</button>':'')+'</div><div class="row"><button hidden id="fix'+i+'"></button><button hidden class="ghost" id="keep'+i+'">保留总价，清空单价</button></div></section>').join('')+
 '<div class="spread">'+(allow?'<button class="ghost" id="add">＋ 补一笔</button>':'')+'<output id="preview" class="row"></output></div><div class="row"><button id="post">'+(revision?'确认更正':'确认入账 '+sheet.lines.length+' 笔')+'</button><button id="reset" class="ghost">'+(revision?'取消更正':'放弃本次')+'</button></div><div role="alert" id="submitError" class="danger"></div>'
 $('#review').oninput=()=>{if(sheet)recalc()}
 function capture(){sheet.date=take('dt');sheet.lines=editedLines()}
 click('#add',()=>{
  if(sheet.lines.length>=30)throw Error('一次最多记 30 笔。')
  capture();sheet.lines.push(blank());review();$('#product'+(sheet.lines.length-1)).focus()
 })
 click('#resolve',()=>{
  if(!sheet.lines.length)throw Error('请先点“补一笔”填入明细。')
  capture();sheet.questions=[];review();voiceTip('已改为手动核对，请确认营业日、笔数和金额。')
 })
 sheet.lines.forEach((r,i)=>{
  click('#fix'+i,()=>{$('#pay'+i).value=(amount(editedLines()[i])/100).toFixed(2);recalc()})
  click('#keep'+i,()=>{$('#price'+i).value='';recalc()})
  click('#del'+i,()=>{capture();sheet.lines.splice(i,1);review()})
 })
 click('#reset',()=>{if(confirm('确定放弃当前录入吗？'))return visit(revision?'daily':'book',revision?.sale_day,true)})
 click('#post',submitSheet)
 recalc()
 $('#review').scrollIntoView({block:'nearest'})
}
async function submitSheet(){
 if(!recalc(true))return
 const lines=editedLines(),date=take('dt')
 if(!lines.length||sheet.questions.length||posting)return
 const controls=all('#main input,#main button,#main select,#main textarea')
 controls.forEach(el=>el.disabled=true)
 posting=true
 $('#submitError').textContent=''
 try{
  const v=await api('post',{batch:sheet.batch,date,lines,replace:revision?.id})
  receipt=v.ids;sheet=null;revision=null;clearClip()
  main.innerHTML='<p role="status">本批次已入账，请在日报中核对。</p>'
  if(v.repeated)say('该批次已入账，无需重复提交。')
  await visit('daily',date,true)
 }catch(e){
  if(!sheet)throw Error('已入账，日报暂时无法读取，请恢复连接后点击日报。')
  if(e.fields)mark(e.fields)
  $('#submitError').textContent=e.status?e.message:'未收到入账回执。请保留明细，恢复连接后原样重试，系统会按批次去重。'
 }finally{
  posting=false
  if(sheet){controls.forEach(el=>el.disabled=false);recalc();$('#review [aria-invalid]')?.focus()}
 }
}
function hasInput(){return screen==='book'&&($('#phrase')?.value.trim()||stream||sheet||audioData)}
window.addEventListener('beforeunload',e=>{if(hasInput()||trial){e.preventDefault();e.returnValue=''}})
window.addEventListener('pagehide',()=>{if(stream)stopAudio();clearClip()})
function steps(){
 return '<ol class="steps">'+['录音','转写','核对','入账'].map((x,i)=>'<li><b>'+(i+1)+'</b>'+x+'</li>').join('')+'</ol>'
}
function correct(x){
 revision=x;screen='book';navigation()
 sheet={date:x.sale_day,batch:uid(),lines:[x],questions:[]}
 main.innerHTML='<h1>更正一笔账</h1><section class="hero spaced wrap"><small>原记录　'+x.sale_day+'　#'+x.id+'</small><h2>'+x.side+' · '+E(x.product)+'　'+E(x.qty+x.unit)+'　'+yuan(x.total)+'</h2></section><div id="review" class="box spaced stack"></div>'
 review();window.scrollTo(0,0)
}

let trial=null
async function beginTrial(){
 const {prompts}=await api('trial')
 if(screen!=='book'||hasInput()||work||trial)return
 trial={prompts,results:[]}
 $('#trialStart').hidden=true
 $('.nextHint').hidden=true
 $('.heading').innerHTML='<h1>十句试读</h1><button id="leaveTrial" class="ghost">结束试读</button>'
 $('.studio h2').textContent='按右侧或下方提示，逐句朗读'
 $('.studio .row').hidden=true
 $('.transcript').hidden=true
 $('.recordDesk').insertAdjacentHTML('beforeend','<section class="box stack practice" id="trialCard"></section>')
 click('#leaveTrial',()=>visit('book'))
 nextTrial()
}
function nextTrial(){
 clearClip()
 const i=trial.results.length
 $('#trialCard').innerHTML='<div class="spread"><b>第 '+(i+1)+' 句 / 10</b><span class="pill">试读不入账</span></div><h2>'+E(trial.prompts[i])+'</h2><small>请只读虚构内容。按首次返回的日期、方向、品名、数量、单位、单价和总价判定。未返回结果可重试原音。</small><div id="trialResult" role="status"></div>'
 $('#level').textContent='麦克风未开启';$('#elapsed').textContent='00:00 / 00:43'
 $('#record').disabled=false;$('#record').textContent='● 开始录音'
 voiceTip('点开始录音，允许收音后照读这一句，再点结束。')
}
function scoreTrial(result){
 const {results,prompts}=trial
 results.push(result.passed)
 clearClip()
 const passed=results.filter(Boolean).length,done=results.length===prompts.length
 const lines=result.lines.map(x=>E(x.side+' · '+x.product+' '+x.qty+x.unit+' '+(x.price?'单价 '+yuan(x.price)+' ':'')+'总价 '+yuan(x.total))).join('<br>')
 $('#level').textContent='本句已判定';$('#record').textContent='已记录首轮结果'
 $('#trialResult').innerHTML='<div class="stack"><b class="'+(result.passed?'money':'danger')+'">'+(result.passed?'本句符合':'本句未通过')+' · 已通过 '+passed+' / '+results.length+'</b><div class="wrap">听到「'+E(result.phrase||'未听清')+'」<br>'+E(result.date)+'<br>'+lines+'</div><small>'+E(result.questions.join(' '))+'</small>'+
  (done?'<h2>'+(passed>=9?'达到':'未达到')+' 9 / 10 目标</h2><button id="scoreSave">保存本轮成绩</button>':'<button id="nextTrial">下一句 →</button>')+'</div>'
 voiceTip(done?'本轮已结束，可保存成绩后退出。':'首轮结果已记录。继续读下一句。')
 click('#nextTrial',nextTrial)
 click('#scoreSave',()=>blobSave(JSON.stringify({date:businessDay,mode:'浏览器录音试读，音源由现场见证',passed,total:results.length,results},null,2),'试读成绩-'+businessDay+'.json','application/json'))
 $('#trialResult').scrollIntoView({block:'nearest'})
}

async function book(){
 sheet=null
 main.innerHTML=`<div class="spread heading"><h1>收工记账</h1>${steps()}</div>
 <div class="recordDesk"><section class="hero stack studio">
 <div class="spread"><small>营业日　${businessDay}</small><small>● 本机识别</small></div>
 <h2>今天卖了什么，进了什么货？</h2>
 <div class="meterRow"><span id="level">麦克风未开启</span><b id="elapsed">00:00 / 00:43</b></div>
 <progress id="meter" max="100" value="0" aria-label="麦克风输入电平"></progress>
 <button id="record" aria-describedby="voiceTip"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3m-4 0h8"/></svg>开始录音</button>
 <button id="cancelMic" class="ghost" hidden>取消等待</button>
 <div id="voiceTip" role="status">允许使用麦克风，看到电平变化后说话。说完再点一次结束。</div>
 <div class="row"><button id="choose" class="ghost">打开 WAV 录音</button><input id="wav" type="file" accept="audio/wav" hidden>
 <button class="ghost" id="sample">用示例录音试识别</button></div></section>
 <section class="box stack transcript"><div class="spread"><h2>转写内容</h2><small>可改字或直接填写</small></div>
 <div id="clip" hidden><div class="spread"><small id="origin"></small><button id="retry" class="tiny ghost" hidden>重试这段录音</button></div><audio id="player" controls controlslist="nodownload noplaybackrate" aria-label="回听录音"></audio></div>
 <textarea rows="3" id="phrase" maxlength="250" aria-label="转写内容" placeholder="说完后在这里核对，或输入「卖了十碗面，每碗十二元」。"></textarea>
 <div class="row"><button id="parse">按文字重新解析</button><button class="ghost" id="manual">手填明细</button></div>
 <small>每种商品都说“卖了”或“进了”。跨日请分开记。录音只在本机处理，离开记账页即释放。</small></section></div>
 <div id="review" class="box spaced stack" hidden></div>
 <div class="nextHint"><span>核对后由你确认入账，随时可在日报更正。</span><div class="row"><button id="trialStart" class="tiny ghost">十句试读 · 不入账</button><button id="checkDay" class="tiny ghost">查看今日流水 →</button></div></div>`
 stage(0)
 if(!checkMode){$('#trialStart').remove();$('#sample').remove()}
 click('#trialStart',async()=>{
  if(hasInput()||work)throw Error('请先完成或放弃本次录入。')
  await beginTrial()
 })
 click('#checkDay',()=>visit('daily'))
 click('#cancelMic',()=>cancelling?.())
 click('#manual',()=>{
  if(sheet?.lines.length){$('#review').scrollIntoView();return}
  sheet={date:sheet?.date||businessDay,batch:uid(),questions:[],lines:[blank()]}
  review();$('#product0').focus()
 })
 click('#retry',()=>attempt(()=>transcribe(audioData)))
 async function attempt(fn){
  const btn=$('#record')
  if(work||posting)return
  if(trial&&$('#trialRetry'))$('#trialResult').replaceChildren()
  if(!stream&&($('#phrase').value.trim()||sheet)&&!confirm('识别成功会替换当前文字和明细，继续吗？'))return
  work=true
  const controls=all('#review button,#review input,#review select,#phrase,#parse,#choose,#sample,#manual,#retry')
  controls.forEach(el=>el.disabled=true);btn.disabled=true
  try{await fn()}catch(e){
   if(btn.isConnected){
    $('#level').textContent='未完成';stage(audioData?1:sheet?2:0);$('#retry').hidden=!audioData
    if(!trial&&audioData&&sheet)$('#origin').textContent='新录音未识别，原明细已保留'
    if(trial&&audioData){$('#trialResult').innerHTML='<button id="trialRetry">重试这段录音</button>';click('#trialRetry',()=>attempt(()=>transcribe(audioData)))}
    voiceTip((e.name==='TimeoutError'?'转写超时，可重试本段。':e.message==='Failed to fetch'?'连接中断，请确认本机服务已启动。':e.message)+(trial?' 请重试。':' 请重试，或在下方手动录入。'))
    btn.textContent='● 重新录音';if(!trial)$('#voiceTip').scrollIntoView({block:'nearest'})
   }
  }finally{
   work=false
   if(btn.isConnected){
    btn.disabled=!!($('#nextTrial')||$('#scoreSave'))
    if(!stream){all('#review input,#review select,#review button,#phrase,#parse,#choose,#sample,#manual,#retry').forEach(el=>el.disabled=false);if(sheet)recalc()}
   }
  }
 }
 click('#sample',()=>attempt(async()=>{
  const {wav}=await api('sample')
  await transcribe(Uint8Array.from(atob(wav),v=>v.charCodeAt(0)).buffer,'练习 · Windows 合成音')
 }))
 $('#record').onclick=()=>attempt(mic);click('#choose',()=>$('#wav').click())
 $('#wav').onchange=async e=>{if(e.target.files[0]){await attempt(async()=>transcribe(await e.target.files[0].arrayBuffer(),'本地 WAV'));e.target.value=''}}
 click('#parse',async()=>{
  const p=take('phrase')
  if(!p)return mark({phrase:'请先录音或填写文字。'})
  const field=$('#phrase')
  let result;try{result=await api('parse',{phrase:p})}catch(e){mark({phrase:e.message});return}
  if(field!==$('#phrase')||field.disabled||posting||p!==take('phrase'))return
  sheet=result;review();voiceTip('已提取 '+sheet.lines.length+' 笔，请查看下方核对结果。')
 })
 $('#phrase').oninput=()=>{sheet=null;stage(1);voiceTip('文字已修改，点击下方“按文字重新解析”。');$('#review').innerHTML='<small>文字已修改，请重新解析。</small>'}
}

let reportSeq=0
async function report(week,date){
 const seq=++reportSeq
 const r=await api('report',{week,date})
 if(seq!==reportSeq||screen!==(week?'weekly':'daily'))return
 window.businessDay=r.today
 main.innerHTML='<div class="spread"><div><h1>'+(week?'经营周报':'单日流水')+'</h1><p>'+(week?r.start+' 至 '+r.end:r.start)+' · 北京时间</p></div>'+field('day','查看日期',date||r.today,'date')+'</div><div class="tri spaced">'+[['销售收入',r.inc],['采购支出',r.cost],['收支差额',r.net]].map(([t,m],i)=>'<div class="'+(i===2?'hero':'box')+'"><small>'+t+'</small><div class="metric">'+yuan(m)+'</div></div>').join('')+'</div><section class="box spaced"><h2>分品销量</h2><div class="row spaced">'+(Object.entries(r.stats).map(([k,x])=>'<span class="pill">'+E(k)+' '+x+'</span>').join('')||'暂无销售')+'</div></section><section class="box spaced"><h2>流水明细</h2><small>结余未扣除其他成本，不能作为利润。已撤销流水不计入合计。</small>'+(r.entries.length?'':'<p class="light">这个时段还没有流水。可切换日期，或打开语音记账。</p>')+table(['日期 / 编号','类别','品名','数量','金额','来源','操作'],r.entries.map(x=>[
  x.sale_day+' · #'+x.id,'<span class="'+(x.side==='销售'?'pill':'flag')+'">'+x.side+'</span>',E(x.product),E(x.qty+x.unit),'<b>'+yuan(x.total)+'</b>',
  x.replaces?'更正自 #'+x.replaces:x.demo?'30 天模拟':'手动确认',
  x.corrected?'已更正为 #'+x.corrected:x.voided?'已撤销':'<div class="row"><button class="ghost" id="c'+x.id+'">更正</button><button class="ghost" id="v'+x.id+'">撤销</button></div>'
 ]))+'</section>'
 main.querySelector('table').className='ledger'
 const ids=receipt&&r.entries.filter(e=>receipt.includes(e.id)&&!e.voided)
 if(!week&&ids?.length){
  main.insertAdjacentHTML('afterbegin',steps()+'<div class="light row receipt" role="status"><b>已入账 '+ids.length+' 笔</b>'+ids.map(e=>'<span>'+E(e.side)+' '+E(e.product)+' '+yuan(e.total)+'</span>').join('')+'<button id="nextEntry">再记一笔</button></div>')
  stage(3);receipt=null
  click('#nextEntry',()=>visit('book'))
 }
 if(week){
  const days=Array.from({length:7},(_,i)=>{
   const date=new Date(Date.parse(r.start)+86400000*i).toISOString().slice(0,10)
   const entries=r.entries.filter(x=>x.sale_day===date&&!x.voided)
   const total=type=>entries.reduce((s,e)=>s+(e.side===type?e.total:0),0)
   return {date,inc:total('销售'),cost:total('采购'),valid:entries.length}
  })
  const max=Math.max(1,...days.map(x=>x.inc))
  main.querySelector('.tri').insertAdjacentHTML('afterend','<div class="box spaced"><h2>每天销售额 · 点日期查日报</h2><div class="weekBars">'+days.map(d=>'<button class="ghost" data-day="'+d.date+'"><span>'+d.date.slice(5)+'</span><progress value="'+d.inc+'" max="'+max+'"></progress><b>'+(d.valid?yuan(d.inc):'无流水')+'</b></button>').join('')+'</div></div>')
  all('[data-day]').forEach(b=>b.onclick=()=>visit('daily',b.dataset.day))
 }
 $('#day').onchange=()=>visit(week?'weekly':'daily',take('day'))
 for(const x of r.entries)click('#c'+x.id,()=>correct(x))
 for(const x of r.entries)click('#v'+x.id,async()=>{if(confirm('确认撤销 '+x.sale_day+' 的 '+x.product+' '+yuan(x.total)+'？原记录将保留。')){await api('void',{id:x.id});await report(week,date)}})
}

async function prep(){
 main.innerHTML='<p>正在读取店铺设置…</p>'
 let info
 try{info=await api('region')}catch(e){if(screen==='prep'){main.innerHTML='<p>'+E(e.message)+'</p><button id="reloadRegion">重试</button>';click('#reloadRegion',prep)}return}
 if(screen!=='prep')return
 let region=info.city
 main.innerHTML='<div class="spread heading"><h1>明日备料</h1><button class="ghost" id="reloadWeather">刷新预报</button></div>'+
 '<section id="regionBox" class="box stack"></section><section class="box spaced stack"><div><b id="weather">选择城市获取次日预报，也可直接手填降水概率。</b><p>Open-Meteo · 仅查询城市中心，预报缓存 10 分钟。库存按盘点填写。</p></div>'+
 '<div class="bar">'+field('prob','降水概率 %','','number','min="0" max="100"')+['鲜面库存 kg','肉酱库存 kg','青菜库存 kg'].map((s,i)=>field('st'+i,s,checkMode&&i===0?1.2:0,'number','step=".001" min="0"')).join('')+
 '<div id="fallback" hidden>'+field('bowls','无历史时预估碗数','','number','min="1"')+'</div><button id="calc">重新计算</button></div></section>'+
 '<div id="out" class="box spaced" aria-live="polite">可先手填降水概率再计算。</div><div class="box spaced"><h2>备料交接</h2><div id="orders"></div></div>'
 const host=$('#out')
 $('#fallback').hidden=info.hasHistory
 let seq=0,query=0,last=null
 async function calc(automatic=false){
  const serial=++seq
  host.replaceChildren()
  const input={city:region,prob:take('prob')?+take('prob'):null,stocks:[0,1,2].map(i=>take('st'+i)),bowls:take('bowls')?+take('bowls'):null}
  if(automatic===true&&!$('#fallback').hidden&&!input.bowls){host.textContent='还没有同星期的面食销量，请填预计碗数后计算。';return}
  host.textContent='正在按本人账本计算…'
  try{
   const r=await api('prep',input)
   if(host!==$('#out')||serial!==seq)return
   const items=r.detail.map(x=>[x.product,x.need])
   const compare=(x,i)=>{
    if(!last||r.target!==last.target)return ''
    const delta=Math.round((x.need-last.detail[i].need)*1000)
    return '<small>较上次 '+(delta>0?'+':'')+delta+' 克</small>'
   }
   host.innerHTML='<div class="spread"><h2>'+r.target+' · 需补备</h2><span class="pill">'+(r.history.length?'同星期均值':'手填预估')+' '+r.avg+' 碗 × '+r.factor+' ≈ '+Number(r.adjusted).toFixed(2)+' 碗</span></div>'+
    '<div class="supplies">'+r.detail.map((x,i)=>'<div class="light"><b>'+x.product+'</b><h2>'+x.need+' kg</h2>'+compare(x,i)+'</div>').join('')+'</div>'+
    '<div><b>降水概率 '+input.prob+'%'+(input.prob>=60?'，预计销量下调 10%':'，销量不调整')+'</b>。以 60% 为界，配方和天气系数为估算值，需按经营情况复核。</div>'+
    (last?'<p>上次计算　降水 '+last.prob+'% · 基线 '+last.avg+' 碗 · 三项库存 '+last.detail.map(x=>E(x.stock)).join(' / ')+' kg</p>':'')+
    table(['原料','每碗','天气影响','预计用量','减去库存','需补备'],r.detail.map(x=>[x.product,x.g+' g',x.weather_g+' g',x.gross+' kg',E(x.stock)+' kg','<b class="money">'+x.need+' kg</b>']))+
    '<small>天气影响已计入预计用量。按未取整的预测碗数乘配方，扣除库存后按克四舍五入，最低为零。</small>'+
    '<div class="history">'+(r.history.length?'近四周同星期，仅计有面食销量的日期（品名含“面”、单位为碗）<br>'+r.history.map(a=>'<span>'+a[0]+'　'+a[1]+' 碗</span>').join(''):'没有同星期面食销售记录，使用手填碗数。')+'</div>'+
    (items.some(x=>+x[1]>0)?'<div class="row"><button id="sendPlan">交给本店备料员</button><small>仅发送本机清单，包含日期、品名与补备量。</small></div>':'<b>库存充足，无需发单。</b>')
   last={...r,prob:input.prob}
   click('#sendPlan',async()=>{
    if(!(await api('team')).members.length){
    if(!$('#needMember'))host.insertAdjacentHTML('beforeend','<div class="warn spaced" id="needMember">还没有授权备料员。请在“店员”生成邀请码，待成员加入后再发单。也可以自己按上方清单备料。</div>')
    $('#needMember').scrollIntoView({block:'nearest'})
    return
   }
   $('#needMember')?.remove()
   if(!confirm('确认交给本店备料员？\n'+r.target+'\n'+items.map(x=>x.join(' ')+' kg').join('\n')+'\n接单后无法撤回。'))return
    const result=await api('dispatch',{...input,target:r.target,items})
    say(result.repeated?'已存在相同清单，请看交接状态。':'已发到本店备料员，等待接单。')
    await pollTasks()
    $('#orders')?.scrollIntoView({block:'nearest'})
   })
  }catch(e){
   if(host!==$('#out')||serial!==seq)return
   if(e.fields?.bowls)$('#fallback').hidden=false
   if(e.fields)mark(e.fields)
   host.textContent=e.status?e.message:'计算未完成，请检查本机连接后重新计算。'
  }
 }
 click('#calc',calc)
 function dirty(){seq++;host.textContent='条件已变更，请点“重新计算”查看建议。'}
 for(const el of all('.bar input'))el.oninput=dirty
 $('#prob').oninput=()=>{query++;dirty();$('#weather').textContent='手动输入的次日降水概率 · 未使用在线预报'}
 async function weather(){
  if(!region){$('#weather').textContent='请先选择区域并确认，或手填降水概率。';return}
  const q=++query
  dirty()
  $('#weather').textContent='正在获取次日公开预报…'
  $('#prob').value='';unmark($('#prob'))
  try{
   const w=await api('forecast',{city:region})
   if(host!==$('#out')||q!==query||w.city!==region)return
   $('#weather').textContent=w.target+' · '+w.area+'预报　最高温 '+w.temp+' ℃　降水概率 '+w.prob+'%　获取于 '+w.at.slice(5,10)+' '+w.at.slice(11,19)
   $('#prob').value=w.prob;await calc(true)
  }catch(e){
   if(host=== $('#out')&&q===query){
    $('#weather').textContent='在线预报不可用，请手填 0–100 的整数降水概率。'
    host.textContent='没有使用在线预报。填写概率后重新计算，或点击刷新预报重试。'
   }
  }
 }
 click('#reloadWeather',weather)
 if(!checkMode){
  regionPicker($('#regionBox'),region,city=>{region=city;return weather()}).catch(()=>{
   if(host===$('#out'))$('#regionBox').textContent='地图未加载，请检查本机服务后重新打开本页，仍可手填天气。'
  })
 }else $('#regionBox').hidden=true
 if(region)weather()
 pollTasks()
}
let kitchenUser=false,lastTasks='',pollSeq=0
function kitchenHome(){
 screen='kitchen'
 main.innerHTML='<div class="heading spread"><h1>备料清单</h1><button class="ghost" id="refresh">刷新</button></div><section class="box"><p>按清单补备，单位为千克。核对日期后接单，全部备好后回报店主。</p><div id="orders"></div></section>'
 click('#refresh',pollTasks)
}
async function pollTasks(){
 const seq=++pollSeq
 try{
  const {tasks,today}=await api('tasks',{},AbortSignal.timeout(2600))
  if(seq!==pollSeq)return
  if(today!==window.businessDay&&screen==='prep'&&$('#out'))$('#out').textContent='营业日已变，请刷新预报并重新计算。'
  window.businessDay=today
  const state=t=>t.finished?'已备齐':t.target<today?'已过期':t.accepted?'备料中':'待接单'
  const latest=tasks[0],hash=JSON.stringify(tasks)
  const notice=$('#notice')
  if(latest){
   notice.hidden=false;notice.textContent=latest.target.slice(5)+' '+state(latest)
   if(lastTasks&&lastTasks!==hash)say('备料清单更新 · '+state(latest))
  }else notice.hidden=true
  lastTasks=hash
  const host=$('#orders')
  if(!host||host.dataset.state===hash+today)return
  host.dataset.state=hash+today
  host.innerHTML=tasks.map((t,i)=>{
   const action=kitchenUser?!t.finished&&t.target>=today?(t.accepted?'确认备齐':'接单'):'':!t.accepted?'撤回清单':''
   const stamp=(name,k)=>t[k]?'　'+name+' '+t[k].slice(5,10)+' '+t[k].slice(11,16):''
   return '<article class="ticket"><div class="spread"><h3>'+t.target+'　<span class="pill">'+state(t)+'</span></h3>'+(action?'<button id="act'+i+'">'+action+'</button>':'')+'</div>'+
   '<div class="row">'+t.items.map(([name,kg])=>'<b>'+E(name)+' '+E(kg)+' kg</b>').join('')+'</div><small>'+stamp('发单','sent')+stamp('接单','accepted')+stamp('备齐','finished')+'</small></article>'
  }).join('')||'<p class="light">暂无备料清单。店主发单后自动显示。</p>'
  tasks.forEach((t,i)=>click('#act'+i,async()=>{
   if(!kitchenUser&&!confirm('确定撤回这份未接单的清单吗？'))return
   if(kitchenUser&&t.accepted&&!confirm('确认已按这份清单全部备齐？'))return
   await api(kitchenUser?'advance':'withdraw',{ticket:t.ticket,step:t.accepted?'done':'accept'})
   await pollTasks()
  }))
 }catch(e){
  if(seq!==pollSeq)return
  if(e.status===403&&(kitchenUser||(!work&&!posting&&!hasInput()&&!trial))){sessionStorage.removeItem(sKey);location.reload();return}
  const notice=$('#notice')
  notice.hidden=false;notice.textContent=e.status===403?'请重新登录':'交接连接中断'
  if($('#orders')){delete $('#orders').dataset.state;$('#orders').textContent='无法更新清单，请检查会话和连接。恢复后自动刷新。'}
 }
}
async function visit(v,date,force=false){
 if(!force&&work)return say('正在处理录入，请稍候。')
 if(!force&&posting)return say('正在确认入账，请稍候。')
 if(!force&&trial&&!confirm('结束试读？未保存的成绩会清空。'))return
 if(!force&&!trial&&hasInput()&&!confirm('切换页面将放弃尚未入账的录入，确定切换吗？'))return
 sheet=null;revision=null;trial=null;reportSeq++;clearClip()
 if(stream)stopAudio()
 window.scrollTo(0,0)
 screen=v;navigation()
 if(v==='book')return book()
 if(v==='team')return teamPage()
 if(v==='prep')return prep()
 main.innerHTML='<p>正在读取流水…</p>'
 try{await report(v==='weekly',date)}catch(e){if(screen===v){main.innerHTML='<p>日报或周报暂时无法读取。</p><button id="again">重试</button>';click('#again',()=>visit(v,date));throw e}}
}
function navigation(){tabs({book:'语音记账',daily:'日报',weekly:'周报',prep:'明日备料',team:'店员'},screen,visit)}
boot(async()=>{
 if(profile.revision!==9){main.innerHTML='<p>检测到旧版服务。请先关闭第 18 题原启动窗口，重新双击“启动.cmd”后刷新。</p>';return}
 if(who==='guest')return login()
 $('#status').textContent=(who==='cook'?'备料员 · ':'店主 · ')+profile.name
 kitchenUser=who.startsWith('cook')
 if(kitchenUser)kitchenHome()
 else await visit('book')
 click('#notice',()=>{
  if($('#notice').textContent==='请重新登录'){
   if(!confirm('会话已过期。重新登录会清空未提交的录入，请先保留需要的文字。确定继续？'))return
   sessionStorage.removeItem(sKey);screen='out';trial=null;location.reload();return
  }
  if(screen==='prep')return $('#orders')?.scrollIntoView({block:'nearest'})
  return kitchenUser?pollTasks():visit('prep')
 })
 pollTasks()
 setInterval(pollTasks,3000)
}).catch(e=>{login();$('#loginError').textContent=e.message})
