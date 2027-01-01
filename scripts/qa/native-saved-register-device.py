#!/usr/bin/env python3
"""Bangla private saved registers, exact selected row and Android public destination, no second order."""
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("saved_helper",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("saved-register-evidence");out.mkdir(exist_ok=True);cases=[]
def tap(tag):h.tap(d.revealid(tag))
def capture(page,tag):
 d.revealid(tag);b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 sha=hashlib.sha256(b).hexdigest();assert all(x["sha256"]!=sha for x in cases),"Same frame under unrelated state labels"
 (out/(d.V+"-"+page+".png")).write_bytes(b);cases.append({"page":page,"node":tag,"sha256":sha})
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-saved-register.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="shelf"+secrets.token_hex(4)+"@example.invalid";pw="Test78OK"+secrets.token_hex(6)
 subprocess.run(["bun","scripts/qa/native-saved-register-device-seed.mjs"],env={**os.environ,"QA_SHELF_EMAIL":email,"QA_SHELF_PASSWORD":pw},check=True)
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-saved-register.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  count=lambda t:c.execute("select count(*) from "+t).fetchone()[0]
  def money():return [count(n) for n in ("cartItems","orders","payments","walletTransactions")]
  assert count("wishlists")==24 and count("savedForLater")==1 and money()==[0]*4
  h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
  d.route("wishlist");d.revealtext("নিজের সংরক্ষিত তালিকা দেখতে প্রবেশ করুন");tap("auth-primary-action");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  d.route("wishlist");d.revealtext("২৪");d.revealid("saved-catalog-grid");d.revealid("catalog-image-lot-21");capture("121","saved-shelf-wishlist")
  r.textin("shelf-search","GROUP-BLUE");tap("shelf-run-search");d.revealtext("QA lot-21");d.revealid("catalog-image-lot-21");tap("shelf-category-0");d.revealtext("QA lot-21");capture("121-filtered","saved-catalog-grid");assert count("wishlists")==24
  d.route("wishlist?itemId=wish-indigo");d.revealid("hero-image-indigo");d.revealtext("SKU-indigo");capture("121-01","saved-detail-wishlist")
  tap("saved-open-remove");d.revealtext("wish-indigo");capture("121-02-review","saved-removal-review");assert count("wishlists")==24 and money()==[0]*4
  tap("auth-primary-action");d.revealid("saved-removal-original");capture("121-02-original","saved-removal-original");assert count("wishlists")==23 and money()==[0]*4
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");d.route("wishlist")
  d.revealid("saved-removal-original");d.revealtext("wish-indigo");assert count("wishlists")==23;tap("auth-primary-action");d.revealid("saved-shelf-wishlist")
  d.route("favorites");d.revealtext("২৩");capture("122-03","saved-shelf-products")
  tap("shelf-tab-suppliers");d.revealtext("QA Woven Store");capture("122-01","saved-shelf-suppliers");tap("shelf-tab-categories");d.revealtext("QA Woven fabric");capture("122-02","saved-shelf-categories")
  tap("saved-shelf-row-0");tap("category-choice-open");capture("122-02-review","category-choice-review");assert c.execute("select notifyOnNew from followedCategories where id='follow-woven'").fetchone()==(0,)
  before_notices=count("notifications");before_rev=c.execute("select count(*) from auditLogs where action='saved_category_notice_preference' and actorId='shelf-buyer' and entityId='follow-woven'").fetchone()[0];assert before_rev==0 and d.revealid("auth-primary-action").get("enabled")=="true"
  tap("auth-primary-action");capture("122-02-original","category-choice-original");assert c.execute("select notifyOnNew from followedCategories where id='follow-woven'").fetchone()==(1,)
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");d.route("favorite-categories");d.revealid("category-choice-original");assert c.execute("select count(*) from auditLogs where action='saved_category_notice_preference'").fetchone()==(1,)
  original=c.execute("select metadata from auditLogs where action='saved_category_notice_preference' and actorId='shelf-buyer' and entityId='follow-woven'").fetchone();assert original is not None
  meta=json.loads(original[0]);assert (meta["expectedEnabled"],meta["value"],meta["revision"],meta["newRevision"],meta["notificationSent"],meta["providerEnrolled"])==(False,True,0,1,False,False) and count("notifications")==before_notices
  d.route("save-for-later");d.revealtext("১১১.৮৩");capture("123","saved-shelf-later");tap("saved-shelf-row-0");d.revealtext("OPT-INK");capture("123-01","saved-detail-later")
  tap("saved-move-review");d.revealid("saved-reviewed-total");capture("123-02","saved-reviewed-total");assert count("savedForLater")==1 and money()==[0]*4
  tap("saved-confirm-move");d.revealid("saved-move-receipt");capture("123-02-moved","saved-move-receipt")
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");d.route("save-for-later");tap("saved-last-move")
  d.revealtext("আগের মূল রসিদ। আবার যোগ হয়নি।");capture("123-02-original","saved-move-receipt")
  assert count("savedForLater")==0 and money()==[1,0,0,0] and c.execute("select productId,variantId,quantity from cartItems").fetchone()==("indigo","blue-option",1.5)
  d.route("wishlist");tap("saved-open-bulk");d.revealid("worksheet-title");tap("worksheet-choose-wish-lot-21");d.revealtext("QA lot-21");tap("worksheet-option-0");r.textin("worksheet-quantity","1.5");d.revealtext("৫৫.৮৮");tap("auth-primary-action")
  tap("worksheet-choose-wish-lot-20");r.textin("worksheet-quantity","1.5");d.revealtext("১৪৯.২৫");tap("auth-primary-action");tap("auth-primary-action");d.revealid("worksheet-final");capture("121-03","worksheet-final")
  assert money()==[1,0,0,0]
  # Mimic an owner withdrawing only the reviewed second row on another device.
  # Disposable DB path/emulator guards above apply; do not alter any orders or payments.
  with sqlite3.connect(pathlib.Path("db/native-saved-register.db").resolve(strict=True)) as change:
   assert change.execute("delete from wishlists where id='wish-lot-20' and productId='lot-20' and buyerId='shelf-buyer'").rowcount==1
  tap("auth-primary-action");d.revealid("worksheet-original");d.revealtext("মূল সংরক্ষণ বদলে গেছে।");capture("121-03-receipt","worksheet-original")
  assert money()==[2,0,0,0] and c.execute("select quantity from cartItems where productId='lot-21' and variantId='group-blue'").fetchone()==(1.5,)
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");d.route("wishlist");d.revealid("worksheet-original");assert money()==[2,0,0,0]
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,exactRemoval=1,explicitCartMoves=1,groupCartAdded=1,groupCartRefused=1,orders=0)))
if __name__=="__main__":
 try:main()
 except Exception:
  # Only fixed synthetic fixture counts and application/system nodes, no tokens or private query text.
  try:
   with sqlite3.connect("file:"+str(pathlib.Path("db/native-saved-register.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
    print("QA choice/state:",c.execute("select notifyOnNew from followedCategories where id='follow-woven'").fetchone(),c.execute("select count(*) from auditLogs where action='saved_category_notice_preference'").fetchone(),flush=True)
   print("QA visible state tags:",[(h.rid(n)[:90],n.get("package","")[:80]) for n in h.tree() if h.rid(n).startswith(("category-","saved-","worksheet-","auth-primary","reference-","android:id/aerr"))][:45],flush=True)
   (out/(d.V+"-failure.png")).write_bytes(h.adb("exec-out","screencap","-p"))
  finally:raise
