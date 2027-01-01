#!/usr/bin/env python3
"""Private owner selection and guest capability read; never send a message or persist a token in evidence."""
from urllib.parse import urlencode
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess,time
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("saved_helper",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("partner-sheets-evidence");out.mkdir(exist_ok=True);cases=[]
def route(name,params=None):return d.route(name+("?"+urlencode(params) if params else ""))
def tap(tag):h.tap(d.revealid(tag))
def capture(page,tag):
 d.revealid(tag);b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 sha=hashlib.sha256(b).hexdigest();assert all(x["sha256"]!=sha for x in cases),"Same frame under unrelated state labels"
 (out/(d.V+"-"+page+".png")).write_bytes(b);cases.append({"page":page,"node":tag,"sha256":sha})
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-partner-sheets.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="fold"+secrets.token_hex(4)+"@example.invalid";pw="Test78OK"+secrets.token_hex(6)
 subprocess.run(["bun","scripts/qa/native-partner-sheets-device-seed.mjs"],env={**os.environ,"QA_PARTNER_EMAIL":email,"QA_PARTNER_PASSWORD":pw},check=True)
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-partner-sheets.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  count=lambda t:c.execute("select count(*) from "+t).fetchone()[0]
  def money():return [count(n) for n in ("cartItems","orders","payments","walletTransactions")]
  assert count("buyerPartnerSheets")==0 and count("collectionItems")==3 and money()==[0]*4
  h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
  # The recipient can read a sheet without borrowing any signed-in user's session.
  route("shared-wishlist-detail");capture("128-02-no-invitation","partner-public-unavailable")
  route("wishlist-share");d.revealtext("নিজের শেয়ার দেখতে প্রবেশ");tap("auth-primary-action");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  route("collection-detail",{"collectionId":"private-fabric"});d.revealtext("QA private fabric");tap("folder-share");d.revealtext("QA private fabric");capture("126-03-selected-source","partner-picker")
  # The IDs on this shelf represent exact descending selected membership IDs, not product IDs.
  tap("partner-choice-0");tap("partner-choice-2");tap("partner-days-1");assert d.revealid("auth-primary-action").get("enabled")=="true","Exactly selected rows must enable preview on the isolated emulator";tap("auth-primary-action");d.revealtext("লিংক পেয়েছেন এমন যে কেউ");capture("128-01-hidden-price-preview","partner-preview");assert count("buyerPartnerSheets")==0
  tap("partner-cancel-review");d.revealid("partner-picker");selection=d.revealid("partner-selected-count");assert "২" in selection.get("text",""),"Cancelling public preview must retain exactly two private membership selections"
  d.revealtext("বাছাই পর্যালোচনা");footer=h.get(lambda n:h.rid(n)=="auth-primary-action" and n.get("enabled")=="true" and h.bounds(n)[3]>h.bounds(n)[1],"Enabled review-selection footer after cancelling")
  assert count("buyerPartnerSheets")==0
  h.tap(footer);d.revealid("partner-preview");tap("auth-primary-action");capture("128-issued","partner-original");assert count("buyerPartnerSheets")==1 and count("buyerPartnerSheetMembers")==2
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");route("wishlist-shared");d.revealid("partner-original");d.revealtext("মূল রসিদ")
  tap("partner-chooser");deadline=time.monotonic()+20;chooser=False
  while time.monotonic()<deadline:
   # Never emit or capture resolver contents (they may contain the share URL).
   state=h.adb("shell","dumpsys","activity","activities").decode(errors="ignore")
   if any("resumedactivity" in q.lower() and ("chooseractivity" in q.lower() or "intentresolver" in q.lower()) for q in state.splitlines()):chooser=True;break
   time.sleep(.4)
  assert chooser,"Expected real Android chooser; selected no recipient";h.adb("shell","input","keyevent",4);d.revealid("partner-original")
  tap("partner-see-public");d.revealtext("প্রেরক মূল্য গোপন");d.revealtext("QA weave");capture("128-02-live-public","partner-public-row-1")
  def recipient(cap):
   # A one-use synthetic test capability in a URI fragment ONLY; do not echo adb commands or the underlying UI hierarchy.
   assert len(cap)==43 and all(ch.isalnum() or ch in "_-" for ch in cap)
   result=subprocess.run(["adb","shell","am","start","-W","-n",h.ACTIVITY,"-a","android.intent.action.VIEW","-d","'zylod://shared-wishlist-detail#partner="+cap+"'"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
   assert result.returncode==0, "Synthetic guest invitation did not launch"
  gid,cap=c.execute("select id,linkToken from buyerPartnerSheets where ownerId='fold-buyer' and collectionId='private-fabric'").fetchone()
  assert c.execute("select count(*) from buyerPartnerSheetMembers where sheetId=? and productId in ('weave','grain')",(gid,)).fetchone()[0]==2
  route("wishlist-shared");d.revealid("partner-original");tap("auth-primary-action");d.revealid("partner-register");tap("partner-row-0");d.revealid("partner-grant");tap("partner-revoke");capture("128-03-revoke-review","partner-preview");assert c.execute("select revokedAt from buyerPartnerSheets where id=?",(gid,)).fetchone()[0] is None
  # First prove cold-start fragment routing while this sheet is still active. No private text or raw link leaves the fixture.
  h.adb("shell","am","force-stop",h.PKG);recipient(cap);d.revealtext("প্রেরক মূল্য গোপন");d.revealtext("QA weave")
  route("shared-wishlist",{"sheetId":gid});d.revealid("partner-grant");tap("partner-revoke");d.revealid("partner-preview");tap("auth-primary-action");d.revealid("partner-original")
  assert c.execute("select revokedAt from buyerPartnerSheets where id=?",(gid,)).fetchone()[0] is not None
  h.adb("shell","am","force-stop",h.PKG);recipient(cap);d.revealid("partner-public-unavailable");assert count("buyerPartnerSheets")==1 and money()==[0]*4
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,selectedMembers=2,grantsCreated=1,revoked=1,noRecipientChosen=True,commercialWrites=0)))
if __name__=="__main__":
 try:main()
 except Exception:
  # Never output the active sheet token, URLs, chooser suggestions or typed secrets.
  known={"partner-picker","partner-selected-count","partner-preview","partner-original","partner-register","partner-gate","partner-public-unavailable","partner-cancel-review","auth-primary-action","partner-grant"}
  try:
   safe=[(h.rid(n),n.get("enabled"),h.bounds(n)) for n in h.tree() if n.get("package")==h.PKG and h.rid(n) in known]
   with sqlite3.connect("file:"+str(pathlib.Path("db/native-partner-sheets.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
    grants=c.execute("select count(*) from buyerPartnerSheets").fetchone()[0]
   print("Verified cases, present controls, grants:",[x["page"] for x in cases],safe,grants,flush=True)
  except Exception:pass
  raise
