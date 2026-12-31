import {createHash,randomUUID} from 'node:crypto'
import {Prisma,type profileAvatarFilings} from '@prisma/client'
import sharp from 'sharp'
import {z} from 'zod'
type Tx=Pick<Prisma.TransactionClient,'users'|'profileAvatarState'|'profileAvatarFilings'|'auditLogs'>
export class AvatarProblem extends Error{constructor(readonly status:number,readonly code:string){super(code)}}
export const photoTypes=['image/jpeg','image/png','image/webp','image/gif'] as const
export const maxUpload=10*1024*1024
const maxBody=maxUpload+64*1024
const publicPath=(id:string)=>'/api/public/avatars/'+id
const metadata={userId:true,revision:true,assetId:true,width:true,height:true,byteLength:true} as const
const expected=z.object({expectedRevision:z.number().int().min(0).max(2_147_483_646),expectedAvatarUrl:z.string().min(1).max(2048).nullable()})
export const removal=expected.extend({removeReviewedPhoto:z.literal(true)}).strict()
type Basis=z.infer<typeof expected>
type Source={digest:string;raw:Buffer;declared:string}
type Image={bytes:Buffer;width:number;height:number}
export function avatarKey(k:string|null,needed=false){if(!k&&!needed)return null;if(!k)throw new AvatarProblem(428,'REVIEW_AVATAR_WITH_ORIGINAL_KEY');if(!/^[a-zA-Z0-9_-]{16,100}$/.test(k))throw new AvatarProblem(400,'INVALID_AVATAR_KEY');return k}
export async function parseUpload(req:Request){
 const type=req.headers.get('content-type')??'',len=req.headers.get('content-length')
 if(!/^multipart\/form-data;/i.test(type))throw new AvatarProblem(415,'MULTIPART_PHOTO_REQUIRED')
 if(len!==null&&(!/^\d+$/.test(len)||+len>maxBody))throw new AvatarProblem(413,'AVATAR_TOO_LARGE')
 const reader=req.body?.getReader();if(!reader)throw new AvatarProblem(422,'REVIEW_PUBLIC_AVATAR')
 let total=0;const chunks:Buffer[]=[];try{while(true){const r=await reader.read();if(r.done)break;total+=r.value.byteLength;if(total>maxBody){await reader.cancel();throw new AvatarProblem(413,'AVATAR_TOO_LARGE')}chunks.push(Buffer.from(r.value))}}finally{reader.releaseLock()}
 let f:FormData;try{f=await new Response(new Uint8Array(Buffer.concat(chunks,total)),{headers:{'Content-Type':type}}).formData()}catch{throw new AvatarProblem(422,'REVIEW_PUBLIC_AVATAR')}
 const names=['photo','expectedRevision','expectedAvatarUrl','publishAsPublicAvatar'];if([...f.keys()].length!==4||names.some(k=>f.getAll(k).length!==1)||f.get('publishAsPublicAvatar')!=='true')throw new AvatarProblem(422,'REVIEW_PUBLIC_AVATAR')
 const rev=f.get('expectedRevision'),url=f.get('expectedAvatarUrl'),file=f.get('photo');if(typeof rev!=='string'||!/^\d{1,10}$/.test(rev)||typeof url!=='string'||!file||typeof file==='string')throw new AvatarProblem(422,'REVIEW_PUBLIC_AVATAR')
 const b=expected.safeParse({expectedRevision:+rev,expectedAvatarUrl:url===''?null:url});if(!b.success)throw new AvatarProblem(422,'REVIEW_PUBLIC_AVATAR')
 if(file.size<1||file.size>maxUpload)throw new AvatarProblem(413,'AVATAR_TOO_LARGE');if(!photoTypes.some(x=>x===file.type))throw new AvatarProblem(415,'UNSUPPORTED_AVATAR_IMAGE')
 const raw=Buffer.from(await file.arrayBuffer());return {basis:b.data,source:{raw,digest:createHash('sha256').update(raw).digest('hex'),declared:file.type}}
}
export async function normaliseAvatar(s:Source):Promise<Image>{try{
 const input=sharp(s.raw,{limitInputPixels:24_000_000,failOn:'error'}),m=await input.metadata()
 if(!m.width||!m.height||!['jpeg','png','webp','gif'].includes(m.format??'')||s.declared!=='image/'+m.format)throw new AvatarProblem(415,'UNSUPPORTED_AVATAR_IMAGE')
 if((m.pages??1)!==1)throw new AvatarProblem(422,'STATIC_AVATAR_REQUIRED')
 const out=await input.rotate().resize({width:1024,height:1024,fit:'inside',withoutEnlargement:true}).flatten({background:'#ffffff'}).jpeg({quality:82,mozjpeg:true}).toBuffer({resolveWithObject:true})
 if(!out.info.width||!out.info.height||out.data.length>1024*1024)throw new AvatarProblem(422,'STATIC_AVATAR_REQUIRED')
 return {bytes:out.data,width:out.info.width,height:out.info.height}
}catch(e){if(e instanceof AvatarProblem)throw e;throw new AvatarProblem(422,'AVATAR_IMAGE_COULD_NOT_BE_READ')}}
function receipt(f:profileAvatarFilings){return {id:f.id,ownerId:f.userId,operation:f.operation,previous:{revision:f.previousRevision,avatarUrl:f.previousAvatarUrl},result:{revision:f.resultRevision,avatarUrl:f.resultAvatarUrl},
 submittedSha256:f.submittedDigest,image:f.width&&f.height&&f.byteLength?{mimeType:'image/jpeg',width:f.width,height:f.height,byteLength:f.byteLength,metadataRetained:false}:null,retiredPrevious:f.retiredPrevious,
 filedAt:f.filedAt.toISOString(),source:'owner_reviewed_avatar_change',publicAtFiling:f.operation==='replace',privateAttachment:false}}
