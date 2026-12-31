#!/usr/bin/env python3
"""109 is independent of removing a card. Never enroll a wallet or transfer funds."""
import os,pathlib,secrets,sqlite3,json,importlib.util
spec=importlib.util.spec_from_file_location("review",pathlib.Path(__file__).with_name("native-review-filing-device.py"))
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r);h,d=r.h,r.d
r.OUT=pathlib.Path("digital-method-evidence")
def main():
    assert os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and os.environ["DATABASE_URL"]=="file:../db/native-discovery.db"
    assert h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1";r.OUT.mkdir(exist_ok=True)
    dbpath=pathlib.Path("db/native-discovery.db").resolve(strict=True);assert dbpath.parent==(pathlib.Path.cwd()/"db").resolve()
    pw="Fixture72"+secrets.token_hex(7);email="manual-"+secrets.token_hex(6)+"@example.invalid"
    acc=r.post("/api/auth/register",dict(email=email,password=pw,userType="buyer",authProvider="email",fullName="Synthetic manual buyer"))
    assert acc["success"]
    def unchanged():
        with sqlite3.connect("file:"+str(dbpath)+"?mode=ro",uri=True) as db:
            uid=db.execute("select id from users where email=?",(email,)).fetchone()[0]
            assert db.execute("select count(*) from paymentMethods where userId=?",(uid,)).fetchone()[0]==0
            assert db.execute("select count(*) from orders where buyerId=?",(uid,)).fetchone()[0]==0
    unchanged()
    h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
    r.route("login");h.by_id("login-identity");h.tap(h.by_text("অন্য বিকল্প ও সহায়তা"));h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"))
    r.textin("login-identity",email);r.textin("login-password",pw);h.tap(h.by_id("auth-primary-action"));h.by_id("zylod-home")
    r.route("upi-payment-setup");d.revealtext("এই অ্যাপে সমর্থিত নয়")
    assert not any(n.get("class")=="android.widget.EditText" for n in h.tree() if n.get("package")==h.PKG)
    r.shot("109-root");h.tap(d.revealtext("কেন যুক্ত করা যাচ্ছে না?"));d.revealtext("এই ব্যবস্থা এখন সমর্থিত নয়");r.shot("109-02-unsupported")
    h.adb("shell","input","keyevent",4);h.tap(d.revealtext("স্থানীয় পদ্ধতি দেখুন"));d.revealtext("প্রাপক কনফিগার করা নেই")
    h.tap(d.revealid("manual-review-bkash"));d.revealtext("নির্বাচিত পদ্ধতি পর্যালোচনা করুন");r.shot("109-01-local")
    h.tap(d.revealtext("নির্বাচিত পদ্ধতি পর্যালোচনা করুন"));d.revealtext("পদ্ধতি বাছা টাকা পাঠানো নয়");d.revealid("method-option-Bkash")
    unchanged();(r.OUT/(r.V+"-verified.json")).write_text(json.dumps({"sha":os.environ["GITHUB_SHA"],"steps":["109 unsupported enrollment",
       "109-02 explanation","109-01 inactive Nagad vs configured bKash","049 manual method read, no order or enrollment"]}))
if __name__=="__main__":main()
