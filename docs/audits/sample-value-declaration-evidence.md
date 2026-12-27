# Optional sample shipment value: explicit amount versus absent declaration

The ordinary existing supplier shipment action permits `{action:"ship"}`
without a sample price. The previous handler stamped `valueDeclaredAt`
and `declaredSampleValue=0` on that omitted-input operation even though no
value was supplied. An actual explicit zero and actual omitted value became
indistinguishable in both historical participant reads and persisted audit.
Both pre-change assertions were reproduced via the actual local handlers.

The existing action remains optional for a price. One additive nullable
`sampleOrders.valueExplicitlyDeclared` field distinguishes new records:
- explicit non-negative exact BDT amount (including actual zero): the amount
  and timestamp are recorded, marker true, `valueDeclarationEvidence:"explicit"`,
  `declaredValueStatus:"declared"`;
- omitted amount: marker false, preserve any existing recorded amount and
  timestamp, never stamp a new value or call default zero free.
  `valueDeclarationEvidence:"omitted"`; when no prior value exists,
  `declaredValueStatus:"not_declared"`;
- earlier rows without this marker retain their stored numeric value,
  timestamps and actual audit records. Older shipment handlers could stamp
  either submitted or omitted values identically, so those records are
  `valueDeclarationEvidence:"legacy_unknown"`,
  `declaredValueStatus:"legacy_value"`, rather than reconstructed as an
  explicit declaration. A requested/cancelled record without value evidence
  stays `not_declared`.

The existing buyer/supplier sample reads and mutation acknowledgement expose
the additive evidence label; audit metadata records the actual supplied or
omitted input. A notification mentions declared positive value only when
actually explicitly supplied. Nothing here means the sample was paid, or
changes the existing supplier-recorded shipment and buyer-receipt lifecycle.
No stock is allocated and no order/payment/refund is created.

Actual previous and current app handlers sharing a fresh marked disposable
SQLite database passed **6/6** ordinary
`scripts/qa/sample-value-evidence-smoke.mjs` cases, including genuine
previous-handler optional omission and earlier supplied nonzero value
with unchanged timestamps and amounts. The prior server is optional via
`QA_SAMPLE_VALUE_PREVIOUS_BASE` (separate loopback); the original
handler baseline can be reproduced with `QA_EXPECT_OLD_SAMPLE_VALUE=1`.
Current existing sample lifecycle passed 10/10 using two independent
application processes, plus scoped TypeScript and ESLint.

A copied actual previous disposable database migrated with the single
`ALTER TABLE "sampleOrders" ADD COLUMN "valueExplicitlyDeclared" BOOLEAN`
statement. All original values across 140 tables and 38 rows remained
identical, including all three pre-change sample rows, timestamps and audits.
No historical backfill or inferred price/declaration. Standalone ordinary
workflow QA, not a general launch-runner integration assertion.
