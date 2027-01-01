#!/usr/bin/env python3
"""Actual Android navigation and public disposable catalog; no account or money operations."""
import importlib.util, os, pathlib, re, subprocess, time, struct, json, shlex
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
    # The application intentionally drains ordinary links only on ready Home
    # or Cart. Begin each independent route from actual Home, rather than
    # issuing links while the prior screen or onboarding is still visible.
    nodes=h.tree()
    if not any(h.rid(n)=="zylod-home" for n in nodes):
        home=next((n for n in nodes if h.rid(n)=="tab-home"),None)
        if home is not None: h.tap(home)
        else:
            for _ in range(4):
                h.adb("shell","input","keyevent",4)
                nodes=h.tree()
                if any(h.rid(n)=="zylod-home" for n in nodes):break
                home=next((n for n in nodes if h.rid(n)=="tab-home"),None)
                if home is not None:h.tap(home);break
    h.by_id("zylod-home")
    # Quote the complete URI for the Android shell; query separators remain
    # parameters, not shell command operators.
    command="am start -W -n "+shlex.quote(h.ACTIVITY)+" -a android.intent.action.VIEW -d "+shlex.quote("zylod://"+name)
    result=h.adb("shell",command).decode()
    print("Route "+name+": "+result.strip(),flush=True)
    assert "Error:" not in result
