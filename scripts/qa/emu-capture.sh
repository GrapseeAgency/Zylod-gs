#!/usr/bin/env bash
# t187 emulator capture sequence — everything the workflow's line-by-line sh
# cannot do (functions, if-blocks, retries). Runs on the CI emulator with adb
# in PATH and PRODUCT_ID in env. Never fatal: warnings instead of failures.
#
# t238 REWRITE — auth-first state machine. t237's run produced 21 PNGs of
# which 9 were byte-identical LOGIN screens, because:
#   1. login never happened: the authed block typed via TAB (keyevent 61),
#      but TAB does not move focus between Compose text fields, so the text
#      went nowhere and nothing was submitted;
#   2. deep links fired while NOT on HOME_ROUTE sit in ZylodRoot's pending
#      queue (it drains only on HOME_ROUTE) and flush all at once later —
#      captures showed stale screens and 06-product-detail never even fired;
#   3. 22-hot-deals-tab caught the full-screen loading spinner mid-load;
#   4. nobody noticed the duplicates (no byte-level audit).
# The flow is now: guest tab captures → guest-evidence captures (05, 09)
# BEFORE login → login_buyer() (tap the EditText centers directly, submit,
# VERIFY authed) → the gated deep-link suite 06→18, each link preceded by an
# ensure_home() guard → md5 dedup audit. Everything stays non-fatal.
#
# t239 FIXES (three defects proven by the VLM-verified CI artifact):
#   1. LOGIN VERIFY FALSE-POSITIVE: the old "buyer1" probe matched the typed
#      email inside the login form's own EditText, so "authed" passed while
#      still on the login screen and every gated capture showed login.
#      Verification is now STRICT ("Sign out", or home WITHOUT login-screen
#      signals), 04b-after-login-tap.png is captured unconditionally, token
#      prefs + auth logcat are dumped, and the Login tap is retried once.
#   2. 06-product-detail was SILENTLY SKIPPED when PRODUCT_ID was unset —
#      it now self-fetches the id from /api/products?limit=1 and settle-polls
#      the PDP for source-verified strings before capturing.
#   3. 10-deals / 22-hot-deals captured BARE SPINNERS — both settle-poll 25s
#      for card-level deal strings and dump deals logcat + server deals JSON
#      on timeout (server-empty vs app-bug is visible in the artifact).
#
# t242 FIXES (submit-tap precision + typed-text proof):
#   1. login_buyer submits via tap_clickable_text — uiautomator dump → python
#      parse → first node whose text/content-desc contains the target AND
#      clickable="true" AND bounds valid → tap its center, FALL BACK to
#      tap_text when none matches. tap_text's first-text-match could hit a
#      same-named NON-clickable Text (page title / dialog heading) and the
#      submit no-oped silently — zero auth requests issued.
#   2. TYPED-TEXT PROOF: after typing, a fresh dump checks the EditText text
#      attrs — email must contain buyer1@zylod.bd, password must be
#      non-empty (length only, NEVER printed) — and appends
#      typed-email-registered=yes/no + typed-password-registered=yes/no to
#      screenshots/login-typed-check.txt (never fatal).
#
# t243 FIXES (the SOCIAL CONSENT DIALOG intercepted the login typing — the
# CI evidence shows typed-email-registered=no, typed-password-registered=no
# and ZERO submits because the "Sign in with your email" dialog (Email +
# "Display name (optional)" — Cancel/Continue) was still open over the
# login form, so the EditText taps + typing landed in the dialog and no
# Login click ever reached the form button):
#   1. dismiss_email_dialog(): dump → marker check ("Display name" /
#      "Sign in with your email") → Cancel via tap_clickable_text, fall
#      back to tap_text, fall back to ONE keyevent 4 BACK — each step
#      followed by sleep 2 + a re-dump verifying the marker text is GONE;
#      still stuck after 2 attempts → 04z-dialog-stuck.png diagnostic and
#      continue anyway. Called at the START of login_buyer() AND right
#      before the typed-text check.
#   2. Typing targets the MAIN form (email hint "Email or Phone Number",
#      LoginScreen.kt:451): fresh dump after dismissal; any EditText whose
#      text/hint carries "Display name" means the dialog is still up →
#      shift to EditText#3+ or abort to the guest path (never fatal).
#   3. login-logcat.txt was MISLABELED (the old case-insensitive grep
#      pulled ZylodProvenance lines): now ONE pid-scoped raw dump + a
#      STRICT case-sensitive filter (ZylodAuth|ZylodDeals|login|Login) +
#      wc -l trace, and the UNFILTERED pid-scoped last 400 lines go to
#      screenshots/login-logcat-full-pid.txt so nothing is hidden again.
#   4. Deals evidence (ZylodDeals grep → deals-logcat.txt, curl /api/deals
#      → server-deals.json) now dumps UNCONDITIONALLY right after the
#      10-deals capture — not only on settle-timeout.
#
# t244 REWRITE (login state machine): t243's typing never registered
# (typed-email-registered=no, zero submits) because the dismiss_email_dialog
# BACK fallback fired on a mis-detected dialog and popped the LOGIN ROUTE —
# every later tap/keystroke landed on Home. Now:
#   1. login_screen_ok(): identity check — main-form hint "Email or Phone"
#      (verified LoginScreen.kt string) present AND no dialog markers
#      ("Display name" / "Sign in with your email").
#   2. fresh_login_mount(): bottom-bar Home → Profile → sleep → identity
#      check. A fresh Profile-tab mount can never have the consent dialog
#      open (it opens ONLY via "Continue with Email"), so login_buyer calls
#      NO dismiss_email_dialog; the dialog is dismissed ONLY in the 04
#      capture block — the one place it can genuinely exist.
#   3. login_buyer(): 2 mount attempts (04z-login-screen-wrong.png + guest
#      path on failure) → type email after a FRESH dump → type password
#      after ANOTHER fresh dump (bounds shift) → check_typed_text →
#      typed-email=no triggers ONE retype round, and even a still-empty
#      form is submitted ANYWAY (an empty submit still emits a ZylodAuth
#      log line — disambiguates tap-miss vs typing-fail) → trace "login:
#      submit tapped (typed= yes/no)" → sleep 14 → 04b captured
#      unconditionally → strict verify → ONE full retry round (fresh mount
#      → retype → re-tap; 04c captured unconditionally on every attempt) →
#      token prefs + auth logcat at decision time. Guest path never fatal.
#
# t249 AUTHED ADMIN SEGMENT (after capture 20-admin-orders): artifact
# 12997027265 proved 15-admin-dashboard / 19-admin-users / 20-admin-orders
# render the native admin screens but inside the "Admin account required"
# gate — the session had NO admin (the seeded buyer is userType=buyer). The
# CI serve path already seeds a REAL admin through the same register rails
# (scripts/qa/seed-marketplace.mjs registers it as the FIRST account on the
# empty CI database, so the admin-bootstrap gate (adminCount == 0) admits
# it): market@zylod.bd, userType "admin". After 20-admin-orders the new
# segment: sign_out_current_session (clears the buyer session the authed
# suite left) → login_admin (the t244 state machine, typing the seeded
# admin's email, with admin-scoped evidence files so nothing from the buyer
# login is clobbered) → captures 25-admin-dashboard-authed (settle-polled,
# t239 deals pattern), 26-admin-users-authed and 27-admin-orders-authed
# (12s settle each). t250 extends the segment with 28-admin-rfq-authed (the
# typed AdminRfqScreen: stats chips + review queue + close action) and
# 29-rfq-list-authed (the typed buyer RfqListScreen), the latter preceded by
# a t249-k-style buyer session re-injection (the admin captures' 401s would
# otherwise clear the buyer session via the SessionAuthenticator). Admin
# login failure is NON-FATAL and honestly recorded
# in screenshots/admin-login-check.txt (admin-session-verified=no +
# admin-failure-reason=<verbatim>) — the three shots are captured EITHER
# WAY (the gate state is honest evidence, exactly like the guest path).
# t249-f DETERMINISTIC SESSION INJECTION (this change): artifact 13000480338
# proved UI typing NEVER lands in the Compose fields (admin-email-
# registered=no AND typed-email-registered=no) — the authed evidence shots
# (18, 25/26/27) can no longer depend on it. The session is now established
# deterministically:
#   1. REAL session from the REAL backend: POST /api/auth/login
#      {email,password} -> {success,token,...} (route.ts:167-186; token is a
#      top-level field, 96 hex chars, src/lib/auth.ts:39; sessions live 7
#      days, auth.ts:7). Seeded creds from scripts/qa/seed-marketplace.mjs:
#      buyer1@zylod.bd / admin market@zylod.bd, shared password the disposable fixture password.
#   2. Write it through the app's OWN session writer. SessionManager.kt:35-38
#      reads auth_token from ZylodApp.securePrefs — an
#      EncryptedSharedPreferences store (ZylodApp.kt:47-58, file
#      "zylod_secure", AES256_SIV keys + AES256_GCM values, AndroidKeyStore
#      master key). A host-side plaintext XML write into that file is
#      IMPOSSIBLE (and actively harmful: AEADBadTagException makes ZylodApp
#      delete + recreate the store). The app-sanctioned writer is
#      WebAppBridge.setAuthToken (bridge/WebAppBridge.kt:135-171,
#      @JavascriptInterface, installed as window.ZylodNativeBridge —
#      NativeWebViewPool.kt:329): it writes exactly what SessionManager reads
#      on cold start. Delivery: CDP Runtime.evaluate in the app's own
#      WebView (debug build -> WebView remote debugging is enabled by
#      default for debuggable apps; no app-code change, no adb root needed),
#      evaluating ZylodNativeBridge.setAuthToken('<token>') on a short
#      Tier-3 page (zylod://privacy-policy — same page capture 25 uses).
#   3. Cold start: am force-stop -> monkey relaunch -> ensure_home, so the
#      verdict proves the token SURVIVED a process restart (the exact thing
#      the gated shots need).
#   Fallback chain: CDP bridge injection IS the mechanism (adb-root /
#   run-as prefs writes are reserved for read-only evidence here — dump_
#   *_prefs — because of the encrypted store). If any injection step fails,
#   the role records injection-method=none + a verbatim failure reason and
#   the run degrades to the previous behavior (UI-login verdict / honest
#   gate shots). Strict verification:
#   - buyer: zylod://buyer-orders settle-poll — the gate marker "Sign in to
#     see your orders" (OrdersScreen.kt:425) must be ABSENT; the authed
#     marker "No orders yet" (OrdersScreen.kt:376; the seeded buyer has no
#     orders) present -> buyer-session-verified=yes (buyer-session-check.txt).
#   - admin: injected UNCONDITIONALLY after the kept UI attempt (it replaces
#     whatever session the UI left), verified by (a) the populated dashboard
#     marker "Platform overview"/"Recent activity" (AdminDashboardScreen.kt
#     :331/:188) or (b) pid logcat AFTER a logcat -c showing ZylodAdmin
#     "fetch admin dashboard" with NO "not an admin session" line
#     (AdminDashboardViewModel.kt:86/:101) — admin-session-verified=yes only
#     when the injection steps ALL succeeded AND (a) or (b) holds.
#   Passwords are NEVER printed (length-only, matching the existing style).
#
# t249-g BROADCAST-RECEIVER DELIVERY (this change) — REPLACES the t249-f CDP
# WebView-bridge delivery, which failed TWICE in CI: no webview_devtools_*
# socket ever appeared in /proc/net/unix, so Runtime.evaluate had no target
# and the token never reached the app (UI typing never lands in the Compose
# fields either). New mechanism: a DEBUG-VARIANT-ONLY broadcast receiver
# (android/app/src/debug/java/com/zylod/wholesale/debug/
# DebugSessionReceiver.kt — pure Kotlin, compiled ONLY into assembleDebug;
# release builds never see the src/debug source set) handling
#   am broadcast -a com.zylod.wholesale.DEBUG_SET_SESSION
#     --es token <opaque> --es user_json <login user JSON> --es user_type <role>
# t249-h: sent EXPLICITLY (-n com.zylod.wholesale.debug/com.zylod.wholesale.debug.DebugSessionReceiver — the installed DEBUG appId carries applicationIdSuffix ".debug") — Android 8+ background limits drop IMPLICIT broadcasts to manifest-declared receivers (t249-g CI: "Broadcast completed: result=0" ack with ZERO ZylodDebugSession lines), plus a dumpsys receiver-registered=yes|no evidence key.
# t249-i: logcat -c moved BEFORE the am broadcast (the old clear ran ~2s AFTER it and erased the receiver's "session injected user_type=..." proof line before the ≤15s poll — broadcast-delivered=no recorded despite delivery) + the buyer DEBUG_SET_SESSION broadcast is UNCONDITIONAL (login_buyer's weak UI verify set AUTHED=1 with zero session and skipped the injection — capture 18 kept its sign-in gate); dumpsys receiver-registered key, admin flow, budget, evidence formats unchanged.
# t249-j: the receiver's session write is now a SYNCHRONOUS commit() — the old apply() (via SessionManager.setSession) sat queued on QueuedWork and the immediate am force-stop killed the flush before it landed, silently losing the buyer session (CI artifact 13008487170); this script adds a 2s grace sleep before that force-stop and a receiver-commit-ack=yes|no evidence key (derived from the receiver's committed=true log line); delivery mechanism, verification, budget unchanged.
# t249-k: buyer session RE-INJECTED immediately before capture 18 — mid-flow 401s from the seller/admin deeplinks (shots 12-17) trigger the app's SessionAuthenticator logout (401 → refresh → retry → LOGOUT) and clear the persisted buyer session before 18-orders-authed (CI artifact 13011155289: 401 lines at 20:37:59–20:40:24 between the buyer injection 20:35:22 and shot 18; admin passes because its injection runs right before its shots); the same broadcast_inject_session runs a second time right before the shot (buyer-session-check.txt appends — the second run's keys are the authoritative ones) + the buyer-pre18-reinjection=yes|no evidence key; nothing else changes (no Kotlin, no version bump).
# The receiver writes the session through the app's OWN SessionManager
# .setSession(token, userJson) — exactly what a real login does
# (LoginScreen.kt:289-291) — so the EncryptedSharedPreferences store
# ("zylod_secure") stays self-consistent: the app produces its own ciphertext
# (a host-side plaintext write is impossible against that store — AEAD).
# ORDER MATTERS: a manifest-declared receiver is not delivered to a STOPPED
# app, so ensure_home runs FIRST (the app launched long before the injection
# blocks), then the broadcast fires, then the receiver's ZylodDebugSession
# logcat line is polled (up to 15s) as delivery proof (logcat -c right
# before the broadcast keeps the poll unambiguous across roles), then
# force-stop → logcat -c → relaunch → ensure_home proves the session
# SURVIVED a cold start. The old CDP inject_session() stays in the file for
# reference but is NEVER called. Evidence keys: injection-method=
# debug-broadcast-receiver, api-login=ok|err, broadcast-delivered=yes|no,
# session-user-type=<role> (+ failure-reason / broadcast-log). Admin
# verification additionally treats BOTH http=401 AND http=403 in the
# ZylodAdmin logcat as failure (403 = authenticated non-admin). Passwords
# and tokens are NEVER printed (lengths only).
set -u
mkdir -p screenshots

# t240 HARDENING — run 41033361159/job 123988158474 hung 45+ min right after
# 04b-after-login-tap.png: the post-login verify loop's `adb shell uiautomator
# dump` blocked FOREVER while the login "Logging in..." CircularProgressIndicator
# kept the device non-idle (uiautomator dump waits for idle). EVERY adb call
# below now runs under `timeout` (non-fatal: the probe degrades, the script
# never wedges) and a 30-minute GLOBAL capture budget skips the remaining
# captures when spent — the dedup audit + logcat dumps at the bottom always
# run so duplicates.txt + the artifact still upload.
SECONDS=0
BUDGET_EXHAUSTED=0

log () { echo "── $1 ──"; }

# t240: adb shell with a hard timeout, never fatal. Usage: adbt 20 uiautomator dump /sdcard/ui.xml
adbt () { timeout "${1:-20}" adb shell "${@:2}" || true; }

# t275-fix3: ONE dynamically-sized scroll swipe — every remaining hardcoded
# 'input swipe 540 …' call site is OFF-SCREEN on the 320x640 default AVD
# (x=540 > width 320, y=1400/1500 > height 640 — adb accepts the coords and
# silently injects NOTHING), so every walk that relied on them never
# scrolled a single pixel: 06's Add-to-Cart walk, 69's Bank Transfer /
# Place Order walks — the whole t273/t274 UI-cart saga was fought against a
# dead gesture while the capture-25 block (lines below) already knew the
# fix: compute CX/Y1/Y2 from the ACTUAL wm size. Same math, as a helper.
scroll_swipe () { # one upward swipe — content scrolls down
  local SW SH CX Y1 Y2
  SW=$(timeout 20 adb shell wm size | grep -oE '[0-9]+' | head -1 | tr -d '[:space:]')
  SH=$(timeout 20 adb shell wm size | grep -oE '[0-9]+' | tail -1 | tr -d '[:space:]')
  SW=${SW:-320}; SH=${SH:-640}
  CX=$((SW / 2)); Y1=$((SH * 3 / 4)); Y2=$((SH / 5))
  adbt 20 input swipe $CX $Y1 $CX $Y2 400
}

# t240 GLOBAL BUDGET: 30 minutes of wall clock for the capture blocks
# (t248: raised to 1900s — two more admin captures, ~20s each, must fit).
# (t249: raised to 2100s — the authed-admin segment adds buyer sign-out +
# native admin sign-in (~2 min happy path, worst ~4 min with the retry
# rounds) + three 12s-settle admin captures; still far under the workflow's
# 60-minute job ceiling, and every skipped capture degrades non-fatally).
# (t250: raised to 2220s — two more authed captures join the segment:
# 28-admin-rfq-authed + 29-rfq-list-authed, each a 12s settle plus the
# buyer session re-injection before 29 (~20s worst case); still far under
# the 60-minute job ceiling, and every skipped capture degrades non-fatally).
# (t251: raised to 2240s — one more authed capture joins the segment:
# 30-live-chat-authed, a 12s settle plus the buyer session re-injection
# before it (~20s worst case); still far under the 60-minute job ceiling,
# and every skipped capture degrades non-fatally).
# (t252: raised to 2280s — two more authed captures join the segment:
# 31-delivery-options + 32-track-order-noorder, 12s settles each plus the
# buyer session re-injection before 31 (~40s worst case); still far under
# the 60-minute job ceiling, and every skipped capture degrades non-fatally).
# (t253: raised to 2300s — one more authed capture joins the segment:
# 33-addresses-authed, a 12s settle plus the buyer session re-injection
# before it (~20s worst case); still far under the 60-minute job ceiling,
# and every skipped capture degrades non-fatally).
# (t254: raised to 2320s — one more authed capture joins the segment:
# 34-all-reviews, a 12s settle plus the buyer session re-injection
# before it (~20s worst case); still far under the 60-minute job ceiling,
# and every skipped capture degrades non-fatally).
# (t255: raised to 2340s — one more capture joins the segment: 35-faq-public,
# a 12s settle plus the buyer session re-injection before it (~20s worst
# case); still far under the 60-minute job ceiling, and every skipped
# capture degrades non-fatally).
# (t256: raised to 2360s — one more authed capture joins the segment:
# 36-finance-authed, a 12s settle plus the buyer session re-injection
# before it (~20s worst case); still far under the 60-minute job ceiling,
# and every skipped capture degrades non-fatally).
# (t257: raised to 2380s — one more authed capture joins the segment:
# 37-credit-authed, a 12s settle plus the buyer session re-injection
# before it (~20s worst case); still far under the 60-minute job ceiling,
# and every skipped capture degrades non-fatally).
# (t258: raised to 2400s — one more authed capture joins the segment:
# 38-addmoney-authed, a 12s settle plus the buyer session re-injection
# before it (~20s worst case); still far under the 60-minute job ceiling,
# and every skipped capture degrades non-fatally).
# (t259: raised to 2420s — one more authed capture joins the segment:
# 39-rewards-authed, a 12s settle plus the buyer session re-injection
# before it (~20s worst case); still far under the 60-minute job ceiling,
# and every skipped capture degrades non-fatally).
# (t260: raised to 2440s — one more authed capture joins the segment:
# 40-vip-authed, a 12s settle plus the buyer session re-injection
# before it (~20s worst case); still far under the 60-minute job ceiling,
# and every skipped capture degrades non-fatally).
# (t261: raised to 2460s — one more authed capture joins the segment:
# 41-complaints-authed, a 12s settle plus the buyer session re-injection
# before it (~20s worst case); still far under the 60-minute job ceiling,
# and every skipped capture degrades non-fatally).
# (t262: raised to 2480s — one more authed capture joins the segment:
# 42-favorites-authed, a 12s settle plus the buyer session re-injection
# before it (~20s worst case); still far under the 60-minute job ceiling,
# and every skipped capture degrades non-fatally).
# (t263: raised to 2500s — 43-blog-public joins the segment as the first
# PUBLIC capture in the tail (no re-injection needed, ~14s worst case);
# still far under the 60-minute job ceiling, and every skipped capture
# degrades non-fatally).
# (t264: raised to 2520s — 44-careers-public joins the segment as the
# second PUBLIC capture (no re-injection needed, ~14s worst case);
# still far under the 60-minute job ceiling, and every skipped capture
# degrades non-fatally).
# (t265: raised to 2560s — 45-admin-audit-logs-authed + 46-admin-shipping-authed
# join the admin-authed segment (12s settles each, no extra re-injection —
# same admin session as 28); every skipped capture degrades non-fatally).
# (t266: raised to 2600s — the seller-authed segment joins the tail: seller
# session re-injection (~40s worst) + 47-seller-payouts-authed and
# 48-seller-revenue-authed (12s settles each); every skipped capture
# degrades non-fatally).
# (t267: raised to 2680s — six supplier-core captures join the seller
# segment: 49-53 (orders/products/samples/warehouse + the public suppliers
# directory, 12s settles each, same fresh SELLER session as 47/48 — no
# extra re-injection) and 54-supplier-analytics-authed; every skipped
# capture degrades non-fatally).
# (t268: raised to 2760s — four more supplier deep-rail captures join the
# seller segment: 55-58 (dashboard/storefront/queries/profile, 12s settles
# each, same fresh SELLER session as 47-54 — no extra re-injection); every
# skipped capture degrades non-fatally).
# (t269: raised to 2820s — three PUBLIC supplier-rail finale captures join
# the tail: 59-61 (guide + agreement static pages + the supplier listing
# with its supplierId probe, 12s settles each — NO session needed, the
# pages/endpoints are all public); every skipped capture degrades
# non-fatally).
# (t270: raised to 2880s — two more PUBLIC supplier-rail captures join the
# tail: 62-63 (supplier-onboarding + supplier-resources — both pageIds
# render the same 4-step register wizard, a public form with no network
# until submit, 12s settles each); every skipped capture degrades
# non-fatally).
# (t271: raised to 2940s — one more SELLER-authed capture joins:
# 64-supplier-add-product (the typed product-creation form; needs the
# dhaka.textile seller session injected for the 47-58 block; GET
# api/categories is public and fills the picker; the form fires NO network
# until Publish).
# (t272: raised to 3000s — three alias-delegation captures join: 66 in the
# SELLER segment (supplier-center delegates to the typed dashboard, authed
# data + gate) and 65/67 in the PUBLIC tail (supplier-directory and the
# supplier- edge alias both render the public suppliers directory);
# every skipped capture degrades non-fatally).
# (t273: raised to 3180s — the typed checkout money-path joins the tail:
# the BUYER session is re-injected first, an address is seeded via the REAL
# api/addresses when the book is empty, the PDP → Add to Cart flow builds a
# cart, then 68-checkout (settle-poll for Review Order / Your cart is empty
# / Sign in required), 69-checkout-placed (Bank Transfer → Place Order →
# settle for 'Created') and 70-checkout-success (the placed order's
# confirmation via its orderId); every skipped capture degrades
# non-fatally).
# (t274: raised to 3240s — capture 71-order-detail joins the tail: with the
# placed orderId from 69, zylod://orders/<id> opens the TYPED detail screen
# (status stepper, shipments, payment summary); without one it skips
# non-fatally).
# (t283: raised to 3340s — captures 77/78-best-sellers/group-buy join the
# segment as the FIRST WebScreen captures (25s settles each + deeplink
# overhead); still far under the 60-minute job ceiling, and every skipped
# capture degrades non-fatally).
# (t284: raised to 3370s — 79-privacy-policy-legal joins (12s settle) to
# CI-prove the LEGAL live-fetch wiring on the round-8 tree.)
# (t285: raised to 3382s — 80-version-history-releases joins (12s settle)
# to CI-prove the RELEASES live-fetch wiring on the round-9 tree.)
budget_left () { [ $((3382 - SECONDS)) -gt 10 ]; }
budget_stop () {
  if [ "$BUDGET_EXHAUSTED" -eq 0 ] && ! budget_left; then
    BUDGET_EXHAUSTED=1
    echo "::warning::capture budget exhausted, skipping rest"
  fi
  [ "$BUDGET_EXHAUSTED" -eq 1 ]
}

