#!/usr/bin/env python3
"""Real debug APK + isolated disposable marketplace. Unpaid synthetic checkout only; no live payment or release."""
import json, os, pathlib, re, shlex, struct, subprocess, sys, time
import urllib.parse
from decimal import Decimal
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from urllib.parse import quote
import xml.etree.ElementTree as ET
from home_anr_evidence import capture_app_anr

PKG="com.zylod.wholesale.debug"
ACTIVITY=PKG+"/com.zylod.wholesale.NativeMainActivity"
VIEW_W,VIEW_H=1080,1920
LAST_UI=b""
LAUNCHER_ANR_COUNT=0
PIXEL_LAUNCHER="com.google.android.apps.nexuslauncher"
VIEWPORT=os.environ.get("ZYLOD_QA_VIEWPORT","compact")
assert VIEWPORT in {"compact","tall"}
BASE="http://127.0.0.1:3000"
OUT=pathlib.Path("home-evidence")
OUT.mkdir(exist_ok=True)
notes=(OUT/"verified.txt").read_text().splitlines() if (OUT/"verified.txt").exists() else []
def record(s):
    notes.append(s); (OUT/"verified.txt").write_text("\n".join(notes)+"\n")
    print(s, flush=True)
def adb(*args,timeout=35):
    return subprocess.check_output(["adb",*args],timeout=timeout,stderr=subprocess.DEVNULL)
def api(path,token=None,body=None):
    headers={"Content-Type":"application/json"}
    if token: headers["Authorization"]="Bearer "+token
    req=Request(BASE+path,headers=headers,data=json.dumps(body).encode() if body is not None else None)
    with urlopen(req,timeout=20) as r: return json.load(r)
def visible(n):
    bounds=list(map(int,re.findall(r"\d+",n.get("bounds",""))))
    return len(bounds)==4 and bounds[2]>bounds[0] and bounds[3]>bounds[1]
def ui():
    global LAST_UI,LAUNCHER_ANR_COUNT
    for _ in range(3):
        try:
            adb("shell","rm","-f","/sdcard/zylod-home.xml")
            adb("shell","uiautomator","dump","/sdcard/zylod-home.xml")
            LAST_UI=adb("shell","cat","/sdcard/zylod-home.xml")
            nodes=[n for n in ET.fromstring(LAST_UI).iter("node") if visible(n)]
        except (subprocess.SubprocessError,ET.ParseError): return []
        # The f03bee9 run proved BOTH emulators displayed a system ANR from
        # Pixel Launcher over the responsive Zylod onboarding. Recover only
        # that exact, unrelated launcher dialog on this disposable device.
        # Never dismiss or mark a Zylod/system crash as a passed app test.
        title=next((n.get("text") for n in nodes if n.get("package")=="android" and
                    n.get("resource-id")=="android:id/alertTitle" and
                    "isn't responding" in n.get("text","")),None)
        if title is None: return nodes
        if title!="Pixel Launcher isn't responding":
            if title=="Zylod isn't responding" and os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1":
                # Save evidence before another XML dump or screenshot may
                # outlast the system dialog. Failure remains unconditional.
                path=OUT/("failure-app-anr-"+VIEWPORT+".json")
                if not path.exists():
                    try: path.write_text(json.dumps(capture_app_anr(adb),indent=2)+"\n")
                    except Exception: pass
            raise AssertionError("Unexpected Android ANR: "+title)
        close=next((n for n in nodes if n.get("resource-id")=="android:id/aerr_close" and
                    n.get("package")=="android" and n.get("clickable")=="true"),None)
        assert close is not None, "Pixel Launcher ANR missing its system close action"
        LAUNCHER_ANR_COUNT+=1
        assert LAUNCHER_ANR_COUNT<=3, "Disposable emulator launcher repeatedly fails"
        screenshot(f"harness-{VIEWPORT}-launcher-anr-{LAUNCHER_ANR_COUNT}")
        tap(close)
        adb("shell","am","force-stop",PIXEL_LAUNCHER)
        time.sleep(3)
        record("RECOVERED verified unrelated Pixel Launcher ANR; Zylod UI still requires real tests")
    raise AssertionError("Unable to restore the native app after Pixel Launcher ANR")
def tag(n): return n.get("resource-id","").split(":id/")[-1]
def label(n): return n.get("text","")+" "+n.get("content-desc","")
def home_marker(n): return tag(n) in {"zylod-home","home-search-input"} or n.get("text")=="Deliver to"
def wait(pred, name, seconds=120):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        for n in ui():
            if pred(n): return n
        time.sleep(2)
    raise AssertionError("UI missing: "+name)
