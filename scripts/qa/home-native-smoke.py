#!/usr/bin/env python3
"""Real debug APK + disposable local marketplace only; no order/payment actions."""
import json, os, pathlib, re, shlex, struct, subprocess, sys, time
from urllib.request import Request, urlopen
from urllib.parse import quote
import xml.etree.ElementTree as ET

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
    has_text("Trending Products")
def swipe(direction):
    x=str(VIEW_W//2)
    high,low=str(int(VIEW_H*.76)),str(int(VIEW_H*.31))
    start,end=(high,low) if direction=="down" else (low,high)
    adb("shell","input","swipe",x,start,x,end,"420"); time.sleep(1.2)
def onboarding_button(text):
    for _ in range(3):
        nodes=ui()
        exact=next((n for n in nodes if n.get("clickable")=="true" and
                    (n.get("text")==text or n.get("content-desc")==text)),None)
        if exact is not None: return exact
        # The child text can be unmerged on older Compose/accessibility builds.
        exact=next((n for n in nodes if n.get("text")==text),None)
        if exact is not None: return exact
        swipe("down")
    return has_text(text,30)
def first_run_home():
    initial=wait(lambda n:home_marker(n) or "Source Global" in label(n) or
                 n.get("text") in ("Next","Skip","Continue as guest"),"native Home or actual onboarding",240)
    if home_marker(initial): return
    has_text("Source Global")
    screenshot("00a-onboarding-"+VIEWPORT+"-source")
    tap(onboarding_button("Next"))
    has_text("Trade Securely")
    tap(onboarding_button("Next"))
    has_text("Scale Faster")
    for action in ("Get Started","Create buyer account","Sign in"):
        onboarding_button(action)
    # Both final actions use the real guest callback; the primary final CTA
    # is present in the actual device hierarchy on both physical sizes.
    # Do not depend on a localized/stale secondary label to enter Home.
    wait(lambda n:tag(n)=="welcome-guest" or n.get("text") in
         ("Continue as guest","Skip"),"real guest onboarding action",30)
    screenshot("00b-onboarding-"+VIEWPORT+"-account-actions")
    tap(onboarding_button("Get Started"))
    record("PASS three actual onboarding stages and account/guest actions reachable on "+VIEWPORT+" viewport")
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
            n=next((n for n in ui() if tag(n)==name),None)
            if n is not None: return n
            swipe(direction)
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
        if pb[3]-pb[1]>=28 and mb[3]-mb[1]>=24 and max(pb[3],mb[3])<=ceiling and "MOQ:" in label(minimum):
            return pid
    raise AssertionError("Initial Home fold does not expose a complete actual price and MOQ")

def assert_reference_hit_target(node):
    x1,y1,x2,y2=map(int,re.findall(r"\d+",node.get("bounds","")))
    # Real physical density is asserted by screen(); allow only the two-pixel
    # integer rounding margin, not a visibly shrunk control's own bounds.
    minimum=round(44*(480 if VIEWPORT=="compact" else 420)/160)-2
    assert x2-x1>=minimum and y2-y1>=minimum, "Reference hit target below 44dp: "+tag(node)

def assert_reference_home_targets(pid):
    for name in ("home-search-action","home-delivery-address","home-wholesale-menu","home-scan-action","home-wish-"+pid,"home-buy-"+pid):
        assert_reference_hit_target(by_tag(name,20))
    record("PASS reference Home's actual header, scan, wishlist and buying controls retain 44dp hit targets")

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
        tap(by_tag("home-category-more"))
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
    tap(by_tag("home-category-more"))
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
    category_catalog_for(fractional_catalog,"MOQ: 0.25 kg")
    category_catalog_for(bundle_catalog,"MOQ: 2 bundles","৳100 / bundle")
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
        local_endpoint(); tap(match)
        def valid_cart():
            data=api("/api/cart",token).get("data",{})
            items=[item for group in data.get("suppliers",[]) for item in group.get("items",[])] if isinstance(data,dict) else []
            return any(x.get("productId")==pid and float(x.get("quantity",0))==float(detail.get("moq") or 1) and not x.get("pricingIssue") for x in items)
        wait_server(valid_cart,"MOQ cart line missing or invalid")
        tap(by_tag("tab-cart")); has_text("Your Cart"); screenshot("09-cart")
        record("PASS native cart line persisted at MOQ with server pricing")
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
    tap(scroll_to_tag("pdp-variant-"+variant["id"]))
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
    tap(scroll_to_tag("pdp-add-to-cart"))
    def fractional_line():
        return next((x for x in cart_lines(token) if x.get("productId")==frac_id and x.get("variantId")==variant["id"]),None)
    def frac_ok(quantity):
        x=fractional_line()
        return x is not None and x.get("quantity")==quantity and x.get("unitPrice")==120 and not x.get("pricingIssue")
    wait_server(lambda:frac_ok(0.25),"Exact fractional variant cart line was not persisted")
    record("PASS exact 0.25kg MOQ, variant required, above-cap rejected, variant price override, exact Buy Now SKU/quantity and Back")
    tap(by_tag("tab-cart")); has_text("Your Cart")
    item_id=fractional_line()["id"]
    tap(scroll_to_tag("cart-quantity-edit-"+item_id))
    enter_exact(by_tag("cart-quantity-input"),"0.26")
    tap(by_tag("cart-quantity-apply"))
    wait_server(lambda:frac_ok(0.26),"Cart edit rounded or changed the variant price")
    time.sleep(2); screenshot("11-fractional-cart-edited")
    record("PASS native cart preserves 0.26kg and exact server-resolved variant price")
    return_home(); local_endpoint()
    bundle=fixture_product("Native QA Bundle Lot")
    assert bundle["bundleSize"]==50 and bundle["moq"]==2
    search_product(bundle,"Native QA Bundle")
    if not any("Bundle of 50" in label(n) for n in ui()):
        swipe("up")
        has_text("Bundle of 50",30)
    qty=scroll_to_tag("pdp-quantity-input")
    assert "2" in label(qty),"Bundle MOQ not shown in purchasing units"
    screenshot("12-bundle-buying-options")
    tap(scroll_to_tag("pdp-add-to-cart"))
    def bundle_ok():
        return any(x.get("productId")==bundle["id"] and x.get("quantity")==2 and x.get("unitPrice")==100 and not x.get("pricingIssue") for x in cart_lines(token))
    wait_server(bundle_ok,"Two purchase bundles were not added at their applicable tier")
    tap(by_tag("tab-cart")); has_text("Your Cart")
    has_text("Bundle of 50"); screenshot("13-bundle-cart")
    record("PASS bundle of 50 pieces is priced per purchase bundle; exactly 2 bundles persisted at tier price")

    return_home()
    tap(by_tag("home-wholesale-menu"))
    has_text("Bulk orders"); has_text("Request a quote")
    tap(has_text("Browse wholesale"))
    by_tag("native-browse-catalog")
    visible_product_tag("catalog-product-")
    return_home()
    record("PASS real Wholesale menu routes to actual catalog; bulk/RFQ entries retained")
    hero=visible_product_tag("home-hero-")
    tap(hero)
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
    record("No live order or payment was created.")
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
