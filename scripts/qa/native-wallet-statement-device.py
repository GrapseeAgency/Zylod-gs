#!/usr/bin/env python3
"""101/102: actual buyer account, read-only wallet and independent holds on isolated AVD."""
import importlib.util,json,os,pathlib,secrets,sqlite3,struct,subprocess
p=pathlib.Path(__file__);spec=importlib.util.spec_from_file_location("wallet_h",p.with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(spec);spec.loader.exec_module(r);d,h=r.d,r.h
out=pathlib.Path("wallet-statement-evidence");out.mkdir(exist_ok=True)
def shot(k):
 b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H);(out/(d.V+"-"+k+".png")).write_bytes(b)
def tap(k):h.tap(d.revealid(k))
def seed(phase,extra):subprocess.run(["bun","scripts/qa/native-wallet-statement-device-seed.mjs",phase],env={**os.environ,**extra},check=True)
def main():
 assert os.environ["DATABASE_URL"]=="file:../db/native-wallet-statement.db" and os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 email="wallet"+secrets.token_hex(4)+"@example.invalid";pw="LocalQa72"+secrets.token_hex(8);seed("initial",{"QA_STMT_EMAIL":email,"QA_STMT_PASSWORD":pw})
 with sqlite3.connect("file:"+str(pathlib.Path("db/native-wallet-statement.db").resolve(strict=True))+"?mode=ro",uri=True) as check:
  def counts():return [check.execute("select count(*) from "+s).fetchone()[0] for s in ("wallets","walletTransactions","outboundTransferRecords","payments","orders")]
  h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");d.route("login");h.by_id("login-identity");tap("reference-more");h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",email);r.textin("login-password",pw);tap("auth-primary-action");h.by_id("zylod-home")
  tap("tab-profile");tap("profile-wallet");h.by_id("wallet-state");d.revealtext("ওয়ালেট খোলা হয়নি");shot("101-no-wallet-created");assert counts()==[0,0,0,0,0]
  seed("recorded",{});h.adb("shell","input","keyevent","KEYCODE_BACK");tap("profile-wallet");h.by_id("wallet-root");d.revealtext("৳১০.০০");shot("101-posted-wallet");tap("reference-more");h.by_id("wallet-choose-add");h.by_id("wallet-choose-withdraw");shot("101-02-actions-no-movement");h.adb("shell","input","keyevent","KEYCODE_BACK")
  tap("auth-primary-action");h.by_id("wallet-breakdown");d.revealtext("৳১২০.০২");shot("101-01-102-available-versus-held");tap("wallet-open-types");h.by_id("wallet-types");d.revealtext("৳৬৫.০১");d.revealtext("৳৫৫.০১");shot("102-01-two-role-holds");h.adb("shell","input","keyevent","KEYCODE_BACK")
  tap("wallet-open-changes");h.by_id("wallet-movements");d.revealtext("অনির্ধারিত রেকর্ড");shot("102-02-partial-ledger");h.adb("shell","input","keyevent","KEYCODE_BACK");h.adb("shell","input","keyevent","KEYCODE_BACK");h.by_id("wallet-root");d.revealtext("৳১০.০০");assert counts()==[1,2,0,0,0]
 (out/(d.V+"-verified.json")).write_text(json.dumps(dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],unopenedReadCreatedWallet=False,safeAvailableBdt=10,buyerHeld=65.01,supplierHeld=55.01,postedRows=2,providerCalls=0)))
if __name__=="__main__":
 try:main()
 except Exception:
  shot("101-failure");(out/(d.V+"-failure.xml")).write_bytes(h.adb("exec-out","uiautomator","dump","/dev/tty"));raise
