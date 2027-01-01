#!/usr/bin/env python3
"""Exact SKU stock, thresholds, prior-vs-current warehouse declarations and one reviewed restock."""
from urllib.parse import urlencode
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess,time,tempfile,zlib
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("saved_helper",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("owned-stock-evidence");out.mkdir(exist_ok=True);cases=[]
def route(name,params=None):return d.route(name+("?"+urlencode(params) if params else ""))
def tap(tag):h.tap(d.revealid(tag))
def capture(page,tag):
 d.revealid(tag);b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 sha=hashlib.sha256(b).hexdigest();assert all(x["sha256"]!=sha for x in cases),"Same frame under unrelated state labels"
 (out/(d.V+"-"+page+".png")).write_bytes(b);cases.append({"page":page,"node":tag,"sha256":sha})
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-owned-stock.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="editor"+secrets.token_hex(5)+"@example.invalid";pw="NativeTerms"+secrets.token_hex(7)
 subprocess.run(["bun","scripts/qa/native-owned-edit-device-seed.mjs","--owned-stock"],env={**os.environ,"QA_EDIT_EMAIL":email,"QA_EDIT_PASSWORD":pw},check=True)
 h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk")
 def reg(params=None):route("inventory-management",params)
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-owned-stock.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  def inventory():return c.execute("select id,stockQuantity from productVariants order by id").fetchall()
  def receipts():return c.execute("select count(*) from auditLogs where action='inventory_updated' or action like '%restock%'").fetchone()[0]
  before=inventory();assert before==[("edit-blue",2.5),("edit-red",1.25)] and receipts()==0
  old=c.execute("select * from orderItems where id='old-line'").fetchone()
  h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");reg();d.revealid("stock-problem-login");tap("auth-primary-action");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  reg();d.revealid("stock-total");d.revealtext("২");capture("136-register","stock-register");tap("auth-primary-action");d.revealtext("কম স্টকের সতর্কতা");capture("136-01-low","stock-low")
  tap("stock-item-edit-cotton-edit-blue");d.revealtext("EDIT-B");d.revealtext("ক্যাটালগে");d.revealtext("বিক্রেতার নির্ধারিত সীমা");capture("136-exact","stock-detail")
  tap("stock-warehouses");d.revealtext("Dhaka storehouse");capture("136-03-warehouse-current","stock-allocation-current");tap("auth-primary-action");d.revealid("stock-detail");tap("auth-primary-action")
  r.textin("author-restock-qty","1.25");r.textin("stock-reason","Synthetic%scount");capture("136-02-restock","stock-restock");tap("auth-primary-action");d.revealid("stock-review");assert inventory()==before and receipts()==0
  tap("stock-review-cancel");d.revealid("stock-restock");assert inventory()==before;tap("auth-primary-action");d.revealid("stock-review");tap("auth-primary-action");d.revealid("stock-original-matched");capture("136-original","stock-original-matched")
  assert inventory()==[("edit-blue",3.75),("edit-red",1.25)] and receipts()==1 and c.execute("select stockQuantity from products where id='edit-cotton'").fetchone()==(5,)
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");reg();d.revealid("stock-original-matched");assert receipts()==1
  tap("auth-primary-action");d.revealid("stock-detail");tap("stock-warehouses");d.revealid("stock-allocation-needs_reconciliation");capture("136-03-warehouse-stale","stock-allocation-needs_reconciliation");tap("auth-primary-action");tap("stock-history");d.revealtext("Synthetic count");capture("136-04-log","stock-event-log")
  reg({"productId":"neighbor-cotton"});d.revealid("stock-problem-missing");assert c.execute("select * from orderItems where id='old-line'").fetchone()==old and c.execute("select count(*) from payments").fetchone()==(0,) and c.execute("select count(*) from warehouseSkuLocationStocks").fetchone()==(1,)
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,restocks=1,ordersUnchanged=1,warehouseCountFiled=False)))
if __name__=="__main__":main()
