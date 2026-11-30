import Adw from "gi://Adw?version=1";
import GLib from "gi://GLib";
import Gtk from "gi://Gtk?version=4.0";
import { SOURCE_LABELS, type App } from "../core/model.ts";
import {
  flatpakDataDir,
  parseAptSimulation,
  planRemovals,
  type RemovalPlan,
} from "../core/packages.ts";
import { remove } from "../gjs/catalog.ts";
import { run } from "../gjs/exec.ts";
import { errorMessage } from "./util.ts";

export interface UninstallHost {
  window: Gtk.Window;
  toast(message: string): void;
  /** Called when the removal starts and again when it has finished. */
  busy?(running: boolean): void;
}

const names = (apps: App[]): string => apps.map((app) => app.name).join(", ");

/** Describe what confirming will do, including anything else the package manager would take. */
async function describe(apps: App[], plan: RemovalPlan): Promise<string> {
  const parts: string[] = [];
  if (apps.length > 1) parts.push(names(plan.removable));
  const requested = new Set(plan.removable.map((app) => app.packageName));
  for (const removal of plan.removals) {
    if (removal.kind === "trash") {
      parts.push(`Moved to the trash:\n${removal.paths.join("\n")}`);
    } else if (removal.simulate !== null) {
      const others = parseAptSimulation(await run(removal.simulate)).filter(
        (name) => !requested.has(name),
      );
      if (others.length > 0) {
        parts.push(
          `This also removes ${others.length} ` +
            `${others.length === 1 ? "package that depends" : "packages that depend"} on ` +
            `${apps.length === 1 ? "it" : "them"}:\n${others.join(", ")}`,
        );
      }
    }
  }
  if (plan.skipped.length > 0) {
    parts.push(`Usher does not know how to uninstall: ${names(plan.skipped)}`);
  }
  if (parts.length === 0) {
    const app = apps[0]!;
    parts.push(`${SOURCE_LABELS[app.source]} “${app.packageName}” will be removed.`);
  }
  return parts.join("\n\n");
}

/** A "delete data too" choice, offered only when a Flatpak being removed has left data behind. */
function deleteDataChoice(apps: App[]): Gtk.CheckButton | null {
  const home = GLib.get_home_dir();
  const withData = apps.filter(
    (app) =>
      app.source === "flatpak" &&
      app.packageName !== null &&
      GLib.file_test(flatpakDataDir(home, app.packageName), GLib.FileTest.IS_DIR),
  );
  if (withData.length === 0) return null;
  return new Gtk.CheckButton({
    label:
      apps.length === 1
        ? "Also delete this app’s data and settings"
        : `Also delete the data and settings of ${names(withData)}`,
    halign: Gtk.Align.CENTER,
  });
}

/**
 * Ask for confirmation, then uninstall the apps. Resolves to whether anything was removed, so the
 * caller knows to refresh.
 */
export async function uninstallApps(apps: App[], host: UninstallHost): Promise<boolean> {
  const what = apps.length === 1 ? apps[0]!.name : `${apps.length} apps`;
  try {
    const preview = planRemovals(apps);
    if (preview.removals.length === 0) {
      host.toast(`Usher does not know how to uninstall ${what}`);
      return false;
    }
    const deleteData = deleteDataChoice(preview.removable);
    const dialog = new Adw.AlertDialog({
      heading: `Uninstall ${apps.length === 1 ? what : `${preview.removable.length} apps`}?`,
      body: await describe(apps, preview),
      extraChild: deleteData,
    });
    dialog.add_response("cancel", "Cancel");
    dialog.add_response("uninstall", "Uninstall");
    dialog.set_response_appearance("uninstall", Adw.ResponseAppearance.DESTRUCTIVE);
    dialog.defaultResponse = "cancel";
    dialog.closeResponse = "cancel";
    const response = await new Promise<string>((resolve) => {
      dialog.connect("response", (_dialog, id) => resolve(id));
      dialog.present(host.window);
    });
    if (response !== "uninstall") return false;

    host.busy?.(true);
    const plan = planRemovals(apps, { deleteData: deleteData?.active ?? false });
    const errors: string[] = [];
    for (const removal of plan.removals) {
      try {
        await remove(removal);
      } catch (e) {
        errors.push(errorMessage(e));
      }
    }
    if (errors.length === 0) {
      host.toast(apps.length === 1 ? `${what} was uninstalled` : `${what} were uninstalled`);
    } else {
      host.toast(`Could not uninstall ${what}: ${errors.join("; ")}`);
    }
    // One failed step out of several still leaves the others done.
    return errors.length < plan.removals.length;
  } catch (e) {
    host.toast(`Could not uninstall ${what}: ${errorMessage(e)}`);
    return false;
  } finally {
    host.busy?.(false);
  }
}
