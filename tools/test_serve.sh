#!/bin/sh
# Test the web server mode of one MonoWordTest command, without any display:
#   env -u DISPLAY -u WAYLAND_DISPLAY sh tools/test_serve.sh dist/linux-unpacked/monowordtest
#   sh tools/test_serve.sh /usr/games/monowordtest            (Debian package, uses Node.js)
#   sh tools/test_serve.sh node desktop/serve.js               (straight from the source tree)
# Needs curl. Exits non-zero on the first failure.
set -eu
[ $# -ge 1 ] || { echo "usage: test_serve.sh COMMAND [ARGS...]" >&2; exit 2; }
unset DISPLAY WAYLAND_DISPLAY 2>/dev/null || true
T=$(mktemp -d)
PIDS=""
cleanup() { for p in $PIDS; do kill "$p" 2>/dev/null || true; done; rm -rf "$T"; }
trap cleanup EXIT
ok() { echo "ok   - $*"; }
bad() { echo "FAIL - $*" >&2; for f in "$T"/*.err; do [ -s "$f" ] && { echo "--- $f" >&2; cat "$f" >&2; }; done; exit 1; }

mkdir "$T/vocab"
printf 'cat - кот\ndog - собака\nbird - птица\n' > "$T/vocab/animals.txt"

start() {   # start NAME ARGS... : run the server in the background, wait until it prints its addresses
	name=$1; shift
	"$@" > "$T/$name.out" 2> "$T/$name.err" &
	pid=$!; PIDS="$PIDS $pid"
	i=0
	while ! grep -q '^  http://' "$T/$name.out" 2>/dev/null; do
		i=$((i + 1)); [ $i -gt 150 ] && bad "$name: server did not start in 30 s"
		kill -0 "$pid" 2>/dev/null || bad "$name: server exited early"
		sleep 0.2
	done
	eval "PID_$name=$pid"
}
code() { curl -s -o /dev/null -w '%{http_code}' "$@" || true; }

# --- usage errors (exit code 2) ---
case "$*" in
	*serve.js) ;;   # serve.js itself always serves
	*)
		set +e
		"$@" --port 8080 > /dev/null 2> "$T/usage.err"; rc=$?
		set -e
		[ $rc = 2 ] && grep -q 'only work together with --serve' "$T/usage.err" && ok "--port without --serve is refused (exit 2)" || bad "--port without --serve: exit $rc" ;;
esac
set +e
"$@" --serve -4 -6 > /dev/null 2> "$T/usage2.err"; rc=$?
set -e
[ $rc = 2 ] && ok "-4 together with -6 is refused" || bad "-4 -6: exit $rc"
"$@" --serve --help | grep -q -- '--prefer-ipv6' && ok "--serve --help lists the server options" || bad "--serve --help"

# --- default: all addresses, dictionary for every visitor ---
start main "$@" --serve --port 18471 --open "$T/vocab" --log "$T/main.log"
U=http://127.0.0.1:18471
curl -fsS "$U/" | grep -q 'mwt-server.js' && ok "GET / serves the game with the server script" || bad "GET /"
curl -fsS "$U/mwt-server.js" | grep -q 'MWT_CLI' && ok "settings script" || bad "mwt-server.js"
curl -fsS "$U/mwt-files.json" | grep -q 'animals.txt' && ok "dictionary list" || bad "mwt-files.json"
curl -fsS "$U/mwt-file/0" | grep -q 'собака' && ok "dictionary file" || bad "mwt-file/0"
curl -fsS "$U/dictionary.js" > /dev/null && curl -fsS "$U/sounds.js" > /dev/null && ok "app files" || bad "app files"
[ "$(code -X POST "$U/")" = 405 ] && ok "POST -> 405" || bad "POST"
[ "$(code "$U/../../etc/passwd")" = 404 ] && [ "$(code --path-as-is "$U/../../etc/passwd")" = 404 ] && ok "path traversal -> 404" || bad "traversal"
[ "$(code "$U/desktop/main.js")" = 404 ] && [ "$(code "$U/package.json")" = 404 ] && ok "only the game's files are served" || bad "internal files are reachable"
[ "$(code -I "$U/")" = 200 ] && ok "HEAD" || bad "HEAD"
[ "$(code -H 'Host: rebind.example.com' "$U/")" = 421 ] && ok "unknown Host name -> 421 (DNS rebinding)" || bad "Host check"
[ "$(code -H 'Host: localhost:18471' "$U/")" = 200 ] && [ "$(code -H "Host: $(hostname):18471" "$U/")" = 200 ] && ok "localhost and this computer's name are accepted" || bad "Host localhost/hostname"
ET=$(curl -fsSI "$U/ads.js" | tr -d '\r' | sed -n 's/^[Ee][Tt]ag: //p')
[ -n "$ET" ] && [ "$(code -H "If-None-Match: $ET" "$U/ads.js")" = 304 ] && ok "ETag -> 304" || bad "ETag"
if [ -n "$(ip -6 addr show lo 2>/dev/null | grep '::1')" ]; then
	[ "$(code -g "http://[::1]:18471/")" = 200 ] && ok "IPv6 ::1 also answers" || bad "IPv6 ::1"
fi

# --- the same port again: clear error, exit 1 ---
set +e
"$@" --serve --port 18471 > /dev/null 2> "$T/inuse.err"; rc=$?
set -e
[ $rc = 1 ] && grep -q 'already in use' "$T/inuse.err" && ok "busy port: clear error (exit 1)" || bad "busy port: exit $rc"

# --- reload with SIGHUP ---
printf 'sun - солнце\nmoon - луна\n' > "$T/vocab/sky.txt"
kill -HUP "$PID_main"; sleep 1
curl -fsS "$U/mwt-files.json" | grep -q 'sky.txt' && ok "SIGHUP reloads the dictionaries" || bad "SIGHUP reload"
grep -q 'GET /mwt-file/0 200' "$T/main.log" && ok "--log records requests" || bad "--log"

# --- graceful stop ---
kill -TERM "$PID_main"
i=0; while kill -0 "$PID_main" 2>/dev/null; do i=$((i + 1)); [ $i -gt 50 ] && bad "SIGTERM: still running after 10 s"; sleep 0.2; done
ok "SIGTERM stops the server"

# --- IPv4 only, IPv6 only, interface, random port ---
start v4 "$@" --serve -4 --port 18472
[ "$(code http://127.0.0.1:18472/)" = 200 ] && ok "-4: IPv4 answers" || bad "-4 IPv4"
[ "$(code -g "http://[::1]:18472/")" = 000 ] && ok "-4: IPv6 does not" || bad "-4: IPv6 answered"
if [ -n "$(ip -6 addr show lo 2>/dev/null | grep '::1')" ]; then
	start v6 "$@" --serve --ipv6-only --host ::1 --port 18473
	[ "$(code -g "http://[::1]:18473/")" = 200 ] && ok "-6 --host ::1" || bad "-6 --host ::1"
	[ "$(code http://127.0.0.1:18473/)" = 000 ] && ok "-6: IPv4 does not answer" || bad "-6: IPv4 answered"
	start p6 "$@" --serve --prefer-ipv6 --interface lo --port 18474
	head -n 2 "$T/p6.out" | tail -n 1 | grep -q 'http://\[' && ok "--prefer-ipv6 --interface lo: IPv6 address listed first" || bad "--prefer-ipv6 order"
fi
mkdir "$T/v2"; printf 'PNGDATA' > "$T/outside.png"; printf 'PNGDATA' > "$T/v2/inside.png"; ln -s "$T/outside.png" "$T/v2/link.png"
printf 'inside.png - inside\nlink.png - link\none - один\ntwo - два\n' > "$T/v2/list.txt"
start rnd "$@" --serve --host 127.0.0.1 --port 0 --allow-host game.example.org --open "$T/v2/list.txt"
RP=$(sed -n 's#^  http://127.0.0.1:\([0-9]*\)/$#\1#p' "$T/rnd.out" | head -n 1)
[ -n "$RP" ] && [ "$(code "http://127.0.0.1:$RP/")" = 200 ] && ok "--port 0 picks a free port ($RP)" || bad "--port 0"
[ "$(code -H 'Host: game.example.org' "http://127.0.0.1:$RP/")" = 200 ] && [ "$(code -H 'Host: other.example.org' "http://127.0.0.1:$RP/")" = 421 ] && ok "--allow-host" || bad "--allow-host"
L=$(curl -fsS "http://127.0.0.1:$RP/mwt-files.json")
echo "$L" | grep -q 'inside.png' && ! echo "$L" | grep -q 'link.png' && ok "a picture symlinked out of the dictionary folder is not served" || bad "symlinked picture: $L"
set +e
"$@" --serve --interface no-such-if0 > /dev/null 2> "$T/noif.err"; rc=$?
set -e
[ $rc = 2 ] && grep -q 'available:' "$T/noif.err" && ok "unknown interface: lists the available ones" || bad "unknown interface: exit $rc"
echo "all web server tests passed"
