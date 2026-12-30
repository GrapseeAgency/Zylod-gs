#!/usr/bin/env python3
"""Read-only option projection, using only an explicitly disposable local SQLite and loopback server."""
import json,os,pathlib,secrets,sqlite3,uuid
from urllib.request import Request,urlopen
from urllib.error import HTTPError
from urllib.parse import urlsplit,urlencode
base=os.environ['QA_BASE'];u=urlsplit(base);path=os.environ['NATIVE_PAY_QA_DB']
assert u.hostname=='127.0.0.1' and u.scheme=='http' and os.environ.get('ZYLOD_QA_DISPOSABLE_DB')=='1' and pathlib.Path(path).resolve().is_relative_to('/tmp')
conn=sqlite3.connect(path)
def req(p,data=None,token=None):
    h={'Content-Type':'application/json'}
    if token:h['Authorization']='Bearer '+token
    try:
        with urlopen(Request(base+p,data=json.dumps(data).encode() if data is not None else None,headers=h),timeout=20) as r:return r.status,json.load(r)
    except HTTPError as e:return e.code,json.load(e)
def buyer():
    st,j=req('/api/auth/register',dict(email=secrets.token_hex(12)+'@example.invalid',password='Local-'+secrets.token_hex(18),fullName='Synthetic buyer',userType='buyer',authProvider='email'));assert st==201
    return j['user']['id'],j['token']
def get(tok,args=''):
    s,j=req('/api/orders/payment-options'+args,token=tok);assert s==200,(s,j);return j['data']
a,t=buyer();b,t2=buyer()
assert req('/api/orders/payment-options')[0]==401
p=get(t);assert p['ownerId']==a and set(p['methods'])=={'wallet','bank_transfer','mobile_banking','cod'} and not p['codEligible'] and p['manual']=={'bank':True,'bKash':True,'Nagad':False}
wallet_id=conn.execute("SELECT id FROM wallets WHERE userId=?",(a,)).fetchone()
if wallet_id:conn.execute("DELETE FROM wallets WHERE userId=?",(a,))
conn.commit()
before=conn.execute("SELECT count(*) FROM wallets").fetchone()
assert get(t)['wallet']==dict(state='not_opened',currency=None,available=None)
assert conn.execute("SELECT count(*) FROM wallets").fetchone()==before
conn.execute("INSERT INTO wallets(id,userId,balance,currency,createdAt,updatedAt) VALUES (?,?,101.25,'USD',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",(str(uuid.uuid4()),a));conn.commit()
assert get(t)['wallet']==dict(state='incompatible',currency='USD',available=None)
conn.execute("UPDATE wallets SET currency='BDT' WHERE userId=?",(a,));conn.execute("UPDATE users SET isEmailVerified=1 WHERE id=?",(a,))
conn.execute("INSERT INTO buyerPayouts(id,userId,amount,method,destination,status,createdAt,updatedAt) VALUES (?,?,20.25,'bank_transfer','synthetic','pending',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)",(str(uuid.uuid4()),a))
for i in range(27):
    conn.execute("INSERT INTO paymentMethods(id,userId,type,label,accountNumber,isDefault,createdAt) VALUES(?,?,?,?,?,0,?)",('native-option-'+str(i).zfill(3),a,'bKash','Do not expose this full private label','01700001234','2026-11-30T10:00:00.000Z'))
conn.commit()
p=get(t);assert p['wallet']==dict(state='recorded',currency='BDT',available=81.0) and p['codEligible']
first=get(t,'?view=saved&limit=20');assert len(first['items'])==20 and first['nextCursor']
second=get(t,'?'+urlencode(dict(view='saved',limit=20,after=first['nextCursor'])));s=first['items']+second['items'];assert len(s)==27 and len({x['id'] for x in s})==27 and second['nextCursor'] is None
assert all(x['lastFour']=='1234' and x['verification']=='not_recorded' for x in s);assert all(k not in json.dumps(first) for k in ['01700001234','Do not expose','holderName','accountNumber','synthetic-receiving'])
assert req('/api/orders/payment-options?'+urlencode(dict(view='saved',after=first['nextCursor'])),token=t2)[0]==409
assert get(t2,'?view=saved')['items']==[] and get(t,'?view=saved')['setup']['available']==False
print('PASS actual read-only options: no wallet opened by reading, incompatible currency not spendable, BDT minus an actual recorded hold, current contact eligibility, configured rails only without accounts, 27 scoped/masked historical references across 2 pages and no pretend card enrollment.')
