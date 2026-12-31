#!/usr/bin/env bash
# Runs only against newly created disposable DBs and private media directories.
# Prerequisite: production web build and matching generated Prisma client.
set -Eeuo pipefail
root="$(mktemp -d "${RUNNER_TEMP:-/tmp}/zylod-launch-XXXXXX")"
export ZYLOD_QA_DISPOSABLE_DB=1 NEXT_TELEMETRY_DISABLED=1 QA_BASE=http://127.0.0.1:3147
export ADMIN_BOOTSTRAP_SECRET="$(openssl rand -hex 32)"
export DELIVERY_SOCKET_URL=http://127.0.0.1:3148
export ZYLOD_EXPECTED_WEB_COMMIT="${GITHUB_SHA:-$(git rev-parse HEAD)}"
expected_commit="$ZYLOD_EXPECTED_WEB_COMMIT"
unset AUTH_EMAIL_URL AUTH_EMAIL_TOKEN AUTH_SMS_URL AUTH_SMS_TOKEN ZYLOD_AUTH_FIXTURE_MODE OSRM_BASE_URL
server=""
stop_server() { if [[ -n "$server" ]]; then kill "$server" 2>/dev/null || true; wait "$server" || true; server=""; fi; }
trap stop_server EXIT
start_server() {
  local label="$1" endpoint="$2"
  ./node_modules/.bin/next start -H 127.0.0.1 -p 3147 > "$root/$label.log" 2>&1 & server=$!
  for i in $(seq 1 45); do
    if curl -fsS --max-time 6 "$QA_BASE$endpoint" >/dev/null 2>&1; then return; fi
    sleep 1
  done
  tail -40 "$root/$label.log"
  echo "Candidate did not pass $endpoint ($label)" >&2
  exit 1
}
run() {
  local test="$1"
  export DATABASE_URL="file:$root/$test.db" KYC_PRIVATE_DIR="$root/$test-media"
  mkdir -p -m 700 "$KYC_PRIVATE_DIR"
  # Real synthetic product-media uploads must never use an unreviewed
  # deployment volume or leave uploaded fixture files in the checkout.
  export PRODUCT_MEDIA_UPLOAD_DIR="$root/$test-product-media"
  mkdir -p -m 700 "$PRODUCT_MEDIA_UPLOAD_DIR"
  bunx prisma db push --skip-generate
  unset QA_EXPECT_BOOT_SENTINEL ZYLOD_DISPOSABLE_FINANCE_TEST PAYMENT_WEBHOOK_SECRET
  if [[ "$test" == launch-health ]]; then
    export QA_EXPECT_BOOT_SENTINEL=1
    # Empty catalog + one independent synthetic account: restart must never
    # erase the account or create demo inventory.
    node --input-type=module -e "import {PrismaClient} from '@prisma/client'; const p=new PrismaClient();try{await p.users.create({data:{userType:'buyer',authProvider:'email',email:'preserve@example.invalid'}})}finally{await p.\$disconnect()}"
  fi
  if [[ "$test" == backend-* ]]; then
    export ZYLOD_DISPOSABLE_FINANCE_TEST=1 PAYMENT_WEBHOOK_SECRET=local-fixture-webhook-never-production
  fi
  unset ZYLOD_QA_CATALOG_RECOVERY
  if [[ "$test" == backend-finance ]]; then export ZYLOD_QA_CATALOG_RECOVERY=1; fi
  start_server "$test" '/api/health/ready'
  local script="scripts/qa/$test-smoke.mjs"
  if [[ "$test" == backend-* ]]; then script="scripts/qa/$test-regression.mjs"; fi
  node "$script" || { tail -40 "$root/$test.log"; exit 1; }
  stop_server
}
node scripts/qa/registry-doctor.mjs
node scripts/qa/order-overall-status-smoke.mjs
node scripts/qa/restored-withdrawal-coverage.test.mjs
node scripts/qa/wholesale-search-query-smoke.mjs
bun scripts/qa/search-listing-terms-smoke.ts
bun scripts/qa/bulk-wishlist-receipt-smoke.ts
node scripts/qa/explicit-wholesale-decimal-smoke.mjs
node scripts/qa/shipping-admin-input-smoke.mjs
node --experimental-transform-types scripts/qa/auth-transport-smoke.mjs
for test in launch-health auth-delivery auth-security rfq-conversion rfq-offer rfq-basket rfq-sourcing rfq-revision-request rfq-quote-history rfq-activity-notice rfq-decimal-stock bulk-cart-quantity reorder-cart quick-order-sku bulk-pricing-terms barcode-exact manual-delivery-agreement shipping-quote-notification admin-shipping-configuration shipping-book-concurrency shipment-weight-precision shipping-free-above-precision shipping-quote-consent ordinary-price-consent purchase-basis-consent variant-identity-consent commercial-dashboard commercial-finance-report delivery-tracking-lifecycle map-worker-runtime merchandising-funding rewards-availability group-price-history live-showcase unavailable-offers kyc-private listing-create-intent seller-catalog-precision inventory-warehouse inventory-adjustment-intent warehouse-reconciliation seller-upload-intent-scale seller-product-edit backend-finance backend-concurrency backend-cancellation-returns readiness-incident; do run "$test"; done

