import { cp, mkdir, writeFile } from "node:fs/promises";
const api = new URL(process.env.RENDER_API_ORIGIN);
if (api.protocol !== "https:" || !api.hostname.endsWith(".onrender.com") || api.origin !== process.env.RENDER_API_ORIGIN)
  throw new Error("Use the exact HTTPS origin assigned to your Render API, without a trailing slash.");
const output = ".vercel/output";
await mkdir(output, { recursive: true });
await cp("apps/web/dist", output + "/static", { recursive: true });
await writeFile(output + "/config.json", JSON.stringify({version:3, routes:[
  {src:"^/api/(.*)$", dest:api.origin + "/api/$1"},
  {handle:"filesystem"},
  {src:"/.*", dest:"/index.html"}
]}, null, 2));
