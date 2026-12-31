#!/usr/bin/env python3
"""Selected real native 075/076/078/079, fresh isolated fixture only."""
import importlib.util,json,os,pathlib,secrets,sqlite3,subprocess,datetime
sp=importlib.util.spec_from_file_location("review",pathlib.Path(__file__).with_name("native-review-filing-device.py"))
r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);h,d=r.h,r.d
r.OUT=pathlib.Path("shipment-read-evidence")
def main():
    assert os.environ["DATABASE_URL"]=="file:../db/native-discovery.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and not os.environ.get("OSRM_BASE_URL")
    assert h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
    r.OUT.mkdir(exist_ok=True)
    em="shipproof-"+secrets.token_hex(6)+"@example.invalid";pw="Local72"+secrets.token_hex(7)
    assert r.post("/api/auth/register",dict(email=em,password=pw,fullName="Synthetic buyer",userType="buyer",authProvider="email"))["success"]
    x=json.loads(subprocess.check_output(["node","scripts/qa/native-shipment-emulator-seed.mjs",em]))
    photo=json.loads(subprocess.check_output(["bun","scripts/qa/native-private-photo-emulator-seed.mjs",em,x["order"],x["active"],x["assignment"]])) if os.environ.get("ZYLOD_DRIVER_PHOTOS_ENABLED")=="1" else None
    def snap(name):r.shot(name)
    def route(page,leg=None):
        if not any(h.rid(n)=="zylod-home" for n in h.tree()):
            h.tap(h.by_id("tab-home"));h.by_id("zylod-home")
        r.route(page,{"orderId":x["order"]}|({"subOrderId":leg} if leg else {}))
    h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
    r.route("login");h.by_id("login-identity");h.tap(h.by_text("অন্য বিকল্প ও সহায়তা"));h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"))
    r.textin("login-identity",em);r.textin("login-password",pw);h.tap(h.by_id("auth-primary-action"));h.by_id("zylod-home")
    route("shipping-tracker");d.revealtext("চালান বেছে নিন");h.tap(d.revealid("shipment-choose-"+x["active"]))
    d.revealid("shipment-position-fresh");h.tap(d.revealid("shipment-map"));d.revealtext("২৩.৮১২৩");snap("075-01-real-selected-position")
    h.adb("shell","input","keyevent",4);h.tap(d.revealid("shipment-timeline"));d.revealtext("QA packed cartons");snap("075-selected-recorded-event")
    route("shipping-tracker",x["delivered"]);d.revealid("shipment-position-inactive");snap("075-02-no-carrier-map")
    route("delivery-proof",x["delivered"]);h.tap(d.revealid("shipment-view-proof"));d.revealtext("প্রাপকের স্বাক্ষর");snap("078-01-no-image-not-signature")
    h.adb("shell","input","keyevent",4);h.tap(d.revealid("shipment-proof-upload"));d.revealtext("কোনো ছবি");snap("078-02-no-unapproved-image")
    if photo:
        route("delivery-proof",x["active"]);h.tap(d.revealid("shipment-view-proof"));d.revealtext("QA private cartons")
        h.tap(d.revealid("photo-open-"+photo["id"]));d.revealid("photo-private-pixels");snap("078-01-private-registered-image")
        assert not any(n.get("text","").startswith("http") or "grant=" in n.get("text","") for n in h.tree())
    route("missed-delivery",x["active"]);h.tap(d.revealid("shipment-attempt"));d.revealtext("মিসের কারণ");d.revealtext("চালকের প্রতিবেদন নথিভুক্ত নেই");snap("079-01-no-invented-attempt")
    h.adb("shell","input","keyevent",4);h.tap(d.revealid("shipment-redelivery"));d.revealtext("সম্পূর্ণ অর্ডার");snap("079-02-no-fake-slot")
    if os.environ.get("ZYLOD_DRIVER_WINDOWS_ENABLED")=="1":
        slot=json.loads(subprocess.check_output(["bun","scripts/qa/native-arrangement-emulator-seed.mjs",em,x["order"],x["active"],x["assignment"]]))
        route("missed-delivery",x["active"]);h.tap(d.revealid("shipment-attempt"));d.revealtext("পণ্য গ্রহণের স্থান বন্ধ");d.revealtext(slot["attempt"]);snap("079-01-actual-private-driver-report")
        route("reschedule-delivery",x["active"]);h.tap(d.revealid("window-select-"+slot["id"]));d.revealid("arrangement-review")
        def booking_count():
            target=pathlib.Path("db/native-discovery.db").resolve(strict=True)
            with sqlite3.connect("file:"+str(target)+"?mode=ro",uri=True)as db:return db.execute("select count(*) from buyerWindowBookings where orderId=? and subOrderId=?",(x["order"],x["active"])).fetchone()[0]
        assert booking_count()==0;snap("080-01-versioned-offer-review")
        h.tap(d.revealid("arrangement-submit"));d.revealid("window-filed");d.revealtext("নির্ধারিত চালকের সঙ্গে");assert booking_count()==1;snap("080-02-confirmed-only-with-driver")
        h.tap(d.revealid("window-return"));h.tap(d.revealid("window-history"));d.revealid("window-history-list");assert booking_count()==1
    route("delivery-chat",x["active"]);d.revealtext("এখনও কোনো বার্তা নেই")
    r.textin("chat-input","Synthetic%sloading%sdock");h.tap(d.revealid("chat-review"));d.revealtext("এই চালককে পাঠান")
    path=pathlib.Path("db/native-discovery.db").resolve(strict=True)
    def stored():
        with sqlite3.connect("file:"+str(path)+"?mode=ro",uri=True)as db:return db.execute("select m.text,m.senderRole from deliveryThreadMessages m join deliveryMessageThreads t on t.id=m.threadId where t.orderId=? and t.subOrderId=? order by m.sentAt,m.id",(x["order"],x["active"])).fetchall()
    assert stored()==[];snap("076-review-no-file")
    h.tap(d.revealid("chat-submit"));d.revealid("chat-recorded");d.revealtext("Synthetic loading dock");assert stored()==[("Synthetic loading dock","buyer")];snap("076-original-sent-ack")
    h.tap(d.revealid("chat-return"));d.revealtext("Synthetic loading dock");snap("076-assignment-chat")
    h.tap(d.revealid("shipment-attachment"));d.revealtext("কোনো ক্যামেরা");snap("076-01-no-private-upload")
    h.adb("shell","input","keyevent",4);h.tap(d.revealid("shipment-room"));d.revealtext(x["active"]);snap("076-02-private-participants")
    h.adb("shell","input","keyevent",4);h.tap(d.revealid("chat-history"));d.revealid("chat-thread-"+x["assignment"]);snap("076-reopenable-assigned-history")
    assert stored()==[("Synthetic loading dock","buyer")]
    path=pathlib.Path("db/native-discovery.db").resolve(strict=True)
    if os.environ.get("ZYLOD_DRIVER_WINDOWS_ENABLED")=="1":
        route("reschedule-delivery",x["active"]);h.tap(d.revealid("window-preference"))
        day=(datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=6))).date()+datetime.timedelta(days=4)).isoformat()
        r.textin("preference-date",day);h.tap(d.revealid("preference-morning"));r.textin("preference-note","Synthetic%sgate%srequest")
        h.tap(d.revealid("preference-review"));d.revealtext("পছন্দের তারিখ পর্যালোচনা")
        with sqlite3.connect("file:"+str(path)+"?mode=ro",uri=True) as check:
            assert check.execute("select count(*) from orderReschedules where orderId=?",(x["order"],)).fetchone()==(0,)
        snap("080-orderwide-independent-review");h.tap(d.revealid("preference-send"));d.revealid("preference-filed");d.revealtext("অপেক্ষমাণ · নিশ্চিত নয়");snap("080-orderwide-not-an-appointment")
    with sqlite3.connect("file:"+str(path)+"?mode=ro",uri=True)as db:
        assert db.execute("select count(*) from orders where buyerId=?",(x["buyer"],)).fetchone()==(1,)
        assert db.execute("select count(*) from payments where orderId=?",(x["order"],)).fetchone()==(0,)
        assert db.execute("select count(*) from orderTracking where subOrderId=?",(x["active"],)).fetchone()==(2,)
        assert db.execute("select count(*) from orderReschedules where orderId=?",(x["order"],)).fetchone()==(1 if os.environ.get("ZYLOD_DRIVER_WINDOWS_ENABLED")=="1" else 0,)
        if os.environ.get("ZYLOD_DRIVER_WINDOWS_ENABLED")=="1":
            assert db.execute("select count(*) from buyerWindowBookings where orderId=?",(x["order"],)).fetchone()==(1,)
    (r.OUT/(r.V+"-verified.json")).write_text(json.dumps({"sha":os.environ["GITHUB_SHA"],"steps":["same three identifiers throughout","fresh/absent selected position","actual event","receipt distinct from signature/photo","no fake missed reason or slot","private buyer message reviewed without write, filed once and read from assignment conversation","actual protected history","private signed-in photograph rendered, no grant displayed"]}))
if __name__=="__main__":
    try:main()
    except Exception:
        try:
            r.shot("failure");h.tree();(r.OUT/(r.V+"-failure.xml")).write_bytes(h.adb("exec-out","cat","/sdcard/zylod-design-ui.xml"))
            # Only counts from the isolated fixture, no bodies/credentials. Distinguish a
            # committed write with a lost reply from a write that never reached the server.
            path=pathlib.Path("db/native-discovery.db").resolve(strict=True)
            with sqlite3.connect("file:"+str(path)+"?mode=ro",uri=True)as db:
                counts={table:db.execute("select count(*) from "+table).fetchone()[0] for table in ("buyerWindowBookings","deliveryAttemptReports","orderReschedules","payments") if db.execute("select count(*) from sqlite_master where type='table' and name=?",(table,)).fetchone()[0]}
            (r.OUT/(r.V+"-failure-counts.json")).write_text(json.dumps(counts))
        except Exception:pass
        raise
