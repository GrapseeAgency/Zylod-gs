#!/usr/bin/env python3
"""A seller sees only its original picking evidence. File two separate reviewed changes once, open own case, then inspect independent wholesale demand."""
from urllib.parse import urlencode
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("form",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("seller-shipment-evidence");out.mkdir(exist_ok=True);cases=[]
def route(name,params=None):return d.route(name+("?"+urlencode(params) if params else ""))
def tap(tag):h.tap(d.revealid(tag))
def capture(page,tag):
 d.revealid(tag);b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 sha=hashlib.sha256(b).hexdigest();assert all(x["sha256"]!=sha for x in cases),"Identical frame under two state labels"
 (out/(d.V+"-"+page+".png")).write_bytes(b);cases.append(dict(page=page,node=tag,sha256=sha))
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-seller-shipment.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="editor"+secrets.token_hex(5)+"@example.invalid";pw="NativeTerms"+secrets.token_hex(7)
 subprocess.run(["bun","scripts/qa/native-owned-edit-device-seed.mjs","--seller-shipment"],env={**os.environ,"QA_EDIT_EMAIL":email,"QA_EDIT_PASSWORD":pw},check=True)
 h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk")
 ref=dict(orderId="shipment-order-137",shipmentId="shipment-own-137");sid=ref["shipmentId"]
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-seller-shipment.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  one=lambda sql,args=():c.execute(sql,args).fetchone()[0]
  def status():return one("select status from subOrders where id=?",(sid,))
  def marks():return one("select count(*) from auditLogs where action='seller_milestone_recorded'")
  def cancels():return one("select count(*) from auditLogs where action='seller_shipment_cancel_original'")
  old=c.execute("select * from orderItems where id='old-line'").fetchone()
  h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");route("seller-order-management");d.revealid("shipment-problem-login");tap("auth-primary-action");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  route("seller-order-management");d.revealid("shipment-row-"+sid);capture("137-own-register","shipment-total");tap("shipment-row-"+sid);d.revealtext("Original cotton packing slip");d.revealtext("ORIG-INDIGO");d.revealtext("Synthetic packing destination");capture("137-01-original-picking","seller-picking-shipment-"+sid);assert status()=="pending"
  route("seller-order-fulfillment",ref);r.textin("shipment-note","Packed%sfor%sreview");capture("137-02-fulfill","shipment-note");tap("auth-primary-action");d.revealid("shipment-review-cancel");assert status()=="pending" and marks()==0;tap("shipment-review-cancel");d.revealid("shipment-note");tap("auth-primary-action");d.revealid("shipment-review-cancel");tap("auth-primary-action");d.revealid("shipment-original-matched");capture("137-02-original","shipment-original-matched");assert marks()==1 and status()=="confirmed"
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");route("seller-order-management");d.revealid("shipment-original-matched");tap("auth-primary-action");d.revealid("seller-picking-shipment-"+sid)
  route("seller-order-cancellation",ref);r.textin("shipment-cancel-reason","Buyer%srequested%sprepack%scancel");tap("auth-primary-action");d.revealtext("১২৮.০৩");capture("137-03-cancellation-review","shipment-review-cancel");assert cancels()==0 and status()=="confirmed";tap("auth-primary-action");d.revealid("shipment-original-matched");capture("137-03-original","shipment-original-matched")
  assert status()=="cancelled" and cancels()==1 and marks()==1 and one("select stockQuantity from productVariants where id='edit-blue'")==4 and one("select stockQuantity from productVariants where id='edit-red'")==1.25 and one("select count(*) from refunds")==0
  tap("auth-primary-action");d.revealid("seller-picking-shipment-"+sid);tap("shipment-cases");d.revealid("shipment-case-own-ticket-137");capture("137-04-cases","shipment-case-total");tap("shipment-case-own-ticket-137");d.revealtext("Exact seller ticket details");tap("auth-primary-action");tap("shipment-case-own-notice-137");d.revealid("shipment-notice-review");assert one("select isRead from notifications where id='own-notice-137'")==0
  tap("auth-primary-action");d.revealtext("Original addressed notice");capture("137-04-notice","shipment-notice-open");assert one("select isRead from notifications where id='own-notice-137'")==1 and one("select isRead from notifications where id='neighbor-notice-137'")==0
  route("seller-bulk-order-inquiry");tap("demand-native-market-demand-137");d.revealtext("Native cotton demand");d.revealtext("১১২.৫");capture("137-05-bulk-demand","demand-own-quote")
  assert c.execute("select * from orderItems where id='old-line'").fetchone()==old and one("select count(*) from orders")==2 and one("select count(*) from payments")==1 and one("select count(*) from walletTransactions")==0
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,milestones=1,cancellations=1,refunds=0)))
if __name__=="__main__":
 try:main()
 except Exception:
  tags=[h.rid(n) for n in h.tree() if n.get("package")==h.PKG and h.rid(n).startswith(("shipment-problem-","shipment-desk-problem-","seller-shipment-","seller-desk-"))];print("Completed route frames and visible state markers:",[x["page"] for x in cases],tags,flush=True);raise
