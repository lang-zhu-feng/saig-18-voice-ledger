from base import *
import random,base64,urllib.request
from datetime import date
from decimal import Decimal as D,ROUND_HALF_UP,InvalidOperation
from speech import hear, available
from accounts import CHECK, init_accounts, team, check_fields
ROLES={'owner':'店主甲','second':'店主乙','cook_a':'甲店备料员','cook_b':'乙店备料员'}
READ=('report','parse','audio','forecast','prep','sample','tasks','trial','team','voice','region')
def init(db):
    db.executescript("""
    create table if not exists ledger(id integer primary key,owner text,batch text,seq int,sale_day text,side text,product text,qty text,unit text,price int,total int,posted text,voided text,unique(owner,batch,seq));
    create index if not exists ix on ledger(owner,sale_day);
    create table if not exists corrections(
        original integer primary key references ledger(id),
        replacement integer unique not null references ledger(id));
    create table if not exists kitchen(
        owner text not null, target text not null, ticket text unique not null,
        items text not null, sent text not null, accepted text, finished text,
        primary key(owner,target));
    """)
    init_accounts(db)
    db.execute('create table if not exists regions(shop text primary key,city text not null)')
    if CHECK and not one(db,'select id from ledger where owner=?','owner'):
        rng=random.Random(1218)
        for i in range(1,31):
            dt=(now().date()-timedelta(days=i)).isoformat()
            for j,(side,food,qty,unit,cents) in enumerate([('销售','面',rng.randint(32,68),'碗',1200),('销售','卤蛋',rng.randint(15,40),'个',200),('采购','肉',rng.randint(6,15),'斤',1600)]):
                db.execute('insert into ledger values(null,?,?,?,?,?,?,?,?,?,?,?,null)',('owner','seed'+dt,j,dt,side,food,str(qty),unit,cents,qty*cents,dt+'T18:00:00+08:00'))
CN='零一二三四五六七八九'
NUM=r'[零〇一二两三四五六七八九十百千万点0-9.]+'
UNIT='公斤|千克|斤|克|碗|袋|杯|瓶|份|个|箱|盒|包|盘|桶|根|笼|块|条|升|打|筐'
verb=r'卖出了?|卖掉了?|卖了?|售出了?|销售了?|进货了?|进了?|购入了?|采购了?|买了?'
def dec(s):
    s=str(s).replace('〇','零').replace('两','二').replace('点','.')
    if re.fullmatch(r'\d+(?:\.\d+)?',s):return D(s)
    n=acc=whole=0
    def digit(c):return CN.index(c) if c in CN else int(c)
    p,_,frac=s.partition('.')
    for c in p:
        if c in '十百千':acc+=(n or 1)*10**('十百千'.index(c)+1);n=0
        elif c=='万':whole+=(acc+n)*10000;acc=n=0
        else:n=n*10+digit(c)
    return D(str(whole+acc+n)+'.'+''.join(str(digit(i)) for i in frac))
def half(x):return int(x.quantize(D('1'),rounding=ROUND_HALF_UP))
def money(s):
    m=re.match('('+NUM+r')(?:元|块)?(?:钱)?(?:([零一二两三四五六七八九0-9]{1,2})毛?)?',s)
    if not m:return None
    sub=m[2] or ''
    return half(dec(m[1])*100+(dec(sub)*(10 if len(sub)==1 else 1) if sub else 0))