# An intentionally wrong but reachable SQLite schema cannot pass readiness.
unset QA_EXPECT_BOOT_SENTINEL ZYLOD_DISPOSABLE_FINANCE_TEST PAYMENT_WEBHOOK_SECRET
node --input-type=module -e "import {DatabaseSync} from 'node:sqlite'; const p=new DatabaseSync(process.argv[1]);try{p.exec('CREATE TABLE synthetic_sentinel (n INTEGER)')}finally{p.close()}" "$root/negative-schema.db"
export DATABASE_URL="file:$root/negative-schema.db" KYC_PRIVATE_DIR="$root/negative-schema-media"
mkdir -p -m 700 "$KYC_PRIVATE_DIR"
start_server negative-schema '/api/health/live'
node scripts/qa/readiness-negative-smoke.mjs schema
stop_server
# A valid DB cannot disguise a wrong expected web build identity.
export DATABASE_URL="file:$root/launch-health.db" KYC_PRIVATE_DIR="$root/launch-health-media"
export ZYLOD_EXPECTED_WEB_COMMIT="0000000000000000000000000000000000000000"
start_server negative-identity '/api/health/live'
node scripts/qa/readiness-negative-smoke.mjs identity
stop_server
# No documents are written to this deliberately unsafe, empty fixture folder.
export ZYLOD_EXPECTED_WEB_COMMIT="$expected_commit" KYC_PRIVATE_DIR="$root/negative-storage-media"
mkdir -m 755 "$KYC_PRIVATE_DIR"
start_server negative-storage '/api/health/live'
node scripts/qa/readiness-negative-smoke.mjs storage
stop_server
# Product uploads must not manufacture a replacement for an absent operator volume.
export KYC_PRIVATE_DIR="$root/launch-health-media" PRODUCT_MEDIA_UPLOAD_DIR="$root/intentionally-absent-product-volume"
start_server 'negative-catalog-storage' '/api/health/live'
node scripts/qa/readiness-negative-smoke.mjs catalog_storage
stop_server


# Use the SAME fixture's database and associated private media. Boot the
# actual built application on each independent restored copy and verify the
# exact rows/media have survived boot and read-back with no implicit writes.
restore_candidate() {
  local test="$1"
  local manifest="$root/$test-restore-manifest.json"
  local public=()
  if [[ "$test" == backend-finance ]]; then public=("$root/$test-product-media"); fi
  node scripts/qa/restore-validation.mjs "$root/$test.db" "$root/$test-media" "$manifest" "${public[@]}"
  local restored media
  restored="$(node -p "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).restoredDatabase" "$manifest")"
  media="$(node -p "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).restoredMediaDir" "$manifest")"
  node scripts/qa/deployment-preflight.mjs "$restored" "$media"
  export DATABASE_URL="file:$restored" KYC_PRIVATE_DIR="$media"
  unset PRODUCT_MEDIA_UPLOAD_DIR
  if [[ "$test" == backend-finance ]]; then
    PRODUCT_MEDIA_UPLOAD_DIR="$(node -p "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).publicCatalog.dir" "$manifest")"
    export PRODUCT_MEDIA_UPLOAD_DIR
  fi
  start_server "$test-restored" '/api/health/ready'
  node scripts/qa/restored-candidate-smoke.mjs "$manifest" || { tail -40 "$root/$test-restored.log"; exit 1; }
  stop_server
}
for test in backend-finance backend-cancellation-returns warehouse-reconciliation manual-delivery-agreement inventory-adjustment-intent; do restore_candidate "$test"; done
