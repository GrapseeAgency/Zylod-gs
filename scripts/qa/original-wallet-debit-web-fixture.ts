// Feed only a synthetic 051 buyer's fresh private test session to the loopback browser harness.
import {writeFileSync,realpathSync} from 'node:fs'
import {db} from '../../src/lib/db'
import {createSession} from '../../src/lib/auth'
const file=process.env.DATABASE_URL?.replace(/^file:/,''),out=process.argv[2]
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!file||!/^\/tmp\/zylod-wallet-native-051-[\w-]+\.sqlite$/.test(file)||file!==realpathSync(file)||!/^\/tmp\/zylod-wallet-native-051-[\w-]+\.json$/.test(out))throw Error('Dedicated local 051 fixture required')
try{
 const orders=await db.orders.findMany({select:{id:true,buyerId:true,buyer:{select:{email:true}},payments:{where:{method:'wallet'},select:{id:true}}}})
 if(orders.length!==2||orders.some(x=>!x.buyer.email?.endsWith('@example.invalid')||x.buyerId!==orders[0].buyerId||x.payments.length!==1))throw Error('Expected both synthetic checkout paths in one buyer fixture')
 const id=orders[0].buyerId,token=await createSession(id,undefined,'Local disposable 051 browser')
 writeFileSync(out,JSON.stringify({id,token,order:orders[0].id,payment:orders[0].payments[0].id}),{flag:'wx',mode:0o600})
}finally{await db.$disconnect()}
