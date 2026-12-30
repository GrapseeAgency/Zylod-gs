#!/usr/bin/env python3
"""ZIP 003/004: real native route, unsupported-method disclosure, validation,
Back and text scaling. These cases never request or submit an auth credential.
Use only a disposable Android emulator and the CI loopback-only debug APK."""
import json, os, pathlib, re, struct, subprocess, time
import xml.etree.ElementTree as ET

PKG="com.zylod.wholesale.debug"
ACTIVITY=PKG+"/com.zylod.wholesale.NativeMainActivity"
OUT=pathlib.Path("native-design-evidence")
def adb(*a):
    return subprocess.check_output(["adb",*map(str,a)],timeout=45,stderr=subprocess.DEVNULL)
def tree():
    adb("shell","uiautomator","dump","/sdcard/zylod-design-ui.xml")
    return ET.fromstring(adb("exec-out","cat","/sdcard/zylod-design-ui.xml")).findall(".//node")
def rid(n): return n.get("resource-id","").split(":id/")[-1]
def get(pred,label):
    deadline=time.monotonic()+65
    while time.monotonic()<deadline:
        try: nodes=tree()
        except (ET.ParseError,subprocess.SubprocessError): time.sleep(.5);continue
        if any(n.get("resource-id","")=="android:id/aerr_close" and "Zylod" in " ".join(x.get("text","") for x in nodes) for n in nodes):
            raise AssertionError("Zylod system error dialog")
        for n in nodes:
            if n.get("package")==PKG and pred(n):return n
        time.sleep(.5)
    raise AssertionError("Missing native element: "+label)
def by_id(tag):return get(lambda n:rid(n)==tag,tag)
def by_text(value):return get(lambda n:value in n.get("text","") or value in n.get("content-desc",""),value)
def bounds(n):
    p=list(map(int,re.findall(r"-?\d+",n.get("bounds",""))))
    assert len(p)==4 and p[2]>p[0] and p[3]>p[1]
    return p
def tap(n):
    l,t,r,b=bounds(n);adb("shell","input","tap",(l+r)//2,(t+b)//2)
def shot(name,w,h,dp,scale):
    b=adb("exec-out","screencap","-p");assert b[:8]==b"\x89PNG\r\n\x1a\n"
    assert struct.unpack(">II",b[16:24])==(w,h)
    (OUT/(name+".png")).write_bytes(b)
    return {"case":name,"sha":os.environ["GITHUB_SHA"],"size":[w,h],"density":dp,"fontScale":scale}
def action(w,h,dp):
    n=by_id("auth-primary-action");l,t,r,b=bounds(n)
    assert 0<=l<r<=w and 0<=t<b<=h and (b-t)>=48*dp/160-2,("clipped CTA",l,t,r,b)
    return n
def reveal(pred,label,w,h):
    # The source's 2x font may move an input, status or disclosure below the fold.
    # Scroll the real form, never assume it failed because a hidden node is absent.
    for direction in (1,-1):
        for _ in range(5):
            for n in tree():
                if n.get("package")==PKG and pred(n):return n
            y1,y2=(.67,.34) if direction==1 else (.34,.67)
            adb("shell","input","swipe",w//2,round(h*y1),w//2,round(h*y2),300)
    return get(pred,label)
def reveal_text(value,w,h): return reveal(lambda n:value in n.get("text",""),value,w,h)
def reveal_id(value,w,h): return reveal(lambda n:rid(n)==value,value,w,h)
def run(label,w,h,dp,scale):
    adb("shell","am","force-stop",PKG)
    adb("shell","wm","size",f"{w}x{h}");adb("shell","wm","density",dp)
    adb("shell","settings","put","system","font_scale",scale)
    adb("shell","am","start","-W","-n",ACTIVITY,"-a","android.intent.action.VIEW","-d","zylod://reset-password")
    by_text("রিসেট লিংক পাওয়া যায়নি বা মেয়াদ শেষ"); a=action(w,h,dp)
    results=[shot(label+"-004-02-missing-link",w,h,dp,scale)]
    tap(a);by_text("পাসওয়ার্ড ভুলে গেছেন");reveal_id("recovery-email",w,h);a=action(w,h,dp)
    results.append(shot(label+"-003-form",w,h,dp,scale))
    tap(a);reveal_text("সঠিক ইমেইল লিখুন",w,h)
    results.append(shot(label+"-003-invalid-email",w,h,dp,scale))
    tap(reveal_text("পুনরুদ্ধারের মাধ্যম",w,h));reveal_text("এসএমএস দিয়ে পাসওয়ার্ড পুনরুদ্ধার এখন চালু নেই",w,h)
    results.append(shot(label+"-003-01-method",w,h,dp,scale))
    tap(action(w,h,dp));reveal_id("recovery-email",w,h)
    # Real hardware back from the method sheet preserves its form precisely.
    tap(reveal_text("পুনরুদ্ধারের মাধ্যম",w,h));reveal_text("মোবাইল •",w,h);adb("shell","input","keyevent",4)
    reveal_id("recovery-email",w,h)
    return results
if __name__=="__main__":
    assert os.environ.get("ZYLOD_DESIGN_QA")=="disposable-loopback"
    assert adb("shell","getprop","ro.kernel.qemu").strip()==b"1", "Emulator only"
    OUT.mkdir(exist_ok=True)
    adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk")
    rows=[]
    for args in [("compact",1080,1920,480,"1.0"),("tall",1080,2400,420,"1.0"),("compact-large-type",1080,1920,480,"2.0")]:
        try:rows.extend(run(*args))
        finally:(OUT/"results.json").write_text(json.dumps(rows,ensure_ascii=False,indent=2))
    print("PASS: real Android 003/004 entrance, validation, unavailable method, Back, fixed actions and capture at three configurations. No credential or mutation.")
