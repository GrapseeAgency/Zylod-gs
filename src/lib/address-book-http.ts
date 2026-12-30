import {NextRequest,NextResponse} from 'next/server'
import {Prisma} from '@prisma/client'
import {db} from './db'
import {authenticateRequest,requireUserType} from './auth'
import {checkRateLimit,rateLimitResponse} from './rate-limit'
import {checkoutTransaction,isCheckoutBusy} from './checkout-write'
import {addressBookRevision,addressDto,addressKeyValid} from './address-book-version'
import {AddressBookError,addressIntent,lookupAddressReceipt,legacyAddressIntent,mutateAddress} from './address-book-mutation'

const headers={'Cache-Control':'private, no-store'}
function errorResponse(error:unknown){
 if(error instanceof AddressBookError)return NextResponse.json({error:error.message,code:error.code},{status:error.status,headers})
 if(isCheckoutBusy(error))return NextResponse.json({error:'Address book temporarily busy.',code:'address_book_busy'},{status:503,headers:{...headers,'Retry-After':'2'}})
 console.error('Address book request failed:',error instanceof Error?error.name:'unknown error')
 return NextResponse.json({error:'Unable to read or update the address book.'},{status:500,headers})
}
async function actor(request:NextRequest,profile:boolean){
 const auth=profile?await authenticateRequest(request):await requireUserType(request,['buyer','supplier','admin'])
 if(!auth.authenticated || !auth.user)throw new AddressBookError(401,'sign_in_required','Sign in to use your address book.')
 return auth.user.id
}
export async function listAddresses(request:NextRequest,profile=false,id?:string){
 try{
  const userId=await actor(request,profile)
  if(id){const row=await db.addresses.findFirst({where:{id,userId}})
   if(!row)throw new AddressBookError(404,'address_not_found','Address not found.')
   return NextResponse.json({success:true,data:addressDto(row)},{headers})}
  const rows=await db.addresses.findMany({where:{userId},orderBy:[{isDefault:'desc'},{label:'asc'},{id:'asc'}]})
  return NextResponse.json({success:true,data:rows.map(addressDto),bookRevision:addressBookRevision(userId,rows)},{headers})
 }catch(error){return errorResponse(error)}
}
export async function legacyAddressWrite(request:NextRequest,action:'create'|'edit'|'delete',id:string|null,profile=false){
 try{
  const userId=await actor(request,profile)
  const limit=checkRateLimit(request,profile?(action==='create'?'profile-addresses-post':'profile-addresses-write'):(action==='create'?'addresses-post':'addresses-item-write'),action==='create'?20:30,60_000)
  if(!limit.ok)return rateLimitResponse(limit)
  const raw=action==='delete'?null:await request.json().catch(()=>null)
  if(profile && action==='create' && !(typeof raw?.district==='string' && raw.district.trim()))throw new AddressBookError(400,'invalid_address','District is required.')
  const intent=legacyAddressIntent(action,id,raw)
  const saved=await checkoutTransaction(false,tx=>mutateAddress(tx,userId,intent,null))
  return NextResponse.json({success:true,data:saved.address?addressDto(saved.address):{id,deleted:true}},{status:action==='create'?201:200,headers})
 }catch(error){return errorResponse(error)}
}
export async function fileAddress(request:NextRequest){
 try{
  const userId=await actor(request,false),k=request.headers.get('Idempotency-Key')
  if(!k || !addressKeyValid(k))throw new AddressBookError(400,'invalid_address','An original address filing key is required.')
  const raw=await request.json().catch(()=>null),intent=addressIntent(raw)
  const lookup=checkRateLimit(request,'address-book-receipt',120,60_000);if(!lookup.ok)return rateLimitResponse(lookup)
  const historical=await lookupAddressReceipt(userId,k,intent)
  if(historical)return NextResponse.json({success:true,data:historical,replayed:true},{headers})
  if(raw.recoverOnly===true)throw new AddressBookError(409,'filing_not_found','No receipt exists for this address operation.')
  const limit=checkRateLimit(request,'address-book-filing',30,60_000);if(!limit.ok)return rateLimitResponse(limit)
  try{
   const saved=await checkoutTransaction(true,tx=>mutateAddress(tx,userId,intent,k))
   return NextResponse.json({success:true,data:saved.receipt,replayed:saved.replayed},{status:!saved.replayed&&intent.action==='create'?201:200,headers})
  }catch(error){
   if(isCheckoutBusy(error)||(error instanceof Prisma.PrismaClientKnownRequestError && error.code==='P2002')){
    const receipt=await lookupAddressReceipt(userId,k,intent)
    if(receipt)return NextResponse.json({success:true,data:receipt,replayed:true},{headers})
   }
   throw error
  }
 }catch(error){return errorResponse(error)}
}
