import { createHash } from 'node:crypto'
import type {addresses} from '@prisma/client'

export const addressFields=['label','companyName','contactName','contactPhone','addressLine1','addressLine2','city','district','upazila','postalCode','country'] as const
export type TextField=typeof addressFields[number]
export type AddressInput=Partial<Record<TextField,string|null>> & {isDefault?:boolean;lat?:number|null;lng?:number|null}
const digest=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex')
export const addressRevision=(row:addresses)=>'adr1:'+row.addressRevision+':'+digest([row.id,...addressFields.map(k=>row[k]),row.lat,row.lng,row.isDefault])
export const addressBookRevision=(userId:string,rows:addresses[])=>'book1:'+digest([userId,[...rows].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0).map(a=>[a.id,addressRevision(a)])])
export const addressDigest=(value:unknown)=>digest(value)
export const addressKeyValid=(k:string)=>/^[A-Za-z0-9._:-]{1,128}$/.test(k)
export const revisionValid=(v:unknown):v is string=>typeof v==='string'&&/^adr1:[1-9][0-9]{0,15}:[0-9a-f]{64}$/.test(v)
export const bookRevisionValid=(v:unknown):v is string=>typeof v==='string'&&/^book1:[0-9a-f]{64}$/.test(v)

export function addressDto(row:addresses){
 const {addressRevision:_revision,...rest}=row
 return {...rest,revision:addressRevision(row),company_name:row.companyName,contact_name:row.contactName,contact_phone:row.contactPhone,address_line1:row.addressLine1,address_line2:row.addressLine2,postal_code:row.postalCode,is_default:row.isDefault}
}
