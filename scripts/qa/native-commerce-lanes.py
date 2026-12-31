#!/usr/bin/env python3
"""Run independent synthetic buyer/viewport journeys even if another page fails."""
import os,pathlib,subprocess,sys
assert os.environ.get("ZYLOD_QA_DISPOSABLE_DB")=="1"
assert subprocess.check_output(["adb","shell","getprop","ro.kernel.qemu"]).strip()==b"1"
directory=pathlib.Path(__file__).resolve().parent
failed=[]
for name in ("native-digital-method-device.py","native-card-reference-device.py","native-direct-order-device.py","native-shipping-device.py","native-address-editor-device.py","native-payment-method-device.py"):
    out=subprocess.run(["adb","shell","pm","clear","com.zylod.wholesale.debug"],capture_output=True)
    if out.returncode or b"Success" not in out.stdout:raise SystemExit("Could not isolate the synthetic app account")
    if subprocess.run([sys.executable,str(directory/name)]).returncode:failed.append(name)
if failed:raise SystemExit("Failed real-app acceptance lanes: "+", ".join(failed))
