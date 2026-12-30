"""Bounded synthetic-emulator ANR facts. Raw log/trace text is never written.

The app may ANR without emitting AndroidRuntime:E. Read the exact app's
recent am_anr event and, if present, matching data_app_anr main thread. Do
not interpret a missing/late trace as a pass or attribute unrelated apps.
"""
import re

PACKAGE = "com.zylod.wholesale.debug"
PACKAGE_RE = re.escape(PACKAGE)
EVENT = re.compile(r"^(\d+(?:\.\d+)?)\s+\d+\s+\d+\s+I\s+am_anr\s*:\s*\[\d+,(\d+)," + PACKAGE_RE + r",\d+,(.*)\]\s*$")
ENTRY = re.compile(r"(?m)^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?\s+data_app_anr\s+\(")
TRACE = re.compile(r"(?m)^----- pid (\d+) at (\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})(?:\.\d+)?(?:[^\n]*) -----\s*$")
THREAD = re.compile(r'^"main"(?:\s+daemon)?\s+prio=\d+\s+tid=(\d+)\s+([A-Za-z]+)(?:\s|$)')
THREAD_NAME = re.compile(r'^"[^"]+"\s+(?:daemon\s+)?prio=')
JAVA = re.compile(r"^\s+at ([A-Za-z_$][A-Za-z0-9_$.\-]*\.(?:[A-Za-z_$][A-Za-z0-9_$.\-]*|<init>|<clinit>))\((?:(?:[A-Za-z_$][A-Za-z0-9_$.\-]*):([0-9]+)|Native method|Unknown Source|Compiled Code)\)\s*$", re.I)
# Main thread native wait/renderer frames are useful, but never persist
# absolute library paths, addresses, command lines or arbitrary symbols.
NATIVE = re.compile(r"^\s+native:\s+#\d+\s+pc\s+[0-9a-fA-F]+\s+\S*/([A-Za-z0-9_.+\-]+\.so)(?:\s|$)")
FRAME_ROOTS = ("com.zylod.", "android.", "androidx.", "com.android.", "java.", "javax.", "jdk.", "dalvik.", "kotlin.", "kotlinx.", "com.google.", "okhttp3.", "okio.", "retrofit2.", "coil.", "org.chromium.", "libcore.")
REASONS = (
    ("input dispatching timed out", "input_dispatch_timeout"),
    ("executing service", "service_timeout"),
    ("broadcast of intent", "broadcast_timeout"),
    ("contentprovider", "provider_timeout"),
)
STATES = {"Runnable", "Native", "Blocked", "Waiting", "TimedWaiting", "Sleeping",
          "Suspended", "Monitor", "WaitingForGcToComplete", "WaitingPerformingGc",
          "WaitingForCheckPointsToRun", "WaitingForLockInflation"}


def classify_reason(reason):
    q = reason.lower()
    return next((name for fragment, name in REASONS if fragment in q), "other")


def latest_app_event(raw, now_epoch, current_pids):
    """Only a recent exact-package event, ideally for a current app PID."""
    if not isinstance(now_epoch, int) or now_epoch < 1:
        return None
    out = []
    for line in raw.splitlines():
        match = EVENT.fullmatch(line)
        if not match:
            continue
        when, pid, reason = match.groups()
        when, pid = float(when), int(pid)
        if now_epoch - 180 <= when <= now_epoch + 5 and (not current_pids or pid in current_pids):
            out.append({"epoch": when, "pid": pid, "reason": classify_reason(reason)})
    return max(out, key=lambda e: e["epoch"], default=None)


def matching_main_stack(raw, event):
    """Require exact owning trace PID and Cmd line; only allowlisted main frames.

    Android stores ANRs asynchronously or omits them. Do not reuse an older
    trace as fresh evidence: require a matched trace timestamp near the event.
    The caller obtains UTC device time; emulator trace timestamps are UTC.
    """
    if event is None:
        return None
    from datetime import datetime, timezone
    entries = ENTRY.split(raw)
    for entry in reversed(entries):
        if not re.search(r"(?m)^Process: " + PACKAGE_RE + r"\s*$", entry):
            continue
        traces = list(TRACE.finditer(entry))
        for i, trace in enumerate(traces):
            pid, stamp = trace.groups()
            if int(pid) != event["pid"]:
                continue
            try:
                at = datetime.strptime(stamp, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc).timestamp()
            except ValueError:
                continue
            if abs(at - event["epoch"]) > 90:
                continue
            body = entry[trace.end():traces[i+1].start() if i+1 < len(traces) else len(entry)]
            if not re.search(r"(?m)^Cmd line: " + PACKAGE_RE + r"\s*$", body):
                continue
            main = None
            java, native = [], []
            for line in body.splitlines():
                if main is None:
                    thread = THREAD.match(line)
                    if thread:
                        _, state = thread.groups()
                        main = state if state in STATES else "unknown"
                    continue
                if THREAD_NAME.match(line) or line.startswith("----- end "):
                    break
                frame = JAVA.fullmatch(line)
                if frame and frame.group(1).startswith(FRAME_ROOTS) and len(java) < 60:
                    java.append({"method": frame.group(1), "line": int(frame.group(2)) if frame.group(2) else None})
                module = NATIVE.match(line)
                if module and len(native) < 32:
                    native.append(module.group(1))
            if main is not None:
                return {"traceEpoch": int(at), "mainState": main, "javaFrames": java, "nativeModules": native}
    return None


def capture_app_anr(adb):
    """Called immediately when the app's dialog is detected; no recovery."""
    # No logging of diagnostic commands' raw output; store only parsed facts.
    def read(*args, timeout=12):
        try:
            return adb(*args, timeout=timeout).decode(errors="replace")
        except Exception:
            return ""
    utc = read("shell", "date", "-u", "+%s").strip()
    pids = {int(x) for x in read("shell", "pidof", PACKAGE).split() if re.fullmatch(r"[1-9][0-9]{0,8}", x)}
    now = int(utc) if re.fullmatch(r"[1-9][0-9]{0,11}", utc) else 0
    raw_event = read("logcat", "-d", "-b", "events", "-v", "epoch", "-s", "am_anr:I", "*:S")
    event = latest_app_event(raw_event, now, pids)
    evidence = {"schema": 1, "package": PACKAGE, "observedDeviceEpoch": now or None,
                "currentPids": sorted(pids), "event": event, "mainStack": None}
    if event:
        # Android writes the data_app_anr entry after collecting its traces.
        # A second bounded check covers asynchronous publication without
        # dismissing the dialog or rerunning a test action.
        import time
        for i in range(2):
            if i:
                time.sleep(2)
            raw_trace = read("shell", "dumpsys", "dropbox", "--print", "data_app_anr", timeout=18)
            stack = matching_main_stack(raw_trace, event)
            if stack is not None:
                evidence["mainStack"] = stack
                break
    return evidence