def tap(n):
    bounds=list(map(int,re.findall(r"\d+",n.get("bounds",""))))
    assert len(bounds)==4 and bounds[2]>bounds[0] and bounds[3]>bounds[1]
    adb("shell","input","tap",str((bounds[0]+bounds[2])//2),str((bounds[1]+bounds[3])//2))
def by_tag(name,seconds=120): return wait(lambda n:tag(n)==name,name,seconds)
def has_text(s,seconds=120):return wait(lambda n:s in label(n),s,seconds)
def screenshot(name):
    p=OUT/(name+".png")
    data=adb("exec-out","screencap","-p")
    assert data[:8]==b"\x89PNG\r\n\x1a\n"
    p.write_bytes(data)
    w,h=struct.unpack(">II",data[16:24])
    record(f"Screenshot {name}: actual {w}x{h} PNG")
    return w,h
def open_app():
    launch=adb("shell","am","start","-W","-n",ACTIVITY,timeout=90).decode(errors="replace")
    assert "Error:" not in launch and "Exception" not in launch, "Native launch failed: "+launch
    foreground=adb("shell","dumpsys","activity","activities").decode(errors="replace")
    # On a fresh AVD the background launcher can still be rebuilding after
    # first boot. Stop this known disposable emulator process only after
    # the real native activity is resumed; never stop the app under test.
    if any(PKG in line for line in foreground.splitlines() if
           "mResumedActivity" in line or "topResumedActivity" in line):
        adb("shell","am","force-stop",PIXEL_LAUNCHER)
def home():
    wait(home_marker,"native Home search or delivery header",240)
    has_text("জনপ্রিয় পণ্য")
def swipe(direction, area=None):
    # Real physical region. Cart has a fixed checkout summary below its
    # scrollable list; swiping from 76% of the entire tall phone landed in
    # that summary on 6345 despite a real correctly selected cart below.
    left,top,right,bottom=area if area is not None else (0,0,VIEW_W,VIEW_H)
    x=str((left+right)//2)
    height=bottom-top
    high,low=str(top+int(height*.76)),str(top+int(height*.31))
    start,end=(high,low) if direction=="down" else (low,high)
    adb("shell","input","swipe",x,start,x,end,"420"); time.sleep(1.2)
def first_run_home():
    from welcome_native_flow import first_run_welcome
    first_run_welcome(ui=ui, tag=tag, wait=wait, tap=tap, swipe=swipe, screenshot=screenshot,
                      record=record, adb=adb, home_marker=home_marker, viewport=VIEWPORT, pkg=PKG)
def local_endpoint():
    raw=adb("shell","run-as",PKG,"cat","shared_prefs/zylod_config.xml")
    value=ET.fromstring(raw).find("./string[@name='native_base_url']")
    assert value is not None and value.text.rstrip("/")=="http://10.0.2.2:3000", "Debug APK is not bound to disposable runner; no mutations permitted"
def screen(w,h,d):
    global VIEW_W,VIEW_H
    def metrics():
        sizes=adb("shell","wm","size").decode(errors="replace").strip()
        densities=adb("shell","wm","density").decode(errors="replace").strip()
        return sizes,densities,re.findall(r"(\d+)x(\d+)",sizes),re.findall(r"(?:Physical|Override) density: (\d+)",densities)
    sizes,densities,actual,scales=metrics()
    # Avoid forcing a live configuration change on the newly booted
    # launcher when its preconfigured framebuffer/density is already right.
    if not actual or tuple(map(int,actual[-1]))!=(w,h):
        adb("shell","wm","size",f"{w}x{h}")
    if not scales or int(scales[-1])!=d:
        adb("shell","wm","density",str(d))
    time.sleep(8)
    sizes,densities,actual,scales=metrics()
    assert actual and scales, "Emulator viewport unavailable"
    VIEW_W,VIEW_H=map(int,actual[-1])
    density=int(scales[-1])
    assert (VIEW_W,VIEW_H,density)==(w,h,d), "Emulator did not accept requested logical viewport: "+sizes+" "+densities
    record(f"Android logical viewport {VIEW_W}x{VIEW_H}, {density} dpi ({VIEW_W*160/density:.0f}x{VIEW_H*160/density:.0f} dp); "+sizes.replace("\n","; "))
def return_home():
    tap(by_tag("tab-home"))
    home()
def visible_product_tag(prefix):
    return wait(lambda n:tag(n).startswith(prefix),prefix)
def wait_server(pred,name,seconds=45):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        if pred(): return
        time.sleep(2)
    raise AssertionError(name)

def scroll_to_tag(name, attempts=7):
    for direction in ("down","up"):
        for _ in range(attempts):
            nodes=ui()
            n=next((n for n in nodes if tag(n)==name),None)
            if n is not None: return n
            areas=[]
            for node in nodes:
                if node.get("scrollable")!="true": continue
                bounds=tuple(map(int,re.findall(r"\d+",node.get("bounds",""))))
                if len(bounds)!=4: continue
                left,top,right,bottom=bounds
                if right-left>=VIEW_W*.25 and bottom-top>=VIEW_H*.15:
                    areas.append(bounds)
            # Ignore horizontal thumbnail/category rails in favor of the
            # largest visible vertical list, as exposed by Android itself.
            area=max(areas,key=lambda r:(r[3]-r[1])*(r[2]-r[0]),default=None)
            swipe(direction,area)
    raise AssertionError("UI scrollable tag not found: "+name)
def hide_keyboard():
    info=adb("shell","dumpsys","input_method").decode(errors="ignore")
    if "mInputShown=true" in info or "mIsInputViewShown=true" in info:
        adb("shell","input","keyevent","4"); time.sleep(.5)
def enter_exact(node, value):
    tap(node); adb("shell","input","keyevent","123")
    adb("shell","input","keyevent",*["67"]*18)
    adb("shell","input","text",value); time.sleep(.5)
    hide_keyboard()
def cart_lines(token):
    data=api("/api/cart",token).get("data",{})
    return [item for group in data.get("suppliers",[]) for item in group.get("items",[])]
def fixture_product(name):
    rows=api("/api/products?search="+quote(name)+"&limit=30").get("data",[])
    found=next((p for p in rows if p.get("name")==name),None)
    assert found,"Actual seeded listing missing: "+name
    return found
def first_fold_purchase_terms():
    # Both actual text nodes must be physically inside the initial Home fold,
    # not a clipped label or an offscreen grouped card.
    nodes=ui()
    def bounds(n): return list(map(int,re.findall(r"\d+",n.get("bounds",""))))
    tab=next((n for n in nodes if tag(n)=="tab-home"),None)
    ceiling=bounds(tab)[1] if tab is not None else VIEW_H
    for price in nodes:
        if not tag(price).startswith("home-price-"): continue
        pid=tag(price).removeprefix("home-price-")
        minimum=next((n for n in nodes if tag(n)=="home-moq-"+pid),None)
        if minimum is None: continue
        pb,mb=bounds(price),bounds(minimum)
        if pb[3]-pb[1]>=28 and mb[3]-mb[1]>=24 and max(pb[3],mb[3])<=ceiling and "ন্যূনতম " in label(minimum):
            return pid
    raise AssertionError("Initial Home fold does not expose a complete actual price and MOQ")

def assert_reference_hit_target(node):
    x1,y1,x2,y2=map(int,re.findall(r"\d+",node.get("bounds","")))
    # Real physical density is asserted by screen(); allow only the two-pixel
    # integer rounding margin, not a visibly shrunk control's own bounds.
    minimum=round(48*(480 if VIEWPORT=="compact" else 420)/160)-2
    assert x2-x1>=minimum and y2-y1>=minimum, "Reference hit target below 48dp: "+tag(node)

def assert_reference_home_targets(pid):
    for name in ("home-search-action","home-delivery-address","home-wholesale-menu","home-scan-action","home-wish-"+pid,"home-buy-"+pid):
        assert_reference_hit_target(by_tag(name,20))
    record("PASS reference Home's actual header, scan, wishlist and buying controls retain 48dp hit targets")

def open_home_category_directory():
    # At 320–360dp or large fonts 7 real >=48dp tiles cannot all fit. Swipe the
    # real horizontal list; do not shrink the font or tap a clipped sliver.
    for _ in range(8):
        rail=by_tag("home-category-rail")
        l,t,r,b=map(int,re.findall(r"\d+",rail.get("bounds","")))
        item=next((n for n in ui() if tag(n)=="home-category-more"),None)
        if item is not None:
            a,_,c,_=map(int,re.findall(r"\d+",item.get("bounds","")))
            if c-a>=round(48*(480 if VIEWPORT=="compact" else 420)/160)-2:
                tap(item);tap(scroll_to_tag("home-category-directory"));return
        adb("shell","input","swipe",str(r-8),str((t+b)//2),str(l+8),str((t+b)//2),"300")
    raise AssertionError("Home category directory control never fully visible")

def category_catalog_for(product, expected_moq, expected_price=None):
    category=product.get("category") or {}
    cid,slug=category.get("id"),category.get("slug")
    assert cid and slug, "Fixture lacks actual category identity"
    # The seven-tile reference rail shows a selected set of real categories.
    # A fixture outside that set must be reached through actual More/Directory,
    # not a made-up category tile, an artificial route, or a fixture override.
    direct=next((n for n in ui() if tag(n)=="home-category-"+cid),None)
    if direct is not None:
        tap(direct)
    else:
        open_home_category_directory()
        has_text("Categories")
        tap(scroll_to_tag("native-category-"+cid,attempts=12))
    by_tag("native-browse-catalog")
    expected=api("/api/products?category="+quote(slug)+"&sortBy=soldCount&sortOrder=desc&limit=100")["data"]
    allowed={x["id"] for x in expected}
    assert product["id"] in allowed, "Fixture not present in its actual category"
    first=visible_product_tag("catalog-product-")
    assert tag(first).removeprefix("catalog-product-") in allowed, "Unrelated prior-category product shown"
    minimum=scroll_to_tag("catalog-moq-"+product["id"],attempts=12)
    assert expected_moq in label(minimum), "Category renderer collapsed exact purchase MOQ"
    if expected_price:
        price=scroll_to_tag("catalog-price-"+product["id"],attempts=12)
        assert expected_price in label(price), "Category card price is not per actual purchase unit/tier"
    shown={tag(n).removeprefix("catalog-product-") for n in ui() if tag(n).startswith("catalog-product-")}
    assert shown and shown.issubset(allowed), "Different category's cached catalog leaked into current route"
    screenshot("03-category-"+slug+"-exact-terms")
    return_home()

def verify_complete_category_directory():
    # Disposable fixture only: add a fifth actual child and a grandchild
    # through the real admin API so the former children.take(4) regression
    # cannot be masked by the ordinary flat marketplace seed. Never alter a
    # live catalog or invent counts in the native app.
    assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1"
    local_endpoint()
    login=api("/api/auth/login",body={"email":"market@zylod.bd","password":os.environ["ZYLOD_DEMO_PASSWORD"]})
    assert login.get("success") and login.get("token"), "Disposable category fixture admin login failed"
    admin=login["token"]
    if os.environ.get("GITHUB_ACTIONS")=="true": print("::add-mask::"+admin,flush=True)
    root=api("/api/categories")["data"][0]
    children=[]
    for i in range(1,6):
        created=api("/api/admin/categories",admin,{"name":f"Native QA Directory Child {i}","slug":f"native-qa-directory-child-{i}","parentId":root["id"],"isActive":True,"sortOrder":100+i})
        assert created.get("success"), "Disposable category child fixture rejected"
        children.append(created["data"])
    created=api("/api/admin/categories",admin,{"name":"Native QA Directory Grandchild","slug":"native-qa-directory-grandchild","parentId":children[-1]["id"],"isActive":True,"sortOrder":1})
    assert created.get("success"), "Disposable category grandchild fixture rejected"
    grand=created["data"]
    subtree=next(x for x in api("/api/categories")["data"] if x["id"]==root["id"])
    fifth=next(x for x in subtree["children"] if x["id"]==children[-1]["id"])
    assert any(x["id"]==grand["id"] for x in fifth["children"]), "Public category tree missing test grandchild"
    return_home()
    open_home_category_directory()
    by_tag("native-category-directory")
    scroll_to_tag("native-category-"+children[-1]["id"],attempts=12)
    has_text("Native QA Directory Child 5")
    row=scroll_to_tag("native-category-"+grand["id"],attempts=12)
    has_text("Native QA Directory Grandchild")
    screenshot("19-complete-native-category-directory")
    tap(row)
    by_tag("native-browse-catalog")
    by_tag("catalog-empty")
    assert not any(tag(n).startswith("catalog-product-") for n in ui()), "Empty grandchild category leaked unrelated items"
    assert api("/api/products?category="+quote(grand["slug"]))["data"]==[]
    screenshot("20-empty-real-grandchild-catalog")
    return_home()
    record("PASS Home More exposes actual fifth child and grandchild; exact grandchild browse returns its genuine empty catalog")

def verify_native_selected_checkout(token, fractional, bundle, address_id):
    # Explicit isolated loopback fixture only. No real order, wallet debit or
    # external payment can occur. Establish a real admin rate-book boundary.
    assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1"
    local_endpoint()
    login=api("/api/auth/login",body={"email":"market@zylod.bd","password":os.environ["ZYLOD_DEMO_PASSWORD"]})
    assert login.get("success") and login.get("token"), "Disposable shipping fixture admin login failed"
    admin=login["token"]
    if os.environ.get("GITHUB_ACTIONS")=="true": print("::add-mask::"+admin,flush=True)
    zone=api("/api/admin/shipping/zones",admin,{"name":"Native QA measured freight zone","districts":["Dhaka"]})
    assert zone.get("success"), "Disposable measured freight zone rejected"
    method=api("/api/admin/shipping/methods",admin,{"name":"Native QA measured courier","estimatedDays":"2 days (isolated fixture)","isActive":True})
    assert method.get("success"), "Disposable measured courier rejected"
    zid,mid=zone["data"]["id"],method["data"]["id"]
    for lo,hi,fee in ((0,.036,12),(.036,.037,21.25)):
        rate=api("/api/admin/shipping/rates",admin,{"zoneId":zid,"methodId":mid,"weightMin":lo,"weightMax":hi,"price":fee,"freeAbove":100})
        assert rate.get("success"), "Disposable exact rate band rejected"
    measured_rate_id=rate["data"]["id"]
    quote_expected=api("/api/shipping/quote?district=Dhaka&weightKg=0.03666&subtotal=31.2")
    assert any(x["methodId"]==mid and x["price"]==21.25 for x in quote_expected["data"])
    # The same measured leg would wrongly become free if the whole selected
    # cart subtotal (231.20) were used instead of its actual supplier goods.
    wrong=api("/api/shipping/quote?district=Dhaka&weightKg=0.03666&subtotal=231.2")
    assert any(x["methodId"]==mid and x["price"]==0 for x in wrong["data"])
    # Real Home → district → read-only 083. The same rate book intentionally
    # has a narrow band, so a stale row surviving a changed input would be visible.
    return_home();tap(scroll_to_tag("home-delivery-address"))
    tap(scroll_to_tag("home-area-estimate"));has_text("Dhaka")
    enter_exact(scroll_to_tag("freight-weight"),"0.03666")
    enter_exact(scroll_to_tag("freight-subtotal"),"31.20");tap(scroll_to_tag("freight-quote"))
    # Scroll down to actual quoted rows before looking for their labels.
    scroll_to_tag("freight-results")
    has_text("Native QA measured courier");has_text("৳২১.২৫")
    screenshot("06c-real-083-district-weight-subtotal")
    enter_exact(scroll_to_tag("freight-weight"),"5")
    assert all("৳২১.২৫" not in label(n) for n in ui()),"Earlier quote survived an input edit"
    enter_exact(scroll_to_tag("freight-district"),"NoCoveredDistrict")
    tap(scroll_to_tag("freight-quote"));scroll_to_tag("freight-status")
    has_text("চালু ভাড়া পাওয়া যায়নি")
    assert not api("/api/shipping/quote?district=NoCoveredDistrict&weightKg=5&subtotal=31.2")["data"]
    return_home()
    record("PASS 011 saved district → 083 exact quote; editing inputs invalidates it and uncovered district yields no rates")
    before=cart_lines(token)
    chosen=[x for x in before if x.get("productId") in {fractional["id"],bundle["id"]}]
    assert len(chosen)==2 and len(before)>2, "Need two genuine selected rows and a real unselected row"
    f=next(x for x in chosen if x["productId"]==fractional["id"])
    b=next(x for x in chosen if x["productId"]==bundle["id"])
    assert f["quantity"]==0.26 and f["unitPrice"]==120 and f["product"]["weightKg"]==.141
    assert b["quantity"]==2 and b["unitPrice"]==100 and b["product"].get("weightKg") is None
    assert "bundleSize" in f["product"] and f["product"]["bundleSize"] is None and f["product"]["unit"]=="kg"
    assert b["product"]["bundleSize"]==50 and b["product"]["unit"]=="pcs"
    selected_ids={x["id"] for x in chosen}
    measured_supplier,unquoted_supplier=f["supplierId"],b["supplierId"]
    assert measured_supplier!=unquoted_supplier
    earlier={x["id"] for x in api("/api/orders?limit=50",token)["data"]}
    return_home(); tap(by_tag("tab-cart")); by_tag("cart-title")
    def checked_state(node): return node.get("checked")=="true" or node.get("selected")=="true"
    for x in before:
        selector=scroll_to_tag("cart-select-"+x["id"],attempts=12)
        should_select=x["id"] in selected_ids
        if checked_state(selector)!=should_select:
            tap(selector)
            wait(lambda n:tag(n)=="cart-select-"+x["id"] and checked_state(n)==should_select,"actual cart item selection",20)
    assert f"2/{len(before)}" in label(by_tag("cart-selected-count")).translate(str.maketrans("০১২৩৪৫৬৭৮৯","0123456789")), "Actual selected cart count differs"
    screenshot("21-real-selected-cart")
    tap(scroll_to_tag("cart-checkout")); by_tag("design-039-04-selected-review"); tap(by_tag("pdp-panel-confirm")); has_text("Review Order (2 items)")
    # Count heading and actual row identities must both agree. A longer
    # option/SKU label may cross a fold; verify both by real scroll position
    # rather than requiring an arbitrary simultaneous physical visibility.
    observed=set()
    for x in chosen:
        node=scroll_to_tag("checkout-item-"+x["id"],attempts=12)
        observed.add(tag(node).removeprefix("checkout-item-"))
        observed.update(tag(n).removeprefix("checkout-item-") for n in ui() if tag(n).startswith("checkout-item-"))
    assert observed==selected_ids,"Native checkout did not review exactly the actual selected rows"
    pack=scroll_to_tag("checkout-pack-"+b["id"],attempts=12)
    assert "Bundle of 50 pcs" in label(pack),"Actual native review did not show the recorded base unit and pack contents"
    option=scroll_to_tag("checkout-option-"+f["id"],attempts=12)
    assert "Grade: QA Natural" in label(option),"Actual initial selected option missing from native review"
    sku=scroll_to_tag("checkout-sku-"+f["id"],attempts=12)
    assert "NATIVE-QA-NATURAL" in label(sku),"Actual initial selected SKU missing from native review"
    observed.update(tag(n).removeprefix("checkout-item-") for n in ui() if tag(n).startswith("checkout-item-"))
    assert observed==selected_ids,"Native checkout rendered an unrelated row"
    shown=[x["id"] for x in chosen if x["id"] in observed]
    assert len(shown)==2 and set(shown)==selected_ids
    weight=scroll_to_tag("checkout-weight-"+measured_supplier,attempts=12)
    assert "0.03666" in label(weight),"Native shipment weight was rounded or multiplied by pack"
    subtotal=scroll_to_tag("checkout-subtotal-"+measured_supplier,attempts=12)
    assert "31.2" in label(subtotal),"Native quote used another supplier's goods subtotal"
    quote_price=scroll_to_tag("checkout-quote-price-"+measured_supplier+"-"+mid,attempts=12)
    assert "21.25" in label(quote_price),"Native exact measured leg incorrectly became free or used another band"
    tap(scroll_to_tag("checkout-quote-"+measured_supplier+"-"+mid,attempts=12))
    missing_weight=scroll_to_tag("checkout-weight-"+unquoted_supplier,attempts=12)
    assert "unquoted" in label(missing_weight).lower(),"Missing shipment weight was fabricated"
    consent=scroll_to_tag("checkout-separate-shipping-consent",attempts=12)
    assert not checked_state(consent), "Separate shipping consent was preselected"
    tap(scroll_to_tag("checkout-payment-bank_transfer",attempts=12))
    assert scroll_to_tag("checkout-place-order",attempts=12).get("enabled")=="false", "Native order could submit without explicit separate shipping consent"
    tap(scroll_to_tag("checkout-separate-shipping-consent",attempts=12))
    wait(lambda n:tag(n)=="checkout-separate-shipping-consent" and checked_state(n),"actual separate shipping consent",20)
    total=scroll_to_tag("checkout-payable",attempts=12)
    assert "252.45" in label(total),"Native selected payable amount did not include only measured shipping"
    screenshot("22-real-native-checkout-exact-terms")
    place=scroll_to_tag("checkout-place-order",attempts=12)
    assert place.get("enabled")=="true"
    # Change the real isolated rate after the buyer reviewed it. The native
    # preflight and optional atomic server precondition must not silently
    # charge the revised fee or create an order without renewed consent.
    req=Request(BASE+"/api/admin/shipping/rates/"+quote(measured_rate_id),method="PATCH",
        headers={"Content-Type":"application/json","Authorization":"Bearer "+admin},data=json.dumps({"price":22.25}).encode())
    with urlopen(req,timeout=20) as changed:
        result=json.load(changed); assert result.get("success"), "Disposable revised rate rejected"
    local_endpoint(); tap(place)
    scroll_to_tag("checkout-error-banner",attempts=14)
    wait(lambda n:"fee changed" in label(n).lower() or "quote changed" in label(n).lower(),"native revised fee review required",30)
    assert {x["id"] for x in api("/api/orders?limit=50",token)["data"]}==earlier,"A changed courier fee created an order before consent"
    updated=scroll_to_tag("checkout-quote-price-"+measured_supplier+"-"+mid,attempts=12)
    assert "22.25" in label(updated),"Checkout did not display the actual revised courier fee"
    revised_consent=scroll_to_tag("checkout-separate-shipping-consent",attempts=12)
    assert not checked_state(revised_consent),"Separate shipping consent was retained across a changed quote"
    tap(scroll_to_tag("checkout-quote-"+measured_supplier+"-"+mid,attempts=12))
    tap(scroll_to_tag("checkout-separate-shipping-consent",attempts=12))
    revised_total=scroll_to_tag("checkout-payable",attempts=12)
    assert "253.45" in label(revised_total),"Revised selected goods plus shipping total is incorrect"
    screenshot("22b-real-revised-checkout-consent")
    # Real ordinary seller edits must not silently change an already-reviewed
    # product price. Use only the selected disposable nonvariant bundle's
    # versioned existing listing, preserve every other declared term/image.
    seller_login=api("/api/auth/login",body={"email":"green.jute@zylod.bd","password":os.environ["ZYLOD_DEMO_PASSWORD"]})
    assert seller_login.get("success") and seller_login.get("token"),"Disposable seller fixture login failed"
    seller=seller_login["token"]
    if os.environ.get("GITHUB_ACTIONS")=="true": print("::add-mask::"+seller,flush=True)
    path="/api/supplier/products/"+quote(bundle["id"])
    listing=api(path,seller)["data"]
    assert listing.get("isApproved") and not listing.get("variants") and listing["bundleSize"]==50
    body={k:listing[k] for k in ("name","categoryId","description","unit","moq","basePrice","stockQuantity","currency","bundleSize","weightKg","maxOrderQty","stockAlertThreshold","isCustomizable","isActive","thumbnailUrl") if k in listing}
    for k in ("brand","sku"):
        if listing.get(k) is not None: body[k]=listing[k]
    body.update(expectedInventoryRevision=listing["inventoryRevision"],expectedUpdatedAt=listing["updatedAt"],
        images=[{"imageUrl":x["imageUrl"],"sortOrder":x["sortOrder"]} for x in listing.get("images",[])],
        variants=[],videos=[{**{"url":x["videoUrl"],"sortOrder":x["sortOrder"]},**({"title":x["title"]} if x.get("title") is not None else {})} for x in listing.get("videos",[])])
    body["priceTiers"]=[]
    changed_tier=False
    for tier in listing["priceTiers"]:
        row={"minQty":tier["minQty"],"maxQty":tier.get("maxQty"),"pricePerUnit":tier["pricePerUnit"]}
        if tier["minQty"]<=b["quantity"] and (tier.get("maxQty") is None or b["quantity"]<=tier["maxQty"]):
            assert tier["pricePerUnit"]==100
            row["pricePerUnit"]=101; changed_tier=True
        body["priceTiers"].append(row)
    assert changed_tier,"Selected bundle did not have its expected recorded tier"
    req=Request(BASE+path,method="PATCH",headers={"Content-Type":"application/json","Authorization":"Bearer "+seller},data=json.dumps(body).encode())
    with urlopen(req,timeout=30) as changed:
        updated=json.load(changed); assert updated.get("success") and updated["data"]["isApproved"],"Disposable price-only edit did not preserve eligibility"
    latest=cart_lines(token)
    chosen=[x for x in latest if x["id"] in selected_ids]
    assert len(chosen)==2
    edited=next(x for x in chosen if x["id"]==b["id"])
    assert edited["quantity"]==2 and edited["unitPrice"]==101,"Actual cart did not expose changed supplier unit price"
    place=scroll_to_tag("checkout-place-order",attempts=12)
    assert place.get("enabled")=="true"
    local_endpoint(); tap(place)
    scroll_to_tag("checkout-error-banner",attempts=14)
    wait(lambda n:"cart terms changed" in label(n).lower() or "product price changed" in label(n).lower() or "unit price changed" in label(n).lower(),"native revised actual goods price review required",30)
    assert {x["id"] for x in api("/api/orders?limit=50",token)["data"]}==earlier,"Changed product price created an order before review"
    scroll_to_tag("checkout-item-"+b["id"],attempts=12)
    has_text("101 / bundle")
    tap(scroll_to_tag("checkout-quote-"+measured_supplier+"-"+mid,attempts=12))
    goods_consent=scroll_to_tag("checkout-separate-shipping-consent",attempts=12)
    assert not checked_state(goods_consent),"Separate shipping consent was retained across changed goods terms"
    tap(goods_consent)
    goods_total=scroll_to_tag("checkout-payable",attempts=12)
    assert "255.45" in label(goods_total),"Native review did not use the changed actual goods unit price"
    screenshot("22c-real-revised-goods-consent")
    # Ordinary seller repacking while this selected cart references the item
    # must be refused even after stock reaches zero. Prove that guard first.
    # Then model *only* a controlled historical inconsistency in this isolated
    # synthetic SQLite fixture to test the native buyer's stale basis review.
    # This does not pretend the ordinary seller API can bypass the guard.
    local_endpoint()
    assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and os.environ.get("ZYLOD_NATIVE_QUANTITY_FIXTURE")=="1"
    assert os.environ.get("DATABASE_URL")=="file:../db/custom.db", "Legacy fixture mutation requires exact disposable SQLite configuration"
    original_stock=body["stockQuantity"]
    def patch_listing(changes, rejection=None):
        current=api(path,seller)["data"]
        payload={**body,**changes,"expectedInventoryRevision":current["inventoryRevision"],"expectedUpdatedAt":current["updatedAt"]}
        request=Request(BASE+path,method="PATCH",headers={"Content-Type":"application/json","Authorization":"Bearer "+seller},data=json.dumps(payload).encode())
        try:
            with urlopen(request,timeout=30) as resp:
                result=json.load(resp)
                assert rejection is None and result.get("success"),"Unexpected ordinary seller patch result"
                return result["data"]
        except HTTPError as error:
            result=json.load(error)
            assert rejection is not None and error.code==409 and result.get("code")==rejection,"Unexpected seller guard result"
            return result
    zeroed=patch_listing({"stockQuantity":0})
    assert zeroed["stockQuantity"]==0 and zeroed["bundleSize"]==50
    assert any(x["id"]==b["id"] for x in cart_lines(token)),"Active buyer cart reference disappeared before seller guard check"
    patch_listing({"stockQuantity":original_stock,"bundleSize":25},rejection="PRODUCT_PACK_IN_USE")
    guarded=api(path,seller)["data"]
    assert guarded["stockQuantity"]==0 and guarded["bundleSize"]==50
    restored=patch_listing({"stockQuantity":original_stock,"bundleSize":50})
    assert restored["isApproved"] and restored["stockQuantity"]==original_stock and restored["bundleSize"]==50
    record("PASS real ordinary seller repack rejected while actual selected cart reference exists at zero stock; original fixture stock restored")
    fixture={"productId":bundle["id"],"cartItemId":b["id"],"supplierId":unquoted_supplier,"stock":original_stock,"quantity":b["quantity"],"inventoryRevision":restored["inventoryRevision"]}
    command=r"""
const assert=require('node:assert/strict');const {PrismaClient}=require('@prisma/client');
assert.equal(process.env.ZYLOD_QA_DISPOSABLE_DB,'1');assert.equal(process.env.ZYLOD_NATIVE_QUANTITY_FIXTURE,'1');assert.equal(process.env.DATABASE_URL,'file:../db/custom.db');
const f=JSON.parse(process.argv[1]);const db=new PrismaClient();
(async()=>{await db.$transaction(async tx=>{
  const p=await tx.products.findUnique({where:{id:f.productId}});
  assert(p&&p.name==='Native QA Bundle Lot'&&p.supplierId===f.supplierId&&p.unit==='pcs'&&p.bundleSize===50&&p.stockQuantity===f.stock&&p.inventoryRevision===f.inventoryRevision&&p.isApproved&&p.isActive);
  const cart=await tx.cartItems.findUnique({where:{id:f.cartItemId}});
  assert(cart&&cart.productId===p.id&&cart.supplierId===p.supplierId&&cart.variantId===null&&cart.quantity===f.quantity);
  assert.equal(await tx.orderItems.count({where:{productId:p.id}}),0);
  const result=await tx.products.updateMany({where:{id:p.id,inventoryRevision:f.inventoryRevision,bundleSize:50},data:{bundleSize:25,inventoryRevision:{increment:1}}});
  assert.equal(result.count,1);
});await db.$disconnect();})().catch(async e=>{await db.$disconnect();throw e;});
"""
    controlled=subprocess.run(["node","-e",command,json.dumps(fixture,separators=(",",":"))],timeout=30,capture_output=True,text=True)
    assert controlled.returncode==0,"Controlled isolated legacy fixture failed: "+controlled.stderr[-1200:]
    latest=cart_lines(token)
    chosen=[x for x in latest if x["id"] in selected_ids]
    edited=next(x for x in chosen if x["id"]==b["id"])
    assert edited["quantity"]==2 and edited["unitPrice"]==101 and edited["product"]["bundleSize"]==25,"Controlled legacy fixture did not expose actual revised basis"
    # The real rendered checkout review was 50. Refresh must present 25
    # without silently converting the quantity or reusing the old consent.
    place=scroll_to_tag("checkout-place-order",attempts=12)
    assert place.get("enabled")=="true"
    local_endpoint(); tap(place)
    scroll_to_tag("checkout-error-banner",attempts=14)
    wait(lambda n:"purchase unit changed" in label(n).lower() and "bundle of 50 pcs" in label(n).lower() and "bundle of 25 pcs" in label(n).lower(),"native actual revised pack review",30)
    assert {x["id"] for x in api("/api/orders?limit=50",token)["data"]}==earlier,"Changed basis created an order before explicit review"
    pack=scroll_to_tag("checkout-pack-"+b["id"],attempts=12)
    assert "Bundle of 25 pcs" in label(pack),"Native actual current pack not shown"
    has_text("Qty: 2 bundle")
    basis_consent=scroll_to_tag("checkout-purchase-basis-consent",attempts=12)
    assert not checked_state(basis_consent),"Purchase basis consent was preselected"
    screenshot("22d-real-native-revised-purchase-basis")
    tap(scroll_to_tag("checkout-quote-"+measured_supplier+"-"+mid,attempts=12))
    shipping_consent=scroll_to_tag("checkout-separate-shipping-consent",attempts=12)
    assert not checked_state(shipping_consent),"Stale separate shipping consent was retained after purchase basis changed"
    tap(shipping_consent)
    assert scroll_to_tag("checkout-place-order",attempts=12).get("enabled")=="false","Native basis review could be bypassed after renewed shipping consent"
    tap(scroll_to_tag("checkout-purchase-basis-consent",attempts=12))
    wait(lambda n:tag(n)=="checkout-purchase-basis-consent" and checked_state(n),"actual renewed purchase basis consent",20)
    assert "255.45" in label(scroll_to_tag("checkout-payable",attempts=12)),"Native converted quantity or charged a different amount after revised basis"
    # Real current seller APIs guard referenced variant identities. Confirm
    # that guard, then explicitly model a historical option inconsistency
    # only in the isolated synthetic fixture to test the native stale review.
    login2=api("/api/auth/login",body={"email":"bengal.agro@zylod.bd","password":os.environ["ZYLOD_DEMO_PASSWORD"]})
    assert login2.get("success") and login2.get("token"),"Disposable fractional seller fixture login failed"
    variant_seller=login2["token"]
    if os.environ.get("GITHUB_ACTIONS")=="true": print("::add-mask::"+variant_seller,flush=True)
    vpath="/api/supplier/products/"+quote(fractional["id"])
    vlisting=api(vpath,variant_seller)["data"]
    vrow=next(x for x in vlisting["variants"] if x["id"]==f["variantId"])
    assert vlisting["isApproved"] and vrow["variantName"]=="Grade" and vrow["variantValue"]=="QA Natural" and vrow["sku"]=="NATIVE-QA-NATURAL"
    assert vrow["priceOverride"]==120
    vbody={k:vlisting[k] for k in ("name","categoryId","description","unit","moq","basePrice","stockQuantity","currency","bundleSize","weightKg","maxOrderQty","stockAlertThreshold","isCustomizable","isActive","thumbnailUrl") if k in vlisting}
    for k in ("brand","sku"):
        if vlisting.get(k) is not None: vbody[k]=vlisting[k]
    vbody.update(expectedInventoryRevision=vlisting["inventoryRevision"],expectedUpdatedAt=vlisting["updatedAt"],
        images=[{"imageUrl":x["imageUrl"],"sortOrder":x["sortOrder"]} for x in vlisting.get("images",[])],
        videos=[{**{"url":x["videoUrl"],"sortOrder":x["sortOrder"]},**({"title":x["title"]} if x.get("title") is not None else {})} for x in vlisting.get("videos",[])],
        priceTiers=[{"minQty":x["minQty"],"maxQty":x.get("maxQty"),"pricePerUnit":x["pricePerUnit"]} for x in vlisting["priceTiers"]],variants=[])
    for x in vlisting["variants"]:
        v={k:x[k] for k in ("id","variantName","variantValue","stockQuantity")}
        for k in ("sku","priceOverride"):
            if x.get(k) is not None: v[k]=x[k]
        if x["id"]==vrow["id"]: v.update(variantValue="QA Revised",sku="NATIVE-QA-REVISED")
        vbody["variants"].append(v)
    assert any(x["id"]==f["id"] and x.get("variantId")==vrow["id"] for x in cart_lines(token)),"Actual selected variant cart reference missing before ordinary guard"
    req=Request(BASE+vpath,method="PATCH",headers={"Content-Type":"application/json","Authorization":"Bearer "+variant_seller},data=json.dumps(vbody).encode())
    try:
        with urlopen(req,timeout=30): raise AssertionError("Ordinary seller changed a referenced selected option")
    except HTTPError as error:
        actual=json.load(error)
        assert error.code==409 and actual.get("code")=="PRODUCT_VARIANT_IN_USE","Actual referenced option guard returned unexpected result"
    unchanged=api(vpath,variant_seller)["data"]
    guarded_variant=next(x for x in unchanged["variants"] if x["id"]==vrow["id"])
    assert guarded_variant["variantValue"]=="QA Natural" and guarded_variant["sku"]=="NATIVE-QA-NATURAL" and guarded_variant["stockQuantity"]==vrow["stockQuantity"]
    record("PASS real ordinary seller variant identity edit refused while actual selected variant cart reference exists")
    local_endpoint()
    assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and os.environ.get("ZYLOD_NATIVE_QUANTITY_FIXTURE")=="1" and os.environ.get("DATABASE_URL")=="file:../db/custom.db"
    option_fixture={"productId":fractional["id"],"variantId":vrow["id"],"cartItemId":f["id"],"supplierId":measured_supplier,
        "quantity":f["quantity"],"stock":vrow["stockQuantity"],"inventoryRevision":unchanged["inventoryRevision"]}
    option_command=r"""
const assert=require('node:assert/strict');const {PrismaClient}=require('@prisma/client');
assert.equal(process.env.ZYLOD_QA_DISPOSABLE_DB,'1');assert.equal(process.env.ZYLOD_NATIVE_QUANTITY_FIXTURE,'1');assert.equal(process.env.DATABASE_URL,'file:../db/custom.db');
const f=JSON.parse(process.argv[1]);const db=new PrismaClient();
(async()=>{await db.$transaction(async tx=>{
  const p=await tx.products.findUnique({where:{id:f.productId}});
  assert(p&&p.name==='Native QA Fractional Rice'&&p.supplierId===f.supplierId&&p.unit==='kg'&&p.isApproved&&p.isActive&&p.inventoryRevision===f.inventoryRevision);
  const v=await tx.productVariants.findUnique({where:{id:f.variantId}});
  assert(v&&v.productId===p.id&&v.variantName==='Grade'&&v.variantValue==='QA Natural'&&v.sku==='NATIVE-QA-NATURAL'&&v.stockQuantity===f.stock&&v.priceOverride===120);
  const c=await tx.cartItems.findUnique({where:{id:f.cartItemId}});
  assert(c&&c.productId===p.id&&c.variantId===v.id&&c.supplierId===p.supplierId&&c.quantity===f.quantity);
  assert.equal(await tx.orderItems.count({where:{productId:p.id}}),0);
  const result=await tx.productVariants.updateMany({where:{id:v.id,productId:p.id,variantName:'Grade',variantValue:'QA Natural',sku:'NATIVE-QA-NATURAL',stockQuantity:f.stock,priceOverride:120},data:{variantValue:'QA Revised',sku:'NATIVE-QA-REVISED'}});
  assert.equal(result.count,1);
  const epoch=await tx.products.updateMany({where:{id:p.id,inventoryRevision:f.inventoryRevision},data:{inventoryRevision:{increment:1}}});assert.equal(epoch.count,1);
});await db.$disconnect();})().catch(async e=>{await db.$disconnect();throw e;});
"""
    controlled=subprocess.run(["node","-e",option_command,json.dumps(option_fixture,separators=(",",":"))],timeout=30,capture_output=True,text=True)
    assert controlled.returncode==0,"Controlled isolated historical option fixture failed: "+controlled.stderr[-1200:]
    chosen=[x for x in cart_lines(token) if x["id"] in selected_ids]
    current_option=next(x for x in chosen if x["id"]==f["id"])
    assert current_option["variantId"]==f["variantId"] and current_option["quantity"]==.26 and current_option["unitPrice"]==120
    assert current_option["variant"]["variantValue"]=="QA Revised" and current_option["variant"]["sku"]=="NATIVE-QA-REVISED"
    place=scroll_to_tag("checkout-place-order",attempts=12)
    assert place.get("enabled")=="true"
    local_endpoint(); tap(place)
    scroll_to_tag("checkout-error-banner",attempts=14)
    wait(lambda n:"selected option changed" in label(n).lower() and "native-qa-natural" in label(n).lower() and "native-qa-revised" in label(n).lower(),"native explicit actual revised option review",30)
    assert {x["id"] for x in api("/api/orders?limit=50",token)["data"]}==earlier,"Changed option created an order before explicit review"
    option=scroll_to_tag("checkout-option-"+f["id"],attempts=12)
    assert "Grade: QA Revised" in label(option)
    sku=scroll_to_tag("checkout-sku-"+f["id"],attempts=12)
    assert "NATIVE-QA-REVISED" in label(sku)
    has_text("Qty: 0.26 kg")
    option_consent=scroll_to_tag("checkout-variant-identity-consent",attempts=12)
    assert not checked_state(option_consent),"Actual changed option consent was preselected"
    screenshot("22e-real-native-revised-option-consent")
    tap(scroll_to_tag("checkout-quote-"+measured_supplier+"-"+mid,attempts=12))
    shipping_consent=scroll_to_tag("checkout-separate-shipping-consent",attempts=12)
    assert not checked_state(shipping_consent),"Separate shipping consent retained across changed actual option"
    tap(shipping_consent)
    assert scroll_to_tag("checkout-place-order",attempts=12).get("enabled")=="false","Actual changed option review could be bypassed"
    tap(scroll_to_tag("checkout-variant-identity-consent",attempts=12))
    wait(lambda n:tag(n)=="checkout-variant-identity-consent" and checked_state(n),"actual renewed option consent",20)
    assert "255.45" in label(scroll_to_tag("checkout-payable",attempts=12)),"Changed option converted quantity or changed other reviewed amount"
    place=scroll_to_tag("checkout-place-order",attempts=12)
    assert place.get("enabled")=="true"
    local_endpoint(); tap(place)
    by_tag("checkout-order-receipt",120)
    screenshot("23-native-disposable-checkout-receipt")
    orders=api("/api/orders?limit=50",token)["data"]
    fresh=[x for x in orders if x["id"] not in earlier]
    assert len(fresh)==1,"Actual selected native checkout did not create exactly one disposable receipt"
    order=fresh[0]
    assert order.get("checkoutKey") and order.get("checkoutExactQuantity") is True,"Native order did not use current keyed exact selected checkout"
    assert order.get("shippingFee")==22.25 and order.get("paymentStatus")!="paid"
    native_lines=[x for g in order["subOrders"] for x in g["items"]]
    assert {(x["productId"],x.get("variantId"),float(x["quantity"]),float(x["unitPrice"])) for x in native_lines}=={(x["productId"],x.get("variantId"),float(x["quantity"]),float(x["unitPrice"])) for x in chosen}
    measure=next(g for g in order["subOrders"] if g["supplierId"]==measured_supplier)
    unquoted=next(g for g in order["subOrders"] if g["supplierId"]==unquoted_supplier)
    assert measure["shippingMethodId"]==mid and measure["shippingCost"]==22.25
    measured_order_line=next(x for x in native_lines if x["productId"]==fractional["id"])
    packed_order_line=next(x for x in native_lines if x["productId"]==bundle["id"])
    assert measured_order_line["purchaseBasis"]=={"unit":"kg","baseUnit":"kg","bundleSize":None},"Actual receipt lost the plain reviewed purchase unit"
    receipt_variant=measured_order_line.get("variant") or {}
    assert receipt_variant.get("id")==f["variantId"] and receipt_variant.get("variantName")=="Grade" and receipt_variant.get("variantValue")=="QA Revised","Actual order receipt option changed from the explicitly reviewed identity"
    # The public order projection does not reveal the entire private financial
    # snapshot; inspect the exact authorized disposable record read-only.
    receipt_fixture={"orderId":order["id"],"checkoutKey":order["checkoutKey"],"lineId":measured_order_line["id"],"variantId":f["variantId"]}
    receipt_command=r"""
const assert=require('node:assert/strict');const {PrismaClient}=require('@prisma/client');
assert.equal(process.env.ZYLOD_QA_DISPOSABLE_DB,'1');assert.equal(process.env.ZYLOD_NATIVE_QUANTITY_FIXTURE,'1');assert.equal(process.env.DATABASE_URL,'file:../db/custom.db');
const f=JSON.parse(process.argv[1]);const db=new PrismaClient();
(async()=>{const order=await db.orders.findUnique({where:{id:f.orderId},select:{checkoutKey:true,paymentStatus:true,financialSnapshot:true}});
  assert(order&&order.checkoutKey===f.checkoutKey&&order.paymentStatus!=='paid'&&order.financialSnapshot);
  const line=await db.orderItems.findUnique({where:{id:f.lineId},select:{variantId:true,quantity:true}});assert(line&&line.variantId===f.variantId&&line.quantity===.26);
  const snapshot=JSON.parse(order.financialSnapshot);const item=snapshot.shipments.flatMap(s=>s.items).find(i=>i.id===f.lineId);
  assert(item&&item.variant==='Grade: QA Revised'&&item.variantSku==='NATIVE-QA-REVISED'&&item.quantity===.26&&item.baseUnit==='kg'&&item.bundleSize===null);
  await db.$disconnect();})().catch(async e=>{await db.$disconnect();throw e;});
"""
    immutable=subprocess.run(["node","-e",receipt_command,json.dumps(receipt_fixture,separators=(",",":"))],timeout=30,capture_output=True,text=True)
    assert immutable.returncode==0,"Actual isolated immutable selected-option receipt did not match reviewed SKU: "+immutable.stderr[-1200:]
    assert packed_order_line["purchaseBasis"]=={"unit":"bundle","baseUnit":"pcs","bundleSize":25},"Actual receipt lost the explicitly re-reviewed 25-piece pack"
    assert unquoted.get("shippingMethodId") is None and unquoted.get("shippingCost") in (None,0)
    assert all(x.get("status") not in ("success","paid") for x in order.get("payments",[])),"Disposable native checkout must not make payment"
    # Retry the exact normalized native intent using the actual persisted key.
    # Server must replay the same order after consumed lines, not place again.
    by_id={x["id"]:x for x in chosen}
    retry_items=[]
    for id in shown:
        x=by_id[id]; recorded_pack=x["product"]["bundleSize"]
        line={"productId":x["productId"],"quantity":x["quantity"],"expectedUnitPrice":x["unitPrice"],
            "expectedPurchaseBasis":{"unit":x["product"]["unit"],"bundleSize":None if recorded_pack==1 else recorded_pack}}
        if x.get("variantId"):
            line["variantId"]=x["variantId"]
            actual_option=x["variant"]
            assert actual_option["id"]==x["variantId"] and "sku" in actual_option
            line["expectedVariantIdentity"]={"variantName":actual_option["variantName"],"variantValue":actual_option["variantValue"],
                "sku":actual_option["sku"].strip() if actual_option["sku"] and actual_option["sku"].strip() else None}
        retry_items.append(line)
    body={"shippingAddressId":address_id,"paymentMethod":"bank_transfer","shippingChoices":[{"supplierId":measured_supplier,"methodId":mid,"expectedPrice":22.25}],"acceptSeparateShipping":True,"cartItemIds":shown,"items":retry_items}
    req=Request(BASE+"/api/orders",headers={"Content-Type":"application/json","Authorization":"Bearer "+token,"Idempotency-Key":order["checkoutKey"]},data=json.dumps(body).encode())
    with urlopen(req,timeout=30) as response:
        replay=json.load(response); assert response.status==200 and replay["data"]["orderId"]==order["id"],"Native keyed receipt replay created or returned a different order"
    assert len([x for x in api("/api/orders?limit=50",token)["data"] if x["id"] not in earlier])==1
    remaining={x["id"] for x in cart_lines(token)}
    assert remaining=={x["id"] for x in before}-selected_ids,"Selected checkout removed unrelated server cart lines"
    tap(has_text("Continue Shopping")); home(); tap(by_tag("tab-cart")); by_tag("cart-title")
    for id in remaining: scroll_to_tag("cart-select-"+id,attempts=12)
    screenshot("24-real-unselected-cart-preserved")
    # Actual stored order detail, not a mock receipt: make the documented
    # native order link display the original reviewed pack and both distinct
    # freight obligations. No payment or new order is initiated here.
    def open_recorded_order(from_route):
        adb("shell","am","start","-W","-a","android.intent.action.VIEW","-d","zylod://orders/"+order["id"],"-n",ACTIVITY,timeout=90)
        has_text(order["orderNumber"]);local_endpoint()
        trace=adb("logcat","-d","-s","ZylodDeepLink:I","*:S").decode(errors="replace")
        expected="drained pageId=order-detail query=orderId="+order["id"]+" route="+from_route
        assert expected in trace,"Order link wasn't consumed from "+from_route
    open_recorded_order("cart")
    assert "Pack of 25 pcs per bundle" in label(scroll_to_tag("order-basis-"+packed_order_line["id"],attempts=12))
    assert "2 bundles" in label(scroll_to_tag("order-quantity-"+packed_order_line["id"],attempts=12))
    assert "Purchase unit: kg" in label(scroll_to_tag("order-basis-"+measured_order_line["id"],attempts=12))
    assert "0.26 kg" in label(scroll_to_tag("order-quantity-"+measured_order_line["id"],attempts=12))
    screenshot("25-real-recorded-order-pack")
    assert "৳22.25" in label(scroll_to_tag("order-shipment-freight-"+measure["id"],attempts=12))
    separate=label(scroll_to_tag("order-shipment-freight-"+unquoted["id"],attempts=12))
    assert "Separate delivery" in separate and "not included" in separate
    assert "৳22.25" in label(scroll_to_tag("order-freight-summary",attempts=12))
    assert "arranged separately" in label(scroll_to_tag("order-freight-note-0",attempts=12))
    screenshot("26-real-order-mixed-freight")
    adb("shell","input","keyevent","4"); by_tag("cart-title")
    for id in remaining: scroll_to_tag("cart-select-"+id,attempts=12)
    tap(by_tag("tab-home")); wait(home_marker,"Home before control order link")
    open_recorded_order("home")
    adb("shell","input","keyevent","4"); wait(home_marker,"Back after Home order link")
    record("PASS exact same stored order link drains from Cart and Home; Back restores the originating surface")
    record("PASS actual native order detail preserves recorded 25-piece pack, measured kg line and mixed quoted/separate delivery obligation")
    record("PASS actual selected native checkout exact 0.03666kg group quote, own BDT subtotal, changed fee and actual goods price require renewed selection/consent, actual controlled legacy pack change 50→25 and selected option rename require explicit basis/option and renewed shipping without quantity conversion, one disposable unpaid keyed order, same-key exact basis receipt replay and unselected cart preserved")
    # Reorder is a cart-only operation. Keep the real, original order and
    # unselected lines intact while comparing historical and current terms.
    open_recorded_order("home")
    tap(scroll_to_tag("review-repeat-order",attempts=20));by_tag("repeat-order-scroll")
    endpoint="/api/orders/"+order["id"]+"/reorder"
    basis=api(endpoint,token)["data"]
    assert basis["orderId"]==order["id"] and len(basis["lines"])==2
    repeat_id=packed_order_line["id"]
    for line in basis["lines"]:
        selection=scroll_to_tag("repeat-select-"+line["orderItemId"],attempts=18)
        want=line["orderItemId"]==repeat_id
        if checked_state(selection)!=want:tap(selection)
    # Input is explicit. Select three recorded bundles, not the historical two; the original minimum is two.
    enter_exact(scroll_to_tag("repeat-qty-"+repeat_id,attempts=14),"3")
    selected=[{"orderItemId":repeat_id,"quantity":3}]
    reviewed=api(endpoint,token,{"action":"preview","items":selected})["data"]
    assert reviewed["ready"] and len(reviewed["lines"])==1
    line=reviewed["lines"][0];assert line["historical"]["bundleSize"]==25 and line["current"]["bundleSize"]==25
    before_repeat=cart_lines(token)
    tap(scroll_to_tag("repeat-review",attempts=16))
    price_text=label(scroll_to_tag("repeat-price-"+repeat_id,attempts=16))
    assert price_text.strip()=="Reviewed unit price: ৳"+format(Decimal(str(line["unitPrice"])).normalize(),"f")
    def cart_facts(rows):return sorted((x["id"],x["productId"],x.get("variantId") or "",x["quantity"],x["unitPrice"]) for x in rows)
    assert cart_facts(cart_lines(token))==cart_facts(before_repeat),"Preview mutated the actual buyer cart"
    tap(scroll_to_tag("repeat-confirm",attempts=16));by_tag("repeat-receipt")
    after_repeat=cart_lines(token)
    current=next(x for x in after_repeat if x["productId"]==bundle["id"])
    assert current["quantity"]==line["mergedQuantity"] and current["unitPrice"]==line["unitPrice"]
    assert {x["id"]:x["quantity"] for x in before_repeat}=={x["id"]:x["quantity"] for x in after_repeat if x["id"]!=current["id"]}
    assert {x["id"] for x in api("/api/orders?limit=50",token)["data"]}==earlier|{order["id"]}
    screenshot("28-reviewed-repeat-cart-receipt")
    adb("shell","input","keyevent","4");has_text(order["orderNumber"])
    record("PASS native repeat selected three exact recorded packs at today's reviewed merged cart price; preview didn't mutate, original order and unrelated cart rows preserved")


def verify_withdrawn_listing_refresh(token, product, variant):
    # Entire moderation/recovery rehearsal belongs to the disposable runner.
    assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and BASE=="http://127.0.0.1:3000"
    local_endpoint()
    pid=product["id"]
    assert product["name"]=="Native QA Fractional Rice"
    login=api("/api/auth/login",body={"email":"market@zylod.bd","password":os.environ["ZYLOD_DEMO_PASSWORD"]})
    assert login.get("success") and login.get("token")
    admin=login["token"]
    if os.environ.get("GITHUB_ACTIONS")=="true": print("::add-mask::"+admin,flush=True)
    def set_approval(action):
        req=Request(BASE+"/api/admin/products",method="PATCH",headers={"Content-Type":"application/json","Authorization":"Bearer "+admin},
            data=json.dumps({"productId":pid,"action":action,"reason":"Disposable native availability rehearsal"}).encode())
        with urlopen(req,timeout=20) as response: result=json.load(response)
        assert result.get("success") and result["data"]["id"]==pid and result["data"]["isApproved"]==(action=="approve")
    return_home()
    search_product(product,"Native QA Fractional")
    tap(scroll_to_tag("pdp-variant-"+variant["id"]))
    enter_exact(scroll_to_tag("pdp-quantity-input"),"0.26")
    assert scroll_to_tag("pdp-buy-now").get("enabled")=="true"
    adb("logcat","-c"); tap(scroll_to_tag("pdp-buy-now"))
    query="pageId=buy-now query=productId="+pid+"&quantity=0.26&variantId="+variant["id"]
    wait_server(lambda:query in adb("logcat","-d","-s","ZylodDeepLink:I","*:S").decode(errors="replace"),"Buy Now exact draft before withdrawal",30)
    # No purchase is submitted. Only this dedicated seeded listing is changed.
    set_approval("reject")
    try:
        try: api("/api/products/"+pid,token)
        except HTTPError as e: assert e.code==404
        else: raise AssertionError("Ordinary buyer still saw the withdrawn fixture")
        adb("shell","input","keyevent","4")
        has_text("This listing is no longer available.")
        assert not any(tag(n) in {"pdp-buy-now","pdp-add-to-cart"} for n in ui())
        screenshot("27-withdrawn-pdp-no-purchase")
    finally:
        set_approval("approve")
    tap(has_text("Retry"))
    has_text(product["name"])
    # Availability was removed, so Retry must fetch real terms and must not
    # silently revive an earlier private variant/quantity choice.
    assert scroll_to_tag("pdp-add-to-cart").get("enabled")=="false"
    tap(scroll_to_tag("pdp-variant-"+variant["id"]))
    assert variant["sku"] in label(scroll_to_tag("pdp-selected-sku"))
    assert "0.25" in label(scroll_to_tag("pdp-quantity-input"))
    return_home()
    record("PASS real warm PDP withdrawal clears obsolete purchasing, Retry restores actual original SKU/MOQ after fixture approval")

def barcode_manual(code):
    field=scroll_to_tag("barcode-manual-code")
    tap(field)
    adb("shell","input","text",code.replace(" ","%s"))
    hide_keyboard()
    tap(scroll_to_tag("barcode-lookup"))

def scan_result_expected(product,variant=None):
    by_tag("barcode-exact-product")
    has_text(product["name"])
    if variant:
        has_text(variant["variantValue"])
        price=scroll_to_tag("barcode-moq-price")
        assert str(int(variant["priceOverride"])) in label(price), "Scanned SKU did not display its applicable MOQ price"
    tap(scroll_to_tag("barcode-view-product"))
    qty=scroll_to_tag("pdp-quantity-input")
    assert format(float(product["moq"]),".12g") in label(qty), "Scanned SKU lost its exact MOQ in the native PDP"
    if variant:
        node=scroll_to_tag("pdp-variant-"+variant["id"])
        assert node.get("selected")=="true" or node.get("checked")=="true", "Exact scanned variant was not selected in the native PDP"

def open_home_scanner():
    return_home(); local_endpoint()
    tap(by_tag("home-scan-action"))
    by_tag("native-barcode-scanner")
    by_tag("barcode-camera"); by_tag("barcode-photo"); scroll_to_tag("barcode-manual-code")
    # Restore top of the scanner so camera/photo remain immediately usable.
    swipe("up")

def scan_local_qr_photo(sku):
    # Real, deterministic QR image of the disposable fixture's exact SKU.
    # The Android document picker selects the actual image uploaded to its
    # Downloads folder, then native ML Kit decodes it locally.
    filename="Zylod-native-QA-code.png"
    local="/tmp/"+filename
    qr_source="""import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {QRCodeSVG} from 'qrcode.react';
import sharp from 'sharp';
const svg=renderToStaticMarkup(React.createElement(QRCodeSVG,{value:process.argv[1],size:320,marginSize:4,level:'M'}));
await sharp(Buffer.from(svg)).png().toFile(process.argv[2]);"""
    subprocess.run(["node","--input-type=module","-e",qr_source,sku,local],check=True,timeout=45)
    remote="/sdcard/Download/"+filename
    adb("shell","mkdir","-p","/sdcard/Download")
    adb("push",local,remote,timeout=60)
    adb("shell","am","broadcast","-a","android.intent.action.MEDIA_SCANNER_SCAN_FILE","-d","file://"+remote)
    tap(by_tag("barcode-photo"))
    # ACTION_OPEN_DOCUMENT exposes actual documents, not a mock image result.
    # Navigate the platform drawer only if the exact file isn't in Recent.
    for _ in range(12):
        nodes=ui()
        found=next((n for n in nodes if filename.lower() in label(n).lower()),None)
        if found:
            tap(found)
            by_tag("barcode-exact-product",90)
            adb("shell","rm","-f",remote)
            pathlib.Path(local).unlink(missing_ok=True)
            return
        downloads=next((n for n in nodes if n.get("text")=="Downloads"),None)
        browse=next((n for n in nodes if n.get("text")=="Browse"),None)
        drawer=next((n for n in nodes if "Show roots" in label(n) or "Open navigation drawer" in label(n)),None)
        if downloads: tap(downloads)
        elif browse: tap(browse)
        elif drawer: tap(drawer)
        else: swipe("down")
        time.sleep(1.5)
    raise AssertionError("Actual Android document picker did not expose the synthetic QR photo")

def search_product(product, term):
    # Every fixture must be found via live native search, not a constructed deeplink.
    field=by_tag("home-search-input")
    if field.get("text","").strip():
        clear=by_tag("home-clear-search",15)
        assert_reference_hit_target(clear)
        tap(clear)
        wait(lambda n:tag(n)=="home-search-input" and not n.get("text","").strip(),"actual Home search text cleared",20)
    tap(by_tag("home-search-input"))
    adb("shell","input","text",term.replace(" ","%s"))
    wait(lambda n:tag(n)=="home-search-input" and n.get("text")==term,"exact new live search term",30)
    tap(by_tag("home-suggestion-product-"+product["id"]))
    scroll_to_tag("pdp-quantity-input")

def reprice_disposable_pdp_bundle(product,old,new):
    local_endpoint()
    assert product["name"]=="Native QA Bundle Lot" and product["bundleSize"]==50
    seller=api("/api/auth/login",body={"email":"green.jute@zylod.bd","password":os.environ["ZYLOD_DEMO_PASSWORD"]})["token"]
    if os.environ.get("GITHUB_ACTIONS")=="true":print("::add-mask::"+seller,flush=True)
    path="/api/supplier/products/"+quote(product["id"])
    listing=api(path,seller)["data"]
    assert listing.get("isApproved") and not listing.get("variants") and listing["bundleSize"]==50
    body={k:listing[k] for k in ("name","categoryId","description","unit","moq","basePrice","stockQuantity","currency","bundleSize","weightKg","maxOrderQty","stockAlertThreshold","isCustomizable","isActive","thumbnailUrl") if k in listing}
    for k in ("brand","sku"):
        if listing.get(k) is not None:body[k]=listing[k]
    body.update(expectedInventoryRevision=listing["inventoryRevision"],expectedUpdatedAt=listing["updatedAt"],
        images=[{"imageUrl":x["imageUrl"],"sortOrder":x["sortOrder"]} for x in listing.get("images",[])],
        variants=[],videos=[{**{"url":x["videoUrl"],"sortOrder":x["sortOrder"]},**({"title":x["title"]} if x.get("title") is not None else {})} for x in listing.get("videos",[])])
    tiers=[]
    changed=0
    for t in listing["priceTiers"]:
        row={"minQty":t["minQty"],"maxQty":t.get("maxQty"),"pricePerUnit":t["pricePerUnit"]}
        if row["minQty"]<=2 and (row["maxQty"] is None or 2<=row["maxQty"]):
            assert row["pricePerUnit"]==old
            row["pricePerUnit"]=new;changed+=1
        tiers.append(row)
    assert changed==1
    body["priceTiers"]=tiers
    req=Request(BASE+path,method="PATCH",headers={"Content-Type":"application/json","Authorization":"Bearer "+seller},data=json.dumps(body).encode())
    with urlopen(req,timeout=30) as r:
        reply=json.load(r);assert reply.get("success") and reply["data"]["isApproved"]
    current=api("/api/products/"+product["id"])["data"]
    assert any(t["minQty"]<=2 and (t.get("maxQty") is None or 2<=t["maxQty"]) and t["pricePerUnit"]==new for t in current["priceTiers"])

def verify_pdp_media_surface(product):
    # Called from the real quick-preview -> exact listing route, before
    # scrolling away from the initial hero. Actual seed product has media.
    assert product.get("images") or product.get("thumbnailUrl"),"Fixture must supply a real image"
    tap(by_tag("pdp-gallery-image-0"))
    by_tag("design-021-01-image-preview")
    has_text(product["name"])
    by_tag("pdp-zoom-loaded")
    tap(by_tag("pdp-zoom-in"))
    screenshot("021-01-native-zoom-"+VIEWPORT)
    tap(by_tag("pdp-panel-confirm"))
    by_tag("native-pdp-scroll")
    tap(by_tag("pdp-more"));tap(by_tag("pdp-open-media"))
    by_tag("design-021-05-media");has_text(product["name"])
    by_tag("pdp-videos-product")
    if not product.get("videos"):has_text("ভিডিও নেই")
    screenshot("021-05-exact-product-media-"+VIEWPORT)
    adb("shell","input","keyevent","4")
    by_tag("native-pdp-scroll")
    record("PASS real exact product gallery decoded, explicit zoom, exact quick-view media, no-video state and Back on "+VIEWPORT)

def verify_pdp_video_fixture(product):
    # This fixture uses the ordinary seller upload/attach API on the exact
    # isolated loopback runner; it is not a provider stream or production asset.
    import tempfile,uuid
    assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and BASE=="http://127.0.0.1:3000"
    assert product["name"]=="Native QA Fractional Rice"
    supplier=api("/api/auth/login",body={"email":"bengal.agro@zylod.bd","password":os.environ["ZYLOD_DEMO_PASSWORD"]})
    tok=supplier["token"]
    if os.environ.get("GITHUB_ACTIONS")=="true":print("::add-mask::"+tok,flush=True)
    with tempfile.TemporaryDirectory() as work:
        clip=pathlib.Path(work)/"native-synthetic.mp4"
        subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","color=c=blue:s=160x90:r=12",
                        "-t","4","-an","-pix_fmt","yuv420p","-c:v","libx264","-movflags","+faststart",str(clip)],
                       check=True,timeout=45,stdout=subprocess.DEVNULL)
        boundary="zylod-native-"+uuid.uuid4().hex
        body=(("--"+boundary+"\r\nContent-Disposition: form-data; name=\"file\"; filename=\"native-synthetic.mp4\"\r\n"
               +"Content-Type: video/mp4\r\n\r\n").encode()+clip.read_bytes()+("\r\n--"+boundary+"--\r\n").encode())
        req=Request(BASE+"/api/uploads/product-media",data=body,headers={"Authorization":"Bearer "+tok,
                    "Content-Type":"multipart/form-data; boundary="+boundary},method="POST")
        with urlopen(req,timeout=30) as r:uploaded=json.load(r)
    url=uploaded["url"];assert url.startswith("/uploads/videos/") and url.endswith(".mp4")
    api("/api/supplier/products/"+product["id"]+"/videos",tok,{"videoUrl":url,"title":"Disposable native playback clip"})
    actual=api("/api/products/"+product["id"])["data"]
    clip=next(v for v in actual["videos"] if v["videoUrl"]==url)
    # Product is already opened through actual native search by the caller.
    tap(by_tag("pdp-more"));tap(by_tag("pdp-open-media"))
    by_tag("design-021-05-media");has_text(product["name"])
    button=scroll_to_tag("pdp-video-play-"+clip["id"])
    assert not any(tag(n)=="pdp-video-playback-evidence" for n in ui()),"Media played without user action"
    tap(button)
    scroll_to_tag("pdp-video-playback-evidence",attempts=12)
    screenshot("021-05-real-native-video")
    tap(scroll_to_tag("pdp-video-close"))
    assert not any(tag(n)=="pdp-native-video-player" for n in ui()),"Closed media player remained visible"
    adb("shell","input","keyevent","4");by_tag("native-pdp-scroll")
    record("PASS actual seller-uploaded silent disposable video played in the exact native product media route only after tap and closed on return")

try:
    assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1"
    products=api("/api/products?sortBy=soldCount&sortOrder=desc&limit=20")["data"]
    assert products and all(x.get("id") for x in products)
    product_by_id={x["id"]:x for x in products}
    adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk",timeout=180)
    if VIEWPORT=="compact":
        screen(1080,1920,480) # 360 x 640 dp short physical framebuffer
    else:
        screen(1080,2400,420) # 411 x 914 dp tall physical framebuffer
    open_app()
    first_run_home()
    home(); local_endpoint()
    visible_product_tag("home-product-")
    time.sleep(4)
    name="01-home-compact-360dp" if VIEWPORT=="compact" else "02-home-tall-411dp"
    assert screenshot(name)==(VIEW_W,VIEW_H), "Physical screenshot does not match requested phone viewport"
    pid_in_fold=first_fold_purchase_terms()
    assert_reference_home_targets(pid_in_fold)
    # 011-03 uses the image entry, not a direct launcher or unrelated list.
    # Compare the independently fetched real listing, current Home terms, and
    # exact detail/Back path. No cart addition or order is needed.
    selection=api("/api/products/"+urllib.parse.quote(pid_in_fold,safe=""))["data"]
    assert selection["id"]==pid_in_fold
    before_min=by_tag("home-moq-"+pid_in_fold).get("text","")
    assert before_min
    tap(by_tag("home-preview-"+pid_in_fold))
    preview=by_tag("preview-record-"+pid_in_fold)
    has_text(selection["name"])
    assert before_min in label(by_tag("preview-minimum")), "Preview did not retain real pack MOQ"
    screenshot("011-03-native-preview-"+VIEWPORT)
    tap(by_tag("preview-action"))
    by_tag("native-pdp-scroll")
    verify_pdp_media_surface(selection)
    scroll_to_tag("pdp-quantity-input")
    adb("shell","input","keyevent",4);by_tag("preview-record-"+pid_in_fold)
    adb("shell","input","keyevent",4);home()
    record("PASS exact Home image -> selected item preview -> live PDP -> preview -> Home")

    if VIEWPORT=="compact":
        record("PASS guest compact Home: complete live price/MOQ visible in original fold, local backend")
        open_home_scanner()
        screenshot("14-compact-real-scanner")
        barcode_manual(products[0]["id"])
        by_tag("barcode-exact-product")
        has_text(products[0]["name"])
        screenshot("15-compact-exact-code-result")
        scan_result_expected(products[0])
        record("PASS compact reference Home scanner reaches a real catalog product and native buying options")
        sys.exit(0)
    record("PASS guest tall Home: complete actual price/MOQ in the physical 411dp first fold")
    # Two actual live category queries must never share the old generic cache
    # or silently convert fractional/bundle MOQ to integer/piece prices.
    fractional_catalog=fixture_product("Native QA Fractional Rice")
    bundle_catalog=fixture_product("Native QA Bundle Lot")
    assert fractional_catalog["category"]["id"]!=bundle_catalog["category"]["id"]
    category_catalog_for(fractional_catalog,"ন্যূনতম ০.২৫ কেজি")
    category_catalog_for(bundle_catalog,"ন্যূনতম ২ বান্ডিল","৳১০০ / বান্ডিল")
    record("PASS real distinct Home categories, exact fractional/bundle terms and return to Home")

    tap(by_tag("home-see-all"))
    by_tag("native-browse-catalog")
    first=visible_product_tag("catalog-product-")
    assert tag(first).removeprefix("catalog-product-") in product_by_id
    for _ in range(20):
        ids={tag(n).removeprefix("catalog-product-") for n in ui() if tag(n).startswith("catalog-product-")}
        if any(pid not in product_by_id for pid in ids): break
        swipe("down")
    else: raise AssertionError("See All stopped at first twenty products instead of real pagination")
    screenshot("03c-see-all-paginated")
    return_home()
    record("PASS See All uses actual paginated catalog, beyond first twenty products")
    tap(by_tag("home-search-action"))
    end=time.monotonic()+35
    while time.monotonic()<end and any(home_marker(n) for n in ui()): time.sleep(2)
    assert not any(home_marker(n) for n in ui()),"Header search action did not navigate"
    adb("shell","input","keyevent","4"); home()
    record("PASS five-tab Home search action and system Back")
    # Assert a product suggestion from the actual local catalogue before tapping.
    chosen=products[0]
    term=next((x for x in re.findall(r"[A-Za-z0-9]{3,}",chosen["name"])),None)
    assert term,"Fixture lacks a searchable word"
    tap(by_tag("home-search-input")); adb("shell","input","text",term)
    suggestion=wait(lambda n:tag(n).startswith("home-suggestion-product-"),"real live product suggestion")
    suggestion_id=tag(suggestion).removeprefix("home-suggestion-product-")
    screenshot("04-live-search"); tap(suggestion)
    scroll_to_tag("pdp-quantity-input"); screenshot("05-search-product-detail")
    record("PASS real live search suggestion opens native product detail")
    # Return through the existing tab; never place a live order or payment.
    return_home(); local_endpoint()
    login=api("/api/auth/login",body={"email":"buyer1@zylod.bd","password":os.environ["ZYLOD_DEMO_PASSWORD"]})
    assert login.get("success") and login.get("token"),"Disposable buyer login failed"
    token=login["token"]
    if os.environ.get("GITHUB_ACTIONS")=="true": print("::add-mask::"+token,flush=True)
    address=api("/api/addresses",token,{"label":"QA delivery","address_line1":"Disposable QA fixture","city":"Dhaka","postal_code":"1207","country":"Bangladesh","is_default":True})
    assert address.get("success"),"Disposable address fixture failed"
    # The debug-only receiver installs the real local login session. This tests
    # authenticated UI actions; it is not a claim that login UI was exercised.
    cmd="am broadcast -a com.zylod.wholesale.DEBUG_SET_SESSION -p "+PKG+" --es token "+shlex.quote(token)+" --es user_json "+shlex.quote(json.dumps(login["user"],separators=(",",":")))+" --es user_type buyer"
    adb("shell",cmd)
    adb("shell","am","force-stop",PKG); open_app(); home(); local_endpoint()
    has_text("Dhaka, Bangladesh"); time.sleep(4); screenshot("06-authenticated-home")
    record("PASS actual account default address in Home (disposable API login/debug session)")
    tap(by_tag("home-delivery-address"))
    has_text("Dhaka");tap(scroll_to_tag("home-area-addresses"))
    has_text("Shipping Address")
    has_text("Disposable QA fixture")
    screenshot("06b-real-delivery-address")
    return_home()
    record("PASS Home's delivery action opens the actual buyer address book")
    buyer_product=visible_product_tag("home-wish-")
    pid=tag(buyer_product).removeprefix("home-wish-")
    assert pid in product_by_id,"Wishlist card is not from the disposable catalog"
    local_endpoint()
    def saved():
        return any(x.get("productId")==pid for x in api("/api/wishlist?limit=50",token).get("data",[]))
    if saved():
        tap(buyer_product); wait_server(lambda:not saved(),"Existing saved product did not remove")
        buyer_product=by_tag("home-wish-"+pid)
    tap(buyer_product); wait_server(saved,"Wishlist mutation not persisted")
    screenshot("07-wishlist-saved")
    tap(by_tag("home-wish-"+pid)); wait_server(lambda:not saved(),"Wishlist removal not persisted")
    record("PASS Home heart adds and removes real wishlist data")
    local_endpoint()
    tap(by_tag("home-buy-"+pid)); scroll_to_tag("pdp-quantity-input"); screenshot("08-buying-options")
    record("PASS Home cart shortcut opens actual native buying options; no blind add-one")
    # UI cart addition is safe only for a sellable product without an arbitrary
    # variant choice. If variants exist, verify the selection is explicitly shown.
    detail=api("/api/products/"+quote(pid))["data"]
    if detail.get("variants"):
        record("INFO Product requires variant selection; PDP opened, no fabricated SKU or order")
    elif (detail.get("stockQuantity") or 0) >= (detail.get("moq") or 1):
        # Actual 1d8 device diagnostic proved the enabled tagged control
        # appeared after the old text/5-swipe loop's last gesture. Locate
        # the real button by its stable semantic identity in both directions.
        match=scroll_to_tag("pdp-add-to-cart")
        assert match.get("enabled")=="true", "Actual in-stock MOQ purchasing action disabled"
        # Add Cart is intentionally additive. Confirm what the actual server
        # already has, then require exactly the displayed MOQ delta (not a
        # guessed one-piece add or duplicate replay). Keep exact diagnostic
        # facts if the device/server disagree, without weakening the gate.
        existing=next((x for x in cart_lines(token) if x.get("productId")==pid and not x.get("variantId")),None)
        prior=Decimal(str(existing.get("quantity",0))) if existing else Decimal(0)
        minimum=Decimal(str(detail.get("moq") or 1))
        expected=prior+minimum
        assert Decimal(str(by_tag("pdp-quantity-input").get("text")))==minimum, "Native PDP actual quantity did not equal the selected listing MOQ"
        local_endpoint(); tap(match)
        def valid_cart():
            item=next((x for x in cart_lines(token) if x.get("productId")==pid and not x.get("variantId")),None)
            if item is None or Decimal(str(item.get("quantity",0)))!=expected or item.get("pricingIssue"): return False
            tiers=detail.get("priceTiers") or []
            price=next((t["pricePerUnit"] for t in tiers if Decimal(str(t["minQty"]))<=expected and (t.get("maxQty") is None or expected<=Decimal(str(t["maxQty"])))),detail["basePrice"])
            return item.get("unitPrice")==price
        try:
            wait_server(valid_cart,"MOQ cart line missing or invalid")
        except AssertionError:
            facts=[{k:x.get(k) for k in ("productId","variantId","quantity","unitPrice","pricingIssue")} for x in cart_lines(token)]
            record(f"DIAGNOSTIC actual server cart selected product {pid}, before {prior}, MOQ {minimum}, expected {expected}, rows={json.dumps(facts,separators=(',',':'))}")
            raise
        tap(by_tag("tab-cart")); by_tag("cart-title"); screenshot("09-cart")
        record("PASS native cart line persisted with exact MOQ delta, server total quantity and applicable price")
    else:
        record("INFO Selected fixture not in stock; buying-options navigation verified, add not attempted")

    # The fixture uses a true fractional MOQ and a specific variant override.
    return_home(); local_endpoint()
    fractional=fixture_product("Native QA Fractional Rice")
    frac_id=fractional["id"]
    variant=next(v for v in fractional["variants"] if v["variantValue"]=="QA Natural")
    assert fractional["moq"]==0.25 and variant["priceOverride"]==120
    search_product(fractional,"Native QA Fractional")
    assert scroll_to_tag("pdp-add-to-cart").get("enabled")=="false","Configurable listing allowed missing variant"
    # 021-02 drafts and cancellation keep the actual selection unset.
    tap(scroll_to_tag("pdp-open-variant-review"))
    by_tag("design-021-02-variant-review")
    tap(scroll_to_tag("pdp-review-option-"+variant["id"]))
    tap(by_tag("pdp-panel-back"))
    assert scroll_to_tag("pdp-add-to-cart").get("enabled")=="false","Cancelled variant review selected a product"
    tap(scroll_to_tag("pdp-open-variant-review"))
    tap(scroll_to_tag("pdp-review-option-"+variant["id"]))
    screenshot("021-02-exact-variant-review")
    tap(by_tag("pdp-panel-confirm"))
    actual_sku=scroll_to_tag("pdp-selected-sku")
    assert variant["sku"]=="NATIVE-QA-NATURAL" and variant["sku"] in label(actual_sku),"Native PDP did not show actual selected SKU before buying"
    verify_pdp_video_fixture(fractional)
    tap(scroll_to_tag("pdp-open-supplier-identity"))
    by_tag("design-021-03-supplier")
    actual_supplier=fractional["supplier"]
    has_text(actual_supplier["companyName"])
    by_tag("pdp-supplier-verification")
    wait(lambda n:tag(n)=="pdp-supplier-chat" and n.get("clickable")=="true",
         "Exact supplier user identity linked to chat",30)
    screenshot("021-03-real-supplier-identity")
    tap(by_tag("pdp-panel-confirm"))
    assert variant["sku"] in label(scroll_to_tag("pdp-selected-sku"))
    quantity_node=scroll_to_tag("pdp-quantity-input")
    assert "0.25" in label(quantity_node),"PDP rounded fractional MOQ"
    screenshot("10-fractional-minimum-and-variant")
    enter_exact(quantity_node,"0.31")
    issue=scroll_to_tag("pdp-quantity-issue")
    assert "Maximum order quantity" in label(issue) or "Only 0.3" in label(issue),"Above-cap input was not rejected"
    invalid=scroll_to_tag("pdp-add-to-cart")
    assert invalid.get("enabled")=="false","Invalid fractional quantity can be added"
    # The product quantity field is above the action row.
    swipe("up")
    qty=scroll_to_tag("pdp-quantity-input")
    enter_exact(qty,"0.25")
    # Verify the exact Buy Now handoff includes selected SKU plus unrounded
    # quantity; stop at the form, never submit an order/payment.
    adb("logcat","-c")
    tap(scroll_to_tag("pdp-buy-now"))
    end=time.monotonic()+25
    expected="pageId=buy-now query=productId="+frac_id+"&quantity=0.25&variantId="+variant["id"]
    while time.monotonic()<end:
        if expected in adb("logcat","-d","-s","ZylodDeepLink:I","*:S").decode(errors="ignore"): break
        time.sleep(2)
    else: raise AssertionError("Native Buy Now omitted the exact SKU or quantity")
    adb("shell","input","keyevent","4")
    # Back must return to the same real product without losing its selection.
    qty=scroll_to_tag("pdp-quantity-input")
    assert "0.25" in label(qty),"Back discarded exact quantity"
    local_endpoint()
    before_variant_cart=cart_lines(token)
    before_special_orders={x["id"] for x in api("/api/orders?limit=50",token)["data"]}
    bn_bulk=str.maketrans("০১২৩৪৫৬৭৮৯","0123456789")
    # 041 exact typed native bulk form and nonbinding separate supplier RFQ.
    tap(scroll_to_tag("pdp-bulk-order"))
    by_tag("design-041-bulk-order")
    has_text(fractional["name"])
    assert "0.25" in label(scroll_to_tag("design-041-01-bulk-quantity")).translate(bn_bulk)
    tap(by_tag("pdp-panel-confirm"))
    by_tag("design-041-02-bulk-review")
    assert "0.25" in label(scroll_to_tag("bulk-order-review-quantity-value")).translate(bn_bulk)
    assert "120" in label(scroll_to_tag("bulk-order-review-price-value")).translate(bn_bulk)
    screenshot("041-02-exact-bulk-price-review")
    tap(by_tag("pdp-panel-back"))
    assert cart_lines(token)==before_variant_cart, "Cancelled 041 bulk review added to cart"
    tap(scroll_to_tag("bulk-order-special-quote"))
    by_tag("design-041-03-bulk-enquiry")
    enter_exact(scroll_to_tag("bulk-rfq-quantity"),"0.40")
    enter_exact(scroll_to_tag("bulk-rfq-description"),"QA-bulk-special")
    tap(by_tag("pdp-panel-confirm"))
    by_tag("design-041-03-rfq-review")
    assert "0.4" in label(scroll_to_tag("bulk-rfq-review-quantity-value")).translate(bn_bulk)
    screenshot("041-03-real-nonbinding-rfq-review")
    tap(by_tag("pdp-panel-confirm"))
    by_tag("design-041-03-rfq-receipt")
    rfq_id=by_tag("bulk-rfq-receipt-id-value").get("text")
    assert rfq_id, "Native RFQ receipt omitted exact recorded ID"
    recorded_rfq=api("/api/rfq/"+rfq_id,token)["data"]
    assert recorded_rfq["productId"]==frac_id and recorded_rfq["requestedVariantId"]==variant["id"]
    assert recorded_rfq["quantity"]==.4 and recorded_rfq["unit"]=="kg" and recorded_rfq["description"]=="QA-bulk-special"
    assert recorded_rfq["requestedSku"]["variantSku"]==variant["sku"] and recorded_rfq["convertedOrderId"] is None
    assert cart_lines(token)==before_variant_cart and before_special_orders=={x["id"] for x in api("/api/orders?limit=50",token)["data"]}
    screenshot("041-03-actual-rfq-receipt")
    tap(by_tag("pdp-panel-back"))
    by_tag("design-041-bulk-order")
    # 042 exact unknown-code refusal and explicit separate SKU/name lines.
    tap(scroll_to_tag("bulk-order-quick"))
    by_tag("design-042-quick-order")
    enter_exact(scroll_to_tag("quick-search-input"),"QA-NO-SKU")
    tap(by_tag("quick-search"))
    by_tag("quick-error")
    enter_exact(scroll_to_tag("quick-search-input"),variant["sku"])
    enter_exact(scroll_to_tag("quick-search-quantity"),"0.25")
    tap(by_tag("quick-search"))
    by_tag("design-042-01-quick-choice")
    assert variant["sku"] in label(scroll_to_tag("quick-candidate-sku-value"))
    screenshot("042-01-real-exact-sku")
    tap(by_tag("pdp-panel-confirm"))
    tap(scroll_to_tag("quick-mode-name"))
    enter_exact(scroll_to_tag("quick-search-input"),"Native%sQA%sBundle")
    tap(by_tag("quick-search"))
    quick_bundle=fixture_product("Native QA Bundle Lot")
    tap(scroll_to_tag("quick-name-select-"+quick_bundle["id"]))
    by_tag("design-042-01-quick-choice")
    has_text(quick_bundle["name"])
    tap(by_tag("pdp-panel-confirm"))
    tap(by_tag("pdp-panel-confirm"))
    by_tag("design-042-02-quick-review")
    assert "2" in label(scroll_to_tag("quick-review-count-value")).translate(bn_bulk)
    assert variant["sku"] in label(scroll_to_tag("quick-review-0-sku-value"))
    assert "0.25" in label(scroll_to_tag("quick-review-0-quantity-value")).translate(bn_bulk)
    assert "2" in label(scroll_to_tag("quick-review-1-quantity-value")).translate(bn_bulk)
    screenshot("042-02-real-separate-quick-lines")
    tap(by_tag("pdp-panel-back"))
    assert cart_lines(token)==before_variant_cart, "Cancelled native quick order review mutated actual cart"
    tap(by_tag("pdp-panel-back"))
    by_tag("design-041-bulk-order")
    tap(by_tag("pdp-panel-back"))
    # 037 actual anchor, selector, per-option quantity and reviewed total.
    # Cancel leaves the original cart exactly unchanged; actual partial
    # acceptance/lost-response protocol is verified by focused backend tests.
    tap(scroll_to_tag("pdp-buy-together"))
    by_tag("design-037-companions")
    has_text(fractional["name"])
    tap(scroll_to_tag("companion-open-selection"))
    by_tag("design-037-01-selection")
    tap(scroll_to_tag("companion-select-"+frac_id))
    screenshot("037-01-real-companion-selection")
    tap(by_tag("pdp-panel-confirm"))
    tap(scroll_to_tag("companion-option-"+variant["id"]))
    assert scroll_to_tag("companion-price-"+frac_id) is not None
    tap(by_tag("pdp-panel-confirm"))
    by_tag("design-037-02-review")
    bn_companion=str.maketrans("০১২৩৪৫৬৭৮৯","0123456789")
    assert "0.25" in label(scroll_to_tag("companion-review-quantity-"+frac_id+"-value")).translate(bn_companion)
    assert "120" in label(scroll_to_tag("companion-review-price-"+frac_id+"-value")).translate(bn_companion)
    screenshot("037-02-real-companion-review")
    tap(by_tag("pdp-panel-back"))
    tap(by_tag("pdp-panel-back"))
    assert cart_lines(token)==before_variant_cart, "Cancelled companion review wrote to the cart"
    tap(scroll_to_tag("pdp-all-variants"))
    by_tag("design-038-variants")
    has_text(fractional["name"])
    tap(scroll_to_tag("variants-choose"))
    by_tag("design-038-01-options")
    tap(scroll_to_tag("variants-option-"+variant["id"]))
    screenshot("038-01-real-variant-options")
    tap(by_tag("pdp-panel-back"))
    assert variant["variantValue"] in label(scroll_to_tag("variants-selected-value")), "Canceled selection changed original option"
    tap(scroll_to_tag("variants-choose"))
    tap(scroll_to_tag("variants-option-"+variant["id"]))
    tap(by_tag("pdp-panel-confirm"))
    assert variant["variantValue"] in label(scroll_to_tag("variants-selected-value"))
    tap(by_tag("pdp-panel-confirm"))
    by_tag("design-038-03-review")
    bn_decimal=str.maketrans("০১২৩৪৫৬৭৮৯","0123456789")
    assert "0.25" in label(scroll_to_tag("variants-review-quantity-value")).translate(bn_decimal)
    assert "120" in label(scroll_to_tag("variants-review-price-value")).translate(bn_decimal)
    screenshot("038-03-real-wholesale-variant-review")
    tap(by_tag("pdp-panel-back"))
    assert cart_lines(token)==before_variant_cart, "Cancelled variant review wrote to the cart"
    tap(by_tag("pdp-panel-confirm"))
    by_tag("design-038-03-review")
    tap(by_tag("pdp-panel-confirm"))
    def fractional_line():
        return next((x for x in cart_lines(token) if x.get("productId")==frac_id and x.get("variantId")==variant["id"]),None)
    def frac_ok(quantity):
        x=fractional_line()
        return x is not None and x.get("quantity")==quantity and x.get("unitPrice")==120 and not x.get("pricingIssue")
    wait_server(lambda:frac_ok(0.25),"Exact fractional variant cart line was not persisted")
    record("PASS native 038 real selection/cancel/review/confirm; exact 0.25kg MOQ/cart, above-cap rejected, variant price override, exact Buy Now SKU/quantity and Back")
    tap(scroll_to_tag("variants-cart-receipt"))
    by_tag("design-040-01-confirmed")
    has_text(fractional["name"])
    assert "0.25" in label(scroll_to_tag("cart-confirmation-quantity-value")).translate(bn_decimal)
    assert variant["sku"] in label(scroll_to_tag("cart-confirmation-sku-value"))
    by_tag("cart-confirmation-id")
    assert fractional_line()["id"] in label(scroll_to_tag("cart-confirmation-returned-item-value")), "040 immutable receipt omitted the actual server returned cartItemId"
    screenshot("040-01-exact-cart-add-receipt")
    tap(by_tag("pdp-panel-confirm")); by_tag("cart-title")
    item_id=fractional_line()["id"]
    before_save_review=cart_lines(token)
    tap(scroll_to_tag("cart-remove-"+item_id))
    by_tag("design-039-02-remove-review")
    screenshot("039-02-exact-remove-review")
    tap(by_tag("cart-save-preview"))
    by_tag("design-039-02-save-review")
    assert "0.25" in label(scroll_to_tag("cart-save-quantity-value")).translate(bn_decimal)
    screenshot("039-02-actual-save-for-later-review")
    tap(by_tag("pdp-panel-back"))
    assert cart_lines(token)==before_save_review, "Cancelled save-for-later preview mutated cart"
    tap(scroll_to_tag("cart-quantity-edit-"+item_id))
    enter_exact(by_tag("cart-quantity-input"),"0.26")
    tap(by_tag("cart-quantity-apply"))
    by_tag("design-039-01-quantity-review")
    assert "0.25" in label(scroll_to_tag("cart-quantity-review-before-value")).translate(bn_decimal)
    assert "0.26" in label(scroll_to_tag("cart-quantity-review-target-value")).translate(bn_decimal)
    assert "120" in label(scroll_to_tag("cart-quantity-review-price-value")).translate(bn_decimal)
    assert frac_ok(0.25), "Preview changed quantity before explicit confirmation"
    screenshot("039-01-exact-quantity-review")
    tap(by_tag("pdp-panel-back"))
    assert frac_ok(0.25), "Canceled exact quantity review mutated cart"
    tap(scroll_to_tag("cart-quantity-edit-"+item_id))
    enter_exact(by_tag("cart-quantity-input"),"0.26")
    tap(by_tag("cart-quantity-apply"))
    by_tag("design-039-01-quantity-review")
    tap(by_tag("pdp-panel-confirm"))
    wait_server(lambda:frac_ok(0.26),"Cart edit rounded or changed the variant price")
    scroll_to_tag("cart-quantity-receipt")
    time.sleep(2); screenshot("11-fractional-cart-edited")
    record("PASS native cart preserves 0.26kg and exact server-resolved variant price")
    return_home(); local_endpoint()
    bundle=fixture_product("Native QA Bundle Lot")
    assert bundle["bundleSize"]==50 and bundle["moq"]==2
    search_product(bundle,"Native QA Bundle")
    basis=scroll_to_tag("pdp-bundle-basis")
    assert "৫০" in label(basis) and "পিস" in label(basis),"Actual bundle basis lost or mislabeled"
    qty=scroll_to_tag("pdp-quantity-input")
    assert "2" in label(qty),"Bundle MOQ not shown in purchasing units"
    screenshot("12-bundle-buying-options")
    # Actual 021-04: server tier changes AFTER PDP was reviewed, before a
    # single device tap. No cart line until the new quote is explicitly seen.
    assert not any(x.get("productId")==bundle["id"] for x in cart_lines(token))
    def ids():return {x["id"] for x in api("/api/orders?limit=50",token)["data"]}
    before_orders=ids()
    reprice_disposable_pdp_bundle(bundle,100,101)
    tap(by_tag("pdp-add-to-cart"))
    by_tag("design-021-04-price-review")
    assert "১০০" in label(by_tag("pdp-old-reviewed-price-value"))
    assert "১০১" in label(by_tag("pdp-current-reviewed-price-value"))
    assert not any(x.get("productId")==bundle["id"] for x in cart_lines(token)) and ids()==before_orders
    screenshot("021-04-real-price-changed")
    tap(by_tag("pdp-panel-confirm"))
    # Restore the original fixture terms, requiring another explicit review.
    reprice_disposable_pdp_bundle(bundle,101,100)
    tap(by_tag("pdp-add-to-cart"))
    by_tag("design-021-04-price-review")
    assert "১০১" in label(by_tag("pdp-old-reviewed-price-value")) and "১০০" in label(by_tag("pdp-current-reviewed-price-value"))
    assert not any(x.get("productId")==bundle["id"] for x in cart_lines(token)) and ids()==before_orders
    tap(by_tag("pdp-panel-confirm"))
    tap(by_tag("pdp-add-to-cart"))
    record("PASS native PDP real reviewed-price drift rejected without cart/order changes, twice explicitly reviewed current pack price")
    def bundle_ok():
        return any(x.get("productId")==bundle["id"] and x.get("quantity")==2 and x.get("unitPrice")==100 and not x.get("pricingIssue") for x in cart_lines(token))
    wait_server(bundle_ok,"Two purchase bundles were not added at their applicable tier")
    tap(by_tag("tab-cart")); by_tag("cart-title")
    has_text("প্রতি প্যাকে ৫০ পিস"); screenshot("13-bundle-cart")
    record("PASS bundle of 50 pieces is priced per purchase bundle; exactly 2 bundles persisted at tier price")

    return_home()
    tap(by_tag("home-wholesale-menu"))
    has_text("বাল্ক অর্ডার"); has_text("দরপত্রের অনুরোধ")
    tap(has_text("পাইকারি পণ্য দেখুন"))
    by_tag("native-browse-catalog")
    visible_product_tag("catalog-product-")
    return_home()
    record("PASS real Wholesale menu routes to actual catalog; bulk/RFQ entries retained")
    hero=visible_product_tag("home-hero-")
    tap(hero);tap(scroll_to_tag("home-banner-continue"))
    by_tag("native-browse-catalog")
    visible_product_tag("catalog-product-")
    return_home()
    record("PASS actual editorial Shop Now banner opens the genuine catalog")
    tap(by_tag("tab-deals"))
    has_text("Hot Deals")
    has_text("No flash deals live right now")
    screenshot("13b-real-paused-deals")
    return_home()
    tap(by_tag("tab-categories"))
    actual_category=api("/api/categories")["data"][0]["name"]
    has_text(actual_category)
    return_home()
    tap(by_tag("tab-profile"))
    has_text("My Orders")
    screenshot("13c-real-profile-tab")
    return_home()
    record("PASS actual five-tab Home/Categories/Deals/Cart/Profile navigation, honest paused offers and account")

    # Actual Home scanner, exact SKU lookup and native PDP selected variant.
    # The camera hardware is absent in CI; exercise its real Activity and
    # honest fallback without pretending a physical camera decoded anything.
    open_home_scanner()
    screenshot("14-tall-real-scanner")
    adb("shell","pm","grant",PKG,"android.permission.CAMERA")
    adb("logcat","-c")
    tap(by_tag("barcode-camera"))
    end=time.monotonic()+35
    while time.monotonic()<end:
        log=adb("logcat","-d","-s","ActivityTaskManager:I","*:S").decode(errors="replace")
        if "BarcodeScannerActivity" in log: break
        time.sleep(1)
    else: raise AssertionError("Home scanner did not launch the real CameraX activity")
    foreground=adb("shell","dumpsys","activity","activities").decode(errors="replace")
    if any("BarcodeScannerActivity" in line for line in foreground.splitlines() if
           "mResumedActivity" in line or "topResumedActivity" in line):
        adb("shell","input","keyevent","4")
    by_tag("barcode-manual-code")
    record("PASS real CameraX scanner activity invoked; CI no-camera/cancel returns to manual fallback")

    # Exact variant SKU is a real seeded product lookup, not a fabricated
    # query/deep link. Partial code must not resolve another product.
    sku=variant["sku"]
    assert sku and api("/api/search/barcode?code="+quote(sku))["match"]["variantId"]==variant["id"]
    barcode_manual(sku)
    by_tag("barcode-exact-product")
    screenshot("15-tall-exact-variant-result")
    scan_result_expected(fractional,variant)
    screenshot("16-scanned-exact-native-pdp")
    record("PASS exact scanned variant lookup preserves real 0.25kg MOQ, ৳120 variant price and selected native PDP SKU")
    open_home_scanner()
    barcode_manual(sku[:-1])
    by_tag("barcode-not-found")
    screenshot("17-no-exact-scan-match")
    record("PASS partial barcode is an honest no-match, not an arbitrary product")
    open_home_scanner()
    scan_local_qr_photo(sku)
    has_text(fractional["name"])
    has_text(variant["variantValue"])
    screenshot("18-local-photo-qr-result")
    scan_result_expected(fractional,variant)
    record("PASS actual Android document picker and local ML Kit QR photo decode preserve exact catalog variant identity")
    verify_complete_category_directory()
    verify_withdrawn_listing_refresh(token, fractional, variant)
    verify_native_selected_checkout(token, fractional, bundle, address["data"]["id"])
    record("One explicitly authorized disposable synthetic unpaid checkout; no live order or external payment was created.")
except Exception as exc:
    def safe(text):
        for key in ("ZYLOD_DEMO_PASSWORD","ADMIN_BOOTSTRAP_SECRET"):
            secret=os.environ.get(key)
            if secret: text=text.replace(secret,"[redacted]")
        return re.sub(r"eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+","[redacted]",text)
    try:
        screenshot("failure-diagnostic-"+VIEWPORT)
        try: ui()
        except AssertionError: pass  # preserve the exact unexpected ANR XML
        (OUT/("failure-ui-"+VIEWPORT+".xml")).write_text(safe(LAST_UI.decode(errors="replace")))
        foreground=adb("shell","dumpsys","activity","activities").decode(errors="replace")
        (OUT/("failure-foreground-"+VIEWPORT+".txt")).write_text(safe("\n".join(line for line in foreground.splitlines()
            if "mResumedActivity" in line or "topResumedActivity" in line)))
        errors=adb("logcat","-d","-s","AndroidRuntime:E","*:S").decode(errors="replace")
        (OUT/("failure-app-runtime-"+VIEWPORT+".txt")).write_text(safe(errors[-10000:]))
        record("FAIL "+safe(str(exc)))
    except Exception: pass
    raise
finally:
    try:adb("shell","wm","size","reset");adb("shell","wm","density","reset")
    except Exception:pass
