#!/usr/bin/env python3
"""093 display preferences: independent owner, separate field evidence, no new publication or account mutation."""
import os,pathlib,secrets,struct,sqlite3,json,importlib.util
from urllib.request import Request,urlopen
sp=importlib.util.spec_from_file_location("privacy_h",pathlib.Path(__file__).with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("rights-evidence");out.mkdir(exist_ok=True)
def shot(k):
 b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H);(out/(d.V+"-"+k+".png")).write_bytes(b)
def tap(tag):h.tap(d.revealid(tag))
def main():
 assert os.environ.get("DATABASE_URL")=="file:../db/native-rights.db" and os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="display"+secrets.token_hex(5)+"@example.invalid";pw="QaPrivacy72"+secrets.token_hex(8);token=r.post("/api/auth/register",dict(email=email,password=pw,fullName="Synthetic owner",userType="buyer",authProvider="email"))["token"]
 def read():
  with urlopen(Request("http://127.0.0.1:3000/api/profile/privacy",headers={"Authorization":"Bearer "+token}),timeout=15) as res:return json.load(res)["data"]
 assert not read()["configured"];h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");assert h.adb("shell","pm","clear",h.PKG).strip()==b"Success"
 h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");d.route("login")
 h.by_id("login-identity");h.tap(h.by_id("reference-more"));h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);h.tap(h.by_id("auth-primary-action"));h.by_id("zylod-home");d.route("privacy-settings")
 h.by_id("privacy-visibility");shot("093-default-real-controls");tap("privacy-visibility");tap("privacy-choice-private");tap("auth-primary-action");d.revealtext("ব্যক্তিগত যোগাযোগও প্রকাশ করা হবে না");assert read()["fields"]["profileVisibility"]["value"]=="public";shot("093-review-preference-only");tap("auth-primary-action");h.by_id("privacy-original")
 v=read();assert v["fields"]["profileVisibility"]==dict(value="private",source="owner_selected",revision=1) and v["fields"]["showPhone"]["source"]=="platform_default" and not v["effects"]["storefrontDirectorySuppression"];shot("093-original-no-publicity-change")
 h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");d.route("privacy-settings");h.by_id("privacy-original");tap("auth-primary-action");h.by_id("privacy-cookie");tap("privacy-cookie");d.revealtext("ওয়েব কুকি");shot("093-01-web-cookie-scope")
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-rights.db").resolve(strict=True))+"?mode=ro",uri=True) as db:assert db.execute("select count(*) from displayPrivacyFilings where userId=?",(v["ownerId"],)).fetchone()==(1,)
 (out/(d.V+"-display-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],filings=1,publicContactPublication=False)))
if __name__=="__main__":
 try:main()
 except Exception:
  # Only class/method frames from our app, never exception messages or field contents.
  frames=[v.strip() for v in h.adb("shell","logcat","-b","crash","-d","-v","raw").decode(errors="replace").splitlines() if v.strip().startswith("at com.zylod.wholesale.")]
  (out/(d.V+"-display-frames.txt")).write_text("\n".join(frames[-64:]))
  shot("093-failure");(out/(d.V+"-093-failure.xml")).write_bytes(h.adb("exec-out","uiautomator","dump","/dev/tty"));raise
