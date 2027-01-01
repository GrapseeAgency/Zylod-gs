"""Synthetic, private 113-02 Android DocumentsUI journey. Only against the isolated QA database."""
import pathlib,struct,tempfile,time,zlib

def exercise(d,h,r,c,capture):
 assert h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 def count():return c.execute("select count(*) from paymentAttemptProofs").fetchone()[0]
 def tap(tag):h.tap(d.revealid(tag))
 def back():h.adb("shell","input","keyevent","KEYCODE_BACK")
 def docs():return [n for n in h.tree() if n.get("package","") in ("com.android.documentsui","com.google.android.documentsui")]
 def waitdocs():
  end=time.monotonic()+35
  while time.monotonic()<end:
   if docs():return
   time.sleep(.3)
  raise AssertionError("Expected an actual system document picker")
 alias="zylod-private-proof-qa.png"
 def chunk(k,b):return struct.pack(">I",len(b))+k+b+struct.pack(">I",zlib.crc32(k+b)&0xffffffff)
 image=b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">2I5B",13,11,8,2,0,0,0))+chunk(b"IDAT",zlib.compress((b"\0"+b"\x5c\x38\xe4"*13)*11))+chunk(b"IEND",b"")
 with tempfile.TemporaryDirectory() as tmp:
  path=pathlib.Path(tmp)/alias;path.write_bytes(image);h.adb("shell","mkdir","-p","/sdcard/Download");h.adb("push",str(path),"/sdcard/Download/"+alias)
 h.adb("shell","am","broadcast","-a","android.intent.action.MEDIA_SCANNER_SCAN_FILE","-d","file:///sdcard/Download/"+alias)
 def choose():
  end=time.monotonic()+55;menu=downloads=False
  while time.monotonic()<end:
   ns=docs()
   for n in ns:
    title=n.get("text","").strip();desc=n.get("content-desc","").strip().split(",",1)[0]
    if title in (alias,alias[:-4]) or desc==alias:h.tap(n);return
   if ns and not menu:
    btn=next((n for n in ns if n.get("content-desc","").lower() in ("show roots","show navigation drawer","open navigation drawer","navigate up")),None)
    if btn is not None:h.tap(btn);menu=True;continue
   if menu and not downloads:
    entry=next((n for n in ns if n.get("text","").casefold()=="downloads"),None)
    if entry is not None:h.tap(entry);downloads=True;continue
   time.sleep(.3)
  raise AssertionError("The synthetic private evidence image was not available in DocumentsUI")
 assert count()==0
 tap("auth-primary-action");d.revealid("attempt-proof-edit");r.textin("attempt-proof-note","Synthetic%sprivate%snote")
 tap("attempt-proof-pick");waitdocs();back();d.revealtext("ছবি বাছাই বাতিল হয়েছে");assert count()==0
 tap("attempt-proof-pick");waitdocs();choose();d.revealtext("বাছাই করা ছবি সরান");assert count()==0
 tap("auth-primary-action");d.revealid("attempt-proof-review");capture("113-02-explicit-review","attempt-proof-review");assert count()==0
 tap("attempt-proof-affirm");tap("auth-primary-action");d.revealid("attempt-proof-filed");d.revealtext("Synthetic private note");capture("113-02-original","attempt-proof-filed")
 rows=c.execute("select id,attemptId,orderId,note,width,height,typeof(image) from paymentAttemptProofs").fetchall()
 assert len(rows)==1 and rows[0][1:]==("qa-attempt-pending","qa-evidence-order","Synthetic private note",13,11,"blob")
 tap("attempt-view-image");d.revealid("attempt-proof-image");capture("113-02-private-image","attempt-proof-image");assert count()==1
 # Re-open exactly this attempt after process death; the authorized original is read without re-opening the picker or another filing.
 h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home")
 d.route("payment-pending?attemptId=qa-attempt-pending&orderId=qa-evidence-order");tap("attempt-open-proof");d.revealid("attempt-proof-filed");d.revealtext(rows[0][0]);assert count()==1
 back()
