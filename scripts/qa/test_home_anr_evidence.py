"""Synthetic redaction and exact process/time attribution tests."""
import json
import unittest
from datetime import datetime, timezone
from home_anr_evidence import latest_app_event, matching_main_stack, capture_app_anr, PACKAGE

NOW = int(datetime(2026, 12, 30, 8, 34, 22, tzinfo=timezone.utc).timestamp())

def event(package=PACKAGE, pid=731, delta=-3, reason="Input dispatching timed out, intent with private-contact"):
    return f"{NOW+delta}.000  1001  1001 I am_anr : [0,{pid},{package},123,{reason}]"

def trace(package=PACKAGE, pid=731, stamp="2026-12-30 08:34:20"):
    return f"""2026-12-30 08:34:21 data_app_anr (text, 123 bytes)
Process: {package}
Subject: private-route access_token=bad
----- pid {pid} at {stamp} ----- 
Cmd line: {package}
"main" prio=5 tid=1 Native
  | group="main" sCount=1
  native: #00 pc 000000123 /private/runtime/libart.so (hidden_symbol+50)
  at androidx.compose.ui.platform.AndroidComposeView.onMeasure(AndroidComposeView.android.kt:77)
  at com.zylod.wholesale.NativeMainActivity.$r8$lambda$ABC(NativeMainActivity.kt:45)
  at kotlin.coroutines.jvm.internal.BaseContinuationImpl.resumeWith(ContinuationImpl.kt:33)
  at java.lang.Object.wait(Native method)
  at unrelated.private-contact.Secret.access_token(Secret.kt:42)
  - waiting on <0x7fffff> (a private-contact.address)
"worker #1" daemon prio=5 tid=4 Waiting
  at com.zylod.wholesale.worker.DoNotExport(Worker.kt:8)
----- end {pid} -----
"""

class AnrEvidence(unittest.TestCase):
    def test_events_exact_pid_recent_time_and_classification(self):
        log="\n".join([event(package="another.app"),event(pid=8),event(delta=-999),event(reason="Executing service private-path")])
        self.assertEqual(latest_app_event(log,NOW,{731}),
                         {"epoch":float(NOW-3),"pid":731,"reason":"service_timeout"})
        self.assertIsNone(latest_app_event(event(package=PACKAGE+":secondary"),NOW,{731}))
        self.assertIsNone(latest_app_event(event(delta=50),NOW,{731}))
        self.assertIsNone(latest_app_event(event(pid=8),NOW,{731}))
        self.assertIsNone(latest_app_event(event(),0,{731}))
        self.assertEqual(latest_app_event(event(),NOW,set())["reason"],"input_dispatch_timeout")
    def test_main_trace_filters_unrelated_apps_workers_and_private_data(self):
        actual=latest_app_event(event(),NOW,{731})
        raw=trace()+trace(package="another.app")+trace(pid=8)+trace(stamp="2026-12-29 08:34:20")
        found=matching_main_stack(raw,actual)
        self.assertEqual(found["mainState"],"Native")
        self.assertEqual(found["nativeModules"],["libart.so"])
        self.assertEqual([v["line"] for v in found["javaFrames"]],[77,45,33,None])
        encoded=json.dumps(found)
        for secret in ("private-contact","private-route","access_token","hidden_symbol","/private/","DoNotExport","7fffff","another.app"):
            self.assertNotIn(secret,encoded)
    def test_no_false_trace_when_owner_pid_or_event_uncertain(self):
        actual=latest_app_event(event(),NOW,{731})
        self.assertIsNone(matching_main_stack(trace().replace("Cmd line: "+PACKAGE,"Cmd line: another.app"),actual))
        self.assertIsNone(matching_main_stack(trace(pid=8),actual))
        self.assertIsNone(matching_main_stack(trace(stamp="2026-12-29 08:34:20"),actual))
        self.assertIsNone(matching_main_stack(trace().replace("Process: "+PACKAGE,"Process: another.app"),actual))
        self.assertIsNone(matching_main_stack(trace(),None))
    def test_permission_denied_or_missing_evidence_not_a_trace(self):
        def adb(*args,timeout):
            if args[:3]==("shell","date","-u"):return str(NOW).encode()
            if args[:2]==("shell","pidof"):return b"731"
            if args[:1]==("logcat",):return event().encode()
            return b"Permission Denial: private-device-data"
        evidence=capture_app_anr(adb)
        self.assertEqual(evidence["event"]["reason"],"input_dispatch_timeout")
        self.assertIsNone(evidence["mainStack"])
        self.assertNotIn("private",json.dumps(evidence))
    def test_capture_present_and_only_bounded_command_output(self):
        calls=[]
        def adb(*args,timeout):
            calls.append((args,timeout))
            if args[:3]==("shell","date","-u"):return str(NOW).encode()
            if args[:2]==("shell","pidof"):return b"731"
            if args[:1]==("logcat",):return event().encode()
            if args==("shell","dumpsys","dropbox","--print","data_app_anr"):
                return trace().encode()
            raise AssertionError(args)
        evidence=capture_app_anr(adb)
        self.assertEqual(len(calls),4)
        self.assertEqual(evidence["mainStack"]["javaFrames"][0]["method"],"androidx.compose.ui.platform.AndroidComposeView.onMeasure")
        self.assertNotIn("private",json.dumps(evidence))

if __name__ == "__main__":
    unittest.main()
