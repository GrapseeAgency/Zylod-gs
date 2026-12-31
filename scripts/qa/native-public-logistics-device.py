#!/usr/bin/env python3
"""Guest UI journey through 082/084; no provider, permission, order or payment action."""
import importlib.util,pathlib,os,struct,subprocess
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
 print("Six actual native guest directory and policy states rendered from the disposable public API.")
try:main()
except BaseException:
 try:
  pic("failure");(out/(d.V+"-failure.xml")).write_bytes(h.adb("exec-out","uiautomator","dump","/dev/tty"))
 finally:raise
