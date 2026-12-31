import {NextRequest,NextResponse} from 'next/server'
import {authenticateRequest} from './auth'
import {db} from './db'
import {accountWalletStatement} from './account-wallet-statement'
export async function readWalletStatement(request:NextRequest){
 const h={headers:{'Cache-Control':'private, no-store',Vary:'Authorization, Cookie'}}
 const a=await authenticateRequest(request);if(!a.authenticated||!a.user)return NextResponse.json({error:'Authentication required'},{...h,status:401})
 const {id,userType}=a.user;try{const data=await db.$transaction(tx=>accountWalletStatement(tx,id,userType));return NextResponse.json({success:true,data},h)}
 catch{return NextResponse.json({error:'Wallet statement unavailable'},{...h,status:503})}
}
