#!/usr/bin/env python3
"""Disposable historic metadata, not real card numbers, provider calls, or token enrollment."""
import json,os,pathlib,sqlite3,uuid
from urllib.request import Request,urlopen
from urllib.error import HTTPError
from urllib.parse import urlsplit
base=os.environ['QA_BASE'];path=os.environ['NATIVE_PAY_QA_DB']
assert urlsplit(base).hostname=='127.0.0.1' and os.environ['ZYLOD_QA_DISPOSABLE_DB']=='1' and pathlib.Path(path).resolve().is_relative_to('/tmp')
def req(p,t=None,body=None):
 h={'Content-Type':'application/json'};h.update({'Authorization':'Bearer '+t} if t else {})
 try:
  with urlopen(Request(base+p,headers=h,data=json.dumps(body).encode() if body is not None else None),timeout=12) as r:return r.status,json.load(r)
 except HTTPError as e:return e.code,json.load(e)
u=str(uuid.uuid4());status,r=req('/api/auth/register',body=dict(email=u+'@example.invalid',password='Synthetic!'+u,fullName='Local buyer',authProvider='email',userType='buyer'));assert status==201
t=r['token'];uid=r['user']['id'];db=sqlite3.connect(path)
for key,kind,number in [('generic','card','1234'),('incomplete','credit','unknown')]:
 db.execute("INSERT INTO paymentMethods(id,userId,type,label,accountNumber,isDefault,createdAt) VALUES(?,?,?,'Synthetic historical reference',?,0,CURRENT_TIMESTAMP)",(u+key,uid,kind,number))
db.commit()
status,r=req('/api/cards',t);assert status==200 and r['enrollment']['available']==False
rows={x['id']:x for x in r['data']};assert rows[u+'generic']['cardType']=='Card' and rows[u+'generic']['last4']=='1234' and rows[u+'incomplete']['last4'] is None
assert all(x['brand'] is None and x['holderName'] is None and x['expiry'] is None and x['verification']=='not_recorded' and x['usableForCheckout']==False for x in rows.values())
st,allrefs=req('/api/payment-methods',t);assert st==200
assert all('Synthetic historical reference' not in x['label'] and x['accountNumber'] in ('1234',None) and x['usableForCheckout']==False for x in allrefs['data'])
for p,body in [('/api/cards',{}),('/api/payment-methods',{'type':'card'}),('/api/payment-methods',{'type':'debit'}),('/api/payment-methods',{'type':'credit'})]:
 st,j=req(p,t,body);assert st==503 and j['code']=='card_enrollment_unavailable'
assert len(req('/api/cards',t)[1]['data'])==2
print('PASS actual two historical account-owned records: no invented network, holder, expiry or usable credential; empty provider enrollment and three legacy type filings refused without credential input or new record.')
