"""Reference 008 onboarding gate on the actual disposable Android app.

No backend identity changes, credential entry or permission requests. The two
supplemental views must be reachable; business preference is device-only and
is written only after the real explicit confirmation.
"""
import re
import xml.etree.ElementTree as ET


def first_run_welcome(*, ui, tag, wait, tap, swipe, screenshot, record, adb, home_marker, viewport, pkg):
    def by_tag(name, seconds=120):
        return wait(lambda n: tag(n)==name, name, seconds)

    def bounds(n):
        return tuple(map(int,re.findall(r"\d+",n.get("bounds",""))))

    def scroll_target(name):
        # Only the actual welcome scroll region. A node clipped behind the
        # fixed footer is not an accessible, tappable control.
        for direction in ("down","up"):
            for _ in range(7):
                nodes=ui()
                region=next((n for n in nodes if tag(n)=="welcome-scroll"),None)
                assert region is not None,"Native welcome scrolling region missing"
                area=bounds(region)
                target=next((n for n in nodes if tag(n)==name),None)
                if target is not None:
                    x1,y1,x2,y2=bounds(target)
                    if area[0]<=x1<x2<=area[2] and area[1]+10<=y1<y2<=area[3]-10:
                        return target
                if region.get("scrollable")!="true":
                    raise AssertionError("Welcome control is not visible in its non-scrolling viewport: "+name)
                swipe(direction,area)
        raise AssertionError("Welcome control not fully accessible: "+name)

    density=int(re.findall(r"(?:Physical|Override) density: (\d+)",
                           adb("shell","wm","density").decode())[-1])
    def clickable(n):
        assert n.get("enabled")=="true" and n.get("clickable")=="true", "Welcome action disabled or not clickable: "+tag(n)
        x1,y1,x2,y2=bounds(n)
        assert min(x2-x1,y2-y1)>=48*density/160-2, "Welcome action below 48dp target: "+tag(n)
        return n

    def prefs():
        # Inspect only the non-sensitive local onboarding-specific settings
        # in this disposable debug package, never account/session preferences.
        raw=adb("shell","run-as",pkg,"cat","shared_prefs/zylod_onboarding.xml")
        return ET.fromstring(raw)

    def open_preferences():
        tap(clickable(by_tag("welcome-more")))
        tap(clickable(by_tag("welcome-menu-preferences")))
        by_tag("design-008-02-preferences")

    initial=wait(lambda n:home_marker(n) or tag(n)=="design-008-welcome",
                 "actual native Home or reference 008 welcome",240)
    if home_marker(initial):return

    wait(lambda n:n.get("text")=="স্বাগতম","Bangla welcome default")
    screenshot("00a-onboarding-"+viewport+"-welcome")
    if viewport=="compact":
        # The compact disposable device exercises real Android font scaling.
        # Confirm measured headline reflow, not just a settings echo. Restore
        # the previous setting before running unrelated commercial tests.
        old_scale=adb("shell","settings","get","system","font_scale").decode().strip()
        def heading_height(n):
            y1,y2=bounds(n)[1::2]
            return y2-y1
        normal_height=heading_height(by_tag("welcome-heading"))
        try:
            adb("shell","settings","put","system","font_scale","2.0")
            wait(lambda n:tag(n)=="welcome-heading" and heading_height(n)>normal_height+4,
                 "actual welcome headline reflow at system font scale 2",90)
            screenshot("00a-scale2-compact-welcome")
            clickable(by_tag("welcome-primary"))
            clickable(scroll_target("welcome-sign-in"))
            clickable(scroll_target("welcome-guest"))
            screenshot("00a-scale2-compact-account-actions")
            record("PASS real compact welcome at Android font scale 2: headline grew and all account/guest actions remained accessible")
        finally:
            if old_scale=="null":
                adb("shell","settings","delete","system","font_scale")
            else:
                adb("shell","settings","put","system","font_scale",old_scale)
        scroll_target("welcome-heading")
        wait(lambda n:tag(n)=="welcome-heading" and heading_height(n)<=normal_height+4,
             "welcome normal font scale restored",90)
    for name in ("welcome-find-products","welcome-quantity","welcome-track-orders"):
        scroll_target(name)
    # Existing buyer creation and sign-in remain real interactive controls.
    clickable(by_tag("welcome-primary"))
    clickable(scroll_target("welcome-sign-in"))
    screenshot("00a2-onboarding-"+viewport+"-account-actions")

    open_preferences()
    wait(lambda n:n.get("text")=="বাংলা","current default Bangla language")
    confirm=lambda:by_tag("welcome-preferences-confirm")
    assert confirm().get("enabled")=="false","No business choice should be assumed on a fresh device"
    tap(clickable(scroll_target("welcome-business-retail")))
    assert confirm().get("enabled")=="true"
    tap(clickable(by_tag("welcome-back")))
    by_tag("design-008-welcome")
    open_preferences()
    assert confirm().get("enabled")=="false","Cancelling an unconfirmed preference must keep no selection"
    tap(clickable(scroll_target("welcome-business-wholesale")))
    screenshot("00b-onboarding-"+viewport+"-preferences")
    tap(clickable(confirm()))
    by_tag("design-008-welcome")
    assert prefs().find("./string[@name='confirmed_business_hint']").text=="wholesale"
    open_preferences()
    assert confirm().get("enabled")=="true","Confirmed preference should remain on reopening"
    tap(clickable(scroll_target("welcome-business-retail")))
    tap(clickable(by_tag("welcome-back")))
    by_tag("design-008-welcome")
    assert prefs().find("./string[@name='confirmed_business_hint']").text=="wholesale","Cancel modified confirmed preference"

    tap(clickable(scroll_target("welcome-guest")))
    by_tag("design-008-01-guest-review")
    scroll_target("welcome-guest-available")
    clickable(scroll_target("welcome-guest-login"))
    screenshot("00c-onboarding-"+viewport+"-guest-review")
    tap(clickable(by_tag("welcome-guest-confirm")))
    wait(home_marker,"actual catalog after guest review",240)
    seen=prefs().find("./boolean[@name='zylod-onboarding-seen']")
    assert seen is not None and seen.get("value")=="true"
    record("PASS actual Bangla reference 008 plus 008-01 guest review and 008-02 confirmed/cancelled preference, account actions and guest catalog on "+viewport+" viewport")
