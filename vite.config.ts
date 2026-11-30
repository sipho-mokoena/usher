import { defineConfig } from "vite-plus";

// gjs provides these at runtime, so they must never be bundled.
const runtimeModules = [/^gi:\/\//, /^resource:\/\//, /^system$/];

export default defineConfig({
  fmt: {},
  lint: {
    options: { typeAware: true, typeCheck: true },
  },
  test: {
    include: ["tests/**/*.test.ts"],
  },
  pack: {
    name: "app",
    platform: "neutral",
    format: "esm",
    dts: false,
    clean: true,
    deps: { neverBundle: runtimeModules },
    // The whole app is one file that `gjs -m` runs.
    entry: { usher: "src/main.ts" },
    outDir: "dist",
  },
  run: {
    cache: true,
    tasks: {
      "build:app": { command: "vp pack" },
    },
  },
});
