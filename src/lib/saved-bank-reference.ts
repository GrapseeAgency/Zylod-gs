// Saved settings are distinct from an order's receiving instructions or a filed withdrawal.
type Entry = { id:string; label:string; accountNumber:string; holderName:string|null;
  cardNetwork:string|null; expiry:string|null; isDefault:boolean; createdAt:Date }
const recorded = (v:string|null) => v?.trim() && !/^n\/a$/i.test(v.trim()) ? v.trim() : null
export const referenceLimits = {bankName:160,accountNumber:80,accountHolderName:160,branchName:160,routingNumber:80} as const
type Fields = Record<keyof typeof referenceLimits,string>
export function parseBankReference(raw:unknown):(Fields & {isDefault:boolean})|null {
  if (!raw || typeof raw!=='object' || Array.isArray(raw)) return null
  const v=raw as Record<string,unknown>, fields={} as Fields
  for(const k of Object.keys(referenceLimits) as (keyof Fields)[]) {
    const input=v[k]??''
    if(typeof input!=='string'||input.trim().length>referenceLimits[k]||/[\u0000-\u001f\u007f]/u.test(input))return null
    fields[k]=input.trim()
  }
  if(!fields.bankName||!fields.accountNumber||!fields.accountHolderName||/[*•]/.test(fields.accountNumber)||
    (v.isDefault!=null && typeof v.isDefault!=='boolean'))return null
  return {...fields,isDefault:v.isDefault===true}
}
export function bankReference(row:Entry){
  const number=row.accountNumber.trim().replace(/[ -]/g,'')
  const suffix=number.length>4?number.slice(-4):null
  return {id:row.id,bankName:recorded(row.label),accountHolderName:recorded(row.holderName),
    accountNumber:suffix?'•••• '+suffix:null,last4:suffix,branchName:recorded(row.cardNetwork),routingNumber:recorded(row.expiry),
    isDefault:row.isDefault,verified:false,verification:'not_recorded' as const,settlementAuthorized:false,usableForCheckout:false,
    createdAt:row.createdAt.toISOString()}
}
