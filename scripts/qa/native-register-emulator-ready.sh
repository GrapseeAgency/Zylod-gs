#!/usr/bin/env bash
set -euo pipefail
# A pre-test infrastructure check only. Before either local register drill
# changes networking or installs an APK, require a real emulator, completed
# Android boot, working package manager and a drawn, responsive Home window.
# Never close/dismiss an ANR, restart a failed Zylod test, or convert a
# failure into a pass. Do not use on a user's physical phone.
serial=$(adb get-serialno | tr -d '\r')
case "$serial" in emulator-[0-9]*) ;; *) echo 'Refusing to change a non-emulator target.' >&2; exit 2;; esac
qemu=$(adb shell getprop ro.kernel.qemu | tr -d '\r')
if test "$qemu" != 1; then test "$(adb shell getprop ro.boot.qemu | tr -d '\r')" = 1; fi
h=${1:?expected physical height}
case "$h" in 1920|2400) ;; *) exit 2;; esac
adb shell wm size reset
adb shell wm size | tr -d '\r' | grep -F "Physical size: 1080x$h"
adb shell wm density 420
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
deadline=$((SECONDS+90))
while true; do
  if test "$(adb shell getprop sys.boot_completed | tr -d '\r')" = 1 && adb shell pm path android | grep -q '^package:'; then break; fi
  test "$SECONDS" -lt "$deadline" || { echo 'Android boot/package manager not ready.' >&2; exit 1; }
  sleep 1
done
home=$(adb shell cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME | tr -d '\r' | tail -n 1)
case "$home" in */*) ;; *) echo 'No emulator launcher resolved.' >&2; exit 1;; esac
pkg=${home%%/*}
# Wait until Android itself reports the launcher launch completed. Check its
# active window repeatedly; an Android error overlay is not home readiness.
report=$(timeout 35s adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.HOME -n "$home" | tr -d '\r')
printf '%s\n' "$report" | grep -q '^Status: ok'
samples=0
while test "$samples" -lt 3; do
  focus=$(adb shell dumpsys window | tr -d '\r' | grep -m1 'mCurrentFocus=' || true)
  case "$focus" in
    *Application\ Not\ Responding*|*isn\'t\ responding*|*"android/"*) samples=0 ;;
    *"$pkg/"*) samples=$((samples+1)) ;;
    *) samples=0 ;;
  esac
  test "$SECONDS" -lt "$deadline" || { echo 'No stable emulator launcher window before starting app tests.' >&2; exit 1; }
  sleep 1
done
echo "Emulator, package manager and launcher ready at 1080x$h; beginning app tests."
