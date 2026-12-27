/** Commercial programs without a verified funding/reservation contract cannot
 * advertise or issue a payable benefit. Historical rows stay intact for
 * reconciliation. An environment flag alone must never create money. */
export const PLATFORM_DISCOUNT_REASON = 'Platform-funded discounts are paused until discount funding and seller settlement are verified.'
export const COUPON_REASON = 'Coupon use and collection are paused until discount funding and settlement are verified. Existing vouchers are preserved for support review.'
export const REWARD_REASON = 'Money-equivalent rewards are paused until funding and settlement are verified. Existing points and history are preserved.'
export const FLASH_DEAL_REASON = 'Flash and daily price offers are paused until supplier consent, stock allocation and checkout pricing are implemented and verified. Existing deal records are preserved.'
export const GROUP_BUY_REASON = 'New group pools are paused until stock reservations, participation and cancellation terms are verified. Existing commitments are preserved for review.'
export const LIVE_STREAM_REASON = 'Starting a live broadcast is unavailable until a verified streaming service and actual live-state confirmation are connected.'
export function liveBroadcastAvailable(): boolean { return false }
/** A stored flag, URL or viewer counter is not a provider-confirmed live room. */
export function recordedBroadcastPresentation(record:{isLive:boolean;endedAt:Date|null}) {
 return {isLive:false,viewerCount:null,viewerCountMeasured:false,streamUrl:null,playbackUrl:null,broadcastAvailable:false,broadcastState:record.endedAt?'recorded_ended':record.isLive?'unverified_record':'scheduled_record'} as const
}
export function newGroupPoolsAvailable(): boolean { return false }
export function monetaryRewardsAvailable(): boolean { return false }
export function scheduledDealsAvailable(): boolean { return false }
export function platformDiscountsAvailable(): boolean { return false }
export const unavailableProgram = (reason: string) => ({ available: false as const, reason, code: 'OFFER_PROGRAM_UNAVAILABLE' })
