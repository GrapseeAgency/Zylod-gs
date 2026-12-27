# Private product and store inquiry filing

The real PDP and existing storefront Ask action use one explicit private
inquiry form, separate from public Q&A, chat and an order/accepted quote.
Product context and a recorded option description are not guessed; the
backend records the actual linked product or store-only request.

Actual styled Chromium with cookie-authenticated local synthetic buyer and
supplier, actual inquiry/product/store APIs and copied SQLite fixture:

- The original 25-piece historical product inquiry remained unchanged. For
  a new filing, an existing approved synthetic listing with edited 50-piece
  current pack was explicitly activated in the disposable fixture only.
  Buyer opened the actual PDP at compact width and used its private inquiry
  action, not public Q&A.
- Intercepted one real committed POST201 response at the loopback browser
  boundary, returning a network failure to the form. The form retained only
  the UUID retry key and SHA-256 body fingerprint in tab-scoped storage
  (not the private subject/message). Reloaded PDP and dialog, re-entered the
  identical inquiry and received real HTTP200 replay with the same key and
  original persisted request ID. The newly saved buyer record showed actual
  50-piece product context. There was exactly one matching inquiry row.
- In a separate browser phase, actual storefront's accessible “Ask this seller
  a question” action submitted its store-only inquiry (HTTP201), navigated
  to buyer history, and showed explicit no-product linkage. No synthetic
  order, shipment, payment, product/variant stock or cart row changed.

Product filing and retry checks passed before a fixture selector missed
the storefront's actual accessible name. Corrected that selector to the
real button name; the separate storefront check exited zero. A pending
warning is shown only after an unresolved attempt, not while the request is
actively sending. Scoped TypeScript and browser bundle checks passed.
This is isolated local browser/handler evidence; no production inquiries,
external messages, payments, or providers were contacted. Physical-device,
cross-browser and full translation acceptance are not claimed.
