#!/usr/bin/env python3
"""Actual native 104 entry, destination, review, receipt, process-death and both rails. Disposable data."""
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("withdraw_helper",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("withdrawal-evidence");out.mkdir(exist_ok=True)
cases=[]
def tap(k):h.tap(d.revealid(k))
def capture(rail,page,node):
 d.revealid(node)  # Do not accept a generic frame, shell, or some unrelated route.
 b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 digest=hashlib.sha256(b).hexdigest()
 if any(c['rail']==rail and c['sha256']==digest and c['page']!=page for c in cases):raise AssertionError("Different substates produced identical frames")
 (out/(d.V+"-"+rail+"-"+page+".png")).write_bytes(b);cases.append(dict(rail=rail,page=page,node=node,sha256=digest))
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-withdrawal.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="withdrawal"+secrets.token_hex(4)+"@example.invalid";pw="Test72OK"+secrets.token_hex(6)
 subprocess.run(["bun","scripts/qa/native-withdrawal-device-seed.mjs"],env={**os.environ,"QA_WITHDRAWAL_EMAIL":email,"QA_WITHDRAWAL_PASSWORD":pw},check=True)
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-withdrawal.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  def counts():return [c.execute("select count(*) from "+t).fetchone()[0] for t in ("withdrawalRequestReceipts","buyerPayouts","sellerPayouts","walletTransactions","outboundTransferRecords","payments")]
  h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk")
  h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");d.route("login");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  for role in ("buyer","supplier"):
   d.route("withdraw-money");h.by_id("withdrawal-entry")
   if role=="supplier":tap("reference-more");tap("withdrawal-rail-supplier");h.by_id("withdrawal-entry")
   capture(role,"104-entry","withdrawal-entry");before=counts()
   r.textin("withdrawal-amount","50.01");tap("withdrawal-destination");h.by_id("withdrawal-destination-step");capture(role,"104-01-destination","withdrawal-destination-step")
   tap("withdrawal-edit-destination");h.by_id("withdrawal-destination-editor");tap("withdrawal-method-bank");r.textin("withdrawal-account","0000001234");r.textin("withdrawal-holder","Test%sOwner");tap("auth-primary-action");d.revealtext("••••১২৩৪");tap("auth-primary-action");h.by_id("withdrawal-entry");capture(role,"104-ready","withdrawal-entry")
   tap("auth-primary-action");d.revealtext("যাচাইকৃত ফি নেই");capture(role,"104-02-review","withdrawal-review");assert counts()==before
   tap("auth-primary-action");h.by_id("withdrawal-original");capture(role,"104-03-original","withdrawal-original")
   id=c.execute("select payoutId from withdrawalRequestReceipts where rail=?",(role,)).fetchone()[0]
   d.revealtext(id)
   h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");d.route("withdraw-money")
   h.by_id("withdrawal-original");d.revealtext(id)
   if role=="supplier":assert c.execute("select status from sellerPayouts where id=?",(id,)).fetchone()[0]=="pending"
   tap("auth-primary-action");h.by_id("withdrawal-entry")
   if role=="buyer":tap("reference-more");tap("withdrawal-open-archive");h.by_id("withdrawal-archive");tap("withdrawal-row-0");d.revealtext(id)
   assert counts()==([1,2,1,0,0,0] if role=="buyer" else [2,2,2,0,0,0])
  assert c.execute("select balance from wallets").fetchone()[0]==400.05
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],evidence=cases,originals=2,transfers=0,payments=0,walletDebits=0)))
if __name__=="__main__":
 main()
