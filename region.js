// Local city picker. Device coordinates never leave the geolocation callback.
async function regionPicker(root,saved,onSave){
 const [cities,geo]=await Promise.all(['cities','outline'].map(async k=>(await fetch('/'+k+'.json')).json()))
 if(!root.isConnected)return
 const entries=Object.entries(cities)
 let choice=saved,zoom=1,center=[104,34],request=0
 const cityName=k=>cities[k]?cities[k][0]:'尚未选择城市'
 root.innerHTML='<div class="spread"><h2 id="areaName">当前城市 · '+E(cityName(saved))+'</h2><button id="editArea" class="ghost tiny">更改区域</button></div>'+
 '<section id="picker" class="stack" '+(saved?'hidden':'')+'><div class="bar"><label>省级地区<select id="province"></select></label><label>预报城市<select id="city"></select></label><button class="ghost" id="locate">定位附近城市</button></div>'+
 '<div class="atlas"><canvas id="map" tabindex="0" aria-label="城市地图，方向键移动，回车选择中心附近城市，也可使用上方列表"></canvas><div class="row zoom"><button class="ghost tiny" id="zin" aria-label="放大">＋</button><button class="ghost tiny" id="zout" aria-label="缩小">−</button><button class="ghost tiny" id="resetMap">全国</button></div></div>'+
 '<small>地图数据 © 阿里云 DataV 地理小工具。点地图匹配最近的城市中心，可拖动、缩放或从列表纠正。定位只在浏览器内计算，不保存或上传设备坐标。</small>'+
 '<div class="spread"><div id="areaHint" role="status"></div><button id="saveArea">确认区域并获取预报</button></div></section>'
 const canvas=$('#map'),hint=$('#areaHint'),province=$('#province'),city=$('#city')
 const ctx=canvas.getContext('2d')
 const option=(key,label)=>'<option value="'+E(key)+'">'+E(label)+'</option>'
 province.innerHTML=option('','请选择')+[...new Set(entries.map(([,v])=>v[3]))].map(v=>option(v,v)).join('')
 function list(){
  city.innerHTML=option('','请选择')+entries.filter(([,v])=>!province.value||v[3]===province.value).map(([k,v])=>option(k,v[0])).join('')
 }
 function nearest(x,y){
  let id='',best=Infinity
  for(const [k,[,lon,lat]] of entries){
   const d=Math.hypot((x-lon)*Math.cos(y*Math.PI/180),y-lat)
   if(d<best){best=d;id=k}
  }
  return best>2.5?'':id
 }
 function select(k){
  request++;choice=k
  if(k){const [,x,y,p]=cities[k];province.value=p;center=[x,y];zoom=6}
  list();city.value=k
  unmark(city)
  hint.textContent=k?'待确认 · '+cityName(k)+'。只用城市中心查询次日天气。':'选择店铺所在城市，或直接手填降水概率。'
  draw()
 }
 let width,height,f
 function draw(){
  width=canvas.clientWidth;height=canvas.clientHeight
  if(!width||!height)return
  const dpr=Math.min(window.devicePixelRatio||1,2)
  canvas.width=width*dpr;canvas.height=height*dpr;ctx.scale(dpr,dpr)
  f=Math.min(width/68,height/48)*zoom
  const xy=([x,y])=>[width/2+(x-center[0])*f,height/2+(center[1]-y)*f*1.15]
  const style=getComputedStyle(canvas.parentElement),color=k=>style.getPropertyValue('--'+k).trim()
  ctx.lineWidth=1;ctx.strokeStyle=color('edge')
  for(const {geometry,properties} of geo.features){
   ctx.fillStyle=color(properties.name===province.value?'selected':'land')
   for(const polygon of geometry.type==='Polygon'?[geometry.coordinates]:geometry.coordinates){
    ctx.beginPath()
    for(const ring of polygon){
     ring.forEach((v,i)=>{const p=xy(v);if(i)ctx.lineTo(...p);else ctx.moveTo(...p)})
     ctx.closePath()
    }
    ctx.fill('evenodd');ctx.stroke()
   }
  }
  const occupied=[]
  for(const [k,[name,x,y]] of [...entries].sort(([a],[b])=>Number(b===choice)-Number(a===choice))){
   const [px,py]=xy([x,y]),selected=k===choice
   if(px<0||py<0||px>width||py>height)continue
   if(!selected&&occupied.some(([xx,yy,len])=>Math.abs(px-xx)<Math.max(55,(len+name.length)*6.5+12)&&Math.abs(py-yy)<30))continue
   occupied.push([px,py,name.length])
   ctx.fillStyle=color(selected?'pin':'maptext')
   ctx.beginPath();ctx.arc(px,py,selected?6:2.5,0,Math.PI*2);ctx.fill()
   ctx.font=(selected?'bold 16':'12')+'px Microsoft YaHei'
   ctx.textAlign='center';ctx.lineWidth=3;ctx.strokeStyle=color('halo')
   ctx.strokeText(name,px,py-10);ctx.fillText(name,px,py-10)
  }
 }
 const scheme=matchMedia('screen and (prefers-color-scheme:dark)')
 const resize=new ResizeObserver(()=>{
  if(root.isConnected)draw()
  else {resize.disconnect();scheme.removeEventListener('change',draw)}
 })
 scheme.addEventListener('change',draw)
 canvas.onkeydown=e=>{
  const dir={ArrowUp:[0,1],ArrowDown:[0,-1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key]
  if(dir){e.preventDefault();center=center.map((v,i)=>v+dir[i]*24/f);draw()}
  if(e.key==='Enter'||e.key===' '){
   e.preventDefault()
   const k=nearest(...center)
   if(k)select(k)
   else hint.textContent='此处没有邻近的预报城市，请在列表中选择。'
  }
 }
 resize.observe(canvas)
 province.onchange=()=>{
  request++;choice='';list();unmark(city)
  const v=entries.find(([,v])=>v[3]===province.value)?.[1]
  if(v){center=v.slice(1,3);zoom=3}
  hint.textContent='请选择预报城市。';draw()
 }
 city.onchange=()=>select(city.value)
 function reflectPicker(){
  const expanded=!$('#picker').hidden
  $('#editArea').textContent=expanded?'收起地图':'更改区域'
  $('#editArea').setAttribute('aria-expanded',String(expanded))
 }
 reflectPicker()
 click('#editArea',()=>{$('#picker').hidden=!$('#picker').hidden;reflectPicker();draw()})
 click('#zin',()=>{zoom=Math.min(zoom*1.7,32);draw()})
 click('#zout',()=>{zoom=Math.max(zoom/1.7,1);draw()})
 click('#resetMap',()=>{zoom=1;center=[104,34];draw()})
 let start
 canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);start=[e.clientX,e.clientY,...center]}
 canvas.onpointermove=e=>{
  if(!start)return
  center=[start[2]-(e.clientX-start[0])/f,start[3]+(e.clientY-start[1])/f/1.15]
  draw()
 }
 canvas.onpointercancel=()=>start=null
 canvas.onpointerup=e=>{
  if(!start)return
  const tap=Math.hypot(e.clientX-start[0],e.clientY-start[1])<6
  start=null
  if(!tap)return
  const k=nearest(center[0]+(e.offsetX-width/2)/f,center[1]-(e.offsetY-height/2)/f/1.15)
  if(k)select(k)
  else hint.textContent='此处没有邻近的预报城市，请在列表中选择。'
 }
 click('#locate',()=>{
  if(!window.isSecureContext){hint.textContent='当前页面不安全，请从本机地址打开，或手选城市。';return}
  if(!navigator.geolocation||!navigator.onLine){hint.textContent='当前离线或浏览器不支持定位，请手选城市。';return}
  const id=++request
  hint.textContent='等待浏览器定位许可，也可以直接手选。'
  navigator.geolocation.getCurrentPosition(({coords})=>{
   if(id!==request||!root.isConnected)return
   const k=nearest(coords.longitude,coords.latitude)
   if(k)select(k)
   else hint.textContent='未匹配到附近城市，请手选店铺区域。'
  },e=>{
   if(id===request)hint.textContent=(e.code===1?'定位权限被拒，请在网站设置中允许定位':e.code===3?'定位超时，请重试':'无法定位，请检查网络与设备定位服务')+'，或手选城市。'
  },{enableHighAccuracy:false,timeout:9000,maximumAge:0})
 })
 click('#saveArea',async()=>{
  if(!choice)return mark({city:'请先点地图或从列表选择城市。'})
  const id=choice
  request++
  try{
   await api('setRegion',{city:id})
   if(!root.isConnected)return
   select(id);$('#picker').hidden=true;reflectPicker();$('#areaName').textContent='当前城市 · '+cityName(id)
   await onSave(id)
  }catch(e){hint.textContent='保存未完成。请检查本机服务后重试。'}
 })
 select(saved)
}