# Resilient screencap: swiftshader occasionally throws transient
# "Failed to find ColorBuffer" — retry up to 4x, never fatal.
cap () {
  if budget_stop; then return 0; fi
  local f="$1"
  local try
  for try in 1 2 3 4; do
    if timeout 15 adb exec-out screencap -p > "$f" 2>/dev/null && [ -s "$f" ]; then
      echo "captured $f (try $try)"
      return 0
    fi
    sleep 2
  done
  echo "::warning::screencap failed for $f after 4 tries"
  return 0
}

# Resilient tap by visible text via uiautomator dump.
tap_text () {
  local text="$1"
  adbt 20 uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  timeout 15 adb pull /sdcard/ui.xml ui.xml > /dev/null 2>&1 || true
  local bounds
  bounds=$(python3 scripts/qa/uia-tap-center.py "$text" ui.xml)
  if [ -n "$bounds" ]; then
    timeout 20 adb shell input tap $bounds && echo "tapped '$text' at $bounds"
  else
    echo "::warning::text '$text' not found on screen"
  fi
}

# t242: tap a BUTTON by its visible text — the tap must land on a CLICKABLE
# node. uiautomator dump → python parse → first node whose text (or
# content-desc) contains the target AND clickable="true" AND bounds valid →
# tap its center; no such node → fall back to the t187 tap_text (first text
# match, clickable or not). Needed because tap_text's first-text-match can
# hit a same-named NON-clickable Text (page title, dialog heading — e.g.
# "Sign in with your email" when probing "Sign in") and the submit tap
# no-oped silently: zero auth requests, spinner forever. Same dump/pull/
# timeout conventions as tap_text; never fatal.
tap_clickable_text () {
  local text="$1"
  adbt 20 uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  timeout 15 adb pull /sdcard/ui.xml ui.xml > /dev/null 2>&1 || true
  local bounds
  bounds=$(python3 - "$text" ui.xml <<'PYEOF'
import re, sys
try:
    xml = open(sys.argv[2], encoding="utf-8", errors="ignore").read()
except OSError:
    sys.exit(0)
target = sys.argv[1]
nodes = re.findall(r"<node\b[^>]*>", xml)
clickables = []
for n in nodes:
    if 'clickable="true"' not in n:
        continue
    m = re.search(r'\bbounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', n)
    if not m:
        continue
    l, t, r, b = (int(x) for x in m.groups())
    if r - l <= 0 or b - t <= 0:
        continue  # degenerate bounds are never valid tap targets
    hay = " ".join(re.findall(r'\b(?:text|content-desc)="([^"]*)"', n))
    clickables.append((hay, l, t, r, b))
# 1) a clickable node whose OWN text/content-desc contains the target.
for hay, l, t, r, b in clickables:
    if target in hay:
        print(f"{(l + r) // 2} {(t + b) // 2}")
        sys.exit(0)
# 2) Compose may keep the label on a NON-clickable Text child inside the
#    clickable Button: use the matching text node's center only when a
#    clickable node actually CONTAINS that point — innermost (smallest
#    area) clickable wins. A same-named title OUTSIDE any clickable is
#    skipped, so the button further down still matches.
for n in nodes:
    hay = " ".join(re.findall(r'\b(?:text|content-desc)="([^"]*)"', n))
    if target not in hay:
        continue
    m = re.search(r'\bbounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', n)
    if not m:
        continue
    l, t, r, b = (int(x) for x in m.groups())
    cx, cy = (l + r) // 2, (t + b) // 2
    best = None
    for hay2, cl, ct, cr, cb in clickables:
        if cl <= cx <= cr and ct <= cy <= cb:
            area = (cr - cl) * (cb - ct)
            if best is None or area < best[0]:
                best = (area, cl, ct, cr, cb)
    if best is not None:
        _, cl, ct, cr, cb = best
        print(f"{(cl + cr) // 2} {(ct + cb) // 2}")
        sys.exit(0)
sys.exit(0)
PYEOF
)
  if [ -n "$bounds" ]; then
    timeout 20 adb shell input tap $bounds && echo "tapped clickable '$text' at $bounds"
  else
    echo "tap_clickable_text: no clickable '$text' node — falling back to tap_text"
    tap_text "$text"
  fi
}

# t229g: tap a BOTTOM-BAR tab by label, region-filtered to the bottom 15% of
# the screen (WebView content can never match there — the Scaffold keeps the
# tab bar zone clear). This is the deterministic way to drive the native
# bottom bar from CI.
tap_tab () {
  local text="$1"
  adbt 20 uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  timeout 15 adb pull /sdcard/ui.xml ui.xml > /dev/null 2>&1 || true
  local bounds
  bounds=$(python3 scripts/qa/uia-tap-tab.py "$text" ui.xml)
  if [ -n "$bounds" ]; then
    timeout 20 adb shell input tap $bounds && echo "tapped tab '$text' at $bounds"
  else
    echo "::warning::tab '$text' not found in the bottom-bar region"
  fi
}

# t234: best-effort "is this text on screen?" probe — same uiautomator dump
# the tap helpers use, but only reports presence (exit 0) / absence (exit 1).
ui_has_text () {
  adbt 20 uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  timeout 15 adb pull /sdcard/ui.xml ui.xml > /dev/null 2>&1 || true
  [ -n "$(python3 scripts/qa/uia-tap-center.py "$1" ui.xml 2>/dev/null)" ]
}

# t239 DEFECT 1a: STRICT post-login auth check. All needles are exact-case
# UI strings verified in source (uia matching is case-sensitive substring):
#   "Sign out"     — ProfileScreen.kt:151 (ONLY rendered signed-in; also on
#                    the suspended-account screen, which is authed context too)
#   "Hot deals"    — the HOME feed's own section title (lowercase d; the
#                    bottom tab / deals top-bar are "Hot Deals" capital-D)
#   "New to Zylod" — LoginScreen.kt:561 footer ("New to Zylod? ") — login-screen marker
#   "Login"        — LoginScreen.kt:527 submit button ("Login"; while loading
#                    it reads "Logging in...", which still contains "Login")
# The home route alone is NOT proof: accept it only when NO login-screen
# signal is visible. NEVER probe "buyer1" — the login form's email EditText
# CONTAINS the typed "buyer1@zylod.bd", which is exactly how t238's check
# false-positived on the login screen itself.
login_verify_ok () {
  if ui_has_text "Sign out"; then
    return 0
  fi
  if { ui_has_text "Deliver to" || ui_has_text "পাইকারি বাজার"; } && ! ui_has_text "New to Zylod" && ! ui_has_text "Login"; then
    return 0
  fi
  return 1
}

# t238: one uiautomator dump, many needles — the ensure_home / settle polls
# need several probes per iteration and ui_has_text re-dumps per call (too
# slow). Exit 0 when ANY needle appears in a text= or content-desc= attr.
any_text_on_screen () {
  adbt 20 uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  timeout 15 adb pull /sdcard/ui.xml ui.xml > /dev/null 2>&1 || true
  python3 - ui.xml "$@" <<'PYEOF'
import re, sys
try:
    xml = open(sys.argv[1], encoding="utf-8", errors="ignore").read()
except OSError:
    sys.exit(1)
hay = "\n".join(re.findall(r'\b(?:text|content-desc)="([^"]*)"', xml))
sys.exit(0 if any(needle in hay for needle in sys.argv[2:]) else 1)
PYEOF
}

