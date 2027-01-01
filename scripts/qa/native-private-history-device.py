#!/usr/bin/env python3
"""Private account and guest histories, reviewed removal, no public searches or orders."""
from urllib.parse import urlencode
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("saved_helper",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("private-history-evidence");out.mkdir(exist_ok=True);cases=[]
def route(name,params=None):return d.route(name+("?"+urlencode(params) if params else ""))
def tap(tag):h.tap(d.revealid(tag))
def capture(page,tag):
 d.revealid(tag);b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 sha=hashlib.sha256(b).hexdigest();assert all(x["sha256"]!=sha for x in cases),"Same frame under unrelated state labels"
 (out/(d.V+"-"+page+".png")).write_bytes(b);cases.append({"page":page,"node":tag,"sha256":sha})
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-private-history.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="hist"+secrets.token_hex(4)+"@example.invalid";pw="Test78OK"+secrets.token_hex(6)
 subprocess.run(["bun","scripts/qa/native-private-history-device-seed.mjs"],env={**os.environ,"QA_HISTORY_EMAIL":email,"QA_HISTORY_PASSWORD":pw},check=True)
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-private-history.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  count=lambda t:c.execute("select count(*) from "+t).fetchone()[0]
  def money():return [count(n) for n in ("cartItems","orders","payments","walletTransactions")]
  assert count("searchHistory")==25 and count("browsingHistory")==4 and money()==[0]*4
  h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
  route("recently-searched");capture("125-guest-local","history-guest")
  route("popular-searches");d.revealtext("QA Woven fabric");capture("discovery-public-catalog","history-public-not-ranking")
  route("recently-viewed");d.revealid("history-problem");tap("auth-primary-action");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  route("recently-viewed");d.revealtext("QA cotton");capture("124-owner","history-view-grid");tap("history-period-yesterday");d.revealtext("QA foreign");capture("124-yesterday","history-view-grid");tap("history-period-today");d.revealtext("QA cotton")
  route("recently-viewed",{"itemId":"view-cotton"});d.revealtext("৭৪.৫৫");capture("124-01-exact-product","history-view-detail");tap("history-exact-saved");d.revealid("saved-detail-wishlist");d.revealtext("SKU-cotton")
  route("recently-viewed",{"itemId":"view-foreign"});d.revealtext("যাচাই করা টাকা দর নেই")
  route("recently-viewed",{"itemId":"view-hidden"});d.revealid("history-problem")
  route("recently-viewed",{"review":"all"});d.revealtext("বর্তমান তালিকায় না দেখা");capture("124-02-all-review","history-clear-review")
  assert count("browsingHistory")==4;h.tap(d.revealtext("বাতিল"));d.revealid("history-view-grid");d.revealtext("QA cotton")
  route("recently-searched");d.revealtext("২৪");capture("125-owner","history-list-search")
  tap("history-type-voice");d.revealtext("QA cotton");tap("history-row-0");d.revealid("history-search-detail");d.revealtext("কণ্ঠ")
  route("recently-searched",{"itemId":"typed-exact"});d.revealtext("qa-woven");capture("125-01-typed-edit","history-search-detail")
  tap("auth-primary-action");d.revealtext("QA cotton");assert count("searchHistory")==25
  route("recently-searched",{"itemId":"typed-exact"});tap("history-one-clear");d.revealid("history-clear-review");assert count("searchHistory")==25
  tap("auth-primary-action");d.revealid("history-original");d.revealtext("অন্য অ্যাকাউন্ট");capture("125-one-original","history-original")
  assert count("searchHistory")==24 and c.execute("select count(*) from searchHistory where id in ('voice-exact','other-query')").fetchone()==(2,)
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");route("recently-searched");d.revealid("history-original");tap("auth-primary-action")
  route("recently-searched",{"review":"all"});d.revealtext("বর্তমান তালিকায় না দেখা");capture("125-02-all-review","history-clear-review")
  tap("auth-primary-action");d.revealid("history-original");assert c.execute("select id,userId from searchHistory").fetchall()==[("other-query","hist-other")] and count("browsingHistory")==4 and money()==[0]*4
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");route("recently-searched");d.revealid("history-original");tap("auth-primary-action");route("recently-searched",{"itemId":"typed-exact"});d.revealid("history-problem")
  assert c.execute("select id,userId from searchHistory").fetchall()==[("other-query","hist-other")] and c.execute("select count(*) from browsingHistory where buyerId='hist-other'").fetchone()==(1,)
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,ownerSearchesRemaining=0,otherSearchesRemaining=1,viewRowsUnchanged=4,commercialWrites=0)))
if __name__=="__main__":
 try:main()
 except Exception:
  # Scope failure evidence to seeded state. Never emit tokens, URIs, raw UI text or search phrases.
  try:
   tags=sorted({h.rid(n) for n in h.tree() if n.get("package")==h.PKG and h.rid(n).startswith(("history-","saved-","auth-","zylod-home"))})
   with sqlite3.connect("file:"+str(pathlib.Path("db/native-private-history.db").resolve(strict=True))+"?mode=ro",uri=True) as db:
    stats=[db.execute("select count(*) from "+t).fetchone()[0] for t in ("searchHistory","browsingHistory")]
    stamps=db.execute("select count(*) from auditLogs where action='private_history_selection_cleared'").fetchone()[0]
   print("Completed selected history states, known confirmation status, row and original counts:",[i["page"] for i in cases],[t for t in tags if t.startswith(("history-original","history-wire-"))],stats,stamps,flush=True)
   (out/(d.V+"-failure.json")).write_text(json.dumps({"sha":os.environ["GITHUB_SHA"],"completed":[i["page"] for i in cases],"visibleAppIds":tags}))
  except Exception:pass
  raise
