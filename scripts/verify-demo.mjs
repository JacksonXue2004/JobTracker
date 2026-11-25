import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { once } from "node:events";
import mongoose from "mongoose";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { seed, email } from "./seed-demo.mjs";
import { createApp } from "../apps/api/dist/app.js";
import { tables } from "../apps/api/dist/repositories/tracker.js";

const temp = resolve(".cache/test-tmp");
await mkdir(temp, {recursive:true});
process.env.TMPDIR = process.env.TEMP = process.env.TMP = temp;
const db = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { downloadDir: process.env.MONGOMS_DOWNLOAD_DIR ?? resolve(".cache/mongodb") } });
const uri = db.getUri("demo_test");
const password = "IntegrationTest-Tracker24!";
let server;
try {
  let previous;
  for (let i = 0; i < 2; i++) {
    await seed(uri, password);
    await mongoose.connect(uri);
    const t = tables();
    const state = await Promise.all([t.jobs, t.events, t.groups, t.versions, t.files].map(c => c.find({}).sort({_id:1}).toArray()));
    if (previous) assert.deepEqual(state, previous);
    previous = state;
    assert.equal(state[0].length, 6);
    assert.deepEqual(state[3].map(v => v.number), [2]);
    await mongoose.disconnect();
  }
  await mongoose.connect(uri);
  const hero = await tables().jobs.findOne({status:"Interview"});
  assert.equal(hero.resume.number, 1);
  const origin = "http://localhost:5173";
  server = createApp(origin, {send: async () => { throw new Error("Unexpected email"); }}).listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  const login = await fetch(base + "/api/auth/login", {method:"POST", headers:{origin, "content-type":"application/json"}, body:JSON.stringify({email,password})});
  assert.equal(login.status, 200);
  const res = await fetch(base + "/api/applications/" + hero.id + "/resume", {headers:{cookie:login.headers.get("set-cookie").split(";")[0]}});
  assert.equal(res.status, 200);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), await readFile("demo/resumes/backend-v1.pdf"));
  console.log("Verified two identical seed runs, library v2 and authenticated v1 PDF download.");
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect();
  await db.stop();
}
