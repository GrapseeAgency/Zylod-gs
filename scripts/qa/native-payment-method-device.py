#!/usr/bin/env python3
"""Real pages 049/050 and a masked, synthetic historical reference. No order or payment."""
import importlib.util,os,pathlib,secrets,json
from urllib.request import Request,urlopen
s=importlib.util.spec_from_file_location("review",pathlib.Path(__file__).with_name("native-review-filing-device.py"))
r=importlib.util.module_from_spec(s);s.loader.exec_module(r)
h,d=r.h,r.d;r.OUT=pathlib.Path("method-evidence");r.OUT.mkdir(exist_ok=True)
def main():
    assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
    email="methods"+secrets.token_hex(5)+"@example.invalid";pw="LocalQa72"+secrets.token_hex(8)
    reg=r.post("/api/auth/register",dict(email=email,password=pw,fullName="Synthetic buyer",userType="buyer",authProvider="email"));token=reg["token"]
    def api(path,data=None):
        req=Request("http://127.0.0.1:3000"+path,headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"},data=json.dumps(data).encode() if data is not None else None)
        with urlopen(req,timeout=15) as f:return json.load(f)["data"]
    # A local unverified mobile label is not a linked funding source. Never use a card number here.
    rid=api("/api/payment-methods",dict(type="bKash",label="QA reference",accountNumber="01700001234"))["id"]
    h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");r.route("payment-method")
    h.tap(d.revealid("method-login"));h.by_id("login-identity")
    h.tap(h.by_text("অন্য বিকল্প ও সহায়তা"));h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"))
    r.textin("login-identity",email);r.textin("login-password",pw);h.tap(h.by_id("auth-primary-action"))
    h.get(lambda n:h.rid(n) in ("native-ordinary-method","zylod-home"),"buyer login")
    h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");r.route("payment-method")
    h.tap(d.revealid("method-option-Wallet"));d.revealtext("ওয়ালেট পেমেন্ট পর্যালোচনা");r.shot("049-01-wallet")
    h.tap(d.revealid("method-option-Bank"));d.revealtext("পদ্ধতি বাছা টাকা পাঠানো নয়");r.shot("049-02-bank")
    h.tap(d.revealid("method-option-Cod"));d.revealtext("যোগ্যতা থাকলেও");r.shot("049-03-cod")
    h.tap(d.revealid("open-instrument-setup"));h.tap(d.revealid("review-setup-types"));d.revealtext("সিভিভি বা পিন");r.shot("050-01-no-enrollment")
    assert not any(n.get("class")=="android.widget.EditText" and n.get("package")==h.PKG for n in h.tree())
    h.adb("shell","input","keyevent",4);h.tap(d.revealid("saved-method-"+rid));d.revealtext("•••• ১২৩৪");r.shot("050-02-masked")
    assert not any("01700001234" in n.get("text","") for n in h.tree()) and len(api("/api/payment-methods"))==1 and not api("/api/orders")
    # Return from 050 to the actual 049 parent, not Home. From that warm
    # read-only screen the next Android VIEW intent must open immediately.
    h.adb("shell","input","keyevent",4);h.by_id("native-instrument-setup")
    h.adb("shell","input","keyevent",4);h.by_id("native-ordinary-method")
    h.adb("shell","am","start","-W","-n",h.ACTIVITY,"-a","android.intent.action.VIEW","-d","zylod://explore")
    h.by_id("discovery-explore");r.shot("warm-049-to-explore")
    assert not api("/api/orders") and len(api("/api/payment-methods"))==1
    (r.OUT/(r.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],physical=[r.W,r.H],cases=["wallet review","manual pending","COD eligibility","no enrollment controls","masked real saved reference","049 retained Back","warm external Explore","zero orders"])))
if __name__=="__main__":
    try:main()
    except Exception:
        if not any(h.rid(n) in ("design-001-login","login-password","login-identity") for n in h.tree()):r.shot("failure")
        raise
