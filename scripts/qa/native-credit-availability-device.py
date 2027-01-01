#!/usr/bin/env python3
"""Two real screen families; never infer a credit line from a wallet or unscoped cache."""
import hashlib,importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess,xml.etree.ElementTree as ET
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("credit_helper",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("credit-availability-evidence");out.mkdir(exist_ok=True);cases=[]
def tap(tag):h.tap(d.revealid(tag))
def capture(page,tag):
 d.revealid(tag);blob=h.adb("exec-out","screencap","-p");assert blob[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",blob[16:24])==(d.W,d.H)
 nodes=h.tree();texts=" ".join(n.get("text","")+" "+n.get("content-desc","") for n in nodes);assert not any(marker in texts for marker in ("18500.61","১৮৫০০.৬১","LegacyQAOtherBuyer","FakeApprovedFacility"))
 sha=hashlib.sha256(blob).hexdigest();assert all(x["sha256"]!=sha for x in cases),"Distinct file labels cannot count the same frame twice"
 (out/(d.V+"-"+page+".png")).write_bytes(blob);cases.append(dict(page=page,node=tag,sha256=sha))
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-credit-availability.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="credit"+secrets.token_hex(4)+"@example.invalid";pw="Trial50OK"+secrets.token_hex(6)
 subprocess.run(["bun","scripts/qa/native-credit-availability-device-seed.mjs"],env={**os.environ,"QA_CREDIT_EMAIL":email,"QA_CREDIT_PASSWORD":pw},check=True)
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-credit-availability.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  def snapshot():return [list(c.execute("select * from "+table+" order by id")) for table in ("creditLines","wallets","walletTransactions","orders","payments")]
  before=snapshot();assert len(before[0])==1 and len(before[1])==1 and all(not rows for rows in before[2:])
  h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk")
  # This is a fresh QA emulator, not a user's device. Seed old cross-user cache entries, not an authenticated credit service.
  old=ET.Element("map")
  for key,value in (("native_credit_score_cache",'{"score":{"score":680,"creditTier":"LegacyQAOtherBuyer"}}'),("native_credit_limit_cache",'{"line":{"id":"FakeApprovedFacility","creditLimit":23500.62,"availableCredit":18500.61}}')):
   ET.SubElement(old,"string",{"name":key}).text=value
  h.adb("shell","run-as",h.PKG,"mkdir","-p","shared_prefs")
  subprocess.run(["adb","shell","run-as",h.PKG,"sh","-c","'cat > shared_prefs/zylod_config.xml'"],input=ET.tostring(old,encoding="utf-8",xml_declaration=True),check=True)
  keys=lambda:set(x.attrib.get("name") for x in ET.fromstring(h.adb("exec-out","run-as",h.PKG,"cat","shared_prefs/zylod_config.xml")))
  assert {"native_credit_score_cache","native_credit_limit_cache"}<=keys()
  h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
  d.route("credit-score");capture("119-guest","credit-status-login");assert not {"native_credit_score_cache","native_credit_limit_cache"}&keys()
  tap("auth-primary-action");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  d.route("credit-score");d.revealtext("অনলাইন বাণিজ্যিক ক্রেডিট এখন চালু নেই");capture("119","credit-119-0")
  tap("credit-sub-1");d.revealtext("মূল্যায়নকারী");capture("119-01","credit-119-1");tap("auth-primary-action")
  tap("credit-sub-2");d.revealtext("সাধারণ পেমেন্ট");capture("119-02","credit-119-2");tap("credit-methods");d.revealid("native-ordinary-method");assert snapshot()==before
  d.route("credit-score");d.revealid("credit-119-0");tap("auth-primary-action")
  d.revealid("credit-120-0");capture("120","credit-120-0");tap("credit-sub-1");d.revealtext("ব্যবহারযোগ্য ঋণ নয়");capture("120-01","credit-120-1");tap("auth-primary-action")
  tap("credit-sub-2");d.revealtext("প্রকাশিত সময়সূচি নেই");capture("120-02","credit-120-2");tap("credit-help");d.revealid("support-center-native-help");d.revealtext("কীভাবে সাহায্য করতে পারি")
  assert snapshot()==before and not {"native_credit_score_cache","native_credit_limit_cache"}&keys()
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],cases=cases,legacyCacheRemoved=True,financialWrites=0)))
if __name__=="__main__":main()
