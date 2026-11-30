import { describe, expect, test } from "vite-plus/test";
import type { App } from "../src/core/model.ts";
import {
  flatpakKey,
  parseAptSimulation,
  parseDpkgSearch,
  parseDpkgStatus,
  parseFlatpakList,
  parseSize,
  planRemoval,
  planRemovals,
} from "../src/core/packages.ts";

function app(overrides: Partial<App>): App {
  return {
    id: "x.desktop",
    name: "X",
    description: "",
    icon: null,
    desktopFile: "/usr/share/applications/x.desktop",
    exec: "x",
    source: "system",
    packageName: null,
    installation: null,
    version: null,
    size: null,
    ...overrides,
  };
}

test("parseFlatpakList keys apps by installation, so the same id can be installed twice", () => {
  const parsed = parseFlatpakList(
    "org.a.A\t1.2\t441.3\u00a0MB\tsystem\norg.a.A\t1.3\t440.0 MB\tuser\norg.b.B\t\t13.1 kB\tuser\n",
  );
  expect(parsed.get(flatpakKey("system", "org.a.A"))).toEqual({
    version: "1.2",
    size: 441_300_000,
  });
  expect(parsed.get(flatpakKey("user", "org.a.A"))).toEqual({ version: "1.3", size: 440_000_000 });
  expect(parsed.get(flatpakKey("user", "org.b.B"))).toEqual({ version: null, size: 13_100 });
  expect(parsed.size).toBe(3);
});

test("parseDpkgSearch maps paths to their first owner and drops the architecture", () => {
  const parsed = parseDpkgSearch(
    [
      "gnome-calculator: /usr/share/applications/org.gnome.Calculator.desktop",
      "libfoo:amd64, libfoo:i386: /usr/share/applications/foo.desktop",
      "diversion by other from: /usr/share/applications/bar.desktop",
      "",
    ].join("\n"),
  );
  expect(Object.fromEntries(parsed)).toEqual({
    "/usr/share/applications/org.gnome.Calculator.desktop": "gnome-calculator",
    "/usr/share/applications/foo.desktop": "libfoo",
  });
});

test("parseDpkgStatus converts the installed size from KiB to bytes", () => {
  const parsed = parseDpkgStatus("vim\t2:9.1\t4096\nodd\t1.0\t\n");
  expect(parsed.get("vim")).toEqual({ version: "2:9.1", size: 4096 * 1024 });
  expect(parsed.get("odd")).toEqual({ version: "1.0", size: null });
});

test.each([
  ["441.3 MB", 441_300_000],
  ["1,5 GB", 1_500_000_000],
  ["12 bytes", 12],
  ["", null],
  ["big", null],
])("parseSize(%j) = %s", (text, expected) => {
  expect(parseSize(text)).toBe(expected);
});

test("parseAptSimulation lists every package that would go", () => {
  const output = [
    "Reading package lists...",
    "The following packages will be REMOVED:",
    "  nemo nemo-fileroller",
    "Remv nemo-fileroller [6.4.0]",
    "Remv nemo [6.4.5]",
  ].join("\n");
  expect(parseAptSimulation(output)).toEqual(["nemo-fileroller", "nemo"]);
});

describe("planRemoval", () => {
  test("a flatpak is removed from the installation it lives in", () => {
    expect(
      planRemoval(app({ source: "flatpak", packageName: "org.a.A", installation: "user" })),
    ).toEqual({
      kind: "command",
      argv: ["flatpak", "uninstall", "--noninteractive", "--user", "org.a.A"],
      simulate: null,
    });
  });

  test("a flatpak can take its data with it", () => {
    const removal = planRemoval(app({ source: "flatpak", packageName: "org.a.A" }), {
      deleteData: true,
    });
    expect(removal).toMatchObject({
      argv: ["flatpak", "uninstall", "--noninteractive", "--system", "--delete-data", "org.a.A"],
    });
  });

  test("a system package is simulated first, then removed with authorisation", () => {
    expect(planRemoval(app({ packageName: "vim" }))).toEqual({
      kind: "command",
      argv: ["pkexec", "apt-get", "remove", "-y", "vim"],
      simulate: ["apt-get", "-s", "remove", "vim"],
    });
  });

  test("a system app with no known package cannot be removed", () => {
    expect(planRemoval(app({}))).toBeNull();
  });

  test("an AppImage goes to the trash together with its launcher", () => {
    const desktopFile = "/home/ada/.local/share/applications/tool.desktop";
    expect(
      planRemoval(app({ source: "appimage", desktopFile, exec: "/home/ada/Tool.AppImage %U" })),
    ).toEqual({ kind: "trash", paths: ["/home/ada/Tool.AppImage", desktopFile] });
  });

  test("a local launcher only loses its desktop file", () => {
    const desktopFile = "/home/ada/.local/share/applications/tool.desktop";
    expect(planRemoval(app({ source: "local", desktopFile }))).toEqual({
      kind: "trash",
      paths: [desktopFile],
    });
  });
});

describe("planRemovals", () => {
  const vim = app({ id: "vim.desktop", packageName: "vim" });
  const gvim = app({ id: "gvim.desktop", packageName: "vim" });
  const calc = app({ id: "calc.desktop", packageName: "gnome-calculator" });
  const userFlat = app({ source: "flatpak", packageName: "org.a.A", installation: "user" });
  const systemFlat = app({ source: "flatpak", packageName: "org.b.B", installation: "system" });
  const local = app({ source: "local", desktopFile: "/home/ada/a.desktop" });
  const orphan = app({ id: "orphan.desktop" });

  test("system packages share one command and one dry run, without duplicates", () => {
    expect(planRemovals([vim, gvim, calc]).removals).toEqual([
      {
        kind: "command",
        argv: ["pkexec", "apt-get", "remove", "-y", "vim", "gnome-calculator"],
        simulate: ["apt-get", "-s", "remove", "vim", "gnome-calculator"],
      },
    ]);
  });

  test("flatpaks are batched per installation, and trashed files go together at the end", () => {
    const plan = planRemovals([local, userFlat, systemFlat, calc], { deleteData: true });
    expect(
      plan.removals.map((removal) => (removal.kind === "command" ? removal.argv : removal.paths)),
    ).toEqual([
      ["flatpak", "uninstall", "--noninteractive", "--user", "--delete-data", "org.a.A"],
      ["flatpak", "uninstall", "--noninteractive", "--system", "--delete-data", "org.b.B"],
      ["pkexec", "apt-get", "remove", "-y", "gnome-calculator"],
      ["/home/ada/a.desktop"],
    ]);
  });

  test("apps with no known way out are reported, not dropped silently", () => {
    const plan = planRemovals([orphan, calc]);
    expect(plan.skipped).toEqual([orphan]);
    expect(plan.removable).toEqual([calc]);
  });

  test("nothing to do", () => {
    expect(planRemovals([orphan])).toEqual({ removals: [], removable: [], skipped: [orphan] });
  });
});
