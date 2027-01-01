#!/usr/bin/env bash
set -euo pipefail
# The APK built by this job only permits the emulator localhost fixture.
# Screenshots, reports and files below contain generated synthetic data only.
server=
restore_fixture() {
  local test_status=$?
  trap - EXIT
  if test -n "${server:-}"; then kill "$server" 2>/dev/null || true; fi
  previous="${RUNNER_TEMP:?}/zylod-register-home-${QA_STATEMENT_HEIGHT:?}"
  if test -f "$previous"; then
    original=$(cat "$previous")
    case "$original" in
      com.android.launcher/*|com.android.launcher3/*|com.google.android.apps.launcher/*|com.google.android.apps.nexuslauncher/*) ;;
      *) echo 'Refusing unknown saved HOME component.' >&2; exit 1;;
    esac
    if ! adb shell cmd package set-home-activity --user 0 "$original" >/dev/null; then
      echo 'Stock HOME restoration failed.' >&2; exit 1
    fi
    resolved=$(adb shell cmd package resolve-activity --brief --user 0 -a android.intent.action.MAIN -c android.intent.category.HOME | tr -d '\r' | tail -n 1)
    test "$resolved" = "$original" || { echo 'Stock HOME did not resolve after restoring the recorded component.' >&2; exit 1; }
    echo 'Recorded stock HOME restored.'

  fi
  exit "$test_status"
}
trap restore_fixture EXIT
bash scripts/qa/native-register-emulator-ready.sh "${QA_STATEMENT_HEIGHT:?Expected physical height}"
out=android/app/build/outputs
mkdir -p "$out/statement-device-evidence"
bun scripts/qa/statement-archive-smoke.ts --emulator > "${RUNNER_TEMP:-/tmp}/statement-loopback.log" 2>&1 &
server=$!
for _ in $(seq 1 180); do
  if curl --fail --silent http://127.0.0.1:3187/health/statement-fixture | grep -q ready; then break; fi
  kill -0 "$server"; sleep 1
done
curl --fail --silent http://127.0.0.1:3187/health/statement-fixture | grep -q ready
adb reverse tcp:3000 tcp:3187
adb shell svc wifi disable
adb shell svc data disable
runner=$(adb shell pm list instrumentation | tr -d '\r' | sed -n 's/^instrumentation:\([^ ]*androidx.test.runner.AndroidJUnitRunner\).*/\1/p' | head -1)
test -n "$runner"
adb shell am instrument -w -r -e class com.zylod.wholesale.ui.finance.CommercialStatementPdfDeviceTest "$runner" | tee "$out/statement-pdf-verdict.txt"
grep -Eq 'OK \(1 test\)' "$out/statement-pdf-verdict.txt"
labels=(118-archive 118-01-filter 118-02-record 069-receipt 069-01-payment 069-02-privacy
        056-invoice 056-01-details 056-02-share-review 056-reconciliation
        070-download 070-01-preview 070-02-failure 070-saved 118-wholesaler-purchases 118-wholesaler-sale 118-refresh-interrupted 118-detail-retry 118-exact-day-and-order)
h=${QA_STATEMENT_HEIGHT:?Expected physical framebuffer height}
case "$h" in 1920|2400) ;; *) exit 2 ;; esac
  adb shell wm size | tr -d '\r' | grep -F "Physical size: 1080x$h"
  target="$out/statement-device-evidence/1080x$h"
  mkdir -p "$target"
  adb shell run-as com.zylod.wholesale.debug mkdir -p cache/qa-statement-images
  for n in failure "${labels[@]}"; do
    adb shell run-as com.zylod.wholesale.debug rm -f "cache/qa-statement-images/$n.png"
  done
  flow_ok=true
  for method in archiveFilterRecordReceiptsAndActualChosenPdf missingSelectedRecordShowsDownloadFailure wholesaleBuyerSeesAndRechecksOwnPurchases sameWholesalerSeesOnlyOwnSellerShipment exactProcurementLookupKeepsTheDhakaDayAndStatus; do
    # Independent signed-in persona/entry cases get independent real app
    # processes. Warm Back, cancellation and the picker are still exercised
    # inside the uninterrupted buyer journey rather than replaced by relaunches.
    adb shell am force-stop com.zylod.wholesale.debug
    verdict="$out/statement-flow-verdict-$h-$method.txt"
    adb shell am instrument -w -r -e class "com.zylod.wholesale.ui.finance.CommercialStatementFlowDeviceTest#$method" "$runner" | tee "$verdict"
    if ! grep -Eq 'OK \(1 test\)' "$verdict"; then flow_ok=false; break; fi
  done
  for label in failure "${labels[@]}"; do
    if adb shell run-as com.zylod.wholesale.debug test -f "cache/qa-statement-images/$label.png"; then
      adb exec-out run-as com.zylod.wholesale.debug cat "cache/qa-statement-images/$label.png" > "$target/$label.png"
    fi
  done
  test "$flow_ok" = true
  test "$(find "$target" -name '*.png' -size +0c | wc -l)" -eq "${#labels[@]}"
  python3 - "$target" "$h" <<'PYVERIFY'
import pathlib, struct, sys
wanted=(1080,int(sys.argv[2]))
for f in sorted(pathlib.Path(sys.argv[1]).glob('*.png')):
    with f.open('rb') as handle: head=handle.read(24)
    assert head[:8] == b'\x89PNG\r\n\x1a\n' and head[12:16]==b'IHDR', f.name
    assert struct.unpack('>II',head[16:24])==wanted, (f.name,struct.unpack('>II',head[16:24]),wanted)
print(f'Confirmed exact {wanted[0]}x{wanted[1]} PNGs for every required state.')
PYVERIFY
