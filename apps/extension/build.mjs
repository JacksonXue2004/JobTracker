import { build } from "esbuild";
import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
const origin = new URL(process.env.WEB_ORIGIN ?? "http://localhost:5173");
if (
  origin.protocol !== "https:" &&
  !(
    origin.protocol === "http:" &&
    ["localhost", "127.0.0.1"].includes(origin.hostname)
  )
)
  throw Error("Use HTTPS or a loopback origin.");
const manifest = JSON.parse(await readFile("manifest.json", "utf8"));
manifest.host_permissions = [origin.origin + "/*"];
await mkdir("dist", { recursive: true });
await Promise.all([
  build({
    entryPoints: ["src/worker.ts", "src/popup.ts"],
    bundle: true,
    outdir: "dist",
    target: "chrome120",
    define: { TRACKER_ORIGIN: JSON.stringify(origin.origin) },
  }),
  writeFile("dist/manifest.json", JSON.stringify(manifest, null, 2)),
  copyFile("popup.html", "dist/popup.html"),
  copyFile("popup.css", "dist/popup.css"),
]);
