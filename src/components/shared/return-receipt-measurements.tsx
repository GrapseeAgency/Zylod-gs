'use client'

import type { ReceiptMeasurementView } from '@/lib/return-receipt-measurements'
import { useWebLocale } from '@/lib/web-locale'
import { formatSettlementBdt } from '@/lib/settlement-display'
import {recordedPurchaseBasisLabel} from '@/lib/recorded-purchase-basis'

// Line count and stock valuation are not quantities or a refund. The verified
// persisted line declaration is the only source of physical/restock amounts.
export type ReturnReceiptMeasurements = Partial<ReceiptMeasurementView> & {
  itemsRestored: number
  restoredValue: number
}

export function ReturnReceiptFacts({ receipt, lines = [] }: {
  receipt: ReturnReceiptMeasurements
  lines?: { id: string; productName?: string | null }[]
}) {
  const { t } = useWebLocale()
  const recorded = receipt.measurementEvidence === 'recorded' && Array.isArray(receipt.lineMeasurements) && receipt.lineMeasurements.length > 0
  return <div className="min-w-0 space-y-2 text-sm text-foreground" data-testid="return-receipt-facts">
    <p className="text-xs">{receipt.itemsRestored} {t('line(s) with resellable stock restored')}</p>
    <p className="text-xs text-muted-foreground">{t('Recorded stock valuation (not a refund)')}: <span className="font-medium text-foreground">{formatSettlementBdt(receipt.restoredValue)}</span></p>
    {recorded ? <ul className="space-y-2">
      {receipt.lineMeasurements!.map(line => {
        const basis = recordedPurchaseBasisLabel(line.purchaseBasis)
        const name = lines.find(item => item.id === line.returnItemId)?.productName
        return <li key={line.returnItemId} className="min-w-0 rounded-md border border-border bg-background p-2 text-xs space-y-1" data-receipt-line={line.returnItemId}>
          <p className="font-medium break-words">{name || `${t('Order line')} #${line.orderItemId.slice(-8).toUpperCase()}`}</p>
          <dl className="grid grid-cols-1 gap-1 sm:grid-cols-2">
            <div><dt className="text-muted-foreground">{t('Physically received')}</dt><dd className="font-medium break-words">{line.receivedQuantity}{basis ? ` ${basis}` : ''}</dd></div>
            <div><dt className="text-muted-foreground">{t('Inspected resellable')}</dt><dd className="font-medium break-words">{line.resellableQuantity}{basis ? ` ${basis}` : ''}</dd></div>
          </dl>
          {!basis && <p className="text-muted-foreground">{t('Original purchasing unit is not verified in the saved order record.')}</p>}
        </li>
      })}
    </ul> : <p className="text-xs text-muted-foreground">{t('Historical receipt: exact physical and resellable line quantities are not available.')}</p>}
  </div>
}
