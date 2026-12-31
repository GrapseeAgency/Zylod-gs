#!/usr/bin/env python3
"""103 actual loopback Android form, explicit report only; no payment/merchant interaction."""
import importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess
p=pathlib.Path(__file__);sp=importlib.util.spec_from_file_location("fund_h",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("funding-evidence");out.mkdir(exist_ok=True)
def tap(k):h.tap(d.revealid(k))
def shot(k):
 b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H);(out/(d.V+"-"+k+".png")).write_bytes(b)
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-funding-report.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="funding"+secrets.token_hex(4)+"@example.invalid";pw="Test72OK"+secrets.token_hex(6)
 subprocess.run(["bun","scripts/qa/native-funding-report-device-seed.mjs"],env={**os.environ,"QA_FUND_EMAIL":email,"QA_FUND_PASSWORD":pw},check=True)
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-funding-report.db").resolve(strict=True))+"?mode=ro",uri=True) as c:
  def counted():return [c.execute("select count(*) from "+t).fetchone()[0] for t in ("walletFundingFilings","walletTopups","wallets","walletTransactions","payments")]
  h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");d.route("login");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  d.route("add-money");h.by_id("funding-entry");shot("103-signed-in");tap("funding-instructions-link");h.by_id("funding-instructions");shot("103-02-no-reviewed-destination");assert counted()==[0,0,0,0,0];h.adb("shell","input","keyevent","KEYCODE_BACK")
  tap("funding-open-amount");h.by_id("funding-amount-step");d.revealid("funding-amount");r.textin("funding-amount","50.25");tap("funding-method-bank_transfer");d.revealid("funding-reference");r.textin("funding-reference","QA-FUND-8892");tap("auth-primary-action");h.by_id("funding-review");d.revealtext("••••8892");shot("103-01-masked-review");assert counted()==[0,0,0,0,0];tap("funding-affirm");tap("auth-primary-action");h.by_id("funding-original");shot("103-03-reported-not-credited");assert counted()==[1,1,0,0,0]
  h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");d.route("add-money");h.by_id("funding-original");shot("103-original-after-restart");tap("auth-primary-action");tap("funding-archive-link");tap("funding-row-0");h.by_id("funding-detail");shot("103-current-filing-not-wallet-credit");assert counted()==[1,1,0,0,0]
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],originals=1,claims=1,createdWallets=0,walletCredits=0,payments=0)))
if __name__=="__main__":
 try:main()
 except Exception:
  shot("103-failure");(out/(d.V+"-failure.xml")).write_bytes(h.adb("exec-out","uiautomator","dump","/dev/tty"));raise
