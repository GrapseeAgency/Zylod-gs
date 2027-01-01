#!/usr/bin/env python3
"""Exact owner edit, stable identities, preview without writes and immutable original."""
from urllib.parse import urlencode
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess,time,tempfile,zlib
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("saved_helper",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("owned-edit-evidence");out.mkdir(exist_ok=True);cases=[]
def route(name,params=None):return d.route(name+("?"+urlencode(params) if params else ""))
def tap(tag):h.tap(d.revealid(tag))
def capture(page,tag):
 d.revealid(tag);b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 sha=hashlib.sha256(b).hexdigest();assert all(x["sha256"]!=sha for x in cases),"Same frame under unrelated state labels"
 (out/(d.V+"-"+page+".png")).write_bytes(b);cases.append({"page":page,"node":tag,"sha256":sha})
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-owned-edit.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="editor"+secrets.token_hex(5)+"@example.invalid";pw="NativeTerms"+secrets.token_hex(7)
 subprocess.run(["bun","scripts/qa/native-owned-edit-device-seed.mjs"],env={**os.environ,"QA_EDIT_EMAIL":email,"QA_EDIT_PASSWORD":pw},check=True)
 h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk")
 def exact():route("edit-product",{"productId":"edit-cotton"})
 def replace(tag,v):
  h.tap(d.revealid(tag));h.adb("shell","input","keycombination","113","29");h.adb("shell","input","keyevent","67");h.adb("shell","input","text",v)
  if "mInputShown=true" in h.adb("shell","dumpsys","input_method").decode(errors="ignore"):h.adb("shell","input","keyevent",4)
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-owned-edit.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  def edits():return c.execute("select count(*) from auditLogs where action='product_updated' and entityId='edit-cotton'").fetchone()[0]
  original=c.execute("select * from orderItems where id='old-line'").fetchone()
  h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");exact();d.revealid("edit-problem-login");tap("auth-primary-action");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  route("seller-edit-product",{"productId":"neighbor-cotton"});d.revealid("edit-problem-missing");exact();d.revealtext("OriginalCotton");capture("134-main","edit-main")
  tap("edit-basic-open");replace("author-edit-name","NewCotton");capture("134-01-basics","edit-basic");tap("auth-primary-action")
  replace("author-edit-price","101.25");tap("edit-section-tiers");replace("author-edit-tier-price-0","88.75");tap("edit-section-specs");tap("edit-remove-spec-1");replace("author-edit-spec-value-0","WovenCotton");capture("134-02-terms","edit-terms");tap("auth-primary-action");d.revealid("edit-impact");d.revealtext("spec-remove");capture("134-03-impact","edit-impact");assert edits()==0 and c.execute("select basePrice from products where id='edit-cotton'").fetchone()==(99.5,)
  tap("edit-cancel-preview");d.revealid("edit-main");assert edits()==0
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");exact();d.revealtext("NewCotton");tap("auth-primary-action");d.revealid("edit-impact");tap("auth-primary-action");d.revealid("edit-original-matched");capture("134-original","edit-original-matched")
  assert edits()==1 and c.execute("select name,basePrice,stockQuantity,isActive from products where id='edit-cotton'").fetchone()==("NewCotton",101.25,3.75,1)
  assert c.execute("select id,pricePerUnit from productPriceTiers where productId='edit-cotton'").fetchall()==[("tier-retain",88.75)] and c.execute("select id,specValue from productSpecifications where productId='edit-cotton'").fetchall()==[("spec-retain","WovenCotton")]
  assert c.execute("select id,stockQuantity from productVariants where productId='edit-cotton' order by id").fetchall()==[("edit-blue",2.5),("edit-red",1.25)]
  assert c.execute("select * from orderItems where id='old-line'").fetchone()==original and c.execute("select count(*) from payments").fetchone()==(0,) and c.execute("select name,basePrice from products where id='neighbor-cotton'").fetchone()==("OriginalCotton",99.5)
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");exact();d.revealid("edit-original-matched");assert edits()==1
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,changes=1,historicalLinesUnchanged=1,neighborUnchanged=True)))
if __name__=="__main__":main()
