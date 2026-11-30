import { describe, expect, test } from "vite-plus/test";
import {
  appImagePath,
  classify,
  formatSize,
  matches,
  sortApps,
  type DesktopEntry,
} from "../src/core/model.ts";

const HOME = "/home/ada";

function entry(overrides: Partial<DesktopEntry>): DesktopEntry {
  return {
    id: "org.example.App.desktop",
    path: "/usr/share/applications/org.example.App.desktop",
    name: "Example",
    description: "An example",
    exec: "example %U",
    icon: "org.example.App",
    flatpakId: null,
    snapName: null,
    appImage: false,
    ...overrides,
  };
}

describe("classify", () => {
  test("a desktop file under /usr is a system package", () => {
    expect(classify(entry({}), HOME)).toMatchObject({ source: "system", packageName: null });
  });

  test("a system-wide flatpak export", () => {
    const app = classify(
      entry({
        path: "/var/lib/flatpak/exports/share/applications/org.example.App.desktop",
        flatpakId: "org.example.App",
      }),
      HOME,
    );
    expect(app).toMatchObject({
      source: "flatpak",
      packageName: "org.example.App",
      installation: "system",
    });
  });

  test("a per-user flatpak export without the X-Flatpak key falls back to the file id", () => {
    const app = classify(
      entry({
        path: `${HOME}/.local/share/flatpak/exports/share/applications/org.example.App.desktop`,
      }),
      HOME,
    );
    expect(app).toMatchObject({
      source: "flatpak",
      packageName: "org.example.App",
      installation: "user",
    });
  });

  test("a snap", () => {
    const app = classify(
      entry({
        id: "firefox_firefox.desktop",
        path: "/var/lib/snapd/desktop/applications/firefox_firefox.desktop",
      }),
      HOME,
    );
    expect(app).toMatchObject({ source: "snap", packageName: "firefox" });
  });

  test("an AppImage launcher in the home directory is an AppImage, not a local launcher", () => {
    const app = classify(
      entry({
        path: `${HOME}/.local/share/applications/tool.desktop`,
        exec: `${HOME}/Apps/Tool.AppImage %U`,
      }),
      HOME,
    );
    expect(app.source).toBe("appimage");
  });

  test("a hand-written launcher in the home directory", () => {
    const app = classify(
      entry({ path: `${HOME}/.local/share/applications/tool.desktop`, exec: "/opt/tool/run" }),
      HOME,
    );
    expect(app.source).toBe("local");
  });

  test("a home directory that is only a prefix of the path does not count", () => {
    const app = classify(entry({ path: "/home/adam/.local/share/applications/x.desktop" }), HOME);
    expect(app.source).toBe("system");
  });
});

describe("appImagePath", () => {
  test.each([
    ["/opt/Tool.AppImage %U", "/opt/Tool.AppImage"],
    ['"/opt/My Tool.AppImage" --flag', "/opt/My Tool.AppImage"],
    ["/opt/My\\ Tool.appimage", "/opt/My Tool.appimage"],
    ["env FOO=1 tool", null],
    ["/opt/Tool.AppImageLauncher", null],
  ])("%s -> %s", (exec, expected) => {
    expect(appImagePath(exec)).toBe(expected);
  });
});

describe("matches", () => {
  const app = classify(entry({ name: "Text Editor", description: "Edit text files" }), HOME);

  test("an empty query matches everything", () => {
    expect(matches(app, { query: "  ", source: null })).toBe(true);
  });

  test("every word must appear, in any field, ignoring case", () => {
    expect(matches(app, { query: "EDITOR files", source: null })).toBe(true);
    expect(matches(app, { query: "editor spreadsheet", source: null })).toBe(false);
    expect(matches(app, { query: "org.example", source: null })).toBe(true);
  });

  test("the source filter applies on top of the query", () => {
    expect(matches(app, { query: "editor", source: "system" })).toBe(true);
    expect(matches(app, { query: "editor", source: "flatpak" })).toBe(false);
  });
});

describe("sortApps", () => {
  test("by name ignores case and does not mutate its input", () => {
    const apps = ["zed", "Alpha", "beta"].map((name) => classify(entry({ name }), HOME));
    expect(sortApps(apps, "name").map((app) => app.name)).toEqual(["Alpha", "beta", "zed"]);
    expect(apps.map((app) => app.name)).toEqual(["zed", "Alpha", "beta"]);
  });

  test("by size puts the largest first and apps of unknown size last", () => {
    const sized = (name: string, size: number | null) => ({
      ...classify(entry({ name }), HOME),
      size,
    });
    const apps = [sized("unknown", null), sized("small", 10), sized("big", 5000), sized("b", 10)];
    expect(sortApps(apps, "size").map((app) => app.name)).toEqual(["big", "b", "small", "unknown"]);
  });
});

test.each([
  [512, "512 bytes"],
  [1536, "1.5 kB"],
  [441_300_000, "441.3 MB"],
  [999_990_000, "1.0 GB"],
  [3_000_000_000, "3.0 GB"],
])("formatSize(%d) = %s", (bytes, expected) => {
  expect(formatSize(bytes)).toBe(expected);
});
