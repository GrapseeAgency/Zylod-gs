/**
 * Task 87 — the shipping-address history rail.
 *
 * `addresses` rows are user-deletable, and orders.shippingAddressId is a
 * SetNull FK. Without a snapshot, deleting an address book entry would
 * silently rewrite a REAL order's shipping history (courier disputes,
 * returns and invoice PDFs all read it). Every order-creation path
 * (POST /api/orders, POST /api/orders/create-direct, POST
 * /api/rfq/[id]/convert-order) stores this immutable copy at order time;
 * the order-detail read falls back to it when the live relation is gone.
 */
import type { addresses } from '@prisma/client'
import {validDeliveryCoordinates} from './delivery-position'

/** The address fields an order needs to remember, frozen as JSON text. */
export function buildAddressSnapshot(a: addresses): string {
  return JSON.stringify({
    label: a.label,
    companyName: a.companyName,
    contactName: a.contactName,
    contactPhone: a.contactPhone,
    addressLine1: a.addressLine1,
    addressLine2: a.addressLine2,
    city: a.city,
    district: a.district,
    ...(a.upazila?{upazila:a.upazila}:{}),
    postalCode: a.postalCode,
    country: a.country,
    ...(validDeliveryCoordinates(a.lat,a.lng)?{mapCoordinates:{lat:a.lat,lng:a.lng}}:{}),
    capturedAt: new Date().toISOString(),
  })
}

/** Honest parse — a corrupt/missing snapshot yields null, never fabricated fields. */
export function parseAddressSnapshot(raw: string | null | undefined): Record<string, string | null> | null {
  if (!raw) return null
  try {
    const p = JSON.parse(raw)
    if (!p || typeof p !== 'object') return null
    return p
  } catch {
    return null
  }
}

/** Only the immutable order-time destination is a delivery position. Old
 * snapshots without coordinates cannot be repaired from a mutable address
 * book entry. Existing textual commercial documents stay unchanged. */
export function recordedDeliveryDestination(raw:string|null|undefined){
 if(!raw)return null
 try{
  const value=JSON.parse(raw)
  const map=value?.mapCoordinates
  if(!validDeliveryCoordinates(map?.lat,map?.lng)||typeof value.addressLine1!=='string'||typeof value.city!=='string'||typeof value.district!=='string'||typeof value.label!=='string')return null
  return {lat:map.lat as number,lng:map.lng as number,label:value.label as string,city:value.city as string,district:value.district as string,addressLine1:value.addressLine1 as string}
 }catch{return null}
}
