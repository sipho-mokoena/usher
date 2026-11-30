import Adw from "gi://Adw?version=1";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Gdk from "gi://Gdk?version=4.0";
import GObject from "gi://GObject";
import Gtk from "gi://Gtk?version=4.0";
import Pango from "gi://Pango";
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
import { uninstallApps } from "./uninstall.ts";
import { appIcon, errorMessage } from "./util.ts";

const CSS = `
flowboxchild.app-tile { border-radius: 12px; padding: 12px 6px; }
flowboxchild.app-tile:hover { background-color: alpha(currentColor, 0.07); }
flowboxchild.app-tile.chosen { background-color: alpha(@accent_bg_color, 0.3); }
`;

interface Tile {
  child: Gtk.FlowBoxChild;
  /** Shown only while selecting; mirrors whether the app is part of the selection. */
  check: Gtk.CheckButton;
}

function appTile(app: App, order: SortOrder): Tile {
  const name = new Gtk.Label({
    label: app.name,
    justify: Gtk.Justification.CENTER,
    wrap: true,
    wrapMode: Pango.WrapMode.WORD_CHAR,
    lines: 2,
    ellipsize: Pango.EllipsizeMode.END,
    maxWidthChars: 14,
  });
  // The caption shows whatever the grid is sorted by, so the order explains itself.
  const size = app.size === null ? "Unknown size" : formatSize(app.size);
  const caption = new Gtk.Label({ label: order === "size" ? size : SOURCE_LABELS[app.source] });
  caption.add_css_class("dim-label");
  caption.add_css_class("caption");

  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 6 });
  box.append(appIcon(app, 64));
  box.append(name);
  box.append(caption);

  // Clicks go through the check mark to the tile, which toggles it.
  const check = new Gtk.CheckButton({
    halign: Gtk.Align.START,
    valign: Gtk.Align.START,
    visible: false,
    canTarget: false,
    canFocus: false,
  });
  check.add_css_class("selection-mode");
  const overlay = new Gtk.Overlay({ child: box });
  overlay.add_overlay(check);

  const child = new Gtk.FlowBoxChild({
    child: overlay,
    widthRequest: 132,
    tooltipText: app.description || app.name,
  });
  child.add_css_class("app-tile");
  return { child, check };
}

