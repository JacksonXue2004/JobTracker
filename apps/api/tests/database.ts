import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";

export async function startDatabase() {
  const temp = resolve(".cache/test-tmp");
  await mkdir(temp, { recursive: true });
  // Scope temporary MongoDB files to this test worker. The library cleans its unique directory on stop.
  process.env.TMPDIR = temp;
  process.env.TEMP = temp;
  process.env.TMP = temp;
  return MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: {
    downloadDir: process.env.MONGOMS_DOWNLOAD_DIR ?? resolve(".cache/mongodb")
  } });
}