# t238: center coords of the Nth android.widget.EditText in a uiautomator
# dump (Compose OutlinedTextFields surface as EditText in the accessibility
# tree; on the native login screen 1st = email, 2nd = password). Prints "x y"
# for `adb shell input tap`, prints nothing when absent — never fatal.
edittext_center () {
  python3 - "$2" "$1" <<'PYEOF'
import re, sys
try:
    xml = open(sys.argv[1], encoding="utf-8", errors="ignore").read()
except OSError:
    sys.exit(0)
idx = int(sys.argv[2])
hits = [
    ((int(m.group(1)) + int(m.group(3))) // 2, (int(m.group(2)) + int(m.group(4))) // 2)
    for m in re.finditer(
        r'<node[^>]*class="android\.widget\.EditText"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"',
        xml,
    )
]
if len(hits) >= idx:
    print(f"{hits[idx - 1][0]} {hits[idx - 1][1]}")
PYEOF
}

# t242 TYPED-TEXT PROOF: fresh dump — did the typed text actually land in the
# login form's EditTexts? #1's text attr must contain the seeded address,
# #2's must be non-empty (checked by LENGTH only — the password itself is
# NEVER printed, here or in the evidence file). Appends
#   typed-email-registered=yes/no
#   typed-password-registered=yes/no
# to screenshots/login-typed-check.txt. Never fatal: a missing dump or a
# parse hiccup just records "no". Field order assumption is the same one
# edittext_center documents (1st = email, 2nd = password).
check_typed_text () {
  adbt 20 uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  timeout 15 adb pull /sdcard/ui.xml /tmp/ui.xml > /dev/null 2>&1 || true
  python3 - /tmp/ui.xml >> screenshots/login-typed-check.txt 2>/dev/null <<'PYEOF'
import re, sys
email_ok, pass_ok = "no", "no"
try:
    xml = open(sys.argv[1], encoding="utf-8", errors="ignore").read()
except OSError:
    xml = ""
fields = []
for n in re.findall(r"<node\b[^>]*>", xml):
    if 'class="android.widget.EditText"' in n:
        m = re.search(r'\btext="([^"]*)"', n)
        fields.append(m.group(1) if m else "")
if len(fields) >= 1 and "buyer1@zylod.bd" in fields[0]:
    email_ok = "yes"
if len(fields) >= 2 and len(fields[1]) > 0:
    pass_ok = "yes"
print(f"typed-email-registered={email_ok}")
print(f"typed-password-registered={pass_ok}")
PYEOF
}

# t249 ADMIN TYPED-TEXT PROOF: check_typed_text for the admin segment — the
# identical dump/pull/parse shape, but the email needle is the SEEDED
# ADMIN's address (market@zylod.bd, registered by scripts/qa/
# seed-marketplace.mjs) and the verdict lands in
# screenshots/admin-login-check.txt with admin-prefixed keys
# (admin-email-registered / admin-password-registered). The password is
# checked by LENGTH only — never printed, here or in the evidence file.
# Appends exactly two lines per call (email line first) so tail -2 is always
# the newest pair. Never fatal: a missing dump or a parse hiccup just
# records "no". Field order assumption is the same one edittext_center
# documents (1st = email, 2nd = password).
check_admin_typed_text () {
  adbt 20 uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  timeout 15 adb pull /sdcard/ui.xml /tmp/ui.xml > /dev/null 2>&1 || true
  python3 - /tmp/ui.xml >> screenshots/admin-login-check.txt 2>/dev/null <<'PYEOF'
import re, sys
email_ok, pass_ok = "no", "no"
try:
    xml = open(sys.argv[1], encoding="utf-8", errors="ignore").read()
except OSError:
    xml = ""
fields = []
for n in re.findall(r"<node\b[^>]*>", xml):
    if 'class="android.widget.EditText"' in n:
        m = re.search(r'\btext="([^"]*)"', n)
        fields.append(m.group(1) if m else "")
if len(fields) >= 1 and "market@zylod.bd" in fields[0]:
    email_ok = "yes"
if len(fields) >= 2 and len(fields[1]) > 0:
    pass_ok = "yes"
print(f"admin-email-registered={email_ok}")
print(f"admin-password-registered={pass_ok}")
PYEOF
}

# t238: close the soft keyboard if it is showing (BACK dismisses the IME
# before it pops a route) so it cannot cover the next EditText tap.
hide_ime () {
  if timeout 20 adb shell dumpsys input_method 2>/dev/null | grep -q "mInputShown=true"; then
    adbt 20 input keyevent 4
    sleep 1
  fi
}

# t243: does ANY EditText in a uiautomator dump carry the needle in its
# text/hint/content-desc? uiautomator has no separate hint attr — Compose
# surfaces a field's label in text= while the field is empty — so all three
# attrs are checked. Exit 0 = present (the dialog is still contaminating
# the EditText list), exit 1 = absent/undumpable. Never fatal.
edittext_mentions () { # needle dump_file
  python3 - "$1" "$2" <<'PYEOF'
import re, sys
try:
    xml = open(sys.argv[2], encoding="utf-8", errors="ignore").read()
except OSError:
    sys.exit(1)
needle = sys.argv[1]
for n in re.findall(r"<node\b[^>]*>", xml):
    if 'class="android.widget.EditText"' not in n:
        continue
    hay = " ".join(re.findall(r'\b(?:text|hint|content-desc)="([^"]*)"', n))
    if needle in hay:
        sys.exit(0)
sys.exit(1)
PYEOF
}

# t243 ROBUST DIALOG DISMISSAL: the social consent dialog ("Sign in with
# your email" — Email + "Display name (optional)" — Cancel/Continue) sits
# OVER the main login form after capture 04; while it is open the form's
# EditText taps + typing land in the DIALOG and no Login click reaches the
# form button (t242's typed-email-registered=no/no, zero submits). Chain:
# attempt 1 Cancel via tap_clickable_text, attempt 2 Cancel via tap_text,
# then ONE keyevent 4 BACK as the final fallback — each step followed by
# sleep 2 + a fresh dump verifying the marker text is GONE. Still present
# after everything: capture screenshots/04z-dialog-stuck.png (diagnostic)
# and continue anyway (returns 1, never fatal). Returns 0 when the dialog
# is gone (or never was up).
dismiss_email_dialog () {
  local marker_present=1
  local i
  for i in 1 2; do
    if ! any_text_on_screen "Display name" "Sign in with your email"; then
      marker_present=0
      break
    fi
    echo "dismiss_email_dialog: consent dialog detected (attempt $i) — tapping Cancel"
    if [ "$i" -eq 1 ]; then
      tap_clickable_text "Cancel" || true
    else
      tap_text "Cancel" || true
    fi
    sleep 2
  done
  if [ "$marker_present" -eq 1 ] && any_text_on_screen "Display name" "Sign in with your email"; then
    echo "dismiss_email_dialog: Cancel taps failed — keyevent 4 (BACK) once"
    adbt 20 input keyevent 4
    sleep 2
  fi
  if any_text_on_screen "Display name" "Sign in with your email"; then
    echo "::warning::dismiss_email_dialog: consent dialog STILL open after 2 Cancel attempts + BACK — capturing screenshots/04z-dialog-stuck.png (diagnostic) and continuing"
    cap screenshots/04z-dialog-stuck.png
    return 1
  fi
  echo "dismiss_email_dialog: consent dialog dismissed (or never open) ✓"
  return 0
}

# t241: current pid of the debug app (FIRST token — pidof can print several
# space-separated pids and logcat --pid accepts only one). Empty when the
# app is not running; callers fall back to unfiltered dumps. Never fatal.
app_pid () {
  timeout 10 adb shell pidof com.zylod.wholesale.debug 2>/dev/null | tr -d '\r' | awk '{print $1}' || true
}

# ── t249-f DETERMINISTIC SESSION INJECTION ─────────────────────────────────
# Host-side API base for the REAL backend (host loopback — the same server
# the app reaches as http://10.0.2.2:3000; every existing curl in this
# script already uses 127.0.0.1:3000). Injection globals are reset per call.
HOST_API_BASE="http://127.0.0.1:3000"
INJECTION_WEB_DEEPLINK="zylod://privacy-policy" # short Tier-3 page -> guarantees a live WebView (the bridge host)
INJECTION_METHOD="none"
INJECTION_REASON="not attempted"

# t249-f (1): REAL login against the served backend. Request/response
# contract copied verbatim from src/app/api/auth/login/route.ts: POST JSON
# {email, password} -> 200 {success:true, token, requires2FA:false, user:{...}}
# (token is a TOP-LEVEL field, route.ts:167-182). Sets TOKEN +
# API_LOGIN_REASON + API_LOGIN_USER_JSON (t249-g: the response's user object
# as compact ASCII-safe JSON — the broadcast receiver re-parses it with the
# app's own serializer and stores the profile exactly like a real login).
# The password is never echoed; the reason carries a token LENGTH only.
api_login_token () { # email password
  TOKEN=""
  API_LOGIN_REASON="curl failed"
  API_LOGIN_USER_JSON=""
  local resp
  resp=$(timeout 20 curl -s -X POST "$HOST_API_BASE/api/auth/login" \
    -H 'Content-Type: application/json' \
    -d "{\"email\":\"$1\",\"password\":\"$2\"}" 2>/dev/null || true)
  if [ -z "$resp" ]; then
    API_LOGIN_REASON="login API returned an empty response"
    return 1
  fi
  TOKEN=$(printf '%s' "$resp" | python3 -c "import json,sys
try:
    d = json.load(sys.stdin)
except Exception:
    sys.exit(0)
t = d.get('token')
if isinstance(t, str) and t:
    print(t)" 2>/dev/null || true)
  if [ -z "$TOKEN" ]; then
    API_LOGIN_REASON="login API gave no token (non-200 or bad credentials; response $(printf '%s' "$resp" | wc -c) bytes)"
    return 1
  fi
  # t249-g: the login response's user object (route.ts:171-181) for the
  # broadcast receiver. Compact separators + ensure_ascii so it survives the
  # adb-shell round-trip untouched. Contains no secrets (id/email/etc only).
  API_LOGIN_USER_JSON=$(printf '%s' "$resp" | python3 -c "import json,sys
try:
    d = json.load(sys.stdin)
except Exception:
    sys.exit(0)
u = d.get('user')
if isinstance(u, dict) and isinstance(u.get('id'), str) and u.get('id'):
    print(json.dumps(u, separators=(',', ':'), ensure_ascii=True))" 2>/dev/null || true)
  API_LOGIN_REASON="ok (token ${#TOKEN} chars)"
  return 0
}

# t249-f (2a): pick the WebView page target's webSocketDebuggerUrl from the
# devtools HTTP endpoint (after `adb forward tcp:9222 localabstract:...`).
# Prefers the SPA page (origin 10.0.2.2:3000), falls back to any page target
# (the bridge object is installed on every shell page — NativeWebViewPool
# adds the JS interface at WebView creation, before loadUrl). Prints the URL
# or nothing; never fatal.
cdp_list_page_wsurl () {
  timeout 10 curl -s http://127.0.0.1:9222/json/list > /tmp/cdp-list.json 2>/dev/null || true
  [ -s /tmp/cdp-list.json ] || return 1
  python3 - /tmp/cdp-list.json <<'PYEOF'
import json, sys
try:
    targets = json.load(open(sys.argv[1], encoding="utf-8", errors="ignore"))
except Exception:
    sys.exit(0)
if not isinstance(targets, list):
    sys.exit(0)
pages = [t for t in targets if isinstance(t, dict) and t.get("type") == "page"]
spa = [t for t in pages if "10.0.2.2:3000" in (t.get("url") or "")]
pick = spa or pages
if pick:
    ws = pick[0].get("webSocketDebuggerUrl") or ""
    if ws:
        print(ws)
PYEOF
}

# t249-f (2b): ONE CDP Runtime.evaluate over a raw WebSocket — python3
# stdlib only (socket + the RFC6455 handshake + one masked text frame), no
# external deps. Prints the eval result value, or a WS-* failure marker with
# a non-zero exit. The expression must be self-contained JS.
cdp_eval () { # wsurl expression [timeout_seconds]
  python3 - "$1" "$2" "${3:-15}" <<'PYEOF'
import base64, json, os, socket, struct, sys, time
from urllib.parse import urlparse
wsurl, expr = sys.argv[1], sys.argv[2]
limit = float(sys.argv[3]) if len(sys.argv) > 3 else 15.0
u = urlparse(wsurl)
host, port, path = u.hostname or "127.0.0.1", u.port or 9222, u.path or "/"
try:
    s = socket.create_connection((host, port), timeout=limit)
except OSError:
    print("WS-CONNECT-FAILED"); sys.exit(1)
s.settimeout(limit)
key = base64.b64encode(os.urandom(16)).decode()
req = (f"GET {path} HTTP/1.1\r\nHost: {host}:{port}\r\nUpgrade: websocket\r\n"
       f"Connection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n")
s.sendall(req.encode())
buf = b""
try:
    while b"\r\n\r\n" not in buf:
        chunk = s.recv(4096)
        if not chunk:
            break
        buf += chunk
except OSError:
    print("WS-HANDSHAKE-FAILED"); sys.exit(1)
if b" 101 " not in buf.split(b"\r\n", 1)[0]:
    print("WS-UPGRADE-FAILED"); sys.exit(1)
rest = buf.split(b"\r\n\r\n", 1)[1]
payload = json.dumps({"id": 1, "method": "Runtime.evaluate",
                      "params": {"expression": expr, "returnByValue": True}}).encode()
mask = os.urandom(4)
head = b"\x81"
n = len(payload)
if n < 126:
    head += bytes([0x80 | n])
elif n < 65536:
    head += bytes([0x80 | 126]) + struct.pack(">H", n)
else:
    head += bytes([0x80 | 127]) + struct.pack(">Q", n)
s.sendall(head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))

def recv_exact(k):
    global rest
    while len(rest) < k:
        chunk = s.recv(65536)
        if not chunk:
            raise OSError("eof")
        rest += chunk
    out, rest = rest[:k], rest[k:]
    return out

deadline = time.time() + limit
reply = None
while time.time() < deadline:
    try:
        b1, b2 = recv_exact(2)
    except (OSError, socket.timeout):
        break
    opcode = b1 & 0x0F
    ln = b2 & 0x7F
    if ln == 126:
        try:
            ln = struct.unpack(">H", recv_exact(2))[0]
        except OSError:
            break
    elif ln == 127:
        try:
            ln = struct.unpack(">Q", recv_exact(8))[0]
        except OSError:
            break
    try:
        data = recv_exact(ln) if ln else b""
    except OSError:
        break
    if opcode == 0x8:
        break
    if opcode in (0x9, 0xA):
        continue  # ping/pong — nothing to answer within a one-shot eval
    try:
        msg = json.loads(data.decode("utf-8", "ignore"))
    except Exception:
        continue
    if isinstance(msg, dict) and msg.get("id") == 1:
        reply = msg
        break
s.close()
if reply is None:
    print("WS-EVAL-NO-RESPONSE"); sys.exit(2)
result = reply.get("result") or {}
if result.get("exceptionDetails"):
    print("WS-EVAL-EXCEPTION"); sys.exit(3)
val = result.get("result", {}).get("value")
# Strings print raw (the caller string-compares the contract value
# "zylod-inject-ok"); anything else prints as JSON for the evidence line.
print(val if isinstance(val, str) else json.dumps(val))
PYEOF
}

# t249-f (2c+3): the full deterministic session injection.
#   1. REAL login via the backend API (api_login_token).
#   2. ensure_home + open the short Tier-3 page (a live shell WebView that
#      carries window.ZylodNativeBridge).
#   3. CDP Runtime.evaluate -> ZylodNativeBridge.setAuthToken('<token>') —
#      the app itself writes auth_token into its OWN EncryptedSharedPreferences
#      store (the only writer that can produce a readable ciphertext; a
#      host-side plaintext prefs write is impossible against that store).
#   4. Prove the write: secure prefs file present via run-as.
#   5. Cold start: force-stop -> logcat -c (clean buffer for the role's
#      post-relaunch verification) -> monkey relaunch -> ensure_home.
# Evidence lands in $4 (injection-method / api-login / bridge-eval /
# prefs-written / failure-reason — passwords length-only). Returns 0 when
# every step succeeded (INJECTION_REASON="ok"); 1 otherwise with the verbatim
# reason. Never fatal to the run (callers degrade to the honest gate path).
inject_session () { # email password role evidence_file diag_prefix
  local email="$1" password="$2" role="$3" evfile="$4" diag="$5"
  INJECTION_METHOD="none"
  INJECTION_REASON="not attempted"
  local pid candidates sock wsurl evalout prefs_list attempt
  {
    echo "=== $role session injection $(date -u '+%Y-%m-%dT%H:%M:%SZ') ==="
    echo "$role-credentials-source=scripts/qa/seed-marketplace.mjs (password length $(printf '%s' "$password" | wc -c), never printed)"
  } >> "$evfile" 2>/dev/null || true
  # (1) real login
  if ! api_login_token "$email" "$password"; then
    INJECTION_REASON="api-login failed: $API_LOGIN_REASON"
    echo "injection-method=none" >> "$evfile" 2>/dev/null || true
    echo "api-login=err" >> "$evfile" 2>/dev/null || true
    echo "$role-failure-reason=$INJECTION_REASON" >> "$evfile" 2>/dev/null || true
    echo "::warning::inject_session($role): $INJECTION_REASON"
    return 1
  fi
  echo "api-login=ok" >> "$evfile" 2>/dev/null || true
  echo "api-login-detail=$API_LOGIN_REASON" >> "$evfile" 2>/dev/null || true
  case "$TOKEN" in
    *[!A-Za-z0-9._-]*|'')
      INJECTION_REASON="login token has an unexpected shape (length ${#TOKEN}, refused for safe JS embedding)"
      echo "injection-method=none" >> "$evfile" 2>/dev/null || true
      echo "prefs-written=no" >> "$evfile" 2>/dev/null || true
      echo "$role-failure-reason=$INJECTION_REASON" >> "$evfile" 2>/dev/null || true
      echo "::warning::inject_session($role): $INJECTION_REASON"
      return 1
      ;;
  esac
  # (2) a live shell WebView — home first (deep links fired off-home queue),
  # then the short Tier-3 privacy-policy page.
  ensure_home || echo "::warning::inject_session($role): ensure_home failed — the WebView deeplink may queue; CDP below will fail with its own reason"
  adbt 15 am start -a android.intent.action.VIEW -d "$INJECTION_WEB_DEEPLINK" com.zylod.wholesale.debug >/dev/null 2>&1
  sleep 12
  # (3) the app's WebView devtools socket (debug build -> remote debugging on)
  pid=$(app_pid)
  candidates=$(timeout 10 adb shell cat /proc/net/unix 2>/dev/null | tr -d '\r' | grep -o 'webview_devtools_remote[A-Za-z0-9_]*' | sort -u || true)
  sock=""
  if [ -n "$pid" ]; then
    sock=$(printf '%s\n' "$candidates" | grep "^webview_devtools_remote_${pid}$" || true)
  fi
  [ -n "$sock" ] || sock=$(printf '%s\n' "$candidates" | grep -v '^$' | head -1 || true)
  if [ -z "$sock" ]; then
    INJECTION_REASON="no WebView devtools socket in /proc/net/unix (pid=${pid:-none} — WebView not up or remote debugging unavailable)"
    echo "injection-method=none" >> "$evfile" 2>/dev/null || true
    echo "prefs-written=no" >> "$evfile" 2>/dev/null || true
    echo "$role-failure-reason=$INJECTION_REASON" >> "$evfile" 2>/dev/null || true
    echo "::warning::inject_session($role): $INJECTION_REASON"
    cap "screenshots/$diag-inject-webview-missing.png"
    return 1
  fi
  # (3b) forward + list + eval, 3 attempts (the SPA document can still be
  # loading when the first /json/list lands).
  evalout=""
  for attempt in 1 2 3; do
    timeout 10 adb forward tcp:9222 "localabstract:$sock" >/dev/null 2>&1 || true
    wsurl=$(cdp_list_page_wsurl || true)
    if [ -n "$wsurl" ]; then
      evalout=$(cdp_eval "$wsurl" "(function(){try{if (window.ZylodNativeBridge && typeof window.ZylodNativeBridge.setAuthToken==='function'){window.ZylodNativeBridge.setAuthToken('$TOKEN');return 'zylod-inject-ok';}return 'zylod-bridge-missing';}catch(e){return 'zylod-inject-err:'+e;}})()" 15 || true)
      [ "$evalout" = "zylod-inject-ok" ] && break
    else
      evalout="no-page-target"
    fi
    sleep 5
  done
  echo "bridge-eval=$evalout" >> "$evfile" 2>/dev/null || true
  if [ "$evalout" != "zylod-inject-ok" ]; then
    INJECTION_REASON="CDP Runtime.evaluate did not return zylod-inject-ok (got: ${evalout:-empty}; socket=$sock)"
    echo "injection-method=none" >> "$evfile" 2>/dev/null || true
    echo "prefs-written=no" >> "$evfile" 2>/dev/null || true
    echo "$role-failure-reason=$INJECTION_REASON" >> "$evfile" 2>/dev/null || true
    echo "::warning::inject_session($role): $INJECTION_REASON"
    cap "screenshots/$diag-inject-bridge-failed.png"
    timeout 10 adb forward --remove tcp:9222 >/dev/null 2>&1 || true
    return 1
  fi
  INJECTION_METHOD="cdp-webview-bridge"
  # (4) let SharedPreferences.apply() flush, then prove the store file exists
  sleep 3
  timeout 10 adb forward --remove tcp:9222 >/dev/null 2>&1 || true
  prefs_list=$(timeout 15 adb shell run-as com.zylod.wholesale.debug ls shared_prefs 2>/dev/null | tr -d '\r' || true)
  if printf '%s\n' "$prefs_list" | grep -q '^zylod_secure.xml$'; then
    echo "prefs-written=yes" >> "$evfile" 2>/dev/null || true
    echo "secure-prefs-file=shared_prefs/zylod_secure.xml present (values encrypted by the app itself — content unreadable by design)" >> "$evfile" 2>/dev/null || true
  else
    INJECTION_REASON="shared_prefs/zylod_secure.xml missing after the bridge write (run-as ls saw: ${prefs_list:-nothing})"
    echo "prefs-written=no" >> "$evfile" 2>/dev/null || true
    echo "$role-failure-reason=$INJECTION_REASON" >> "$evfile" 2>/dev/null || true
    echo "::warning::inject_session($role): $INJECTION_REASON"
    return 1
  fi
  # (5) cold start so the verdict proves the token SURVIVED a restart
  adbt 15 am force-stop com.zylod.wholesale.debug >/dev/null 2>&1 || true
  adbt 10 logcat -c >/dev/null 2>&1 || true
  adbt 20 monkey -p com.zylod.wholesale.debug -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 || true
  sleep 10
  if ! ensure_home; then
    INJECTION_REASON="post-relaunch ensure_home failed — home never mounted (role deeplinks would queue)"
    echo "$role-failure-reason=$INJECTION_REASON" >> "$evfile" 2>/dev/null || true
    echo "::warning::inject_session($role): $INJECTION_REASON"
    return 1
  fi
  INJECTION_REASON="ok"
  echo "injection-method=$INJECTION_METHOD" >> "$evfile" 2>/dev/null || true
  echo "inject_session($role): session injected ✓ (method=$INJECTION_METHOD) — cold start on home"
  return 0
}

# t249-g (replaces inject_session's CDP delivery — that function stays above
# for reference but is NEVER called): the deterministic session injection,
# broadcast-receiver edition.
#   1. REAL login via the backend API (api_login_token, reused verbatim:
#      token is a TOP-LEVEL field, route.ts:167-182) — the response's user
#      JSON rides along (API_LOGIN_USER_JSON) and is passed to the receiver,
#      which re-parses it with the app's own serializer and stores the
#      profile exactly like a real login (SessionManager.setSession).
#   2. ensure_home FIRST — a manifest-declared receiver is not delivered to
#      a STOPPED app; the process must be alive (it is: the app launched at
#      the top of this script and has been used since).
#   3. am broadcast -a com.zylod.wholesale.DEBUG_SET_SESSION --es token ...
#      --es user_json ... --es user_type ... (adbt wrapper). The user JSON is
#      POSIX-shlex-quoted so the adb-shell remote re-split cannot mangle it
#      (adb joins argv; the device shell strips the quotes back off).
#   4. Delivery proof: poll logcat for the receiver's ZylodDebugSession
#      "session injected user_type=<role>" line (up to 15s). The receiver
#      NEVER logs the token (length only). t249-i: the buffer is cleared
#      BEFORE the broadcast (a clear AFTER it erased the proof line before
#      the poll ran — broadcast-delivered=no recorded despite delivery) and
#      there is NO clear between the broadcast and this poll; the
#      pre-broadcast clear still keeps the poll unambiguous across roles
#      (a previous role's line cannot false-match).
#   5. Cold start: am force-stop -> logcat -c (clean buffer for the role's
#      post-relaunch verification) -> monkey relaunch -> ensure_home — the
#      verdict proves the session SURVIVED a process restart.
# Evidence lands in $4: injection-method / api-login / broadcast-delivered /
# broadcast-log / session-user-type / failure-reason — passwords and tokens
# NEVER printed (lengths only). Returns 0 when every step succeeded
# (BROADCAST_REASON="ok"); 1 otherwise with the verbatim reason. Never fatal
# to the run (callers degrade to the honest gate path).
broadcast_inject_session () { # email password role evidence_file [warm]
  local email="$1" password="$2" role="$3" evfile="$4"
  BROADCAST_REASON="not attempted"
  API_LOGIN_USER_JSON=""
  local bcast_out logline user_json_sq poll receiver_reg receiver_reg_val
  {
    echo "=== $role session injection (t249-g debug-broadcast) $(date -u '+%Y-%m-%dT%H:%M:%SZ') ==="
    echo "$role-credentials-source=scripts/qa/seed-marketplace.mjs (password length $(printf '%s' "$password" | wc -c), never printed)"
  } >> "$evfile" 2>/dev/null || true
  # (1) real login — TOKEN + the login response's user JSON.
  if ! api_login_token "$email" "$password"; then
    BROADCAST_REASON="api-login failed: $API_LOGIN_REASON"
    echo "injection-method=none" >> "$evfile" 2>/dev/null || true
    echo "api-login=err" >> "$evfile" 2>/dev/null || true
    echo "broadcast-delivered=no" >> "$evfile" 2>/dev/null || true
    echo "session-user-type=$role" >> "$evfile" 2>/dev/null || true
    echo "$role-failure-reason=$BROADCAST_REASON" >> "$evfile" 2>/dev/null || true
    echo "::warning::broadcast_inject_session($role): $BROADCAST_REASON"
    return 1
  fi
  echo "api-login=ok" >> "$evfile" 2>/dev/null || true
  echo "api-login-detail=$API_LOGIN_REASON" >> "$evfile" 2>/dev/null || true
  # The token is embedded in a remote shell command — refuse any character
  # outside the opaque-token alphabet (same shape gate as the CDP path).
  case "$TOKEN" in
    *[!A-Za-z0-9._-]*|'')
      BROADCAST_REASON="login token has an unexpected shape (length ${#TOKEN}, refused for safe shell embedding)"
      echo "injection-method=none" >> "$evfile" 2>/dev/null || true
      echo "broadcast-delivered=no" >> "$evfile" 2>/dev/null || true
      echo "session-user-type=$role" >> "$evfile" 2>/dev/null || true
      echo "$role-failure-reason=$BROADCAST_REASON" >> "$evfile" 2>/dev/null || true
      echo "::warning::broadcast_inject_session($role): $BROADCAST_REASON"
      return 1
      ;;
  esac
  # (2) the process must be ALIVE to receive a manifest broadcast — home
  # first (also the state every later deeplink needs).
  if ! ensure_home; then
    BROADCAST_REASON="ensure_home failed before the broadcast — a stopped app does not receive manifest broadcasts and later deeplinks would queue"
    echo "injection-method=none" >> "$evfile" 2>/dev/null || true
    echo "broadcast-delivered=no" >> "$evfile" 2>/dev/null || true
    echo "session-user-type=$role" >> "$evfile" 2>/dev/null || true
    echo "$role-failure-reason=$BROADCAST_REASON" >> "$evfile" 2>/dev/null || true
    echo "::warning::broadcast_inject_session($role): $BROADCAST_REASON"
    return 1
  fi
  # t249-i DEFECT 1 FIX: clear the logcat buffer BEFORE the broadcast. The
  # old code cleared ~2s AFTER it (between the broadcast and the poll),
  # erasing the receiver's "session injected user_type=..." proof line
  # before the ≤15s poll could match — broadcast-delivered=no was recorded
  # despite delivery (proven by the empty-prefs → authed admin fetches with
  # zero 401/403 in artifact 13006945695). NO clear between the broadcast
  # and the poll below.
  adbt 10 logcat -c >/dev/null 2>&1 || true
  # (3) the broadcast. user_json is shlex-quoted for the adb remote shell
  # (bare JSON would lose its quotes to the device's re-splitting shell).
  # Omitted entirely when the login response had no user object — the
  # receiver then degrades per its own contract.
  logline=""
  if [ -n "$API_LOGIN_USER_JSON" ]; then
    user_json_sq=$(printf '%s' "$API_LOGIN_USER_JSON" | python3 -c "import shlex,sys
try:
    print(shlex.quote(sys.stdin.read()))
except Exception:
    pass" 2>/dev/null || true)
    echo "user-json-passed=yes ($(printf '%s' "$API_LOGIN_USER_JSON" | wc -c) bytes)" >> "$evfile" 2>/dev/null || true
    bcast_out=$(adbt 20 am broadcast -a com.zylod.wholesale.DEBUG_SET_SESSION -n com.zylod.wholesale.debug/com.zylod.wholesale.debug.DebugSessionReceiver --es token "$TOKEN" --es user_json "$user_json_sq" --es user_type "$role" 2>&1 || true)
  else
    echo "user-json-passed=no (receiver builds its minimal fallback)" >> "$evfile" 2>/dev/null || true
    bcast_out=$(adbt 20 am broadcast -a com.zylod.wholesale.DEBUG_SET_SESSION -n com.zylod.wholesale.debug/com.zylod.wholesale.debug.DebugSessionReceiver --es token "$TOKEN" --es user_type "$role" 2>&1 || true)
  fi
  echo "broadcast-ack=$(printf '%s' "$bcast_out" | grep -m1 'Broadcast completed' || true)" >> "$evfile" 2>/dev/null || true
  # t249-h registration proof — dumpsys of the INSTALLED debug package (the
  # debug build's applicationId is com.zylod.wholesale.debug via
  # applicationIdSuffix ".debug"; dumping com.zylod.wholesale would query a
  # package that is not on the emulator and always read "no"). The merged
  # manifest must list DebugSessionReceiver there; receiver-registered=no
  # goes verbatim into the failure-reason line if delivery then fails.
  receiver_reg=$(adbt 15 dumpsys package com.zylod.wholesale.debug 2>/dev/null | grep -c DebugSessionReceiver | tr -d '[:space:]' || true)
  case "$receiver_reg" in ''|*[!0-9]*) receiver_reg=0 ;; esac
  if [ "$receiver_reg" -gt 0 ]; then
    receiver_reg_val=yes
    echo "receiver-registered=yes" >> "$evfile" 2>/dev/null || true
    echo "receiver-registered-detail=$receiver_reg DebugSessionReceiver reference(s) in dumpsys package com.zylod.wholesale.debug" >> "$evfile" 2>/dev/null || true
  else
    receiver_reg_val=no
    echo "receiver-registered=no" >> "$evfile" 2>/dev/null || true
    echo "receiver-registered-detail=dumpsys package com.zylod.wholesale.debug lists no DebugSessionReceiver" >> "$evfile" 2>/dev/null || true
  fi
  # (4) delivery proof — the receiver's own log line (up to 15s). t249-i:
  # the buffer was cleared BEFORE the broadcast above and is NOT cleared
  # here — a clear between the broadcast and this poll is what erased the
  # proof line (t249-i defect 1). The pre-broadcast clear still keeps the
  # poll unambiguous across roles (a previous role's line cannot match:
  # the grep pins user_type=$role, and any older line was wiped pre-broadcast).
  for poll in 1 2 3 4 5; do
    sleep 2
    logline=$(timeout 10 adb logcat -d -s ZylodDebugSession 2>/dev/null | grep -m1 "session injected user_type=$role" | tr -d '\r' || true)
    [ -n "$logline" ] && break
  done
  if [ -z "$logline" ]; then
    BROADCAST_REASON="no ZylodDebugSession 'session injected user_type=$role' line within 15s — receiver-registered=$receiver_reg_val (t249-h dumpsys), receiver not registered, app stopped, or the write failed (broadcast ack: $(printf '%s' "$bcast_out" | grep -m1 'Broadcast completed' || echo none))"
    echo "injection-method=none" >> "$evfile" 2>/dev/null || true
    echo "broadcast-delivered=no" >> "$evfile" 2>/dev/null || true
    echo "session-user-type=$role" >> "$evfile" 2>/dev/null || true
    echo "$role-failure-reason=$BROADCAST_REASON" >> "$evfile" 2>/dev/null || true
    echo "::warning::broadcast_inject_session($role): $BROADCAST_REASON"
    return 1
  fi
  echo "broadcast-delivered=yes" >> "$evfile" 2>/dev/null || true
  echo "broadcast-log=$logline" >> "$evfile" 2>/dev/null || true
  echo "session-user-type=$role" >> "$evfile" 2>/dev/null || true
  # t249-j: the receiver logs committed=true only after its synchronous
  # EncryptedSharedPreferences write returned true.
  case "$logline" in
    *committed=true*) echo "receiver-commit-ack=yes" >> "$evfile" 2>/dev/null || true ;;
    *) echo "receiver-commit-ack=no" >> "$evfile" 2>/dev/null || true ;;
  esac
  # (5) cold start so the verdict proves the session SURVIVED a restart
  # t249-j: give QueuedWork a grace window; commit() makes this redundant but harmless.
  # t274d WARM mode (5th arg): SKIP the cold-start dance — write the session
  # into the LIVE process and return. The cold-start dance recreated the
  # exact condition that breaks the money-path captures: on every fresh
  # process the native PDP route activates but its content never renders
  # within ANY poll window (runs 41698812091 / 41707303870 / 41720404142 /
  # 41736002177 — the t274c routing logs prove the deeplink navigates and
  # the NavHost route flips to product-detail/{productId} while the screen
  # stays empty), while the SAME deeplink on a mature process renders the
  # PDP in ≤6s (capture 06, every single run). The receiver's synchronous
  # commit() lands in the live store and SessionManager.token() reads prefs
  # per call, so the very next checkout/PDP VM sees the buyer session.
  # Survival-across-restart is already proven by this helper's cold-start
  # invocations earlier in the same run.
  if [ "${5:-}" = "warm" ]; then
    echo "injection-method=debug-broadcast-receiver-warm" >> "$evfile" 2>/dev/null || true
    echo "broadcast_inject_session($role): session injected ✓ (method=debug-broadcast-receiver-warm) — live process kept warm"
    BROADCAST_REASON="ok"
    return 0
  fi
  sleep 2
  adbt 15 am force-stop com.zylod.wholesale.debug >/dev/null 2>&1 || true
  adbt 10 logcat -c >/dev/null 2>&1 || true
  adbt 20 monkey -p com.zylod.wholesale.debug -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 || true
  sleep 10
  if ! ensure_home; then
    BROADCAST_REASON="post-relaunch ensure_home failed — home never mounted (role deeplinks would queue; the session itself was persisted)"
    echo "$role-failure-reason=$BROADCAST_REASON" >> "$evfile" 2>/dev/null || true
    echo "::warning::broadcast_inject_session($role): $BROADCAST_REASON"
    return 1
  fi
  BROADCAST_REASON="ok"
  echo "injection-method=debug-broadcast-receiver" >> "$evfile" 2>/dev/null || true
  echo "broadcast_inject_session($role): session injected ✓ (method=debug-broadcast-receiver) — cold start on home"
  return 0
}


# t241: login evidence — REAL shared_prefs dump. t239's
# `run-as ... sh -c 'cat shared_prefs/*.xml'` relied on a glob that never
# expanded inside run-as on the CI image, so login-prefs.txt held a useless
# listing of the data dir instead of the token prefs. Now: list
# shared_prefs, then cat every *.xml found (relative paths under run-as,
# per-file head -80 so one huge xml cannot drown the rest). Never fatal.
dump_login_prefs () {
  {
    echo "=== shared_prefs ($(date -u '+%Y-%m-%dT%H:%M:%SZ')) ==="
    PREFS_FILES=$(timeout 15 adb shell run-as com.zylod.wholesale.debug ls shared_prefs 2>/dev/null | tr -d '\r' || true)
    echo "$PREFS_FILES"
    for xml in $PREFS_FILES; do
      case "$xml" in
        *.xml)
          echo "===== shared_prefs/$xml ====="
          timeout 15 adb shell run-as com.zylod.wholesale.debug cat "shared_prefs/$xml" 2>/dev/null | head -80 || true
          ;;
      esac
    done
  } > screenshots/login-prefs.txt 2>&1 || true
}

# t241: auth logcat at decision time, scoped to the app's own pid when it
# is alive (--pid — the whole-device grep drowned in unrelated system
# lines); whole-device dump as fallback when pidof fails.
# t243 FIX: the old case-insensitive grep
# (auth|login|token|session|provenance|ServerConfig|okhttp) filled
# login-logcat.txt with ZylodProvenance lines — mislabeled evidence. Now:
# ONE raw dump to /tmp/llog.txt, then a STRICT case-sensitive filter
# (ZylodAuth|ZylodDeals|login|Login) into login-logcat.txt with a wc -l
# trace, AND the UNFILTERED last 400 lines into
# screenshots/login-logcat-full-pid.txt so nothing is hidden by the filter
# again. Never fatal.
dump_login_logcat () {
  local PID
  PID=$(app_pid)
  if [ -n "$PID" ]; then
    timeout 20 adb logcat -d --pid="$PID" > /tmp/llog.txt 2>/dev/null || true
  else
    timeout 20 adb logcat -d > /tmp/llog.txt 2>/dev/null || true
  fi
  grep -E "ZylodAuth|ZylodDeals|login|Login" /tmp/llog.txt > screenshots/login-logcat.txt 2>/dev/null || true
  wc -l screenshots/login-logcat.txt || true
  tail -400 /tmp/llog.txt > screenshots/login-logcat-full-pid.txt 2>/dev/null || true
}

# t249: ADMIN-SCOPED copies of dump_login_prefs / dump_login_logcat — same
# shape and conventions, but SEPARATE output files (admin-prefs.txt,
# admin-logcat.txt, admin-logcat-full-pid.txt) so the buyer login's
# decision-time evidence captured by login_buyer is never overwritten.
# dump_admin_logcat additionally greps the ZylodAdmin tag (the admin view-
# models' Log tag, AdminUsersViewModel.kt:360 et al). Never fatal.
dump_admin_prefs () {
  {
    echo "=== shared_prefs — admin segment ($(date -u '+%Y-%m-%dT%H:%M:%SZ')) ==="
    PREFS_FILES=$(timeout 15 adb shell run-as com.zylod.wholesale.debug ls shared_prefs 2>/dev/null | tr -d '\r' || true)
    echo "$PREFS_FILES"
    for xml in $PREFS_FILES; do
      case "$xml" in
        *.xml)
          echo "===== shared_prefs/$xml ====="
          timeout 15 adb shell run-as com.zylod.wholesale.debug cat "shared_prefs/$xml" 2>/dev/null | head -80 || true
          ;;
      esac
    done
  } > screenshots/admin-prefs.txt 2>&1 || true
}

