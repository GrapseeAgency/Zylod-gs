#!/usr/bin/env python3
"""116/117/139: actual supplier account + date window, statement and report, with no synthetic payouts by readers."""
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess,time
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("seller_helper",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("supplier-evidence");out.mkdir(exist_ok=True);cases=[]
def capture(page,tag):
 d.revealid(tag);b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 digest=hashlib.sha256(b).hexdigest();assert all(x["digest"]!=digest for x in cases),"Different views produced identical frames"
 (out/(d.V+"-"+page+".png")).write_bytes(b);cases.append(dict(page=page,node=tag,digest=digest))
def tap(tag):h.tap(d.revealid(tag))
def back():h.adb("shell","input","keyevent","KEYCODE_BACK")
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-supplier-evidence.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="evidence"+secrets.token_hex(4)+"@example.invalid";pw="Test72OK"+secrets.token_hex(6)
 subprocess.run(["bun","scripts/qa/native-supplier-evidence-device-seed.mjs"],env={**os.environ,"QA_SUPPLIER_EMAIL":email,"QA_SUPPLIER_PASSWORD":pw},check=True)
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-supplier-evidence.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  def effects():return [c.execute("select count(*) from "+t).fetchone()[0] for t in ("orders","subOrders","payments","walletTransactions","escrowAccounts","outboundTransferRecords","sellerPayouts","buyerPayouts")]
  original=effects();assert original==[1,2,0,2,1,0,1,1]
  h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
  d.route("login");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  d.route("earnings-dashboard");h.by_id("earnings-dashboard");tap("earnings-period-link");tap("earnings-period-custom");r.textin("earnings-from","2026-12-10");r.textin("earnings-to","2026-12-10");capture("116-01","earnings-period");tap("auth-primary-action")
  d.revealtext("৳২২.২৫");capture("116","earnings-dashboard");d.revealid("earnings-daily");tap("earnings-breakdown-link");d.revealtext("USD");capture("116-02","earnings-breakdown");back()
  tap("auth-primary-action");d.revealtext("৳২২.২৫");capture("139","seller-report-summary");tap("report-details-link");capture("139-01","seller-report-detail");back()
  tap("report-file-link");d.revealtext("২০২৬-১২-১০");capture("139-02","seller-report-file");tap("seller-report-save")
  for _ in range(25):
   top=h.adb("shell","dumpsys","activity","activities").decode(errors="ignore")
   if any("documentsui" in x.lower() and "resumedactivity" in x.lower() for x in top.splitlines()):break
   time.sleep(.5)
  else:raise AssertionError("System document destination chooser did not open")
  back();d.revealtext("সংরক্ষণ বাতিল");back();tap("report-tax-link");capture("139-03","seller-report-tax");tap("report-issued");d.revealtext("সরবরাহকারীর চালান")
  d.route("commission-history");capture("117","settlement-archive");tap("settlement-filter-link");tap("settlement-evidence-no_record");tap("auth-primary-action");d.revealtext("কোনো মিল পাওয়া যায়নি।")
  tap("settlement-filter-link");tap("settlement-evidence-posted_bdt");tap("settlement-period-custom");r.textin("settlement-from","2026-12-10");r.textin("settlement-to","2026-12-10");r.textin("settlement-number","QA-ORDER-116");capture("117-01","settlement-filter");tap("auth-primary-action");d.revealtext("২০২৬-১২-১০");tap("settlement-row-0");d.revealtext("৳৭.২৫");capture("117-02","settlement-detail")
  d.revealtext("qa-earn-bdt-post");tap("settlement-ledger");d.revealtext("৳৭.২৫");assert effects()==original
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,recordedShipments=2,orders=1,settlementWalletPosting="qa-earn-bdt-post",walletCurrency="USD",confirmedBankArrival=False,filePicker="real Android chooser cancelled")))
if __name__=="__main__":main()
