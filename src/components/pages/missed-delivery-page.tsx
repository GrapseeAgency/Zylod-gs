'use client'

import React from 'react'
import {RescheduleDeliveryPage} from './reschedule-delivery-page'

/** The missed-delivery entry uses the same request and recorded history as the
 * ordinary reschedule path. Entering it is not proof of a failed courier attempt. */
export function MissedDeliveryPage(props:{pageParams?:Record<string,string>}) {
  return <RescheduleDeliveryPage {...props} missed/>
}
export default MissedDeliveryPage
