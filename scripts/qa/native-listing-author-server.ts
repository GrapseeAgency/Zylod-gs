// Isolated HTTP entry points for Android transport QA. Never use live accounts or a shared database.
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const output=execFileSync('bun',['scripts/qa/structured-listing-specifications.ts'],{encoding:'utf8'})
const dir=output.match(/^Disposable fixture: (\/tmp\/zylod-saved-register-[A-Za-z0-9_-]+)$/m)?.[1]
assert(dir);process.env.DATABASE_URL='file:'+dir+'/fixture.sqlite'
const [{NextRequest},gate,create,receipt]=await Promise.all([import('next/server'),import('../../src/app/api/supplier/products/review/route'),import('../../src/app/api/supplier/products/file/route'),import('../../src/app/api/supplier/products/receipt/route')])
const port=Number(process.env.QA_PORT||3465);assert(port>=1024&&port<=65535)
const srv=Bun.serve({hostname:'127.0.0.1',port,fetch(r){
 const n=new NextRequest(r),path=n.nextUrl.pathname
 if(path==='/api/supplier/products/review')return r.method==='GET'?gate.GET(n):r.method==='POST'?gate.POST(n):new Response(null,{status:405})
 if(path==='/api/supplier/products/file'&&r.method==='POST')return create.POST(n)
 if(path==='/api/supplier/products/receipt'&&r.method==='GET')return receipt.GET(n)
 return new Response(null,{status:404})
}})
console.log('Disposable fixture:',dir);try{await new Promise(()=>{})}finally{srv.stop(true)}
