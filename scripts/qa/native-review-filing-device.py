#!/usr/bin/env python3
"""Actual guest/login/review screens against a fresh local database. Never calls an external endpoint."""
import importlib.util, json,os,pathlib,secrets,shlex,struct,time
from urllib.request import Request,urlopen
from urllib.parse import urlencode
s=importlib.util.spec_from_file_location("flow",pathlib.Path(__file__).with_name("native-discovery-device.py"))
d=importlib.util.module_from_spec(s);s.loader.exec_module(d)
h=d.h;V=d.V;W,H,D=d.W,d.H,d.D;OUT=pathlib.Path("review-evidence")
def route(name,params=None):
    uri="zylod://"+name+("?"+urlencode(params) if params else "")
    assert "Error:" not in h.adb("shell","am start -W -n "+h.ACTIVITY+" -a android.intent.action.VIEW -d "+shlex.quote(uri)).decode()
def shot(label):
    b=h.adb("exec-out","screencap","-p");assert b.startswith(b"\x89PNG\r\n\x1a\n") and struct.unpack(">II",b[16:24])==(W,H)
    (OUT/(V+"-"+label+".png")).write_bytes(b)
def textin(tag,value):
    h.tap(d.revealid(tag));h.adb("shell","input","text",value)
    if "mInputShown=true" in h.adb("shell","dumpsys","input_method").decode(errors="ignore"):h.adb("shell","input","keyevent",4)
def post(path,data):
    with urlopen(Request("http://127.0.0.1:3000"+path,headers={"content-type":"application/json"},data=json.dumps(data).encode()),timeout=15) as r:return json.load(r)
def main():
    assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
    email="review"+secrets.token_hex(6)+"@example.invalid";pw="LocalQa72"+secrets.token_hex(8)
    original=post("/api/auth/register",{"email":email,"password":pw,"fullName":"Local review fixture","userType":"buyer","authProvider":"email"})
    assert original["success"]; token=original["token"];product="qa-discovery-bundle"
    def mine():
        req=Request("http://127.0.0.1:3000/api/reviews?view=mine&productId="+product,headers={"Authorization":"Bearer "+token})
        with urlopen(req,timeout=15) as r:return json.load(r)["data"]
    assert mine() is None
    h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
    route("write-review",{"productId":product});h.by_text("ক্রেতা অ্যাকাউন্টে প্রবেশ করা প্রয়োজন");shot("029-guest")
    h.tap(h.by_text("ক্রেতা হিসেবে প্রবেশ করুন"));h.by_id("login-identity")
    h.tap(h.by_text("অন্য বিকল্প ও সহায়তা"));h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"))
    textin("login-identity",email);textin("login-password",pw);h.tap(h.by_id("auth-primary-action"))
    h.get(lambda n:h.rid(n) in ("zylod-home","review-star-1"),"completed actual buyer login")
    route("write-review",{"productId":product});d.revealtext("QA Discovery Bundle")
    h.tap(h.by_id("review-preview"));d.revealtext("১ থেকে ৫-এর মধ্যে একটি রেটিং")
    h.tap(d.revealid("review-star-4"));textin("review-comment","Local%smaterial%sreview");shot("029-01-draft")
    h.tap(d.revealid("review-add-photos"));h.tap(d.revealid("review-photo-source"));d.revealtext("ছবি নেওয়ার মাধ্যম");shot("030-01-sources")
    h.tap(d.revealid("review-gallery"))
    # Native app selectors intentionally ignore system windows. Verify the actual resumed picker here.
    for _ in range(30):
        win=h.adb("shell","dumpsys","activity","activities").decode(errors="ignore")
        resumed=" ".join(line.lower() for line in win.splitlines() if "resumedactivity" in line.lower())
        if any(component in resumed for component in ("documentsui","photopicker","picker.getcontent")):break
        time.sleep(.5)
    else:raise AssertionError("System image picker did not become the resumed activity")
    h.adb("shell","input","keyevent",4);h.tap(d.revealid("review-photos-done"));d.revealtext("Local material review")
    h.tap(h.by_id("review-preview"));d.revealtext("প্রকাশের আগে দেখে নিন");assert mine() is None;shot("029-02-before-publish")
    h.tap(h.by_id("review-submit"));d.revealtext("পর্যালোচনা জমা হয়েছে");d.revealtext("যাচাইকৃত কেনাকাটার চিহ্ন নেই");shot("029-03-receipt")
    record=mine();assert record["comment"]=="Local material review" and record["rating"]==4 and record["verifiedPurchase"] is False and record["images"]==[]
    h.tap(d.revealtext("পণ্যের পর্যালোচনা দেখুন"));h.by_id("review-archive");d.revealid("review-root-"+record["id"]);shot("027-real-root")
    (OUT/(V+"-verified.json")).write_text(json.dumps({"sha":os.environ["GITHUB_SHA"],"size":[W,H],"cases":["actual guest gate","actual login","explicit rating","cancel gallery","draft maintained","preview no write","one confirmed review","public archive actual record"]}))
if __name__=="__main__":
    OUT.mkdir(exist_ok=True)
    try:main()
    except Exception:
        # Never retain account entry contents in failure evidence.
        try:
            if not any(h.rid(n) in ("design-001-login","login-identity","login-password") for n in h.tree()):
                shot("failure");(OUT/(V+"-failure.xml")).write_bytes(h.adb("exec-out","cat","/sdcard/zylod-design-ui.xml"))
        except Exception:pass
        raise
