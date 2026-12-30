#!/usr/bin/env python3
"""Exact native buyer RFQ award/conversion on a new, disposable marketplace.

No real account, payment, external network, or release. The API preflight
option independently checks the same synthetic fixture on a copied DB.
"""
import argparse, json, os, pathlib, re, shlex, struct, subprocess, sys, time
from decimal import Decimal
from urllib.error import HTTPError
from urllib.parse import quote, urlsplit
from urllib.request import Request, urlopen
import xml.etree.ElementTree as ET

args=argparse.ArgumentParser()
args.add_argument("--api-preflight",action="store_true")
args.add_argument("--order-records",action="store_true",help="Use an isolated real RFQ order fixture for independent buyer/seller records device acceptance.")
opts=args.parse_args()
BASE=os.environ.get("ZYLOD_RFQ_QA_BASE","http://127.0.0.1:3000")
assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1"
endpoint=urlsplit(BASE)
assert endpoint.scheme=="http" and endpoint.hostname=="127.0.0.1" and not endpoint.path and not endpoint.query and not endpoint.username
if not opts.api_preflight: assert BASE=="http://127.0.0.1:3000"
PKG="com.zylod.wholesale.debug"
ACTIVITY=PKG+"/com.zylod.wholesale.NativeMainActivity"
OUT=pathlib.Path(os.environ.get("ZYLOD_RFQ_QA_OUT","rfq-evidence"))
OUT.mkdir(parents=True,exist_ok=True)
LAST_UI=b""
VIEW_W,VIEW_H=1080,2400
tokens=[]
def record(s):
    print(s,flush=True)
    with (OUT/"verified.txt").open("a") as f:f.write(s+"\n")
def api(path,token=None,body=None,method=None,status=200):
    assert path.startswith("/api/")
    headers={"Content-Type":"application/json"}
    if token:headers["Authorization"]="Bearer "+token
    req=Request(BASE+path,headers=headers,method=method,data=json.dumps(body).encode() if body is not None else None)
    try:
        with urlopen(req,timeout=80) as r:actual=r.status;data=json.load(r)
    except HTTPError as e:actual=e.code;data=json.load(e)
    assert actual==status,(method or ("POST" if body is not None else "GET"),path,actual,status,data.get("error"))
    if status<400: assert data.get("success"),(path,data.get("error"))
    return data
def login(email):
    data=api("/api/auth/login",body={"email":email,"password":os.environ["ZYLOD_DEMO_PASSWORD"]})
    assert data["token"] and data["user"]["id"]
    tokens.append(data["token"])
    if os.environ.get("GITHUB_ACTIONS")=="true":print("::add-mask::"+data["token"],flush=True)
    return data
def find_product(name):
    products=api("/api/products?search="+quote(name)+"&limit=30")["data"]
    product=next((p for p in products if p["name"]==name),None)
    assert product,"Real seeded listing missing: "+name
    return api("/api/products/"+quote(product["id"]))["data"]
def detail(buyer,id):
    return api("/api/rfq/"+id,buyer)["data"]
def purchase_rows(buyer):
    return api("/api/orders?limit=50",buyer)["data"]
def order_ids(buyer):
    return {r["id"] for r in purchase_rows(buyer)}
def qpath(r):return "/api/supplier/rfqs/"+r["id"]+"/quote"
def current_quote(buyer,r,qid):
    return next(q for q in detail(buyer,r["id"])["quotes"] if q["id"]==qid)
def d(x):return Decimal(str(x))
def prepare():
    buyer=login("buyer1@zylod.bd")
    supplier=login("bengal.agro@zylod.bd")
    b,s=buyer["token"],supplier["token"]
    a=api("/api/addresses",b,{"label":"RFQ QA default","address_line1":"Disposable QA default address","city":"Dhaka","postal_code":"1207","country":"Bangladesh","is_default":True},status=201)["data"]
    selected=api("/api/addresses",b,{"label":"RFQ QA selected destination","address_line1":"Disposable RFQ selected address","city":"Dhaka","postal_code":"1208","country":"Bangladesh","is_default":False},status=201)["data"]
    assert a["id"]!=selected["id"]
    addresses=api("/api/addresses",b)["data"]
    assert any(x["id"]==selected["id"] and not x["isDefault"] for x in addresses)
    variant_product=find_product("Native QA Fractional Rice")
    variant=next(v for v in variant_product["variants"] if v["variantValue"]=="QA Standard")
    pid,vid=variant_product["id"],variant["id"]
    assert d(variant["stockQuantity"])>=Decimal(".25")
    single=api("/api/rfq",b,{"title":"Native QA single exact variant","description":"Disposable exact fraction and variant review.","productId":pid,"variantId":vid,"quantity":.25,"unit":"kg"},status=201)["data"]
    q=api(qpath(single),s,{"offeredProductId":pid,"offeredVariantId":vid,"pricePerUnit":112.20,"deliveryDays":4,"message":"First exact option quote."},status=201)["data"]
    assert q["offerMode"]=="sku" and q["offer"]["variantId"]==vid and q["offer"]["quantity"]==.25 and d(q["totalPrice"])==Decimal("28.05")
    p1=find_product("Premium Basmati Rice — 50kg Bag")
    p2=find_product("Aromatic Kataribhog Rice — 25kg")
    assert all(not p.get("variants") and p["unit"]=="pcs" for p in (p1,p2))
    basket=api("/api/rfq",b,{"title":"Native QA complete two-line basket","description":"Same real supplier, each selected SKU and price.","basketLines":[{"productId":p1["id"],"quantity":10,"unit":"pcs"},{"productId":p2["id"],"quantity":20,"unit":"pcs"}]},status=201)["data"]
    prices={p1["id"]:Decimal("3850.25"),p2["id"]:Decimal("2410.75")}
    lines=[{"requestItemId":i["id"],"pricePerUnit":float(prices[i["requestedSku"]["productId"]])} for i in basket["items"]]
    bq=api(qpath(basket),s,{"lines":lines,"deliveryDays":7,"message":"One complete two-line basket."},status=201)["data"]
    assert bq["offerMode"]=="basket" and len(bq["lines"])==2 and d(bq["totalPrice"])==Decimal("86717.50")
    inquiry=api("/api/rfq",b,{"title":"Native QA inquiry only","description":"No orderable SKU agreed; this is a non-binding sourcing inquiry.","quantity":5,"unit":"pcs"},status=201)["data"]
    iq=api(qpath(inquiry),s,{"offeredProductId":None,"pricePerUnit":100,"deliveryDays":3,"message":"Inquiry only, no SKU selected."},status=201)["data"]
    assert iq["offerMode"]=="inquiry" and iq["offer"] is None
    green=login("green.jute@zylod.bd")["token"]
    pack=find_product("Native QA Bundle Lot")
    plain=find_product("Heavy Duty Jute Gunny Bags")
    assert pack["bundleSize"]>1 and pack["unit"]=="pcs" and not pack.get("variants")
    assert plain["unit"]=="pcs" and not plain.get("variants")
    sourcing=api("/api/rfq",b,{"title":"Native QA sourcing basket exact pack","description":"Two real offered catalog SKUs, one measured bundle.",
        "sourcingLines":[{"productName":"Packaging lot","specifications":"Exact measured pack from supplier","quantity":2,"unit":"bundle","baseUnit":"pcs","bundleSize":pack["bundleSize"]},
        {"productName":"Heavy duty jute sacks","specifications":"Actual same-supplier plain purchase unit","quantity":500,"unit":"pcs","baseUnit":"pcs","bundleSize":None}]},status=201)["data"]
    sourcing_prices=[]
    for i in sourcing["items"]:
        offered=pack if i["unit"]=="bundle" else plain
        sourcing_prices.append({"requestItemId":i["id"],"offeredProductId":offered["id"],"pricePerUnit":105.25 if i["unit"]=="bundle" else 60.50})
    sq=api(qpath(sourcing),green,{"lines":sourcing_prices,"deliveryDays":6,"message":"Exact whole sourcing basket with measured pack."},status=201)["data"]
    assert sq["offerMode"]=="basket" and len(sq["lines"])==2 and d(sq["totalPrice"])==Decimal("30460.50")
    assert any(x["bundleSize"]==pack["bundleSize"] and x["unit"]=="bundle" for x in sq["lines"])
    # Actual GET wire projections; nothing from a real account or production.
    projections={key:detail(b,rfq["id"]) for key,rfq in (("single",single),("basket",basket),("inquiry",inquiry),("sourcing",sourcing))}
    (OUT/"actual-rfq-fixture.json").write_text(json.dumps(projections,ensure_ascii=False))
    record("PASS actual own non-default address; exact variant, catalog and sourcing baskets, measured pack, inquiry-only quotes from real handlers")
    return buyer,s,selected["id"],single,q,basket,bq,inquiry,iq,variant["sku"],sourcing,sq
