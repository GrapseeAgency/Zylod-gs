#!/usr/bin/env python3
"""Real DocumentsUI on a fresh synthetic supplier. No actual identity file or evidence bytes in the artifacts."""
from urllib.parse import urlencode
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess,time,tempfile,zlib
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("saved_helper",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("seller-evidence-evidence");out.mkdir(exist_ok=True);cases=[]
def route(name,params=None):return d.route(name+("?"+urlencode(params) if params else ""))
def tap(tag):h.tap(d.revealid(tag))
def capture(page,tag):
 d.revealid(tag);b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 sha=hashlib.sha256(b).hexdigest();assert all(x["sha256"]!=sha for x in cases),"Same frame under unrelated state labels"
 (out/(d.V+"-"+page+".png")).write_bytes(b);cases.append({"page":page,"node":tag,"sha256":sha})
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-seller-evidence.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="evidence"+secrets.token_hex(4)+"@example.invalid";pw="NativeProof"+secrets.token_hex(7)
 subprocess.run(["bun","scripts/qa/native-seller-evidence-device-seed.mjs"],env={**os.environ,"QA_EVIDENCE_EMAIL":email,"QA_EVIDENCE_PASSWORD":pw},check=True)
 h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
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
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-seller-evidence.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  def docs():return c.execute("select count(*) from sellerVerificationDocuments where supplierId='own-business'").fetchone()[0]
  def status():return c.execute("select verificationStatus from supplierProfiles where id='own-business'").fetchone()[0]
  route("seller-verification");d.revealtext("নিজের ব্যবসার যাচাই দেখতে প্রবেশ");tap("auth-primary-action");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  route("seller-verification");d.revealtext("একই সময়ের একাধিক");d.revealid("evidence-timeline");capture("131-owner-progress","evidence-overview");tap("evidence-open-badge");capture("131-03-marketplace-badge","evidence-badge")
  route("seller-verification-status",{"type":"trade_license"});d.revealtext("২৩");tap("evidence-next");tap("evidence-row-2");d.revealtext("পুরোনো কপিটি অস্পষ্ট");capture("131-02-older-record","evidence-detail")
  route("seller-verification-status",{"documentId":"other-supplier-document"});d.revealid("evidence-gate")
  route("seller-verification-upload");capture("131-01-private-filing-types","evidence-upload");tap("evidence-type-bank_statement");d.revealtext("সর্বোচ্চ ৫");tap("auth-primary-action")
  end=time.monotonic()+25
  while time.monotonic()<end and not external_nodes():time.sleep(.25)
  assert external_nodes(),"Expected actual Android document picker";h.adb("shell","input","keyevent",4);d.revealid("evidence-upload");assert docs()==23 and status()=="approved"
  tap("auth-primary-action");pick();d.revealid("evidence-selected");tap("auth-primary-action");d.revealid("evidence-review");d.revealtext("আবার পর্যালোচনায় যাবে")
  # FLAG_SECURE actively protects the chosen private image. Do not take a screenshot, dump bytes, or open an external app.
  assert docs()==23 and status()=="approved";tap("evidence-consent");tap("auth-primary-action");d.revealid("evidence-original");capture("131-01-original","evidence-original");assert docs()==24 and status()=="under_review"
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");route("seller-verification");d.revealid("evidence-original");tap("auth-primary-action");d.revealid("evidence-overview")
  exact=c.execute("select id from sellerVerificationDocuments where supplierId='own-business' and documentType='bank_statement'").fetchone()[0]
  route("seller-verification-status",{"documentId":exact});d.revealtext("পর্যালোচনার অপেক্ষায়");tap("evidence-view-file");d.revealid("evidence-private-image");tap("auth-primary-action");d.revealid("evidence-detail");assert docs()==24
  assert c.execute("select count(*) from orders").fetchone()[0]==0 and c.execute("select count(*) from payments").fetchone()[0]==0
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,priorRowsRetained=23,privateFilings=1,issuerVerified=False,commercialWrites=0)))
if __name__=="__main__":main()
