#!/bin/sh
# Start the packaged Linux app in a virtual X server and check that the window gets painted.
#   sh tools/test_window.sh dist/linux-unpacked/monowordtest [sandbox|nosandbox|any]
# The second argument says whether the launcher must have kept Chromium's sandbox on.
# Needs xvfb-run (package xvfb). Exits non-zero on failure.
set -eu
APP=${1:?usage: test_window.sh APP [sandbox|nosandbox|any]}
WANT=${2:-any}
T=$(mktemp -d)
PID=""
BIN=$(dirname "$(readlink -f "$APP")")/monowordtest.bin
gone() { i=0; while pgrep -f "$BIN" >/dev/null; do i=$((i + 1)); [ $i -gt 40 ] && pkill -9 -f "$BIN"; [ $i -gt 60 ] && return 1; sleep 0.25; done; }
cleanup() { [ -n "$PID" ] && kill "$PID" 2>/dev/null; pkill -f "$BIN" 2>/dev/null || true; gone || true; rm -rf "$T"; }
trap cleanup EXIT
# an app left over from an earlier run would be mistaken for this one
pkill -f "$BIN" 2>/dev/null || true; gone || { echo "FAIL - an earlier instance does not stop"; exit 1; }
xvfb-run -a "$APP" --log "$T/app.log" > "$T/out.txt" 2>&1 &
PID=$!
i=0
while ! grep -q 'first paint' "$T/app.log" 2>/dev/null; do
	i=$((i + 1))
	if [ $i -gt 120 ] || ! kill -0 "$PID" 2>/dev/null; then
		echo "FAIL - the window was not painted"; cat "$T/app.log" "$T/out.txt" 2>/dev/null; exit 1
	fi
	sleep 0.5
done
MAIN=$(pgrep -f -o "$BIN" || true)
[ -n "$MAIN" ] || { echo "FAIL - main process not found"; exit 1; }
if tr '\0' '\n' < "/proc/$MAIN/cmdline" | grep -qx -- '--no-sandbox'; then GOT=nosandbox; else GOT=sandbox; fi
echo "ok   - window painted ($(grep -o 'first paint after [0-9]* ms' "$T/app.log" | head -n 1)), Chromium sandbox: $GOT"
if [ "$WANT" != any ] && [ "$WANT" != "$GOT" ]; then echo "FAIL - expected $WANT"; exit 1; fi
if grep -qi 'renderer process gone\|FATAL' "$T/app.log" "$T/out.txt"; then echo "FAIL - crash messages:"; cat "$T/app.log" "$T/out.txt"; exit 1; fi
