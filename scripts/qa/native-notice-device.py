#!/usr/bin/env python3
"""092: signed-in account draft/review, isolated promotion consent, original receipt, real Android permission panel."""
import importlib.util,json,os,pathlib,secrets,sqlite3,struct
from urllib.request import Request,urlopen
p=pathlib.Path(__file__).with_name("native-review-filing-device.py");sp=importlib.util.spec_from_file_location("notice_device_helpers",p);r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);h,d=r.h,r.d
out=pathlib.Path("notice-evidence");out.mkdir(exist_ok=True)
def snap(label):
 b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H);(out/(d.V+"-"+label+".png")).write_bytes(b)
def main():
 assert os.environ.get("DATABASE_URL")=="file:../db/native-notice.db" and os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="notice"+secrets.token_hex(5)+"@example.invalid";pw="QaNotice62"+secrets.token_hex(8)
 token=r.post("/api/auth/register",dict(email=email,password=pw,fullName="Synthetic owner",userType="buyer",authProvider="email"))["token"]
 def view():
  with urlopen(Request("http://127.0.0.1:3000/api/notifications/preferences",headers={"Authorization":"Bearer "+token}),timeout=15) as resp:return json.load(resp)["data"]
 def tap(k):h.tap(d.revealid(k))
 assert not view()["accountRecordExists"]
 h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk")
 h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");d.route("login")
 h.by_id("login-identity");h.tap(h.by_text("অন্য বিকল্প ও সহায়তা"));h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);h.tap(h.by_id("auth-primary-action"));h.by_id("zylod-home");d.route("notification-preferences")
 h.by_id("notice-pushOrderUpdates");snap("092-real-account-default");tap("notice-pushPromotions");tap("auth-primary-action");d.revealtext("শুধু এই মাধ্যমে প্রচারে সম্মতি");assert not view()["accountRecordExists"];snap("092-reviewed-one-channel");tap("auth-primary-action");h.by_id("notice-receipt");snap("092-original");v=view();assert v["fields"]["pushPromotions"]==dict(value=True,source="owner_reviewed",revision=1) and all(v["fields"][x]["value"] is False for x in ("emailPromotions","inAppPromotions"))
 h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");d.route("notification-preferences");h.by_id("notice-receipt");tap("auth-primary-action");h.by_id("notice-pushOrderUpdates")
 h.tap(h.by_id("reference-more"));snap("092-menu-after-tap");h.tap(h.by_id("notice-categories"));d.revealid("notice-inAppPromotions");snap("092-01-independent-channels");h.adb("shell","input","keyevent",4)
 h.tap(h.by_id("reference-more"));h.tap(h.by_id("notice-quiet"));d.revealid("notice-sound-silent");snap("092-02-real-quiet-sound");tap("notice-sound-silent");tap("auth-primary-action");assert view()["fields"]["notificationSound"]["source"]=="platform_default";tap("auth-primary-action");h.by_id("notice-receipt");assert view()["fields"]["notificationSound"]["value"]=="silent"
 tap("auth-primary-action");h.by_id("notice-pushOrderUpdates");h.tap(h.by_id("reference-more"));h.tap(h.by_id("notice-system"));d.revealtext("অ্যান্ড্রয়েডের অনুমতি");snap("092-android-permission-separate")
 db=sqlite3.connect("file:"+str(pathlib.Path("db/native-notice.db").resolve(strict=True))+"?mode=ro",uri=True)
 assert [db.execute("select count(*) from "+table).fetchone()[0] for table in ("notificationPreferenceFilings","notificationPreferences","newsletterSubscribers","orders","payments")]==[2,1,0,0,0];db.close()
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],filings=2,automaticEnrollment=False,providerDeliveryTested=False)))
if __name__=="__main__":
 try:main()
 except Exception:
  snap("failure");(out/(d.V+"-failure.xml")).write_bytes(h.adb("exec-out","uiautomator","dump","/dev/tty"));raise
