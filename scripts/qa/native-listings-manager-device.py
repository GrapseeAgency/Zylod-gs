#!/usr/bin/env python3
"""Approved seller catalog register, reviewed visibility, unchanged original historical purchase."""
from urllib.parse import urlencode
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess,time,tempfile,zlib
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("saved_helper",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("listings-manager-evidence");out.mkdir(exist_ok=True);cases=[]
def route(name,params=None):return d.route(name+("?"+urlencode(params) if params else ""))
def tap(tag):h.tap(d.revealid(tag))
def capture(page,tag):
 d.revealid(tag);b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 sha=hashlib.sha256(b).hexdigest();assert all(x["sha256"]!=sha for x in cases),"Same frame under unrelated state labels"
 (out/(d.V+"-"+page+".png")).write_bytes(b);cases.append({"page":page,"node":tag,"sha256":sha})
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-listings-manager.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="editor"+secrets.token_hex(5)+"@example.invalid";pw="NativeTerms"+secrets.token_hex(7)
 subprocess.run(["bun","scripts/qa/native-owned-edit-device-seed.mjs","--visibility-register"],env={**os.environ,"QA_EDIT_EMAIL":email,"QA_EDIT_PASSWORD":pw},check=True)
 h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk")
 def reg(params=None):route("product-listings-manager",params)
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-listings-manager.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  def filings():return c.execute("select count(*) from auditLogs where action='product_visibility_changed'").fetchone()[0]
  def stock():return c.execute("select stockQuantity,isApproved,isActive from products where id='edit-cotton'").fetchone()
  old=c.execute("select * from orderItems where id='old-line'").fetchone()
  h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");reg();d.revealid("listings-problem-login");tap("auth-primary-action");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  reg();d.revealid("listings-count");d.revealtext("২৫");capture("135-register","listings-register");tap("listings-next");d.revealid("listings-row-archive-00");tap("listings-previous");d.revealid("listings-row-edit-cotton")
  tap("listings-filters-open");capture("135-01-filter","listings-filters");tap("listings-filter-unrecorded");tap("auth-primary-action");d.revealtext("২৪");assert filings()==0
  reg({"q":"EDIT-B"});d.revealtext("OriginalCotton");tap("listings-select-edit-cotton");d.revealid("listings-actions");capture("135-02-actions","listings-actions")
  tap("listings-visibility");d.revealtext("আগের অর্ডার লাইন");capture("135-03-confirm","listings-visibility-review");assert filings()==0 and stock()==(3.75,1,1);tap("listings-visibility-cancel");d.revealid("listings-actions");assert stock()==(3.75,1,1)
  tap("listings-visibility");d.revealid("listings-visibility-review");tap("auth-primary-action");d.revealid("listings-original-matched");capture("135-hidden-original","listings-original-matched");assert filings()==1 and stock()==(3.75,1,0)
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");reg();d.revealid("listings-original-matched");assert filings()==1
  tap("auth-primary-action");d.revealid("listings-actions");tap("listings-visibility");d.revealid("listings-visibility-review");tap("auth-primary-action");d.revealid("listings-original-matched");assert filings()==2 and stock()==(3.75,1,1)
  tap("auth-primary-action");d.revealid("listings-actions");tap("auth-primary-action");d.revealid("edit-main");d.revealtext("OriginalCotton");reg({"id":"neighbor-cotton"});d.revealid("listings-problem-missing")
  assert c.execute("select count(*) from orders").fetchone()==(1,) and c.execute("select * from orderItems where id='old-line'").fetchone()==old and c.execute("select count(*) from payments").fetchone()==(0,)
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,ownerListings=25,hides=1,shows=1,historicalLinesUnchanged=1)))
if __name__=="__main__":main()