def fmt(x):return format(x.normalize(),'f')
def parse(s):
    original=s
    s=re.sub(r'[\s，,。；、！]','',s)
    s=s.replace('昨天','').replace('今天','').replace('早上','').replace('晚上','')
    s=re.sub(r'('+NUM+r')('+UNIT+r')(?:不对|改成|改为|说错了)(?:是)?('+NUM+r')\2',r'\3\2',s)
    s=re.sub('('+NUM+')(公斤|千克|斤)半',r'\1点五\2',s)
    s=re.sub('半(公斤|千克|斤)',r'零点五\1',s)
    digit='[零一二两三四五六七八九0-9]'
    s=re.sub('([元块])('+digit+')[毛角]('+digit+')分',r'\g<1>\g<2>\g<3>',s)
    s=re.sub('([元块])('+digit+')分',r'\g<1>零\g<2>',s)
    s=s.replace('角','毛').replace('每碗卖','每碗').replace('每斤卖','每斤')
    out=[];asks=[]
    if ('昨天' in original and '今天' in original) or any(word in original for word in ('明天','前天','上周')):asks.append('请按同一营业日分别记账，并手动核实日期。')
    parts=list(re.finditer(verb,s))
    if parts and re.search('不|没|取消|退|作废|别|上月|[日号]',s[:parts[0].start()]):asks.append('请核实日期及是否实际成交，退款不能直接按销售记账。')
    if parts and re.search('('+NUM+')('+UNIT+')|[元块毛角分]',s[:parts[0].start()]):
        asks.append('开头有未识别的数量或金额，可能漏记一笔。请回听并补上“卖了”或“进了”。')
    if not parts:asks.append('请说明是卖出还是采购。')
    for i,v in enumerate(parts):
        item=s[v.end():parts[i+1].start() if i+1<len(parts) else len(s)].rstrip('又还再并且')
        side='销售' if v[0][0] in '卖售销' else '采购'
        # A trailing rate like 十二元一碗 applies to each bowl, not the whole order.
        suffix=re.search('('+NUM+r'[元块](?:钱)?(?:[零一二两三四五六七八九0-9]毛?)?)一('+UNIT+r')$',item)
        if suffix and re.search('('+NUM+')('+UNIT+')',item[:suffix.start()]):
            item=item[:suffix.start()]+'每'+suffix[2]+suffix[1]
        unit_price=re.search(r'(?:每(?:一)?(?:'+UNIT+r')|单价|一(?:'+UNIT+r'))(?:是|为|卖)?('+NUM+r'(?:[元块](?:钱)?[零一二两三四五六七八九0-9]{0,2})?)',item)
        total=re.search(r'(?:总共|一共|合计|总价|共计|花了|收了|收入|共|总计)(?:是)?('+NUM+r'(?:[元块](?:钱)?[零一二两三四五六七八九0-9]{0,2})?)',item)
        prefix=item[:min([len(item)]+[m.start() for m in (unit_price,total) if m])]
        qu=re.search('('+NUM+')('+UNIT+')',prefix)
        if not qu:
            asks.append(f'第 {i+1} 笔缺数量或单位，请按“十碗面”格式补充。');continue
        left=prefix[:qu.start()];right=prefix[qu.end():]
        final=re.search('('+NUM+r')(?:元|块)(?:钱)?(?:[零一二两三四五六七八九0-9]毛?)?$',right)
        if final:right=right[:final.start()]
        product=(left+right).strip('的了')
        tail=item[max([len(prefix)]+[m.end() for m in (unit_price,total) if m]):].strip('钱毛整')
        marks=sorted(m.span() for m in (unit_price,total) if m)
        if len(marks)==2 and item[marks[0][1]:marks[1][0]].strip('钱毛整'):
            asks.append(f'第 {i+1} 笔有未确认的数量或价格，请拆开核对。');continue
        rate_unit=unit_price and re.match('(?:每一?|一)('+UNIT+')',unit_price[0])
        if rate_unit and rate_unit[1]!=qu[2]:
            asks.append(f'第 {i+1} 笔单价单位与数量不一致，请核实。');continue
        if tail or re.search('('+NUM+')('+UNIT+')',product) or re.search('(?:还有|另外|以及|加上|和|、)',product):
            asks.append(f'第 {i+1} 笔有未分清的内容，请为每种商品单独说“卖了”或“进了”及金额。');continue
        try:
            qty=dec(qu[1]);price=money(unit_price[1]) if unit_price else None
            pay=money(total[1]) if total else (money(final[0]) if final else None)
            if price is not None:
                calc=half(price*qty)
                if pay is not None and pay!=calc:asks.append(f'{product} 总价和单价不一致，请核实。')
                if pay is None:pay=calc
            if not product or not pay or qty<=0 or re.search(r'不对|改成|还有|每|一共|另|[0-9]',product):raise ValueError()
            out.append(dict(side=side,product=product,qty=fmt(qty),unit=qu[2],price=price,total=pay))
        except (ValueError,InvalidOperation):asks.append(f'第 {i+1} 笔请核实品名、单价或总价。')
    return out,asks
def summary(db,who,start,end):
    data=rows(db,'select id,sale_day,product,qty,side,unit,total,price,voided,batch like "seed%" as demo from ledger where owner=? and sale_day between ? and ? order by sale_day desc,id desc',who,start,end)
    if data:
        links=rows(db,'''select original,replacement from corrections c join ledger l
            on l.id=c.original where l.owner=?''',who)
        before={x['replacement']:x['original'] for x in links}
        after={x['original']:x['replacement'] for x in links}
        for x in data:
            x.update(replaces=before.get(x['id']),corrected=after.get(x['id']))
    inc=cost=0;stats={}
    for it in data:
        if it['voided']:continue
        if it['side']=='销售':
            inc+=it['total'];k=it['product']+'（'+it['unit']+'）'
            stats[k]=fmt(D(stats.get(k,'0'))+D(it['qty']))
        else:cost+=it['total']
    return dict(start=start,end=end,inc=inc,cost=cost,net=inc-cost,stats=stats,entries=data)
