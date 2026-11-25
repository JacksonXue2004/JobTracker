import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";

// Development database only. Keep its data between runs; bind to loopback.
const dbPath = resolve(".local/mongodb");
await mkdir(dbPath, { recursive: true });
const db = await MongoMemoryReplSet.create({
  binary: { downloadDir: process.env.MONGOMS_DOWNLOAD_DIR ?? resolve(".cache/mongodb") },
  instanceOpts: [{ dbPath, port: 27017 }],
  replSet: { count: 1, name: "jobtracker", ip: "127.0.0.1" }
});
console.log("Local development database:", db.getUri("job_tracker"));
console.log("Leave this terminal open while running the API. Ctrl+C stops the database.");
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await db.stop({ doCleanup: false });
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
