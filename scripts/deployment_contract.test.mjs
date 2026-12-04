import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const packageJsonUrl = new URL("../web/package.json", import.meta.url);

test("production build regenerates and verifies derived evidence before compiling", async () => {
  const packageJson = JSON.parse(await readFile(packageJsonUrl, "utf8"));
  const stages = packageJson.scripts.build.split(/\s*&&\s*/u);

  assert.deepEqual(stages, [
    "npm run schemas:generate",
    "npm run schemas:check",
    "next build",
  ]);
});
