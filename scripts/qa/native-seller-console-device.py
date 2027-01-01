#!/usr/bin/env python3
"""Real supplier console, signed-out, buyer, missing-profile and verified owner on an isolated fixture."""
from urllib.parse import urlencode
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess,time
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("saved_helper",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("seller-console-evidence");out.mkdir(exist_ok=True);cases=[]
def route(name,params=None):return d.route(name+("?"+urlencode(params) if params else ""))
def tap(tag):h.tap(d.revealid(tag))
def capture(page,tag):
 d.revealid(tag);b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 sha=hashlib.sha256(b).hexdigest();assert all(x["sha256"]!=sha for x in cases),"Same frame under unrelated state labels"
 (out/(d.V+"-"+page+".png")).write_bytes(b);cases.append({"page":page,"node":tag,"sha256":sha})
def first_fold():
 # A tall semantics container may intersect the viewport while the header is offscreen.
 # After checking the booked amount, return to the actual first fold, never crop/alter the framebuffer.
 for _ in range(6):
  nodes=h.tree();header=next((n for n in nodes if h.rid(n)=="console-overview" and n.get("package")==h.PKG),None)
  if header and d.H*.035<h.bounds(header)[1]<d.H*.24:return
  h.adb("shell","input","swipe",d.W//2,round(d.H*.30),d.W//2,round(d.H*.79),360)
 raise AssertionError("Seller identity header is not visible at the top of the actual dashboard.")
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-seller-console.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 suffix=secrets.token_hex(5);pw="Zylod"+secrets.token_hex(10)
 emails={k:k+suffix+"@example.invalid" for k in ("supplier","buyer","unregistered")}
 subprocess.run(["bun","scripts/qa/native-seller-console-device-seed.mjs"],env={**os.environ,"QA_CONSOLE_PASSWORD":pw,**{"QA_CONSOLE_"+k.upper():v for k,v in emails.items()}},check=True)
 h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk")
 def restart():
  h.adb("shell","pm","clear",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
 def login(kind):
  restart();route("seller-dashboard");d.revealtext("নিজের বিক্রেতা ড্যাশবোর্ড");tap("auth-primary-action");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",emails[kind]);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home");route("seller-dashboard")
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-seller-console.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  def snap():return [c.execute("select count(*) from "+n).fetchone()[0] for n in ("orders","subOrders","payments","walletTransactions")]+[c.execute("select count(*) from notifications where isRead=1").fetchone()[0]]
  before=snap()
  login("buyer");d.revealtext("এই হিসাবটি বিক্রেতার নয়");capture("129-buyer-gate","console-gate")
  login("unregistered");d.revealtext("নিবন্ধিত ব্যবসার প্রোফাইল নেই");capture("129-unregistered-gate","console-gate")
  login("supplier");d.revealtext("২০.৭৫");first_fold();capture("129-supplier-overview","console-overview");d.revealid("console-chart")
  tap("reference-more");tap("console-actions");capture("129-01-quick-actions","console-shortcuts");tap("auth-primary-action");d.revealid("console-overview")
  tap("console-income");d.revealtext("ব্যাংকে জমার প্রমাণ");capture("129-03-booked-vs-cash","console-business");d.revealtext("খোলা ক্রেতা জিজ্ঞাসা");tap("auth-primary-action")
  tap("console-open-notices");d.revealtext("৫৭");capture("129-02-shipment-notices","console-notices");tap("console-next");tap("console-row-0");d.revealtext("CONSOLE-TIED-ORDERS");capture("129-selected-shipment","console-exact-notices")
  route("seller-dashboard",{"view":"notices","id":"other-notice"});d.revealtext("নির্দিষ্ট রেকর্ড পাওয়া যায়নি")
  route("seller-dashboard",{"view":"alerts"});d.revealtext("৫৫");tap("console-row-1");d.revealtext("১.৫");capture("129-listing-threshold","console-exact-alerts")
  assert snap()==before, "Passive console reading changed commerce or read flags"
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,verifiedRoles=["buyer","supplier missing profile","approved supplier"],newOrders=0,notificationsMarkedRead=0)))
if __name__=="__main__":main()
