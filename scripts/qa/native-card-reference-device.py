#!/usr/bin/env python3
"""110–111 real native register on an isolated emulator. No enrollment credential or payment."""
import importlib.util, json, os, pathlib, secrets, sqlite3, time
from urllib.request import Request, urlopen

spec = importlib.util.spec_from_file_location("review", pathlib.Path(__file__).with_name("native-review-filing-device.py"))
r = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r)
h, d = r.h, r.d
r.OUT = pathlib.Path("card-reference-evidence")


def main():
    assert os.environ["ZYLOD_QA_DISPOSABLE_DB"] == "1"
    assert h.adb("shell", "getprop", "ro.kernel.qemu").strip() == b"1"
    assert os.environ["DATABASE_URL"] == "file:../db/native-discovery.db"
    dbpath = pathlib.Path("db/native-discovery.db").resolve(strict=True)
    assert dbpath.parent == (pathlib.Path.cwd() / "db").resolve()
    r.OUT.mkdir(exist_ok=True)
    email, pw = "card-qa"+secrets.token_hex(6)+"@example.invalid", "Synthetic7"+secrets.token_hex(8)
    acct = r.post("/api/auth/register", dict(email=email, password=pw, fullName="Synthetic buyer", userType="buyer", authProvider="email"))
    uid, token = acct["user"]["id"], acct["token"]
    cardid = "qa-card-"+secrets.token_hex(6)
    # Only a four-character synthetic suffix. No real card, provider or transaction.
    with sqlite3.connect(str(dbpath)) as db:
        db.execute("INSERT INTO paymentMethods(id,userId,type,label,accountNumber,isDefault,createdAt) VALUES(?,?,'card','Sample historical reference','0012',0,CURRENT_TIMESTAMP)",(cardid,uid))
    def records():
        with urlopen(Request("http://127.0.0.1:3000/api/cards",headers={"Authorization":"Bearer "+token}),timeout=10) as resp:
            return json.load(resp)
    def no_inputs():
        assert not any(n.get("class") == "android.widget.EditText" for n in h.tree() if n.get("package") == h.PKG)
    assert records()["enrollment"]["available"] is False
    h.adb("shell","am","start","-W","-n",h.ACTIVITY)
    d.consume_welcome()
    h.by_id("zylod-home")
    r.route("credit-debit-cards")
    h.tap(d.reveal(lambda n: n.get("text") == "প্রবেশ করুন" or n.get("content-desc") == "প্রবেশ করুন", "card login action"))
    h.by_id("login-identity")
    h.tap(h.by_text("অন্য বিকল্প ও সহায়তা"))
    h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"))
    h.tap(h.by_text("নির্বাচন করুন"))
    r.textin("login-identity", email)
    r.textin("login-password", pw)
    h.tap(h.by_id("auth-primary-action"))
    h.get(lambda n:h.rid(n) in ("native-cards-register","zylod-home"), "returned after login")
    h.adb("shell","am","force-stop",h.PKG)
    h.adb("shell","am","start","-W","-n",h.ACTIVITY)
    h.by_id("zylod-home")
    r.route("credit-debit-cards")
    d.revealid("card-reference-"+cardid)
    r.shot("110-register")
    h.tap(d.revealtext("কার্ড যোগ করার তথ্য"))
    d.revealtext("অনুমোদিত প্রদানকারী সংযুক্ত নেই")
    no_inputs()
    r.shot("111-unavailable")
    h.adb("shell","input","keyevent",4)
    h.tap(d.revealid("card-reference-"+cardid))
    d.revealtext("•••• ০০১২")
    d.revealtext("পেমেন্টের জন্য ব্যবহারযোগ্য নয়")
    r.shot("110-01-detail")
    h.tap(d.revealid("card-review-remove"))
    d.revealid("card-confirm-remove")  # wait for the real review frame before capturing
    r.shot("110-02-review")
    h.tap(d.revealid("card-cancel-remove"))
    d.revealid("card-review-remove")
    assert [rec["id"] for rec in records()["data"]] == [cardid]
    h.tap(d.revealid("card-review-remove"))
    button=d.revealid("card-confirm-remove")
    assert button.get("enabled")=="true"
    h.tap(button)  # a single explicit confirm; never retry a deletion in the test
    try:
        until=time.monotonic()+20
        while records()["data"] and time.monotonic()<until:time.sleep(.3)
        assert records()["data"]==[], "After confirmed tap, the server still lists the original synthetic reference"
        d.revealid("card-reference-empty");d.revealtext("সংরক্ষিত কার্ডের রেকর্ড নেই");r.shot("110-empty")
    except Exception:
        tree=h.tree()
        if any(h.rid(n)=="native-cards-register" for n in tree) and not any(n.get("class")=="android.widget.EditText" for n in tree):
            r.shot("110-after-confirm-failure")
            statuses=[n.get("text","") for n in tree if n.get("package")==h.PKG and n.get("text")]
            (r.OUT/(r.V+"-confirm-diagnostic.json")).write_text(json.dumps({"sha":os.environ["GITHUB_SHA"],
                "originalStillListed":any(i["id"]==cardid for i in records()["data"]),"maskedScreenText":statuses},ensure_ascii=False))
        raise
    with sqlite3.connect("file:"+str(dbpath)+"?mode=ro",uri=True) as db:
        assert db.execute("SELECT count(*) FROM orders WHERE buyerId=?",(uid,)).fetchone()[0] == 0
        assert db.execute("SELECT count(*) FROM paymentMethods WHERE userId=?",(uid,)).fetchone()[0] == 0
    (r.OUT/(r.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[r.W,r.H],
        cases=["guest gate","real login","historical suffix","111 no credential inputs","110 detail","cancel no write","one explicit confirm","API absence and native empty state"])))

if __name__ == "__main__":
    main()
