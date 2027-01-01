"""Check an additive Prisma upgrade against synthetic records only; never opens a supplied database."""
import hashlib,os,re,sqlite3,subprocess,sys,tempfile
from pathlib import Path
base=sys.argv[1]
if not re.fullmatch(r'[a-f0-9]{40}',base):raise ValueError('Pass the reviewed prior schema commit')
root=Path(tempfile.mkdtemp(prefix='zylod-private-proof-upgrade-',dir='/tmp'));db=root/'fixture.sqlite';old=root/'old.prisma'
old.write_bytes(subprocess.check_output(['git','show',base+':prisma/schema.prisma']))
if 'model paymentAttemptProofs' in old.read_text():raise ValueError('Prior schema already contains evidence table')
env={**os.environ,'DATABASE_URL':'file:'+str(db)}
def push(path):subprocess.run(['node','node_modules/prisma/build/index.js','db','push','--skip-generate','--schema',str(path)],env=env,check=True,stdout=subprocess.DEVNULL)
push(old)
subprocess.run(['node','--input-type=module','-e',"""import {PrismaClient} from '@prisma/client';const p=new PrismaClient();try{
 await p.users.create({data:{id:'old-synthetic-buyer',userType:'buyer',authProvider:'email'}});await p.orders.create({data:{id:'old-order',buyerId:'old-synthetic-buyer',orderNumber:'ORDER-RESTORED',totalAmount:7.25}})
 await p.payments.create({data:{id:'old-pending',orderId:'old-order',method:'bank_transfer',amount:7.25,status:'pending',transactionId:'HISTORIAL-REFERENCE'}});const w=await p.wallets.create({data:{userId:'old-synthetic-buyer',currency:'USD',balance:7.25}})
 await p.walletTransactions.create({data:{walletId:w.id,type:'refund',amount:7.25,balanceAfter:7.25}})}finally{await p.$disconnect()}"""],env=env,check=True)
def snapshot():
 c=sqlite3.connect('file:'+str(db)+'?mode=ro',uri=True)
 tables=[n for (n,) in c.execute("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'")]
 rows={t:(c.execute('SELECT count(*) FROM "'+t+'"').fetchone()[0],hashlib.sha256(repr(c.execute('SELECT * FROM "'+t+'" ORDER BY rowid').fetchall()).encode()).hexdigest()) for t in tables};c.close();return rows
before=snapshot();push('prisma/schema.prisma');after=snapshot()
assert set(after)-set(before)=={'paymentAttemptProofs'} and after['paymentAttemptProofs'][0]==0
assert all(before[t]==after[t] for t in before)
print('PASS original',len(before),'tables and',sum(c for c,_ in before.values()),'records unchanged; one empty private proof table, no legacy conversion.')
