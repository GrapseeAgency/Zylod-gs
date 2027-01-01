#!/usr/bin/env python3
"""Guest, buyer and private-participant UI on an isolated local synthetic store."""
from urllib.parse import urlencode
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("shop_helper",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("public-shop-evidence");out.mkdir(exist_ok=True);cases=[]
def route(name,**params):return d.route(name+("?"+urlencode(params) if params else ""))
def tap(tag):h.tap(d.revealid(tag))
def capture(page,tag):
 d.revealid(tag);b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 sha=hashlib.sha256(b).hexdigest();assert all(x["sha256"]!=sha for x in cases),"same frame for different selected state"
 (out/(d.V+"-"+page+".png")).write_bytes(b);cases.append({"page":page,"node":tag,"sha256":sha})
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-public-shop.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="store"+secrets.token_hex(4)+"@example.invalid";pw="Test78OK"+secrets.token_hex(6)
 subprocess.run(["bun","scripts/qa/native-public-shop-device-seed.mjs"],env={**os.environ,"QA_STORE_EMAIL":email,"QA_STORE_PASSWORD":pw},check=True)
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-public-shop.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  counts=lambda:[c.execute("select count(*) from "+t).fetchone()[0] for t in ("sellerCustomerQueries","orders","payments","cartItems","notifications")]
  assert counts()==[0]*5
  h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
  route("seller-storefront",supplierId="woven-store");d.revealtext("Synthetic Woven Shop");d.revealid("catalog-image-cotton");capture("132-store","shop-identity")
  tap("shop-story");d.revealtext("Public woven story");capture("132-01-story","shop-story-page");tap("auth-primary-action")
  route("store-featured-products",supplierId="woven-store");d.revealtext("৭৪.৫৫");d.revealid("shop-product-cotton");capture("132-02-products","shop-goods-page");tap("shop-filter");d.revealtext("Synthetic Woven Shop");d.revealtext("QA cotton")
  route("supplier-storefront",supplierId="collision-account");d.revealtext("Different Supplier");d.revealid("shop-empty")
  route("seller-storefront",supplierId="withdrawn-store");d.revealid("shop-gate")
  route("seller-storefront",supplierId="woven-store",view="contact");d.revealtext("Synthetic Woven Shop");capture("132-03-contact","shop-contact-page");tap("shop-reviews");d.revealtext("Synthetic store review");capture("132-03-reviews","shop-reviews-page")
  route("seller-storefront",supplierId="woven-store",view="inquiry");d.revealid("shop-question-gate");h.tap(d.revealtext("প্রবেশ করুন"));h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  route("seller-storefront",supplierId="woven-store",view="inquiry");r.textin("shop-question-subject","SyntheticMOQ");r.textin("shop-question-body","SyntheticInquiryOnly");tap("shop-question-preview");d.revealid("shop-question-review");assert counts()==[0]*5
  tap("shop-question-send");d.revealid("shop-question-original");capture("132-03-original","shop-question-original");assert counts()==[1,0,0,0,1]
  assert c.execute("select buyerId,supplierId,status from sellerCustomerQueries").fetchone()==("shop-buyer","woven-store","open")
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");route("seller-storefront",supplierId="woven-store",view="inquiry");d.revealid("shop-question-original");assert counts()==[1,0,0,0,1]
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,publicShops=2,submittedPrivateInquiries=1,orders=0)))
if __name__=="__main__":main()
