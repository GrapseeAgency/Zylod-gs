# Review the actual catalog purchase basis before filing an RFQ

The prior single and catalog-basket flows could publish a 25 kg bundle after the buyer reviewed a 2.5 kg bundle, with unchanged product and variant identifiers. Both were reproduced using the existing filing endpoint.

A single linked POST /api/rfq or each catalog basket line may now include expectedItem, with the same product, supplier, exact option/SKU, base unit, pack, purchasing unit and selection fields as the sample filing contract. A reviewed write resolves and compares the current listing in the transaction that writes the request, line snapshots and optional filing receipt. A changed item returns 409 rfq_item_changed and creates no RFQ. Unknown historical purchase evidence is never reconstructed. Freeform sourcing requirements do not accept catalog selection by implication.

For any previously keyed filing mode, the original request plus recoverOnly:true is a receipt-only lookup. Without a matching historical receipt it returns 409 rfq_filing_not_found and does not publish a request. A changed original payload under an existing key still conflicts; a true prior receipt is recoverable after a relabel, pack change, withdrawal or closure. The recovery flag is not part of the original intent.

Standalone scripts/qa/rfq-reviewed-item-smoke.mjs exercises the former changed-pack behavior, recover-only lookup for catalog and freeform sourcing baskets, same-ID repack/SKU drift, unsupported raw precision, valid original option selection and no mutation on conflicts. The separate two-process RFQ filing regression remains green. No quote, payment, order, or live data is part of these checks.
