'use client'
import React from 'react'
import { ServiceStatusPage } from '@/components/pages/service-status-page'

// Both entry points now show the same measured process/database status.
// Unknown observations never receive synthetic latency or uptime values.
export function ServerDiagnosticsPage() {
  return <ServiceStatusPage backPage="error-500" backLabel="Back to error status"/>
}
export default ServerDiagnosticsPage
