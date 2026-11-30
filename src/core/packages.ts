import { appImagePath, type App } from "./model.ts";

export interface PackageInfo {
  version: string | null;
  /** Installed size in bytes. */
  size: number | null;
}

const UNIT_BYTES: Record<string, number> = { bytes: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12 };

/** Parse a size as Flatpak prints it, e.g. `441.3 MB`, into bytes. */
export function parseSize(text: string): number | null {
  // Flatpak separates the number and unit with a no-break space, which `\s` also matches.
  const match = /^([\d.,]+)\s*([a-z]+)$/i.exec(text.trim());
  if (!match) return null;
  const value = Number(match[1]!.replace(",", "."));
  const unit = UNIT_BYTES[match[2]!.toLowerCase()];
  return Number.isFinite(value) && unit !== undefined ? Math.round(value * unit) : null;
}

/** Key for a Flatpak app in the map `parseFlatpakList` returns. */
export function flatpakKey(installation: string, appId: string): string {
  return `${installation}:${appId}`;
}

export const FLATPAK_LIST_ARGV = [
  "flatpak",
  "list",
  "--app",
  "--columns=application,version,size,installation",
];

/** Parse the output of `FLATPAK_LIST_ARGV`. */
export function parseFlatpakList(output: string): Map<string, PackageInfo> {
  const result = new Map<string, PackageInfo>();
  for (const line of output.split("\n")) {
    const [appId, version, size, installation] = line.split("\t").map((cell) => cell.trim());
    if (!appId || !installation) continue;
    result.set(flatpakKey(installation, appId), {
      version: version || null,
      size: parseSize(size ?? ""),
    });
  }
  return result;
}

/** Parse `dpkg-query -S <path>...` into path -> owning package. */
export function parseDpkgSearch(output: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const line of output.split("\n")) {
    if (line.startsWith("diversion by ")) continue;
    const split = line.indexOf(": /");
    if (split === -1) continue;
    // "pkg:amd64, other: /path" -> the first owner, without its architecture.
    const owner = line.slice(0, split).split(",")[0]!.trim().split(":")[0]!;
    if (owner) result.set(line.slice(split + 2), owner);
  }
  return result;
}

export const DPKG_STATUS_FORMAT = "${Package}\\t${Version}\\t${Installed-Size}\\n";

/** Parse `dpkg-query -W -f=DPKG_STATUS_FORMAT <pkg>...` into package -> info. */
export function parseDpkgStatus(output: string): Map<string, PackageInfo> {
  const result = new Map<string, PackageInfo>();
  for (const line of output.split("\n")) {
    const [name, version, kib] = line.split("\t");
    if (!name) continue;
    const size = Number(kib);
    // dpkg reports Installed-Size in KiB.
    result.set(name, {
      version: version || null,
      size: kib && Number.isFinite(size) ? size * 1024 : null,
    });
  }
  return result;
}

/** Packages `apt-get -s remove <pkg>` says it would remove, the requested one included. */
export function parseAptSimulation(output: string): string[] {
  const removed: string[] = [];
  for (const line of output.split("\n")) {
    const match = /^(?:Remv|Purg) (\S+)/.exec(line);
    if (match) removed.push(match[1]!);
  }
  return removed;
}

export type Removal =
  /** Run a command; it asks for authorisation itself when it needs to. */
  | { kind: "command"; argv: string[]; simulate: string[] | null }
  /** Move files to the trash. */
  | { kind: "trash"; paths: string[] };

export interface RemovalOptions {
  /** For a Flatpak, also delete the data the app stored in the home directory. */
  deleteData?: boolean;
}

/** Where a Flatpak app keeps its data, relative to the home directory. */
export function flatpakDataDir(home: string, appId: string): string {
  return `${home}/.var/app/${appId}`;
}

/** How to uninstall an app, or `null` when Usher does not know a safe way. */
export function planRemoval(app: App, options: RemovalOptions = {}): Removal | null {
  switch (app.source) {
    case "flatpak":
      if (app.packageName === null) return null;
      return {
        kind: "command",
        argv: [
          "flatpak",
          "uninstall",
          "--noninteractive",
          app.installation === "user" ? "--user" : "--system",
          ...(options.deleteData ? ["--delete-data"] : []),
          app.packageName,
        ],
        simulate: null,
      };
    case "snap":
      if (app.packageName === null) return null;
      return { kind: "command", argv: ["snap", "remove", app.packageName], simulate: null };
    case "system":
      if (app.packageName === null) return null;
      return {
        kind: "command",
        argv: ["pkexec", "apt-get", "remove", "-y", app.packageName],
        simulate: ["apt-get", "-s", "remove", app.packageName],
      };
    case "appimage": {
      const image = appImagePath(app.exec);
      return { kind: "trash", paths: image ? [image, app.desktopFile] : [app.desktopFile] };
    }
    case "local":
      return { kind: "trash", paths: [app.desktopFile] };
  }
}

export interface RemovalPlan {
  /** What to run, with apps that are removed the same way batched into one step. */
  removals: Removal[];
  /** The apps those steps remove. */
  removable: App[];
  /** The apps Usher does not know how to uninstall. */
  skipped: App[];
}

/**
 * Plan the removal of several apps at once. Apps removed by the same tool share one command, so a
 * batch of system packages asks for authorisation once and is checked for dependents as a whole.
 */
export function planRemovals(apps: App[], options: RemovalOptions = {}): RemovalPlan {
  const removable: App[] = [];
  const skipped: App[] = [];
  // Keyed by everything in the command but the package names, which are collected per key.
  const commands = new Map<
    string,
    { head: string[]; simulate: string[] | null; names: string[] }
  >();
  const trash = new Set<string>();

  for (const app of apps) {
    const removal = planRemoval(app, options);
    if (removal === null) {
      skipped.push(app);
      continue;
    }
    removable.push(app);
    if (removal.kind === "trash") {
      for (const path of removal.paths) trash.add(path);
      continue;
    }
    const head = removal.argv.slice(0, -1);
    const key = head.join(" ");
    const batch = commands.get(key) ?? {
      head,
      simulate: removal.simulate?.slice(0, -1) ?? null,
      names: [],
    };
    const name = removal.argv.at(-1)!;
    if (!batch.names.includes(name)) batch.names.push(name);
    commands.set(key, batch);
  }

  const removals: Removal[] = [...commands.values()].map(({ head, simulate, names }) => ({
    kind: "command",
    argv: [...head, ...names],
    simulate: simulate && [...simulate, ...names],
  }));
  if (trash.size > 0) removals.push({ kind: "trash", paths: [...trash] });
  return { removals, removable, skipped };
}
