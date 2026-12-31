import {db} from '@/lib/db'
import {financialAudit,maskAccount} from '@/lib/financial-audit'
export const providers=['bKash','Nagad','Rocket','Upay'] as const
export function providerName(value:unknown){return typeof value==='string'?providers.find(p=>p.toLowerCase()===value.trim().toLowerCase()):undefined}
export function mobileNumber(raw:unknown){
  if(typeof raw!=='string'||raw.length>40)return null
  // Normalize local and international forms, including Bangla numerals, only after explicit entry.
  const ascii=raw.replace(/[০-৯]/g,c=>String(c.charCodeAt(0)-0x09e6)).replace(/[ -]/g,'')
  const m=/^(?:\+?88)?(01[3-9][0-9]{8})$/.exec(ascii)
  return m?.[1]||null
}
type MobileRow={id:string;type:string;label:string;accountNumber:string;holderName:string|null;isDefault:boolean;createdAt:Date}
const classifications=['Merchant','Personal','Agent']
export function mobileProjection(row:MobileRow){
  const phone=mobileNumber(row.accountNumber)
  const suffix=phone?.slice(-4)??null
  return {id:row.id,provider:row.type,type:row.type,label:row.label,accountNumber:suffix?'•••• '+suffix:null,last4:suffix,
    accountType:row.holderName&&classifications.includes(row.holderName)?row.holderName:null,isDefault:row.isDefault,
    verified:false,verification:'not_recorded',settlementAuthorized:false,usableForCheckout:false,createdAt:row.createdAt.toISOString()}
}
export function parseMobileReference(raw:unknown,generic=false){
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null
  const b=raw as Record<string,unknown>,provider=providerName(generic?b.type:b.provider),phone=mobileNumber(b.accountNumber)
  if(!provider||!phone||b.isDefault!=null&&typeof b.isDefault!=='boolean')return null
  const label=generic?typeof b.label==='string'?b.label.trim():'':provider+' Account'
  if(!label||label.length>120)return null
  const accountType=b.accountType||null
  if(accountType!==null&&(typeof accountType!=='string'||!classifications.includes(accountType)))return null
  return {provider,phone,label,accountType:accountType as string|null,prefer:b.isDefault===true}
}
export async function saveMobileReference(userId:string,input:NonNullable<ReturnType<typeof parseMobileReference>>){
  const {provider,phone,label,accountType,prefer}=input
  const result=await db.$transaction(async tx=>{
    const prior=await tx.paymentMethods.findFirst({where:{userId,type:provider,accountNumber:{in:[phone,'88'+phone,'+88'+phone]},label,holderName:accountType},orderBy:[{createdAt:'asc'},{id:'asc'}]})
    if(prior)return {row:prior,created:false}
    if(prefer)await tx.paymentMethods.updateMany({where:{userId,type:{in:[...providers]},isDefault:true},data:{isDefault:false}})
    const row=await tx.paymentMethods.create({data:{userId,type:provider,accountNumber:phone,label,holderName:accountType,isDefault:prefer}})
    return {row,created:true}
  })
  if(result.created)await financialAudit({actorId:userId,action:'financial_method_added',methodId:result.row.id,summary:{method:provider,accountMasked:maskAccount(phone),isDefault:result.row.isDefault}})
  return {data:mobileProjection(result.row),created:result.created}
}
