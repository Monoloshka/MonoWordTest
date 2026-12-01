#!/bin/sh
# Build signed Ubuntu source packages of debian/ for a Launchpad PPA, one per Ubuntu release.
#
#   sh tools/make_ppa.sh                    # jammy noble resolute (22.04, 24.04, 26.04)
#   sh tools/make_ppa.sh noble              # only 24.04 (also Linux Mint 22)
#   NOSIGN=1 sh tools/make_ppa.sh noble     # unsigned, to test the build
#
# Needs: dpkg-dev, debhelper, python3-pil, and a GPG key registered in your Launchpad account.
# Launchpad builds the binary packages itself; it only accepts signed *source* uploads (dpkg-buildpackage -S).
# Afterwards upload each one, e.g.:  dput ppa:<launchpad-user>/monowordtest ../ppa-build/monowordtest_*~noble1_source.changes
set -eu
ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
SERIES=${*:-jammy noble resolute}
VER=$(dpkg-parsechangelog -S Version)            # e.g. 0.0.1-1
UP=${VER%-*}                                       # upstream version, e.g. 0.0.1
OUT="$ROOT/../ppa-build"
mkdir -p "$OUT"

# One orig tarball for every release (Launchpad refuses a second, different file with the same name).
ORIG="$OUT/monowordtest_$UP.orig.tar.gz"
[ -f "$ORIG" ] || git archive --prefix="monowordtest-$UP/" -o "$ORIG" HEAD -- . ':!debian'

# the new changelog entry is signed off by the maintainer from debian/control
MAINT=$(sed -n 's/^Maintainer: //p' debian/control)

SIGN=""
[ "${NOSIGN:-}" = 1 ] && SIGN="-us -uc"
first=1
for s in $SERIES; do
	dir="$OUT/$s/monowordtest-$UP"
	rm -rf "$OUT/$s"; mkdir -p "$dir"
	tar xzf "$ORIG" -C "$OUT/$s"
	cp -a debian "$dir/"
	cp "$ORIG" "$OUT/$s/"
	( cd "$dir"
	  { printf 'monowordtest (%s) %s; urgency=medium\n\n  * Build for Ubuntu %s (PPA).\n\n -- %s  %s\n\n' \
	      "$VER~ppa1~${s}1" "$s" "$s" "$MAINT" "$(date -R)"; cat debian/changelog; } > debian/changelog.new
	  mv debian/changelog.new debian/changelog
	  # -sa: include the orig tarball with the first upload only
	  if [ $first = 1 ]; then dpkg-buildpackage -S -sa -d $SIGN; else dpkg-buildpackage -S -sd -d $SIGN; fi )
	mv "$OUT/$s"/monowordtest_* "$OUT/" 2>/dev/null || true
	first=0
done
echo
echo "Source packages are in $OUT:"
ls "$OUT"/*_source.changes
echo "Upload with:  dput ppa:<launchpad-user>/monowordtest <file>_source.changes   (one per release)"
