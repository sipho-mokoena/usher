import { spawnSync } from "node:child_process";

/** Bundle the gjs scenarios once per test run. */
export default function setup(): void {
  const result = spawnSync("node_modules/.bin/vp", ["pack", "-F", "gjs-fixtures"], {
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`could not bundle the gjs scenarios:\n${result.stdout}\n${result.stderr}`);
  }
}
