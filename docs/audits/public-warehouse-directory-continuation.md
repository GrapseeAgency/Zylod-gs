# Public ship-from directory continuation

A disposable directory with 103 eligible locations reproduced the prior 100-row cap: requesting another numbered page repeated the same first 100. No individual test supplier had more than eight facilities.

GET /api/warehouses preserves the legacy default of 100 rows. For smaller windows use limit (up to 100) and pass pagination.nextCursor back with the same search and district. Numbered pages are also supported. Stable district, creation-time, ID order resolves tied timestamps. A removed or nonmatching cursor yields a restartable 400 rather than repeating results. total is the full matching cohort; allDistrictTotal and districts describe the search before the district filter. The read uses one transaction.

Eight real local HTTP checks in scripts/qa/public-warehouse-directory-smoke.mjs cover all 103 unique eligible rows across pages, tied timestamps, numbered/cursor agreement, filtering and matched facets, withdrawal, honest empty results, and unchanged private stock/reservation boundaries. This is a public directory read, not proof of physical warehouse operations, pickup eligibility, stock at a particular location, or live carrier availability.