CITIES=json.loads((ROOT/'cities.json').read_text(encoding='utf8'))
_forecast_cache={}
def get_city(db,who):
    return one(db,'select city from regions where shop=?',who).get('city','420100' if CHECK else '')
def forecast(city):
    need(not OFFLINE,'本机已关闭在线天气，请手填降水概率。',503)
    need(city in CITIES,'请先选择店铺所在城市，或手填降水概率。')
    name,lng,lat,_=CITIES[city]
    target=(now().date()+timedelta(days=1)).isoformat()
    cache=_forecast_cache.get(city)
    if cache and cache[1]['target']==target and time.monotonic()-cache[0]<600:
        return cache[1]
    url=f'https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lng}&daily=weather_code,precipitation_probability_max,temperature_2m_max&timezone=Asia%2FShanghai&forecast_days=3'
    try:
        for attempt in range(2):
            try:
                with urllib.request.urlopen(url,timeout=5) as resp:daily=json.load(resp)['daily']
                break
            except urllib.error.HTTPError as e:
                if attempt or e.code<500:raise
            except (OSError,TimeoutError):
                if attempt:raise
        idx=daily['time'].index(target)
        prob=daily['precipitation_probability_max'][idx];temp=daily['temperature_2m_max'][idx]
        need(type(prob) in (int,float) and 0<=prob<=100 and type(temp) in (int,float))
        w=dict(target=target,prob=round(prob),temp=temp,code=daily['weather_code'][idx],at=stamp(),
               source='Open-Meteo',city=city,area=name,center=[lng,lat])
        _forecast_cache[city]=(time.monotonic(),w)
        return w
    except Exception:raise Problem(name+'次日预报不可用。请手填降水概率，或稍后重试。',503)
def trial_cases():
    return json.loads((ROOT/'cases.json').read_text(encoding='utf-8'))

def api(db,op,a,ctx):
    who=ctx['role']
    row=one(db,'select shop from accounts where id=? and enabled=1',who)
    need(row,'请重新登录。',403)
    owner=row['shop']
    if op in ('tasks','dispatch','advance','withdraw'):
        return kitchen(db,who,owner,op,a)
    need(who==owner,'只有店主可查看或更改账本。',403)
    if op in ('team','invite','revoke','cancelInvite'):return team(db,who,op,a)
    if op=='voice':return dict(ready=available())
    if op=='setRegion':
        if not isinstance(a.get('city'),str) or a['city'] not in CITIES:check_fields({'city':'请从地图或列表选择城市。'})
        db.execute('insert or replace into regions values (?,?)',(who,a['city']))
        return dict(city=a['city'])
    if op=='region':
        days=[(now().date()+timedelta(days=1-7*i)).isoformat() for i in range(1,5)]
        history=one(db,"select id from ledger where owner=? and side='销售' and product like '%面%' and unit='碗' and voided is null and sale_day in (?,?,?,?) limit 1",who,*days)
        return dict(city=get_city(db,who),hasHistory=bool(history),staff=bool(team(db,who,'team',{})['members']))
    if op in ('sample','trial') or 'trial' in a:need(CHECK,'该功能未开放',404)
    today=now().date()
    if op=='trial':
        return dict(prompts=[z[0] for z in trial_cases()])
    if op=='sample':
        sample=ROOT/'tests/audio/10.wav'
        need(sample.is_file(),'请确认 tests/audio/10.wav 随项目一起安装',404)
        return dict(wav=base64.b64encode(sample.read_bytes()).decode('ascii'))
    if op=='audio' or op=='parse':
        s=hear(base64.b64decode(a['wav'],validate=True)) if op=='audio' else text(a['phrase'],250)
        need(s or (op=='audio' and 'trial' in a),'未听清内容。请重试本段、重新录音或手填明细。')
        try:rec,questions=parse(s)
        except (ValueError,InvalidOperation,IndexError):
            rec,questions=[],['数字或金额未读清，请修改文字，或直接手填明细。']
        dt=(today-timedelta(days=int('昨天' in s))).isoformat()
        if op=='audio' and 'trial' in a:
            i=integer(a['trial'],0,9)
            expected=trial_cases()[i][1]
            rates=[[1200],[None],[1500],[450],[200],[None],[1800],[None],[350],[1000,None]]
            actual=[[z[k] for k in ('side','product','qty','unit','total')] for z in rec]
            passed=(dt==today.isoformat() and not questions and actual==expected
                    and [z['price'] for z in rec]==rates[i])
            return dict(index=i,phrase=s,lines=rec,questions=questions,date=dt,passed=passed)
        return dict(phrase=s,lines=rec,questions=questions,date=dt,batch=uid())
    if op=='post':return post(db,who,a,today)
    if op=='void':
        need(db.execute('update ledger set voided=? where id=? and owner=? and voided is null',(stamp(),a['id'],who)).rowcount,'记录不可撤销',409);return {}
    if op=='report':
        dt=date.fromisoformat(a['date']) if a.get('date') else today
        first=dt-timedelta(days=dt.weekday()) if a.get('week') else dt
        return summary(db,who,first.isoformat(),(first+timedelta(days=6) if a.get('week') else dt).isoformat())|{'today':day()}
    if op=='forecast':
        city=get_city(db,who)
        need(a.get('city',city)==city,'店铺区域已变更，请重新打开备料页。',409)
        return forecast(city)
    if op=='prep':return plan(db,who,a,today)
    raise Problem('无该操作',404)

