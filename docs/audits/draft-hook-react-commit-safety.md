# React draft hook commit lifecycle correction

Combined web CI identified seven React render-time ref diagnostics in the product review and support filing draft hooks. The hooks now initialize React state directly without reading a ref during render; committed scope/default values are updated in layout effects. The event-time refs, exact account/product/context storage keys, payload comparison, explicit filing preparation and per-scope cleanup remain intact. No lint rule is disabled.

Targeted ESLint and strict TypeScript passed. Existing actual styled Chromium tests were rerun with the corrected hook source, isolated fixture copies and actual loopback handlers:

- Product review: account/product isolation, explicit rating and optional durability, actual PNG and silent video upload HTTP 201 and exact stored bytes, reload/navigation draft retention, valid verified and unverified API badges, public/mobile/desktop actual media, interrupted review response and honest existing-reference HTTP 409, 12 representative reflow checks with unchanged commerce rows.
- Buyer/seller support: exact selected review/order context, separate context blank, interrupted real filing HTTP 201, an actual local terminal status change, reload and exact same key HTTP 200 returning actual resolved status and original open receipt; deliberate new ticket unique key/ID, truthful detail, Bangla account preference and 20 representative responsive checks, with unchanged review and commerce rows.

This verifies the affected components and hooks against disposable actual handlers, not the live environment or a physical device. Full combined CI remains the integrated source gate.
