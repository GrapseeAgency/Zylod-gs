#!/usr/bin/env python3
"""045/048: two owned addresses, two selected suppliers, no order or payment."""
import importlib.util,json,os,pathlib,secrets
from urllib.request import Request,urlopen
mod=importlib.util.spec_from_file_location("review",pathlib.Path(__file__).with_name("native-review-filing-device.py"))
r=importlib.util.module_from_spec(mod);mod.loader.exec_module(r)
d,h=r.d,r.h;r.OUT=pathlib.Path("shipping-evidence");r.OUT.mkdir(exist_ok=True)
def main():
    assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
    email="shipping"+secrets.token_hex(5)+"@example.invalid";pw="LocalQa72"+secrets.token_hex(8)
    acc=r.post("/api/auth/register",dict(email=email,password=pw,fullName="Synthetic buyer",userType="buyer",authProvider="email"))
    token=acc["token"]
    def api(path,body=None,method=None):
        data=json.dumps(body).encode() if body is not None else None
        with urlopen(Request("http://127.0.0.1:3000"+path,data=data,method=method,headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"}),timeout=15) as f:return json.load(f)
    def address(label,district):return dict(label=label,addressLine1="Synthetic street",city=district,district=district,postalCode="1200",country="Bangladesh")
    a=api("/api/addresses",address("Synthetic store","Dhaka"))["data"]["id"];b=api("/api/addresses",address("Synthetic depot","Gazipur"))["data"]["id"]
    for id,qty in (("ship-measured",.26),("ship-unmeasured",1),("qa-discovery-bundle",2)):api("/api/cart",dict(productId=id,quantity=qty))
    def cart():return {i["id"]:i["productId"] for group in api("/api/cart")["data"]["suppliers"] for i in group["items"]}
    # Operator zones store a comma-delimited district list, not JSON text. Prove
    # this intentionally narrow rate on the same live backend the emulator uses.
    for mass,expected in (("0.036","ship-precise"),("0.03666","ship-precise"),("0.037",None)):
        rows=d.api("/api/shipping/quote?district=Dhaka&weightKg="+mass+"&subtotal=2.61")["data"]
        assert [x["rateId"] for x in rows]==([expected] if expected else []),"Synthetic lane must match exact boundaries"
    before=cart();ids=[i for i,p in before.items() if p!="qa-discovery-bundle"];assert len(before)==3 and len(ids)==2
    selection={"cartItemIds":",".join(ids),"addressId":b}
    h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
    r.route("shipping-address",selection);h.tap(d.revealtext("ক্রেতা হিসেবে লগইন"));h.by_id("login-identity")
    h.tap(h.by_text("অন্য বিকল্প ও সহায়তা"));h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"))
    r.textin("login-identity",email);r.textin("login-password",pw);h.tap(h.by_id("auth-primary-action"))
    h.get(lambda n:h.rid(n) in ("zylod-home","delivery-address-book"),"completed actual buyer login")
    r.route("shipping-address",selection);h.tap(d.revealid("shipping-address-"+a));r.shot("045-owned-selection")
    h.tap(h.by_id("shipping-journey-continue"));h.by_id("delivery-quote-journal")
    d.revealtext("০.০৩৬৬৬");h.tap(d.revealtext("Fixture narrow rate"));r.shot("048-01-measured")
    d.revealtext("ওজন নথিভুক্ত নেই");r.shot("048-02-unmeasured")
    h.tap(h.by_id("shipping-journey-continue"));d.revealtext("Review Order (2 items)");d.revealtext("Synthetic store");r.shot("044-chosen-address")
    assert cart()==before
    r.route("shipping-address",selection);h.tap(d.revealid("shipping-address-"+a));h.tap(h.by_id("shipping-journey-continue"));h.by_id("delivery-quote-journal")
    d.revealtext("০.০৩৬৬৬")
    api("/api/addresses/"+a,address("Edited synthetic shop","Chattogram"),"PUT")
    h.tap(h.by_id("shipping-journey-continue"));d.revealtext("আগের নির্বাচিত ঠিকানা বদলেছে");r.shot("045-02-edited")
    assert cart()==before and api("/api/orders")["data"]==[]
    (r.OUT/(r.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],physical=[r.W,r.H],selected=2,supplierGroups=2,orderCount=0)))
if __name__=="__main__":
    try:main()
    except Exception:
        if not any(h.rid(n) in ("design-001-login","login-password","login-identity") for n in h.tree()):r.shot("failure")
        raise
