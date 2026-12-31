#!/usr/bin/env python3
"""074/077 end-to-end, actual native controls; synthetic buyer and goods only."""
import importlib.util,json,os,pathlib,secrets,sqlite3,subprocess,time
sp=importlib.util.spec_from_file_location("review",pathlib.Path(__file__).with_name("native-review-filing-device.py"))
r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);h,d=r.h,r.d
r.OUT=pathlib.Path("shipment-filing-evidence")
def main():
    assert os.environ["DATABASE_URL"]=="file:../db/native-discovery.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and not os.environ.get("OSRM_BASE_URL")
    assert h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
    r.OUT.mkdir(exist_ok=True);em="count-"+secrets.token_hex(6)+"@example.invalid";pw="Local72"+secrets.token_hex(7)
    assert r.post("/api/auth/register",dict(email=em,password=pw,fullName="Synthetic buyer",userType="buyer",authProvider="email"))["success"]
    x=json.loads(subprocess.check_output(["bun","scripts/qa/native-shipment-filings-emulator-seed.mjs",em]))
    path=pathlib.Path("db/native-discovery.db").resolve(strict=True);assert path.parent==(pathlib.Path.cwd()/"db").resolve()
    def counts():
        with sqlite3.connect("file:"+str(path)+"?mode=ro",uri=True)as db:
            return [db.execute(q,(x["order"],)).fetchone()[0] for q in ["select count(*) from orderServiceFeedback where orderId=?","select count(*) from buyerGoodsReceipts where orderId=?","select count(*) from payments where orderId=?","select count(*) from escrowAccounts where orderId=?","select count(*) from orderTracking where subOrderId in (select id from subOrders where orderId=?)"]]
    def go(page,leg):
        for _ in range(5):
            nodes=h.tree()
            if any(h.rid(n)=="zylod-home" for n in nodes):break
            tab=next((n for n in nodes if h.rid(n)=="tab-home"),None)
            if tab is not None:h.tap(tab)
            else:h.adb("shell","input","keyevent",4)
            time.sleep(.4)
        h.by_id("zylod-home")
        r.route(page,dict(orderId=x["order"],subOrderId=leg))
    h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
    r.route("login");h.by_id("login-identity");h.tap(h.by_text("অন্য বিকল্প ও সহায়তা"));h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"))
    r.textin("login-identity",em);r.textin("login-password",pw);h.tap(h.by_id("auth-primary-action"));h.by_id("zylod-home")
    go("order-feedback",x["leg"]);d.revealtext("আপনার কেনাকাটার অভিজ্ঞতা জানান")
    assert not any(h.rid(n)=="tab-home" for n in h.tree());d.revealid("shipment-catalog-thumbnail");r.shot("074-main-driver-supplier-ratings")
    h.tap(h.by_id("decision-primary"));d.revealtext("ডেলিভারি ও সরবরাহকারীর রেটিং");assert counts()==[0]*5
    h.tap(d.revealid("rating-delivery-4"));h.tap(d.revealid("rating-supplier-3"));r.textin("feedback-comment","Synthetic%sprivate%sreview")
    h.tap(d.revealid("feedback-all-ratings"));d.revealid("feedback-rating-detail");r.textin("feedback-number-quality","5");
    if "mInputShown=true" in h.adb("shell","dumpsys","input_method").decode(errors="ignore"):h.adb("shell","input","keyevent",4)
    h.by_id("decision-primary");r.shot("074-01-private-ratings-form")
    h.tap(h.by_id("decision-primary"));h.tap(h.by_id("decision-primary"));d.revealid("feedback-review-summary");assert counts()==[0]*5;r.shot("074-02-reviewed-terms-no-write")
    h.tap(h.by_id("decision-primary"));d.revealid("feedback-filed");r.shot("074-original-private-filed");assert counts()==[1,0,0,0,0]
    go("delivery-confirmation",x["leg"]);d.revealtext("পণ্য হাতে পেয়েছেন কি");r.shot("077-main-physical-goods")
    h.tap(d.revealid("goods-not-received"));d.revealtext("পণ্য না পেলে");r.shot("077-02-no-goods-no-filing");assert counts()==[1,0,0,0,0]
    h.adb("shell","input","keyevent",4);h.tap(h.by_id("decision-primary"));d.revealtext("পণ্য গ্রহণ যাচাই");h.tap(h.by_id("decision-primary"));d.revealtext("প্রতিটি লাইনে সঠিক");assert counts()==[1,0,0,0,0]
    r.textin("goods-count-"+x["cloth"],"1.25");r.textin("goods-count-"+x["trim"],"0")
    h.tap(d.revealid("goods-measured"));h.tap(h.by_id("decision-primary"));d.revealtext("প্রাপ্তির গণনা পর্যালোচনা");r.shot("077-01-actual-measured-review")
    assert counts()==[1,0,0,0,0];h.tap(h.by_id("decision-primary"));d.revealid("goods-filed");r.shot("077-original-partial-count");assert counts()==[1,1,0,0,0]
    go("delivery-confirmation",x["sibling"]);d.revealtext("চালান সরবরাহের পরে");assert counts()==[1,1,0,0,0]
    (r.OUT/(r.V+"-verified.json")).write_text(json.dumps({"sha":os.environ["GITHUB_SHA"],"steps":["real buyer login","unrated blocked","private feedback reviewed without write then filed once","not received writes nothing","partial physical count reviewed then filed once","in-transit sibling blocked","zero money, escrow and carrier rows"]}))
if __name__=="__main__":
    try:main()
    except Exception:
        try:r.shot("failure");h.tree();(r.OUT/(r.V+"-failure.xml")).write_bytes(h.adb("exec-out","cat","/sdcard/zylod-design-ui.xml"))
        except Exception:pass
        raise
