'use client'

import { useId } from 'react'
import { exactNonNegativePurchaseQuantity } from '@/lib/purchase-quantity'
import { useWebLocale } from '@/lib/web-locale'

type ReturnLine = { id: string; quantity: number }

export function inspectedRestockQuantity(value: unknown, physicallyReceivedQuantity: number): number | null {
  const parsed = exactNonNegativePurchaseQuantity(value)
  return parsed !== null && parsed <= physicallyReceivedQuantity ? parsed : null
}

// Preserve the written value while reviewing. Only sellable stock uses the
// hundredth grid; do not round either the physical receipt or the input.
export function inspectedRestockItems(lines: ReturnLine[], draft: Record<string, string>) {
  const items: { returnItemId: string; quantity: number }[] = []
  for (const line of lines) {
    const quantity = inspectedRestockQuantity(draft[line.id], line.quantity)
    if (quantity === null) return null
    items.push({ returnItemId: line.id, quantity })
  }
  return items.length ? items : null
}

export function ReturnRestockInput({ label, receivedQuantity, value, onChange, disabled }: {
  label: string
  receivedQuantity: number
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}) {
  const { t } = useWebLocale(), id = useId()
  const invalid = Boolean(value.trim()) && inspectedRestockQuantity(value, receivedQuantity) === null
  return <div className="space-y-1 min-w-0">
    <label htmlFor={id} className="block text-sm font-medium break-words">{label}</label>
    <input id={id} type="text" inputMode="decimal" autoComplete="off" disabled={disabled}
      value={value} onChange={e => onChange(e.target.value)} aria-invalid={invalid}
      aria-describedby={id+'-help'} className="w-full min-h-11 rounded-md border bg-background px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary aria-invalid:border-destructive" />
    <p id={id+'-help'} className={invalid ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
      {invalid ? t('Enter zero or an exact quantity with up to two decimal places, no more than received.') : t('Enter only the inspected resellable quantity. Zero is valid; no rounding.')}
    </p>
  </div>
}