dump_admin_logcat () {
  local PID
  PID=$(app_pid)
  if [ -n "$PID" ]; then
    timeout 20 adb logcat -d --pid="$PID" > /tmp/allog.txt 2>/dev/null || true
  else
    timeout 20 adb logcat -d > /tmp/allog.txt 2>/dev/null || true
  fi
  grep -E "ZylodAuth|ZylodDeals|ZylodAdmin|login|Login" /tmp/allog.txt > screenshots/admin-logcat.txt 2>/dev/null || true
  wc -l screenshots/admin-logcat.txt || true
  tail -400 /tmp/allog.txt > screenshots/admin-logcat-full-pid.txt 2>/dev/null || true
}

# t241: deals logcat (ZylodDeals), same --pid scoping as the login evidence
# when the app pid is available; unfiltered -s dump otherwise. Never fatal.
dump_deals_logcat () {
  local PID
  PID=$(app_pid)
  if [ -n "$PID" ]; then
    timeout 20 adb logcat -d --pid="$PID" -s ZylodDeals 2>/dev/null
  else
    timeout 20 adb logcat -d -s ZylodDeals 2>/dev/null
  fi
}

# t243: deals evidence dump — SAME treatment as dump_login_logcat (raw
# pid-scoped dump to a temp file, grep the tag from it, wc -l trace) plus
# the raw server response via curl /api/deals. Called UNCONDITIONALLY right
# after the 10-deals capture (previously these dumps ran ONLY on settle-
# timeout, so a "settled" capture left zero logcat/server evidence and a
# silent failure stayed invisible). Appends — capture 22's earlier
# settle-timeout evidence is preserved. Never fatal.
dump_deals_evidence () {
  local PID
  PID=$(app_pid)
  if [ -n "$PID" ]; then
    timeout 20 adb logcat -d --pid="$PID" > /tmp/dlog.txt 2>/dev/null || true
  else
    timeout 20 adb logcat -d > /tmp/dlog.txt 2>/dev/null || true
  fi
  {
    echo "=== 10-deals post-capture $(date -u '+%Y-%m-%dT%H:%M:%SZ') ==="
    grep -E "ZylodDeals" /tmp/dlog.txt 2>/dev/null || true
  } >> screenshots/deals-logcat.txt 2>&1 || true
  echo "deals evidence: $(wc -l < screenshots/deals-logcat.txt 2>/dev/null || echo 0) lines in deals-logcat.txt"
  timeout 10 curl -s "http://127.0.0.1:3000/api/deals?type=all&page=1&limit=5" 2>/dev/null | head -c 800 >> screenshots/server-deals.json 2>/dev/null || true
  echo >> screenshots/server-deals.json 2>/dev/null || true
  echo "deals evidence: $(wc -c < screenshots/server-deals.json 2>/dev/null || echo 0) bytes in server-deals.json"
}

# t234: deep-link capture helper — fire a VIEW intent on the debug package
# (rides onNewIntent; unknown pageIds route natively via NativePageRegistry),
# let the page settle, screenshot. Never fatal: an am start failure is
# tolerated and the capture still runs.
deeplink () { # name sleep_seconds uri
  if budget_stop; then return 0; fi
  # t269-fix2: the URI must be single-quoted FOR THE DEVICE SHELL — adb shell
  # rejoins the host args and /system/bin/sh re-parses them, so an unquoted
  # '&' split the command and am start lost the package positional (shot 61
  # resolved to Chrome's first-run instead of the app). Quotes are inert for
  # the quote-free zylod:// URIs every earlier shot uses.
  adbt 15 am start -a android.intent.action.VIEW -d "'$3'" com.zylod.wholesale.debug >/dev/null 2>&1
  sleep "$2"
  cap "screenshots/$1.png"
}

# t238: guarantee the app sits on HOME_ROUTE before a deep link fires.
# Detection uses NATIVE text unique to HomeScreen — the home feed's own
# section titles "Hot deals" / "Featured products" (lowercase; the bar's tab
# is "Hot Deals" capital-D and the deals screen title is "Hot Deals", so
# case distinguishes them). The spec's "Products" needle was REJECTED on
# purpose: "All Products" also renders on the native search screen, which
# would false-positive ensure_home right after the 11-search capture and
# re-introduce the queue desync. Chain: already-home probe → bottom-bar Home
# tab → BACK out of a fullscreen route (login/register hide the bar) → one
# more BACK → app relaunch (recovers a BACK-exited task). Returns 1 only if
# nothing worked; callers skip the link with a warning (never fatal).
ensure_home () {
  if budget_stop; then return 1; fi
  local i
  if any_text_on_screen "পাইকারি বাজার" "Deliver to" "Wholesale Marketplace"; then
    return 0
  fi
  # Reference 008 replaced the unrelated promotional carousel. Complete the
  # real guest review; never use the registration CTA to bypass it.
  if any_text_on_screen "পর্যালোচনা শেষ" "Finish review"; then
    tap_clickable_text "পর্যালোচনা শেষ" || true
    sleep 2
  elif any_text_on_screen "আপনার দোকানের জন্য পাইকারি কেনাকাটা" "Wholesale shopping for your store"; then
    tap_clickable_text "অন্য বিকল্প" || true
    sleep 1
    tap_clickable_text "অতিথি হিসেবে কেনাকাটা" || true
    sleep 1
    if any_text_on_screen "পর্যালোচনা শেষ"; then
      tap_clickable_text "পর্যালোচনা শেষ" || true
    fi
    sleep 2
  fi
  tap_tab "Home" || true
  for i in 1 2 3 4; do
    sleep 2
    any_text_on_screen "পাইকারি বাজার" "Deliver to" "Wholesale Marketplace" && return 0
  done
  # Fullscreen native routes (login, register-buyer, otp...) hide the bottom
  # bar entirely — BACK pops one route and the bar comes back.
  adbt 20 input keyevent 4
  sleep 2
  tap_tab "Home" || true
  for i in 1 2 3 4; do
    sleep 2
    any_text_on_screen "পাইকারি বাজার" "Deliver to" "Wholesale Marketplace" && return 0
  done
  adbt 20 input keyevent 4
  sleep 2
  tap_tab "Home" || true
  for i in 1 2 3 4; do
    sleep 2
    any_text_on_screen "পাইকারি বাজার" "Deliver to" "Wholesale Marketplace" && return 0
  done
  # Last resort: BACK may have exited the task to the launcher — re-launch.
  log "ensure_home: relaunching the app to recover HOME_ROUTE"
  adbt 20 monkey -p com.zylod.wholesale.debug -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
  sleep 8
  for i in 1 2 3 4; do
    sleep 2
    any_text_on_screen "পাইকারি বাজার" "Deliver to" "Wholesale Marketplace" && return 0
  done
  echo "::warning::ensure_home: HOME not detected — deep link would queue (desync risk)"
  return 1
}

# t238: deep links fired while NOT on HOME_ROUTE are queued by ZylodRoot
# (drains only on HOME_ROUTE) and flush all at once later — t237's wrong /
# byte-identical captures came from exactly that. Enforce home first; when
# home can't be reached, SKIP the link with a warning (never fatal).
guarded_deeplink () { # name sleep_seconds uri
  if budget_stop; then return 0; fi
  if ensure_home; then
    deeplink "$1" "$2" "$3"
  else
    echo "::warning::ensure_home failed — skipping '$1' capture (queue desync guard)"
  fi
}

# t244: does the CURRENT screen hold the MAIN login form — and nothing on
# top of it? Needle: "Email or Phone" — the main form's own hint (verified
# string in LoginScreen.kt; uia matching is a case-sensitive substring of
# "Email or Phone Number"). Anti-markers: "Display name" (the consent
# dialog's optional field) and "Sign in with your email" (the dialog's
# heading) — either one present means the social consent dialog is
# contaminating the screen AND the EditText list, so the mount is not clean.
# Every ui_has_text call dumps fresh; all three probes must agree. Never
# fatal (a failed dump simply reads as "not ok").
login_screen_ok () {
  ui_has_text "Email or Phone" \
    && ! ui_has_text "Display name" \
    && ! ui_has_text "Sign in with your email"
}

# t244: rebuild a CLEAN login mount from wherever we are. The guest policy
# opens the native login through the bottom-bar Profile tab, so: tap Home →
# sleep 3 → tap Profile → sleep 4 → login_screen_ok. If we were ALREADY on
# the login screen, the tab taps find no bottom bar (fullscreen routes hide
# it) and change nothing — the identity check then passes on the screen as
# it stands. A fresh Profile-tab mount can never have the consent dialog
# open (it opens ONLY via "Continue with Email"), which is exactly why
# login_buyer needs no dismiss_email_dialog at all. Returns 0 iff the main
# form is verified up (the 2-attempt policy lives in the caller). Never
# fatal.
fresh_login_mount () {
  tap_tab "Home" || true
  sleep 3
  tap_tab "Profile" || true
  sleep 4
  login_screen_ok
}

# t249: clear the buyer session the authed suite left over, so the admin
# segment can sign in as the seeded admin. The Profile screen is the only
# surface with a "Sign out" control (ProfileScreen.kt:151,
# onClick = vm::signOut — no confirmation dialog): tap the bottom-bar
# Profile tab; when the bar is unreachable (a fullscreen route hides it)
# recover via ensure_home first. Already-guest (the buyer login failed
# earlier in this run) → verified no-op. Best-effort: every step non-fatal;
# a stuck session only means login_admin honestly reports an unverified
# admin session and the three admin captures show the gate.
sign_out_current_session () {
  tap_tab "Profile" || true
  sleep 6
  if ! ui_has_text "Sign out"; then
    if ensure_home; then
      tap_tab "Profile" || true
      sleep 6
    fi
  fi
  if ! ui_has_text "Sign out"; then
    echo "sign_out_current_session: no 'Sign out' visible — already guest (or the Profile gate); nothing to clear"
    return 0
  fi
  tap_clickable_text "Sign out" || true
  sleep 6
  if ui_has_text "Sign out"; then
    echo "::warning::sign_out_current_session: 'Sign out' STILL visible after the tap — session may persist; login_admin will report the honest outcome"
    return 1
  fi
  echo "sign_out_current_session: session cleared ✓ (the next Profile tap opens the native login via the guest policy)"
  return 0
}

# t244: verdict of the LATEST check_typed_text run — it appends exactly two
# lines per call (email line first) to screenshots/login-typed-check.txt, so
# tail -2 is always the newest pair. Exit 0 iff typed-email-registered=yes.
# Never fatal (missing file / grep miss reads as "no").
typed_email_ok () {
  tail -2 screenshots/login-typed-check.txt 2>/dev/null | grep -q "^typed-email-registered=yes$"
}

# t249: verdict of the LATEST check_admin_typed_text run — same tail -2
# contract as typed_email_ok (the admin variant appends exactly two lines
# per call, admin-email-registered first). Never fatal (missing file /
# grep miss reads as "no").
admin_typed_email_ok () {
  tail -2 screenshots/admin-login-check.txt 2>/dev/null | grep -q "^admin-email-registered=yes$"
}

# t244: type BOTH login fields, each after its OWN fresh dump — the first
# tap + IME can shift the layout, so field #2's bounds come from a dump
# taken AFTER field #1 was typed (EditText#1 = email, #2 = password; Compose
# OutlinedTextFields surface in form order — same assumption edittext_center
# documents). Cadence per the t244 spec: tap → sleep 1 → input text →
# hide_ime (→ sleep 1 before the next dump). Never fatal: a missing field
# only warns; check_typed_text records what actually landed.
# t249: optional $1 = the email to type (default stays the seeded buyer);
# the admin segment passes the seeded admin's address. The password is the
# one shared seeded password seed-marketplace.mjs registers every account
# with (same string the buyer flow below already types).
login_type_fields () { # [email]
  local email="${1:-buyer1@zylod.bd}"
  adbt 20 uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  timeout 15 adb pull /sdcard/ui.xml /tmp/ui.xml > /dev/null 2>&1 || true
  local c
  c=$(edittext_center 1 /tmp/ui.xml)
  if [ -n "$c" ]; then
    adbt 20 input tap $c
    sleep 1
    adbt 20 input text "$email"
    hide_ime
    sleep 1
  else
    echo "::warning::login_type_fields: no EditText#1 (email) in the dump"
  fi
  adbt 20 uiautomator dump /sdcard/ui.xml > /dev/null 2>&1
  timeout 15 adb pull /sdcard/ui.xml /tmp/ui.xml > /dev/null 2>&1 || true
  c=$(edittext_center 2 /tmp/ui.xml)
  if [ -n "$c" ]; then
    adbt 20 input tap $c
    sleep 1
    adbt 20 input text "$ZYLOD_DEMO_PASSWORD"
    hide_ime
  else
    echo "::warning::login_type_fields: no EditText#2 (password) in the dump"
  fi
}

# t238: sign in the seeded buyer (scripts/qa/seed-marketplace.mjs:
# buyer1@zylod.bd / the disposable fixture password) on the NATIVE login screen, then VERIFY the
# session. Returns 0 when auth is verified, 1 otherwise (caller continues as
# guest — never fatal).
#
# WHY NOT the "Continue with Email" dialog: SocialConsentDialog collects
# email + DISPLAY NAME and runs the social exchange — it has NO password
# field and its "Continue" button is not the credential submit. The real
# email + password + "Login" form sits directly on the main login screen
# (LoginScreen.kt).
#
# t244 STATE MACHINE (replaces the t243 dismiss-then-type flow): t243's run
# typed nothing (typed-email-registered=no) and submitted nothing — the
# dismiss_email_dialog BACK fallback fired on a mis-detected dialog and
# popped the LOGIN ROUTE, so every later tap and keystroke landed on Home.
# login_buyer therefore no longer dismisses dialogs and no longer trusts the
# incoming screen:
#   a. CLEAN MOUNT — fresh_login_mount ×2 (bottom-bar Home → Profile);
#      login_screen_ok must prove the MAIN form ("Email or Phone" hint, NO
#      dialog markers). Failure: 04z-login-screen-wrong.png + loud warning
#      + guest path (return 1, never fatal).
#   b. TYPE EMAIL — fresh dump → tap EditText#1 center → sleep 1 → type →
#      hide_ime → sleep 1.
#   c. TYPE PASSWORD — FRESH dump again (bounds can shift) → tap EditText#2
#      center → sleep 1 → type → hide_ime.
#   d. TYPED CHECK — check_typed_text → screenshots/login-typed-check.txt.
#   e. typed-email=no → ONE retype round on a fresh mount (retype runs only
#      when the mount VERIFIES — typing into an unknown screen would poison
#      both the form and the verdict). STILL no → submit anyway: an empty
#      submit still emits a ZylodAuth log line proving the button works,
#      which disambiguates tap-miss vs typing-fail in the artifact.
#   f. SUBMIT — tap_clickable_text "Login" (its built-in fallback is
#      tap_text "Login"); trace line "login: submit tapped (typed= yes/no)".
#   g. sleep 14 → 04b-after-login-tap.png captured UNCONDITIONALLY.
#   h. STRICT VERIFY (login_verify_ok). On fail: ONE full retry round —
#      fresh mount → retype (only when the mount verifies) → re-tap Login →
#      sleep 14 → 04c-after-login-retry.png captured UNCONDITIONALLY on
#      every retry attempt → re-verify. Final fail: warning + evidence
#      dumps + return 1.
#   i. Decision-time evidence either way: dump_login_prefs +
#      dump_login_logcat; success → return 0.
login_buyer () {
  local attempt i mounted=0 verified=0 typed="no"
  # (a) clean mount — 2 attempts; failure is the guest path (never fatal).
  for attempt in 1 2; do
    if fresh_login_mount; then
      mounted=1
      break
    fi
    echo "login_buyer: fresh mount attempt $attempt — main login form NOT verified"
  done
  if [ "$mounted" -eq 0 ]; then
    echo "::warning::login_buyer: NOT on the login screen after 2 fresh mounts (login_screen_ok failed both times) — capturing screenshots/04z-login-screen-wrong.png and continuing as GUEST (non-fatal)"
    cap screenshots/04z-login-screen-wrong.png
    return 1
  fi
  # (b)+(c) type both fields (fresh dump per field), then (d) the typed
  # proof into screenshots/login-typed-check.txt.
  login_type_fields
  check_typed_text
  if typed_email_ok; then typed="yes"; fi
  # (e) typed-email=no → ONE retype round; still no → submit ANYWAY (the
  # empty-submit ZylodAuth log line disambiguates tap-miss vs typing-fail).
  if [ "$typed" != "yes" ]; then
    echo "::warning::login_buyer: typed-email-registered=no — ONE retype round (fresh mount + fresh per-field dumps)"
    if fresh_login_mount; then
      login_type_fields
    else
      echo "::warning::login_buyer: retype round skipped — fresh mount still cannot verify the login form (submit below proceeds for diagnostics)"
    fi
    check_typed_text
    if typed_email_ok; then
      typed="yes"
    else
      echo "::warning::login_buyer: typed-email STILL no — submitting ANYWAY (empty submit still emits a ZylodAuth log line iff the button works)"
    fi
  fi
  # (f) submit — tap_clickable_text falls back to tap_text internally when
  # no clickable "Login" node exists.
  tap_clickable_text "Login"
  echo "login: submit tapped (typed= $typed)"
  # (g) settle, then the post-tap diagnostic — UNCONDITIONAL (whether or not
  # verification passes; ground truth for what the screen showed).
  sleep 14
  cap screenshots/04b-after-login-tap.png
  # (h) strict verify; on fail ONE full retry round.
  for i in 1 2 3; do
    if login_verify_ok; then
      verified=1
      break
    fi
    sleep 5
  done
  if [ "$verified" -eq 0 ]; then
    echo "::warning::login_buyer: AUTH NOT VERIFIED after the first submit — ONE retry round: fresh mount → retype → re-tap Login"
    if fresh_login_mount; then
      login_type_fields
    else
      echo "::warning::login_buyer: retry retype skipped — fresh mount cannot verify the login form (re-tap below still runs)"
    fi
    tap_clickable_text "Login"
    echo "login: submit re-tapped (retry round, typed= $typed)"
    sleep 14
    # Retry's own diagnostic — kept SEPARATE so the first 04b survives —
    # captured UNCONDITIONALLY on every retry attempt.
    cap screenshots/04c-after-login-retry.png
    echo "trace: 04c captured (retry attempt, unconditional)"
    for i in 1 2 3; do
      if login_verify_ok; then
        verified=1
        break
      fi
      sleep 5
    done
  fi
  # (i) decision-time evidence either way (t241 helpers; never fatal).
  dump_login_prefs
  dump_login_logcat
  if [ "$verified" -eq 1 ]; then
    echo "login_buyer: authed ✓ (strict verify: Sign out, or home without login-screen signals)"
    return 0
  fi
  echo "::warning::login_buyer: AUTH NOT VERIFIED after the retry round — continuing as guest; downstream gated captures will show the login gate (acceptable, non-fatal)"
  return 1
}

# t249: sign in the SEEDED ADMIN (scripts/qa/seed-marketplace.mjs registers
# it through the real /api/auth/register rails as the FIRST account on the
# empty CI database — the admin-bootstrap gate (adminCount == 0) admits it:
# market@zylod.bd, the shared seeded password, userType "admin") on the SAME
# native login screen login_buyer uses, then verify the session. Mirrors the
# t244 state machine exactly (clean mount → per-field typing with fresh
# dumps → typed proof → submit → sleep 14 → unconditional diagnostic →
# strict verify → ONE full retry round → decision-time evidence), with
# three admin-specific differences:
#   1. the typed email is the seeded admin's (passed to login_type_fields),
#      proven by check_admin_typed_text into screenshots/admin-login-check.txt
#      (admin-email-registered / admin-password-registered);
#   2. evidence files are ADMIN-SCOPED (admin-prefs.txt, admin-logcat.txt,
#      admin-logcat-full-pid.txt) so the buyer's decision-time dumps
#      survive;
#   3. the verdict + a verbatim failure reason land in
#      screenshots/admin-login-check.txt (admin-session-verified=yes/no,
#      admin-failure-reason=...).
# Returns 0 when the admin session is verified, 1 otherwise (the caller
# still captures the three admin surfaces — they will honestly show the
# gate; never fatal).
login_admin () {
  local attempt i mounted=0 verified=0 typed="no" reason="unknown"
  for attempt in 1 2; do
    if fresh_login_mount; then
      mounted=1
      break
    fi
    echo "login_admin: fresh mount attempt $attempt — main login form NOT verified"
  done
  if [ "$mounted" -eq 0 ]; then
    echo "::warning::login_admin: NOT on the login screen after 2 fresh mounts — capturing screenshots/27z-admin-login-screen-wrong.png and skipping the admin sign-in (non-fatal)"
    cap screenshots/27z-admin-login-screen-wrong.png
    {
      echo "admin-session-verified=no"
      echo "admin-failure-reason=login screen never mounted (login_screen_ok failed after 2 fresh mounts — see 27z-admin-login-screen-wrong.png)"
    } >> screenshots/admin-login-check.txt 2>/dev/null || true
    return 1
  fi
  # (b)+(c) type both fields with the ADMIN email (fresh dump per field),
  # then (d) the typed proof into screenshots/admin-login-check.txt.
  login_type_fields "market@zylod.bd"
  check_admin_typed_text
  if admin_typed_email_ok; then typed="yes"; fi
  # (e) admin-email-registered=no → ONE retype round; still no → submit
  # ANYWAY (the empty-submit ZylodAuth log line disambiguates tap-miss vs
  # typing-fail).
  if [ "$typed" != "yes" ]; then
    echo "::warning::login_admin: admin-email-registered=no — ONE retype round (fresh mount + fresh per-field dumps)"
    if fresh_login_mount; then
      login_type_fields "market@zylod.bd"
    else
      echo "::warning::login_admin: retype round skipped — fresh mount still cannot verify the login form (submit below proceeds for diagnostics)"
    fi
    check_admin_typed_text
    if admin_typed_email_ok; then
      typed="yes"
    else
      reason="typed admin email never landed in the login form (admin-email-registered=no after the retype round)"
      echo "::warning::login_admin: admin-email STILL no — submitting ANYWAY (empty submit still emits a ZylodAuth log line iff the button works)"
    fi
  fi
  # (f) submit — tap_clickable_text falls back to tap_text internally when
  # no clickable "Login" node exists.
  tap_clickable_text "Login"
  echo "admin: submit tapped (typed= $typed)"
  echo "admin-login-submitted=yes" >> screenshots/admin-login-check.txt 2>/dev/null || true
  # (g) settle, then the post-tap diagnostic — UNCONDITIONAL.
  sleep 14
  cap screenshots/27z-after-admin-login-tap.png
  # (h) strict verify (the same signed-in needles as login_buyer — the only
  # credentials submitted in this segment are the admin's, so a verified
  # session IS the admin session); on fail ONE full retry round.
  for i in 1 2 3; do
    if login_verify_ok; then
      verified=1
      break
    fi
    sleep 5
  done
  if [ "$verified" -eq 0 ]; then
    echo "::warning::login_admin: admin session NOT verified after the first submit — ONE retry round: fresh mount → retype → re-tap Login"
    if fresh_login_mount; then
      login_type_fields "market@zylod.bd"
    else
      echo "::warning::login_admin: retry retype skipped — fresh mount cannot verify the login form (re-tap below still runs)"
    fi
    tap_clickable_text "Login"
    echo "admin: submit re-tapped (retry round, typed= $typed)"
    sleep 14
    cap screenshots/27z-after-admin-login-retry.png
    for i in 1 2 3; do
      if login_verify_ok; then
        verified=1
        break
      fi
      sleep 5
    done
  fi
  # (i) decision-time evidence either way (admin-scoped; never fatal).
  dump_admin_prefs
  dump_admin_logcat
  if [ "$verified" -eq 1 ]; then
    echo "login_admin: admin session verified ✓ (strict verify: Sign out, or home without login-screen signals)"
    echo "admin-session-verified=yes" >> screenshots/admin-login-check.txt 2>/dev/null || true
    return 0
  fi
  if [ "$typed" = "yes" ]; then
    reason="submit fired but no signed-in state was verified (login_verify_ok failed after submit + retry — see 27z-after-admin-login-retry.png and admin-logcat.txt)"
  fi
  {
    echo "admin-session-verified=no"
    echo "admin-failure-reason=$reason"
  } >> screenshots/admin-login-check.txt 2>/dev/null || true
  echo "::warning::login_admin: admin session NOT verified — the three admin captures will honestly show the gate (non-fatal)"
  return 1
}

