/** Existing five-minute delivery freshness boundary. A connection state is
 * independent of whether the assigned driver has sent a recent position. */
export const DELIVERY_POSITION_FRESH_MS=5*60*1000
export const terminalDeliveryStatuses=['delivered','cancelled','returned']
export type DeliveryPositionState='waiting_for_position'|'fresh'|'stale'
export function validDeliveryCoordinates(lat:unknown,lng:unknown):lat is number{
 return typeof lat==='number'&&Number.isFinite(lat)&&lat>=-90&&lat<=90&&typeof lng==='number'&&Number.isFinite(lng)&&lng>=-180&&lng<=180
}
export function deliveryPositionState(recordedAt:string|null|undefined,now=Date.now()):DeliveryPositionState{
 if(!recordedAt)return 'waiting_for_position'
 const t=new Date(recordedAt).getTime()
 if(!Number.isFinite(t)||t>now)return 'waiting_for_position'
 return now-t>DELIVERY_POSITION_FRESH_MS?'stale':'fresh'
}
