#!/usr/bin/env python3
"""Actual Android navigation and public disposable catalog; no account or money operations."""
import importlib.util, os, pathlib, re, subprocess, time, struct, json
from urllib.request import urlopen
spec=importlib.util.spec_from_file_location("native_helpers", pathlib.Path(__file__).with_name("design-auth-native.py"))
h=importlib.util.module_from_spec(spec);spec.loader.exec_module(h)
OUT=pathlib.Path("discovery-evidence")
PKG=h.PKG
V=os.environ["ZYLOD_QA_VIEWPORT"]
W,H,D=(1080,1920,480) if V=="compact" else (1080,2400,420)
def record(s):
    with (OUT/("verified-"+V+".txt")).open("a") as fp: fp.write(s+"\n")
    print(s,flush=True)
def screenshot(name):
    data=h.adb("exec-out","screencap","-p")
    assert data[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",data[16:24])==(W,H), "wrong physical viewport"
    (OUT/(V+"-"+name+".png")).write_bytes(data)
def route(name):
    result=h.adb("shell","am","start","-W","-n",h.ACTIVITY,"-a","android.intent.action.VIEW","-d","zylod://"+name).decode()
    assert "Error:" not in result
def reveal(pred,label): return h.reveal(pred,label,W,H)
def revealid(name):return reveal(lambda n:h.rid(n)==name,name)
def revealtext(name):return reveal(lambda n:name in n.get("text","") or name in n.get("content-desc",""),name)
def product(name):return revealid("discovery-product-"+name)
def no_offer_purchase():
    assert not any(h.rid(n) in {"pdp-buy-now","pdp-add-to-cart"} for n in h.tree())
def assert_visible_current(name):
    n=product(name);assert n.get("enabled")=="true", "current catalog should be actionable"
    return n
def api(path):
    with urlopen("http://127.0.0.1:3000"+path,timeout=15) as f:return json.load(f)
def consume_welcome():
    deadline=time.monotonic()+100
    while time.monotonic()<deadline:
        try: nodes=h.tree()
        except Exception: time.sleep(1);continue
        tags={h.rid(n) for n in nodes if n.get("package")==PKG}
        if "design-008-welcome" in tags:
            h.tap(revealid("welcome-guest"))
            h.tap(revealid("welcome-guest-confirm"))
            return
        if "zylod-home" in tags or "discovery-explore" in tags:return
        time.sleep(1)
    raise AssertionError("No real welcome or home")
def main():
    assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1"
    assert h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
    assert api("/api/products?clearance=true")["data"][0]["id"]=="qa-discovery-bundle"
    assert api("/api/products?seasonal=true")["data"][0]["id"]=="qa-discovery-seasonal"
    assert api("/api/deals?type=flash")["program"]["available"] is False
    h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk")
    h.adb("shell","am","start","-W","-n",h.ACTIVITY)
    consume_welcome()
    route("explore")
    h.by_id("discovery-explore")
    revealtext("নতুন সরবরাহকারী")
    h.tap(revealid("discovery-supplier-qa-discovery-supplier"))
    h.by_text("Supplier Products"); h.by_text("QA Discovery Supplier")
    screenshot("012-01-supplier")
    h.adb("shell","input","keyevent",4)
    h.by_id("discovery-explore")
    screenshot("012-explore")
    route("trending-products"); h.by_id("discovery-trending")
    h.tap(assert_visible_current("qa-discovery-bundle"))
    h.by_text("QA Discovery Bundle"); h.by_id("pdp-add-to-cart")
    screenshot("013-exact-product")
    h.adb("shell","input","keyevent",4); h.by_id("discovery-trending")
    h.tap(revealtext("জনপ্রিয়তার সময়সীমা"));h.by_text("উপলব্ধ নয়")
    screenshot("013-01-period-honest")
    h.adb("shell","input","keyevent",4)
    h.tap(h.by_id("discovery-filter"));h.by_text("উদ্দেশ্য অনুযায়ী পণ্য")
    h.tap(revealtext("বান্ডিল (১২ পিস) · BDT"))
    h.tap(revealid("discovery-filter-max-price"));h.adb("shell","input","text","75")
    if b"mInputShown=true" in h.adb("shell","dumpsys","input_method"):h.adb("shell","input","keyevent",4)
    h.tap(revealtext("নির্বাচন করুন"));assert_visible_current("qa-discovery-bundle")
    revealtext("৳৭৪.৫০")
    screenshot("013-02-exact-basis-filter")
    route("flash-deals");h.by_id("scheduled-flash");h.by_text("বর্তমানে বন্ধ");no_offer_purchase()
    screenshot("014-paused")
    h.tap(revealtext("ফ্ল্যাশ অফারের বিস্তারিত"));h.by_id("scheduled-flash_detail");h.by_text("বর্তমানে বন্ধ")
    screenshot("014-01-details")
    route("daily-deals");h.by_id("scheduled-daily");h.by_text("আজকের অফার");h.by_text("বর্তমানে বন্ধ");no_offer_purchase()
    screenshot("015-paused")
    h.tap(revealtext("আগামী অফার"));h.by_text("যাচাই করা আগামী অফারের সময় প্রকাশিত হয়নি")
    screenshot("015-02-upcoming")
    h.adb("shell","input","keyevent",4)
    route("new-arrivals");h.by_id("discovery-new")
    assert_visible_current("qa-discovery-new-21")
    for _ in range(16):
        nodes=h.tree()
        next_node=next((n for n in nodes if h.rid(n)=="discovery-more"),None)
        if next_node:
            h.tap(next_node);break
        h.adb("shell","input","swipe",W//2,round(H*.76),W//2,round(H*.34),400)
    else:raise AssertionError("Next catalog page not accessible")
    # Backend createdAt order places bundle in the final page.
    assert_visible_current("qa-discovery-bundle")
    screenshot("016-02-more")
    route("clearance-sale");h.by_id("discovery-clearance")
    assert_visible_current("qa-discovery-bundle")
    revealtext("৳৭৪.৫০")
    revealtext("প্রতি বান্ডিলে ১২ পিস")
    h.tap(revealtext("স্টকের বিস্তারিত"));h.by_text("অবশিষ্ট স্টকের বিস্তারিত")
    screenshot("017-01-stock")
    h.adb("shell","input","keyevent",4)
    assert not any(h.rid(n)=="discovery-product-qa-discovery-unapproved" for n in h.tree())
    route("seasonal-sale");h.by_id("discovery-seasonal");assert_visible_current("qa-discovery-seasonal")
    assert not any(h.rid(n)=="discovery-product-qa-discovery-bundle" for n in h.tree())
    screenshot("018-seasonal")
    route("brand-showcase");h.by_id("discovery-brand")
    h.tap(revealtext("QA Discovery Brand"));assert_visible_current("qa-discovery-seasonal")
    screenshot("019-01-brand-products")
    h.adb("shell","input","keyevent",4);revealtext("QA Discovery Brand")
    screenshot("019-brand-return")
    record("PASS actual native 012–019 entry, exact clicked product and supplier, paused flash/daily, real newest pagination, clearance/seasonal flags, exact bundle price, branded result and Back.")
if __name__=="__main__":
    OUT.mkdir(exist_ok=True)
    try:main()
    except Exception:
        try:screenshot("failure")
        except Exception:pass
        try:
            h.tree()
            (OUT/(V+"-failure.xml")).write_bytes(h.adb("exec-out","cat","/sdcard/zylod-design-ui.xml"))
        except Exception:pass
        raise