log "Installing APK"
timeout 120 adb install -r android/app/build/outputs/apk/debug/app-debug.apk || echo "::warning::apk install failed"
# t238: keep the software IME out of the way when a hard keyboard is
# attached — `input text` injects events directly, and a hidden IME cannot
# cover the second EditText when login_buyer taps it.
adbt 20 settings put secure show_ime_with_hard_keyboard 0 > /dev/null 2>&1

log "Launching app (Welcome gate)"
adbt 20 monkey -p com.zylod.wholesale.debug -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
# t265: cold-start patience. The t264 run caught the LAUNCHER at 01-welcome
# (swiftshader cold start took >4 min to first mount); the blind Next taps
# fired into the launcher, onboarding never advanced, ensure_home failed
# everywhere and the budget died with 33 captures skipped. Poll for a REAL
# app window (onboarding headline markers, or home markers if onboarding
# already completed) before anything else — up to 240s, 5s cadence, each
# miss non-fatal. "Zylod" alone is NOT a marker (the launcher icon label
# can match); slide copy is unique to the app.
WELCOME_MOUNTED=0
i=0
while [ $i -lt 48 ]; do
  i=$((i + 1))
  if any_text_on_screen "আপনার দোকানের জন্য পাইকারি কেনাকাটা" "Wholesale shopping for your store" "পাইকারি বাজার" "Deliver to" "Wholesale Marketplace"; then WELCOME_MOUNTED=1; break; fi
  sleep 5
done
if [ "$WELCOME_MOUNTED" -eq 1 ]; then
  echo "app window detected after ~$((i * 5))s"
else
  echo "::warning::app window not detected after 240s — capturing evidence and continuing (non-fatal)"
fi
sleep 2
cap screenshots/01-welcome.png
# Capture the real review state before its explicit guest continuation.
# This is not the registration CTA, nor the retired carousel.
if any_text_on_screen "আপনার দোকানের জন্য পাইকারি কেনাকাটা"; then
  tap_clickable_text "অন্য বিকল্প" || true
  sleep 1
  tap_clickable_text "অতিথি হিসেবে কেনাকাটা" || true
  sleep 2
  if any_text_on_screen "পর্যালোচনা শেষ"; then
    cap screenshots/01b-welcome-guest-review.png
    tap_clickable_text "পর্যালোচনা শেষ" || true
  else
    echo "::warning::native guest review did not mount; no guest-review capture claimed"
  fi
fi
# t265: home wait replaces the fixed sleep 18 — poll for real home markers
# up to 120s (WebView SPA first load from the runner can be slow cold).
i=0
while [ $i -lt 24 ]; do
  i=$((i + 1))
  if any_text_on_screen "পাইকারি বাজার" "Deliver to" "Wholesale Marketplace"; then
    echo "home detected after ~$((i * 5))s"
    break
  fi
  sleep 5
done
cap screenshots/02-home.png
# Fail closed: do not type seeded credentials or inject sessions unless this
# debug APK selected the runner-local marketplace, never a deployed endpoint.
if [ "${ZYLOD_QA_DISPOSABLE_DB:-}" != "1" ] || [ -z "${ZYLOD_DEMO_PASSWORD:-}" ]; then
  echo "::error::Disposable marketplace configuration required"; exit 1
fi
# Do not print preferences, candidate URLs, or ADB output: only the outcome
# belongs in CI evidence. Wait briefly for the async preference write, never
# for a known non-local origin. An unreadable binding is not a valid binding.
python3 - <<'LOCAL_BINDING' || exit 1
import pathlib, subprocess, sys, time, xml.etree.ElementTree as ET

def classify(rc, stdout, stderr):
    if rc:
        if b"No such file or directory" in (stderr + stdout):
            return "preference-not-written"
        return "adb-read-failed"
    if not stdout.strip():
        return "empty-preference"
    try:
        root = ET.fromstring(stdout)
    except ET.ParseError:
        return "malformed-preference"
    if root.tag != "map":
        return "malformed-preference"
    values = [n.text or "" for n in root if n.tag == "string" and n.get("name") == "native_base_url"]
    if not values or values == [""]:
        return "binding-not-written"
    return "local-verified" if len(values) == 1 and values[0].rstrip("/") == "http://10.0.2.2:3000" else "non-local-or-ambiguous"

for attempt in range(1, 9):
    try:
        p = subprocess.run(["adb", "shell", "run-as", "com.zylod.wholesale.debug", "cat",
                            "shared_prefs/zylod_config.xml"], capture_output=True, timeout=6)
        state = classify(p.returncode, p.stdout, p.stderr)
    except (OSError, subprocess.TimeoutExpired):
        state = "adb-read-failed"
    evidence = f"local-binding={state}; attempt={attempt}"
    print(evidence, flush=True)
    pathlib.Path("screenshots/local-binding-check.txt").write_text(evidence + "\n")
    if state == "local-verified":
        sys.exit(0)
    if state not in {"preference-not-written", "empty-preference", "binding-not-written"} or attempt == 8:
        break
    time.sleep(2)
sys.exit("::error::Local backend binding not verified; aborting authenticated captures")
LOCAL_BINDING
log "t229g: owner-named native return flows — bottom-bar Home from web tabs + system Back"
# These capture the EXACT flows the owner reported broken ("from search or
# hot deals I cannot come back to the home page", "system back button doesn't
# work"). Each screenshot is real evidence either way: if the return were
# broken, 21/23/24 would show the previous page still painted.
tap_text "Search"
sleep 10
cap screenshots/20-search-tab.png
tap_tab "Home"
sleep 10
cap screenshots/21-home-return-from-search.png

tap_tab "Deals"
# t238/t239: state.loading renders ONLY a full-screen spinner — t237's fixed
# 10s sleep caught it mid-load (11.5KB, no content). t239 DEFECT 3b: settle-
# poll 25s (5×5s), retry round, then evidence dumps on final timeout.
# ANTI-FALSE-POSITIVE: needles are card/list-level strings verified in
# DealsScreen.kt and NONE matches the "Hot Deals" top-bar title or bottom
# tab: "Flash Deals"/"Daily Deals" (LazyColumn section headers, rendered
# only once the list is up), "daily deals" (meta line "N flash • N daily
# deals"), "sold"/"Sold out" (DealCard urgency lines). "Deal" and bare
# "Hot Deals" remain REJECTED (top-bar/tab matches while spinner is up).
# "Claim" does not exist anywhere in DealsScreen.kt — never guessed.
DEALS_NEEDLES=("Flash Deals" "Daily Deals" "daily deals" "sold" "Sold out")
DEALS_SETTLED=0
for i in 1 2 3 4 5; do
  sleep 5
  if any_text_on_screen "${DEALS_NEEDLES[@]}"; then
    DEALS_SETTLED=1
    break
  fi
done
if [ "$DEALS_SETTLED" -eq 0 ]; then
  echo "::warning::hot-deals content not detected after 25s — retry tap + wait (25s more)"
  tap_tab "Deals" || true
  for i in 1 2 3 4 5; do
    sleep 5
    if any_text_on_screen "${DEALS_NEEDLES[@]}"; then
      DEALS_SETTLED=1
      break
    fi
  done
fi
if [ "$DEALS_SETTLED" -eq 0 ]; then
  echo "::warning::capture 22: deal content not detected — capturing anyway + evidence dumps (server-empty vs app-bug)"
  {
    echo "=== 22-hot-deals-tab settle timeout $(date -u '+%Y-%m-%dT%H:%M:%SZ') ==="
    dump_deals_logcat
  } >> screenshots/deals-logcat.txt 2>&1 || true
  timeout 10 curl -s "http://127.0.0.1:3000/api/deals?type=all&page=1&limit=5" 2>/dev/null | head -c 800 >> screenshots/server-deals.json 2>/dev/null || true
  echo >> screenshots/server-deals.json 2>/dev/null || true
fi
cap screenshots/22-hot-deals-tab.png
tap_tab "Home"
sleep 10
cap screenshots/23-home-return-from-hot-deals.png

# System BACK from a web tab → NavHost pops → home must be visible again.
tap_text "Search"
sleep 10
adbt 20 input keyevent 4
sleep 8
cap screenshots/24-back-from-search.png

# Footer build badge inside the native shell (web commit + APK versionName).
# t229g: the HOME feed is infinite-scroll — the footer sits below an
# ever-growing feed, so the badge is captured on a SHORT Tier-3 page instead.
# t284 RETARGET: privacy-policy became a NATIVE screen at t233 — the native
# Scaffold has no web footer, so this capture has shown a badge-less native
# page bottom ever since (the round-8 VLM audit caught it: "expected build
# badge absent"). best-sellers routes to WebScreen (the 77 capture's proven
# path) — the SPA's mobile footer with the BuildBadge renders below the
# deals grid, which the 8 swipes reach.
# Swipe coordinates are computed from the ACTUAL screen size (the previous
# hardcoded 540/1800 values were off-screen on the 320x640 default AVD).
# t238: guarded by ensure_home — this link must be fired from HOME_ROUTE or
# it queues behind whatever is pending.
if ensure_home; then
  deeplink "25-footer-build-badge-pre" 12 "zylod://best-sellers"
else
  adbt 15 am start -a android.intent.action.VIEW -d "zylod://best-sellers" com.zylod.wholesale.debug > /dev/null 2>&1
  sleep 12
fi
SW=$(timeout 20 adb shell wm size | grep -oE '[0-9]+' | head -1 | tr -d '[:space:]')
SH=$(timeout 20 adb shell wm size | grep -oE '[0-9]+' | tail -1 | tr -d '[:space:]')
SW=${SW:-320}; SH=${SH:-640}
CX=$((SW / 2)); Y1=$((SH * 3 / 4)); Y2=$((SH / 5))
for i in 1 2 3 4 5 6 7 8; do
  budget_stop && break
  adbt 20 input swipe $CX $Y1 $CX $Y2 400
  sleep 2
done
sleep 3
cap screenshots/25-footer-build-badge.png

log "Native Login screen via the UI path (guest policy: unauthenticated Profile tab -> native login)"
# RouteOwnership guest policy: an UNAUTHENTICATED Profile request opens the
# native login screen. The zylod://login deep link routes login to the native
# auth suite only in some flows — tapping the Profile tab is the real user
# path, so capture THAT.
tap_tab "Profile"
sleep 8
cap screenshots/03-login.png

log "Open Continue-with-Email dialog (tap by UI text)"
tap_text "Continue with Email"
sleep 5
cap screenshots/04-email-signin-dialog.png
# t244: the consent dialog can ONLY exist right here (it opens via
# "Continue with Email" and capture 04 just opened it) — dismiss it NOW via
# the robust helper (Cancel chain + verified re-dumps; BACK only as a
# verified last resort). This is the ONLY dismiss_email_dialog call site in
# the script: login_buyer rebuilds its own clean mount instead, so t243's
# failure mode (a BACK fired on a mis-detected dialog popping the login
# route, stranding the flow on Home) cannot reach the login state machine.
dismiss_email_dialog || true

log "t238: guest-context evidence BEFORE login — 05 register + 09 orders-guest"
# These two captures must stay GUEST (the register screen and the Phase 2
# ownership row: unauthenticated buyer-orders shows the in-screen sign-in
# CTA, never a redirect). They are deep links, so each is fired ONLY after
# ensure_home — a link fired off-home queues (ZylodRoot drains on
# HOME_ROUTE only) and that is how t237 captured wrong screens. The consent
# dialog was already dismissed right after capture 04 (dismiss_email_dialog
# above), so the ensure_home BACK-chain starts clean — BACK with no dialog
# would pop the login route instead.
if ensure_home; then
  deeplink "05-register-buyer" 8 "zylod://register-buyer"
else
  echo "::warning::ensure_home failed — 05-register-buyer skipped (queue desync guard)"
fi
if ensure_home; then
  deeplink "09-orders-guest" 8 "zylod://buyer-orders"
else
  echo "::warning::ensure_home failed — 09-orders-guest skipped (queue desync guard)"
fi

log "t238: AUTH-FIRST — sign in the seeded buyer (buyer1@zylod.bd) before the gated suite"
# The gated deep-link suite below only means something signed-in (authed
# cart, orders, profile, wallet). Return home, open the native login through
# the guest Profile policy (bottom-bar tab — deterministic), then run
# login_buyer (t244 state machine: fresh-mount identity check → per-field
# typing with fresh dumps → diagnostic submit → strict verify).
if ensure_home; then
  tap_tab "Profile"
  sleep 6
else
  tap_text "Profile" || true
  sleep 6
fi
AUTHED=0
BUYER_UI_LOGIN_OK=0
if login_buyer; then
  BUYER_UI_LOGIN_OK=1
fi

# t249-i BUYER SESSION INJECTION — UNCONDITIONAL (defect 2 fix; the t249-g
# gate is dead). Artifact 13006945695 proved login_buyer's weak UI verify
# can pass with ZERO session: it set AUTHED=1, the old
# `[ "$AUTHED" -eq 0 ]` gate then SKIPPED the broadcast entirely, and
# capture 18 kept showing the "Sign in to see your orders" gate. The
# broadcast now ALWAYS runs before capture 18, whatever login_buyer
# concluded — its verdict is kept as evidence only (BUYER_UI_LOGIN_OK) and
# can no longer set AUTHED or skip the injection; AUTHED is set ONLY by a
# verified injection below. Still the deterministic establishment: backend
# login API + the app's OWN debug-broadcast receiver
# (com.zylod.wholesale.DEBUG_SET_SESSION -> SessionManager.setSession — the
# exact writer a real login uses), proven on a cold start. Capture 18 below
# keeps its own strict settle-poll verdict into buyer-session-check.txt;
# buyer-injection-method is derived there from the injection-method= lines
# written here (debug-broadcast-receiver on success).
BUYER_INJECTED=0
if ! budget_stop; then
  log "t249-i: UNCONDITIONAL buyer session injection (real /api/auth/login -> DEBUG_SET_SESSION broadcast -> SessionManager.setSession -> cold start; UI-login verdict: $([ "$BUYER_UI_LOGIN_OK" -eq 1 ] && echo verified || echo not-verified) — evidence only, cannot gate this injection)"
  if broadcast_inject_session "buyer1@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "buyer" "screenshots/buyer-session-check.txt"; then
    BUYER_INJECTED=1
    AUTHED=1
  fi
fi

if [ "$AUTHED" -eq 1 ]; then
  log "t238: authed deep-link suite (seeded buyer session; t249-i injection used: $BUYER_INJECTED)"
else
  log "t238: deep-link suite (GUEST fallback — gated captures will show the sign-in gate)"
fi
# Order: PDP (real seeded product) → cart (authed now) → registry suite →
# app-link wallet → authed profile → authed orders. Numbers follow the
# orchestrator's plan (08 reserved); every call is non-fatal.
# t239 DEFECT 2: 06-product-detail was silently skipped in the last run
# whenever PRODUCT_ID was empty in the CI env — the guard chain produced no
# warning that named the cause. Now: self-fetch the id right here, trace the
# decision, ALWAYS attempt the deeplink when an id exists, and settle-poll
# the PDP before capturing.
echo "capture 06: PRODUCT_ID=${PRODUCT_ID:-} (before self-fetch)"
if [ -z "${PRODUCT_ID:-}" ]; then
  PRODUCT_ID=$(timeout 10 curl -s "http://127.0.0.1:3000/api/products?limit=1" | python3 -c "import json,sys; d=json.load(sys.stdin); print(d['data'][0]['id'])" 2>/dev/null || true)
  echo "capture 06: self-fetched PRODUCT_ID=$PRODUCT_ID from /api/products?limit=1"
fi
echo "${PRODUCT_ID:-}" > screenshots/product-id.txt 2>/dev/null || true
if budget_stop; then
  echo "capture 06: SKIPPED — capture budget exhausted"
elif [ -n "$PRODUCT_ID" ]; then
  if ensure_home; then
    echo "capture 06: PRODUCT_ID=$PRODUCT_ID ensure_home=0 — firing zylod://product/$PRODUCT_ID"
    adbt 15 am start -a android.intent.action.VIEW -d "zylod://product/$PRODUCT_ID" com.zylod.wholesale.debug >/dev/null 2>&1
    # t239 DEFECT 2c: settle-poll up to 20s (4×5s) for REAL PDP content.
    # Needles verified in ProductDetailScreen.kt (NOT guessed):
    #   "MOQ"        — "Quantity (MOQ: N)" stepper label (line 615; the
    #                  Min. Order InfoTile + Q&A copy also contain it)
    #   "Add to Cart" — ActionRow button (line 811, capital C — the spec's
    #                  "Add to cart" DOES NOT EXIST in the source)
    #   "In Stock"   — InfoTile (line 925). "BDT" never renders (prices use "৳").
    # All render only when state.product != null — never on PdpLoading.
    PDP_SETTLED=0
    # t273d (run 41690776223): 40s window — CI render measured ~28s. The
    # original needles (MOQ/Add to Cart/In Stock) ALL sit below the fold, so
    # 'reviews' (rating line, ProductDetailScreen.kt:520, above the fold) is
    # added as a settle marker — it renders only when state.product != null,
    # same as the others, but is visible without scrolling.
    for i in 1 2 3 4 5 6 7 8; do
      sleep 5
      if any_text_on_screen "ন্যূনতম" "কার্টে যোগ করুন" "MOQ" "Add to Cart" "In Stock" "reviews"; then
        PDP_SETTLED=1
        break
      fi
    done
    if [ "$PDP_SETTLED" -eq 0 ]; then
      echo "::warning::capture 06: PDP content not detected within 40s — capturing current state anyway"
    fi
    cap "screenshots/06-product-detail.png"
  else
    echo "capture 06: PRODUCT_ID=$PRODUCT_ID ensure_home=1 — SKIPPED (ensure_home failed; the link would queue off-home)"
    echo "::warning::capture 06-product-detail skipped: ensure_home failed (PRODUCT_ID=$PRODUCT_ID available)"
  fi
else
  echo "capture 06: PRODUCT_ID= — SKIPPED (empty id: env unset AND /api/products fetch returned nothing)"
  echo "::warning::capture 06-product-detail skipped: PRODUCT_ID empty (env unset + server fetch failed)"
fi
guarded_deeplink "07-cart" 8 "zylod://cart"

