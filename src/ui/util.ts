import Gio from "gi://Gio";
import Gtk from "gi://Gtk?version=4.0";
import type { App } from "../core/model.ts";

export function appIcon(app: App, pixelSize: number): Gtk.Image {
  const image = new Gtk.Image({ pixelSize, iconName: "application-x-executable" });
  if (app.icon !== null) {
    try {
      image.set_from_gicon(Gio.Icon.new_for_string(app.icon));
    } catch {
      // Keep the generic icon for an entry whose icon cannot be parsed.
    }
  }
  return image;
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
