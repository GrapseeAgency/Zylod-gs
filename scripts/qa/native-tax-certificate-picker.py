"""Exercise a real Android ACTION_OPEN_DOCUMENT with a generated, non-identifying PNG."""
import importlib.util, json, os, pathlib, sqlite3, struct, subprocess, tempfile, time, zlib

def exercise(d,h,shot):
    assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1" and os.environ.get("DATABASE_URL")=="file:../db/native-tax-reference.db"
    assert h.adb("shell","getprop","ro.kernel.qemu").strip()==b"1"
    db=pathlib.Path("db/native-tax-reference.db").resolve(strict=True)
    def evidence():
        with sqlite3.connect("file:"+str(db)+"?mode=ro",uri=True) as c:
            return [c.execute(f"select count(*) from {t}").fetchone()[0] for t in ("taxCertificateFilings","sellerVerificationDocuments","sellerSupportTickets")]
    def entering():
        h.adb("shell","am","force-stop",h.PKG);h.adb("shell","am","start","-W","-n",h.ACTIVITY);h.by_id("zylod-home");d.route("tax-compliance-guide");h.by_id("tax-doc-list");h.tap(d.revealid("tax-upload-scope"))
    def primary():h.tap(h.by_id("auth-primary-action"))
    def chunk(k,data):return struct.pack(">I",len(data))+k+data+struct.pack(">I",zlib.crc32(k+data)&0xffffffff)
    alias="zylod-synthetic-tin.png"
    b=b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">2I5B",9,11,8,2,0,0,0))+chunk(b"IDAT",zlib.compress((b"\0"+b"\x19\x53\x71"*9)*11))+chunk(b"IEND",b"")
    with tempfile.TemporaryDirectory() as tmp:
        f=pathlib.Path(tmp)/alias;f.write_bytes(b)
        h.adb("shell","mkdir","-p","/sdcard/Download");h.adb("push",str(f),"/sdcard/Download/"+alias)
    h.adb("shell","am","broadcast","-a","android.intent.action.MEDIA_SCANNER_SCAN_FILE","-d","file:///sdcard/Download/"+alias)
    def external_nodes():
        return [n for n in h.tree() if n.get("package","") in ("com.google.android.documentsui","com.android.documentsui")]
    def pick():
        end=time.monotonic()+55;opened_menu=False;selected_download=False
        while time.monotonic()<end:
            ns=external_nodes()
            if not ns: time.sleep(.3);continue
            for n in ns:
                # DocumentsUI list rows expose a name as text, while grid tiles expose
                # "filename, byte size, modified time" as the selectable content description.
                # Never tap the separate preview eye or a same-prefix sibling document.
                title=n.get("text","").strip();description=n.get("content-desc","").strip()
                if title in (alias,alias[:-4]) or description==alias or description.split(",",1)[0]==alias:
                    h.tap(n);return
            if not opened_menu:
                n=next((x for x in ns if x.get("content-desc","").casefold() in ("show roots","show navigation drawer","open navigation drawer","navigate up")),None)
                if n is not None:h.tap(n);opened_menu=True;continue
            if opened_menu and not selected_download:
                n=next((x for x in ns if x.get("text","").casefold()=="downloads"),None)
                if n is not None:h.tap(n);selected_download=True;continue
            time.sleep(.35)
        raise AssertionError("Generated PNG not accessible in the real Android document picker")
    entering();h.by_id("tax-cert-select");assert evidence()==[0,1,0];primary()
    end=time.monotonic()+20
    while time.monotonic()<end and not external_nodes():time.sleep(.3)
    assert external_nodes(),"Expected system DocumentsUI";h.adb("shell","input","keyevent","KEYCODE_BACK");d.revealtext("ফাইল বাছা বন্ধ হয়েছে");assert evidence()==[0,1,0]
    primary();pick();d.revealtext("image/png");primary();h.by_id("tax-cert-review");d.revealid("tax-cert-consent");shot("100-01-private-image-review");assert evidence()==[0,1,0]
    h.tap(d.revealid("tax-cert-consent"));primary();h.by_id("tax-cert-original");shot("100-01-private-filing-original");assert evidence()==[1,2,0]
    entering();h.by_id("tax-cert-original");shot("100-01-restart-no-file");assert evidence()==[1,2,0]
    return dict(sha=os.environ["GITHUB_SHA"],viewport=[d.W,d.H],source="Android DocumentsUI synthetic PNG",originals=1,documentRows=2,tickets=0,issuerVerified=False)
