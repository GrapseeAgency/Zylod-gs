#!/usr/bin/env python3
"""Actual API 34 compact Home, at normal and maximum platform text size.
Never read a real account or change a physical device's system type settings."""
import importlib.util,json,os,pathlib,subprocess,struct
mod=importlib.util.spec_from_file_location("discovery",pathlib.Path(__file__).with_name("native-discovery-device.py"))
d=importlib.util.module_from_spec(mod);mod.loader.exec_module(d);h=d.h
OUT=pathlib.Path("catalog-evidence");PKG=h.PKG;CLASS="com.zylod.wholesale.ui.home.HomeCommercialTypeDeviceTest"
def adb(*args,timeout=100):
    return subprocess.run(["adb",*args],check=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,timeout=timeout).stdout
def capture(name):
    data=adb("exec-out","screencap","-p");assert data.startswith(b"\x89PNG\r\n\x1a\n")
    assert struct.unpack(">II",data[16:24])==(1080,1920)
    (OUT/name).write_bytes(data)
def main():
    assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and os.environ["DATABASE_URL"]=="file:../db/native-discovery.db"
    assert os.environ["ZYLOD_QA_VIEWPORT"]=="compact" and adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
    assert adb("shell","getprop","ro.build.version.sdk").strip()==b"34"
    app=pathlib.Path("android/app/build/outputs/apk/debug/app-debug.apk")
    tests=pathlib.Path("android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk")
    OUT.mkdir(exist_ok=True);adb("install","-r",str(app));adb("install","-r",str(tests))
    old=adb("shell","settings","get","system","font_scale").decode().strip()
    assert old=="null" or float(old)>0
    passed=[]; failures=[]
    try:
        adb("shell","pm","clear",PKG)
        for scale in ["1.0","2.0"]:
            try:
                adb("shell","settings","put","system","font_scale",scale)
                adb("shell","am","force-stop",PKG);adb("shell","am","start","-W","-n",h.ACTIVITY)
                d.consume_welcome();h.by_id("zylod-home")
                h.by_id("home-search-input");h.by_id("home-category-rail")
                if scale=="1.0":
                    # Do not scroll here. Artifact records what a buyer actually sees.
                    h.get(lambda n:h.rid(n).startswith("home-hero-"),"actual published Home banner at rest");capture("compact-011-default-first-fold.png")
                    # A semantics node is not sufficient if the bottom tab overlays its price.
                    price=h.bounds(h.by_id("home-price-qa-discovery-bundle"));moq=h.bounds(h.by_id("home-moq-qa-discovery-bundle"))
                    tabs=h.bounds(h.by_id("tab-home"))
                    assert 0<=price[1]<price[3]<=moq[1]<moq[3]<=tabs[1], (price,moq,tabs)
                    (OUT/"compact-011-first-fold-bounds.json").write_text(json.dumps({"sha":os.environ["GITHUB_SHA"],"price":price,"minimum":moq,"tab":tabs}))
                else:
                    capture("compact-011-max-type-entry.png")
                    d.revealid("home-moq-qa-discovery-bundle");capture("compact-011-max-type-priced-bundle.png")
                adb("shell","am","force-stop",PKG)
                result=adb("shell","am","instrument","-w","-r","-e","class",CLASS,"-e","zylodHomeScale",scale,PKG+".test/androidx.test.runner.AndroidJUnitRunner",timeout=150).decode()
                (OUT/("compact-011-"+scale+"-layout.txt")).write_text(result)
                assert "OK (1 test)" in result and "FAILURES" not in result and "INSTRUMENTATION_FAILED" not in result,result[-2500:]
                passed.append(scale)
            except Exception as error:
                capture("compact-011-"+scale+"-failure.png");h.tree()
                (OUT/("compact-011-"+scale+"-failure.xml")).write_bytes(adb("exec-out","cat","/sdcard/zylod-design-ui.xml"))
                failures.append(scale+": "+str(error))
        assert not failures, "; ".join(failures)
        assert len(passed)==2
        (OUT/"compact-011-font-verified.json").write_text(json.dumps({"sha":os.environ["GITHUB_SHA"],"api":34,"screen":[1080,1920],
          "scales":passed,"evidence":["actual default first-fold price and MOQ with one real promotion","reachable search and real category",
             "maximum system type, unellipsized native TextLayoutResult for search, category, pack, price and MOQ"]}))
    finally:
        if old=="null":adb("shell","settings","delete","system","font_scale")
        else:adb("shell","settings","put","system","font_scale",old)
        adb("shell","am","force-stop",PKG)
if __name__=="__main__":main()
