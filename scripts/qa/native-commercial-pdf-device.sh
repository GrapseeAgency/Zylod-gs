#!/usr/bin/env bash
set -euo pipefail
# No provider, account or network is necessary for Android PDF rendering.
adb shell svc wifi disable
adb shell svc data disable
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb install -r -t android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
runner=$(adb shell pm list instrumentation | tr -d '\r' | sed -n 's/^instrumentation:\([^ ]*androidx.test.runner.AndroidJUnitRunner\).*/\1/p' | head -1)
test -n "$runner"
adb shell am instrument -w -r -e class com.zylod.wholesale.ui.finance.CommercialStatementPdfDeviceTest "$runner" | tee android/app/build/outputs/statement-pdf-verdict.txt
grep -Eq 'OK \(1 test\)' android/app/build/outputs/statement-pdf-verdict.txt