def reveal(pred,label): return h.reveal(pred,label,W,H)
def revealid(name):return reveal(lambda n:h.rid(n)==name,name)
def revealtext(name):return reveal(lambda n:name in n.get("text","") or name in n.get("content-desc",""),name)
def product(name):return revealid("discovery-product-"+name)
def comparecolumn(id):
    target="compare-column-"+id
    for _ in range(7):
        nodes=h.tree()
        found=next((n for n in nodes if h.rid(n)==target and h.bounds(n)[2]>h.bounds(n)[0]),None)
        if found:return found
        col=next((n for n in nodes if h.rid(n).startswith("compare-column-")),None)
        if col is None:
            h.adb("shell","input","swipe",W//2,round(H*.70),W//2,round(H*.39),350)
        else:
            l,t,r,b=h.bounds(col); y=(t+b)//2
            h.adb("shell","input","swipe",round(W*.88),y,round(W*.19),y,350)
    return h.by_id(target)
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
    # Never emit screen text, typed credentials, launch URLs or raw screenshots.
    packages=sorted({n.get("package","") for n in locals().get("nodes",[]) if re.fullmatch(r"[a-zA-Z0-9_.]{1,90}",n.get("package",""))})
    allowed={"design-008-welcome","welcome-guest","welcome-guest-confirm","zylod-home","server-config","login-identity","auth-primary-action","android:id/aerr_close","android:id/aerr_wait"}
    seen=sorted({h.rid(n) for n in locals().get("nodes",[])} & allowed)
    raise AssertionError("No real welcome or home; packages="+repr(packages)+"; known state IDs="+repr(seen)+"; app process present="+str(bool(subprocess.run(["adb","shell","pidof",PKG],capture_output=True,timeout=6).stdout.strip())))
def main():
    assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1"
    assert h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
    assert api("/api/products?clearance=true")["data"][0]["id"]=="qa-discovery-bundle"
    assert api("/api/products?seasonal=true")["data"][0]["id"]=="qa-discovery-seasonal"
    assert api("/api/deals?type=flash")["program"]["available"] is False
    h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk")
    h.adb("shell","am","start","-W","-n",h.ACTIVITY)
    consume_welcome()
    h.by_id("zylod-home")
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
    route("search-results?query=QA-NATIVE-EXACT-A")
    h.by_id("design-024-search")
    h.by_id("search-product-qa-discovery-sku-options")
    revealtext("৳৮০")
    h.tap(revealid("search-product-qa-discovery-sku-options"))
    revealtext("QA-NATIVE-EXACT-A")
    revealid("pdp-selected-sku")
    screenshot("024-01-exact-option")
    h.adb("shell","input","keyevent",4);h.by_id("design-024-search")
    h.tap(revealid("search-compare-qa-discovery-sku-options"))
    h.tap(revealtext("মুছুন"));h.tap(h.by_id("search-results-query"))
    h.adb("shell","input","text","QA%sDiscovery%sBundle")
    if b"mInputShown=true" in h.adb("shell","dumpsys","input_method"):h.adb("shell","input","keyevent",4)
    h.tap(revealid("search-compare-qa-discovery-bundle"))
    h.tap(h.get(lambda n:h.rid(n)=="search-open-compare" and n.get("enabled")=="true","two-item comparison"));h.by_id("design-026-compare")
    comparecolumn("qa-discovery-sku-options")
    comparecolumn("qa-discovery-bundle")
    revealtext("QA A")
    screenshot("026-exact-comparison")
    h.tap(revealid("compare-add-products"));h.by_text("তুলনায় পণ্য যোগ")
    h.tap(h.by_id("compare-picker-query"));h.adb("shell","input","text","QA%sDiscovery%sSeasonal")
    if b"mInputShown=true" in h.adb("shell","dumpsys","input_method"):h.adb("shell","input","keyevent",4)
    h.tap(revealtext("খুঁজুন"));h.tap(revealid("compare-picker-add-qa-discovery-seasonal"))
    h.tap(revealtext("ঠিক আছে"))
    comparecolumn("qa-discovery-seasonal")
    screenshot("026-01-picker")
    h.tap(revealtext("তুলনার বিস্তারিত"));h.by_id("design-026-compare")
    screenshot("026-02-details")
    route("search-results?query=QA-NOT-ACTUAL-CATALOG-RESULT")
    h.by_id("design-024-search");revealtext("এই অনুসন্ধানে পণ্য পাওয়া যায়নি")
    screenshot("024-03-no-results")
    route("search-results-supplier?query=QA%20Discovery%20Supplier")
    h.by_id("discovery-suppliers");h.tap(revealid("discovery-supplier-qa-discovery-supplier"))
    h.by_text("Supplier Products");h.by_text("QA Discovery Supplier")
    screenshot("024-02-supplier")
    record("PASS real search exact-SKU price and PDP option; product selection across searches, current comparison variant/pack and picker/details, no-result and actual supplier search.")

    route("product-qa?productId=qa-discovery-bundle")
    h.by_text("QA exact bundle question")
    revealtext("QA recorded bundle answer")
    screenshot("028-questions")
    h.tap(revealtext("প্রশ্নের বিস্তারিত"));h.by_text("QA exact bundle question")
    screenshot("028-02-detail")
    h.adb("shell","input","keyevent",4)
    route("product-specifications?productId=qa-discovery-bundle")
    revealtext("QA recorded cotton")
    screenshot("031-specifications")
    h.tap(revealtext("সনদ ও সামঞ্জস্য"));revealtext("QA recorded certificate");revealtext("মেয়াদ শেষ")
    screenshot("031-02-recorded-expiry")
    route("size-guide?productId=qa-discovery-new-5")
    revealtext("QA M");revealtext("নির্দিষ্ট মাপের চার্ট")
    screenshot("032-size-guide")
    h.tap(revealtext("মাপ নির্বাচন"));h.tap(revealtext("QA M"))
    h.tap(revealtext("নির্বাচন করুন"));revealtext("QA-SIZE-M")
    screenshot("032-02-selected-size")
    route("bulk-pricing?productId=qa-discovery-bundle")
    revealtext("৳৭৪.৫০");screenshot("033-exact-tier")
    h.tap(revealtext("পরিমাণ দিয়ে মূল্য পর্যালোচনা"));h.tap(revealtext("সার্ভার মূল্য যাচাই করুন"))
    revealtext("৳১৪৯.০০");screenshot("033-02-exact-merchandise")
    route("wholesale-catalog");revealtext("সকল পণ্য");h.tap(revealtext("প্রস্তুতকারক"))
    h.by_id("discovery-suppliers");h.tap(revealid("discovery-supplier-qa-discovery-supplier"))
    revealtext("QA Discovery Supplier");screenshot("034-01-catalog-supplier")
    route("price-list?productId=qa-discovery-bundle");revealtext("৳৭৪.৫০");screenshot("034-02-price-list")
    route("supplier-products?supplierId=qa-discovery-supplier")
    revealtext("QA Discovery Supplier");h.tap(revealtext("সকল ক্যাটাগরি"))
    revealtext("Packaging fixture");screenshot("035-01-actual-category")
    h.adb("shell","input","keyevent",4)
    h.tap(revealtext("সরবরাহকারীর তথ্য"));revealtext("QA Discovery Supplier");screenshot("035-02-profile")
    route("similar-products?productId=qa-discovery-bundle")
    revealtext("QA Discovery Bundle");revealtext("একই একক, প্যাক ও মুদ্রা")
    screenshot("036-similar-category")
    h.tap(revealtext("একই একক, প্যাক ও মুদ্রা"));revealtext("এই নির্বাচনে অনুরূপ পণ্য নেই")
    screenshot("036-01-same-basis-empty")
    record("PASS product Q&A with actual record, specification + expired recorded certificate, exact size selection, current quantity quote, catalog supplier and scoped facets, same-category alternatives with true same-basis empty.")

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
        try:
            # Only the fixture app’s routing messages, no raw global log.
            log=h.adb("logcat","-d","-s","ZylodDeepLink:I","*:S").decode(errors="replace")
            (OUT/(V+"-route.log")).write_text("\n".join(line for line in log.splitlines() if "link HELD" in line or "drained pageId" in line or "navigate WEB" in line))
        except Exception:pass
        raise
