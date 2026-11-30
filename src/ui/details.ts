import Adw from "gi://Adw?version=1";
import Gio from "gi://Gio";
import Gtk from "gi://Gtk?version=4.0";
import GLib from "gi://GLib";
import { formatSize, SOURCE_LABELS, type App } from "../core/model.ts";
import { flatpakDataDir, parseAptSimulation, planRemoval, type Removal } from "../core/packages.ts";
import { isAutostart, setAutostart } from "../gjs/autostart.ts";
import { launch, remove } from "../gjs/catalog.ts";
import { run } from "../gjs/exec.ts";
import { appIcon, errorMessage } from "./util.ts";

/** What a details page needs from the window that shows it. */
export interface Host {
  window: Gtk.Window;
  toast(message: string): void;
  /** Called once the app is gone: leave the page and refresh the list. */
  removed(app: App): void;
}

function property(title: string, value: string | null): Adw.ActionRow | null {
  if (!value) return null;
  const row = new Adw.ActionRow({ useMarkup: false });
  row.title = title;
  row.subtitle = value;
  row.subtitleSelectable = true;
  row.add_css_class("property");
  return row;
}

/** Describe what confirming will do, including anything else the package manager would take. */
async function describeRemoval(app: App, removal: Removal): Promise<string> {
  if (removal.kind === "trash") {
    return `These files will be moved to the trash:\n\n${removal.paths.join("\n")}`;
  }
  if (removal.simulate === null) {
    return `${SOURCE_LABELS[app.source]} “${app.packageName}” will be removed.`;
  }
  const all = parseAptSimulation(await run(removal.simulate));
  const others = all.filter((name) => name !== app.packageName);
  if (others.length === 0) return `The package “${app.packageName}” will be removed.`;
  return (
    `Removing “${app.packageName}” also removes ${others.length} ` +
    `${others.length === 1 ? "package that depends" : "packages that depend"} on it:\n\n` +
    others.join(", ")
  );
}

/** A "delete data too" choice, offered only for a Flatpak that has left data behind. */
function deleteDataChoice(app: App): Gtk.CheckButton | null {
  if (app.source !== "flatpak" || app.packageName === null) return null;
  const dir = flatpakDataDir(GLib.get_home_dir(), app.packageName);
  if (!GLib.file_test(dir, GLib.FileTest.IS_DIR)) return null;
  return new Gtk.CheckButton({
    label: "Also delete this app’s data and settings",
    halign: Gtk.Align.CENTER,
  });
}

async function uninstall(app: App, host: Host, button: Gtk.Button): Promise<void> {
  const removal = planRemoval(app);
  if (removal === null) return;
  button.sensitive = false;
  try {
    const deleteData = deleteDataChoice(app);
    const dialog = new Adw.AlertDialog({
      heading: `Uninstall ${app.name}?`,
      body: await describeRemoval(app, removal),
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
    if (response !== "uninstall") return;
    button.label = "Uninstalling…";
    await remove(planRemoval(app, { deleteData: deleteData?.active ?? false }) ?? removal);
    host.toast(`${app.name} was uninstalled`);
    host.removed(app);
  } catch (e) {
    host.toast(`Could not uninstall ${app.name}: ${errorMessage(e)}`);
  } finally {
    button.label = "Uninstall";
    button.sensitive = true;
  }
}

function autostartRow(app: App, host: Host): Adw.SwitchRow {
  const row = new Adw.SwitchRow({
    title: "Start at Login",
    subtitle: "Open this app automatically when you log in",
    active: isAutostart(app),
  });
  row.connect("notify::active", () => {
    if (row.active === isAutostart(app)) return;
    try {
      setAutostart(app, row.active);
    } catch (e) {
      host.toast(`Could not change autostart for ${app.name}: ${errorMessage(e)}`);
      row.active = isAutostart(app);
    }
  });
  return row;
}

export function detailsPage(app: App, host: Host): Adw.NavigationPage {
  const icon = appIcon(app, 128);
  icon.add_css_class("icon-dropshadow");

  const name = new Gtk.Label({ label: app.name, wrap: true, justify: Gtk.Justification.CENTER });
  name.add_css_class("title-1");

  const description = new Gtk.Label({
    label: app.description,
    wrap: true,
    justify: Gtk.Justification.CENTER,
    visible: app.description !== "",
  });
  description.add_css_class("dim-label");

  const open = new Gtk.Button({ label: "Open" });
  open.add_css_class("pill");
  open.add_css_class("suggested-action");
  open.connect("clicked", () => {
    try {
      launch(app);
    } catch (e) {
      host.toast(`Could not open ${app.name}: ${errorMessage(e)}`);
    }
  });

  const removable = planRemoval(app) !== null;
  const uninstallButton = new Gtk.Button({ label: "Uninstall", sensitive: removable });
  uninstallButton.add_css_class("pill");
  uninstallButton.add_css_class("destructive-action");
  if (!removable) {
    uninstallButton.tooltipText = "Usher could not find the package that installed this app";
  } else {
    uninstallButton.connect("clicked", () => void uninstall(app, host, uninstallButton));
  }

  const actions = new Gtk.Box({ spacing: 12, halign: Gtk.Align.CENTER, marginTop: 12 });
  actions.append(open);
  actions.append(uninstallButton);

  const behaviour = new Adw.PreferencesGroup({ marginTop: 24 });
  behaviour.add(autostartRow(app, host));

  const group = new Adw.PreferencesGroup({ marginTop: 12 });
  const source =
    app.source === "flatpak" && app.installation
      ? `${SOURCE_LABELS.flatpak} (${app.installation})`
      : SOURCE_LABELS[app.source];
  const desktopFile = property("Desktop file", app.desktopFile)!;
  const reveal = new Gtk.Button({
    iconName: "folder-open-symbolic",
    tooltipText: "Show in Files",
    valign: Gtk.Align.CENTER,
  });
  reveal.add_css_class("flat");
  reveal.connect("clicked", () => {
    new Gtk.FileLauncher({ file: Gio.File.new_for_path(app.desktopFile) }).open_containing_folder(
      host.window,
      null,
      null,
    );
  });
  desktopFile.add_suffix(reveal);
  for (const row of [
    property("Source", source),
    property(app.source === "flatpak" ? "Application ID" : "Package", app.packageName),
    property("Version", app.version),
    property("Installed size", app.size === null ? null : formatSize(app.size)),
    property("Command", app.exec),
    desktopFile,
  ]) {
    if (row) group.add(row);
  }

  const content = new Gtk.Box({
    orientation: Gtk.Orientation.VERTICAL,
    spacing: 6,
    marginTop: 24,
    marginBottom: 24,
    marginStart: 12,
    marginEnd: 12,
  });
  for (const child of [icon, name, description, actions, behaviour, group]) content.append(child);

  const view = new Adw.ToolbarView({
    content: new Gtk.ScrolledWindow({
      hscrollbarPolicy: Gtk.PolicyType.NEVER,
      child: new Adw.Clamp({ maximumSize: 600, child: content }),
    }),
  });
  view.add_top_bar(new Adw.HeaderBar({ showTitle: false }));
  return new Adw.NavigationPage({ title: app.name, child: view });
}
