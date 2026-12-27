import { RfqContractError } from './rfq-write'
import { inventoryChange, InventoryGridError, inventorySteps } from './inventory-quantity-grid'

function contract<T>(read: () => T): T {
  try { return read() } catch (error) {
    if (!(error instanceof InventoryGridError)) throw error
    if (error.reason === 'insufficient') throw new RfqContractError('Insufficient stock for the exact quoted quantity.', 409, error.available)
    if (error.reason === 'range') throw new RfqContractError('The resulting inventory count is outside the supported range.')
    throw new RfqContractError('The recorded inventory is outside the supported two-decimal stock precision. Reconcile this listing before ordering.')
  }
}

export const stockSteps = (value: number) => contract(() => inventorySteps(value))
export const stockBalance = (value: number) => stockSteps(value) / 100
export const stockChange = (before: number, difference: number) => contract(() => inventoryChange(before, difference))
