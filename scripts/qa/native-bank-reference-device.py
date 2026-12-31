#!/usr/bin/env python3
"""Native 107/108 through the real app and a disposable local merchant API only."""
import importlib.util,json,os,pathlib,secrets,sqlite3
from urllib.request import Request,urlopen
s=importlib.util.spec_from_file_location("qa",pathlib.Path(__file__).with_name("native-review-filing-device.py"))
r=importlib.util.module_from_spec(s);s.loader.exec_module(r);h,d=r.h,r.d
r.OUT=pathlib.Path("bank-reference-evidence")
def main():
    assert os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and os.environ["DATABASE_URL"]=="file:../db/native-discovery.db"
    assert h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
    dbpath=pathlib.Path("db/native-discovery.db").resolve(strict=True);assert dbpath.parent==(pathlib.Path.cwd()/"db").resolve()
    r.OUT.mkdir(exist_ok=True)
    email="bank-"+secrets.token_hex(6)+"@example.invalid";pw="Synthetic72"+secrets.token_hex(7)
    account=r.post("/api/auth/register",dict(email=email,password=pw,fullName="Synthetic buyer",userType="buyer",authProvider="email"))
    auth={"Authorization":"Bearer "+account["token"],"Content-Type":"application/json"}
    def api(path,body=None):
        with urlopen(Request("http://127.0.0.1:3000"+path,headers=auth,data=json.dumps(body).encode() if body is not None else None),timeout=15) as result:return json.load(result)
    def book():return api("/api/bank-accounts")["data"]
    older=api("/api/bank-accounts",dict(bankName="PriorFixture",accountHolderName="FixtureBuyer",accountNumber="QA-A-000012",isDefault=True))["data"]
    assert older["last4"]=="0012" and older["isDefault"] and older["verified"] is False
    h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
    r.route("login");h.by_id("login-identity");h.tap(h.by_text("অন্য বিকল্প ও সহায়তা"));h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"))
    r.textin("login-identity",email);r.textin("login-password",pw);h.tap(h.by_id("auth-primary-action"));h.by_id("zylod-home")
    r.route("bank-accounts");d.revealid("bank-row-"+older["id"]);r.shot("107-masked-register");h.tap(d.revealid("bank-add"))
    h.by_id("bank-reference-form");h.tap(d.revealid("bank-form-action"));d.revealtext("সম্পূর্ণ ও সঠিক তথ্য দিন")
    for f,v in [("Bank","SecondFixture"),("Holder","BuyerExample"),("Number","QA-B-000012"),("Branch","SyntheticBranch")]:r.textin("bank-field-"+f,v)
    h.tap(h.by_id("bank-form-action"));d.revealtext("সংরক্ষণের আগে তথ্য দেখুন");d.revealtext("০০১২")
    assert len(book())==1 and not any("QA-B-000012" in n.get("text","") for n in h.tree());r.shot("108-01-masked-review-no-write")
    h.tap(h.by_id("bank-form-action"));h.by_id("bank-open-records");r.shot("108-02-original-receipt")
    records=book();assert len(records)==2
    current=next(x for x in records if x["id"]!=older["id"])
    assert current["last4"]=="0012" and not current["isDefault"] and not current["settlementAuthorized"]
    h.tap(h.by_id("bank-open-records"));h.tap(d.revealid("bank-row-"+current["id"]));d.revealtext("SyntheticBranch")
    h.tap(d.revealid("bank-review-preference"));h.tap(d.revealid("bank-confirm-action"));d.revealid("bank-choose-preferred")
    assert [x["id"] for x in book() if x["isDefault"]]==[current["id"]]
    h.tap(d.revealid("bank-row-"+older["id"]));h.tap(d.revealid("bank-review-removal"));h.tap(d.revealid("bank-cancel-action"));assert len(book())==2
    h.tap(d.revealid("bank-review-removal"));h.tap(d.revealid("bank-confirm-action"));d.revealid("bank-choose-preferred")
    assert [x["id"] for x in book()]==[current["id"]]
    with sqlite3.connect("file:"+str(dbpath)+"?mode=ro",uri=True) as db:
        assert db.execute("select count(*) from orders").fetchone()[0]==0 and db.execute("select count(*) from payments").fetchone()[0]==0
    (r.OUT/(r.V+"-verified.json")).write_text(json.dumps({"sha":os.environ["GITHUB_SHA"],"steps":["real sign-in and owned masked register",
        "validation, 108 masked review/no write","108 actual original filing receipt","107 explicit preference and cancellation","exact removal despite shared last4","no order/payment"]}))
if __name__=="__main__":
    try:main()
    except BaseException:
        # Only UI test IDs, never the typed account, login, bank details or raw XML.
        try:
            r.OUT.mkdir(exist_ok=True)
            nodes=h.tree()
            safe=sorted({h.rid(n) for n in nodes if h.rid(n).startswith(("bank-","auth-primary-","tab-"))})
            (r.OUT/(r.V+"-failure-controls.json")).write_text(json.dumps({"visible_controls":safe,"sha":os.environ.get("GITHUB_SHA")}))
        finally:raise
