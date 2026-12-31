#!/usr/bin/env bash
# Two independent synthetic owners; preserve diagnostics from both journeys.
set -u
failure=0
python3 scripts/qa/native-rights-intake-device.py || failure=1
python3 scripts/qa/native-display-privacy-device.py || failure=1
exit "$failure"
