import {randomUUID} from 'node:crypto';
const base=process.env.QA_BASE ?? 'http://127.0.0.1:3147'; if (!['127.0.0.1','localhost'].includes(new URL(base).hostname) || process.env.ZYLOD_QA_DISPOSABLE_DB !== '1') throw Error('Local disposable DB required'); const t=String(Date.now()); const pw='LOCAL!aZ9'+randomUUID(); const ledger=[];
function log(n,result,info=''){ledger.push([n,!!result]); console.log((result?'PASS':'FAIL')+' '+n+' '+info)}
function session(){let token='';return async (path,body,method=body===undefined?'GET':'POST')=>{let res=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(95000)});let j=await res.json().catch(()=>({}));if(typeof j.token==='string')token=j.token;return {s:res.status,j,d:j.data??j}}}
const a=session(),s=session(),b=session(),guest=session();
const addr=(sess)=>sess('/api/addresses',{label:'Fixture warehouse',addressLine1:'Local audit fixture',city:'Dhaka',district:'Dhaka',postalCode:'1200',country:'Bangladesh'});
try{
 const list=await guest('/api/products?limit=5');log('public product list',list.s===200&&Array.isArray(list.d));
 const cats=await guest('/api/categories');log('public categories',cats.s===200&&Array.isArray(cats.d));
 for(const [role,ss] of [['admin',a],['buyer',b],['supplier',s]]){const reg=await ss('/api/auth/register',{userType:role,...(role==='admin'&&process.env.ADMIN_BOOTSTRAP_SECRET?{adminBootstrapSecret:process.env.ADMIN_BOOTSTRAP_SECRET}:{}),email:role+t+'@example.invalid',password:pw,fullName:'Local test '+role,businessName:'Local test business',authProvider:'email'});log(role+' registration',reg.s===201,reg.s);if(reg.s!==201)throw Error('setup, '+(reg.j.error||reg.s));const login=await ss('/api/auth/login',{email:role+t+'@example.invalid',password:pw});log(role+' login',login.s===200,login.s)}
 const ca=await a('/api/admin/categories',{name:'Fixture category '+t,isActive:true});const cat=ca.d.id;log('admin creates category',ca.s===201&&!!cat,ca.s); const p=await s('/api/supplier/products',{name:'Fixture rice lots '+t,description:'Local synthetic audit inventory',categoryId:cat,unit:'box',moq:5,basePrice:100,stockQuantity:65,weightKg:2,priceTiers:[{minQty:10,pricePerUnit:80}],images:[{imageUrl:'/placeholder.svg',sortOrder:0}],videos:[],variants:[]});const pid=p.d.id;log('create supplier listing',!!pid,p.s);if(!pid)throw Error('listing '+JSON.stringify(p.j.error)+' '+JSON.stringify(p.j.issues));
 const approve=await a('/api/admin/products',{productId:pid,action:'approve',reason:'Local synthetic fixture'},'PATCH');log('admin approve product',approve.s===200,approve.s);
 const pd=await guest('/api/products/'+pid);log('purchasable product data includes rule and supplier',pd.s===200&&pd.d.moq===5&&pd.d.priceTiers?.[0]?.pricePerUnit===80&&!!pd.d.supplier?.id,pd.s);
 const ar=await addr(b);log('buyer saves address',ar.s===201&&!!ar.d.id,ar.s);
 const addresses=await b('/api/addresses');log('buyer can retrieve same address',addresses.s===200&&addresses.d.some(x=>x.id===ar.d.id));


 const other=session()
 const r2=await other('/api/auth/register',{userType:'supplier',email:'other'+t+'@example.invalid',password:pw,fullName:'Unrelated supplier',businessName:'Unrelated shop',authProvider:'email'});log('second supplier registration',r2.s===201,r2.s)
 const rf=await b('/api/rfq',{title:'Synthetic wholesale quote',description:'Quote for ten boxes',quantity:10,unit:'box',targetPrice:79,productId:pid});const rid=rf.d.id;
 const mismatch=await other('/api/supplier/rfqs/'+rid+'/quote',{pricePerUnit:77,deliveryDays:5});log('other supplier cannot quote for someone else’s inventory',mismatch.s===409,mismatch.s)
 const qo=await s('/api/supplier/rfqs/'+rid+'/quote',{pricePerUnit:77,deliveryDays:5});const rd=await b('/api/rfq/'+rid);const quote=rd.d.quotes?.[0];const ac=await b('/api/rfq/'+rid+'/quotes/'+quote?.id,{action:'accept'},'PATCH');log('owner quotes and buyer accepts',rf.s===201&&qo.s===201&&ac.s===200,[rf.s,qo.s,ac.s]);
 const miss=await b('/api/rfq/'+rid+'/convert-order',{});log('address and shipping consent required',miss.s===400,miss.s)
 const notconsent=await b('/api/rfq/'+rid+'/convert-order',{shippingAddressId:ar.d.id,shippingAgreedSeparately:false});log('false shipping consent rejected',notconsent.s===400,notconsent.s)
 const cv=await b('/api/rfq/'+rid+'/convert-order',{shippingAddressId:ar.d.id,shippingAgreedSeparately:true});const oid=cv.d.orderId;const od=await b('/api/orders/'+oid);log('negotiated order 770 with own supplier',cv.s===201&&od.d.totalAmount===770&&od.d.subOrders?.length===1,[cv.s,od.s,od.d.totalAmount]);if(!oid)throw Error(JSON.stringify(cv.j).slice(0,220));
 const rep=await b('/api/rfq/'+rid+'/convert-order',{shippingAddressId:ar.d.id,shippingAgreedSeparately:true});log('repeat cannot create second order',rep.s===409,rep.s)
 const stock=await guest('/api/products/'+pid);log('stock decremented only once',stock.d.stockQuantity===55,stock.d.stockQuantity)
} catch(e){console.log('STOP',String(e).slice(0,250))}finally{console.log('TALLY',ledger.filter(x=>x[1]).length,ledger.filter(x=>!x[1]).length);if(ledger.some(x=>!x[1])||ledger.length<20)process.exitCode=1;}
