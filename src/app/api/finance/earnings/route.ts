import {NextRequest,NextResponse} from 'next/server'
import {db} from '@/lib/db'
import {requireUserType} from '@/lib/auth'
import {earningsPeriod,supplierEarnings} from '@/lib/supplier-earnings'
export async function GET(request:NextRequest){
 const auth=await requireUserType(request,['supplier'])
 const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}})
 if(!auth.authenticated||!auth.user)return reply({error:'Supplier account required'},auth.user?403:401)
 let period:ReturnType<typeof earningsPeriod>
 try{period=earningsPeriod(request.nextUrl.searchParams)}catch{return reply({error:'Invalid earnings period'},400)}
 try{
  const owner=auth.user.id
  const outcome=await db.$transaction(async tx=>{const p=await tx.supplierProfiles.findUnique({where:{userId:owner},select:{id:true}});return p?supplierEarnings(tx,owner,p.id,period):null})
  return outcome?reply({success:true,data:outcome}):reply({error:'Supplier profile required'},403)
 }catch{return reply({error:'Could not read supplier earnings'},500)}
}
