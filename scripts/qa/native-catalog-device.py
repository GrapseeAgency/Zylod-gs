#!/usr/bin/env python3
"""Actual native guest and public SQLite-backed catalog; no credentials or commercial writes."""
import importlib.util,json,os,pathlib,shlex,struct,time
from urllib.parse import urlencode
spec=importlib.util.spec_from_file_location("discovery_helpers",pathlib.Path(__file__).with_name("native-discovery-device.py"))
d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
h=d.h; V=d.V;W,H,D=d.W,d.H,d.D
OUT=pathlib.Path("catalog-evidence")
def pic(n):
    b=h.adb("exec-out","screencap","-p");assert b.startswith(b"\x89PNG\r\n\x1a\n") and struct.unpack(">II",b[16:24])==(W,H)
    (OUT/(V+"-"+n+".png")).write_bytes(b)
def route(name,params=None):
    uri="zylod://"+name+("?"+urlencode(params) if params else "")
    r=h.adb("shell","am start -W -n "+h.ACTIVITY+" -a android.intent.action.VIEW -d "+shlex.quote(uri)).decode()
    assert "Error:" not in r
def type_(tag,value):
    h.tap(d.revealid(tag));h.adb("shell","input","keyevent",123)
    h.adb("shell","input","keyevent",*([67]*30));h.adb("shell","input","text",value)
    if "mInputShown=true" in h.adb("shell","dumpsys","input_method").decode(errors="ignore"): h.adb("shell","input","keyevent",4)
def main():
    assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
    h.adb("install","-r","android/app/build/outputs/apk/debug/app-debug.apk");h.adb("shell","am","start","-W","-n",h.ACTIVITY)
    d.consume_welcome();h.by_id("zylod-home")
    h.tap(d.revealid("home-delivery-address"));h.by_text("ডেলিভারি এলাকা পরিবর্তন");h.by_id("home-area-district");type_("home-area-district","Dhaka");h.tap(d.revealid("home-area-estimate"))
    h.by_id("freight-district");d.revealtext("Dhaka")
    ref=d.api("/api/shipping/quote?district=Dhaka&weightKg=0.03666&subtotal=31.2")
    assert [(r["rateId"],r["price"]) for r in ref["data"]]==[("qa-catalog-rate",21.25)]
    type_("freight-weight","0.03666");type_("freight-subtotal","31.20")
    h.tap(d.revealid("freight-quote"));d.revealtext("QA measured domestic freight");d.revealtext("৳২১.২৫");pic("011-01-to-083-02")
    type_("freight-weight","5");assert all(h.rid(n)!="freight-results" for n in h.tree())
    h.tap(d.revealid("freight-quote"));d.revealtext("চালু ভাড়া পাওয়া যায়নি");pic("083-03-no-match")
    # The freight editor rejects replacing it via a warm external link. Leave by its visible tab.
    h.tap(h.by_id("tab-categories"));h.by_id("native-category-directory")
    assert all(h.rid(n)!="freight-district" for n in h.tree())
    pic("020-category-tab-left-freight")
    h.tap(d.revealid("directory-subcategories-qa-discovery-category"));h.tap(d.revealid("directory-pick-qa-catalog-child"))
    h.by_id("native-browse-catalog");d.revealid("catalog-product-qa-catalog-child-product")
    exact=d.api("/api/products?categoryId=qa-catalog-child");assert [r["id"] for r in exact["data"]]==["qa-catalog-child-product"]
    d.revealtext("ন্যূনতম ০.২৫ কেজি");pic("020-02-to-023-subcategory")
    route("product-list",{"categoryId":"qa-discovery-category","search":"Bundle","limit":"1"});h.by_id("native-browse-catalog")
    d.revealid("catalog-product-qa-discovery-bundle");d.revealtext("৳৭৪.৫০ / বান্ডিল");d.revealtext("ন্যূনতম ২ বান্ডিল");pic("022-exact-pack-grid")
    h.tap(d.revealid("catalog-layout"));d.revealtext("তালিকা");pic("022-01-list")
    h.tap(d.revealid("catalog-filters"));type_("catalog-filter-min","200");type_("catalog-filter-max","10")
    h.tap(d.revealid("catalog-apply-filters"));d.revealid("catalog-filter-error");pic("025-rejected-range")
    h.adb("shell","input","keyevent",4);d.revealid("catalog-product-qa-discovery-bundle")
    # Warm links do not discard a potentially editable catalog form. Leave it through
    # the actual Home tab, open the category, then perform the scoped search in the UI.
    h.tap(d.revealid("tab-home"));h.by_id("zylod-home")
    route("category-products",{"categoryId":"qa-discovery-category"});h.by_id("native-browse-catalog");d.revealtext("এই ক্যাটাগরিতে খুঁজুন")
    type_("catalog-search","nonexistent-fixture");h.tap(d.revealtext("অনুসন্ধান করুন"))
    assert d.api("/api/products?categoryId=qa-discovery-category&search=nonexistent-fixture")["data"]==[]
    d.revealid("catalog-empty");pic("023-02-scoped-empty")
    (OUT/(V+"-verified.json")).write_text(json.dumps({"sha":os.environ["GITHUB_SHA"],"viewport":V,"physical":[W,H],"scopedCases":["011-01","083-02","083-03","020-02","023-01","022","022-01","025-invalid","023-02"]},indent=2))
if __name__=="__main__":
    OUT.mkdir(exist_ok=True)
    try:main()
    except Exception:
        try:pic("failure");h.tree();(OUT/(V+"-failure.xml")).write_bytes(h.adb("exec-out","cat","/sdcard/zylod-design-ui.xml"))
        except Exception:pass
        raise