export function createWindow(application: Adw.Application): Adw.ApplicationWindow {
  let apps: App[] = [];
  let order: SortOrder = "name";
  const filter: Filter = { query: "", source: null };

  let tiles: Tile[] = [];
  let selecting = false;
  /** Ids of the selected apps, kept across re-sorting and filtering. */
  const selected = new Set<string>();

  const grid = new Gtk.FlowBox({
    selectionMode: Gtk.SelectionMode.NONE,
    activateOnSingleClick: true,
    homogeneous: true,
    valign: Gtk.Align.START,
    minChildrenPerLine: 2,
    maxChildrenPerLine: 12,
    columnSpacing: 6,
    rowSpacing: 6,
  });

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
        maximumSize: 1200,
        marginTop: 18,
        marginBottom: 18,
        marginStart: 12,
        marginEnd: 12,
        child: grid,
      }),
    }),
    "grid",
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

  const selectionLabel = new Gtk.Label();
  const uninstallSelected = new Gtk.Button({ label: "Uninstall" });
  uninstallSelected.add_css_class("destructive-action");

  /** Bring the check marks and the selection bar in line with `selected`. */
  const syncSelection = (): void => {
    tiles.forEach(({ child, check }, index) => {
      const chosen = selected.has(apps[index]!.id);
      check.visible = selecting;
      check.active = chosen;
      if (chosen) child.add_css_class("chosen");
      else child.remove_css_class("chosen");
    });
    selectionLabel.label =
      selected.size === 0 ? "Click apps to select them" : `${selected.size} selected`;
    uninstallSelected.sensitive = selected.size > 0;
  };

  /** Apply the filter to the tiles, which sit in the same order as `apps`. */
  const refilter = (): void => {
    grid.invalidate_filter();
    const shown = apps.filter((app) => matches(app, filter)).length;
    title.subtitle =
      shown === apps.length ? `${apps.length} applications` : `${shown} of ${apps.length}`;
    stack.visibleChildName = shown === 0 ? "empty" : "grid";
  };
  grid.set_filter_func((child) => {
    const app = apps[child.get_index()];
    return app !== undefined && matches(app, filter);
  });

  const show = (loaded: App[]): void => {
    apps = sortApps(loaded, order);
    // An app that has gone since the last load cannot stay selected.
    const present = new Set(apps.map((app) => app.id));
    for (const id of selected) if (!present.has(id)) selected.delete(id);
    grid.remove_all();
    tiles = apps.map((app) => appTile(app, order));
    for (const tile of tiles) grid.append(tile.child);
    syncSelection();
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

  const selectButton = new Gtk.ToggleButton({
    iconName: "object-select-symbolic",
    tooltipText: "Select Several Apps",
  });
  const selectAll = new Gtk.Button({ label: "Select All" });
  const selectionBar = new Gtk.ActionBar({ revealed: false });
  selectionBar.pack_start(selectAll);
  selectionBar.set_center_widget(selectionLabel);
  selectionBar.pack_end(uninstallSelected);

  const setSelecting = (on: boolean): void => {
    selecting = on;
    if (!on) selected.clear();
    selectButton.active = on;
    selectionBar.revealed = on;
    syncSelection();
  };
  selectButton.connect("toggled", () => {
    if (selectButton.active !== selecting) setSelecting(selectButton.active);
  });
  // "All" means everything the search and source filter currently show.
  selectAll.connect("clicked", () => {
    for (const app of apps) if (matches(app, filter)) selected.add(app.id);
    syncSelection();
  });

  const header = new Adw.HeaderBar({ titleWidget: title });
  header.pack_start(searchButton);
  header.pack_start(sources);
  header.pack_end(selectButton);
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
  listView.add_bottom_bar(selectionBar);

  const navigation = new Adw.NavigationView();
  navigation.add(new Adw.NavigationPage({ title: "Usher", tag: "list", child: listView }));
  const toasts = new Adw.ToastOverlay({ child: navigation });

  const window = new Adw.ApplicationWindow({
    application,
    title: "Usher",
    defaultWidth: 900,
    defaultHeight: 720,
    content: toasts,
  });
  searchBar.keyCaptureWidget = window;

  const styles = new Gtk.CssProvider();
  styles.load_from_string(CSS);
  Gtk.StyleContext.add_provider_for_display(
    Gdk.Display.get_default()!,
    styles,
    Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION,
  );

  const toast = (message: string): void => toasts.add_toast(new Adw.Toast({ title: message }));

  grid.connect("child-activated", (_grid, child) => {
    const app = apps[child.get_index()];
    if (!app) return;
    if (selecting) {
      if (!selected.delete(app.id)) selected.add(app.id);
      syncSelection();
      return;
    }
    navigation.push(
      detailsPage(app, {
        window,
        toast,
        removed: () => {
          navigation.pop();
          void reload();
        },
      }),
    );
  });

  uninstallSelected.connect("clicked", () => {
    const chosen = apps.filter((app) => selected.has(app.id));
    selectionBar.sensitive = false;
    void uninstallApps(chosen, {
      window,
      toast,
      busy: (running) => (uninstallSelected.label = running ? "Uninstalling…" : "Uninstall"),
    }).then((removed) => {
      selectionBar.sensitive = true;
      if (!removed) return;
      setSelecting(false);
      void reload();
    });
  });

  // Escape leaves selection mode, unless the search bar wants it first.
  const keys = new Gtk.EventControllerKey();
  keys.connect("key-pressed", (_controller, key) => {
    if (key !== Gdk.KEY_Escape || !selecting || searchBar.searchModeEnabled) return false;
    setSelecting(false);
    return true;
  });
  window.add_controller(keys);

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