def post(db,who,a,today):
    errors={}
    try:
        dt=date.fromisoformat(a['date'])
        if dt>today or dt.isoformat()!=a['date']:errors['dt']='请选择今天或更早的营业日。'
    except (KeyError,TypeError,ValueError):errors['dt']='请选择有效营业日。'
    batch=text(a['batch'],80)
    need(re.fullmatch('[a-zA-Z0-9_-]{15,80}',batch))
    need(isinstance(a['lines'],list) and 1<=len(a['lines'])<=30)
    original=a.get('replace')
    if original is not None:
        integer(original,1,2**53-1)
        need(len(a['lines'])==1,'每次只更正一条流水')
    fields='sale_day,side,product,qty,unit,price,total'
    values=[]
    for index,z in enumerate(a['lines']):
        i=str(index)
        need(isinstance(z,dict))
        qty=str(z.get('qty','')).strip()
        side=z.get('side')
        if side not in ['销售','采购']:errors['side'+i]='请选择销售或采购。'
        for key,size in [('product',36),('unit',8)]:
            if not isinstance(z.get(key),str) or not 1<=len(z[key].strip())<=size:
                errors[key+i]=f'请填写 1–{size} 个字符。'
        if not re.fullmatch(r'[0-9]{1,6}(\.[0-9]{1,3})?',qty) or D(qty)<=0:
            errors['qty'+i]='数量须为正数，最多六位整数和三位小数。'
        price=z.get('price');total=z.get('total')
        for k,v in [('price',price),('pay',total)]:
            if k=='price' and v is None:continue
            if type(v)!=int or not 1<=v<=999999999:errors[k+i]='填 0.01–9999999.99 元，最多两位小数。'
        if price is not None and not any(k+i in errors for k in ('qty','price','pay')) and half(price*D(qty))!=total:
            errors['pay'+i]='总价与单价不符，请按单价重算或清空单价。'
        if not errors:values.append((dt.isoformat(),side,z['product'].strip(),qty,z['unit'].strip(),price,total))
    check_fields(errors)
    old=db.execute('select id,'+fields+' from ledger where owner=? and batch=? order by seq',(who,batch)).fetchall()
    if old:
        source=one(db,'select original from corrections where replacement=?',old[0][0])
        need([z[1:] for z in old]==values and original==source.get('original'),
             '该批次已入账且内容不同，请先查日报，再通过“更正”修改。',409)
        return dict(ids=[z[0] for z in old],repeated=True)
    # base.py opens BEGIN IMMEDIATE for writes. A failed replacement rolls back both rows.
    if original is not None:
        need(db.execute('update ledger set voided=? where id=? and owner=? and voided is null',
             (stamp(),original,who)).rowcount,'原记录已变化或不可更正，请刷新日报。',409)
    ids=[]
    for j,value in enumerate(values):
        ids.append(db.execute('insert into ledger values(null,?,?,?,?,?,?,?,?,?,?,?,null)',
                   (who,batch,j,*value,stamp())).lastrowid)
    if original is not None:
        db.execute('insert into corrections values(?,?)',(original,ids[0]))
    return dict(ids=ids)

