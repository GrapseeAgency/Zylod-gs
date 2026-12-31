#!/usr/bin/env python3
"""Guest UI journey through 082/084; no provider, permission, order or payment action."""
import importlib.util,pathlib,os,struct,subprocess,secrets,sqlite3,json
spec=importlib.util.spec_from_file_location("discovery_helpers",pathlib.Path(__file__).with_name("native-discovery-device.py"))
d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d);h=d.h
out=pathlib.Path("public-logistics-evidence");out.mkdir(exist_ok=True)
def pic(name):
 b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H)
 (out/(d.V+"-"+name+".png")).write_bytes(b)
def ids():return {h.rid(n) for n in h.tree()}
def main():
 assert os.environ["ZYLOD_QA_DISPOSABLE_DB"]=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk")
 h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home");d.route("warehouse-locator")
 d.revealtext("গাজীপুর পরীক্ষার গুদাম");pic("082-directory");h.tap(d.revealid("warehouse-filter"));h.tap(d.revealtext("গাজীপুর"));pic("082-02-district");h.tap(h.by_id("auth-primary-action"))
 h.tap(d.revealid("warehouse-open-qa-public-gazipur"));h.by_id("warehouse-detail-name");d.revealtext("প্রকাশিত পরীক্ষার ঠিকানা");pic("082-01-real-address")
 h.adb("shell","input","keyevent",4);d.revealid("warehouse-search")
 d.route("shipping-policies");d.revealtext("পরীক্ষামূলক ডেলিভারি নীতি");pic("084-published");h.tap(d.revealid("delivery-policy-detail"));d.revealtext("শুধু প্রকাশিত পরীক্ষার শর্ত প্রযোজ্য");pic("084-01-local-policy")
 h.adb("shell","input","keyevent",4);h.tap(d.revealid("delivery-policy-faq"));h.tap(d.revealid("delivery-faq-qa-public-faq"));d.revealtext("প্রকাশিত পরীক্ষার উত্তর");assert "delivery-faq-qa-other-faq" not in ids();pic("084-02-real-faq")
 # Each deep link starts at actual Home; no route injection over an editable page.
 sp=importlib.util.spec_from_file_location("pickup_review",pathlib.Path(__file__).with_name("native-review-filing-device.py"));r=importlib.util.module_from_spec(sp);sp.loader.exec_module(r)
 em="pickup-"+secrets.token_hex(6)+"@example.invalid";pw="Local72"+secrets.token_hex(7)
 assert r.post("/api/auth/register",dict(email=em,password=pw,fullName="Synthetic pickup buyer",userType="buyer",authProvider="email"))["success"]
 x=json.loads(subprocess.check_output(["node","scripts/qa/native-public-pickup-emulator-seed.mjs",em]))
 d.route("pickup-points");d.revealtext("পরীক্ষার সংগ্রহ কেন্দ্র");pic("081-directory");h.tap(d.revealid("pickup-open-"+x["point"]));d.revealtext("পরীক্ষার কাউন্টার সাত");d.revealtext("০৯:০০");pic("081-01-public-point")
 d.route("login");h.by_id("login-identity");h.tap(h.by_text("অন্য বিকল্প ও সহায়তা"));h.tap(h.by_text("ইমেইল ও পাসওয়ার্ড"));h.tap(h.by_text("নির্বাচন করুন"));r.textin("login-identity",em);r.textin("login-password",pw);h.tap(h.by_id("auth-primary-action"));h.by_id("zylod-home")
 r.route("pickup-point-selection",{"orderId":x["order"],"subOrderId":x["shipment"]})
 def count():
  with sqlite3.connect("file:"+str(pathlib.Path("db/native-public-logistics.db").resolve(strict=True))+"?mode=ro",uri=True) as db:return db.execute("select count(*) from buyerPickupSelections where orderId=? and subOrderId=?",(x["order"],x["shipment"])).fetchone()[0]
 h.tap(d.revealid("pickup-open-"+x["point"]));h.tap(d.revealid("pickup-select"));d.revealid("pickup-review");assert count()==0;pic("081-02-review-no-write");h.tap(h.by_id("auth-primary-action"))
 h.by_id("pickup-filed");d.revealtext("পণ্য প্রস্তুত নয়");assert count()==1;pic("081-02-preference-not-reservation")
 print("Guest directory and published shipping policy plus exact eligible buyer pickup preference; preview wrote nothing and only one preference was filed.")

try:main()
except BaseException:
 try:
  pic("failure");(out/(d.V+"-failure.xml")).write_bytes(h.adb("exec-out","uiautomator","dump","/dev/tty"))
 finally:raise
