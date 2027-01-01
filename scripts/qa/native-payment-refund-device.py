#!/usr/bin/env python3
"""Native pages 113–115 on an isolated database. Distinct route nodes and captured app frames are both required."""
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("evidence_helper",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("payment-refund-evidence");out.mkdir(exist_ok=True)
cases=[]
def tap(tag):h.tap(d.revealid(tag))
def capture(page,tag):
 d.revealid(tag);b=h.adb("exec-out","screencap","-p")
 assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 digest=hashlib.sha256(b).hexdigest();assert all(x["sha256"]!=digest for x in cases),"Unrelated states returned the same app frame"
 (out/(d.V+"-"+page+".png")).write_bytes(b);cases.append(dict(page=page,node=tag,sha256=digest))
def back():h.adb("shell","input","keyevent","KEYCODE_BACK")
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-payment-refund.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="evidence"+secrets.token_hex(4)+"@example.invalid";pw="Test72OK"+secrets.token_hex(6)
 subprocess.run(["bun","scripts/qa/native-payment-refund-device-seed.mjs"],env={**os.environ,"QA_EVIDENCE_EMAIL":email,"QA_EVIDENCE_PASSWORD":pw},check=True)
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-payment-refund.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  def effects():return [c.execute("select count(*) from "+t).fetchone()[0] for t in ("orders","payments","returnRequests","refunds","walletTransactions","outboundTransferRecords")]
  before=effects();assert before==[1,2,1,1,1,1]
  h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
  d.route("payment-failed");d.revealtext("নিজের রেকর্ড দেখতে প্রবেশ করুন");capture("114-guest","evidence-problem");tap("auth-primary-action")
  h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  d.route("payment-pending?orderId=qa-evidence-order&register=attempts");h.by_id("evidence-list-pending");tap("evidence-attempt-0");d.revealtext("QA-REPORTED-ONE");capture("113","attempt-record")
  tap("attempt-open-instructions");capture("113-01","attempt-instructions");back();tap("attempt-open-proof");d.revealtext("দাখিলের সময়");capture("113-02","attempt-proof")
  proof_spec=importlib.util.spec_from_file_location("private_picker",p.with_name("native-payment-refund-private-picker.py"));proof=importlib.util.module_from_spec(proof_spec);proof_spec.loader.exec_module(proof);proof.exercise(d,h,r,c,capture);assert effects()==before
  subprocess.run(["bun","scripts/qa/native-payment-refund-device-seed.mjs","advance"],check=True)
  tap("attempt-open-refresh");d.revealtext("জমা দেওয়া রেফারেন্স গৃহীত হয়নি");capture("113-03-after-change","attempt-refresh");assert effects()==before
  d.route("payment-failed?attemptId=qa-attempt-failed&orderId=qa-evidence-order");d.revealtext("QA-HISTORIC-TWO");capture("114","attempt-record")
  tap("attempt-open-reason");d.revealtext("ব্যর্থতার উৎস নিশ্চিত নয়");capture("114-01","attempt-reason");back()
  tap("auth-primary-action");d.revealtext("চালু নয়");capture("114-02","attempt-retry");tap("auth-primary-action");d.revealtext("qa-attempt-failed");assert effects()==before
  d.route("refund-to-wallet?orderId=qa-evidence-order&returnRequestId=qa-evidence-return");h.by_id("evidence-list-refund");tap("evidence-refund-0");d.revealtext("QA-RETURN");capture("115","refund-record")
  tap("refund-open-credit");d.revealtext("মিলে যাওয়া পোস্টিং নিশ্চিত নয়");capture("115-01","refund-credit");back();tap("refund-open-arrival");d.revealtext("QA-FIXED-REF");d.revealtext("স্বাধীনভাবে নিশ্চিত নয়");capture("115-02","refund-arrival")
  assert effects()==before and c.execute("select balance,currency from wallets").fetchone()==(7.25,'USD')
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,allWritesFromReads=0,fixtureTransition="same pending attempt to manually rejected")))
if __name__=="__main__":main()
