#!/usr/bin/env python3
"""Read-only native buyer verification, criteria and evidence. Does not access identity files."""
import os,pathlib,secrets,struct,sqlite3,json,importlib.util
from urllib.request import Request,urlopen
sp=importlib.util.spec_from_file_location("verify_helpers",pathlib.Path(__file__).with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("verification-evidence");out.mkdir(exist_ok=True)
def shot(k):
 b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H);(out/(d.V+"-"+k+".png")).write_bytes(b)
def main():
 assert os.environ.get("DATABASE_URL")=="file:../db/native-verification.db" and os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="verify"+secrets.token_hex(6)+"@example.invalid";pw="QaVerify71"+secrets.token_hex(8);token=r.post("/api/auth/register",dict(email=email,password=pw,fullName="Synthetic buyer",userType="buyer",authProvider="email"))["token"]
 def current():
  with urlopen(Request("http://127.0.0.1:3000/api/profile/verification",headers={"Authorization":"Bearer "+token}),timeout=15) as res:return json.load(res)["data"]
 v=current();assert v["role"]=="buyer" and v["supplierReview"] is None and v["contacts"]=={"email":"unverified","phone":"not_recorded"}
 h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");d.route("login")
 h.by_id("login-identity");h.tap(h.by_text("অন্য বিকল্প ও সহায়তা"));h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);h.tap(h.by_id("auth-primary-action"));h.by_id("zylod-home");d.route("account-verification-badge")
 h.by_text("ব্যবসার যাচাইকরণ অবস্থা");d.revealtext("যাচাই হয়নি");d.revealtext("নথিভুক্ত নেই");shot("098-buyer-no-invented-badge")
 h.tap(d.revealid("verification-criteria"));d.revealtext("সরবরাহকারীর অনুমোদন প্রযোজ্য নয়");shot("098-01-criteria-for-buyer")
 h.tap(d.revealid("verification-open-proof"));d.revealtext("কোনো নথি খোলা বা আপলোড করা হয়নি");d.revealtext("ফোন");shot("098-02-own-contact-evidence")
 h.adb("shell","input","keyevent",4);h.by_text("ব্যাজ পাওয়ার শর্ত");h.adb("shell","input","keyevent",4);h.by_text("ব্যবসার যাচাইকরণ অবস্থা");assert current()==v
 db=sqlite3.connect("file:"+str(pathlib.Path("db/native-verification.db").resolve(strict=True))+"?mode=ro",uri=True);assert db.execute("select count(*) from sellerVerificationDocuments").fetchone()==(0,);db.close()
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],buyerOnly=True,privateFileReads=0)))
if __name__=="__main__":
 try:main()
 except Exception:
  shot("failure");(out/(d.V+"-failure.xml")).write_bytes(h.adb("exec-out","uiautomator","dump","/dev/tty"));raise
