#!/usr/bin/env python3
"""Actual owner profile/session navigation on a synthetic API34 buyer. No third-party requests."""
import pathlib,os,struct,importlib.util,secrets,sqlite3,json
from urllib.request import Request,urlopen
def module(name,filename):
 s=importlib.util.spec_from_file_location(name,pathlib.Path(__file__).with_name(filename));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
d=module("owner_discovery","native-discovery-device.py");h=d.h
r=module("owner_auth","native-review-filing-device.py")
out=pathlib.Path("owner-profile-evidence");out.mkdir(exist_ok=True)
def pic(label):
 b=h.adb("exec-out","screencap","-p");assert b.startswith(b"\x89PNG\r\n\x1a\n") and struct.unpack(">II",b[16:24])==(d.W,d.H)
 (out/(d.V+"-"+label+".png")).write_bytes(b)
def tap(id):h.tap(d.revealid(id))
def main():
 assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="owner"+secrets.token_hex(6)+"@example.invalid";pw="LocalQa72"+secrets.token_hex(8);name="পরীক্ষার ক্রেতা"
 original=r.post("/api/auth/register",dict(email=email,password=pw,fullName=name,userType="buyer",authProvider="email"));assert original["success"];head={"Authorization":"Bearer "+original["token"]}
 def other_session(): 
  with urlopen(Request("http://127.0.0.1:3000/api/auth/session-info",headers=head),timeout=15) as reply:return json.load(reply)["success"]
 with urlopen(Request("http://127.0.0.1:3000/api/profile/me",headers=head),timeout=15) as profile_reply:
  actual=json.load(profile_reply)["data"];assert actual["buyerProfile"]["fullName"]==name and actual["userType"]=="buyer"
 assert other_session();h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk")
 h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");d.route("login")
 h.by_id("login-identity");h.tap(h.by_text("অন্য বিকল্প ও সহায়তা"));h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);h.tap(h.by_id("auth-primary-action"));h.by_id("zylod-home");tap("tab-profile")
 # A pending owner read isn't an invitation to swipe the entire device. Wait
 # for a terminal app state before scrolling or checking the bound owner's name.
 pic("088-after-profile-tab");result=h.get(lambda n:h.rid(n) in ("profile-summary","profile-retry","profile-guest","login-identity"),"terminal buyer profile UI")
 if h.rid(result)=="profile-retry":
  pic("088-first-read-unavailable");h.tap(result);result=h.get(lambda n:h.rid(n) in ("profile-summary","profile-guest"),"retried buyer profile")
 assert h.rid(result)=="profile-summary",("unexpected profile state",h.rid(result))
 h.by_text(name);d.revealid("profile-orders");pic("088-current-buyer");tap("profile-summary");d.revealtext(name);d.revealtext("নথিভুক্ত পূরণের হার");pic("088-01-summary")
 h.adb("shell","input","keyevent",4);tap("profile-quick");d.revealid("owner-route-wishlist");assert "owner-route-seller-dashboard" not in [h.rid(n) for n in h.tree()];pic("088-02-buyer-actions")
 h.adb("shell","input","keyevent",4);module("android_avatar_picker","native-owner-profile-avatar.py").verify_avatar(d,h,tap,pic)
 module("android_identity_form","native-owner-profile-identity.py").verify_identity(d,h,tap,pic,head)
 tap("owner-route-account-settings");d.revealtext("অ্যাকাউন্ট ও নিরাপত্তা পরিচালনা");pic("091-current-settings");tap("owner-security");d.revealid("owner-route-forgot-password");pic("091-01-security");tap("owner-sessions");d.revealtext("মেয়াদ:");d.revealtext("অন্য সক্রিয় সেশন");pic("091-02-current-session")
 tap("owner-review-logout");d.revealtext("এই সেশন বন্ধ করবেন");pic("091-confirm-before-sign-out");tap("owner-logout-cancel");d.revealid("owner-review-logout");assert other_session()
 tap("owner-review-logout");tap("auth-primary-action");d.revealid("owner-settings-guest");assert other_session();pic("091-only-current-session-closed")
 print("Actual role-scoped buyer profile, real account data and current-session confirmation/cancellation. Another session for this same account remained valid after explicit logout.")
try:main()
except BaseException:
 try:
  pic("failure");(out/(d.V+"-failure.xml")).write_bytes(h.adb("exec-out","uiautomator","dump","/dev/tty"))
 finally:raise
