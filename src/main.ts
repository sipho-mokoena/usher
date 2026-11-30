import Adw from "gi://Adw?version=1";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Gtk from "gi://Gtk?version=4.0";
import system from "system";
import manifest from "../package.json" with { type: "json" };
import { createWindow } from "./ui/window.ts";

const APP_ID = "io.github.sipho_mokoena.Usher";
const WEBSITE = "https://github.com/sipho-mokoena/usher";

// The program name is what X11 reports as the window class, which ties the window to its launcher.
GLib.set_prgname(APP_ID);
GLib.set_application_name("Usher");
Gtk.Window.set_default_icon_name(APP_ID);

const application = new Adw.Application({
  applicationId: APP_ID,
  flags: Gio.ApplicationFlags.DEFAULT_FLAGS,
});

application.connect("activate", () => {
  (application.activeWindow ?? createWindow(application)).present();
});

function action(name: string, accels: string[], activate: () => void): void {
  const simple = new Gio.SimpleAction({ name });
  simple.connect("activate", activate);
  application.add_action(simple);
  application.set_accels_for_action(`app.${name}`, accels);
}

action("quit", ["<Primary>q"], () => application.quit());
action("about", [], () => {
  new Adw.AboutDialog({
    applicationName: "Usher",
    applicationIcon: APP_ID,
    version: manifest.version,
    comments: "Browse, inspect, open and uninstall the applications installed on this machine.",
    developerName: "sipho-mokoena",
    website: WEBSITE,
    issueUrl: `${WEBSITE}/issues`,
    licenseType: Gtk.License.MIT_X11,
  }).present(application.activeWindow);
});
application.set_accels_for_action("win.search", ["<Primary>f"]);
application.set_accels_for_action("win.refresh", ["<Primary>r", "F5"]);

system.exit(application.run([system.programInvocationName, ...ARGV]));