def revise(s,single,q):
    o=q["offer"]
    updated=api(qpath(single),s,{"offeredProductId":o["productId"],"offeredVariantId":o["variantId"],"pricePerUnit":116.20,"deliveryDays":5,"message":"Revised exact option quote.","expectedRevision":q["revision"]},status=201)["data"]
    assert updated["id"]==q["id"] and updated["revision"]==q["revision"]+1 and d(updated["totalPrice"])==Decimal("29.05")
    return updated
def check_order(b,rfq,expected,address_id,before):
    actual=detail(b,rfq["id"])
    order_id=actual["convertedOrderId"]
    assert order_id and actual["convertedOrderNumber"]
    assert order_ids(b)-before=={order_id}
    order=api("/api/orders/"+order_id,b)["data"]
    assert order["paymentStatus"]=="unpaid" and d(order["totalAmount"])==d(expected["totalPrice"])
    assert order["shippingAddress"]["id"]==address_id and "Disposable RFQ selected address" in order["shippingAddress"]["addressLine1"]
    assert len(order["subOrders"])==1
    sub=order["subOrders"][0]
    assert sub["shippingCost"] is None and d(sub["subtotal"])==d(expected["totalPrice"])
    actual_lines={x["productId"]:(x["variant"]["id"] if x.get("variant") else None,d(x["quantity"]),d(x["unitPrice"]),d(x["totalPrice"])) for x in sub["items"]}
    expected_lines={x["productId"]:(x["variantId"],d(x["quantity"]),d(x["pricePerUnit"]),d(x["totalPrice"])) for x in (expected.get("lines") or [expected["offer"]])}
    assert len(sub["items"])==len(expected_lines) and actual_lines==expected_lines
    source=order["procurement"]
    assert source["evidence"]=="verified_at_conversion" and source["request"]["id"]==rfq["id"]
    assert source["quote"]["id"]==expected["id"] and source["quote"]["revision"]==expected["revision"]
    recorded={x["offer"]["productId"]:x["offer"] for x in source["lines"]}
    assert recorded=={x["productId"]:x for x in (expected.get("lines") or [expected["offer"]])}
    record("PASS "+rfq["title"]+": one actual unpaid order "+actual["convertedOrderNumber"]+", selected owned address, no quoted shipping charge, exact agreed lines and amount")
    return actual
def fixture_preflight(b,s,address,single,q,basket,bq,inquiry,iq,sourcing,sq):
    before=order_ids(b)
    updated=revise(s,single,q)
    award_path="/api/rfq/"+single["id"]+"/quotes/"+q["id"]
    api(award_path,b,{"action":"accept","expectedRevision":q["revision"]},method="PATCH",status=409)
    assert current_quote(b,single,q["id"])["status"]=="pending" and order_ids(b)==before
    api(award_path,b,{"action":"accept","expectedRevision":updated["revision"]},method="PATCH")
    assert order_ids(b)==before
    convert="/api/rfq/"+single["id"]+"/convert-order"
    api(convert,b,{"shippingAddressId":address,"shippingAgreedSeparately":False},status=400)
    assert order_ids(b)==before
    api(convert,b,{"shippingAddressId":address,"shippingAgreedSeparately":True},status=201)
    check_order(b,single,updated,address,before)
    api(convert,b,{"shippingAddressId":address,"shippingAgreedSeparately":True},status=409)
    before=order_ids(b)
    api("/api/rfq/"+basket["id"]+"/quotes/"+bq["id"],b,{"action":"accept","expectedRevision":bq["revision"]},method="PATCH")
    api("/api/rfq/"+basket["id"]+"/convert-order",b,{"shippingAddressId":address,"shippingAgreedSeparately":True},status=201)
    check_order(b,basket,bq,address,before)
    before=order_ids(b)
    api("/api/rfq/"+inquiry["id"]+"/quotes/"+iq["id"],b,{"action":"accept","expectedRevision":iq["revision"]},method="PATCH")
    api("/api/rfq/"+inquiry["id"]+"/convert-order",b,{"shippingAddressId":address,"shippingAgreedSeparately":True},status=409)
    assert not detail(b,inquiry["id"])["convertedOrderId"] and order_ids(b)==before
    before=order_ids(b)
    api("/api/rfq/"+sourcing["id"]+"/quotes/"+sq["id"],b,{"action":"accept","expectedRevision":sq["revision"]},method="PATCH")
    api("/api/rfq/"+sourcing["id"]+"/convert-order",b,{"shippingAddressId":address,"shippingAgreedSeparately":True},status=201)
    check_order(b,sourcing,sq,address,before)
    record("PASS isolated current API stale revision, separate shipping, once-only conversion, exact catalog/sourcing baskets and inquiry-only nonconversion")

# Same proven physical device and accessibility primitives as Home QA.
VIEWPORT="tall"
LAUNCHER_ANR_COUNT=0
PIXEL_LAUNCHER="com.google.android.apps.nexuslauncher"
def adb(*args,timeout=35):
    return subprocess.check_output(["adb",*args],timeout=timeout,stderr=subprocess.DEVNULL)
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
def wait_server(pred,name,seconds=45):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        if pred(): return
        time.sleep(2)
    raise AssertionError(name)

def region_bounds(name):
    n=next((n for n in ui() if tag(n)==name and n.get("scrollable")=="true"),None)
    if n is None:
        n=next((n for n in ui() if tag(n)==name),None)
    assert n is not None,"Actual scrolling region missing: "+name
    return tuple(map(int,re.findall(r"\d+",n.get("bounds",""))))
def find_tag(name,region="rfq-list-scroll",attempts=8):
    for direction in ("down","up"):
        for _ in range(attempts):
            found=next((n for n in ui() if tag(n)==name),None)
            if found is not None:return found
            swipe(direction,region_bounds(region))
    return by_tag(name,20)
