// QA only: a local HTTPS origin for a production Next server's unchanged Secure cookies.
import https from 'node:https'
import http from 'node:http'
import {readFileSync,realpathSync} from 'node:fs'
const [cert,key,port,upstream]=process.argv.slice(2),validFile=(v)=>typeof v==='string'&&/^\/tmp\/zylod-driver-desk-[\w-]+\/(?:cert|key)\.pem$/.test(v)&&realpathSync(v)===v
if(process.env.ZYLOD_QA_DISPOSABLE_DB!=='1'||!validFile(cert)||!validFile(key)||![port,upstream].every(x=>/^38\d\d$/.test(x))||port===upstream)throw Error('Disposable loopback proxy only')
https.createServer({key:readFileSync(key),cert:readFileSync(cert)},(req,res)=>{
 const target=http.request({hostname:'127.0.0.1',port:Number(upstream),path:req.url,method:req.method,headers:{...req.headers,'x-forwarded-proto':'https'}},r=>{res.writeHead(r.statusCode??502,r.headers);r.pipe(res)})
 target.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end()});req.pipe(target)
}).listen(Number(port),'127.0.0.1')
