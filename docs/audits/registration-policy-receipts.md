# Version-bound registration acknowledgments

The native registration client can submit an explicit acknowledgment of the two policies it actually displayed. This describes recorded behavior, not a legal determination or a statement that a document is translated.

* Read the published `/api/legal/terms_of_service` and `/api/legal/privacy_policy`. Each `data.document` includes its opaque `revisionId`; use its existing title/content fields, without inventing a missing translation. A missing or parked publication still returns 404.
* Send `registrationConsent: {accepted: true, uiLanguage: "bn-BD" | "en", terms: {id, version, revisionId}, privacy: {id, version, revisionId}}` to the ordinary register endpoint. Interface language is not the language of either policy.
* The 201 response includes top-level `registrationConsent: {id, acceptedAt, uiLanguage, terms, privacy}`. Record references are validated in the same database transaction as the profile, account and acknowledgment. Preserve a locally unconfirmed state when there is no receipt.
* Malformed/declined acknowledgment: 400 `REGISTRATION_CONSENT_INVALID`. Changed reviewed document: 409 `REGISTRATION_POLICIES_CHANGED`. Missing/unpublished document: 503 `REGISTRATION_POLICIES_UNAVAILABLE`. Fetch and show published documents again; never auto-accept a new revision.
* Existing clients without the property remain compatible. They create no acknowledgment. No existing person is backfilled and no document is published by this change.

After an interrupted response, sign in normally, then GET `/api/profile/registration-consent` with the current session. The result is `data.registrationConsent` in the original shape or null for an unrecorded legacy account. Adding `?document=terms` or `?document=privacy` returns `data.document` for the exact acknowledged revision rather than the current publication; unrecorded accounts receive 404 for this request. It never creates an additional account or receipt.

The schema upgrade was rehearsed against a disposable fixture built from the pre-change Prisma schema: 142 historical tables and all 44 synthetic rows remained unchanged, with no acknowledgment backfill.

Apply the two additive Prisma tables using the normal schema rollout before enabling this client. Immutable revision snapshots are deduplicated; historical accepted text survives edits/deletion of the current public document. No production rollout or external delivery was tested. The guarded loopback check is `scripts/qa/registration-policy-receipt-smoke.mjs`.
