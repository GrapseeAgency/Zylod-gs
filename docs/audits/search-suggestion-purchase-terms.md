# Search suggestions that respect wholesale purchase terms

On the previous standalone web search page, a real synthetic 12-piece bundle appeared as ৳100 instead of the reachable ৳74.50 per bundle at the two-bundle minimum. A USD listing also appeared as a taka quote.

The public suggestion response now includes the stored currency, unit, pack, MOQ, whether a choice is required, and the eligible price range at MOQ (`purchaseTerms`). The older nominal `basePrice` remains catalog metadata, not a purchase quote. Unsupported purchase bases, non-BDT listings and variants that cannot individually fill MOQ do not produce a displayed price. Filtering/typing never adds to the cart. Cached product names carry no price promise.

The standalone search page, mobile search bar, category-tab search and current Home hero show the eligible MOQ rate/range, actual unit/pack and minimum, or “View terms” when no quote is supportable. An older search response cannot replace a newer query's rows. The Home hero consumes the full public catalog search rather than the lightweight suggestion route and applies the same projection to that data.

Verification: `scripts/qa/search-suggestion-terms-smoke.ts` runs against loopback handlers and a fresh disposable SQLite database. Styled Chromium at 360px (standalone), 320px (mobile), 1280px (category tabs), and both 360px and 1280px (Home hero) showed the actual bundle rate, the eligible option range ৳7.75–৳9.25 excluding the understocked cheap sibling, and no price for split-stock, foreign-currency or unsupported-pack rows. Each surface kept the newer 0.25 kg quote after a deliberately delayed previous response. No live FX, supplier systems, native devices, orders or payments.
