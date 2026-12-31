#!/usr/bin/env python3
"""094/095 real API34 settings. All server writes are forbidden in this guest journey."""
import pathlib,os,time,struct,sqlite3,json,importlib.util
sp=importlib.util.spec_from_file_location("appear_discovery",pathlib.Path(__file__).with_name("native-discovery-device.py"));d=importlib.util.module_from_spec(sp);sp.loader.exec_module(d);h=d.h
out=pathlib.Path("appearance-evidence");out.mkdir(exist_ok=True)
def tap(tag):h.tap(d.revealid(tag))
def shot(tag):
 b=h.adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n" and struct.unpack(">II",b[16:24])==(d.W,d.H);(out/(d.V+"-"+tag+".png")).write_bytes(b)
def dark(expected):
 # Bare frame samples away from content and system bars. A changed switch label alone is not proof of the app root scheme.
 b=h.adb("exec-out","screencap");w,hgt,fmt=struct.unpack_from("<III",b,0);assert (w,hgt)==(d.W,d.H) and fmt in (1,2);off=len(b)-w*hgt*4;assert off in (12,16)
 samples=[]
 for y in range(int(hgt*.65),int(hgt*.79),max(1,hgt//35)):
  for x in range(w//10,w*9//10,max(1,w//9)):
   idx=off+4*(y*w+x);samples.append(sum(b[idx:idx+3])/3)
 mean=sum(samples)/len(samples);assert mean<70 if expected else mean>190,("wrong physical theme",mean,expected)
def restart():
 h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home")
def main():
 assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and os.environ["DATABASE_URL"]=="file:../db/native-appearance.db" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
 def nr():
  with sqlite3.connect("file:"+str(pathlib.Path("db/native-appearance.db").resolve(strict=True))+"?mode=ro",uri=True) as c:return c.execute("select count(*) from userSettings").fetchone()[0]
 assert nr()==0;h.adb("shell","wm","size",str(d.W)+"x"+str(d.H));h.adb("shell","wm","density",str(d.D));h.adb("shell","cmd","uimode","night","yes")
 h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");h.adb("shell","am","start","-W","-n",h.ACTIVITY);d.consume_welcome();h.by_id("zylod-home")
 d.route("language-settings");d.revealtext("অ্যাপের ভাষা বাছাই করুন");dark(False);shot("094-fresh-bangla-light-despite-os-dark")
 tap("appearance-option-en");d.revealtext("Orders");d.revealtext("12.50");shot("094-01-english-local-preview");tap("auth-primary-action");d.revealtext("ভাষা পরিবর্তনের পর্যালোচনা");shot("094-02-not-yet-applied");tap("auth-primary-action");d.revealtext("Choose app language");d.revealid("appearance-saved")
 restart();d.revealtext("Home");d.route("app-language-settings");d.revealtext("Choose app language");shot("094-english-persists");tap("appearance-option-bn");d.revealtext("১২.৫০");tap("auth-primary-action");tap("auth-primary-action");d.revealtext("অ্যাপের ভাষা বাছাই করুন")
 d.route("theme-settings");d.revealtext("অ্যাপের রঙের ধরন বাছাই করুন");dark(False);shot("095-light-active");tap("appearance-preview-light");d.revealid("appearance-preview-detail");shot("095-01-light-preview");tap("auth-primary-action");tap("appearance-preview-dark");d.revealid("appearance-preview-detail");dark(False);shot("095-02-dark-preview-not-applied");tap("auth-primary-action")
 tap("appearance-option-dark");tap("auth-primary-action");d.revealtext("থিম পরিবর্তনের পর্যালোচনা");tap("auth-primary-action");d.revealid("appearance-saved");dark(True);shot("095-dark-applied");restart();d.route("theme-settings");dark(True)
 h.adb("shell","cmd","uimode","night","no");time.sleep(1);dark(True);tap("appearance-option-system");tap("auth-primary-action");tap("auth-primary-action");d.revealid("appearance-saved");dark(False);h.adb("shell","cmd","uimode","night","yes");time.sleep(1);d.revealtext("অ্যাপের রঙের ধরন বাছাই করুন");dark(True);shot("095-explicit-system-tracks-os")
 assert nr()==0;print("Actual fresh-install Bangla/light, both native previews, persistent English then Bangla, persistent dark independent of OS, explicitly selected system follows OS. No account setting writes.")
try:main()
except BaseException:
 try:shot("failure");(out/(d.V+"-failure.xml")).write_bytes(h.adb("exec-out","uiautomator","dump","/dev/tty"))
 finally:raise
