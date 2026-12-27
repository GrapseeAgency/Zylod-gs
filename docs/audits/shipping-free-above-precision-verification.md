# Configured shipping waiver: exact goods threshold

A real previous-handler synthetic test (29 HTTP calls) reproduced a configured BDT 0.87 goods-value threshold: the exact public quote waived the 5.25 BDT fee at 0.87, yet actual Buy Now and a two-line selected cart with mathematically identical goods value paid the fee because floating multiplication/sum fell immediately below the boundary.

The quote uses the existing authoritative goods basis. For exact two-place unit BDT price and two-place purchasing qty, multiplication is represented in four-place BDT ticks. Already-calculated minor-unit savings from a historical completed price obligation are subtracted exactly once, as existing order code does. Each supplier's goods are compared to that supplier shipment's configured threshold. This does **not** round the goods to cents before the threshold, change the settlement display, create a discount, alter funding, adjust payment amounts, rewrite historical off-grid prices, or change the existing price/discount order. When a legacy off-grid or otherwise unrepresentable price lacks the exact basis, the caller retains the prior calculation rather than invent a price.

Web estimates use the actual cart/PDP price and qty; for a fraction whose settled two-place display would hide the estimate value, the shipping option displays the exact fractional goods comparison basis and configured threshold. The ordinary pre-order estimate remains subject to authoritative current goods pricing (including existing historical price entitlement, if any) at checkout. A configured waiver is not a carrier booking, real money transfer or guaranteed physical delivery.

## Evidence

- Actual fresh local handlers and synthetic approved suppliers: scripts/qa/shipping-free-above-precision-smoke.mjs, **62 HTTP calls** passed. Exact 0.87 direct and selected cart waived; 0.8699 below still charged and 0.8701 above waived in both order paths; settled BDT order values unchanged by any new rounding policy. Independent seller shipment threshold (not whole-cart amount), old off-grid price retained, existing completed historical pool savings respected before quote, campaign/participant facts and same-key order receipt protected. No successful payment.
- Copied genuine before-fix DB (original kept read-only): **7 actual HTTP calls** passed. The original keyed order's amount, shipping suborder and audit remained intact; its retry returned the recorded prior result, while fresh distinct exact/adjacent orders used the corrected configured rule.
- Existing exact shipment-weight suite, its own fresh DB: **49 actual HTTP calls** re-passed on the combined helper.
- Scoped TypeScript and actual styled isolated buyer components passed: Buy Now and selected cart requested exact goods subtotal 0.87 and showed the waiver; both fit 360/768/1440 CSS widths. Actual 0.8699 and 0.8701 quote queries displayed paid/free respectively, with the explicit fractional estimate basis separate from 2dp payable display. No browser order was placed.
- The guarded test is in the existing production-mode launch runner. Real carrier service, actual settlement and complete release acceptance remain separate.

