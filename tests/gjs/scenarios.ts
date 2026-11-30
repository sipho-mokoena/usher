import GLib from "gi://GLib";
import system from "system";
import type { App } from "../../src/core/model.ts";
import { isAutostart, setAutostart } from "../../src/gjs/autostart.ts";
import { loadApps, remove } from "../../src/gjs/catalog.ts";

// Each scenario runs against the throwaway home directory that tests/gjs/run.ts points gjs at.
type Scenario = () => Promise<unknown>;

const exists = (path: string): boolean => GLib.file_test(path, GLib.FileTest.EXISTS);

async function find(id: string): Promise<App> {
  const app = (await loadApps()).find((candidate) => candidate.id === id);
  if (!app) throw new Error(`fixture ${id} was not listed`);
  return app;
}

const scenarios: Record<string, Scenario> = {
  async catalog() {
    const apps = await loadApps();
    return apps
      .map(({ id, name, source, installation, packageName }) => ({
        id,
        name,
        source,
        installation,
        packageName,
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
  },

  async trash() {
    const app = await find("local-tool.desktop");
    await remove({ kind: "trash", paths: [app.desktopFile, `${app.desktopFile}.missing`] });
    const trashed = GLib.build_filenamev([GLib.get_user_data_dir(), "Trash", "files", app.id]);
    return { stillThere: exists(app.desktopFile), inTrash: exists(trashed) };
  },

  async failingCommand() {
    try {
      await remove({
        kind: "command",
        argv: ["sh", "-c", "echo nope >&2; exit 3"],
        simulate: null,
      });
      return { error: null };
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  },

  async autostart() {
    const app = await find("local-tool.desktop");
    const entry = GLib.build_filenamev([GLib.get_user_config_dir(), "autostart", app.id]);
    const before = isAutostart(app);
    setAutostart(app, true);
    const on = isAutostart(app);
    const [, written] = GLib.file_get_contents(entry);
    setAutostart(app, false);
    return {
      before,
      on,
      keepsExec: new TextDecoder().decode(written).includes("Exec=sh -c local-tool"),
      off: isAutostart(app),
      entryLeftBehind: exists(entry),
    };
  },

  async autostartSystemWide() {
    // The fixture ships a system-wide autostart entry for this app, so "off" needs an override.
    const app = await find("org.example.System.desktop");
    const entry = GLib.build_filenamev([GLib.get_user_config_dir(), "autostart", app.id]);
    const before = isAutostart(app);
    setAutostart(app, false);
    const off = isAutostart(app);
    const overridden = exists(entry);
    setAutostart(app, true);
    return { before, off, overridden, onAgain: isAutostart(app) };
  },
};

const scenario = scenarios[ARGV[0] ?? ""];
if (!scenario) {
  printerr(`unknown scenario: ${ARGV[0]}`);
  system.exit(2);
} else {
  const loop = new GLib.MainLoop(null, false);
  let status = 0;
  scenario()
    .then((result) => print(JSON.stringify(result)))
    .catch((e) => {
      printerr(e instanceof Error ? `${e.message}\n${e.stack}` : String(e));
      status = 1;
    })
    .finally(() => loop.quit());
  loop.run();
  system.exit(status);
}
