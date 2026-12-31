// A legacy true flag without the corresponding recorded contact is not evidence.
export function verifiedRecordedContact(contact:unknown,recorded:unknown):boolean{
 return typeof contact==='string'&&contact.trim().length>0&&recorded===true
}
export function hasVerifiedContact(u:{email?:unknown;phone?:unknown;isEmailVerified?:unknown;isPhoneVerified?:unknown}|null|undefined){
 return !!u&&(verifiedRecordedContact(u.email,u.isEmailVerified)||verifiedRecordedContact(u.phone,u.isPhoneVerified))
}
