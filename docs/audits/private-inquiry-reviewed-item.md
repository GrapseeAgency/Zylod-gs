# Private product inquiries: file the question against the item actually reviewed

A listing-only inquiry could silently record a changed pack without the buyer's selected finish, even though its historical field purported to describe the original question. Product-linked filings now support a selected variantId and an optional expectedItem (the sample-filing shape). The transaction resolves the current store and SKU, compares all reviewed identity and pack fields and records its own snapshot. A change returns 409 inquiry_item_changed before the buyer filing, audit or seller notice. Existing direct-to-store questions do not require a listing.

Buyer and supplier reads keep the original filedProduct and add filedSelection: variant, listing_with_options, listing, or null when unknown. Old stored evidence is not rewritten; no selection is inferred from today's listing. An exact same-key request can reopen its receipt after relabeling or withdrawal. For an old uncertain attempt, recoverOnly:true with its original key and body will not create a question when no prior receipt exists (409 inquiry_receipt_not_found).

The disposable script scripts/qa/private-inquiry-reviewed-item-smoke.mjs compares the original route (QA_INQUIRY_VARIANT_BASELINE=1), reviewed item, and legacy recovery (QA_INQUIRY_RECOVERY=1). No order, payment or external delivery is part of this workflow.
