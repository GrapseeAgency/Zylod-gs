import {NextRequest, NextResponse} from 'next/server'
import {GET as readRecordedOrder} from '../route'
import {recordedOrderTimeline} from '@/lib/recorded-order-timeline'

// Project the same scoped order evidence as the native and web order-detail
// clients. In particular, do not reconstruct a carrier history from status.
export async function GET(request:NextRequest, context:{params:Promise<{id:string}>}) {
  const response=await readRecordedOrder(request, context)
  if (!response.ok) return response
  const {data}=await response.json()
  return NextResponse.json({success:true,data:recordedOrderTimeline(data)}, {headers:{'Cache-Control':'private, no-store'}})
}
