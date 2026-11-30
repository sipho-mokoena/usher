import Adw from "gi://Adw?version=1";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import GObject from "gi://GObject";
import Gtk from "gi://Gtk?version=4.0";
import {
  formatSize,
  matches,
  sortApps,
  SOURCE_LABELS,
  SOURCES,
  type App,
  type Filter,
  type SortOrder,
} from "../core/model.ts";
import { loadApps } from "../gjs/catalog.ts";
import { detailsPage } from "./details.ts";
import { appIcon, errorMessage } from "./util.ts";

function appRow(app: App, order: SortOrder): Adw.ActionRow {
  // Markup is switched off before the text is set: descriptions often contain a bare "&".
  const row = new Adw.ActionRow({ useMarkup: false, subtitleLines: 1, activatable: true });
  row.title = app.name;
  row.subtitle = app.description;
  row.add_prefix(appIcon(app, 32));
  // The caption shows whatever the list is sorted by, so the order explains itself.
  const size = app.size === null ? "Unknown size" : formatSize(app.size);
  const caption = new Gtk.Label({
    label: order === "size" ? size : SOURCE_LABELS[app.source],
    valign: Gtk.Align.CENTER,
  });
  caption.add_css_class("dim-label");
  caption.add_css_class("caption");
  row.add_suffix(caption);
  row.add_suffix(new Gtk.Image({ iconName: "go-next-symbolic" }));
  return row;
}

export function createWindow(application: Adw.Application): Adw.ApplicationWindow {
  let apps: App[] = [];
  let order: SortOrder = "name";
  const filter: Filter = { query: "", source: null };

  const list = new Gtk.ListBox({ selectionMode: Gtk.SelectionMode.NONE, valign: Gtk.Align.START });
  list.add_css_class("boxed-list");

  const title = new Adw.WindowTitle({ title: "Usher" });
  const stack = new Gtk.Stack();
  // Gtk.Spinner rather than Adw.Spinner, which needs libadwaita 1.6.
  stack.add_named(
    new Gtk.Spinner({
      spinning: true,
      widthRequest: 32,
      heightRequest: 32,
      halign: Gtk.Align.CENTER,
      valign: Gtk.Align.CENTER,
    }),
    "loading",
  );
  stack.add_named(
    new Gtk.ScrolledWindow({
      hscrollbarPolicy: Gtk.PolicyType.NEVER,
      child: new Adw.Clamp({
        maximumSize: 700,
        marginTop: 18,
        marginBottom: 18,
        marginStart: 12,
        marginEnd: 12,
        child: list,
      }),
    }),
    "list",
  );
  stack.add_named(
    new Adw.StatusPage({ iconName: "edit-find-symbolic", title: "No applications found" }),
    "empty",
  );
  const failed = new Adw.StatusPage({
    iconName: "dialog-error-symbolic",
    title: "Could not list applications",
  });
  stack.add_named(failed, "failed");

  /** Apply the filter to the rows, which sit in the same order as `apps`. */
  const refilter = (): void => {
    list.invalidate_filter();
    const shown = apps.filter((app) => matches(app, filter)).length;
    title.subtitle =
      shown === apps.length ? `${apps.length} applications` : `${shown} of ${apps.length}`;
    stack.visibleChildName = shown === 0 ? "empty" : "list";
  };
  list.set_filter_func((row) => {
    const app = apps[row.get_index()];
    return app !== undefined && matches(app, filter);
  });

  const show = (loaded: App[]): void => {
    apps = sortApps(loaded, order);
    list.remove_all();
    for (const app of apps) list.append(appRow(app, order));
    refilter();
  };

  const reload = async (): Promise<void> => {
    try {
      show(await loadApps());
    } catch (e) {
      failed.description = errorMessage(e);
      stack.visibleChildName = "failed";
    }
  };

  const search = new Gtk.SearchEntry({ placeholderText: "Search applications", hexpand: true });
  search.connect("search-changed", () => {
    filter.query = search.text;
    refilter();
  });
  const searchBar = new Gtk.SearchBar({
    child: new Adw.Clamp({ maximumSize: 500, child: search }),
  });
  searchBar.connect_entry(search);

  const searchButton = new Gtk.ToggleButton({
    iconName: "edit-find-symbolic",
    tooltipText: "Search",
  });
  searchButton.bind_property(
    "active",
    searchBar,
    "search-mode-enabled",
    GObject.BindingFlags.BIDIRECTIONAL,
  );

  const sources = Gtk.DropDown.new_from_strings([
    "All sources",
    ...SOURCES.map((source) => SOURCE_LABELS[source]),
  ]);
  sources.tooltipText = "Filter by source";
  sources.connect("notify::selected", () => {
    filter.source = SOURCES[sources.selected - 1] ?? null;
    refilter();
  });

  const menu = new Gio.Menu();
  const sorting = new Gio.Menu();
  sorting.append("Sort by Name", "win.sort::name");
  sorting.append("Sort by Size", "win.sort::size");
  menu.append_section(null, sorting);
  const general = new Gio.Menu();
  general.append("Refresh", "win.refresh");
  general.append("About Usher", "app.about");
  menu.append_section(null, general);

  const header = new Adw.HeaderBar({ titleWidget: title });
  header.pack_start(searchButton);
  header.pack_start(sources);
  header.pack_end(
    new Gtk.MenuButton({
      iconName: "open-menu-symbolic",
      tooltipText: "Main Menu",
      menuModel: menu,
      primary: true,
    }),
  );

  const listView = new Adw.ToolbarView({ content: stack });
  listView.add_top_bar(header);
  listView.add_top_bar(searchBar);

  const navigation = new Adw.NavigationView();
  navigation.add(new Adw.NavigationPage({ title: "Usher", tag: "list", child: listView }));
  const toasts = new Adw.ToastOverlay({ child: navigation });

  const window = new Adw.ApplicationWindow({
    application,
    title: "Usher",
    defaultWidth: 760,
    defaultHeight: 720,
    content: toasts,
  });
  searchBar.keyCaptureWidget = window;

  list.connect("row-activated", (_list, row) => {
    const app = apps[row.get_index()];
    if (!app) return;
    navigation.push(
      detailsPage(app, {
        window,
        toast: (message) => toasts.add_toast(new Adw.Toast({ title: message })),
        removed: () => {
          navigation.pop();
          void reload();
        },
      }),
    );
  });

  const sort = Gio.SimpleAction.new_stateful(
    "sort",
    GLib.VariantType.new("s"),
    GLib.Variant.new_string(order),
  );
  sort.connect("activate", (_action, parameter) => {
    if (!parameter) return;
    order = parameter.get_string()[0] as SortOrder;
    sort.set_state(parameter);
    show(apps);
  });
  window.add_action(sort);

  const refresh = new Gio.SimpleAction({ name: "refresh" });
  refresh.connect("activate", () => void reload());
  window.add_action(refresh);

  const find = new Gio.SimpleAction({ name: "search" });
  find.connect("activate", () => {
    navigation.pop_to_tag("list");
    searchBar.searchModeEnabled = true;
    search.grab_focus();
  });
  window.add_action(find);

  void reload();
  return window;
}
