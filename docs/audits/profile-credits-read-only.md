# Ordinary buyer profile credit read has no wallet initialization side effect

The existing `GET /api/profile/credits` returned zero credit and empty
history for a newly registered buyer, but initialized a persistent zero
wallet as part of that read. Two normal parallel requests using two
independent actual application processes on the same new disposable account
reproduced a 200/500 collision while inserting the one unique wallet record.
No transactions, payments or actual monetary events existed.

The missing-wallet case now projects the same existing zero result:
`{balance:0,totalEarned:0,totalUsed:0,currency:"BDT",history:[]}`
without creating any wallet, transaction or account state. Existing wallet
balance and all prior history/read arithmetic are unchanged. The explicit
`POST /api/wallet` still initializes the wallet through its original
write-side logic; existing top-up/credit/settlement paths are untouched.
The profile credit read never returned a wallet identity, so its shape and
consumer contract remain unchanged.

`scripts/qa/profile-credits-read-smoke.mjs` uses real handlers over loopback
and an explicitly fresh disposable SQLite database, including two actual
processes when `QA_PROFILE_CREDITS_SECONDARY_BASE` is provided. Previous
handler baseline2 passed (actual 200,500), corrected **4/4** passed (actual
200,200, no wallet row; repeat read; existing explicit write initialization;
unchanged current stored historical balance and ledger values). The last
case explicitly seeds two isolated historical ledger rows solely to compare
read behavior and confirm no persistent read mutation. No actual funds,
provider, payment, top-up or transfer was made. Scoped TypeScript and ESLint
passed. Standalone ordinary workflow QA, not a change to the launch runner.
