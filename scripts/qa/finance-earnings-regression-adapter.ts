// Only swaps in this checkout's real earnings GET for a local, separately
// compiled companion. Guard all outgoing requests to one explicitly chosen
// loopback origin, never a configured deployed service.
import {NextRequest} from 'next/server'
import {GET} from '../../src/app/api/finance/earnings/route'
const upstream=process.env.EARNINGS_QA_UPSTREAM
if(!upstream||!/^http:\/\/127\.0\.0\.1:\d+$/.test(upstream)||!/^file:\/tmp\/zylod-stamp-finance-[\w-]+\/fixture.sqlite$/.test(process.env.DATABASE_URL??'')||process.env.ZYLOD_QA_DISPOSABLE_DB!=='1')throw Error('Isolated local fixture required')
Bun.serve({hostname:'127.0.0.1',port:3433,async fetch(r){const u=new URL(r.url);if(u.pathname==='/api/finance/earnings'&&r.method==='GET')return GET(new NextRequest(r));return fetch(upstream+u.pathname+u.search,{method:r.method,headers:r.headers,body:['GET','HEAD'].includes(r.method)?undefined:await r.arrayBuffer(),redirect:'manual'})}})
