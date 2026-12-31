#!/usr/bin/env python3
"""096: own phone/email, real gated provider detail and reviewed saved handle (never OAuth)."""
import os,pathlib,secrets,sqlite3,json,struct,importlib.util
from urllib.request import Request,urlopen
sp=importlib.util.spec_from_file_location("handles_h",pathlib.Path(__file__).with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("contact-evidence");out.mkdir(exist_ok=True)
def shot(k):
 b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H);(out/(d.V+"-"+k+".png")).write_bytes(b)
def tap(tag):h.tap(h.by_id(tag))
def reveal(tag):h.tap(d.revealid(tag))
def main():
 assert os.environ.get("DATABASE_URL")=="file:../db/native-contact-refs.db" and os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="contacts"+secrets.token_hex(4)+"@example.invalid";pw="Synthetic72"+secrets.token_hex(7);token=r.post("/api/auth/register",dict(email=email,password=pw,fullName="Synthetic contact owner",userType="buyer",authProvider="email"))["token"]
 def read():
  with urlopen(Request("http://127.0.0.1:3000/api/profile/linked-accounts",headers={"Authorization":"Bearer "+token}),timeout=12) as f:return json.load(f)["data"]
 assert read()["accounts"]==[];h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");d.route("login")
 h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home");d.route("linked-accounts")
 h.by_id("linked-phone");h.by_id("linked-email");shot("096-current-real-contacts");reveal("linked-google");h.by_id("linked-detail");shot("096-01-provider-evidence-not-recorded");reveal("linked-disconnect");h.by_id("linked-gate");shot("096-02-alternate-login-not-proven");tap("auth-primary-action");h.by_id("linked-detail");assert read()["accounts"]==[]
 reveal("linked-refs");h.by_id("handle-roster");reveal("handle-add");r.textin("handle-value","nativeFixture96");tap("auth-primary-action");h.by_id("handle-review");assert read()["accounts"]==[];tap("auth-primary-action");h.by_id("handle-original");v=read();assert len(v["accounts"])==1 and v["accounts"][0]["handle"]=="nativeFixture96" and v["effects"]["providerSignInLinked"]==False;shot("096-saved-contact-not-login")
 h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");d.route("linked-accounts");h.by_id("handle-original");tap("auth-primary-action");state=h.get(lambda n:h.rid(n) in {"handle-roster","linked-google"},"reopened own contact controls");
 if h.rid(state)=="linked-google":tap("reference-more");h.by_id("handle-roster")
 reveal("handle-remove-0");h.by_id("handle-review");assert len(read()["accounts"])==1;tap("auth-primary-action");h.by_id("handle-original");assert read()["accounts"]==[];shot("096-original-removed-reference-only")
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-contact-refs.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  assert c.execute("select count(*) from contactHandleFilings where userId=?",(v["ownerId"],)).fetchone()==(2,);assert c.execute("select googleId,authProvider from users where id=?",(v["ownerId"],)).fetchone()==(None,"email")
 (out/(d.V+"-096-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],filings=2,providerLoginChanged=False)))
if __name__=="__main__":
 try:main()
 except Exception:
  shot("096-failure");(out/(d.V+"-096-failure.xml")).write_bytes(h.adb("exec-out","uiautomator","dump","/dev/tty"));raise
