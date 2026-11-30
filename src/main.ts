import Adw from "gi://Adw?version=1";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import system from "system";
import { createWindow } from "./ui/window.ts";

export const APP_ID = "io.github.sipho_mokoena.Usher";

GLib.set_application_name("Usher");

const application = new Adw.Application({
  applicationId: APP_ID,
  flags: Gio.ApplicationFlags.DEFAULT_FLAGS,
});

application.connect("activate", () => {
  (application.activeWindow ?? createWindow(application)).present();
});

const quit = new Gio.SimpleAction({ name: "quit" });
quit.connect("activate", () => application.quit());
application.add_action(quit);
application.set_accels_for_action("app.quit", ["<Primary>q"]);

system.exit(application.run([system.programInvocationName, ...ARGV]));
