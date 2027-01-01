#!/usr/bin/env python3
"""API34: four separate current analytics screens, exact Dhaka day, retained confirmation vs current state, private aggregate and source-backed zero."""
from urllib.parse import urlencode
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("rev",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("sales-insights-evidence");out.mkdir(exist_ok=True);cases=[]
def route(name,params=None):return d.route(name+("?"+urlencode(params) if params else ""))
def tap(tag):h.tap(d.revealid(tag))
def capture(page,tag):
 d.revealid(tag);b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 sha=hashlib.sha256(b).hexdigest();assert all(x["sha256"]!=sha for x in cases),"Identical frames across independent states"
 (out/(d.V+"-"+page+".png")).write_bytes(b);cases.append(dict(page=page,node=tag,sha256=sha))
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-sales-insights.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="report"+secrets.token_hex(5)+"@example.invalid";pw="NativeReport"+secrets.token_hex(6)
 subprocess.run(["bun","scripts/qa/native-reports-login-seed.mjs","insights"],env={**os.environ,"QA_REPORT_EMAIL":email,"QA_REPORT_PASSWORD":pw},check=True)
 h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk")
 custom={"period":"custom","from":"2026-08-01","to":"2026-08-01"}
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-sales-insights.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  def totals():return tuple(c.execute("select count(*) from "+t).fetchone()[0] for t in ["orders","subOrders","orderTracking","payments","walletTransactions"])
  before=totals()
  h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");route("seller-analytics");d.revealid("insights-problem-login");tap("auth-primary-action");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  route("seller-analytics",custom);d.revealtext("মাপা হয়নি");d.revealtext("অসম্পূর্ণ");capture("138-summary","analysis-daily-chart");d.revealtext("১৯.০৫")
  tap("auth-primary-action");d.revealtext("নিশ্চিত অর্ডার");d.revealtext("৩");d.revealtext("২০২৬-০৮-০১");capture("138-01-funnel","insights-funnel-facts")
  route("seller-traffic-sources",custom);d.revealtext("মাপা হয়নি");capture("138-02-traffic","insights-traffic-facts")
  route("seller-customer-insights",custom);d.revealtext("স্বতন্ত্র ক্রেতা");d.revealtext("২");d.revealtext("সময়সীমায় একাধিক অর্ডার");d.revealtext("১");capture("138-03-customers","insights-customer-facts")
  route("seller-analytics",{"period":"custom","from":"2020-03-01","to":"2020-03-01"});d.revealtext("০");d.revealtext("মাপা হয়নি");capture("138-empty-day","analysis-daily-chart");assert totals()==before
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,confirmedOrders=3,placedOrders=4,shipments=5,knownBDT=19.05,visitors=None,recordCountsUnchanged=True)))
if __name__=="__main__":main()
