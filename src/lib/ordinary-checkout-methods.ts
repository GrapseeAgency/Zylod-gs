/** Order checkout choices. Wallet funding providers and saved instruments are separate. */
export const ORDINARY_CHECKOUT_METHODS = ['wallet','bank_transfer','mobile_banking','cod'] as const
export type OrdinaryCheckoutMethod = (typeof ORDINARY_CHECKOUT_METHODS)[number]
