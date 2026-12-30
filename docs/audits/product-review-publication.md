# Public review archive versus the buyer's own filing

A published product's detailed reviews and compact review list both showed its actual review. On withdrawing approval, the ordinary product page returned 404 but both review lists still served that review. This was observed in the ordinary catalog lifecycle on a disposable fixture.

Both public windows now use the same publication rule as the product page: active and approved for shoppers, with ownership-based supplier and administrator preview. Visibility and the selected reviews are read inside one database transaction. Current-user-specific preview is not publicly cacheable. This is a presentation rule, not a retroactive rewrite: the buyer can still read their own historical root and recover the exact filing receipt. It does not change delivered-order feedback, supplier operations or review-write eligibility.

Verified through actual loopback HTTP for active, unapproved, inactive and republished catalog states. Both public lists, the product page, supplier preview, buyer's own root, exact receipt and unchanged underlying review were checked. Two-process root-filing/receipt regressions also passed. No real catalog, customer, moderation or deployment change.
