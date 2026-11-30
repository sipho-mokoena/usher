import Gio from "gi://Gio";
import GLib from "gi://GLib";
import type { App } from "../core/model.ts";

const GROUP = "Desktop Entry";

function userEntry(app: App): string {
  return GLib.build_filenamev([GLib.get_user_config_dir(), "autostart", app.id]);
}

/** The system-wide autostart entry for this app, if the distro or a package ships one. */
function systemEntry(app: App): string | null {
  for (const dir of GLib.get_system_config_dirs()) {
    const path = GLib.build_filenamev([dir, "autostart", app.id]);
    if (GLib.file_test(path, GLib.FileTest.EXISTS)) return path;
  }
  return null;
}

function load(path: string): GLib.KeyFile | null {
  const keys = new GLib.KeyFile();
  try {
    keys.load_from_file(
      path,
      GLib.KeyFileFlags.KEEP_COMMENTS | GLib.KeyFileFlags.KEEP_TRANSLATIONS,
    );
    return keys;
  } catch {
    return null;
  }
}

function flag(keys: GLib.KeyFile, key: string, fallback: boolean): boolean {
  try {
    return keys.get_boolean(GROUP, key);
  } catch {
    return fallback;
  }
}

/** Whether the session opens this app at login. The user's entry overrides a system-wide one. */
export function isAutostart(app: App): boolean {
  const path = [userEntry(app), systemEntry(app)].find(
    (candidate) => candidate !== null && GLib.file_test(candidate, GLib.FileTest.EXISTS),
  );
  const keys = path ? load(path) : null;
  if (keys === null) return false;
  return !flag(keys, "Hidden", false) && flag(keys, "X-GNOME-Autostart-enabled", true);
}

/** Make the session open this app at login, or stop it from doing so. */
export function setAutostart(app: App, enabled: boolean): void {
  const target = userEntry(app);
  if (!enabled && systemEntry(app) === null) {
    // Nothing system-wide to override, so no entry at all means "off".
    const file = Gio.File.new_for_path(target);
    if (file.query_exists(null)) file.delete(null);
    return;
  }
  const keys = load(app.desktopFile);
  if (keys === null) throw new Error(`Could not read ${app.desktopFile}`);
  keys.set_boolean(GROUP, "Hidden", !enabled);
  keys.set_boolean(GROUP, "X-GNOME-Autostart-enabled", enabled);
  GLib.mkdir_with_parents(GLib.path_get_dirname(target), 0o755);
  keys.save_to_file(target);
}
