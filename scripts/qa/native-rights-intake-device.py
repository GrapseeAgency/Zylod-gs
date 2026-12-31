#!/usr/bin/env python3
"""097/093-02: real reviewed synthetic ticket, never call the account suspension/deletion writer."""
import os,pathlib,secrets,struct,sqlite3,json,importlib.util
from urllib.request import Request,urlopen
sp=importlib.util.spec_from_file_location("rights_h",pathlib.Path(__file__).with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("rights-evidence");out.mkdir(exist_ok=True)
def shot(k):
 b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H);(out/(d.V+"-"+k+".png")).write_bytes(b)
def tap(tag):h.tap(d.revealid(tag))
def main():
 assert os.environ.get("DATABASE_URL")=="file:../db/native-rights.db" and os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="rights"+secrets.token_hex(5)+"@example.invalid";pw="QaRights72"+secrets.token_hex(8);token=r.post("/api/auth/register",dict(email=email,password=pw,fullName="Synthetic owner",userType="buyer",authProvider="email"))["token"]
 def api(path):
  with urlopen(Request("http://127.0.0.1:3000"+path,headers={"Authorization":"Bearer "+token}),timeout=15) as res:return json.load(res)["data"]
 def hist():return api("/api/legal/data-rights?view=history&source=reviewed")["items"]
 assert not api("/api/legal/data-rights")["reauthentication"]["recent"] and hist()==[]
 h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");d.route("login")
 h.by_id("login-identity");h.tap(h.by_id("reference-more"));h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);h.tap(h.by_id("auth-primary-action"));h.by_id("zylod-home");d.route("delete-account")
 h.by_text("মুছে ফেলার আগে যা জানা দরকার");shot("097-request-not-deactivation");tap("rights-effects");d.revealtext("এখনই বন্ধ বা মুছে যাবে না");shot("097-01-effects");h.adb("shell","input","keyevent",4)
 tap("auth-primary-action");assert h.by_id("auth-primary-action").get("enabled")=="false";tap("rights-consent");assert hist()==[];shot("097-reviewed-before-filing");tap("auth-primary-action");h.by_id("rights-original");rows=hist();assert len(rows)==1 and rows[0]["requestType"]=="deletion" and not any(rows[0][k] for k in ("exportGenerated","accountDeactivated","erasurePerformed"));shot("097-03-immutable-original")
 tap("rights-ticket-status");d.revealtext("সহায়তা টিকিট (বর্তমান)");shot("097-03-separate-current-ticket");assert api("/api/profile/me")["accountStatus"]=="active"
 h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");d.route("data-rights");h.by_id("rights-original");assert hist()==rows;tap("auth-primary-action");h.by_id("rights-kind-access");tap("rights-history");d.revealid("rights-history-"+rows[0]["id"]);shot("093-02-actual-history")
 db=sqlite3.connect("file:"+str(pathlib.Path("db/native-rights.db").resolve(strict=True))+"?mode=ro",uri=True);assert [db.execute("select count(*) from "+t).fetchone()[0] for t in ("privacyRequestFilings","supportTickets","orders","payments")]==[1,1,0,0];db.close()
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],onePrivateRequest=True,erasurePerformed=False,accountActive=True)))
if __name__=="__main__":
 try:main()
 except Exception:
  # Only class/method frames from our app, never exception messages or field contents.
  frames=[v.strip() for v in h.adb("shell","logcat","-b","crash","-d","-v","raw").decode(errors="replace").splitlines() if v.strip().startswith("at com.zylod.wholesale.")]
  (out/(d.V+"-rights-frames.txt")).write_text("\n".join(frames[-64:]))
  shot("failure");(out/(d.V+"-failure.xml")).write_bytes(h.adb("exec-out","uiautomator","dump","/dev/tty"));raise
