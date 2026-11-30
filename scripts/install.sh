#!/bin/sh
# Install the built app for the current user, or remove it again with --uninstall.
# PREFIX chooses where (default: ~/.local).
set -eu

id=io.github.sipho_mokoena.Usher
prefix=${PREFIX:-$HOME/.local}
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)

app=$prefix/share/usher/usher.js
launcher=$prefix/bin/usher
desktop=$prefix/share/applications/$id.desktop
icon=$prefix/share/icons/hicolor/scalable/apps/$id.svg

refresh() {
  # Icon themes are rescanned only when the theme directory itself changes, so a running session
  # would otherwise keep showing a placeholder icon.
  if [ -d "$prefix/share/icons/hicolor" ]; then
    touch "$prefix/share/icons/hicolor"
  fi
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database -q "$prefix/share/applications" || true
  fi
}

if [ "${1:-}" = "--uninstall" ]; then
  rm -f "$app" "$launcher" "$desktop" "$icon"
  rmdir "$prefix/share/usher" 2>/dev/null || true
  refresh
  echo "Removed Usher from $prefix"
  exit 0
fi

if [ ! -f "$root/dist/usher.js" ]; then
  echo "dist/usher.js is missing: build first with 'vp run build'" >&2
  exit 1
fi

install -D -m 644 "$root/dist/usher.js" "$app"
install -D -m 644 "$root/data/$id.svg" "$icon"

mkdir -p "$(dirname "$launcher")" "$(dirname "$desktop")"
printf '#!/bin/sh\nexec gjs -m "%s" "$@"\n' "$app" >"$launcher"
chmod 755 "$launcher"

# The session may not have $prefix/bin on its PATH, so the launcher is named in full.
sed "s|^Exec=.*|Exec=$launcher|" "$root/data/$id.desktop" >"$desktop"

refresh
echo "Installed Usher to $prefix"