def plan(db,who,a,today):
    target=today+timedelta(days=1)
    if 'city' in a:need(a['city']==get_city(db,who),'店铺区域已变化，请重新打开备料页。',409)
    history=[]
    for j in range(1,5):
        dt=(target-timedelta(days=7*j)).isoformat()
        sales=rows(db,"""select qty from ledger where owner=? and sale_day=? and voided is null
                    and side='销售' and unit='碗' and product like '%面%'""",who,dt)
        if sales:history.append([dt,fmt(sum(D(x['qty']) for x in sales))])
    errors={}
    bowls=a.get('bowls')
    if not history and (type(bowls)!=int or not 1<=bowls<=99999):
        errors['bowls']='暂无同星期销量，请填 1–99999 的预计碗数。'
    prob=a.get('prob')
    if type(prob)!=int or not 0<=prob<=100:errors['prob']='请填 0–100 的整数概率。'
    stocks=a.get('stocks')
    if not isinstance(stocks,list) or len(stocks)!=3:stocks=['']*3
    for i,x in enumerate(stocks):
        if not re.fullmatch(r'[0-9]{1,5}(\.[0-9]{1,3})?',str(x)):errors['st'+str(i)]='填非负千克数，整数最多五位，小数最多三位。'
    check_fields(errors)
    base=sum(D(x[1]) for x in history)/len(history) if history else D(bowls)
    factor=D('0.9') if prob>=60 else D(1)
    adjusted=base*factor
    detail=[]
    for (food,grams),stock in zip([('鲜面',150),('肉酱',55),('青菜',40)],stocks):
        need(re.fullmatch(r'\d{1,5}(\.\d{1,3})?',str(stock)),'库存请填非负千克数，最多三位小数')
        gross=half(adjusted*grams)
        left=max(0,gross-half(D(str(stock))*1000))
        detail.append(dict(product=food,g=grams,stock=stock,gross=f'{gross/1000:.3f}',
                           need=f'{left/1000:.3f}',weather_g=gross-half(base*grams)))
    return dict(target=target.isoformat(),history=history,avg=fmt(base),factor=fmt(factor),
                adjusted=fmt(adjusted),detail=detail)

def kitchen(db,who,owner,op,a):
    today=now().date()
    if op=='tasks':
        tasks=rows(db,"""select ticket,target,items,sent,accepted,finished from kitchen
            where owner=? and (target>=? or finished is null) order by target desc""",
            owner,(today-timedelta(days=6)).isoformat())
        for t in tasks:t['items']=json.loads(t['items'])
        return dict(tasks=tasks,today=today.isoformat())
    if op=='advance':
        need(who!=owner,'仅对应备料员可确认',403)
        t=one(db,'select * from kitchen where owner=? and ticket=?',owner,a['ticket'])
        need(t,'任务已更新，请刷新后核对。',409)
        need(t['target']>=today.isoformat(),'已过备料日期，请联系店主。',409)
        if a['step']=='accept':
            db.execute('update kitchen set accepted=coalesce(accepted,?) where ticket=?',(stamp(),t['ticket']))
        else:
            need(a['step']=='done' and t['accepted'],'请先接单',409)
            db.execute('update kitchen set finished=coalesce(finished,?) where ticket=?',(stamp(),t['ticket']))
        return dict(ok=True)
    need(who==owner,'仅店主可操作',403)
    if op=='withdraw':
        need(db.execute('delete from kitchen where ticket=? and owner=? and accepted is null',
                        (a['ticket'],owner)).rowcount,'已接单或任务已变更，请核实。',409)
        return dict(ok=True)
    need(team(db,who,'team',{})['members'],'请在“店员”中邀请备料员，加入后再发单。',409)
    result=plan(db,owner,a,today)
    items=[[x['product'],x['need']] for x in result['detail']]
    target=result['target']
    need(a['target']==target and a['items']==items,'销量或日期已变，请重新计算并核对。',409)
    need(any(D(v)>0 for _,v in items),'库存充足，无需发单')
    previous=one(db,'select items,ticket from kitchen where owner=? and target=?',owner,target)
    if previous:
        need(previous['items']==pack(items),'已有不同清单，未接单可先撤回，已接单请当面核实。',409)
        return dict(ticket=previous['ticket'],repeated=True)
    ticket=uid()
    db.execute('insert into kitchen values(?,?,?,?,?,null,null)',(owner,target,ticket,pack(items),stamp()))
    return dict(ticket=ticket)

if __name__=='__main__':run(sys.modules[__name__])
