#!/usr/bin/env python3
"""Real PDP -> 043 -> 049 -> one manual unpaid order, on disposable SQLite/API 34 only."""
import importlib.util,json,os,pathlib,secrets,sqlite3
from urllib.request import Request,urlopen
m=importlib.util.spec_from_file_location("r",pathlib.Path(__file__).with_name("native-review-filing-device.py"))
r=importlib.util.module_from_spec(m);m.loader.exec_module(r);h,d=r.h,r.d
r.OUT=pathlib.Path("direct-order-evidence")
def main():
    assert os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and os.environ["DATABASE_URL"]=="file:../db/native-discovery.db"
    assert h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
    dbpath=pathlib.Path("db/native-discovery.db").resolve(strict=True);assert dbpath.parent==(pathlib.Path.cwd()/"db").resolve()
    r.OUT.mkdir(exist_ok=True)
    email="direct-"+secrets.token_hex(6)+"@example.invalid";pw="Fixture72"+secrets.token_hex(8)
    account=r.post("/api/auth/register",dict(email=email,password=pw,fullName="Synthetic direct buyer",userType="buyer",authProvider="email"))
    auth={"Authorization":"Bearer "+account["token"],"Content-Type":"application/json"}
    def api(path,body=None):
        with urlopen(Request("http://127.0.0.1:3000"+path,headers=auth,data=json.dumps(body).encode() if body is not None else None),timeout=15) as f:return json.load(f)
    a=api("/api/addresses",dict(label="Synthetic warehouse",addressLine1="Synthetic gate",city="Dhaka",district="Dhaka",postalCode="1200",country="Bangladesh"))["data"]["id"]
    db=sqlite3.connect("file:"+str(dbpath)+"?mode=ro",uri=True)
    buyer=db.execute("select id from users where email=?",(email,)).fetchone()[0]
    def counts():return tuple(db.execute(q,(buyer,)).fetchone()[0] for q in (
        "select count(*) from orders where buyerId=?","select count(*) from payments p join orders o on o.id=p.orderId where o.buyerId=?",
        "select count(*) from cartItems i join carts c on c.id=i.cartId where c.buyerId=?"))
    assert counts()==(0,0,0)
    h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
    r.route("login");h.by_id("login-identity");h.tap(h.by_text("অন্য বিকল্প ও সহায়তা"));h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"))
    r.textin("login-identity",email);r.textin("login-password",pw);h.tap(h.by_id("auth-primary-action"));h.by_id("zylod-home")
    r.route("product-detail",{"productId":"ship-measured"})
    h.tap(d.revealid("pdp-buy-now"));h.by_id("direct-order-continue");d.revealtext("ship-measured");r.shot("043-exact-native-pdp-selection")
    h.tap(h.by_id("direct-order-continue"));h.tap(d.revealid("direct-address-"+a));h.tap(d.revealid("direct-separate"))
    h.tap(d.revealid("direct-payment"));h.tap(d.revealid("method-option-Bkash"));h.tap(d.revealid("method-confirm"))
    h.by_id("direct-order-continue");h.adb("shell","input","keyevent",4);h.by_id("direct-order-continue")
    h.tap(h.by_id("direct-order-continue"));button=h.by_id("direct-order-continue")
    assert button.get("enabled")=="true","Back discarded the original reviewed address/freight/method"
    assert counts()==(0,0,0);r.shot("043-01-reviewed-no-filing");h.tap(button)
    h.by_id("checkout-order-receipt",90);r.shot("043-02-original-unpaid-receipt")
    assert counts()==(1,1,0)
    result=db.execute("select id,totalAmount,shippingFee,paymentStatus,checkoutReceipt from orders where buyerId=?",(buyer,)).fetchone()
    assert result and result[1:4]==(2.51,0,"unpaid") and json.loads(result[4])["data"]["paymentMethod"]=="mobile_banking"
    lines=db.execute("select i.quantity,i.unitPrice,i.productId from orderItems i join subOrders s on s.id=i.subOrderId where s.orderId=?",(result[0],)).fetchall()
    assert lines==[(.25,10.02,"ship-measured")];db.close()
    (r.OUT/(r.V+"-verified.json")).write_text(json.dumps({"sha":os.environ["GITHUB_SHA"],"viewport":[r.W,r.H],
        "steps":["real native PDP selection","separate freight explicit","actual manual method","hardware Back retains review","before confirm zero writes","one 0.25kg buyer order 2.51 BDT unpaid","no cart row"]}))
if __name__=="__main__":
    try:main()
    except Exception:
        try:r.shot("failure");h.tree();(r.OUT/(r.V+"-failure.xml")).write_bytes(h.adb("exec-out","cat","/sdcard/zylod-design-ui.xml"))
        except Exception:pass
        raise
