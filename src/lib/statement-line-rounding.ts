import {settleGoodsTicks} from './ordinary-settlement'
type PrintedLine = {id:string;quantity:number;unitPrice:number;total:number}
type PrintedGroup = {id:string;items:PrintedLine[]}
type StoredGroup = {id:string;subtotal:number;campaignDiscount:number;items:{id:string;quantity:number;unitPrice:number;totalPrice:number}[]}
const cents=(n:number)=>Math.round(n*100)
function ticks(n:number):number|null{
  if(!Number.isFinite(n) || n<0 || n>Number.MAX_SAFE_INTEGER/10000)return null
  const fixed=n.toFixed(4),v=Number(fixed.replace('.',''))
  return Number(fixed)===n && Number.isSafeInteger(v) ? v:null
}

/** Statement presentation only. Corroborate each stored amount against both
 * the original displayed line and its separately recorded shipment subtotal
 * (before any recorded shipment campaign). Never re-price from today's listing
 * or introduce a new checkout rounding convention. For data we cannot tie
 * out, no amount is attributed to rounding. */
export function recordedStatementLineRounding(printed:PrintedGroup[],groups:StoredGroup[],exact=false):number|null{
  if(printed.length!==groups.length)return null
  const stored=new Map(groups.map(g=>[g.id,g]))
  if(stored.size!==groups.length || new Set(printed.map(g=>g.id)).size!==printed.length)return null
  let grossTicks=0, printedCents=0
  for(const p of printed){
    const group=stored.get(p.id)
    if(!group || p.items.length!==group.items.length)return null
    const lines=new Map(group.items.map(l=>[l.id,l]))
    if(lines.size!==group.items.length || new Set(p.items.map(l=>l.id)).size!==p.items.length)return null
    let groupTicks=0
    for(const item of p.items){
      const line=lines.get(item.id)
      if(!line || line.quantity!==item.quantity || line.unitPrice!==item.unitPrice)return null
      const raw=ticks(line.totalPrice),shown=cents(item.total)
      if(raw===null || !Number.isSafeInteger(shown) || shown/100!==item.total || shown!==(exact?cents(settleGoodsTicks(raw)):cents(line.totalPrice)))return null
      groupTicks+=raw;printedCents+=shown
      if(!Number.isSafeInteger(groupTicks)||!Number.isSafeInteger(printedCents))return null
    }
    const net=ticks(group.subtotal),discount=ticks(group.campaignDiscount)
    if(net===null || discount===null || groupTicks!==net+discount)return null
    grossTicks+=groupTicks
    if(!Number.isSafeInteger(grossTicks))return null
  }
  const gross=grossTicks/10000
  if(ticks(gross)!==grossTicks)return null
  // Keep the existing statement's whole-poisha presentation of a recorded
  // aggregate; it is not a new rounding rule for order creation or settlement.
  return ((exact?cents(settleGoodsTicks(grossTicks)):cents(gross))-printedCents)/100
}
