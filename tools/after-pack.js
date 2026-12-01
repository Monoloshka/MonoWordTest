// electron-builder afterPack hook (Linux only).
// Chromium decides about its sandbox at process start. Turning it off later from main.js (appendSwitch) leaves it half
// enabled: child processes then fail with "Creating shared memory ... failed: No such process", the window stays blank,
// and running as root aborts at once. So the real binary is renamed to "monowordtest.bin" and "monowordtest" becomes a tiny
// launcher that decides before Chromium starts: the sandbox stays ON when it can work (chrome-sandbox installed setuid root
// by the deb/rpm/pacman package, or unprivileged user namespaces available, e.g. AppImage/tar.gz on most systems), and
// --no-sandbox is passed only where it cannot (root, Snap, systems that block user namespaces, MWT_NO_SANDBOX=1).
// MWT_SANDBOX tells desktop/main.js what was chosen.
const fs = require('fs');
const path = require('path');

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'linux') return;
  const name = context.packager.executableName;            // "monowordtest"
  const bin = path.join(context.appOutDir, name);
  const real = bin + '.bin';
  if (!fs.existsSync(bin) || fs.existsSync(real)) return;
  fs.renameSync(bin, real);
  // "--serve" (web server) runs the bundled Electron as plain Node.js: no X11/Wayland session is needed at all.
  const app = fs.existsSync(path.join(context.appOutDir, 'resources', 'app.asar')) ? 'resources/app.asar' : 'resources/app';
  fs.writeFileSync(bin,
    '#!/bin/sh\n' +
    'HERE="$(dirname "$(readlink -f "$0")")"\n' +
    'for a in "$@"; do\n' +
    '  [ "$a" = "--" ] && break\n' +
    '  if [ "$a" = "--serve" ]; then ELECTRON_RUN_AS_NODE=1 exec "$HERE/' + name + '.bin" "$HERE/' + app + '/desktop/serve.js" "$@"; fi\n' +
    'done\n' +
    '# Chromium prints harmless warnings (VA-API, histograms ...); only fatal messages are shown. MWT_VERBOSE=1 shows everything.\n' +
    'if [ -n "$MWT_VERBOSE" ]; then set -- "$@"; else set -- --log-level=3 "$@"; fi\n' +
    '# Keep Chromium\'s sandbox whenever it can start; otherwise the window would stay blank.\n' +
    'MWT_SANDBOX=0\n' +
    'if [ -z "$MWT_NO_SANDBOX" ] && [ -z "$SNAP" ] && [ "$(id -u)" != 0 ]; then\n' +
    '  SB="$HERE/chrome-sandbox"\n' +
    '  if [ -u "$SB" ] && [ "$(stat -c %u "$SB" 2>/dev/null)" = 0 ]; then MWT_SANDBOX=1\n' +
    '  elif command -v unshare >/dev/null 2>&1 && unshare -Upnr -f true >/dev/null 2>&1; then MWT_SANDBOX=1\n' +
    '  fi\n' +
    'fi\n' +
    'export MWT_SANDBOX\n' +
    'if [ "$MWT_SANDBOX" = 1 ]; then exec "$HERE/' + name + '.bin" "$@"; fi\n' +
    'exec "$HERE/' + name + '.bin" --no-sandbox "$@"\n', { mode: 0o755 });
  fs.chmodSync(bin, 0o755);
};