export async function avatarRead(tx:Tx,user:string,key:string|null){
 if(key){const f=await tx.profileAvatarFilings.findUnique({where:{userId_requestKey:{userId:user,requestKey:key}}});if(!f)throw new AvatarProblem(404,'AVATAR_FILING_NOT_FOUND');return receipt(f)}
 const owner=await tx.users.findUnique({where:{id:user},select:{avatarUrl:true}});if(!owner)throw new AvatarProblem(404,'PROFILE_NOT_FOUND')
 const state=await tx.profileAvatarState.findUnique({where:{userId:user},select:metadata}),managed=!!(state?.assetId&&owner.avatarUrl===publicPath(state.assetId))
 return {ownerId:user,revision:state?.revision??0,avatarUrl:owner.avatarUrl,source:managed?'managed_public_avatar':owner.avatarUrl?'legacy_reference':'none',hasCurrentPhoto:!!owner.avatarUrl,publicPhoto:managed?true:owner.avatarUrl?null:false,
 image:managed?{mimeType:'image/jpeg',width:state!.width,height:state!.height,byteLength:state!.byteLength,metadataRetained:false}:null,currentManagedBytesRevocable:managed,
 upload:{inputMaxBytes:maxUpload,acceptedMimeTypes:photoTypes,animatedSupported:false,outputMimeType:'image/jpeg',maximumEdge:1024}}
}
export async function earlier(tx:Tx,user:string,key:string,operation:'replace'|'remove',basis:Basis,digest:string|null){
 const f=await tx.profileAvatarFilings.findUnique({where:{userId_requestKey:{userId:user,requestKey:key}}});if(!f)return null
 if(f.operation!==operation||f.previousRevision!==basis.expectedRevision||f.previousAvatarUrl!==basis.expectedAvatarUrl||f.submittedDigest!==digest)throw new AvatarProblem(409,'AVATAR_INTENT_CHANGED')
 return {created:false,data:receipt(f)}
}
export async function fileAvatar(tx:Tx,user:string,key:string,operation:'replace'|'remove',basis:Basis,digest:string|null,image:Image|null){
 const prior=await earlier(tx,user,key,operation,basis,digest);if(prior)return prior
 const owner=await tx.users.findUnique({where:{id:user},select:{avatarUrl:true}});if(!owner)throw new AvatarProblem(404,'PROFILE_NOT_FOUND')
 const state=await tx.profileAvatarState.findUnique({where:{userId:user},select:metadata});if((state?.revision??0)!==basis.expectedRevision||owner.avatarUrl!==basis.expectedAvatarUrl)throw new AvatarProblem(409,'AVATAR_CHANGED')
 if(operation==='remove'&&owner.avatarUrl===null)throw new AvatarProblem(409,'NO_AVATAR_TO_REMOVE')
 if(operation==='replace'&&!image)throw new AvatarProblem(422,'REVIEW_PUBLIC_AVATAR')
 const revision=basis.expectedRevision+1,asset=operation==='replace'?randomUUID():null,url=asset?publicPath(asset):null
 const update={revision,assetId:asset,jpeg:image?new Uint8Array(image.bytes):null,width:image?.width??null,height:image?.height??null,byteLength:image?.bytes.length??null}
 if(state){const x=await tx.profileAvatarState.updateMany({where:{userId:user,revision:basis.expectedRevision},data:update});if(x.count!==1)throw new AvatarProblem(409,'AVATAR_CHANGED')}
 else await tx.profileAvatarState.create({data:{userId:user,...update}})
 const changed=await tx.users.updateMany({where:{id:user,avatarUrl:basis.expectedAvatarUrl},data:{avatarUrl:url}});if(changed.count!==1)throw new AvatarProblem(409,'AVATAR_CHANGED')
 const f=await tx.profileAvatarFilings.create({data:{userId:user,requestKey:key,operation,previousRevision:basis.expectedRevision,previousAvatarUrl:basis.expectedAvatarUrl,submittedDigest:digest,resultRevision:revision,resultAvatarUrl:url,width:update.width,height:update.height,byteLength:update.byteLength,
 retiredPrevious:!owner.avatarUrl?'no_previous_photo':state?.assetId&&owner.avatarUrl===publicPath(state.assetId)?'managed_public_copy_revoked':'legacy_reference_unlinked'}})
 await tx.auditLogs.create({data:{actorId:user,action:'profile_avatar_'+(operation==='replace'?'published':'removed'),entityType:'profileAvatarFilings',entityId:f.id,metadata:JSON.stringify({operation,revision})}})
 return {created:true,data:receipt(f)}
}
export async function publishedAvatar(tx:Tx,id:string){
 if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))return null
 const s=await tx.profileAvatarState.findUnique({where:{assetId:id},select:{userId:true,byteLength:true,jpeg:true}});if(!s?.jpeg||!s.byteLength||s.jpeg.byteLength!==s.byteLength)return null
 if(!await tx.users.findFirst({where:{id:s.userId,avatarUrl:publicPath(id),accountStatus:'active'},select:{id:true}}))return null
 return s.jpeg
}
