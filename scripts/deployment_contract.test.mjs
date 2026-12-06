import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const packageJsonUrl = new URL("../web/package.json", import.meta.url);
const environmentExampleUrl = new URL("../web/.env.example", import.meta.url);
const vercelConfigUrl = new URL("../vercel.json", import.meta.url);

test("production build regenerates and verifies derived evidence before compiling", async () => {
  const packageJson = JSON.parse(await readFile(packageJsonUrl, "utf8"));
  const stages = packageJson.scripts.build.split(/\s*&&\s*/u);

  assert.deepEqual(stages, [
    "npm run schemas:generate",
    "npm run schemas:check",
    "next build",
  ]);
});

test("production environment example declares every Murder authority boundary", async () => {
  const source = await readFile(environmentExampleUrl, "utf8");
  const declared = new Set(source.split(/\r?\n/u)
    .filter((line) => /^[A-Z][A-Z0-9_]*=/u.test(line))
    .map((line) => line.slice(0, line.indexOf("="))));

  assert.deepEqual(
    [
      "DATABASE_URL",
      "FORGE_ENGINE_ORIGIN",
      "MURDER_SIGNING_PRIVATE_KEY_PEM_BASE64",
      "MURDER_SIGNING_KEY_ID",
      "MURDER_SCRAMBLE_SECRET_HEX",
    ].filter((name) => !declared.has(name)),
    [],
  );
});

test("Python engine functions exclude presentation media from their bundles", async () => {
  const config = JSON.parse(await readFile(vercelConfigUrl, "utf8"));
  assert.deepEqual(Object.keys(config.functions), ["api/runtime.py"]);
  const excluded = config.functions["api/runtime.py"].excludeFiles;
  assert.equal(typeof excluded, "string", "api/runtime.py must declare excludeFiles");
  assert.match(excluded, /(?:^|[,{])media\/\*\*(?:[,}]|$)/u, "api/runtime.py must exclude media/**");
  assert.match(excluded, /(?:^|[,{])web\/\*\*(?:[,}]|$)/u, "api/runtime.py must exclude web/**");
});
