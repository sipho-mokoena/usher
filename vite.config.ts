import { defineConfig } from "vite-plus";

// gjs provides these at runtime, so they must never be bundled.
const runtimeModules = [/^gi:\/\//, /^resource:\/\//, /^system$/];

const common = {
  platform: "neutral",
  format: "esm",
  dts: false,
  clean: true,
  deps: { neverBundle: runtimeModules },
} as const;

export default defineConfig({
  fmt: {},
  lint: {
    options: { typeAware: true, typeCheck: true },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    testTimeout: 30_000,
  },
  pack: [
    // Scenarios that touch the real system run under `gjs`, which cannot read TypeScript.
    { ...common, name: "gjs-fixtures", entry: ["tests/gjs/scenarios.ts"], outDir: ".tmp/gjs" },
    // The whole app is one file that `gjs -m` runs.
    { ...common, name: "app", entry: { usher: "src/main.ts" }, outDir: "dist" },
  ],
  run: {
    cache: true,
    tasks: {
      "build:app": { command: "vp pack -F app" },
    },
  },
});
