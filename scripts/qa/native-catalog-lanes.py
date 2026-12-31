#!/usr/bin/env python3
"""Run independent checks so a known catalog-sheet failure never hides Home results."""
import os,pathlib,subprocess,sys
if os.environ.get("ZYLOD_QA_DISPOSABLE_DB")!="1" or subprocess.check_output(["adb","shell","getprop","ro.kernel.qemu"]).strip()!=b"1":raise SystemExit("Disposable emulator required")
root=pathlib.Path(__file__).parent;failed=[]
if os.environ["ZYLOD_QA_VIEWPORT"]=="compact":
    if subprocess.run([sys.executable,str(root/"native-home-commercial-device.py")]).returncode:failed.append("011 Home")
    # Only the synthetic application's local data; DB remains read-only to this lane.
    if subprocess.run(["adb","shell","pm","clear","com.zylod.wholesale.debug"],capture_output=True).returncode:raise SystemExit("Could not reset disposable app")
if subprocess.run([sys.executable,str(root/"native-catalog-device.py")]).returncode:failed.append("catalog")
if failed:raise SystemExit("Failed device checks: "+", ".join(failed))
