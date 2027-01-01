#!/usr/bin/env python3
"""Real buyer filing with three published Bangla policy revisions and no supplier role grant. No actual identity file or evidence bytes in the artifacts."""
from urllib.parse import urlencode
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess,time,tempfile,zlib
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("saved_helper",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("seller-application-evidence");out.mkdir(exist_ok=True);cases=[]
def route(name,params=None):return d.route(name+("?"+urlencode(params) if params else ""))
def tap(tag):h.tap(d.revealid(tag))
def capture(page,tag):
 d.revealid(tag);b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 sha=hashlib.sha256(b).hexdigest();assert all(x["sha256"]!=sha for x in cases),"Same frame under unrelated state labels"
 (out/(d.V+"-"+page+".png")).write_bytes(b);cases.append({"page":page,"node":tag,"sha256":sha})
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-seller-application.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 pw="NativeProof"+secrets.token_hex(7);suffix=secrets.token_hex(5);emails={k:k+suffix+"@example.invalid" for k in ("applicant","missingphone")}
 subprocess.run(["bun","scripts/qa/native-seller-application-device-seed.mjs"],env={**os.environ,"QA_APPLICATION_PASSWORD":pw,**{"QA_APPLICATION_"+k.upper():v for k,v in emails.items()}},check=True)
 h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk")
 def login(who):
  h.adb("shell","pm","clear",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
  route("seller-registration");d.revealid("application-gate");tap("auth-primary-action");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",emails[who]);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home");route("seller-registration")
 def chunk(k,data):return struct.pack(">I",len(data))+k+data+struct.pack(">I",zlib.crc32(k+data)&0xffffffff)
 alias="synthetic-private-seller-artwork.png"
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
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-seller-application.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  def count(t):return c.execute("select count(*) from "+t).fetchone()[0]
  def unchanged():assert count("supplierProfiles")==0 and c.execute("select userType from users where id='applicant'").fetchone()[0]=='buyer' and count("orders")==0 and count("payments")==0
  login("missingphone");d.revealtext("নথিভুক্ত নেই");capture("130-unverified-contact","application-landing");assert count("buyerSellerApplications")==0
  login("applicant");capture("130-start","application-landing");tap("auth-primary-action");d.revealid("application-fields")
  r.textin("application-company","WeaveHouse");r.textin("application-owner","ExampleOwner");r.textin("application-district","Dhaka");r.textin("application-area","TestZone")
  capture("130-01-business","application-fields");tap("auth-primary-action");capture("130-02-documents","application-documents");tap("application-bank-0");tap("auth-primary-action")
  end=time.monotonic()+25
  while time.monotonic()<end and not external_nodes():time.sleep(.2)
  assert external_nodes(),"Expected actual Android DocumentsUI";h.adb("shell","input","keyevent",4);d.revealid("application-documents");assert count("buyerSellerApplications")==0
  tap("auth-primary-action");pick();d.revealid("application-selected");tap("auth-primary-action");d.revealid("application-review");assert count("buyerSellerApplications")==0
  # Selected local image is protected; capture no raw image or capability. Check exact source policy bodies instead.
  for name in ("terms_of_service","privacy_policy","wholesale_terms"):
   tap("application-policy-"+name);d.revealid("application-policy-body");d.revealtext("নমুনা প্রকাশিত নীতি: "+name);tap("auth-primary-action");d.revealid("application-review")
  tap("application-consent-private");tap("application-consent-terms");tap("application-consent-role");unchanged();assert count("buyerSellerApplicationDocuments")==0
  tap("auth-primary-action");d.revealid("application-original");capture("130-03-original","application-original");unchanged();assert count("buyerSellerApplications")==1 and count("buyerSellerApplicationDocuments")==1
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");route("seller-registration");d.revealid("application-original");tap("auth-primary-action");d.revealtext("WeaveHouse");tap("application-open-history");d.revealid("application-history");tap("application-doc-0");d.revealid("application-exact");tap("application-read-image");d.revealid("application-image");tap("auth-primary-action");unchanged()
  assert count("buyerSellerApplicationDocuments")==1 and c.execute("select state from buyerSellerApplications where ownerId='applicant'").fetchone()[0]=="awaiting_marketplace_review"
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,applications=1,documents=1,approvedSuppliers=0,policiesRead=3,orders=0)))
if __name__=="__main__":main()
