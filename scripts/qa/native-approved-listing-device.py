#!/usr/bin/env python3
"""Approved supplier creates one unpublished test listing with exact commercial terms, one separately consented public asset and ordered material specification."""
from urllib.parse import urlencode
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess,time,tempfile,zlib
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("saved_helper",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("approved-listing-evidence");out.mkdir(exist_ok=True);cases=[]
def route(name,params=None):return d.route(name+("?"+urlencode(params) if params else ""))
def tap(tag):h.tap(d.revealid(tag))
def capture(page,tag):
 d.revealid(tag);b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 sha=hashlib.sha256(b).hexdigest();assert all(x["sha256"]!=sha for x in cases),"Same frame under unrelated state labels"
 (out/(d.V+"-"+page+".png")).write_bytes(b);cases.append({"page":page,"node":tag,"sha256":sha})
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-approved-listing.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="author"+secrets.token_hex(5)+"@example.invalid";pw="NativeTerms"+secrets.token_hex(7)
 subprocess.run(["bun","scripts/qa/native-approved-listing-device-seed.mjs"],env={**os.environ,"QA_LISTING_EMAIL":email,"QA_LISTING_PASSWORD":pw},check=True)
 h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk")
 def chunk(k,data):return struct.pack(">I",len(data))+k+data+struct.pack(">I",zlib.crc32(k+data)&0xffffffff)
 alias="synthetic-public-product-photo.png"
 b=b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">2I5B",9,11,8,2,0,0,0))+chunk(b"IDAT",zlib.compress((b"\0"+b"\x19\x53\x71"*9)*11))+chunk(b"IEND",b"")
 with tempfile.TemporaryDirectory() as tmp:
     f=pathlib.Path(tmp)/alias;f.write_bytes(b)
     h.adb("shell","mkdir","-p","/sdcard/Download");h.adb("push",str(f),"/sdcard/Download/"+alias)
 h.adb("shell","am","broadcast","-a","android.intent.action.MEDIA_SCANNER_SCAN_FILE","-d","file:///sdcard/Download/"+alias)
 def external_nodes():
     return [n for n in h.tree() if n.get("package","") in ("com.google.android.documentsui","com.android.documentsui")]
 def pick():
     end=time.monotonic()+55;opened_menu=False;selected_download=False
     while time.monotonic()<end:
         ns=external_nodes()
         if not ns: time.sleep(.3);continue
         for n in ns:
             # DocumentsUI list rows expose a name as text, while grid tiles expose
             # "filename, byte size, modified time" as the selectable content description.
             # Never tap the separate preview eye or a same-prefix sibling document.
             title=n.get("text","").strip();description=n.get("content-desc","").strip()
             if title in (alias,alias[:-4]) or description==alias or description.split(",",1)[0]==alias:
                 h.tap(n);return
         if not opened_menu:
             n=next((x for x in ns if x.get("content-desc","").casefold() in ("show roots","show navigation drawer","open navigation drawer","navigate up")),None)
             if n is not None:h.tap(n);opened_menu=True;continue
         if opened_menu and not selected_download:
             n=next((x for x in ns if x.get("text","").casefold()=="downloads"),None)
             if n is not None:h.tap(n);selected_download=True;continue
         time.sleep(.35)
     raise AssertionError("Generated PNG not accessible in the real Android document picker")
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-approved-listing.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  def count(t):return c.execute("select count(*) from "+t).fetchone()[0]
  def files():return c.execute("select count(*) from auditLogs where action='public_catalog_asset_filed'").fetchone()[0]
  def field(k,v):r.textin(k,v)
  h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
  route("seller-add-product");d.revealid("author-problem-login");tap("auth-primary-action");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));field("login-identity",email);field("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  route("add-product");d.revealtext("Synthetic Towel Company");capture("133-add","author-landing")
  field("author-name","NativeCotton");field("author-price","123.75");field("author-moq","1.25");field("author-stock","3.75");field("author-desc","Cotton%stowel%spacks");tap("auth-primary-action");d.revealid("author-basics")
  tap("author-category");tap("author-option-author-leaf");field("author-pack","12");field("author-sku","NATIVE-TOWEL");capture("133-01-basics","author-basic-name");tap("auth-primary-action");d.revealid("author-media")
  tap("author-pick");pick();d.revealid("author-media-selected");assert files()==0;tap("author-media-cancel");d.revealid("author-cover-empty");assert files()==0
  tap("author-pick");pick();d.revealid("author-media-selected");tap("auth-primary-action");d.revealid("author-media-matched");assert files()==1 and count("products")==0;tap("auth-primary-action");d.revealtext("প্রধান ছবি");capture("133-02-media","author-media");tap("auth-primary-action")
  tap("author-add-option");field("author-opt-0-name","Colour");field("author-opt-0-value","Indigo");field("author-opt-0-sku","NATIVE-INDIGO");field("author-opt-0-stock","3.75");capture("133-03-option","author-variants");tap("auth-primary-action")
  tap("author-add-tier");field("author-tier-0-min","2");field("author-tier-0-price","115.25");capture("133-04-tier","author-tiers");tap("auth-primary-action")
  tap("author-add-spec");field("author-spec-0-name","Material");field("author-spec-0-value","Cotton");capture("133-05-specs","author-specs");tap("auth-primary-action");d.revealid("author-preview");assert count("products")==0
  tap("author-preview-cancel");d.revealid("author-specs");assert count("products")==0
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");route("supplier-add-product",{"view":"specs"});d.revealtext("Cotton");tap("auth-primary-action");d.revealid("author-preview");capture("133-reviewed","author-review");tap("auth-primary-action");d.revealid("author-original-matched");capture("133-original","author-original-matched")
  assert c.execute("select name,stockQuantity,bundleSize,moq,basePrice,isApproved,categoryId from products").fetchall()==[("NativeCotton",3.75,12,1.25,123.75,0,"author-leaf")]
  assert c.execute("select variantValue,sku,stockQuantity from productVariants").fetchall()==[("Indigo","NATIVE-INDIGO",3.75)]
  assert c.execute("select minQty,pricePerUnit from productPriceTiers").fetchall()==[(2,115.25)]
  assert c.execute("select specName,specValue,sortOrder from productSpecifications").fetchall()==[("Material","Cotton",0)]
  assert count("productImages")==1 and files()==1 and count("sellerProductCreateReceipts")==1 and count("orders")==0 and count("payments")==0
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");route("seller-add-product");d.revealid("author-original-matched");assert count("products")==1 and count("sellerProductCreateReceipts")==1 and count("orders")==0
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,originalListings=1,publicListings=0,assets=1,specifications=1,orders=0)))
if __name__=="__main__":
 try:main()
 except Exception:
  safe=[h.rid(n) for n in h.tree() if n.get("package")==h.PKG and (h.rid(n).startswith("author-problem-") or h.rid(n) in ("author-review","author-preview","author-original-matched","author-original-absent","author-media-matched"))]
  print("Completed selected states and known validation markers only:",[x["page"] for x in cases],safe,flush=True);raise