# t274e — THE MONEY-PATH CAPTURES (68/69/70/71) as a FUNCTION, invoked right
# after capture 07. WHY MOVED: the t274c routing logs (run 41736002177)
# proved the product deeplink ALWAYS navigates (route flips to
# product-detail/{productId}) and capture 06 renders the identical
# deeplink's PDP in ≤6s — but at the old position (after the seller rail)
# the PDP content never rendered on ANY process age (young, warm, or the
# t274b matured relaunch), while the same process rendered the typed
# checkout 60s later. Reusing capture 06's exact proven moment — same
# process, same home state, minutes-old app — is the only configuration
# that has rendered the PDP on CI every single run. The warm buyer
# re-injection (t274d) swaps in the seeded buyer1@zylod.bd session WITHOUT
# any force-stop, so the process stays exactly as mature as 06's.
money_path_captures () {
    # t273 — typed checkout money-path: 68-checkout, 69-checkout-placed and
    # 70-checkout-success. At THIS point (right after 06/07) the process is
    # the one that just rendered the PDP, and its session is whatever the
    # register flow left. The warm broadcast below swaps in a freshly
    # committed BUYER session (the seeded buyer1@zylod.bd whose address
    # book this script seeds) WITHOUT any force-stop, seconds before the
    # PDP/checkout deeplinks (evidence appends to buyer-session-check.txt;
    # this run's keys are the authoritative ones for the t273 shots).
    # Non-fatal: on failure the marker below records it and capture 68 keeps
    # its honest sign-in wall verdict.
    # t275: the cart itself is now SEEDED SERVER-SIDE (POST /api/cart with
    # the buyer token, quantity = the product's own MOQ) and re-pulled by a
    # fresh zylod://cart composition — the t273(d) UI cart-build below only
    # runs when the seed/re-pull fails (it failed every way in run
    # 41749441741: card walk, 2 deeplinks, matured relaunch — cart empty,
    # 69/71 skipped).
    BUYER_T273_CHECKOUT=no
    if ! budget_stop; then
      log "t273: re-injecting the buyer session immediately before the checkout captures (mid-flow 401s from earlier deeplinks trigger the SessionAuthenticator logout that clears it)"
      # t274d: WARM re-injection — the cold-start dance here killed the mature
      # process and every fresh process since t273b failed to render the PDP
      # content (see the WARM mode comment inside broadcast_inject_session).
      if broadcast_inject_session "buyer1@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "buyer" "screenshots/buyer-session-check.txt" warm; then
        BUYER_T273_CHECKOUT=yes
      fi
    fi
    echo "buyer-checkout-reinjection=$BUYER_T273_CHECKOUT" >> screenshots/buyer-session-check.txt 2>/dev/null || true
    # t273 (b): ensure an address exists via the REAL api/addresses using the
    # buyer token the injection just logged in for ($TOKEN is set by the
    # api_login_token call inside broadcast_inject_session). GET the book;
    # when it is EMPTY, POST the seeded HQ address. Every http code is
    # recorded to screenshots/checkout-address-check.txt and NEVER fatal —
    # a missing address only means capture 68 shows its honest Add-Address
    # state (and 69 is skipped by its own Review Order guard).
    : > screenshots/checkout-address-check.txt 2>/dev/null || true
    if [ "$BUYER_T273_CHECKOUT" = "yes" ] && [ -n "${TOKEN:-}" ]; then
      ADDR_GET_CODE=$(timeout 10 curl -s -o screenshots/checkout-addresses.json -w "%{http_code}" -H "Authorization: Bearer $TOKEN" "$HOST_API_BASE/api/addresses" 2>/dev/null || echo err)
      ADDR_COUNT=$(python3 -c 'import json,sys
try:
    d = json.load(open("screenshots/checkout-addresses.json", encoding="utf-8", errors="ignore"))
    print(len(d.get("data") or []))
except Exception:
    print(-1)' 2>/dev/null || echo -1)
      ADDR_POST_CODE=skipped
      # t275: POST when the count is not a POSITIVE integer — the old `= 0`
      # gate left the book unseeded whenever the GET body failed to parse
      # (run 41749441741: get=200 count=-1 post=skipped). A duplicate HQ row
      # is harmless; a missing address is not (69's place-order needs one).
      case "$ADDR_COUNT" in
        ''|*[!0-9]*|0)
          ADDR_POST_CODE=$(timeout 10 curl -s -o screenshots/checkout-address-post.json -w "%{http_code}" -X POST "$HOST_API_BASE/api/addresses" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"label":"HQ","address_line1":"12 Farmgate Road","city":"Dhaka","district":"Dhaka","postal_code":"1205","country":"Bangladesh","is_default":true}' 2>/dev/null || echo err)
          ;;
      esac
      {
        echo "=== t273 checkout address check $(date -u '+%Y-%m-%dT%H:%M:%SZ') ==="
        echo "addresses-get=$ADDR_GET_CODE"
        echo "addresses-count=$ADDR_COUNT"
        echo "addresses-post=$ADDR_POST_CODE"
      } >> screenshots/checkout-address-check.txt 2>/dev/null || true
      echo "capture 68: address check get=$ADDR_GET_CODE count=$ADDR_COUNT post=$ADDR_POST_CODE"
    else
      {
        echo "=== t273 checkout address check $(date -u '+%Y-%m-%dT%H:%M:%SZ') ==="
        echo "addresses-get=skipped (buyer injection failed — no token)"
      } >> screenshots/checkout-address-check.txt 2>/dev/null || true
    fi
    # t273 (c): resolve PRODUCT_ID the capture-06 way — reuse the saved id
    # when present, else self-fetch from /api/products?limit=1 (same probe
    # discipline as capture 06; an empty result degrades capture 68 to
    # whatever the existing cart holds, never fatal).
    T273_PRODUCT_ID=""
    if [ -s screenshots/product-id.txt ]; then
      T273_PRODUCT_ID=$(tr -d '[:space:]' < screenshots/product-id.txt 2>/dev/null || true)
    fi
    if [ -z "$T273_PRODUCT_ID" ]; then
      T273_PRODUCT_ID=$(timeout 10 curl -s "$HOST_API_BASE/api/products?limit=1" | python3 -c 'import json,sys
try:
    d = json.load(sys.stdin)
    print(d["data"][0]["id"])
except Exception:
    pass' 2>/dev/null || true)
    fi
    echo "capture 68: T273_PRODUCT_ID=${T273_PRODUCT_ID:-} (product-id.txt or fresh /api/products?limit=1)"
    # t275 (a): SERVER-SIDE CART SEED — the UI was the only cart builder and
    # it is the flaky leg (41749441741: capture 06 renders the PDP but 68's
    # every path never re-rendered it). The script already holds the buyer's
    # REAL token (api_login_token inside broadcast_inject_session) and
    # already writes through the REAL backend for the address seed — so
    # build the cart the same way: POST /api/cart {productId, quantity}
    # (route.ts POST contract: buyer-only, MOQ enforced server-side, merged
    # line re-checks stock). Quantity = the product's own MOQ (>=1, rejected
    # when stock < MOQ or MOQ > maxOrderQty — an infeasible seed degrades to
    # the UI fallback below, never fatal). Evidence → cart-seed-check.txt.
    T273_NAME=""
    T275_QTY=""
    CART_T275_SEEDED=no
    T275_SEED_CODE=skipped
    T275_PROD_CODE=skipped
    : > screenshots/cart-seed-check.txt 2>/dev/null || true
    if [ -n "$T273_PRODUCT_ID" ] && [ "$BUYER_T273_CHECKOUT" = "yes" ] && [ -n "${TOKEN:-}" ]; then
      T275_PROD_CODE=$(timeout 10 curl -s -o screenshots/cart-seed-product.json -w "%{http_code}" "$HOST_API_BASE/api/products/$T273_PRODUCT_ID" 2>/dev/null || echo err)
      # the detail route spreads the full row: name/moq/stockQuantity/maxOrderQty
      T273_NAME=$(python3 -c 'import json,sys
try:
    d = json.load(open("screenshots/cart-seed-product.json", encoding="utf-8", errors="ignore")).get("data") or {}
    print((d.get("name") or "").strip()[:40])
except Exception:
    pass' 2>/dev/null || true)
      T275_QTY=$(python3 -c 'import json,sys
try:
    d = json.load(open("screenshots/cart-seed-product.json", encoding="utf-8", errors="ignore")).get("data") or {}
    moq = int(d.get("moq") or 0); stock = int(d.get("stockQuantity") or 0)
    maxq = d.get("maxOrderQty")
    if maxq is not None: maxq = int(maxq)
    qty = moq if moq >= 1 else 1
    print(qty if (stock >= qty and (maxq is None or qty <= maxq)) else 0)
except Exception:
    print(0)' 2>/dev/null || echo 0)
      if [ -n "$T275_QTY" ] && [ "$T275_QTY" -ge 1 ] 2>/dev/null; then
        T275_SEED_CODE=$(timeout 10 curl -s -o screenshots/cart-seed-post.json -w "%{http_code}" -X POST "$HOST_API_BASE/api/cart" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d "{\"productId\":\"$T273_PRODUCT_ID\",\"quantity\":$T275_QTY}" 2>/dev/null || echo err)
        if [ "$T275_SEED_CODE" = "200" ] || [ "$T275_SEED_CODE" = "201" ]; then
          CART_T275_SEEDED=yes
        fi
      else
        T275_SEED_CODE=skipped-infeasible
      fi
    else
      T275_SEED_CODE=skipped-no-token
    fi
    {
      echo "=== t275 cart seed $(date -u '+%Y-%m-%dT%H:%M:%SZ') ==="
      echo "product-get=$T275_PROD_CODE"
      echo "product-name=${T273_NAME:-none}"
      echo "seed-qty=${T275_QTY:-0}"
      echo "cart-post=$T275_SEED_CODE"
      echo "seeded=$CART_T275_SEEDED"
    } >> screenshots/cart-seed-check.txt 2>/dev/null || true
    echo "capture 68: cart seed post=$T275_SEED_CODE qty=${T275_QTY:-0} seeded=$CART_T275_SEEDED"
    # t275 (b): CART RE-PULL with the fresh buyer session. Capture 07's
    # zylod://cart composed BEFORE the injection, so its LaunchedEffect pull
    # (CartScreen.kt:94) ran on the pre-money-path session; CartStore still
    # holds whatever that pull returned. ensure_home → zylod://cart gives a
    # FRESH composition whose pull runs with the just-injected token and
    # lands the server-seeded line via CartStore.replaceItems (server rows
    # win their merge key). Settle needles: the seeded product's NAME (the
    # row's title Text) and the cart's item-state CTA "Proceed to Checkout"
    # (CartScreen.kt literal — renders ONLY with items; "Total" is skipped
    # on purpose: a failed navigation would false-positive on home's wallet
    # "Total" card). Settled → the whole t273(d) UI block below is SKIPPED;
    # not settled → it still runs as the fallback.
    CART_T275_SETTLED=no
    if [ "$CART_T275_SEEDED" = "yes" ] && ensure_home; then
      adbt 15 am start -a android.intent.action.VIEW -d "zylod://cart" com.zylod.wholesale.debug >/dev/null 2>&1
      for i in 1 2 3 4 5 6 7 8; do
        sleep 5
        if [ -n "$T273_NAME" ]; then
          if any_text_on_screen "$T273_NAME" "Proceed to Checkout" "চেকআউট"; then
            CART_T275_SETTLED=yes
            break
          fi
        else
          if any_text_on_screen "Proceed to Checkout" "চেকআউট"; then
            CART_T275_SETTLED=yes
            break
          fi
        fi
      done
      echo "capture 68: cart re-pull settled=$CART_T275_SETTLED (name/Proceed-to-Checkout)"
    else
      echo "capture 68: cart re-pull skipped (seeded=$CART_T275_SEEDED)"
    fi
    # t273 (d): build a cart via the UI — FALLBACK ONLY now (t275): PDP →
    # settle for the Add to Cart button (up to 20s, the capture-06 needle)
    # → tap it → sleep 3 for the toast flow. The seeded product merges into
    # whatever the cart already holds.
    # t273b→f: the button sits BELOW THE FOLD on the tall PDP and the product
    # deeplink dies silently in a freshly cold-started process — the block
    # below builds the cart via a real home-feed card tap first, then falls
    # back to the deeplink, and walks the button into view with render-gated
    # swipes (uiautomator sees visible nodes only).
    if [ "$CART_T275_SETTLED" = "no" ] && [ -n "$T273_PRODUCT_ID" ] && ensure_home; then
      # t273f (runs 41698812091 + 41707303870): zylod://product/<id> navigates
      # reliably on a MATURE process (capture 06 proves it every run) but dies
      # SILENTLY in a freshly cold-started one — three delivered intents
      # (result code=3 → onNewIntent → DeepLinkBus.open, verified in logcat)
      # produced zero navigation and zero app logs across 85s, while the
      # zylod://checkout link 30s later navigated fine. The bus drain never
      # fired for the product links. The fix stops depending on the bus for
      # THIS capture: build the cart the way a real buyer does — tap the
      # featured card on the NATIVE home feed (HomeScreen.kt:435
      # FeaturedCard.clickable → openPage → resolver → native PDP; direct
      # Compose navigation, no deeplink, no bus). The card needle is the
      # product NAME (both the AsyncImage contentDescription and the title
      # Text carry it); the featured rail sits below the fold so the tap is
      # preceded by a walk. The proven deeplink stays as the fallback.
      PDP_T273_SETTLED=0
      T273_NAME=$(timeout 10 curl -s "$HOST_API_BASE/api/products?limit=1" | python3 -c 'import json,sys
try:
    d = json.load(sys.stdin)
    print((d["data"][0].get("name") or "").strip()[:40])
except Exception:
    pass' 2>/dev/null || true)
      echo "capture 68: home-card needle=${T273_NAME:-none}"
      TAP_T273_FIRED=0
      if [ -n "$T273_NAME" ]; then
        # t274b (run 41720404142 logcat): the walk polled 21:58:44–59 while the
        # freshly cold-started feed was still empty — ServerConfig resolved at
        # 21:58:35 and the featured cards' images only hit the wire at
        # 21:58:59, the exact second the walk gave up. Sleep every round so
        # the poll window outlives the feed render (~30s post-cold-start).
        for i in 1 2 3 4 5 6 7 8; do
          if any_text_on_screen "$T273_NAME"; then
            tap_clickable_text "$T273_NAME" || true
            TAP_T273_FIRED=1
            break
          fi
          scroll_swipe >/dev/null 2>&1 || true
          sleep 3
        done
      fi
      echo "capture 68: home-card tap fired=$TAP_T273_FIRED"
      if [ "$TAP_T273_FIRED" -eq 1 ]; then
        # settle the PDP + walk the button (render-gated: 'reviews' rating
        # line above the fold proves state.product != null)
        for i in 1 2 3 4 5 6; do
          sleep 5
          if any_text_on_screen "কার্টে যোগ করুন" "Add to Cart"; then
            PDP_T273_SETTLED=1
            break
          fi
          if any_text_on_screen "reviews"; then
            scroll_swipe >/dev/null 2>&1 || true
          fi
        done
      fi
      if [ "$PDP_T273_SETTLED" -eq 0 ]; then
        # fallback: the deeplink path (proven on mature processes; 2 attempts)
        for T273_ATTEMPT in 1 2; do
          adbt 15 am start -a android.intent.action.VIEW -d "zylod://product/$T273_PRODUCT_ID" com.zylod.wholesale.debug >/dev/null 2>&1
          for i in 1 2 3; do
            sleep 5
            if any_text_on_screen "কার্টে যোগ করুন" "Add to Cart"; then
              PDP_T273_SETTLED=1
              break
            fi
            if any_text_on_screen "reviews"; then
              scroll_swipe >/dev/null 2>&1 || true
            fi
          done
          if [ "$PDP_T273_SETTLED" -eq 1 ]; then
            break
          fi
          echo "capture 68: PDP deeplink attempt $T273_ATTEMPT did not render"
        done
      fi
      if [ "$PDP_T273_SETTLED" -eq 0 ]; then
        # t274b FINAL fallback — the proven-mature path: every run's capture 06
        # deeplinks the SAME product on a process that has been up for
        # minutes and lands the NATIVE PDP first try. Force-stop + relaunch +
        # a 35s maturity window (ServerConfig resolve + feed render + the
        # process state the 06 deeplink always finds) + ensure_home + one
        # more deeplink with the full render-gated walk.
        log "capture 68: maturing the app (force-stop + relaunch + 35s) for the proven deeplink path"
        adbt 15 am force-stop com.zylod.wholesale.debug >/dev/null 2>&1 || true
        adbt 20 monkey -p com.zylod.wholesale.debug -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 || true
        sleep 35
        if ensure_home; then
          adbt 15 am start -a android.intent.action.VIEW -d "zylod://product/$T273_PRODUCT_ID" com.zylod.wholesale.debug >/dev/null 2>&1
          for i in 1 2 3 4 5 6; do
            sleep 5
            if any_text_on_screen "কার্টে যোগ করুন" "Add to Cart"; then
              PDP_T273_SETTLED=1
              break
            fi
            if any_text_on_screen "reviews"; then
              scroll_swipe >/dev/null 2>&1 || true
            fi
          done
          echo "capture 68: matured-app deeplink settled=$PDP_T273_SETTLED"
        fi
      fi
      if [ "$PDP_T273_SETTLED" -eq 1 ]; then
        if any_text_on_screen "কার্টে যোগ করুন"; then tap_clickable_text "কার্টে যোগ করুন" || true; else tap_clickable_text "Add to Cart" || true; fi
        sleep 3
      else
        echo "::warning::capture 68: PDP 'Add to Cart' not detected (card tap + deeplinks + matured relaunch) — cart may stay empty (captures proceed honestly)"
      fi
    fi
    # t273 (e): fire the typed checkout. guarded_deeplink enforces the
    # HOME_ROUTE queue-drain guard and caps after its 10s settle; the extra
    # poll below waits up to 15s more for ANY of the three honest typed
    # states (any one proves the typed screen) and re-caps the settled shot
    # — on timeout the guarded_deeplink cap stands (capture regardless).
    guarded_deeplink "68-checkout" 10 "zylod://checkout"
    CHECKOUT_T273_SETTLED=0
    for i in 1 2 3; do
      sleep 5
      if any_text_on_screen "Review Order" "Your cart is empty" "Sign in required"; then
        CHECKOUT_T273_SETTLED=1
        break
      fi
    done
    if [ "$CHECKOUT_T273_SETTLED" -eq 1 ]; then
      cap "screenshots/68-checkout.png"
    fi
    echo "capture 68: checkout settled=$CHECKOUT_T273_SETTLED (Review Order / Your cart is empty / Sign in required)"
    # t273 (f): on the REAL form — pick Bank Transfer, place the order,
    # settle up to 30s for the inline success title ("Order <num> Created"
    # contains 'Created'); timeout → capture the current state anyway + dump
    # the last 200 logcat lines as place-order evidence. Never fatal.
    # t273b: the payment radios and the Place Order CTA are BELOW THE FOLD on
    # the tall form — each tap is preceded by a swipe walk that stops as soon
    # as its target text is visible (uiautomator sees visible nodes only).
    if any_text_on_screen "Review Order"; then
      PAY_T273_READY=0
      # t273d: 6 rounds (was 4) — slow CI forms get more walk margin
      for i in 1 2 3 4 5 6; do
        if any_text_on_screen "Bank Transfer"; then
          PAY_T273_READY=1
          break
        fi
        scroll_swipe >/dev/null 2>&1 || true
        sleep 2
      done
      echo "capture 69: Bank Transfer visible=$PAY_T273_READY"
      if [ "$PAY_T273_READY" -eq 1 ]; then
        tap_clickable_text "Bank Transfer" || true
      fi
      sleep 1
      CTA_T273_READY=0
      # t273d: 6 rounds (was 4)
      for i in 1 2 3 4 5 6; do
        if any_text_on_screen "Place Order"; then
          CTA_T273_READY=1
          break
        fi
        scroll_swipe >/dev/null 2>&1 || true
        sleep 2
      done
      echo "capture 69: Place Order visible=$CTA_T273_READY"
      if [ "$CTA_T273_READY" -eq 1 ]; then
        tap_clickable_text "Place Order" || true
      fi
      PLACED_T273_SETTLED=0
      for i in 1 2 3 4 5 6; do
        sleep 5
        if any_text_on_screen "Created"; then
          PLACED_T273_SETTLED=1
          break
        fi
      done
      cap "screenshots/69-checkout-placed.png"
      if [ "$PLACED_T273_SETTLED" -eq 0 ]; then
        echo "::warning::capture 69: 'Created' not detected within 30s — captured current state + logcat evidence"
        timeout 10 adb logcat -d 2>/dev/null | tail -200 > screenshots/checkout-place-log.txt || true
      fi
      echo "capture 69: placed settled=$PLACED_T273_SETTLED"
    else
      echo "capture 69: SKIPPED — 'Review Order' never visible (empty cart / sign-in wall / still loading)"
    fi
    # t276: extract the placed orderId — API-FIRST (deterministic), logcat
    # fallback. Run 41850252960 proved the old logcat grep doubly broken:
    # (1) the pattern class '[0-9a-f-]' truncates a cuid at the first char
    # outside a-f ('cmw28...' → 'c' — 'm','w','s' are not hex), so 70/71
    # fired with orderId=c and both screens honestly answered "Order not
    # found"; (2) the line itself had rotated out of the main buffer by the
    # time the END-of-run logcat-full.txt was dumped (order placed 14:59,
    # dump 15:26 — 2.2MB of chatty main-buffer logs in between), so the
    # defect was even invisible in the artifact. PRIMARY: the script already
    # holds the buyer's REAL token ($TOKEN from the warm injection) —
    # GET /api/orders?page=1&limit=1 (authResult.user.id-scoped, orderBy
    # createdAt desc = the order THIS run just placed) returns the full row
    # including the cuid id + orderNumber. FALLBACK (API down/empty): grep
    # the LIVE buffer with the FIXED class [A-Za-z0-9_-]+ which captures a
    # cuid or an ORD- number whole. Both paths + the resolved id/orderNumber
    # land in screenshots/order-id-check.txt. No id → the confirmation URL
    # still fires without one and capture 70 shows the honest
    # No-order-to-confirm state; capture 71 skips as before.
    : > screenshots/order-id-check.txt 2>/dev/null || true
    T273_ORDER_ID=""
    T273_ORDER_NUM=""
    if [ "$BUYER_T273_CHECKOUT" = "yes" ] && [ -n "${TOKEN:-}" ]; then
      timeout 10 curl -s -o screenshots/orders-newest.json -H "Authorization: Bearer $TOKEN" "$HOST_API_BASE/api/orders?page=1&limit=1" 2>/dev/null || true
      # column-0 try discipline (t275-fix2: indented try: bodies never ran)
      T273_EXTRACT=$(python3 -c 'import json
try:
    d = json.load(open("screenshots/orders-newest.json", encoding="utf-8", errors="ignore"))
    row = (d.get("data") or [None])[0]
    if row:
        print((row.get("id") or "") + " " + (row.get("orderNumber") or ""))
except Exception:
    pass' 2>/dev/null || true)
      T273_ORDER_ID=$(echo "$T273_EXTRACT" | awk '{print $1}')
      T273_ORDER_NUM=$(echo "$T273_EXTRACT" | awk '{print $2}')
      echo "order-id-source=api-newest id=${T273_ORDER_ID:-} orderNumber=${T273_ORDER_NUM:-}" >> screenshots/order-id-check.txt 2>/dev/null || true
    else
      echo "order-id-source=api-skipped (no buyer token)" >> screenshots/order-id-check.txt 2>/dev/null || true
    fi
    if [ -z "$T273_ORDER_ID" ]; then
      T273_ORDER_ID=$(timeout 10 adb logcat -d 2>/dev/null | grep -oE "order placed id=[A-Za-z0-9_-]+" | tail -1 | cut -d= -f2 || true)
      echo "order-id-source=logcat-fixedregex id=${T273_ORDER_ID:-}" >> screenshots/order-id-check.txt 2>/dev/null || true
    fi
    echo "=== t276 order id check $(date -u '+%Y-%m-%dT%H:%M:%SZ') ===" >> screenshots/order-id-check.txt 2>/dev/null || true
    echo "capture 70: T273_ORDER_ID=${T273_ORDER_ID:-} (api-newest first, logcat fixed-regex fallback)"
    if [ -n "$T273_ORDER_ID" ]; then
      guarded_deeplink "70-checkout-success" 10 "https://zylod.com/?page=checkout-success&orderId=$T273_ORDER_ID"
    else
      guarded_deeplink "70-checkout-success" 10 "https://zylod.com/?page=checkout-success"
    fi
    SUCCESS_T273_SETTLED=0
    for i in 1 2 3; do
      sleep 5
      if any_text_on_screen "Order Received" "No order to confirm"; then
        SUCCESS_T273_SETTLED=1
        break
      fi
    done
    if [ "$SUCCESS_T273_SETTLED" -eq 1 ]; then
      cap "screenshots/70-checkout-success.png"
    fi
    echo "capture 70: confirmation settled=$SUCCESS_T273_SETTLED (Order Received / No order to confirm)"

    # t274: the TYPED order-detail capture — the placed order's real detail
    # (status stepper, per-supplier shipments with line items + tracking, the
    # payment summary with the manual-payment leg). zylod://orders/<id> maps
    # to the order-detail pageId with the orderId param (DeepLinkParser t206
    # B5). Needs the buyer session (re-injected above) and the real orderId
    # from the 69 place-order — without one the capture SKIPS (the honest
    # no-order wall is already proven by the web suite).
    if [ -n "$T273_ORDER_ID" ]; then
      guarded_deeplink "71-order-detail" 10 "zylod://orders/$T273_ORDER_ID"
      DETAIL_T274_SETTLED=0
      for i in 1 2 3 4 5 6; do
        sleep 5
        if any_text_on_screen "Items in Order" "Sign in required" "Order not found" "No order selected"; then
          DETAIL_T274_SETTLED=1
          break
        fi
        # render-gated walk: the payment summary sits below the fold — swipe
        # only once the detail screen has rendered (its own header text)
        if any_text_on_screen "Placed" "Track Order"; then
          scroll_swipe >/dev/null 2>&1 || true
        fi
      done
      cap "screenshots/71-order-detail.png"
      echo "capture 71: detail settled=$DETAIL_T274_SETTLED (Items in Order / Sign in required / Order not found / No order selected)"
    else
      echo "capture 71: SKIPPED — T273_ORDER_ID empty (the 69 place-order never landed)"
    fi
}

# t274e: invoke the money path HERE — capture 06/07's process is the proven
# one; every later segment (seller rail, admin) runs its own injections and
# does not depend on this state.
money_path_captures

# t239 DEFECT 3a: 10-deals captured a bare spinner (state.loading renders
# ONLY a full-screen CircularProgressIndicator). Settle-poll up to 25s
# (5×5s) for card-level deal content; on timeout capture anyway + dump the
# deals logcat tag and the raw server response so the artifact itself shows
# server-empty vs app-bug. t243: those evidence dumps now ALSO run
# UNCONDITIONALLY right after the capture (dump_deals_evidence below) —
# not only on settle-timeout. Same verified card-level needle set as capture
# 22 (see DealsScreen.kt audit there) — the "Hot Deals" top-bar title can
# never satisfy the poll.
if budget_stop; then
  echo "capture 10: SKIPPED — capture budget exhausted"
elif ensure_home; then
  echo "capture 10: ensure_home=0 — firing zylod://deals"
  adbt 15 am start -a android.intent.action.VIEW -d "zylod://deals" com.zylod.wholesale.debug >/dev/null 2>&1
  DEALS_SETTLED=0
  for i in 1 2 3 4 5; do
    sleep 5
    if any_text_on_screen "${DEALS_NEEDLES[@]}"; then
      DEALS_SETTLED=1
      break
    fi
  done
  if [ "$DEALS_SETTLED" -eq 0 ]; then
    echo "::warning::capture 10: deal content not detected within 25s — capturing anyway + evidence dumps (server-empty vs app-bug)"
    {
      echo "=== 10-deals settle timeout $(date -u '+%Y-%m-%dT%H:%M:%SZ') ==="
      dump_deals_logcat
    } >> screenshots/deals-logcat.txt 2>&1 || true
    timeout 10 curl -s "http://127.0.0.1:3000/api/deals?type=all&page=1&limit=5" 2>/dev/null | head -c 800 >> screenshots/server-deals.json 2>/dev/null || true
    echo >> screenshots/server-deals.json 2>/dev/null || true
  fi
  cap "screenshots/10-deals.png"
  # t243: evidence UNCONDITIONALLY after the capture (previously only on
  # settle-timeout) — ZylodDeals logcat grep → deals-logcat.txt and the raw
  # server deals JSON → server-deals.json, so a silent failure can never
  # hide behind a "settled" capture again.
  dump_deals_evidence
else
  echo "capture 10: SKIPPED — ensure_home=1 (zylod://deals fired off-home would queue)"
  echo "::warning::capture 10-deals skipped: ensure_home failed (queue desync guard)"
fi
guarded_deeplink "11-search" 8 "zylod://search"
guarded_deeplink "12-seller-dashboard" 10 "zylod://seller-dashboard"
guarded_deeplink "13-wallet" 8 "zylod://wallet"
guarded_deeplink "14-notifications" 8 "zylod://notifications"
guarded_deeplink "15-admin-dashboard" 10 "zylod://admin-dashboard"
# App-Link path proof: the https host-form must resolve to the same native
# wallet page as zylod://wallet above.
guarded_deeplink "16-applink-wallet" 8 "https://zylod.com/?page=wallet"
guarded_deeplink "17-profile" 10 "zylod://profile"
# t249-k: RE-INJECT the buyer session IMMEDIATELY before capture 18. CI
# artifact 13011155289 (7346b17) proved the t249-i injection DOES commit
# (committed=true, cold-start verified), but the deeplinks in between —
# 12-seller-dashboard, 13-wallet, 14-notifications, 15-admin-dashboard —
# then fire authenticated API calls that return 401 for a buyer token, and
# the app's SessionAuthenticator (401 → refresh → retry → LOGOUT) clears
# the persisted session BEFORE shot 18 (logcat 401 lines 20:37:59-20:40:24
# sit between the buyer injection 20:35:22 and capture 18). The admin flow
# passes because its injection runs right before its own shots — so the
# exact same broadcast_inject_session runs AGAIN here (evidence appends to
# buyer-session-check.txt; this second run's keys are the authoritative
# ones), leaving a freshly committed buyer session on a cold-started home
# seconds before the 18-orders-authed deeplink. Non-fatal: on failure the
# marker below records it and capture 18 keeps its honest gate verdict.
BUYER_PRE18_REINJECTED=no
if ! budget_stop; then
  log "t249-k: re-injecting the buyer session immediately before capture 18 (mid-flow 401s from the seller/admin deeplinks trigger the SessionAuthenticator logout that clears it)"
  if broadcast_inject_session "buyer1@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "buyer" "screenshots/buyer-session-check.txt"; then
    BUYER_PRE18_REINJECTED=yes
  fi
fi
echo "buyer-pre18-reinjection=$BUYER_PRE18_REINJECTED" >> screenshots/buyer-session-check.txt 2>/dev/null || true
# t249-f: 18-orders-authed with a STRICT signed-in verdict (replaces the
# blind guarded_deeplink). Needles verified in OrdersScreen.kt:
#   gate   — "Sign in to see your orders" (:425) renders ONLY when
#            SessionManager.token() == null (OrdersViewModel gate state);
#   authed — "No orders yet" (:376) — the OrdersEmpty state; the seeded
#            buyer has no orders, so this is the expected signed-in screen.
# Verdict: settled AND gate ABSENT -> buyer-session-verified=yes. The poll
# terminates as soon as EITHER marker shows (never a bare-spinner capture).
if budget_stop; then
  echo "capture 18: SKIPPED — capture budget exhausted"
  {
    echo "=== 18-orders-authed $(date -u '+%Y-%m-%dT%H:%M:%SZ') ==="
    echo "buyer-session-verified=no"
    echo "buyer-failure-reason=capture budget exhausted before capture 18"
  } >> screenshots/buyer-session-check.txt 2>/dev/null || true
elif ensure_home; then
  echo "capture 18: ensure_home=0 — firing zylod://buyer-orders with a strict signed-in settle-poll"
  adbt 15 am start -a android.intent.action.VIEW -d "zylod://buyer-orders" com.zylod.wholesale.debug >/dev/null 2>&1
  ORDERS_SETTLED=0
  # t274e: "PO #" (OrdersScreen.kt:322) joins the authed needle set — the
  # money-path captures now place a REAL order before this capture, so the
  # list shows the order card instead of the empty state.
  for i in 1 2 3 4 5; do
    sleep 5
    if any_text_on_screen "No orders yet" "Sign in to see your orders" "PO #"; then
      ORDERS_SETTLED=1
      break
    fi
  done
  BUYER_GATE=no
  if any_text_on_screen "Sign in to see your orders"; then
    BUYER_GATE=yes
  fi
  cap "screenshots/18-orders-authed.png"
  {
    echo "=== 18-orders-authed verdict $(date -u '+%Y-%m-%dT%H:%M:%SZ') ==="
    echo "buyer-injection-method=$(grep '^injection-method=' screenshots/buyer-session-check.txt 2>/dev/null | tail -1 | cut -d= -f2 || true)"
    echo "buyer-orders-settled=$ORDERS_SETTLED"
    echo "buyer-orders-gate-marker=$BUYER_GATE"
    if [ "$ORDERS_SETTLED" -eq 1 ] && [ "$BUYER_GATE" = "no" ]; then
      echo "buyer-session-verified=yes"
    else
      echo "buyer-session-verified=no"
      if [ "$BUYER_GATE" = "yes" ]; then
        echo "buyer-failure-reason=orders gate still shown after the deeplink (session not established on cold start; see buyer-session-check.txt injection lines above)"
      else
        echo "buyer-failure-reason=orders screen never settled within 25s (neither the gate marker nor 'No orders yet' appeared)"
      fi
    fi
  } >> screenshots/buyer-session-check.txt 2>/dev/null || true
else
  echo "capture 18: SKIPPED — ensure_home=1 (zylod://buyer-orders fired off-home would queue)"
  echo "::warning::capture 18-orders-authed skipped: ensure_home failed (queue desync guard)"
  {
    echo "=== 18-orders-authed $(date -u '+%Y-%m-%dT%H:%M:%SZ') ==="
    echo "buyer-session-verified=no"
    echo "buyer-failure-reason=ensure_home failed — the buyer-orders deeplink was skipped (queue desync guard)"
  } >> screenshots/buyer-session-check.txt 2>/dev/null || true
fi
# t281 5-e: THE ACCOUNT FAMILY (72-76) — the five typed t280 screens shipped
# with ZERO capture coverage (the t280 worklog claimed "android-screenshots
# re-runs the new account family" but no capture steps ever existed). They
# run in the freshly-reinjected BUYER session zone right after
# 18-orders-authed — every one needs the signed-in state:
#   72 account-settings (section pills, GET settings+notifications parallel)
#   73 notification-preferences (14 category cards, quiet hours)
#   74 profile-photo (avatar state from GET me)
#   75 two-factor-auth (enrollment method select)
#   76 backup-codes (auto-generate on mount)
# All non-fatal (guarded_deeplink degrades to a warning on budget/queue).
guarded_deeplink "72-account-settings" 12 "zylod://account-settings"
guarded_deeplink "73-notification-preferences" 12 "zylod://notification-preferences"
guarded_deeplink "74-profile-photo" 12 "zylod://profile-photo"
guarded_deeplink "75-two-factor-auth" 12 "zylod://two-factor-auth"
guarded_deeplink "76-backup-codes" 12 "zylod://backup-codes"
# t283: 77/78-best-sellers/group-buy — the FIRST WebScreen captures in the
# suite. best-sellers + group-buy are the two DEAL_IDS ids the native
# registry does NOT own as typed screens (the t281 registry surgery routed
# them to WebScreen → the SPA's generic deals page), so they are the only
# captures that can prove the t283 deals-grid fix END-TO-END on the
# emulator: the WebView boots the SPA, the SPA fetches /api/deals, and the
# grid must render REAL flash + daily deal cards (before t283 the page
# showed "No active deals right now" on EVERY run — the
# Array.isArray(json.data) guard never matched the {flashDeals, dailyDeals}
# envelope). 25s settles (vs 12s typed) because a WebScreen capture must
# cover intent → route → WebView mount → SPA boot → generic chunk →
# fetch → render. PUBLIC surfaces — no buyer session needed, and they sit
# AFTER the money-path block so they cannot disturb it. Non-fatal on
# budget/queue as ever (guarded_deeplink degrades to a warning).
guarded_deeplink "77-best-sellers-web" 25 "zylod://best-sellers"
guarded_deeplink "78-group-buy-web" 25 "zylod://group-buy"
# t284: the legal-family LIVE proof — privacy-policy now fetches
# GET /api/legal/privacy_policy through the new NativePageKind.LEGAL parser
# (sections from contentEn, version subtitle, related-policy chips). Before
# t284 this screen rendered curated engineering bullets ("Curated native
# content — no fabricated server data, ever.") while the server held the
# REAL seeded policy — the round-8 VLM audit catch. 12s settle (typed screen
# + one API fetch); public surface; non-fatal.
guarded_deeplink "79-privacy-policy-legal" 12 "zylod://privacy-policy"
# t285: the RELEASES live proof — version-history now fetches
# GET /api/app/version through the new NativePageKind.RELEASES parser
# (one INFO card per published release: version · build, changelog lines,
# released date + APK size). Before t285 this screen rendered curated
# engineering bullets while the server held the REAL published releases
# (appVersions seeds on every CI run since t281) — the t281 empty-surface
# class, native leg (the round-9 sweep caught the web twin rendering
# "No releases published yet" and audited the native leg from there).
# 12s settle (typed screen + one API fetch); public surface; non-fatal.
guarded_deeplink "80-version-history-releases" 12 "zylod://version-history"
# t282: the six re-wired/typed surfaces, captured in the authed buyer zone —
# recently-viewed (the REAL browsingHistory rail; the buyer session shows
# rows or the honest empty state), save-for-later (the real
# /api/save-for-later rows — the old row streamed wishlist rows under this
# title), the typed ui/rewards ports (ledger + redeem + the static rules
# page — all three were WebView-forwards in t281) and edit-address (the
# typed editor restored from its t281 WebView row). Renumbered 81-86 after
# the t283-t285 rounds took 77-80.
guarded_deeplink "81-recently-viewed" 12 "zylod://recently-viewed"
guarded_deeplink "82-save-for-later" 12 "zylod://save-for-later"
guarded_deeplink "83-points-history" 12 "zylod://points-history"
guarded_deeplink "84-redeem-points" 12 "zylod://redeem-points"
guarded_deeplink "85-points-detail" 12 "zylod://points-detail"
guarded_deeplink "86-edit-address" 12 "zylod://edit-address"
# t248: the two typed admin surfaces — moderation + operations queues.
guarded_deeplink "19-admin-users" 10 "zylod://admin-users"
guarded_deeplink "20-admin-orders" 10 "zylod://admin-orders"

log "t249: AUTHED ADMIN segment — buyer sign-out, seeded-admin sign-in (market@zylod.bd from scripts/qa/seed-marketplace.mjs), three authed admin captures"
{
  echo "=== t249 admin segment start $(date -u '+%Y-%m-%dT%H:%M:%SZ') ==="
  echo "admin-email-typed-target=market@zylod.bd"
} >> screenshots/admin-login-check.txt 2>/dev/null || true
ADMIN_AUTHED=0
if budget_stop; then
  {
    echo "admin-session-verified=no"
    echo "admin-failure-reason=capture budget exhausted before the admin segment"
    echo "injection-method=none"
    echo "api-login=err"
    echo "broadcast-delivered=no"
  } >> screenshots/admin-login-check.txt 2>/dev/null || true
else
  sign_out_current_session || true
  if login_admin; then
    ADMIN_AUTHED=1
  fi
  if [ "$ADMIN_AUTHED" -eq 1 ]; then
    log "t249: admin UI-login path verified ✓ (kept as evidence; the t249-g broadcast injection below is still the authoritative step)"
  else
    log "t249: admin session NOT verified via UI — capturing the three admin surfaces anyway (honest gate shots; reason in admin-login-check.txt)"
  fi
  # t249-g UNCONDITIONAL ADMIN SESSION INJECTION — the authoritative step.
  # Whatever the kept UI attempt left behind (admin / buyer / guest), a REAL
  # admin session is established through the backend's login API + the app's
  # OWN debug-broadcast receiver (com.zylod.wholesale.DEBUG_SET_SESSION ->
  # SessionManager.setSession) and proven on a cold start. Strictness
  # contract: the admin-session-verified verdict written at capture 25 below
  # is yes ONLY when every injection step succeeded AND the post-relaunch
  # evidence agrees.
  ADMIN_INJECTED=0
  ADMIN_REASON="not attempted"
  if budget_stop; then
    ADMIN_REASON="capture budget exhausted before the admin injection"
    {
      echo "injection-method=none"
      echo "api-login=err"
      echo "broadcast-delivered=no"
      echo "admin-failure-reason=$ADMIN_REASON"
    } >> screenshots/admin-login-check.txt 2>/dev/null || true
  elif broadcast_inject_session "market@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "admin" "screenshots/admin-login-check.txt"; then
    ADMIN_INJECTED=1
    ADMIN_REASON="$BROADCAST_REASON"
  else
    ADMIN_REASON="$BROADCAST_REASON"
  fi
  if [ "$ADMIN_INJECTED" -eq 1 ]; then
    log "t249-g: admin session injected ✓ (debug-broadcast-receiver, cold start on home) — authed admin dashboard/users/orders captures"
  else
    log "t249-g: admin session injection FAILED ($ADMIN_REASON) — the three admin captures will honestly show the gate (non-fatal)"
  fi
  # 25 — deals-style settle-poll (t239 pattern): the dashboard either renders
  # authed KPI content ("Platform overview" / "Recent activity",
  # AdminDashboardScreen.kt:331/188) or the honest admin gate ("Admin
  # account required", :813). ANY of the three means the screen finished
  # deciding — never a bare spinner. The authed-vs-gate verdict is recorded
  # in admin-login-check.txt (admin-dashboard-content-verified).
  if budget_stop; then
    echo "capture 25: SKIPPED — capture budget exhausted"
    {
      echo "admin-logcat-no401=no"
      echo "admin-dashboard-marker=no"
      echo "admin-session-verified=no"
      echo "admin-failure-reason=capture budget exhausted before capture 25 (injection result: injected=$ADMIN_INJECTED, $ADMIN_REASON)"
    } >> screenshots/admin-login-check.txt 2>/dev/null || true
  elif ensure_home; then
    echo "capture 25: ensure_home=0 — firing zylod://admin-dashboard (admin UI-login verdict: $ADMIN_AUTHED, t249-f injection used: $ADMIN_INJECTED)"
    adbt 15 am start -a android.intent.action.VIEW -d "zylod://admin-dashboard" com.zylod.wholesale.debug >/dev/null 2>&1
    ADMIN_DASH_SETTLED=0
    for i in 1 2 3 4; do
      sleep 5
      if any_text_on_screen "Platform overview" "Recent activity" "Admin account required"; then
        ADMIN_DASH_SETTLED=1
        break
      fi
    done
    if [ "$ADMIN_DASH_SETTLED" -eq 0 ]; then
      echo "::warning::capture 25: admin dashboard content not detected within 20s — capturing current state anyway"
    fi
    if [ "$ADMIN_DASH_SETTLED" -eq 1 ] && any_text_on_screen "Platform overview" "Recent activity"; then
      echo "admin-dashboard-content-verified=yes" >> screenshots/admin-login-check.txt 2>/dev/null || true
    else
      echo "admin-dashboard-content-verified=no" >> screenshots/admin-login-check.txt 2>/dev/null || true
    fi
    cap "screenshots/25-admin-dashboard-authed.png"
    # t249-g STRICT ADMIN SESSION VERDICT (kills the old false positive: a
    # "Sign out" match on a leftover buyer session could previously read as
    # an admin session). admin-session-verified=yes ONLY when
    #   (i)  every injection step succeeded (ADMIN_INJECTED=1) AND
    #   (ii) after the injection's logcat -c + cold relaunch, the
    #        post-deeplink pid logcat shows a ZylodAdmin "fetch admin
    #        dashboard" line with NO failure line — BOTH "not an admin
    #        session" AND any http=401 / http=403 count as failure
    #        (AdminDashboardViewModel.kt:86/:101: 403 can appear for an
    #        AUTHENTICATED non-admin, so 401 and 403 BOTH fail the verdict)
    #        OR the settle-poll found the populated dashboard markers
    #        ("Platform overview"/"Recent activity").
    ADMIN_DASH_MARKER=no
    if [ "$ADMIN_DASH_SETTLED" -eq 1 ] && any_text_on_screen "Platform overview" "Recent activity"; then
      ADMIN_DASH_MARKER=yes
    fi
    ADMIN_LOGCAT_NO401=no
    # preserve the UI-attempt logcat (login_admin's decision-time dump) before
    # the post-injection dump overwrites admin-logcat.txt
    cp screenshots/admin-logcat.txt screenshots/admin-logcat-ui-attempt.txt 2>/dev/null || true
    dump_admin_logcat
    if grep -q "fetch admin dashboard" screenshots/admin-logcat.txt 2>/dev/null \
      && ! grep -Eq "not an admin session|http=40[13]" screenshots/admin-logcat.txt 2>/dev/null; then
      ADMIN_LOGCAT_NO401=yes
    fi
    ADMIN_SESSION_VERIFIED=no
    if [ "$ADMIN_INJECTED" -eq 1 ] && { [ "$ADMIN_LOGCAT_NO401" = "yes" ] || [ "$ADMIN_DASH_MARKER" = "yes" ]; }; then
      ADMIN_SESSION_VERIFIED=yes
    fi
    {
      echo "admin-logcat-no401=$ADMIN_LOGCAT_NO401"
      echo "admin-dashboard-marker=$ADMIN_DASH_MARKER"
      echo "admin-session-verified=$ADMIN_SESSION_VERIFIED"
      if [ "$ADMIN_SESSION_VERIFIED" = "no" ]; then
        if [ "$ADMIN_INJECTED" -ne 1 ]; then
          echo "admin-failure-reason=injection did not complete ($ADMIN_REASON) — verified stays no even when the gate markers match"
        elif [ "$ADMIN_LOGCAT_NO401" = "no" ] && [ "$ADMIN_DASH_MARKER" = "no" ]; then
          echo "admin-failure-reason=post-relaunch evidence disagrees: ZylodAdmin 401/403 line present (or no fetch line) AND no populated dashboard marker — see admin-logcat.txt / 25-admin-dashboard-authed.png"
        fi
      fi
    } >> screenshots/admin-login-check.txt 2>/dev/null || true
  else
    echo "capture 25: SKIPPED — ensure_home=1 (zylod://admin-dashboard fired off-home would queue)"
    echo "::warning::capture 25-admin-dashboard-authed skipped: ensure_home failed (queue desync guard)"
    {
      echo "admin-logcat-no401=no"
      echo "admin-dashboard-marker=no"
      echo "admin-session-verified=no"
      echo "admin-failure-reason=ensure_home failed — the admin-dashboard deeplink was skipped (queue desync guard; injected=$ADMIN_INJECTED, $ADMIN_REASON)"
    } >> screenshots/admin-login-check.txt 2>/dev/null || true
  fi
  # 26/27 — 12s settle (users/orders load over the local server;
  # guarded_deeplink enforces the HOME_ROUTE queue-drain guard before each
  # link). Budget-guarded + non-fatal like every capture above.
  guarded_deeplink "26-admin-users-authed" 12 "zylod://admin-users"
  guarded_deeplink "27-admin-orders-authed" 12 "zylod://admin-orders"
  # t250: 28-admin-rfq-authed — the new typed AdminRfqScreen (stats chip
  # row + review queue + close action). Same 12s settle + queue-drain guard
  # as 26/27.
  guarded_deeplink "28-admin-rfq-authed" 12 "zylod://admin-rfq"
  # t265: 45/46-admin-*-authed — two of the eight typed admin-operations
  # screens this batch owns (AuditLogs + Shipping). Same admin segment,
  # same 12s settle + queue-drain guard as 26/27/28 — they evidence the
  # real audit-logs feed and the three-section shipping surface rendering
  # under the still-valid ADMIN session (no re-injection between).
  guarded_deeplink "45-admin-audit-logs-authed" 12 "zylod://admin-audit-logs"
  guarded_deeplink "46-admin-shipping-authed" 12 "zylod://admin-shipping"
  # t250: RE-INJECT the buyer session immediately before capture 29. The
  # admin captures above run with the ADMIN session, and the t249-k finding
  # applies verbatim: mid-flow 401s trigger the app's SessionAuthenticator
  # logout (401 → refresh → retry → LOGOUT) and clear the persisted session
  # — so the exact same broadcast_inject_session runs AGAIN here, swapping
  # the admin session for a freshly committed BUYER one on a cold-started
  # home seconds before the 29-rfq-list-authed deeplink (evidence appends
  # to buyer-session-check.txt; this run's keys are the authoritative ones
  # for 29). Non-fatal: on failure the marker below records it and capture
  # 29 keeps its honest sign-in gate verdict.
  BUYER_REQ_RFLIST=no
  if ! budget_stop; then
    log "t250: re-injecting the buyer session immediately before capture 29 (mid-flow 401s from the seller/admin deeplinks trigger the SessionAuthenticator logout that clears it)"
    if broadcast_inject_session "buyer1@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "buyer" "screenshots/buyer-session-check.txt"; then
      BUYER_REQ_RFLIST=yes
    fi
  fi
  echo "buyer-rfqlist-reinjection=$BUYER_REQ_RFLIST" >> screenshots/buyer-session-check.txt 2>/dev/null || true
  guarded_deeplink "29-rfq-list-authed" 12 "zylod://rfq-list"
  # t251: RE-INJECT the buyer session immediately before capture 30 — the
  # exact t250 pattern as the capture-29 block above (t249-k finding applies
  # verbatim: the deeplinks before it can mid-flow-401 the SessionAuthenticator
  # into logging the session out, and 30-live-chat-authed needs a persisted
  # BUYER session since the native live-chat VM gates on it). Evidence
  # appends to buyer-session-check.txt; non-fatal on failure (capture 30
  # keeps its honest sign-in gate verdict).
  BUYER_REQ_LIVECHAT=no
  if ! budget_stop; then
    log "t251: re-injecting the buyer session immediately before capture 30 (mid-flow 401s from earlier deeplinks can trigger the SessionAuthenticator logout that clears it)"
    if broadcast_inject_session "buyer1@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "buyer" "screenshots/buyer-session-check.txt"; then
      BUYER_REQ_LIVECHAT=yes
    fi
  fi
  echo "buyer-livechat-reinjection=$BUYER_REQ_LIVECHAT" >> screenshots/buyer-session-check.txt 2>/dev/null || true
  guarded_deeplink "30-live-chat-authed" 12 "zylod://live-chat"
  # t252: RE-INJECT the buyer session immediately before capture 31 — the
  # exact t251 pattern as the capture-30 block above (t249-k finding applies
  # verbatim: the deeplinks before it can mid-flow-401 the SessionAuthenticator
  # into logging the session out). 31-delivery-options is a PUBLIC screen (no
  # auth gate), but the re-injection keeps the buyer session authoritative for
  # the back-to-back 31→32 pair and its evidence appends to
  # buyer-session-check.txt; non-fatal on failure.
  BUYER_REQ_LOGISTICS=no
  if ! budget_stop; then
    log "t252: re-injecting the buyer session immediately before capture 31 (mid-flow 401s from earlier deeplinks can trigger the SessionAuthenticator logout that clears it)"
    if broadcast_inject_session "buyer1@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "buyer" "screenshots/buyer-session-check.txt"; then
      BUYER_REQ_LOGISTICS=yes
    fi
  fi
  echo "buyer-logistics-reinjection=$BUYER_REQ_LOGISTICS" >> screenshots/buyer-session-check.txt 2>/dev/null || true
  # t252: 31-delivery-options — the new typed DeliveryMethodsScreen (PUBLIC
  # api/delivery-methods cards). Same 12s settle + queue-drain guard as
  # 29/30.
  guarded_deeplink "31-delivery-options" 12 "zylod://delivery-options"
  # t252: 32-track-order-noorder — the new typed order-tracking screen with
  # NO orderId in the query: it must render the honest "No order selected"
  # state (buyer session still alive from the 31 injection above — no second
  # injection, mirroring the 29→30 adjacency). Same 12s settle + queue-drain
  # guard.
  guarded_deeplink "32-track-order-noorder" 12 "zylod://order-tracking"
  # t253: RE-INJECT the buyer session immediately before capture 33 — the
  # exact t252 pattern as the capture-31 block above (t249-k finding applies
  # verbatim: the deeplinks before it can mid-flow-401 the SessionAuthenticator
  # into logging the session out, and 33-addresses-authed needs a persisted
  # BUYER session since the native address-book VM gates on it). Evidence
  # appends to buyer-session-check.txt; non-fatal on failure (capture 33
  # keeps its honest sign-in gate verdict).
  BUYER_REQ_RETURNS=no
  if ! budget_stop; then
    log "t253: re-injecting the buyer session immediately before capture 33 (mid-flow 401s from earlier deeplinks can trigger the SessionAuthenticator logout that clears it)"
    if broadcast_inject_session "buyer1@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "buyer" "screenshots/buyer-session-check.txt"; then
      BUYER_REQ_RETURNS=yes
    fi
  fi
  echo "buyer-returns-reinjection=$BUYER_REQ_RETURNS" >> screenshots/buyer-session-check.txt 2>/dev/null || true
  # t253: 33-addresses-authed — the new typed AddressBookScreen (REAL
  # api/addresses cards with the Default badge + selection + continue bar).
  # Same 12s settle + queue-drain guard as 31/32.
  guarded_deeplink "33-addresses-authed" 12 "zylod://address-book"
  # t254: RE-INJECT the buyer session immediately before capture 34 — the
  # exact t253 pattern as the capture-33 block above (t249-k finding applies
  # verbatim: the deeplinks before it can mid-flow-401 the SessionAuthenticator
  # into logging the session out, and 34-all-reviews renders its verified-purchase
  # badges best under a live BUYER session even though the list route is public).
  # Evidence appends to buyer-session-check.txt; non-fatal on failure (capture
  # 34 keeps its honest public-list verdict).
  BUYER_REQ_REVIEWS=no
  if ! budget_stop; then
    log "t254: re-injecting the buyer session immediately before capture 34 (mid-flow 401s from earlier deeplinks can trigger the SessionAuthenticator logout that clears it)"
    if broadcast_inject_session "buyer1@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "buyer" "screenshots/buyer-session-check.txt"; then
      BUYER_REQ_REVIEWS=yes
    fi
  fi
  echo "buyer-reviews-reinjection=$BUYER_REQ_REVIEWS" >> screenshots/buyer-session-check.txt 2>/dev/null || true
  # t254: 34-all-reviews — the new typed shared reviews-list screen (REAL
  # api/reviews cards with the product header + filter pills + verified
  # badges + honest empty/error states). Same 12s settle + queue-drain
  # guard as 31-33.
  guarded_deeplink "34-all-reviews" 12 "zylod://all-reviews"
  # t255: RE-INJECT the buyer session immediately before capture 35 — the
  # exact t254 pattern as the capture-34 block above (t249-k finding applies
  # verbatim: the deeplinks before it can mid-flow-401 the SessionAuthenticator
  # into logging the session out; 35-faq-public is a PUBLIC screen like 34's
  # list route, but the re-injection keeps the buyer session authoritative
  # across the back-to-back 34→35 pair). Evidence appends to
  # buyer-session-check.txt; non-fatal on failure (capture 35 keeps its
  # honest public-list verdict).
  BUYER_REQ_SUPPORT=no
  if ! budget_stop; then
    log "t255: re-injecting the buyer session immediately before capture 35 (mid-flow 401s from earlier deeplinks can trigger the SessionAuthenticator logout that clears it)"
    if broadcast_inject_session "buyer1@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "buyer" "screenshots/buyer-session-check.txt"; then
      BUYER_REQ_SUPPORT=yes
    fi
  fi
  echo "buyer-support-reinjection=$BUYER_REQ_SUPPORT" >> screenshots/buyer-session-check.txt 2>/dev/null || true
  # t255: 35-faq-public — the new typed shared FAQ screen (REAL
  # api/support/faqs accordion cards with the live helpful-vote counters,
  # category pills + search + EN⇄BN toggle + honest empty/error states).
  # Same 12s settle + queue-drain guard as 31-34.
  guarded_deeplink "35-faq-public" 12 "zylod://faq-page"
  # t256: RE-INJECT the buyer session immediately before capture 36 — the
  # exact t255 pattern as the capture-35 block above (t249-k finding applies
  # verbatim: the deeplinks before it can mid-flow-401 the SessionAuthenticator
  # into logging the session out, and 36-finance-authed needs a persisted
  # BUYER session since the native bank-accounts VM gates on it). Evidence
  # appends to buyer-session-check.txt; non-fatal on failure (capture 36
  # keeps its honest sign-in gate verdict).
  BUYER_REQ_FINANCE=no
  if ! budget_stop; then
    log "t256: re-injecting the buyer session immediately before capture 36 (mid-flow 401s from earlier deeplinks can trigger the SessionAuthenticator logout that clears it)"
    if broadcast_inject_session "buyer1@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "buyer" "screenshots/buyer-session-check.txt"; then
      BUYER_REQ_FINANCE=yes
    fi
  fi
  echo "buyer-finance-reinjection=$BUYER_REQ_FINANCE" >> screenshots/buyer-session-check.txt 2>/dev/null || true
  # t256: 36-finance-authed — the new typed BankAccountsScreen (REAL
  # api/bank-accounts cards with masked account numbers + the Default
  # badge + honest empty/sign-in states). Same 12s settle + queue-drain
  # guard as 31-35.
  guarded_deeplink "36-finance-authed" 12 "zylod://bank-accounts"
  # t257: RE-INJECT the buyer session immediately before capture 37 — the
  # exact t256 pattern as the capture-36 block above (t249-k finding applies
  # verbatim: the deeplinks before it can mid-flow-401 the SessionAuthenticator
  # into logging the session out, and 37-credit-authed needs a persisted
  # BUYER session since the native credit-limit VM gates on it). Evidence
  # appends to buyer-session-check.txt; non-fatal on failure (capture 37
  # keeps its honest sign-in gate verdict).
  BUYER_REQ_CREDIT=no
  if ! budget_stop; then
    log "t257: re-injecting the buyer session immediately before capture 37 (mid-flow 401s from earlier deeplinks can trigger the SessionAuthenticator logout that clears it)"
    if broadcast_inject_session "buyer1@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "buyer" "screenshots/buyer-session-check.txt"; then
      BUYER_REQ_CREDIT=yes
    fi
  fi
  echo "buyer-credit-reinjection=$BUYER_REQ_CREDIT" >> screenshots/buyer-session-check.txt 2>/dev/null || true
  # t257: 37-credit-authed — the new typed CreditLimitScreen (the REAL
  # api/credits/limit find-or-create facility: the credit gauge with
  # limit/used/available progress + grace period + settlement date, and the
  # Request Limit Increase form). GET is find-or-create, so an authed buyer
  # ALWAYS gets a real credit line back — the shot must show the gauge with
  # real data, never an empty state. Same 12s settle + queue-drain guard as
  # 31-36.
  guarded_deeplink "37-credit-authed" 12 "zylod://credit-limit"
  # t258: RE-INJECT the buyer session immediately before capture 38 — the
  # exact t257 pattern as the capture-37 block above (t249-k finding applies
  # verbatim: the deeplinks before it can mid-flow-401 the SessionAuthenticator
  # into logging the session out, and 38-addmoney-authed needs a persisted
  # BUYER session since the native add-money VM gates on it — and the claim
  # ledger GET returns 200 for the buyer). Evidence appends to
  # buyer-session-check.txt; non-fatal on failure (capture 38 keeps its
  # honest sign-in gate verdict).
  BUYER_REQ_MONEY=no
  if ! budget_stop; then
    log "t258: re-injecting the buyer session immediately before capture 38 (mid-flow 401s from earlier deeplinks can trigger the SessionAuthenticator logout that clears it)"
    if broadcast_inject_session "buyer1@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "buyer" "screenshots/buyer-session-check.txt"; then
      BUYER_REQ_MONEY=yes
    fi
  fi
  echo "buyer-topup-reinjection=$BUYER_REQ_MONEY" >> screenshots/buyer-session-check.txt 2>/dev/null || true
  # t258: 38-addmoney-authed — the new typed AddMoneyScreen (the REAL
  # money rails: the manual top-up claim form with the 10..100000 amount
  # guard + the 5 method chips + the TRXID reference field, and the claim
  # ledger surface from GET api/wallet/topup — the buyer session is valid,
  # so the GET answers 200 and the shot must show the real form + ledger,
  # never an empty state). Same 12s settle + queue-drain guard as 31-37.
  guarded_deeplink "38-addmoney-authed" 12 "zylod://add-money"
  # t259: RE-INJECT the buyer session immediately before capture 39 — the
  # exact t258 pattern as the capture-38 block above (t249-k finding applies
  # verbatim: the deeplinks before it can mid-flow-401 the SessionAuthenticator
  # into logging the session out, and 39-rewards-authed needs a persisted
  # BUYER session since the native rewards VM gates on it — GET api/rewards
  # is buyer-scoped via requireUserType and answers 401 otherwise). Evidence
  # appends to buyer-session-check.txt; non-fatal on failure (capture 39
  # keeps its honest sign-in gate verdict).
  BUYER_REQ_REWARDS=no
  if ! budget_stop; then
    log "t259: re-injecting the buyer session immediately before capture 39 (mid-flow 401s from earlier deeplinks can trigger the SessionAuthenticator logout that clears it)"
    if broadcast_inject_session "buyer1@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "buyer" "screenshots/buyer-session-check.txt"; then
      BUYER_REQ_REWARDS=yes
    fi
  fi
  echo "buyer-rewards-reinjection=$BUYER_REQ_REWARDS" >> screenshots/buyer-session-check.txt 2>/dev/null || true
  # t259: 39-rewards-authed — the new typed RewardsScreen (the REAL
  # api/rewards book: the points-balance hero + the server's tier + the
  # wallet-credit redemption catalog + the points ledger). GET api/rewards
  # is find-or-create for the buyer, so an authed buyer ALWAYS gets a real
  # 200 payload back (balance card + the fixed catalog render even at zero
  # points; an empty history is the honest ledger state) — the shot must
  # show the real data surface, never a fabricated row. Same 12s settle +
  # queue-drain guard as 31-38.
  guarded_deeplink "39-rewards-authed" 12 "zylod://buyer-rewards"
  # t260: RE-INJECT the buyer session immediately before capture 40 — the
  # exact t259 pattern as the capture-39 block above (t249-k finding applies
  # verbatim: the deeplinks before it can mid-flow-401 the SessionAuthenticator
  # into logging the session out, and 40-vip-authed wants a persisted BUYER
  # session so the api/vip payload carries the real currentTier + lifetime
  # paid spend instead of the guest 'standard'/0 answer). Evidence appends
  # to buyer-session-check.txt; non-fatal on failure (GET api/vip is public
  # so capture 40 still shows the REAL tier ladder either way).
  BUYER_REQ_VIP=no
  if ! budget_stop; then
    log "t260: re-injecting the buyer session immediately before capture 40 (mid-flow 401s from earlier deeplinks can trigger the SessionAuthenticator logout that clears it)"
    if broadcast_inject_session "buyer1@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "buyer" "screenshots/buyer-session-check.txt"; then
      BUYER_REQ_VIP=yes
    fi
  fi
  echo "buyer-vip-reinjection=$BUYER_REQ_VIP" >> screenshots/buyer-session-check.txt 2>/dev/null || true
  # t260: 40-vip-authed — the new typed VipScreen (the REAL api/vip tier
  # ladder + privilege matrix: name, badge, minSpendBDT, the route's own
  # color hex + verbatim benefit bullets per tier, and the buyer's current
  # tier + lifetime paid spend on the ladder variant). GET api/vip always
  # returns the real tier ladder — the shot must show real tiers, never a
  # fabricated one. Same 12s settle + queue-drain guard as 31-39.
  guarded_deeplink "40-vip-authed" 12 "zylod://vip-benefits"
  # t261: RE-INJECT the buyer session immediately before capture 41 — the
  # exact t260 pattern as the capture-40 block above (t249-k finding applies
  # verbatim: the deeplinks before it can mid-flow-401 the SessionAuthenticator
  # into logging the session out, and 41-complaints-authed needs a persisted
  # BUYER session since the native complaints VM gates on it — GET
  # api/complaints is buyer-scoped and answers 401 otherwise). Evidence
  # appends to buyer-session-check.txt; non-fatal on failure (capture 41
  # keeps its honest sign-in gate verdict).
  BUYER_REQ_COMPLAINTS=no
  if ! budget_stop; then
    log "t261: re-injecting the buyer session immediately before capture 41 (mid-flow 401s from earlier deeplinks can trigger the SessionAuthenticator logout that clears it)"
    if broadcast_inject_session "buyer1@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "buyer" "screenshots/buyer-session-check.txt"; then
      BUYER_REQ_COMPLAINTS=yes
    fi
  fi
  echo "buyer-complaints-reinjection=$BUYER_REQ_COMPLAINTS" >> screenshots/buyer-session-check.txt 2>/dev/null || true
  # t261: 41-complaints-authed — the new typed ComplaintsScreen (the REAL
  # api/complaints list: status chips on the route's own zod enum, rows with
  # the category chip + status badge + filed timestamp + mono ref, the
  # per-row evidence re-read and the withdraw dialog on open rows). The
  # buyer session is valid, so GET api/complaints answers 200 — the shot
  # shows the real rows or the honest empty state with the roundtrip logged,
  # never a fabricated one. Same 12s settle + queue-drain guard as 31-40.
  guarded_deeplink "41-complaints-authed" 12 "zylod://buyer-complaints"
  # t262: RE-INJECT the buyer session immediately before capture 42 — the
  # exact t261 pattern as the capture-41 block above (t249-k finding applies
  # verbatim: the deeplinks before it can mid-flow-401 the SessionAuthenticator
  # into logging the session out, and 42-favorites-authed needs a persisted
  # BUYER session since the native favorites VM gates on it — GET
  # api/buyer/favorite-suppliers is buyer-scoped and answers 401 otherwise).
  # Evidence appends to buyer-session-check.txt; non-fatal on failure
  # (capture 42 keeps its honest sign-in gate verdict).
  BUYER_REQ_FAVORITES=no
  if ! budget_stop; then
    log "t262: re-injecting the buyer session immediately before capture 42 (mid-flow 401s from earlier deeplinks can trigger the SessionAuthenticator logout that clears it)"
    if broadcast_inject_session "buyer1@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "buyer" "screenshots/buyer-session-check.txt"; then
      BUYER_REQ_FAVORITES=yes
    fi
  fi
  echo "buyer-favorites-reinjection=$BUYER_REQ_FAVORITES" >> screenshots/buyer-session-check.txt 2>/dev/null || true
  # t262: 42-favorites-authed — the new typed FavoritesScreen (the REAL
  # api/buyer/favorite-suppliers feed: chunk-misc.ts:121 maps the
  # buyer-favorites pageId onto the SAME favorite-suppliers component, so
  # the shot shows the supplier variant — followed-supplier cards with the
  # Verified badge, the rating + count, the sort chips and the heart
  # unfollow). The buyer session is valid, so the GET answers 200 — the
  # shot shows the real rows or the honest empty state with the roundtrip
  # logged, never a fabricated one. Same 12s settle + queue-drain guard as
  # 31-41.
  guarded_deeplink "42-favorites-authed" 12 "zylod://buyer-favorites"
  # t263: 43-blog-public — the new typed blog list (the REAL GET api/blog
  # cards: cover image, category chip, excerpt, date + Read footer). This
  # is a PUBLIC surface like 31-delivery-options / 35-faq-public — NO buyer
  # re-injection before it (plain guarded_deeplink, the public-ids
  # convention): the blog list GET is unauthenticated and the seeded
  # editorial posts render signed-out. The shot must show real blog cards,
  # never a fabricated one. Same 12s settle + queue-drain guard as 31-42.
  guarded_deeplink "43-blog-public" 12 "zylod://blog"
  # t264: 44-careers-public — the new typed careers board (the REAL GET
  # api/careers cards: the "We are hiring!" hero with the live openings
  # count, the Culture & Benefits quick-nav grid, the department chips and
  # the job rows with the Featured badge / location / employment-type /
  # salary labels). This is a PUBLIC surface like 43-blog-public — NO buyer
  # re-injection before it (plain guarded_deeplink, the public-ids
  # convention): the careers GET is unauthenticated and the seeded jobs
  # render signed-out. The shot must show real job rows or the honest
  # empty state with the roundtrip logged, never a fabricated one. Same
  # 12s settle + queue-drain guard as 31-43.
  guarded_deeplink "44-careers-public" 12 "zylod://careers"
  # t266: seller-authed segment — the seeded supplier session (dhaka.textile)
  # re-injected right before its captures (same mid-flow 401 logic as the
  # t249-k buyer re-injections: SessionAuthenticator logout clears stale
  # roles, the broadcast swap is the only reliable role switch). The captures
  # above left the ADMIN session persisted — 47/48 are seller-scoped
  # (requireUserType(['supplier','admin'])) so the SELLER session must be the
  # one committed on the cold-started home. Local style: the injection is
  # budget-guarded and appends its evidence key; the guarded_deeplink calls
  # run unconditionally (the queue-desync guard inside handles failure —
  # non-fatal: on injection failure the captures keep their honest gate
  # verdict).
  SELLER_REQ_PAYOUTS=no
  if ! budget_stop; then
    log "t266: injecting the seeded supplier session (dhaka.textile) immediately before the seller captures (mid-flow 401s from earlier deeplinks trigger the SessionAuthenticator logout that clears roles)"
    if broadcast_inject_session "dhaka.textile@zylod.bd" "$ZYLOD_DEMO_PASSWORD" "seller" "screenshots/seller-session-check.txt"; then
      SELLER_REQ_PAYOUTS=yes
    fi
  fi
  echo "seller-reinjection=$SELLER_REQ_PAYOUTS" >> screenshots/seller-session-check.txt 2>/dev/null || true
  # t266: 47-seller-payouts-authed + 48-seller-revenue-authed — two of the
  # eight typed seller-operations screens this batch owns (Payouts +
  # Revenue). Same 12s settle + queue-drain guard as 31-46 — they evidence
  # the real payout rows + derived summary strip and the revenue ledger
  # rendering under the fresh SELLER session (a no-supplier-profile session
  # would show the honest seller gate instead — never fabricated data).
  guarded_deeplink "47-seller-payouts-authed" 12 "zylod://seller-payouts"
  guarded_deeplink "48-seller-revenue-authed" 12 "zylod://seller-revenue"
  # t267: 49-54 supplier-core — six more typed surfaces this batch owns,
  # captured under the SAME fresh SELLER session as 47/48 (no extra
  # re-injection — the dhaka.textile injection above is still committed):
  # the four supplier-scoped route screens (orders 404s / products answers
  # an honest empty / samples+warehouses 403 without a supplier profile —
  # every failure renders the honest supplier gate, never fabricated data),
  # the PUBLIC suppliers directory (renders signed-out-safe) and the
  # supplier-analytics pageId that now rides the t266 seller-analytics
  # screen. Same 12s settle + queue-drain guard as 31-48.
  guarded_deeplink "49-supplier-orders-authed" 12 "zylod://supplier-orders"
  guarded_deeplink "50-supplier-products-authed" 12 "zylod://supplier-products"
  guarded_deeplink "51-supplier-samples-authed" 12 "zylod://supplier-samples"
  guarded_deeplink "52-supplier-warehouse-authed" 12 "zylod://supplier-warehouse"
  guarded_deeplink "53-suppliers-directory" 12 "zylod://suppliers"
  guarded_deeplink "54-supplier-analytics-authed" 12 "zylod://supplier-analytics"
  # t268: 55-58 supplier deep-rail — four more typed surfaces this batch
  # owns, captured under the SAME fresh SELLER session as 47-54 (no extra
  # re-injection): the dashboard lens (401-only gate), the PUBLIC storefront
  # (own store via session; a no-profile session renders the route's own
  # 404 text — never invented copy), the buyer-query inbox (401/403 gate)
  # and the profile lens on the shared dashboard payload. Same 12s settle
  # + queue-drain guard as 47-54.
  guarded_deeplink "55-supplier-dashboard-authed" 12 "zylod://supplier-dashboard"
  guarded_deeplink "56-supplier-storefront-authed" 12 "zylod://supplier-storefront"
  guarded_deeplink "57-supplier-queries-authed" 12 "zylod://supplier-queries"
  guarded_deeplink "58-supplier-profile-authed" 12 "zylod://supplier-profile"
  # t271: 64-supplier-add-product — the typed product-creation form port; the SELLER session
  # injected for the 47-58 block must still be active; GET api/categories is public and fills the picker.
  guarded_deeplink "64-supplier-add-product" 12 "zylod://supplier-add-product"
  # t272: 66-supplier-center-authed — the supplier-center pageId delegates to the
  # typed dashboard screen (the web lazy-loads supplier-dashboard-page for it);
  # the SELLER session must still be active for the authed dashboard data.
  guarded_deeplink "66-supplier-center-authed" 12 "zylod://supplier-center"
  # t269: 59-61 supplier rail finale — three PUBLIC captures, NO session
  # needed (59/60 are static curated pages with no network at all; 61's two
  # endpoints — GET api/suppliers/{id} + GET api/products?supplierId= — are
  # public). Same plain guarded_deeplink as the public-ids convention
  # (43/44/53 — no re-injection before them). 61 fires the supplier-listing
  # with a REAL supplier id probed from GET api/suppliers?limit=1; an empty
  # probe SKIPS the shot non-fatally (same guard discipline as capture 06).
  # URL form: the t207-c applink query style (16-applink-wallet) —
  # https://zylod.com/?page=<pageId>&<params> — because the zylod:// custom
  # scheme branch of DeepLinkParser carries only path-segment params, never
  # query strings; the https branch maps ?page= plus every other query
  # param onto the openPage contract the listing screen parses.
  guarded_deeplink "59-supplier-guide" 12 "zylod://supplier-guide"
  guarded_deeplink "60-supplier-agreement" 12 "zylod://supplier-agreement"
  PROBE_SUPPLIER_ID=$(timeout 10 curl -s "$HOST_API_BASE/api/suppliers?limit=1" | python3 -c 'import json,sys; d=json.load(sys.stdin); print((d.get("data") or [{}])[0].get("id",""))' 2>/dev/null || true)
  echo "capture 61: PROBE_SUPPLIER_ID=${PROBE_SUPPLIER_ID:-} (self-fetched from /api/suppliers?limit=1)"
  if [ -n "$PROBE_SUPPLIER_ID" ]; then
    guarded_deeplink "61-supplier-listing" 12 "https://zylod.com/?page=supplier-listing&supplierId=$PROBE_SUPPLIER_ID"
  else
    echo "capture 61: PROBE_SUPPLIER_ID= — SKIPPED (probe returned no supplier id)"
    echo "::warning::capture 61-supplier-listing skipped: /api/suppliers probe yielded no id"
  fi
  # t270: 62-63 supplier register rails — two PUBLIC captures, NO session
  # needed (both pageIds render the SAME 4-step supplier register wizard —
  # the register-supplier-page.tsx port: company info / NID upload / trade
  # license & TIN / bank details; the form is honest stateful UI and fires
  # NO network until the user submits). Same plain guarded_deeplink as
  # 59/60 — no probe, no re-injection; 12s settle + queue-drain guard as
  # the rest of the rail.
  guarded_deeplink "62-supplier-onboarding" 12 "zylod://supplier-onboarding"
  guarded_deeplink "63-supplier-resources" 12 "zylod://supplier-resources"
  # t272: 65 + 67 — PUBLIC alias captures on the typed suppliers directory:
  # supplier-directory (the t233 renderer replaced) and the supplier- edge
  # pageId (kept for its RouteOwnership) both delegate to the same shared
  # screen; NO session needed, GET api/suppliers is public.
  guarded_deeplink "65-supplier-directory" 12 "zylod://supplier-directory"
  guarded_deeplink "67-supplier-alias" 12 "zylod://supplier-"
fi

log "Screen inventory"
ls -la screenshots/ || true

# t238: MD5 dedup audit — 9 of t237's 21 PNGs were byte-identical login
# screens and nobody noticed. List every byte-identical group in
# screenshots/duplicates.txt (artifact evidence; NEVER fatal).
log "MD5 dedup audit"
DUP_REPORT=$(md5sum screenshots/*.png 2>/dev/null | sort | awk '
  { count[$1]++; names[$1] = names[$1] " " $2 }
  END {
    groups = 0
    for (h in count) {
      if (count[h] > 1) { groups++; printf "%s x%d:%s\n", h, count[h], names[h] }
    }
    if (groups == 0) print "OK: no byte-identical captures"
  }')
echo "$DUP_REPORT"
printf '%s\n' "$DUP_REPORT" > screenshots/duplicates.txt

# Provenance diagnostics — WebProvenance logs every gate decision under
# ZylodProvenance; full logcat covers WebView console + network too.
timeout 20 adb logcat -d -s ZylodProvenance > screenshots/provenance.log 2>/dev/null || true
timeout 20 adb logcat -d > screenshots/logcat-full.txt 2>/dev/null || true
echo "--- provenance log ---"
cat screenshots/provenance.log 2>/dev/null | tail -30 || true
