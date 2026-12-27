/** Canonical buyer-order history status. A parent order may include multiple
 * independently fulfilled supplier shipments; one cancellation never labels
 * the entire order cancelled if another shipment is still active/delivered. */
export type OrderOverallStatus='pending'|'confirmed'|'packed'|'shipped'|'delivered'|'cancelled'|'returned'|'partial'
export function overallOrderStatus(input:readonly string[]):OrderOverallStatus{
 const statuses=input.map(s=>s.toLowerCase())
 if(!statuses.length)return 'pending'
 for(const final of ['delivered','cancelled','returned'] as const)if(statuses.every(s=>s===final))return final
 if(statuses.some(s=>s==='cancelled'||s==='returned'||s==='delivered'))return 'partial'
 if(statuses.some(s=>s==='shipped'))return 'shipped'
 if(statuses.every(s=>s==='packed'))return 'packed'
 if(statuses.some(s=>s==='confirmed'||s==='packed'))return 'confirmed'
 return 'pending'
}
