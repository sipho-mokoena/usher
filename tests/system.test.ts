import { describe, expect, test } from "vite-plus/test";
import { gjs } from "./gjs/run.ts";

// These run the real system-facing code under gjs, against a throwaway home directory.

test("the catalog lists visible apps and works out where each came from", () => {
  expect(gjs("catalog").result).toEqual([
    {
      id: "image.desktop",
      name: "Image",
      source: "appimage",
      installation: null,
      packageName: null,
    },
    {
      id: "local-tool.desktop",
      name: "Local Tool",
      source: "local",
      installation: null,
      packageName: null,
    },
    {
      id: "org.example.Flat.desktop",
      name: "Flat",
      source: "flatpak",
      installation: "user",
      packageName: "org.example.Flat",
    },
    {
      id: "org.example.System.desktop",
      name: "System",
      source: "system",
      installation: null,
      packageName: null,
    },
  ]);
});

describe("removal", () => {
  test("trashing moves the launcher to the trash and skips files that are already gone", () => {
    expect(gjs("trash").result).toEqual({ stillThere: false, inTrash: true });
  });

  test("a failing command reports what it printed on stderr", () => {
    expect(gjs("failingCommand").result).toEqual({ error: "nope" });
  });
});

describe("autostart", () => {
  test("turning it on copies the launcher, turning it off removes the copy", () => {
    expect(gjs("autostart").result).toEqual({
      before: false,
      on: true,
      keepsExec: true,
      off: false,
      entryLeftBehind: false,
    });
  });

  test("an app the system starts at login is switched off with an override, not a deletion", () => {
    expect(gjs("autostartSystemWide").result).toEqual({
      before: true,
      off: false,
      overridden: true,
      onAgain: true,
    });
  });
});
