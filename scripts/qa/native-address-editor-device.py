#!/usr/bin/env python3
"""Actual app entry, review-before-write, registered book, default and delete. Local QA only."""
import importlib.util,json,os,pathlib,secrets
from urllib.request import Request,urlopen
spec=importlib.util.spec_from_file_location("review",pathlib.Path(__file__).with_name("native-review-filing-device.py"))
r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r)
d,h=r.d,r.h;r.OUT=pathlib.Path("address-evidence");r.OUT.mkdir(exist_ok=True)
def main():
    assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
    email="address"+secrets.token_hex(5)+"@example.invalid";pw="LocalQa72"+secrets.token_hex(8)
    token=r.post("/api/auth/register",dict(email=email,password=pw,fullName="Synthetic buyer",userType="buyer",authProvider="email"))["token"]
    def own():
        with urlopen(Request("http://127.0.0.1:3000/api/addresses",headers={"Authorization":"Bearer "+token}),timeout=15) as f:return json.load(f)["data"]
    def primary():h.tap(h.by_id("address-primary"))
    def matched():
        # The receipt and current record have separate evidence. Only re-read;
        # never send the address mutation again when checking an acknowledgement.
        state=h.get(lambda n:h.rid(n) in ("address-current-match","address-current-unknown"),"original address receipt, current read")
        if h.rid(state)=="address-current-unknown":
            r.shot("current-read-unconfirmed")
            h.tap(d.revealid("address-refresh-receipt"))
        h.by_id("address-current-match")
    def home_route(name,params=None):
        h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY)
        d.consume_welcome();h.by_id("zylod-home");r.route(name,params)
    home_route("add-address");h.tap(d.revealid("address-sign-in"));h.by_id("login-identity")
    h.tap(h.by_text("অন্য বিকল্প ও সহায়তা"));h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"))
    r.textin("login-identity",email);r.textin("login-password",pw);h.tap(h.by_id("auth-primary-action"))
    h.get(lambda n:h.rid(n) in ("zylod-home","native-address-create"),"completed buyer login")
    home_route("add-address");h.by_id("address-field-contactName");primary();d.revealtext("সঠিক তথ্য দিন")
    r.textin("address-field-contactName","Local%sRecipient");r.textin("address-field-contactPhone","01700000000")
    h.tap(d.revealtext("জেলা ও শহর নির্বাচন"));d.revealtext("সরকারি এলাকা তালিকা নয়")
    for k,v in [("district","Dhaka"),("upazila","Savar"),("city","Dhaka"),("postalCode","1200")]:r.textin("address-field-"+k,v)
    r.shot("046-01-geography");primary()
    for k,v in [("addressLine1","Synthetic%sstreet"),("label","Fixture%sshop")]:r.textin("address-field-"+k,v)
    primary();d.revealtext("ঠিকানা যাচাই");assert own()==[];r.shot("046-02-before-write")
    primary();matched();r.shot("046-03-receipt")
    rows=own();assert len(rows)==1 and rows[0]["upazila"]=="Savar" and rows[0]["label"]=="Fixture shop" and rows[0]["isDefault"] is True
    key=rows[0]["id"];primary()
    home_route("address-book");h.tap(d.revealid("address-edit-"+key));h.by_id("native-address-edit")
    # Append, rather than replacing unrelated fields in the real native Editable.
    h.tap(d.revealid("address-field-label"));h.adb("shell","input","keyevent",123);h.adb("shell","input","text","%supdated");
    if b"mInputShown=true" in h.adb("shell","dumpsys","input_method"):h.adb("shell","input","keyevent",4)
    primary();d.revealtext("পরিবর্তিত ঠিকানার পর্যালোচনা");assert own()[0]["label"]=="Fixture shop";r.shot("047-01-patch-preview")
    primary();matched();assert own()[0]["label"]=="Fixture shop updated";primary()
    home_route("edit-address",{"addressId":key});h.tap(d.revealid("address-delete"));d.revealtext("শুধু এই সংরক্ষিত ঠিকানাটি মুছবেন");assert len(own())==1;r.shot("047-02-delete-preview")
    primary();d.revealtext("মুছে ফেলার রসিদ পাওয়া গেছে");assert not own()
    (r.OUT/(r.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],physical=[r.W,r.H],cases=["guest login","missing contact","separate district and upazila","preview no writes","created one","edit preview unchanged","edited exact row","confirmed deletion"])))
if __name__=="__main__":
    try:main()
    except Exception:
        if not any(h.rid(n) in ("design-001-login","login-password","login-identity") for n in h.tree()):r.shot("failure")
        raise
