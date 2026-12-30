import type {Prisma} from '@prisma/client'
import {validDeliveryCoordinates} from './delivery-position'
import {addressFields,addressRevision,addressBookRevision,addressDigest,revisionValid,bookRevisionValid,type AddressInput,type TextField} from './address-book-version'
import {db} from './db'

type Action='create'|'edit'|'delete'|'default'
type Intent={action:Action;addressId:string|null;expectedRevision:string|null;expectedBookRevision:string|null;address:AddressInput|null}
type Receipt={action:Action;addressId:string;revision:string;isDefault:boolean;deleted:boolean;defaultAddressId:string|null}
export class AddressBookError extends Error {constructor(readonly status:number,readonly code:string,message:string){super(message)}}
const invalid=(message:string)=>new AddressBookError(400,'invalid_address',message)
const missing=()=>new AddressBookError(404,'address_not_found','Address not found.')
const optionalText=new Set<TextField>(['companyName','contactName','contactPhone','addressLine2','upazila'])
const cap:Record<TextField,number>={label:120,companyName:240,contactName:180,contactPhone:60,addressLine1:500,addressLine2:500,city:160,district:160,upazila:160,postalCode:40,country:160}
const alias:{[key:string]:TextField|'isDefault'}={name:'label',company_name:'companyName',contact_name:'contactName',contact_phone:'contactPhone',address_line1:'addressLine1',streetLine1:'addressLine1',address_line2:'addressLine2',streetLine2:'addressLine2',area:'district',postal_code:'postalCode',is_default:'isDefault'}

/** Versioned callers supply canonical fields only. Legacy callers keep their
 * real aliases and optional, partial field semantics without erasing skipped
 * fields or treating a string "false" as an instruction to change defaults. */
