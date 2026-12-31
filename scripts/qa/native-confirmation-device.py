#!/usr/bin/env python3
"""Actual owned 051/113/069 native reads, on an isolated local API 34 app only."""
import importlib.util,json,os,pathlib,secrets,sqlite3
from urllib.request import Request,urlopen
spec=importlib.util.spec_from_file_location("review",pathlib.Path(__file__).with_name("native-review-filing-device.py"))
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r);h,d=r.h,r.d
r.OUT=pathlib.Path("confirmation-evidence")
def main():
    assert os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and os.environ["DATABASE_URL"]=="file:../db/native-discovery.db"
    assert h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
    path=pathlib.Path("db/native-discovery.db").resolve(strict=True);assert path.parent==(pathlib.Path.cwd()/"db").resolve()
    r.OUT.mkdir(exist_ok=True)
    email="confirmation-"+secrets.token_hex(6)+"@example.invalid";pw="Synthetic72"+secrets.token_hex(7)
    account=r.post("/api/auth/register",dict(email=email,password=pw,fullName="Synthetic buyer",userType="buyer",authProvider="email"))
    headers={"Authorization":"Bearer "+account["token"],"Content-Type":"application/json"}
    def api(path,body=None,key=None):
        req=Request("http://127.0.0.1:3000"+path,headers=headers|({"Idempotency-Key":key} if key else {}),data=json.dumps(body).encode() if body else None)
        with urlopen(req,timeout=15) as res:return json.load(res)
    # Only this newly registered, unpredictable local QA identity can be funded.
    with sqlite3.connect("file:"+str(path)+"?mode=rw",uri=True) as db:
        uid=db.execute("select id from users where email=? and userType='buyer'",(email,)).fetchone()[0]
        assert db.execute("select count(*) from orders where buyerId=?",(uid,)).fetchone()==(0,)
        db.execute("update users set isEmailVerified=1 where id=? and email=?",(uid,email))
        db.execute("insert into wallets (id,userId,balance,currency,createdAt,updatedAt) values (?,?,12.51,'BDT',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) on conflict(userId) do update set balance=12.51,currency='BDT'",("wallet-"+secrets.token_hex(7),uid))
    addr=api("/api/addresses",dict(label="Synthetic warehouse",addressLine1="Synthetic gate",city="Dhaka",district="Dhaka",postalCode="1200",country="Bangladesh"))["data"]
    def order(method):
        a=api("/api/orders/create-direct/reviewed-address",dict(shippingAddressId=addr["id"],expectedShippingAddressRevision=addr["revision"],paymentMethod=method,acceptSeparateShipping=True,productId="ship-measured",quantity=.25,expectedUnitPrice=10.02),secrets.token_hex(16))["data"]
        assert a["totalAmount"]==2.51 and a["paymentMethod"]==method;return a
    wallet,cash=order("wallet"),order("cod")
    def counts():
        with sqlite3.connect("file:"+str(path)+"?mode=ro",uri=True) as db:return [db.execute(q,(uid,)).fetchone()[0] for q in [
            "select count(*) from orders where buyerId=?","select count(*) from payments p join orders o on o.id=p.orderId where o.buyerId=?","select count(*) from walletTransactions t join wallets w on w.id=t.walletId where w.userId=?","select balance from wallets where userId=?"]]
    before=counts();assert before==[2,2,1,10]
    h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
    r.route("login");h.by_id("login-identity");h.tap(h.by_text("অন্য বিকল্প ও সহায়তা"));h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"))
    r.textin("login-identity",email);r.textin("login-password",pw);h.tap(h.by_id("auth-primary-action"));h.by_id("zylod-home")
    r.route("order-confirmation",{"orderId":cash["orderId"]});d.revealtext(cash["orderNumber"]);d.revealtext("ক্যাশ অন ডেলিভারি · অপরিশোধিত");r.shot("051-01-cod-placement")
    h.tap(d.revealid("confirmation-payment"));h.tap(d.revealtext("এই অর্ডারের পেমেন্ট অবস্থা দেখুন"))
    d.revealtext(cash["orderNumber"]);d.revealtext("ক্যাশ অন ডেলিভারি · অপরিশোধিত");r.shot("113-selected-order-no-payment")
    # Go via an explicit Home tab rather than interrupting the payment screen with a new link.
    h.tap(h.by_id("tab-home"));h.by_id("zylod-home")
    r.route("order-confirmation",{"orderId":wallet["orderId"]});d.revealtext(wallet["orderNumber"]);d.revealtext("পরিশোধিত");r.shot("051-02-wallet-payment")
    h.tap(d.revealid("confirmation-receipt"));d.revealtext(wallet["orderId"]);d.revealtext("WALLET-"+wallet["orderNumber"]);r.shot("051-03-matched-original-reference")
    h.tap(d.revealtext("সম্পূর্ণ রসিদ দেখুন"));d.revealtext(wallet["orderNumber"]);r.shot("069-same-order-commercial-receipt")
    assert counts()==before
    (r.OUT/(r.V+"-verified.json")).write_text(json.dumps({"sha":os.environ["GITHUB_SHA"],"steps":["051 two owner-only orders","051-01 COD unpaid","113 retains order","051-02 actual wallet debit","051-03 matched payment reference","069 same order","no mutation when reading"]}))
if __name__=="__main__":
    try:main()
    except Exception:
        try:r.shot("failure");h.tree();(r.OUT/(r.V+"-failure.xml")).write_bytes(h.adb("exec-out","cat","/sdcard/zylod-design-ui.xml"))
        except Exception:pass
        raise
