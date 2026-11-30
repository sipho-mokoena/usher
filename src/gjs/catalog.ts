import Gio from "gi://Gio";
import GLib from "gi://GLib";
import { classify, sortByName, type App } from "../core/model.ts";
import {
  DPKG_STATUS_FORMAT,
  FLATPAK_LIST_ARGV,
  flatpakKey,
  parseDpkgSearch,
  parseDpkgStatus,
  parseFlatpakList,
  type Removal,
} from "../core/packages.ts";
import { run } from "./exec.ts";

/**
 * The desktop-file half of an app info. `Gio.AppInfo.get_all()` returns these on Linux, but the
 * class moved from Gio to GioUnix between GLib releases, so only the methods used are typed here.
 */
type DesktopAppInfo = Gio.AppInfo & {
  get_filename(): string | null;
  get_string(key: string): string | null;
  has_key(key: string): boolean;
};

const infos = new Map<string, Gio.AppInfo>();

function readEntries(): App[] {
  const home = GLib.get_home_dir();
  const apps: App[] = [];
  infos.clear();
  for (const info of Gio.AppInfo.get_all() as DesktopAppInfo[]) {
    const id = info.get_id();
    const path = info.get_filename?.();
    if (!id || !path || !info.should_show()) continue;
    infos.set(id, info);
    apps.push(
      classify(
        {
          id,
          path,
          name: info.get_display_name(),
          description: info.get_description() ?? "",
          exec: info.get_commandline() ?? "",
          icon: info.get_icon()?.to_string() ?? null,
          flatpakId: info.get_string("X-Flatpak"),
          snapName: info.get_string("X-SnapInstanceName"),
          appImage: info.has_key("X-AppImage-Version"),
        },
        home,
      ),
    );
  }
  return apps;
}

/** A missing or failing package tool just means less detail, never a failed load. */
async function tryRun(argv: string[], allowFailure = false): Promise<string> {
  if (GLib.find_program_in_path(argv[0]!) === null) return "";
  try {
    return await run(argv, { allowFailure });
  } catch (e) {
    console.warn(`${argv[0]}: ${e instanceof Error ? e.message : String(e)}`);
    return "";
  }
}

async function addFlatpakDetails(apps: App[]): Promise<void> {
  const flatpaks = apps.filter((app) => app.source === "flatpak");
  if (flatpaks.length === 0) return;
  const installed = parseFlatpakList(await tryRun(FLATPAK_LIST_ARGV));
  for (const app of flatpaks) {
    const info = installed.get(flatpakKey(app.installation ?? "system", app.packageName ?? ""));
    if (info) Object.assign(app, info);
  }
}

async function addDpkgDetails(apps: App[]): Promise<void> {
  const system = apps.filter((app) => app.source === "system");
  if (system.length === 0) return;
  // dpkg-query exits non-zero when any one path is unowned, yet still reports the rest.
  const owners = parseDpkgSearch(
    await tryRun(["dpkg-query", "-S", ...system.map((app) => app.desktopFile)], true),
  );
  if (owners.size === 0) return;
  const packages = parseDpkgStatus(
    await tryRun(["dpkg-query", "-W", `-f=${DPKG_STATUS_FORMAT}`, ...new Set(owners.values())]),
  );
  for (const app of system) {
    const owner = owners.get(app.desktopFile);
    if (!owner) continue;
    app.packageName = owner;
    Object.assign(app, packages.get(owner));
  }
}

/** Every application the desktop would show, with package details where they can be found. */
export async function loadApps(): Promise<App[]> {
  const apps = readEntries();
  await Promise.all([addFlatpakDetails(apps), addDpkgDetails(apps)]);
  return sortByName(apps);
}

export function launch(app: App): void {
  const info = infos.get(app.id);
  if (!info) throw new Error(`${app.name} is no longer installed`);
  info.launch([], null);
}

export async function remove(removal: Removal): Promise<void> {
  if (removal.kind === "command") {
    await run(removal.argv);
    return;
  }
  for (const path of removal.paths) {
    const file = Gio.File.new_for_path(path);
    if (file.query_exists(null)) file.trash(null);
  }
}