export function parseAddressInput(raw:unknown,create:boolean,legacy=false):AddressInput{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw invalid('An address is required.')
 const src=raw as Record<string,unknown>, input:AddressInput={}
 const allowed=new Set<string>([...addressFields,'isDefault','lat','lng'])
 for(const [key,value] of Object.entries(src)){
  const field=legacy&&alias[key]?alias[key]:key
  if(!allowed.has(field)){if(legacy)continue;throw invalid('Unrecognized address field: '+key)}
  if(field==='isDefault'){if(typeof value!=='boolean')throw invalid('isDefault must be true or false.');input.isDefault=value;continue}
  if(field==='lat'||field==='lng'){if(value!==null&&(typeof value!=='number'||!Number.isFinite(value)))throw invalid('Invalid location coordinates.');input[field]=value as number|null;continue}
  const f=field as TextField
  if(value!==null&&typeof value!=='string')throw invalid('Invalid address field: '+f)
  const trimmed=typeof value==='string'?value.trim():''
  if(trimmed.length>cap[f]||(!trimmed&&!optionalText.has(f)))throw invalid('Invalid or missing address field: '+f)
  if(f in input && input[f]!==trimmed && input[f]!==(!trimmed?null:trimmed))throw invalid('Conflicting address fields: '+f)
  input[f]=trimmed||null
 }
 if(('lat' in input)!==('lng' in input)||('lat' in input&&!(input.lat===null&&input.lng===null)&&!validDeliveryCoordinates(input.lat,input.lng)))throw invalid('Supply both valid coordinates together or clear both.')
 if(create){
  // Existing ordinary clients historically defaulted country and district.
  if(legacy && !input.district)input.district=input.city
  if(!input.country)input.country='Bangladesh'
  for(const f of ['label','addressLine1','city','district','postalCode'] as const)if(!input[f])throw invalid('Missing required address field: '+f)
 }
 if(!Object.keys(input).length)throw invalid('No address fields were supplied.')
 return input
}
export function addressIntent(raw:unknown):Intent{
 if(!raw||typeof raw!=='object'||Array.isArray(raw))throw invalid('Invalid address operation.')
 const x=raw as Record<string,unknown>
 if(Object.keys(x).some(k=>!['action','addressId','expectedRevision','expectedBookRevision','address','recoverOnly'].includes(k))||('recoverOnly' in x&&typeof x.recoverOnly!=='boolean'))throw invalid('Unknown address operation fields.')
 if(!['create','edit','delete','default'].includes(String(x.action)))throw invalid('Unknown address action.')
 const action=x.action as Action,existing=action!=='create'
 const address=action==='create'||action==='edit'?parseAddressInput(x.address,action==='create'):null
 if(!address && 'address' in x)throw invalid('Do not supply address text for this operation.')
 const id=typeof x.addressId==='string'?x.addressId.trim():''
 if(existing&&(!id||id.length>128||!revisionValid(x.expectedRevision))||!existing&&('addressId' in x||'expectedRevision' in x))throw invalid('Supply the selected address and its reviewed revision.')
 if((action==='delete'||action==='default'||address?.isDefault===true)&&!bookRevisionValid(x.expectedBookRevision))throw invalid('A reviewed address book is required for changing the default or deleting an address.')
 if('expectedBookRevision' in x&&!bookRevisionValid(x.expectedBookRevision))throw invalid('Invalid address-book revision.')
 return {action,addressId:existing?id:null,expectedRevision:existing?x.expectedRevision as string:null,expectedBookRevision:x.expectedBookRevision as string??null,address}
}
function intentHash(i:Intent){return addressDigest([1,i.action,i.addressId,i.expectedRevision,i.expectedBookRevision,i.address?[...addressFields,'lat','lng','isDefault'].map(k=>k in i.address!?[k,i.address![k as keyof AddressInput]]:null):null])}
const auditId=(userId:string,key:string)=>'address-v1-'+addressDigest([userId,key])
export async function priorAddressReceipt(client:Pick<Prisma.TransactionClient,'auditLogs'>,userId:string,key:string,intent:Intent):Promise<Receipt|null>{
 const saved=await client.auditLogs.findUnique({where:{id:auditId(userId,key)},select:{action:true,actorId:true,entityId:true,metadata:true}})
 if(!saved)return null
 let p;try{p=JSON.parse(saved.metadata??'')}catch{}
 if(saved.actorId!==userId||saved.action!=='address_book_filed'||p?.version!==1||typeof p.fingerprint!=='string'||p.data?.addressId!==saved.entityId||!revisionValid(p.data?.revision))throw new AddressBookError(409,'filing_unavailable','Earlier address receipt cannot be verified.')
 if(p.fingerprint!==intentHash(intent))throw new AddressBookError(409,'filing_changed','This key already records another address change.')
 return p.data
}
export const lookupAddressReceipt=(userId:string,key:string,intent:Intent)=>priorAddressReceipt(db,userId,key,intent)
export async function mutateAddress(tx:Prisma.TransactionClient,userId:string,intent:Intent,key:string|null){
 if(key){const receipt=await priorAddressReceipt(tx,userId,key,intent);if(receipt)return {receipt,address:null,replayed:true}}
 const {action,addressId,expectedRevision,expectedBookRevision,address}=intent
 const existing=addressId?await tx.addresses.findFirst({where:{id:addressId,userId}}):null
 if(action!=='create'&&!existing)throw missing()
 if(existing&&expectedRevision&&addressRevision(existing)!==expectedRevision)throw new AddressBookError(409,'address_changed','This saved address changed. Review it again.')
 if(expectedBookRevision){
  const rows=await tx.addresses.findMany({where:{userId}})
  if(addressBookRevision(userId,rows)!==expectedBookRevision)throw new AddressBookError(409,'address_book_changed','Your address book changed. Review the current default and retry.')
 }
 const clearOtherDefaults=async(except?:string)=>tx.addresses.updateMany({where:{userId,isDefault:true,...(except?{id:{not:except}}:{})},data:{isDefault:false,addressRevision:{increment:1}}})
 let row
 if(action==='create'&&address){
  const selected=address.isDefault===true||!await tx.addresses.findFirst({where:{userId,isDefault:true},select:{id:true}})
  if(selected)await clearOtherDefaults()
  row=await tx.addresses.create({data:{userId,label:address.label!,addressLine1:address.addressLine1!,city:address.city!,district:address.district!,postalCode:address.postalCode!,country:address.country!,upazila:address.upazila??null,
   companyName:address.companyName??null,contactName:address.contactName??null,contactPhone:address.contactPhone??null,addressLine2:address.addressLine2??null,
   lat:address.lat??null,lng:address.lng??null,isDefault:selected}})
 }else if(action==='delete'&&existing){
  if(await tx.supplierProfiles.findFirst({where:{userId,warehouseAddressId:existing.id},select:{id:true}}))throw new AddressBookError(409,'warehouse_address_in_use','Change your linked warehouse address before deleting it.')
  row=await tx.addresses.delete({where:{id:existing.id}})
 }else if(existing){
  const defaults=action==='default'||address?.isDefault===true
  if(defaults)await clearOtherDefaults(existing.id)
  const fields:Record<string,unknown>={}
  if(address){
   for(const k of addressFields)if(k in address&&address[k]!==existing[k])fields[k]=address[k]
   const destinationChanged=['addressLine1','addressLine2','city','district','upazila','postalCode','country'].some(k=>k in fields)
   if('lat' in address){if(existing.lat!==address.lat||existing.lng!==address.lng){fields.lat=address.lat;fields.lng=address.lng}}
   else if(destinationChanged&&(existing.lat!==null||existing.lng!==null)){fields.lat=null;fields.lng=null}
  }
  if(defaults&&!existing.isDefault)fields.isDefault=true
  row=Object.keys(fields).length?await tx.addresses.update({where:{id:existing.id},data:{...fields,addressRevision:{increment:1}}}):existing
 }else throw invalid('Invalid address operation.')
 let selected=await tx.addresses.findFirst({where:{userId,isDefault:true},orderBy:{id:'asc'},select:{id:true}})
 if(!selected){const next=await tx.addresses.findFirst({where:{userId},orderBy:[{label:'asc'},{id:'asc'}],select:{id:true}})
  if(next){await tx.addresses.update({where:{id:next.id},data:{isDefault:true,addressRevision:{increment:1}}});selected=next;if(action!=='delete'&&row.id===next.id)row=await tx.addresses.findUniqueOrThrow({where:{id:row.id}})}
 }
 // Keep any actual signed-in buyer profile pointer consistent with the same transaction.
 await tx.buyerProfiles.updateMany({where:{userId},data:{defaultAddressId:selected?.id??null}})
 const receipt={action,addressId:row.id,revision:addressRevision(row),isDefault:action==='delete'?false:row.isDefault,deleted:action==='delete',defaultAddressId:selected?.id??null}
 if(key)await tx.auditLogs.create({data:{id:auditId(userId,key),actorId:userId,action:'address_book_filed',entityType:'addresses',entityId:row.id,metadata:JSON.stringify({version:1,fingerprint:intentHash(intent),data:receipt})}})
 return {receipt,address:action==='delete'?null:row,replayed:false}
}
export function legacyAddressIntent(action:'create'|'edit'|'delete',addressId:string|null,raw:unknown):Intent{
 return {action,addressId,address:action==='delete'?null:parseAddressInput(raw,action==='create',true),expectedRevision:null,expectedBookRevision:null}
}
