import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Bundled x402 dependencies come from node_modules, including any private
// copies of ws. Check the files npm actually selected for the release.
const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));
const expected = read("package.json").dependencies.ws;
// `npm run` sets npm_execpath; GitHub Actions invokes this file with bare `node`.
const npmCli = process.env.npm_execpath;
const [pack] = JSON.parse(execFileSync(
  npmCli ? process.execPath : "npm",
  npmCli
    ? [npmCli, "pack", "--dry-run", "--ignore-scripts", "--json"]
    : ["pack", "--dry-run", "--ignore-scripts", "--json"],
  { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
));
for (const name of ["viem", "ws"]) {
  const suffix = `node_modules/${name}/package.json`;
  const manifests = pack.files.filter(({ path }) => path === suffix || path.endsWith("/" + suffix));
  assert.ok(manifests.length > 0, `Expected ${name} in the x402 bundle`);
  for (const { path } of manifests) {
    const pkg = read(path);
    assert.equal(pkg.name, name, path);
    // npm disregards a dependency's overrides when someone else installs it.
    // viem's own exact requirement must therefore select the patched ws too.
    const version = name === "ws" ? pkg.version : pkg.dependencies.ws;
    assert.equal(version, expected, `Expected ws ${expected} at ${path}; check the pin and run npm ci`);
  }
}
