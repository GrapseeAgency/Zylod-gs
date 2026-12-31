#!/usr/bin/env python3
"""100, 100-01, 100-02: exact owner metadata, actual supplier TIN filing and KYC, no real file or third party."""
import os,pathlib,secrets,sqlite3,json,struct,subprocess,importlib.util
from urllib.request import Request,urlopen
sp=importlib.util.spec_from_file_location("tax_h",pathlib.Path(__file__).with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("tax-evidence");out.mkdir(exist_ok=True)
def shot(k):
 b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H);(out/(d.V+"-"+k+".png")).write_bytes(b)
def tap(k):h.tap(h.by_id(k))
def reveal(k):h.tap(d.revealid(k))
def main():
 assert os.environ.get("DATABASE_URL")=="file:../db/native-tax-reference.db" and os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="tax"+secrets.token_hex(5)+"@example.invalid";pw="Fixture72"+secrets.token_hex(7);subprocess.run(["bun","scripts/qa/native-tax-reference-device-seed.mjs"],env={**os.environ,"QA_TAX_EMAIL":email,"QA_TAX_PW":pw},check=True)
 token=r.post("/api/auth/login",dict(email=email,password=pw))["token"]
 def read():
  with urlopen(Request("http://127.0.0.1:3000/api/profile/tax",headers={"Authorization":"Bearer "+token}),timeout=15) as stream:return json.load(stream)["data"]
 init=read();assert init["maskedTaxId"]=="••••A431" and init["canAmend"] and init["documentCount"]==1
 h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");d.route("login");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home");d.route("tax-information")
 h.by_id("tax-register");shot("100-masked-register");tap("tax-open-tin");r.textin("tax-private-input","012345674321");tap("auth-primary-action");h.by_id("tax-review");assert read()["basis"]==init["basis"];shot("100-01-reviewed-masked-only");reveal("tax-confirm-review");tap("auth-primary-action");h.by_id("tax-original");v=read();assert v["maskedTaxId"]=="••••4321" and v["basis"]["verificationStatus"]=="under_review";shot("100-supplier-original")
 h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");d.route("tax-information");h.by_id("tax-original");tap("auth-primary-action");h.by_id("tax-register");reveal("tax-docs");h.by_id("tax-doc-list");reveal("tax-doc-0");h.by_id("tax-doc-detail");d.revealtext(v["documents"][0]["id"]);shot("100-02-selected-certificate-metadata");reveal("tax-support");h.by_id("tax-support-draft");d.revealtext(v["documents"][0]["id"]);shot("100-02-source-specific-unsent-ticket")
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-tax-reference.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  assert c.execute("select count(*) from taxReferenceFilings").fetchone()==(1,);assert c.execute("select count(*) from sellerSupportTickets").fetchone()==(0,);assert c.execute("select count(*) from sellerVerificationDocuments").fetchone()==(1,)
 (out/(d.V+"-tax-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],taxFilings=1,uploadCount=0,tickets=0,issuerVerification=False)))
 sp=importlib.util.spec_from_file_location("cert_qa",pathlib.Path(__file__).with_name("native-tax-certificate-picker.py"));cert=importlib.util.module_from_spec(sp);sp.loader.exec_module(cert);verified=cert.exercise(d,h,shot);(out/(d.V+"-private-cert-verified.json")).write_text(json.dumps(verified))
if __name__=="__main__":
 try:main()
 except Exception:
  shot("100-failure");(out/(d.V+"-100-failure.xml")).write_bytes(h.adb("exec-out","uiautomator","dump","/dev/tty"));raise
