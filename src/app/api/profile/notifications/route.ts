import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from '@/lib/auth'
import {db} from '@/lib/db'
import {view} from '@/lib/reviewed-notification-preferences'
const json=(x:unknown,s=200)=>NextResponse.json(x,{status:s,headers:{'Cache-Control':'private, no-store'}})
// Old category readers remain readable. A payment notice is not chat, a saved product
// coming back in stock is not a new arrival, and a push switch is not an email switch.
export async function GET(r:NextRequest){try{const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return json({error:'Sign in required'},401)
 const id=a.user.id,prefs=await db.$transaction(tx=>view(tx,id)),group=(title:string,entries:[string,keyof typeof prefs.fields,string][])=>({title,description:'Saved account preferences, not confirmation of delivery.',items:entries.map(([name,k,label])=>({id:name,label,enabled:prefs.fields[k].value===true,source:prefs.fields[k].source,locked:true}))})
 return json({success:true,data:[group('Push preferences',[['order-updates','pushOrderUpdates','Order updates'],['shipping-alerts','pushDelivery','Delivery updates'],['chat','pushChat','Chat messages'],['price-alerts','pushPriceDrops','Price drops'],['back-in-stock','pushBackInStock','Back in stock'],['promotional-offers','pushPromotions','Promotional push preference']]),group('Email preferences',[['email-orders','emailOrderUpdates','Order updates'],['email-promotions','emailPromotions','Promotional email preference']])],prefs,canonicalPath:'/api/notifications/preferences',legacyViewOnly:true})
}catch{return json({error:'Preferences unavailable'},503)}}
async function review(r:NextRequest){const a=await authenticateRequest(r);if(!a.authenticated||!a.user)return json({error:'Sign in required'},401);return json({error:'Review exact push, email or in-app settings separately. This form made no changes.',code:'REVIEW_EXACT_NOTIFICATION_FIELDS',canonicalPath:'/api/notifications/preferences'},428)}
export const PATCH=review
export const PUT=review