def visible_exact_texts(texts, region, attempts=8):
    # Compose can expose a clipped parent in the hierarchy when all of its
    # actual values remain below the scroll viewport. Observe each exact
    # label in the real scrollable region, not a matching parent/test tag.
    pending=set(texts)
    for direction in ("down","up"):
        for _ in range(attempts+1):
            nodes=ui()
            area_node=next((n for n in nodes if tag(n)==region and n.get("scrollable")=="true"),None)
            assert area_node is not None,"Actual scrolling region missing: "+region
            left,top,right,bottom=node_bounds(area_node)
            for n in nodes:
                value=n.get("text","")
                if value not in pending:continue
                x1,y1,x2,y2=node_bounds(n)
                if left<=x1<x2<=right and top+14<=y1<y2<=bottom-14:
                    pending.remove(value)
            if not pending:return
            swipe(direction,(left,top,right,bottom))
    raise AssertionError("Exact visible UI text missing in "+region+": "+", ".join(sorted(pending)))

def enabled(n):return n.get("enabled")=="true"
def action_enabled(n):return enabled(n) and n.get("clickable")=="true"
def node_bounds(n):return tuple(map(int,re.findall(r"\d+",n.get("bounds",""))))
def await_enabled_tag(name,region="rfq-list-scroll"):
    # Actual 9bdf device evidence: after award, Convert to Order was at
    # [74,2141][1006,2253], while the real list ended at y=2248. Its
    # partially visible accessibility node appeared during list/detail
    # refresh, so a quick coordinate tap did not open the review. Scroll
    # the actual region until the entire enabled control is inside it and
    # observe stable geometry twice. No coordinate/label fallback or
    # mutation retry is used for a confirmation that could place an order.
    for _ in range(10):
        found=find_tag(name,region)
        if not action_enabled(found):
            found=wait(lambda n:tag(n)==name and action_enabled(n),name+" enabled",60)
        area=region_bounds(region)
        x1,y1,x2,y2=node_bounds(found)
        if y2>area[3]-14 or y1<area[1]+14:
            swipe("down" if y2>area[3]-14 else "up",area)
            continue
        # The full target (not a clipped transient near the nav bar) must
        # have stable clickable geometry. Validate again after redraw.
        time.sleep(.5)
        current=next((n for n in ui() if tag(n)==name and action_enabled(n)),None)
        if current is None:continue
        now=node_bounds(current)
        if max(abs(a-b) for a,b in zip(now,(x1,y1,x2,y2)))>3:continue
        if not (area[1]+14<=now[1]<now[3]<=area[3]-14):continue
        return current
    raise AssertionError("Unable to scroll and stabilize actual enabled action: "+name)
def open_actual_dialog(action,title):
    # Opening a review has NO write. If a redraw consumed the first tap,
    # re-observe the same real action and retry once, but never tap an award
    # or create-order confirmation twice.
    for _ in range(2):
        tap(await_enabled_tag(action))
        try:return has_text(title,12)
        except AssertionError:
            if not any(tag(n)==action and action_enabled(n) for n in ui()):raise
    raise AssertionError("Actual review did not open from "+action)
def wait_feedback_clear(text):
    # The actual short snackbar can overlap the bottom RFQ action while
    # an award refreshes. Wait for its genuine dismissal, not a fixed
    # coordinate tap through an overlay.
    end=time.monotonic()+25
    while time.monotonic()<end:
        if not any(text in label(n) for n in ui()):return
        time.sleep(1)
    raise AssertionError("Actual transient feedback did not clear: "+text)
