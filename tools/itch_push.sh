#!/bin/sh
# Upload one release to itch.io with butler (https://itch.io/docs/butler/).
#
#   sh tools/itch_push.sh <itch-user>/<game> <dir-with-release-files>
#   e.g.  sh tools/itch_push.sh monoloshka/monowordtest ~/Downloads/MonoWordTest-0.0.1
#
# Run "butler login" once before. The channel names contain the platform words itch.io understands
# (html5, windows, linux, osx), so every upload is tagged with its platform automatically.
# Files that are missing in <dir> are skipped.
set -eu
TARGET=${1:?usage: itch_push.sh <user>/<game> <dir>}
DIR=${2:?usage: itch_push.sh <user>/<game> <dir>}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
VER=$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$ROOT/package.json" | head -n 1)
command -v butler >/dev/null || { echo "butler is not installed: https://itch.io/docs/butler/installing.html" >&2; exit 1; }

push() {          # push <file> <channel>
	if [ -f "$1" ]; then butler push "$1" "$TARGET:$2" --userversion "$VER"; else echo "skipped $2: $1 not found"; fi
}
push "$DIR/MonoWordTest-$VER-itch-html5.zip"                  html5
push "$DIR/MonoWordTest-$VER-win10-11-x64-portable.exe"        windows-x64
push "$DIR/MonoWordTest-$VER-win7-8-8.1-ia32-portable.exe"      windows-7-8-ia32
push "$DIR/MonoWordTest-$VER-linux-x86_64.AppImage"            linux-x64-appimage
push "$DIR/MonoWordTest-$VER-linux-x64.tar.gz"                 linux-x64
push "$DIR/MonoWordTest-$VER-linux-arm64.tar.gz"               linux-arm64
push "$DIR/MonoWordTest-$VER-mac-x64.zip"                      osx-x64
push "$DIR/MonoWordTest-$VER-mac-arm64.zip"                    osx-arm64
