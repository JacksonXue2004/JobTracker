import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

const temp = resolve(".cache/test-tmp");
mkdirSync(temp, { recursive: true });
const require = createRequire(import.meta.url);
const cli = join(dirname(require.resolve("vitest/package.json")), "vitest.mjs");
const result = spawnSync(process.execPath, [cli, "run", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, TMP: temp, TEMP: temp, TMPDIR: temp }
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
