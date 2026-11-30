import Adw from "gi://Adw?version=1";
import GObject from "gi://GObject";
import Gtk from "gi://Gtk?version=4.0";
import { matches, SOURCE_LABELS, SOURCES, type App, type Filter } from "../core/model.ts";
import { loadApps } from "../gjs/catalog.ts";
import { detailsPage } from "./details.ts";
import { appIcon, errorMessage } from "./util.ts";

function appRow(app: App): Adw.ActionRow {
  // Markup is switched off before the text is set: descriptions often contain a bare "&".
  const row = new Adw.ActionRow({ useMarkup: false, subtitleLines: 1, activatable: true });
  row.title = app.name;
  row.subtitle = app.description;
  row.add_prefix(appIcon(app, 32));
  const source = new Gtk.Label({ label: SOURCE_LABELS[app.source], valign: Gtk.Align.CENTER });
  source.add_css_class("dim-label");
  source.add_css_class("caption");
  row.add_suffix(source);
  row.add_suffix(new Gtk.Image({ iconName: "go-next-symbolic" }));
  return row;
}

export function createWindow(application: Adw.Application): Adw.ApplicationWindow {
  let apps: App[] = [];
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

  const reload = async (): Promise<void> => {
    try {
      apps = await loadApps();
      list.remove_all();
      for (const app of apps) list.append(appRow(app));
      refilter();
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

  const refresh = new Gtk.Button({ iconName: "view-refresh-symbolic", tooltipText: "Refresh" });
  refresh.connect("clicked", () => void reload());

  const header = new Adw.HeaderBar({ titleWidget: title });
  header.pack_start(searchButton);
  header.pack_start(sources);
  header.pack_end(refresh);

  const listView = new Adw.ToolbarView({ content: stack });
  listView.add_top_bar(header);
  listView.add_top_bar(searchBar);

  const navigation = new Adw.NavigationView();
  navigation.add(new Adw.NavigationPage({ title: "Usher", child: listView }));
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

  void reload();
  return window;
}
