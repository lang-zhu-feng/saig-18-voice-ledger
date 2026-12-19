"""Owner accounts, limited kitchen membership and one-use local invitations."""
from base import *
from settings import CHECK
LEGACY={'owner':'旧账本一','second':'旧账本二','cook_a':'备料员一','cook_b':'备料员二'}
def init_accounts(db):
    db.executescript("""
    create table if not exists accounts(
      id text primary key, handle text unique collate nocase, salt blob, verifier blob,
      shop text not null, enabled integer not null default 1);
    create table if not exists invites(
      shop text primary key, digest text unique, expires integer not null);
    """)
    for keyname in LEGACY:
        if (STORE/(keyname+'.key')).exists():
            shop={'cook_a':'owner','cook_b':'second'}.get(keyname,keyname)
            db.execute('insert or ignore into accounts(id,shop) values(?,?)',(keyname,shop))
def profile(db,identity):
    record=one(db,'select id,handle,shop from accounts where id=? and enabled=1',identity)
    if not record:return dict(role='guest',legacy=any((STORE/(k+'.key')).is_file() for k in LEGACY),today=day(),revision=REVISION,check=CHECK)
    staff=record['shop']!=identity
    return dict(role='cook' if staff else 'owner',today=day(),revision=REVISION,check=CHECK,
                name=record['handle'] or LEGACY.get(identity,'本机账户'))
def digest(code):return hashlib.sha256(code.encode()).hexdigest()
def verifier(secret,salt):
    return hashlib.pbkdf2_hmac('sha256',secret.encode(),salt,600000)
def check_fields(errors):
    if errors:raise Problem('请修正标出的项目。',400,errors)
def credentials(db,op,data,auth):
    if op=='login' and 'code' in data:
        code=str(data['code']).strip()
        who=next((k for k,v in auth.items() if v and hmac.compare_digest(v.encode(),code.encode())),None)
        if not who or profile(db,who)['role']=='guest':
            raise Problem('旧凭据无效或授权已取消。',403,{'code':'请检查原凭据，或联系店主重新授权。'})
        return who
    handle=data['handle'].strip() if isinstance(data.get('handle'),str) else ''
    secret=data.get('secret','')
    errors={}
    if not re.fullmatch(r'[a-zA-Z0-9_\-\u4e00-\u9fff]{3,24}',handle):
        errors['handle']='用 3–24 个汉字、字母、数字、下划线或短横线。'
    if not isinstance(secret,str) or not 8<=len(secret)<=64 or secret.isspace():
        errors['secret']='请输入 8–64 个字符，不能全为空格。'
    if op=='login':
        check_fields(errors)
        row=one(db,'select * from accounts where handle=? and enabled=1',handle)
        valid=hmac.compare_digest(verifier(secret,row.get('salt',bytes(16))),row.get('verifier',bytes(32)))
        if not row or not valid:
            raise Problem('登录未成功。',403,{'secret':'账号或密码不正确，或授权已取消。请核对后重试。'})
        return row['id']
    if secret!=data.get('repeat'):errors['repeat']='请再输入一次相同的密码。'
    if handle and one(db,'select id from accounts where handle=?',handle):
        errors['handle']='该账号已使用，请换一个或直接登录。'
    identity='u_'+uid()
    shop=identity
    if op=='join':
        code=str(data.get('invite','')).strip().upper()
        invite=one(db,'select shop from invites where digest=? and expires>?',digest(code),int(time.time()))
        if not invite:errors['invite']='邀请码无效、已使用或过期，请向店主索取新码。'
        else:shop=invite['shop']
    check_fields(errors)
    salt=secrets.token_bytes(16)
    db.execute('insert into accounts(id,handle,salt,verifier,shop) values(?,?,?,?,?)',
               (identity,handle,salt,verifier(secret,salt),shop))
    if op=='join':db.execute('delete from invites where shop=?',(shop,))
    return identity
def team(db,who,op,a):
    if op=='invite':
        code=secrets.token_hex(8).upper()
        db.execute('insert or replace into invites values(?,?,?)',(who,digest(code),int(time.time())+900))
        return dict(code=code)
    if op=='cancelInvite':db.execute('delete from invites where shop=?',(who,))
    if op=='revoke':
        need(db.execute('update accounts set enabled=0 where shop=? and id=? and id<>shop and enabled=1',
                        (who,a['id'])).rowcount,'授权已变化，请刷新成员列表。',409)
        db.execute('delete from sessions where role=?',(a['id'],))
    members=rows(db,'select id,handle from accounts where shop=? and id<>shop and enabled=1',who)
    for m in members:m['handle']=m['handle'] or LEGACY.get(m['id'],'备料员')
    return dict(members=members,pending=bool(one(db,'select shop from invites where shop=? and expires>?',who,int(time.time()))))
