import { readFile, readdir } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { build } from "esbuild";
import { chromium } from "playwright-core";
const split = process.argv[2] ?? "dev";
if (!["dev", "test"].includes(split)) throw Error("Choose dev or test.");
const folder = new URL(split + "/", import.meta.url);
const source = await build({
  entryPoints: ["src/extract.ts"],
  bundle: true,
  write: false,
  format: "iife",
  globalName: "JobParser",
  target: "chrome120",
});
const browser = await chromium.launch({
  channel: "chromium",
  executablePath: process.env.CHROME_BINARY,
});
const results = [];
// Ordered word pairs penalize missing sections and unrelated navigation or form text.
function pairs(text) {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const counts = new Map();
  for (let i = 1; i < words.length; i++) {
    const key = words[i - 1] + " " + words[i];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return { counts, n: Math.max(0, words.length - 1) };
}
function score(text, reference) {
  const actual = pairs(text),
    expected = pairs(reference);
  let common = 0;
  for (const [key, n] of expected.counts)
    common += Math.min(actual.counts.get(key) ?? 0, n);
  return {
    precision: common / (actual.n || 1),
    recall: common / (expected.n || 1),
  };
}
try {
  for (const name of (await readdir(folder)).sort()) {
    const item = JSON.parse(gunzipSync(await readFile(new URL(name, folder))));
    const page = await browser.newPage();
    await page.route("**/*", (route) =>
      route.request().isNavigationRequest()
        ? route.fulfill({ contentType: "text/html", body: item.html })
        : route.abort(),
    );
    await page.goto(item.url);
    await page.addScriptTag({ content: source.outputFiles[0].text });
    const got = await page.evaluate(() => JobParser.extract());
    const { precision, recall } = score(got.recognized, item.reference);
    const normalize = (s) =>
      s.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
    results.push({
      sample: name.replace(".json.gz", ""),
      company: normalize(got.company) === normalize(item.company),
      title: normalize(got.title) === normalize(item.title),
      jd: precision >= 0.95 && recall >= 0.95,
      precision: +precision.toFixed(3),
      recall: +recall.toFixed(3),
    });
    await page.close();
  }
} finally {
  await browser.close();
}
console.table(results);
for (const platform of ["greenhouse", "lever", "ashby"]) {
  const rows = results.filter((r) => r.sample.startsWith(platform));
  console.log(
    platform,
    rows.length,
    ...["company", "title", "jd"].map((k) => rows.filter((r) => r[k]).length),
    rows.filter((r) => r.company && r.title && r.jd).length,
  );
}
