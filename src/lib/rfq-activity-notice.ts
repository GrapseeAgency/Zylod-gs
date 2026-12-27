import { broadcastToRoom } from '@/lib/realtime-broadcast'

type SharedActivity = 'rfq:new-quote' | 'rfq:quote-accepted' | 'rfq:quote-rejected' | 'rfq:converted'

/** Shared request activity is a refresh signal, not a particular supplier's
 * bid or the eventual purchase receipt. Exact terms remain on participant
 * quote/order detail; the fulfilling supplier has its own order feed. */
export function broadcastRfqActivity(rfqId:string, event:SharedActivity) {
  return broadcastToRoom('rfq:'+rfqId, event, {rfqId})
}
