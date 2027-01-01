#!/usr/bin/env python3
"""Private account collections and guest gates, reviewed removal, no public searches or orders."""
from urllib.parse import urlencode
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("saved_helper",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("private-collections-evidence");out.mkdir(exist_ok=True);cases=[]
def route(name,params=None):return d.route(name+("?"+urlencode(params) if params else ""))
def tap(tag):h.tap(d.revealid(tag))
def capture(page,tag):
 d.revealid(tag);b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 sha=hashlib.sha256(b).hexdigest();assert all(x["sha256"]!=sha for x in cases),"Same frame under unrelated state labels"
 (out/(d.V+"-"+page+".png")).write_bytes(b);cases.append({"page":page,"node":tag,"sha256":sha})
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-private-collections.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="fold"+secrets.token_hex(4)+"@example.invalid";pw="Test78OK"+secrets.token_hex(6)
 subprocess.run(["bun","scripts/qa/native-private-collections-device-seed.mjs"],env={**os.environ,"QA_FOLDERS_EMAIL":email,"QA_FOLDERS_PASSWORD":pw},check=True)
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-private-collections.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  count=lambda t:c.execute("select count(*) from "+t).fetchone()[0]
  def money():return [count(n) for n in ("cartItems","orders","payments","walletTransactions")]
  assert count("collections")==24 and count("collectionItems")==0 and money()==[0]*4
  h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
  route("collections");d.revealtext("নিজের সংগ্রহ দেখতে প্রবেশ");tap("auth-primary-action");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  route("collections");d.revealtext("QA folder 22");capture("126-register","folder-list");tap("folder-more");d.revealtext("QA folder 00")
  route("collection-detail",{"collectionId":"other-folder"});d.revealid("folder-gate");assert count("collections")==24
  route("create-collection");r.textin("folder-name","NativeCotton");r.textin("folder-description","Winter");capture("127-01-draft","folder-form");tap("auth-primary-action");capture("127-create-review","folder-review");assert count("collections")==24
  tap("auth-primary-action");d.revealid("folder-original");capture("127-created","folder-original");assert count("collections")==25 and count("collectionItems")==0
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");route("collections");d.revealid("folder-original");tap("auth-primary-action");d.revealtext("NativeCotton");capture("126-01-empty","folder-contents")
  tap("auth-primary-action");d.revealid("folder-picker");tap("folder-pick-0");tap("folder-pick-2");capture("127-02-choose","folder-picker");tap("auth-primary-action");d.revealid("folder-review");assert count("collectionItems")==0;tap("auth-primary-action");d.revealid("folder-original");assert count("collectionItems")==2
  tap("auth-primary-action");d.revealtext("QA weave");capture("126-01-members","folder-contents")
  with sqlite3.connect("file:"+str(pathlib.Path("db/native-private-collections.db").resolve(strict=True))+"?mode=ro",uri=True) as verify:
   folder=verify.execute("select id from collections where userId='fold-buyer' and name='NativeCotton'").fetchone()[0]; exact=verify.execute("select id from collectionItems where collectionId=? and productId='weave'",(folder,)).fetchone()[0]
  route("collection-detail",{"collectionId":folder,"memberId":exact});d.revealtext("SKU-weave");capture("126-member","folder-exact-member")
  tap("folder-remove-member");d.revealid("folder-review");tap("auth-primary-action");d.revealid("folder-original");assert count("collectionItems")==1;tap("auth-primary-action");tap("folder-edit");d.revealid("folder-form");capture("126-02-edit","folder-form")
  route("collection-detail",{"collectionId":folder});tap("folder-delete");d.revealtext("অর্ডার সরবে না");capture("126-delete-review","folder-review");tap("auth-primary-action");d.revealid("folder-original");result=(count("collections"),count("collectionItems"),count("wishlists"),money());assert result==(24,0,3,[0]*4),("post-delete fixture counts",result)
  actual=[json.loads(row[0]) for row in c.execute("select metadata from auditLogs where actorId='fold-buyer' and action='private_collection_change_filed' and entityId=?",(folder,))]
  assert sorted((x['action'],x['affectedMembers'],x['recordCountAfter']) for x in actual)==[('add',2,2),('create',0,0),('delete',1,0),('remove',1,1)]
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");route("collections");d.revealid("folder-original");d.revealtext("সংগ্রহটি মুছুন");tap("auth-primary-action");d.revealid("folder-list")
  route("collection-detail",{"collectionId":folder});d.revealid("folder-gate");assert count("collectionItems")==0 and count("collections")==24 and c.execute("select count(*) from collections where id='other-folder' and userId='fold-other'").fetchone()==(1,)
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,created=1,added=2,removed=1,deleted=1,publicLinks=0,commercialWrites=0)))
if __name__=="__main__":
 try:main()
 except Exception:
  # No personal text, raw IDs, token, key, private URLs or screenshot in failure details.
  try:
   known={"folder-gate","folder-original","folder-original-absent","folder-original-unresolved","folder-review","auth-primary-action"}
   tags=[(h.rid(n),n.get("enabled")) for n in h.tree() if n.get("package")==h.PKG and (h.rid(n) in known or h.rid(n).startswith("folder-wire-"))]
   with sqlite3.connect("file:"+str(pathlib.Path("db/native-private-collections.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
    stats=[c.execute("select count(*) from "+t).fetchone()[0] for t in ("collections","collectionItems","wishlists","orders")]
    ops=c.execute("select json_extract(metadata,'$.action') from auditLogs where action='private_collection_change_filed' order by createdAt").fetchall()
   print("Completed states, controls, receipt status, action counts:",[x["page"] for x in cases],tags,stats,ops,flush=True)
  except Exception:pass
  raise
