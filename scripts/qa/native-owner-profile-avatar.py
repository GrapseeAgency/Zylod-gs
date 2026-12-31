"""Exercise the actual Android system picker, native crop, public receipt and removal with artificial pixels only."""
import pathlib,tempfile,os,time,zlib,struct,sqlite3
def verify_avatar(d,h,tap,pic):
 assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and os.environ["DATABASE_URL"]=="file:../db/native-owner-profile.db"
 def count():
  with sqlite3.connect("file:"+str(pathlib.Path("db/native-owner-profile.db").resolve(strict=True))+"?mode=ro",uri=True) as db:return db.execute("select count(*) from profileAvatarFilings").fetchone()[0]
 assert count()==0
 def chunk(kind,body):return struct.pack(">I",len(body))+kind+body+struct.pack(">I",zlib.crc32(kind+body)&0xffffffff)
 width,height=180,96
 rows=b"".join(b"\0"+b"".join(bytes((x,2*y,128)) for x in range(width)) for y in range(height))
 image=b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",width,height,8,2,0,0,0))+chunk(b"IDAT",zlib.compress(rows))+chunk(b"IEND",b"")
 remote="/sdcard/Pictures/zylod-fixture-crop.png";h.adb("shell","mkdir","-p","/sdcard/Pictures")
 with tempfile.TemporaryDirectory() as td:
  f=pathlib.Path(td)/"zylod-fixture-crop.png";f.write_bytes(image);h.adb("push",f,remote)
 h.adb("shell","am","broadcast","-a","android.intent.action.MEDIA_SCANNER_SCAN_FILE","-d","file://"+remote)
 for i in range(24):
  data=h.adb("shell","content","query","--uri","content://media/external/images/media","--projection","_display_name")
  if b"zylod-fixture-crop.png" in data:break
  time.sleep(.5)
 else:raise AssertionError("Synthetic gallery file not indexed")
 tap("owner-route-profile-photo");d.revealid("avatar-current");pic("090-no-photo");tap("avatar-gallery");d.revealid("avatar-source-gallery");pic("090-01-source")
 tap("auth-primary-action")
 def photo_item():
  for i in range(20):
   nodes=h.tree()
   # Only the platform picker may supply the synthetic gallery thumbnail. Never treat an app view or arbitrary dialog as success.
   for n in nodes:
    pkg=n.get("package","").lower();rid=h.rid(n).lower();desc=n.get("content-desc","").lower()
    if ("providers.media" in pkg or "documentsui" in pkg) and (rid in ("icon_thumbnail","photo_thumbnail","thumbnail","image_preview") or "zylod-fixture-crop" in desc or "zylod-fixture-crop" in n.get("text","").lower()):return n
   time.sleep(.5)
  raise AssertionError("No indexed photo in the system picker")
 h.tap(photo_item());p=d.revealid("avatar-zoom");l,t,r,b=h.bounds(p);h.adb("shell","input","tap",int(l+(r-l)*.65),(t+b)//2);d.revealid("avatar-crop-pixels");pic("090-02-adjusted-square")
 tap("auth-primary-action");d.revealid("avatar-review");assert count()==0;pic("090-review-before-publication")
 tap("auth-primary-action");d.revealid("avatar-receipt");assert count()==1;d.revealid("avatar-remove");pic("090-published-original")
 tap("avatar-remove");d.revealtext("বর্তমান ছবি সরাবেন?");pic("090-03-confirm-removal");h.adb("shell","input","keyevent",4);assert count()==1
 tap("avatar-remove");tap("auth-primary-action");d.revealtext("পর্যালোচিত ছবি সরানো");assert count()==2;d.revealtext("প্রোফাইলে ছবি নেই");pic("090-removed-original")
 h.adb("shell","input","keyevent",4);d.revealid("profile-summary")
