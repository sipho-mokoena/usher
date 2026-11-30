/** Where an application came from, which decides how it is inspected and removed. */
export const SOURCES = ["flatpak", "snap", "appimage", "system", "local"] as const;
export type Source = (typeof SOURCES)[number];

export const SOURCE_LABELS: Record<Source, string> = {
  flatpak: "Flatpak",
  snap: "Snap",
  appimage: "AppImage",
  system: "System package",
  local: "Local launcher",
};

/** What a `.desktop` file says about an application, before any package lookup. */
export interface DesktopEntry {
  /** Desktop file id, e.g. `org.gnome.Calculator.desktop`. */
  id: string;
  /** Absolute path of the desktop file. */
  path: string;
  name: string;
  description: string;
  exec: string;
  /** Serialised `GIcon`, e.g. an icon name or a file path. */
  icon: string | null;
  /** `X-Flatpak` key: the Flatpak application id. */
  flatpakId: string | null;
  /** `X-SnapInstanceName` key. */
  snapName: string | null;
  /** Whether the `X-AppImage-Version` key is present. */
  appImage: boolean;
}

export interface App {
  id: string;
  name: string;
  description: string;
  icon: string | null;
  desktopFile: string;
  exec: string;
  source: Source;
  /** Flatpak application id, snap name, or the distro package owning the desktop file. */
  packageName: string | null;
  /** Flatpak installation the app lives in. */
  installation: "user" | "system" | null;
  version: string | null;
  /** Installed size in bytes. */
  size: number | null;
}

function stripSuffix(id: string): string {
  return id.endsWith(".desktop") ? id.slice(0, -".desktop".length) : id;
}

/** Path of the AppImage an `Exec=` line runs, if it runs one. */
export function appImagePath(exec: string): string | null {
  const match = /^\s*(?:"([^"]+\.appimage)"|((?:\\.|\S)+\.appimage))(?=\s|$)/i.exec(exec);
  if (!match) return null;
  return match[1] ?? match[2]!.replace(/\\(.)/g, "$1");
}

/** Turn a desktop entry into an app, working out its source from where the entry lives. */
export function classify(entry: DesktopEntry, home: string): App {
  const base = {
    id: entry.id,
    name: entry.name,
    description: entry.description,
    icon: entry.icon,
    desktopFile: entry.path,
    exec: entry.exec,
    version: null,
    size: null,
  };
  const inHome = entry.path.startsWith(`${home}/`);

  if (entry.flatpakId !== null || entry.path.includes("/flatpak/exports/")) {
    return {
      ...base,
      source: "flatpak",
      packageName: entry.flatpakId ?? stripSuffix(entry.id),
      installation: inHome ? "user" : "system",
    };
  }
  if (entry.snapName !== null || entry.path.startsWith("/var/lib/snapd/")) {
    return {
      ...base,
      source: "snap",
      packageName: entry.snapName ?? stripSuffix(entry.id).split("_")[0]!,
      installation: null,
    };
  }
  if (entry.appImage || appImagePath(entry.exec) !== null) {
    return { ...base, source: "appimage", packageName: null, installation: null };
  }
  return { ...base, source: inHome ? "local" : "system", packageName: null, installation: null };
}

export interface Filter {
  /** Free text matched against name, description, id and package. */
  query: string;
  /** Restrict to one source, or `null` for all. */
  source: Source | null;
}

export function matches(app: App, filter: Filter): boolean {
  if (filter.source !== null && app.source !== filter.source) return false;
  const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = [app.name, app.description, app.id, app.packageName ?? ""]
    .join("\n")
    .toLowerCase();
  return words.every((word) => haystack.includes(word));
}

export const SORT_ORDERS = ["name", "size"] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

function byName(a: App, b: App): number {
  return (
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.id.localeCompare(b.id)
  );
}

/** A sorted copy: alphabetical, or largest first with apps of unknown size last. */
export function sortApps(apps: App[], order: SortOrder): App[] {
  if (order === "name") return [...apps].sort(byName);
  return [...apps].sort((a, b) => (b.size ?? -1) - (a.size ?? -1) || byName(a, b));
}

/** Format a byte count the way GLib and Flatpak do: decimal units, one decimal place. */
export function formatSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} bytes`;
  const units = ["kB", "MB", "GB", "TB"];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 999.95 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}
