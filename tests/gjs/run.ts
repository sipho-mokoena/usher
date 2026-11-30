import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

function desktopEntry(name: string, exec: string, extra = ""): string {
  return `[Desktop Entry]\nType=Application\nName=${name}\nComment=${name} fixture\nExec=${exec}\n${extra}`;
}

/**
 * A throwaway home directory holding one app of each kind Usher can tell apart from its path.
 * GLib drops entries whose `Exec` program does not exist, so every fixture runs something real.
 */
function fixtureHome(): Record<string, string> {
  const root = mkdtempSync(join(tmpdir(), "usher-"));
  const home = join(root, "home");
  const system = join(root, "system");
  const files: Record<string, string> = {
    [join(home, ".local/share/applications/local-tool.desktop")]: desktopEntry(
      "Local Tool",
      "sh -c local-tool",
    ),
    [join(home, ".local/share/applications/image.desktop")]: desktopEntry(
      "Image",
      `${home}/Apps/Image.AppImage %U`,
    ),
    [join(home, ".local/share/applications/hidden.desktop")]: desktopEntry(
      "Hidden",
      "sh -c hidden",
      "NoDisplay=true\n",
    ),
    [join(home, ".local/share/flatpak/exports/share/applications/org.example.Flat.desktop")]:
      desktopEntry("Flat", "sh -c flat", "X-Flatpak=org.example.Flat\n"),
    [join(system, "share/applications/org.example.System.desktop")]: desktopEntry(
      "System",
      "sh -c system",
    ),
    [join(system, "etc/xdg/autostart/org.example.System.desktop")]: desktopEntry(
      "System",
      "sh -c system",
    ),
  };
  files[join(home, "Apps/Image.AppImage")] = "#!/bin/sh\n";
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  chmodSync(join(home, "Apps/Image.AppImage"), 0o755);
  return {
    HOME: home,
    XDG_DATA_HOME: join(home, ".local/share"),
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_DATA_DIRS: [join(home, ".local/share/flatpak/exports/share"), join(system, "share")].join(
      ":",
    ),
    XDG_CONFIG_DIRS: join(system, "etc/xdg"),
  };
}

/**
 * Run a named scenario from tests/gjs/scenarios.ts under gjs, in a fresh fixture home directory,
 * and return what it printed as JSON together with that home directory.
 */
export function gjs(scenario: string): { home: string; result: unknown } {
  const env = fixtureHome();
  const run = spawnSync("gjs", ["-m", ".tmp/gjs/scenarios.js", scenario], {
    encoding: "utf8",
    timeout: 25_000,
    env: { ...process.env, ...env },
  });
  const lastLine = run.stdout.trim().split("\n").pop() ?? "";
  try {
    return { home: env.HOME!, result: JSON.parse(lastLine) };
  } catch {
    throw new Error(
      `scenario "${scenario}" printed no JSON (exit ${run.status}):\n${run.stdout}\n${run.stderr}`,
    );
  }
}
