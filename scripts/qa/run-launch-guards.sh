#!/usr/bin/env bash
# Runs only against newly created disposable DBs and private media directories.
# Prerequisite: a production web build and the matching generated Prisma client.
set -Eeuo pipefail
root="$(mktemp -d "${RUNNER_TEMP:-/tmp}/zylod-launch-XXXXXX")"
export ZYLOD_QA_DISPOSABLE_DB=1 NEXT_TELEMETRY_DISABLED=1 QA_BASE=http://127.0.0.1:3147
export ADMIN_BOOTSTRAP_SECRET="$(openssl rand -hex 32)"
export DELIVERY_SOCKET_URL=http://127.0.0.1:3148
unset AUTH_EMAIL_URL AUTH_EMAIL_TOKEN AUTH_SMS_URL AUTH_SMS_TOKEN ZYLOD_AUTH_FIXTURE_MODE
server=""
stop_server() { if [[ -n "$server" ]]; then kill "$server" 2>/dev/null || true; wait "$server" || true; server=""; fi; }
trap stop_server EXIT
run() {
  local test="$1"
  export DATABASE_URL="file:$root/$test.db" KYC_PRIVATE_DIR="$root/$test-media"
  mkdir -p -m 700 "$KYC_PRIVATE_DIR"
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
  ./node_modules/.bin/next start -H 127.0.0.1 -p 3147 > "$root/$test.log" 2>&1 & server=$!
  for i in $(seq 1 45); do if curl -fsS "$QA_BASE/api/support/status" >/dev/null 2>&1; then break; fi; sleep 1; done
  local script="scripts/qa/$test-smoke.mjs"
  if [[ "$test" == backend-* ]]; then script="scripts/qa/$test-regression.mjs"; fi
  node "$script" || { tail -40 "$root/$test.log"; exit 1; }
  stop_server
}
node scripts/qa/registry-doctor.mjs
node --experimental-transform-types scripts/qa/auth-transport-smoke.mjs
for test in launch-health auth-delivery auth-security rfq-conversion rfq-offer unavailable-offers kyc-private inventory-warehouse warehouse-reconciliation backend-finance backend-concurrency backend-cancellation-returns; do run "$test"; done
node scripts/qa/restore-validation.mjs "$root/rfq-conversion.db" "$root/inventory-warehouse-media"
