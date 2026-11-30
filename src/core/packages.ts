import { appImagePath, type App } from "./model.ts";

export interface PackageInfo {
  version: string | null;
  size: string | null;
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
    result.set(flatpakKey(installation, appId), { version: version || null, size: size || null });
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
    result.set(name, {
      version: version || null,
      size: kib && Number.isFinite(size) ? formatKib(size) : null,
    });
  }
  return result;
}

export function formatKib(kib: number): string {
  if (kib < 1024) return `${kib} kB`;
  const mib = kib / 1024;
  if (mib < 1024) return `${mib.toFixed(1)} MB`;
  return `${(mib / 1024).toFixed(1)} GB`;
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

/** How to uninstall an app, or `null` when Usher does not know a safe way. */
export function planRemoval(app: App): Removal | null {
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
