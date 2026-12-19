"""Local web runtime. Per-project copy, independent SQLite state and session keys."""
import sqlite3, sys, os, time, traceback, json, secrets, hmac, webbrowser, threading, re, hashlib
from datetime import datetime,timezone,timedelta
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlsplit
from settings import ROOT, STORE, DB, HOST, PORT, N, REVISION, OFFLINE, launch_id
from storage import connect, rows, one
sys.path.insert(0,str(ROOT/'vendor'))
CST=timezone(timedelta(hours=8))
def now():return datetime.now(CST)
def day():return now().date().isoformat()
def stamp():return now().isoformat(timespec='milliseconds')
def uid():return secrets.token_urlsafe(22)
def need(ok,msg='请检查输入',code=400):
    if not ok:raise Problem(msg,code)
def text(v,size=100,empty=False):
    need(isinstance(v,str) and len(v.strip())<=size and (empty or v.strip()),'请检查文字长度和必填字段')
    return v.strip()
def integer(v,lo=1,hi=999999):
    need(type(v) is int and lo<=v<=hi,f'请输入 {lo} 至 {hi} 的整数')
    return v
def pack(o):return json.dumps(o,ensure_ascii=False,separators=(',',':'),allow_nan=False)
class Problem(Exception):
    def __init__(self,msg,code=400,fields=None):self.msg=msg;self.code=code;self.fields=fields
def role(ctx,*allow):
    need(ctx['role'] in allow,'请使用正确的工作凭据登录',403)
    return ctx['role']
def key(name):
    f=STORE/(name+'.key')
    if not f.exists(): f.write_text(uid(),encoding='ascii')
    return f.read_text(encoding='ascii').strip()
class Server(ThreadingHTTPServer):
    daemon_threads=True
    allow_reuse_address=False

def run(app):
    from accounts import profile,credentials,CHECK
    STORE.mkdir(exist_ok=True,parents=True)
    auth={k:key(k) for k in app.ROLES if CHECK or (STORE/(k+'.key')).is_file()}

    with connect() as db:
        db.execute('pragma journal_mode=wal')
        db.executescript('create table if not exists sessions(token text primary key, role text not null, expires integer not null);pragma user_version=1;')
        app.init(db)
    db.close()
    failures={}
    class Handler(BaseHTTPRequestHandler):
        def log_message(self,*args):pass
        def send(self,data,ct='application/json; charset=utf-8',code=200):
            if not isinstance(data,bytes):data=pack(data).encode()
            self.send_response(code)
            for name,val in [('Content-Type',ct),('Content-Length',str(len(data))),('Cache-Control','no-store'),('X-Content-Type-Options','nosniff'),('Referrer-Policy','no-referrer'),('X-Frame-Options','DENY'),('Content-Security-Policy',"default-src 'self'; img-src data: blob: 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")]:
                self.send_header(name,val)
            self.end_headers()
            self.wfile.write(data)
        def valid(self):
            host=self.headers.get('Host','')
            return host in {f'{i}:{PORT}' for i in ['localhost',HOST]} and self.headers.get('Origin','http://'+host)=='http://'+host
        def do_GET(self):
            if not self.valid():return self.send({},code=403)
            path=urlsplit(self.path).path
            if path=='/health':return self.send(dict(project=N,ok=True,revision=REVISION,instance=launch_id()))
            static={'/':('index.html','text/html; charset=utf-8'),'/style.css':('style.css','text/css'),'/app.js':('app.js','text/javascript; charset=utf-8'),'/core.js':('core.js','text/javascript; charset=utf-8')}
            for name in ('cities.json','outline.json','region.js'):
                static['/'+name]=(name,'application/json' if name.endswith('.json') else 'text/javascript; charset=utf-8')
            if path not in static:return self.send({},code=404)
            f,typ=static[path]
            self.send((ROOT/f).read_bytes(),typ)
        def do_POST(self):
            db=None
            try:
                need(self.valid() and self.headers.get_content_type()=='application/json','无效的来源',403)
                length=int(self.headers.get('Content-Length','0'))
                need(1<=length<=17000000,'请缩小文件至 12 MB 以内',413)
                a=json.loads(self.rfile.read(length))
                need(isinstance(a,dict))
                token=self.headers.get('X-Session','')[:200]
                db=connect()
                s=one(db,'select * from sessions where token=? and expires>?',token,int(time.time()))
                ctx={'role':s.get('role','guest')}
                action=self.path.removeprefix('/api/')
                if action in ('login','register','join'):
                    t=time.time();ip=self.client_address[0]
                    fails=failures[ip]=[z for z in failures.get(ip,[]) if t-z<45]
                    need(len(fails)<12,'请稍后再试',429)
                    db.execute('begin immediate')
                    try:who=credentials(db,action,a,auth)
                    except Problem as e:
                        if e.code==403 or action=='join':fails.append(t)
                        raise
                    new=uid()
                    db.execute('delete from sessions where expires<?',(int(t),))
                    db.execute('insert into sessions values (?,?,?)',(new,who,int(t)+12*3600))
                    result=dict(token=new)
                elif action=='logout':
                    db.execute('delete from sessions where token=?',(token,));result={}
                elif action=='me':result=profile(db,ctx['role'])
                else:
                    if action not in getattr(app,'READ',()):db.execute('begin immediate')
                    result=app.api(db,action,a,ctx)
                db.commit()
                self.send(result)
            except Problem as e:self.send(dict(error=e.msg,fields=e.fields),code=e.code)
            except (ValueError,KeyError,TypeError,OverflowError,IndexError,sqlite3.IntegrityError) as e:
                self.send(dict(error='数据不合法或重复，请核对必填项和编号'),code=422)
            except (ConnectionResetError,ConnectionAbortedError,BrokenPipeError):pass
            except Exception as e:
                print('Request error',type(e).__name__,traceback.extract_tb(e.__traceback__)[-1].lineno,flush=True)
                self.send(dict(error='本机服务处理失败，请核对结果后重试。'),code=500)
            finally:
                if db is not None:db.close()
    http=Server((HOST,PORT),Handler)
    if hasattr(app,'worker'):threading.Thread(target=app.worker,daemon=True).start()
    url=f'http://127.0.0.1:{PORT}/'
    print('陶仙居 · 店铺账本',url,'仅本机',flush=True)
    if '--open' in sys.argv:
        print('仅在本机使用。关闭窗口停止服务。',flush=True)
        webbrowser.open_new_tab(url)
    http.serve_forever()