def open_request(r):
    row=find_tag("rfq-row-"+r["id"])
    # A row can grow taller than the actual viewport after expansion. Tap
    # its visible header, not the middle of a large expanded child list.
    x1,y1,x2,y2=map(int,re.findall(r"\d+",row.get("bounds","")))
    adb("shell","input","tap",str(x1+min(65,(x2-x1)//2)),str(y1+min(40,(y2-y1)//2)))
    time.sleep(1)
def open_review(r,quoted):
    open_request(r)
    open_actual_dialog("rfq-accept-"+quoted["id"],"Accept reviewed quote?")
    by_tag("rfq-award-confirm")
def award_from_open_review(b,r,quoted):
    tap(by_tag("rfq-award-confirm"))
    wait_server(lambda:current_quote(b,r,quoted["id"])["status"]=="accepted","Native exact quote was not awarded",60)
    assert detail(b,r["id"])["status"]=="awarded"
    wait_feedback_clear("Quote accepted — request awarded")
def review_and_convert(b,r,quoted,address,before,label_name):
    open_actual_dialog("rfq-convert-"+r["id"],"Review accepted quote")
    total=find_tag("rfq-convert-total","rfq-convert-scroll")
    assert "excludes delivery" in label(total) and d(re.search(r"৳([0-9.]+)",label(total)).group(1))==d(quoted["totalPrice"])
    assert not enabled(by_tag("rfq-convert-confirm"))
    screenshot(label_name+"-actual-terms")
    actual=await_enabled_tag("rfq-convert-address-"+address,"rfq-convert-scroll")
    assert actual.get("checked")!="true" and actual.get("selected")!="true"
    tap(actual)
    wait(lambda n:tag(n)=="rfq-convert-address-"+address and (n.get("checked")=="true" or n.get("selected")=="true"),"owned address explicitly selected")
    assert not enabled(by_tag("rfq-convert-confirm"))
    consent=await_enabled_tag("rfq-convert-shipping-consent","rfq-convert-scroll")
    assert consent.get("checked")=="false" and enabled(consent)
    assert order_ids(b)==before
    tap(consent)
    wait(lambda n:tag(n)=="rfq-convert-shipping-consent" and n.get("checked")=="true","explicit separate delivery consent")
    confirm=by_tag("rfq-convert-confirm")
    assert enabled(confirm)
    screenshot(label_name+"-actual-consent")
    local_endpoint()
    tap(confirm)
    wait_server(lambda:bool(detail(b,r["id"])["convertedOrderId"]),"Native conversion did not create linked unpaid order",85)
    receipt=check_order(b,r,quoted,address,before)
    has_text(receipt["convertedOrderNumber"])
    wait_feedback_clear("created — goods")
    link=await_enabled_tag("rfq-open-linked-order")
    screenshot(label_name+"-actual-linked-order")
    return link,receipt
def native_linked_order(b,receipt,quoted,label_name):
    has_text(receipt["convertedOrderNumber"],120)
    local_endpoint()
    order=api("/api/orders/"+receipt["convertedOrderId"],b)["data"]
    assert find_tag("order-procurement-verified","order-detail-scroll") is not None
    revision=find_tag("order-procurement-revision","order-detail-scroll")
    assert "revision "+str(quoted["revision"]) in label(revision)
    screenshot(label_name+"-native-recorded-quote")
    sub=order["subOrders"][0]
    for row in sub["items"]:
        oid=row["id"];basis=row["purchaseBasis"];offer=next(x for x in (quoted.get("lines") or [quoted["offer"]]) if x["productId"]==row["productId"])
        assert basis=={k:offer[k] for k in ("unit","baseUnit","bundleSize")}
        actual_basis=label(find_tag("order-basis-"+oid,"order-detail-scroll"))
        if basis["bundleSize"] is None:
            assert "Purchase unit: "+basis["unit"] in actual_basis
        else:
            assert "Pack of "+format(d(basis["bundleSize"]).normalize(),"f")+" "+basis["baseUnit"]+" per bundle" in actual_basis
        qty=label(find_tag("order-quantity-"+oid,"order-detail-scroll"))
        expected_qty=format(d(row["quantity"]).normalize(),"f")+" "+("bundles" if basis["unit"]=="bundle" and row["quantity"]!=1 else basis["unit"])
        assert expected_qty in qty
        price=label(find_tag("order-unit-price-"+oid,"order-detail-scroll"))
        assert format(d(row["unitPrice"]).normalize(),"f")+" / "+basis["unit"] in price
        if offer["variantSku"]:
            assert offer["variantSku"] in label(find_tag("order-sku-"+oid,"order-detail-scroll"))
    freight=label(find_tag("order-shipment-freight-"+sub["id"],"order-detail-scroll"))
    assert "Separate delivery" in freight and "not included" in freight
    summary=label(find_tag("order-freight-summary","order-detail-scroll"))
    assert "Separate, not included" in summary
    screenshot(label_name+"-native-separate-freight")
    record("PASS native linked order displays verified original negotiated revision, exact per-line purchase basis and separate delivery")
    adb("shell","input","keyevent","4");has_text("My RFQs")
def check_partial_statement(b,single):
    # Disposable local bookkeeping only. No real transfer, courier or provider.
    home();local_endpoint()
    receipt=detail(b,single["id"]);oid=receipt["convertedOrderId"]
    def open_statement():
        adb("shell","am","start","-W","-a","android.intent.action.VIEW","-d","zylod://orders/"+oid,"-n",ACTIVITY,timeout=90)
        has_text(receipt["convertedOrderNumber"]);tap(await_enabled_tag("view-recorded-receipt","order-detail-scroll"))
        by_tag("order-statement-scroll")  # Dialog window appears before its authenticated statement finishes loading.
    def close_statement():
        tap(has_text("Close"))
        # The alert owns a separate Android window. Sending OS Back while it is
        # dismissing was consumed by the same window, leaving the real order
        # detail visible. Re-observe the parent before using its explicit Home.
        by_tag("order-detail-scroll");tap(by_tag("tab-home"));home()
    def shown(key):return label(find_tag("statement-"+key,"order-statement-scroll"))
    def money(x):return "৳"+format(d(x).normalize(),"f")
    def validate(statement):
        assert "No recorded freight charge" in shown("marketplace-freight") and "arranged separately" in shown("delivery")
        for field,key in (("subtotal","goods-subtotal"),("total","recorded-order-charge"),("verifiedReceived","verified-received"),("balanceDue","balance-due")):
            assert shown(key).strip()==money(statement[field]),"Incorrect statement value for "+field
    unpaid=api("/api/orders/"+oid+"/receipt",b)["data"]
    assert unpaid["paymentStatus"]=="unpaid" and d(unpaid["verifiedReceived"])==0 and d(unpaid["balanceDue"])==d(unpaid["total"])
    open_statement();validate(unpaid)
    record("PASS unpaid commercial statement separately shows goods, freight, actual zero received and full balance")
    close_statement()
    payments=lambda:api("/api/orders/"+oid,b)["data"]["payments"]
    old={p["id"]:(p.get("transactionId"),p["method"],p["amount"],p["status"]) for p in payments()}
    ref="QA-STATEMENT-"+oid
    adb("shell","am","start","-W","-a","android.intent.action.VIEW","-d","zylod://orders/"+oid,"-n",ACTIVITY,timeout=90)
    has_text(receipt["convertedOrderNumber"])
    tap(await_enabled_tag("receiving-toggle","order-detail-scroll"))
    tap(await_enabled_tag("receiving-select-BANK","order-detail-scroll"))
    # Independently verify the actual disposable server response; never
    # substitute expected labels for the device. The fixture is non-payable.
    path="/api/orders/"+oid+"/payments/instructions"
    bank=api(path+"?method=bank_transfer",b)["data"]
    assert bank=={"orderId":oid,"orderNumber":receipt["convertedOrderNumber"],"method":"bank_transfer",
                 "brand":None,"bankName":"QA DISPOSABLE BANK","receivingAccount":"TEST-ACCOUNT-NOT-PAYABLE",
                 "reference":receipt["convertedOrderNumber"]}
    assert api(path+"?method=mobile_banking&brand=Nagad",b,status=503)["code"]=="receiving_account_unavailable"
    # Exact 80956040 device evidence: the result parent was only 22 pixels
    # visible at the lower edge of the real scroll region. Polling a static
    # screen could never reveal the three fields; scroll as a buyer would.
    by_tag_texts = ("Bank: "+bank["bankName"],"Receiving account: "+bank["receivingAccount"],
                    "Order reference: "+bank["reference"])
    find_tag("receiving-exact","order-detail-scroll")
    visible_exact_texts(by_tag_texts,"order-detail-scroll")
    screenshot("12a-real-bank-receiving")
    tap(await_enabled_tag("receiving-select-NAGAD","order-detail-scroll"))
    find_tag("receiving-error","order-detail-scroll")
    visible_exact_texts(("No receiving account is available for Nagad.",),"order-detail-scroll")
    assert not any(tag(n)=="receiving-exact" or "TEST-ACCOUNT-NOT-PAYABLE" in label(n) for n in ui()),"Previous method remained visible"
    screenshot("12b-unconfigured-nagad")
    tap(await_enabled_tag("receiving-toggle","order-detail-scroll"))
    assert {p["id"]:(p.get("transactionId"),p["method"],p["amount"],p["status"]) for p in payments()}==old,"Viewing instructions wrote an intent"
    record("PASS viewing only fictional bank details then unconfigured Nagad shows no old account and creates no payment")
    tap(await_enabled_tag("proof-open","order-detail-scroll"))
    by_tag("proof-dialog-scroll")
    def form(name):return find_tag(name,"proof-dialog-scroll")
    def put(name,value):
        # The previous actual device reconciled a ৳10 proof but the test
        # could not locate its expected reference. Read back the exact
        # rendered input before any submission; never retry a write.
        target=await_enabled_tag(name,"proof-dialog-scroll")
        tap(target);adb("shell","input","keyevent","123")
        adb("shell","input","keyevent",*["67"]*(max(12,len(target.get("text",""))+2)))
        adb("shell","input","text",value)
        ime=adb("shell","dumpsys","input_method").decode(errors="replace")
        if "mInputShown=true" in ime or "mIsInputViewShown=true" in ime:adb("shell","input","keyevent","4")
        def exact():
            node=form(name)
            return node.get("text")==value
        for _ in range(3):
            if exact():return
            time.sleep(.5)
        raise AssertionError("Actual proof input did not retain exact typed fixture value: "+name)
    assert not enabled(by_tag("proof-confirm"))
    tap(form("proof-method-bank_transfer"));assert not enabled(form("proof-method-cod"))
    put("proof-reference",ref);put("proof-amount","10.001")
    assert not enabled(by_tag("proof-confirm")),"Meaningful third decimal incorrectly accepted"
    assert {p["id"]:(p.get("transactionId"),p["method"],p["amount"],p["status"]) for p in payments()}==old,"Inspecting or editing proof created a payment intent"
    put("proof-amount","10.00")
    assert form("proof-reference").get("text")==ref,"Exact entered reference changed before submission"
    assert form("proof-amount").get("text")=="10.00","Exact entered payment amount changed before submission"
    screenshot("12c-exact-proof-before-submit")
    button=by_tag("proof-confirm");assert enabled(button);tap(button)
    by_tag("order-detail-scroll")
    def confirmed_row():
        for _ in range(30):
            now=payments()
            match=[p for p in now if p.get("transactionId")==ref]
            if match:
                assert len(match)==1 and len(now)==len(old)+1 and match[0]["status"]=="pending" and match[0]["method"]=="bank_transfer" and d(match[0]["amount"])==10
                return match[0]
            time.sleep(1)
        # Actual isolated fixture only; distinguish no new record from a
        # wrong receipt identity without printing secret/session data.
        added=[{"method":p["method"],"amount":p["amount"],"status":p["status"],
                "referenceMatches":p.get("transactionId")==ref,
                "referenceLength":len(p.get("transactionId") or "")}
               for p in payments() if p["id"] not in old]
        record("DIAGNOSTIC disposable proof rows after one submission: "+json.dumps(added,separators=(",",":")))
        raise AssertionError("No exact submitted receipt was recorded")
    pending=confirmed_row()
    assert not any(tag(n)=="proof-dialog-scroll" for n in ui()),"Native proof form did not confirm stored receipt"
    find_tag("order-payment-reference-"+pending["id"],"order-detail-scroll")
    visible_exact_texts(("রসিদ রেফারেন্স: "+ref,),"order-detail-scroll")
    screenshot("12d-actual-recorded-proof-reference")
    awaiting=api("/api/orders/"+oid+"/receipt",b)["data"]
    assert awaiting["paymentStatus"]=="unpaid" and d(awaiting["verifiedReceived"])==0 and d(awaiting["balanceDue"])==d(unpaid["total"])
    record("PASS native exact BDT 10 pending proof (not full 29.05); form browsing made no intent and unverified amount did not reduce balance")
    tap(by_tag("tab-home"));home()
    admin=login("market@zylod.bd")["token"]
    api("/api/admin/payments/"+pending["id"]+"/verify",admin,{"action":"verify"})
    statement=api("/api/orders/"+oid+"/receipt",b)["data"]
    assert statement["paymentStatus"]=="partial" and d(statement["verifiedReceived"])==10
    assert d(statement["balanceDue"])==d(statement["total"])-10 and statement["shipping"]==0
    open_statement();validate(statement)
    screenshot("13-real-partial-order-statement")
    close_statement()
    record("PASS actual separate-freight native statement shows server-recorded charge, synthetic partial receipt and remaining balance")

def check_saved_cart_move(b):
    """Real buyer reviews a saved measured option, changes quantity consciously and verifies one cart line."""
    home();local_endpoint()
    prod=find_product("Native QA Fractional Rice")
    v=next(v for v in prod["variants"] if v["sku"]=="NATIVE-QA-NATURAL")
    pid,vid=prod["id"],v["id"]
    saved=api("/api/save-for-later",b,{"productId":pid,"variantId":vid,"quantity":"0.12","movedFrom":"product"})["data"]
    sid=saved["id"];path="/api/save-for-later/"+sid+"/move-to-cart"
    def cart():
        return [r for supplier in api("/api/cart",b)["data"]["suppliers"] for r in supplier["items"]]
    def facts(rows):return sorted((r["id"],r["productId"],r.get("variantId") or "",str(d(r["quantity"])),str(d(r["unitPrice"]))) for r in rows)
    before=cart();old_orders=order_ids(b)
    initial=api(path,b,{"action":"preview"})["data"];assert not initial["ready"] and d(initial["savedQuantity"])==Decimal(".12") and d(initial["moq"])==Decimal(".25")
    intended=api(path,b,{"action":"preview","quantity":"0.25"})["data"];assert intended["ready"] and intended["variantSku"]=="NATIVE-QA-NATURAL"
    tap(by_tag("tab-cart"));tap(by_tag("cart-open-saved"))
    by_tag("saved-list");has_text("Saved quantity: 0.12")
    tap(await_enabled_tag("saved-review-"+sid,"saved-list"));by_tag("saved-move-scroll")
    has_text("below the current minimum");assert not enabled(by_tag("saved-confirm-move"))
    field=find_tag("saved-move-quantity","saved-move-scroll");tap(field);adb("shell","input","text","0.25")
    ime=adb("shell","dumpsys","input_method").decode(errors="replace")
    if "mInputShown=true" in ime or "mIsInputViewShown=true" in ime:adb("shell","input","keyevent","4")
    tap(find_tag("saved-move-preview","saved-move-scroll"));has_text("SKU NATIVE-QA-NATURAL")
    has_text("Requested: 0.25 kg");find_tag("saved-reviewed-total","saved-move-scroll")
    assert facts(cart())==facts(before) and order_ids(b)==old_orders
    confirm=by_tag("saved-confirm-move");assert enabled(confirm);tap(confirm)
    receipt=find_tag("saved-move-receipt","saved-move-scroll");line_id=label(receipt).split("Cart item: ",1)[1].strip()
    after=cart();line=next(r for r in after if r["id"]==line_id)
    assert line["productId"]==pid and line["variantId"]==vid and d(line["quantity"])==d(intended["cartQuantity"]) and d(line["unitPrice"])==d(intended["currentUnitPrice"])
    assert facts([r for r in before if r["id"]!=line_id])==facts([r for r in after if r["id"]!=line_id])
    assert not any(r["id"]==sid for r in api("/api/save-for-later",b)["data"]) and order_ids(b)==old_orders
    screenshot("13b-native-saved-move-receipt")
    tap(has_text("View cart"));tap(await_enabled_tag("cart-open-product-"+line_id,"cart-lines-scroll"))
    by_tag("native-pdp-scroll");assert "NATIVE-QA-NATURAL" in label(find_tag("pdp-selected-sku","native-pdp-scroll"))
    adb("shell","input","keyevent","4");by_tag("cart-lines-scroll");tap(by_tag("tab-home"));home()
    record("PASS native saved 0.12 kg stayed below MOQ; explicit 0.25 kg exact SKU review made no mutation, atomic receipt matched resulting cart, unrelated rows and orders unchanged")

def check_bell_handoffs(buyer,s,address,single,q):
    b=buyer["token"]
    # The Standard option was correctly decremented from 0.30 to 0.05 by the
    # already-verified RFQ conversion. Use the distinct, untouched native SKU.
    product=find_product("Native QA Fractional Rice")
    option=next(v for v in product["variants"] if v["sku"]=="NATIVE-QA-NATURAL")
    pid,vid=product["id"],option["id"]
    assert pid==q["offer"]["productId"] and vid!=q["offer"]["variantId"]
    assert d(option["stockQuantity"])>=Decimal(".25") and d(product["stockQuantity"])>=Decimal(".25")
    admin=login("market@zylod.bd")["token"]
    # Revision requests are a whole-basket negotiation, not a single SKU
    # supplier edit. Exercise the actual eligible path without awarding an order.
    plain=find_product("Premium Basmati Rice — 50kg Bag")
    rfq=api("/api/rfq",b,{"title":"Native notification exact basket","description":"Disposable buyer request for the supplier's two exact catalog lines.",
        "basketLines":[{"productId":pid,"variantId":vid,"quantity":.25,"unit":"kg"},{"productId":plain["id"],"quantity":10,"unit":"pcs"}]},status=201)["data"]
    prices={pid:112.20,plain["id"]:3850.25}
    lines=[{"requestItemId":i["id"],"pricePerUnit":prices[i["requestedSku"]["productId"]]} for i in rfq["items"]]
    quote_row=api(qpath(rfq),s,{"lines":lines,"deliveryDays":4,"message":"Complete catalog basket for recorded buyer revision."},status=201)["data"]
    assert quote_row["offerMode"]=="basket" and len(quote_row["lines"])==2 and any(x.get("variantId")==vid for x in quote_row["lines"])
    path="/api/rfq/"+rfq["id"]+"/quotes/"+quote_row["id"]+"/revision-request"
    request=api(path,b,{"expectedRevision":quote_row["revision"],"note":"Review delivery timing for this test quotation."},status=201)["data"]
    api(path,s,{"action":"decline","expectedRevision":quote_row["revision"],"note":"The quoted delivery terms remain unchanged."},"PATCH")
    # Sample requests are a separate, non-reserving service with a 1..100 quantity contract.
    sample=api("/api/samples",b,{"productId":pid,"variantId":vid,"quantity":1.25,"shippingAddressId":address},status=201)["data"]["sampleId"]
    api("/api/samples/"+sample,s,{"action":"ship","samplePrice":0},"PATCH")
    oid=detail(b,single["id"])["convertedOrderId"]
    complaint_shipment=api("/api/supplier/orders/"+oid,s)["data"]["subOrders"][0]["id"]
    filed=api("/api/complaints",b,{"category":"order_issue","title":"Native recorded shipment concern","description":"Disposable buyer record for the selected wholesale shipment.","orderId":oid,"subOrderId":complaint_shipment},status=201)["data"]
    cid=filed["id"]
    api("/api/admin/complaints/"+cid,admin,{"action":"start_review"},"PATCH")
    api("/api/admin/complaints/"+cid,admin,{"action":"resolve","resolutionNote":"Measurements reviewed; no change to the order or payment."},"PATCH")
    inspection=api("/api/inspections",b,{"orderId":oid,"inspectorType":"self","note":"Record the carton measurements."},status=201)["data"]["inspectionId"]
    import datetime
    scheduled=datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00","Z")
    api("/api/inspections/"+inspection,admin,{"action":"schedule","scheduledAt":scheduled,"note":"Disposable self QC appointment."},"PATCH")
    report="https://example.invalid/disposable-inspection/"+inspection
    api("/api/inspections/"+inspection,admin,{"action":"complete","reportUrl":report,"note":"Carton measurements recorded; no pass verdict."},"PATCH")
    ticket=api("/api/support/tickets",b,{"category":"order_issue","subject":"Native receipt clarification","description":"Disposable question about the recorded wholesale receipt.","priority":"medium","relatedOrderId":detail(b,single["id"])["convertedOrderId"]},status=201)["data"]["id"]
    api("/api/support/tickets/"+ticket+"/messages",admin,{"message":"Confirmed the recorded receipt for this disposable test."},status=201)
    def notice(token,predicate):
        rows=api("/api/notifications?limit=50",token)["data"]
        return next(n for n in rows if predicate(n))
    def rev(n,event):
        t=n.get("rfqRevisionTarget") or {}
        return t.get("rfqId")==rfq["id"] and t.get("quoteId")==quote_row["id"] and t.get("revisionRequestId")==request["id"] and t.get("event")==event
    def open_bell():
        home();local_endpoint()
        tap(wait(lambda x:any(word in (x.get("content-desc") or "") for word in ("বিজ্ঞপ্তি","Notifications")),"native Home bell"))
        by_tag("notifications-list")
    def check(n,terms):
        tap(find_tag("notice-row-"+n["id"],"notifications-list"))
        for term in terms:has_text(term)
        adb("shell","input","keyevent","4");by_tag("notifications-list")
    open_bell()
    recorded=notice(b,lambda n:rev(n,"declined"))
    check(recorded,["RFQ: "+rfq["id"],"Quote: "+quote_row["id"],"Recorded revision: "+str(quote_row["revision"]),"Recorded event: declined"])
    tap(find_tag("notice-row-"+recorded["id"],"notifications-list"))
    tap(has_text("View current request and quotes"));by_tag("rfq-notice-context")
    has_text("Current request: "+rfq["id"]);has_text("Referenced quote: "+quote_row["id"])
    find_tag("rfq-quote-"+quote_row["id"],"rfq-list-scroll")
    assert current_quote(b,rfq,quote_row["id"])["status"]=="pending","Opening a notice changed the quote decision"
    adb("shell","input","keyevent","4");has_text("Recorded event: declined")
    adb("shell","input","keyevent","4");by_tag("notifications-list")
    record("PASS actual owned RFQ notice opens its current exact quote without deciding it, Back restores event then feed")
    filed_notice=notice(b,lambda n:(n.get("complaintTarget") or {}).get("id")==cid and n.get("title")=="Complaint resolved")
    tap(find_tag("notice-row-"+filed_notice["id"],"notifications-list"));has_text("Complaint: "+cid)
    tap(has_text("View my complaint"));has_text("Native recorded shipment concern");has_text(cid)
    assert api("/api/complaints/"+cid,b)["data"]["status"]=="resolved"
    adb("shell","input","keyevent","4");has_text("Complaint: "+cid);adb("shell","input","keyevent","4");by_tag("notifications-list")
    record("PASS buyer complaint notice opens only the exact recorded case and Back restores the event")
    sample_notice=notice(b,lambda n:(n.get("serviceTarget") or {}).get("id")==sample)
    tap(find_tag("notice-row-"+sample_notice["id"],"notifications-list"));has_text("Sample request: "+sample)
    tap(has_text("View sample request"));by_tag("buyer-samples-scroll")
    actual=api("/api/samples?sampleId="+sample+"&limit=1",b)["data"]["samples"]
    assert len(actual)==1 and actual[0]["id"]==sample and actual[0]["status"]=="shipped"
    assert actual[0]["requestedItem"]["variantSku"]=="NATIVE-QA-NATURAL" and actual[0]["valueDeclarationEvidence"]=="explicit"
    has_text("Requested: 1.25 kg");has_text("Option SKU: NATIVE-QA-NATURAL")
    find_tag("review-sample-"+sample,"buyer-samples-scroll")
    tap(find_tag("review-sample-"+sample,"buyer-samples-scroll"));tap(by_tag("sample-keep"))
    def sample_status():return api("/api/samples?sampleId="+sample+"&limit=1",b)["data"]["samples"][0]["status"]
    assert sample_status()=="shipped"
    before_sample_confirm=order_ids(b)
    tap(find_tag("review-sample-"+sample,"buyer-samples-scroll"));tap(by_tag("sample-confirm-action"))
    has_text("Sample receipt confirmed.");assert sample_status()=="delivered" and order_ids(b)==before_sample_confirm
    screenshot("12a-received-exact-sample")
    adb("shell","input","keyevent","4");has_text("Sample request: "+sample)
    adb("shell","input","keyevent","4");by_tag("notifications-list")
    record("PASS buyer notice opened exact current sample: original option and 1.25 kg, Keep left shipped, conscious receipt persisted, no bulk order")
    # The received sample releases the listing for another consciously filed request.
    # Enter through normal Home search and the real PDP, not a prepared request deep link.
    adb("shell","input","keyevent","4");home();local_endpoint()
    tap(by_tag("home-search-input"));adb("shell","input","text","Native%sQA%sFractional")
    tap(by_tag("home-suggestion-product-"+pid));by_tag("native-pdp-scroll")
    tap(await_enabled_tag("pdp-variant-"+vid,"native-pdp-scroll"))
    tap(await_enabled_tag("pdp-request-sample","native-pdp-scroll"));by_tag("sample-filing-panel")
    def type_quantity(value):
        tap(find_tag("sample-filing-quantity","buyer-samples-scroll"));adb("shell","input","keyevent","123")
        adb("shell","input","keyevent",*["67"]*12);adb("shell","input","text",value)
        # Hide only a verified IME (hardware Back on a closed keyboard would leave the page).
        ime=adb("shell","dumpsys","input_method").decode(errors="replace")
        if "mInputShown=true" in ime or "mIsInputViewShown=true" in ime:adb("shell","input","keyevent","4")
    type_quantity("1.251");assert not enabled(find_tag("sample-file-review","buyer-samples-scroll"))
    type_quantity("1.25")
    tap(await_enabled_tag("sample-filing-address-"+address,"buyer-samples-scroll"))
    tap(await_enabled_tag("sample-file-review","buyer-samples-scroll"))
    has_text("Sample quantity: 1.25 kg");has_text("Option SKU: NATIVE-QA-NATURAL");has_text("Disposable RFQ selected address")
    before_filing=order_ids(b)
    tap(await_enabled_tag("sample-file-confirm","buyer-samples-scroll"))
    row=find_tag("sample-filing-receipt","buyer-samples-scroll");new_id=label(row).split("Filing receipt: ",1)[1].strip()
    assert new_id and new_id!=sample and order_ids(b)==before_filing
    created=api("/api/samples?sampleId="+new_id+"&limit=1",b)["data"]["samples"][0]
    assert created["id"]==new_id and created["status"]=="requested" and d(created["quantity"])==Decimal("1.25")
    assert created["requestedItem"]["variantId"]==vid and created["requestedItem"]["variantSku"]=="NATIVE-QA-NATURAL"
    assert created["addressEvidence"]=="request_snapshot" and created["shippingAddress"]["addressLine1"]=="Disposable RFQ selected address"
    tap(await_enabled_tag("sample-filing-open","buyer-samples-scroll"));has_text("Request: "+new_id)
    tap(await_enabled_tag("review-sample-"+new_id,"buyer-samples-scroll"));tap(by_tag("sample-confirm-action"))
    has_text("Sample request cancelled.")
    assert api("/api/samples?sampleId="+new_id+"&limit=1",b)["data"]["samples"][0]["status"]=="cancelled"
    assert order_ids(b)==before_filing
    screenshot("12b-native-pdp-sample-receipt")
    record("PASS real Home search -> chosen PDP option -> no rounded third decimals -> conscious sample of 1.25 kg to actual chosen address -> immutable receipt, cancellation, no order")
    adb("shell","am","force-stop",PKG);open_app();open_bell()
    inspection_notice=notice(b,lambda n:(n.get("serviceTarget") or {}).get("id")==inspection and "inspection completed" in (n.get("title") or "").lower())
    tap(find_tag("notice-row-"+inspection_notice["id"],"notifications-list"));tap(has_text("View order inspection"))
    by_tag("inspection-record-"+inspection);has_text("Inspection completed · no pass verdict implied")
    has_text("Buyer note: Record the carton measurements.");has_text("Completion note: Carton measurements recorded; no pass verdict.")
    assert label(find_tag("inspection-report-location","order-detail-scroll")).strip()==report
    # Never fetch the disposable external report or infer a QC outcome.
    screenshot("12c-actual-inspection-record")
    adb("shell","input","keyevent","4");has_text("Inspection: "+inspection)
    adb("shell","input","keyevent","4");by_tag("notifications-list")
    record("PASS actual buyer inspection notification opened only its order and current recorded report; no inferred pass, external fetch or provider")
    check(notice(b,lambda n:n.get("type")=="system" and n.get("relatedId")==ticket),["Confirmed the recorded receipt","View ticket detail"])
    # A new genuine support reply guarantees an unread row; only this
    # disposable notification is removed. The linked ticket must survive.
    api("/api/support/tickets/"+ticket+"/messages",admin,{"message":"Disposable follow-up inbox receipt check."},status=201)
    unread=notice(b,lambda n:n.get("relatedId")==ticket and n.get("message")=="Disposable follow-up inbox receipt check.")
    assert not unread["isRead"]
    adb("shell","input","keyevent","4");open_bell()
    tap(by_tag("notice-mark-all"))
    end=time.monotonic()+30
    while time.monotonic()<end:
        if api("/api/notifications?limit=50",b)["unreadCount"]==0:break
        time.sleep(.5)
    else:raise AssertionError("Mark all read wasn't confirmed by the current buyer feed")
    tap(find_tag("notice-row-"+unread["id"],"notifications-list"))
    has_text("Disposable follow-up inbox receipt check.")
    tap(by_tag("notice-delete"));tap(by_tag("notice-keep"))
    assert notice(b,lambda n:n["id"]==unread["id"])["isRead"]
    tap(by_tag("notice-delete"));tap(by_tag("notice-confirm-delete"));by_tag("notifications-list")
    api("/api/notifications/"+unread["id"],b,status=404)
    assert api("/api/support/tickets/"+ticket,b)["data"]["id"]==ticket
    record("PASS actual native mark-all persisted, Keep preserved notice, confirmed removal deleted only the message and not its linked ticket")
    seller=login("bengal.agro@zylod.bd")
    cmd="am broadcast -a com.zylod.wholesale.DEBUG_SET_SESSION -p "+PKG+" --es token "+shlex.quote(seller["token"])+" --es user_json "+shlex.quote(json.dumps(seller["user"],separators=(",",":")))+" --es user_type supplier"
    adb("shell",cmd);adb("shell","am","force-stop",PKG);open_app();open_bell()
    check(notice(seller["token"],lambda n:rev(n,"requested")),["RFQ: "+rfq["id"],"Quote: "+quote_row["id"],"Recorded event: requested"])
    record("PASS actual native bell: exact buyer/supplier RFQ revision evidence, exact sample notice, verified buyer support destination and Back to feed")
    ss=notice(seller["token"],lambda n:(n.get("complaintTarget") or {}).get("shipmentId")==complaint_shipment and n.get("title")=="Complaint decision recorded")
    tap(find_tag("notice-row-"+ss["id"],"notifications-list"));has_text("Shipment: "+complaint_shipment)
    tap(has_text("View this shipment"));by_tag("seller-picking-shipment-"+complaint_shipment)
    assert all("Disposable buyer record" not in label(n) for n in ui())
    adb("shell","input","keyevent","4");has_text("Shipment: "+complaint_shipment);adb("shell","input","keyevent","4");by_tag("notifications-list")
    record("PASS seller complaint notice opened the actual selected shipment's picking detail, not buyer evidence or an unrelated ticket")
    # Same signed-in disposable seller, regular native pages, never a payout.
    tok=seller["token"]
    rev=api("/api/supplier/revenue?page=1&limit=50",tok)["data"]
    customers=api("/api/supplier/customers?page=1&limit=50",tok)["data"]
    assert rev["summary"]["totalLines"]>0 and rev["summary"]["recognizedRevenueBDT"] is None
    assert customers["summary"]["totalCustomers"]>0
    def open_seller(page):
        adb("shell","input","keyevent","4");home();local_endpoint()
        adb("shell","am","start","-W","-a","android.intent.action.VIEW","-d","zylod://"+page,"-n",ACTIVITY,timeout=90)
    def amount(value): return "৳"+format(d(value),",.2f")
    open_seller("seller-revenue")
    for field,key in (("grossLineValueBDT","seller-booked-value"),("paidOrderLineValueBDT","seller-paid-order-value")):
        assert label(find_tag(key,"seller-revenue-scroll")).strip()==amount(rev["summary"][field])
    assert label(find_tag("seller-recognized-value","seller-revenue-scroll")).strip()=="Not reported"
    assert label(find_tag("seller-total-lines","seller-revenue-scroll")).strip()==str(rev["summary"]["totalLines"])
    screenshot("14-seller-booked-not-recognized")
    open_seller("seller-customer-insights")
    assert label(find_tag("seller-booked-customers","seller-customers-scroll")).strip()==amount(customers["summary"]["bookedMerchandiseBDT"])
    record("PASS actual signed-in seller: canonical all-line count, gross and paid bookings, recognition unavailable, customer bookings match server; no disbursements")
    oid=detail(b,single["id"])["convertedOrderId"]
    ship_order=api("/api/supplier/orders/"+oid,tok)["data"]
    shipment=next(x for x in ship_order["subOrders"] if any(i["productId"]==pid for i in x["items"]))
    item=next(i for i in shipment["items"] if i["productId"]==pid)
    pick=item["pickingIdentity"]; assert pick["evidence"]=="order_time" and pick["optionEvidence"]=="recorded_option"
    assert pick["recordedSku"]=="NATIVE-QA-STANDARD" and item["purchaseBasis"]["unit"]=="kg"
    open_seller("supplier-orders")
    tap(find_tag("seller-open-picking-"+shipment["id"],"supplier-orders-scroll"))
    by_tag("seller-picking-shipment-"+shipment["id"]);find_tag("seller-pick-line-"+item["id"],"seller-picking-scroll")
    has_text("Recorded option: "+pick["variantLabel"]);has_text("Recorded SKU: "+pick["recordedSku"])
    has_text("Ordered: 0.25 kg")
    screenshot("15-seller-recorded-variant-picking")
    adb("shell","input","keyevent","4");by_tag("supplier-orders-scroll")
    record("PASS native owned shipment packing shows the stored original SKU, option and fractional unit; Back returns to seller archive")


def physical(buyer,s,address,single,q,basket,bq,inquiry,iq,sku,sourcing,sq):
    b=buyer["token"]
    adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk",timeout=180)
    screen(1080,2400,420)
    open_app();first_run_home();home();local_endpoint()
    # Actual disposable authenticated buyer, using the debug-only session
    # receiver; this test does not claim password-entry UI coverage.
    cmd="am broadcast -a com.zylod.wholesale.DEBUG_SET_SESSION -p "+PKG+" --es token "+shlex.quote(b)+" --es user_json "+shlex.quote(json.dumps(buyer["user"],separators=(",",":")))+" --es user_type buyer"
    adb("shell",cmd)
    adb("shell","am","force-stop",PKG);open_app();home();local_endpoint()
    if opts.order_records:
        # Set up one ordinary existing order through its verified procurement
        # handlers. This run tests the native record screens, NOT RFQ conversion.
        before=order_ids(b);updated=revise(s,single,q)
        api("/api/rfq/"+single["id"]+"/quotes/"+q["id"],b,{"action":"accept","expectedRevision":updated["revision"]},method="PATCH")
        api("/api/rfq/"+single["id"]+"/convert-order",b,{"shippingAddressId":address,"shippingAgreedSeparately":True},status=201)
        check_order(b,single,updated,address,before)
        check_partial_statement(b,single)
        check_saved_cart_move(b)
        check_bell_handoffs(buyer,s,address,single,q)
        record("PASS independent native order records and commercial services; not a full app or RFQ sign-off")
        return
    # Use the real documented native scheme / page router, not a fake view.
    adb("shell","am","start","-W","-a","android.intent.action.VIEW","-d","zylod://rfq-list","-n",ACTIVITY,timeout=90)
    has_text("My RFQs");by_tag("rfq-list-scroll");local_endpoint()
    assert screenshot("01-real-native-rfq-list")== (1080,2400)
    before=order_ids(b)
    open_review(single,q)
    has_text(sku);has_text("Revision "+str(q["revision"]))
    screenshot("02-single-original-revision")
    updated=revise(s,single,q)
    tap(by_tag("rfq-award-confirm"))
    has_text("The quote changed.",45)
    assert current_quote(b,single,q["id"])["status"]=="pending" and order_ids(b)==before
    has_text("Revised exact option quote.",45)
    wait_feedback_clear("The quote changed.")
    open_actual_dialog("rfq-accept-"+q["id"],"Accept reviewed quote?")
    has_text("Revision "+str(updated["revision"]))
    screenshot("03-single-revised-review")
    award_from_open_review(b,single,updated)
    assert order_ids(b)==before
    record("PASS actual native stale reviewed revision did not award; current exact variant revision explicitly accepted")
    link,receipt=review_and_convert(b,single,updated,address,before,"04-single")
    tap(link);native_linked_order(b,receipt,updated,"05-single")
    before=order_ids(b)
    open_review(basket,bq);has_text("Whole-basket quote")
    screenshot("06-basket-award-review");award_from_open_review(b,basket,bq)
    assert order_ids(b)==before
    link,receipt=review_and_convert(b,basket,bq,address,before,"07-basket")
    tap(link);native_linked_order(b,receipt,bq,"07-basket")
    before=order_ids(b)
    open_review(inquiry,iq);has_text("Inquiry only")
    screenshot("08-inquiry-award-review")
    award_from_open_review(b,inquiry,iq)
    explanation=find_tag("rfq-conversion-unavailable")
    assert "Inquiry-only" in label(explanation)
    assert not any(tag(n)=="rfq-convert-"+inquiry["id"] for n in ui())
    assert order_ids(b)==before and not detail(b,inquiry["id"])["convertedOrderId"]
    screenshot("09-inquiry-awarded-no-conversion")
    record("PASS actual native inquiry-only award truthfully has no conversion and creates no order")
    before=order_ids(b)
    open_review(sourcing,sq);has_text("Whole-basket quote")
    has_text("Pack of")
    screenshot("10-sourcing-pack-award");award_from_open_review(b,sourcing,sq)
    assert order_ids(b)==before
    link,receipt=review_and_convert(b,sourcing,sq,address,before,"11-sourcing-pack")
    tap(link);native_linked_order(b,receipt,sq,"12-sourcing-pack")
    record("PASS actual native RFQ buyer device flow, no payment or real order")

try:
    buyer,s,address,single,q,basket,bq,inquiry,iq,sku,sourcing,sq=prepare()
    if opts.api_preflight:
        fixture_preflight(buyer["token"],s,address,single,q,basket,bq,inquiry,iq,sourcing,sq)
    else:
        physical(buyer,s,address,single,q,basket,bq,inquiry,iq,sku,sourcing,sq)
except Exception as e:
    message=str(e)
    for secret in tokens+[os.environ.get("ZYLOD_DEMO_PASSWORD","")]:
        if secret:message=message.replace(secret,"[redacted]")
    record("FAIL "+type(e).__name__+": "+message)
    if not opts.api_preflight:
        try:screenshot("failure-rfq")
        except Exception:pass
        if LAST_UI:
            diagnostic=LAST_UI.decode(errors="replace")
            for secret in tokens:
                diagnostic=diagnostic.replace(secret,"[redacted]")
            (OUT/"failure-ui.xml").write_text(diagnostic)
    raise SystemExit(1)
