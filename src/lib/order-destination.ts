import {parseAddressSnapshot} from './addresses'
import {validDeliveryCoordinates} from './delivery-position'

/** Address-book edits can never establish where a prior order was sent.
 * Only expose the identifying fields actually captured for this order. */
export function recordedOrderDestination(raw:string|null|undefined,addressId:string|null){
  const s=parseAddressSnapshot(raw)
  if(!s || Array.isArray(s)) return null
  const text=(key:string)=>typeof s[key]==='string' && s[key]?.trim() ? s[key] : null
  if(!['addressLine1','addressLine2','city','district','postalCode','country'].some(key=>text(key)))return null
  const coords:unknown=s.mapCoordinates
  const pin=coords && typeof coords==='object' && 'lat' in coords && 'lng' in coords && validDeliveryCoordinates(coords.lat,coords.lng)
    ? {lat:coords.lat as number,lng:coords.lng as number} : null
  return {id:addressId,label:text('label'),companyName:text('companyName'),contactName:text('contactName'),contactPhone:text('contactPhone'),
    addressLine1:text('addressLine1'),addressLine2:text('addressLine2'),city:text('city'),district:text('district'),upazila:text('upazila'),postalCode:text('postalCode'),country:text('country'),
    lat:pin?.lat??null,lng:pin?.lng??null,fromSnapshot:true}
}
