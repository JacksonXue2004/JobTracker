import mongoose from "mongoose";
import { hash } from "@node-rs/argon2";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { initIndexes } from "../apps/api/dist/repositories/auth.js";
import { initTracker, tables } from "../apps/api/dist/repositories/tracker.js";
import { save, transition } from "../apps/api/dist/services/applications.js";
import { createGroup, upload, deleteVersion } from "../apps/api/dist/services/resumes.js";

export const email = "demo@jobtracker.example";
const localPassword = "LocalDemo-Tracker24!";
const examples = [
  ["Alder Example Labs", "Backend Engineer", ["Applied", "Interview"]],
  ["Juniper Example Systems", "Platform Engineer", ["Applied", "Interview", "Offer"]],
  ["Elm Example Studio", "API Engineer", ["Applied", "OA", "Rejected"]],
  ["Cedar Example Works", "Data Engineer", ["Applied"]],
  ["Birch Example Tech", "Software Engineer", []],
  ["Aspen Example Cloud", "Infrastructure Engineer", ["Applied", "OA"]]
];

export async function seed(uri, password) {
  const local = /^mongodb:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(uri);
  if ((!local || process.env.NODE_ENV === "production") && (!password || password.length < 16 || password === localPassword))
    throw new Error("Set a private DEMO_PASSWORD of at least 16 characters.");
  await mongoose.connect(uri);
  try {
    await Promise.all([initIndexes(), initTracker()]);
    const users = mongoose.connection.db.collection("users");
    const now = new Date();
    const user = await users.findOneAndUpdate({ email, demoFixture: "portfolio-v1" }, { $setOnInsert: {
      passwordHash: await hash(password || localPassword, { memoryCost: 19456, timeCost: 2, parallelism: 1 }),
      verifiedAt: now, createdAt: now, updatedAt: now, sessionVersion: 0
    } }, { upsert: true, returnDocument: "after" });
    const token = randomUUID();
    const lock = await users.updateOne({ _id: user._id, $or: [{ seedUntil: { $exists: false } }, { seedUntil: { $lt: now } }] },
      { $set: { seedToken: token, seedUntil: new Date(+now + 300000) } });
    if (!lock.modifiedCount) throw new Error("Another seed is running. Retry in five minutes.");
    const owner = String(user._id);
    try {
      const group = await createGroup(owner, "Backend", "demo-backend");
      async function version(n) {
        const filename = "backend-v" + n + ".pdf";
        return upload(owner, group.id, "demo-v" + n, filename,
          await readFile(new URL("../demo/resumes/" + filename, import.meta.url)));
      }
      for (const [index, [company, title, steps]] of examples.entries()) {
        const result = await save(owner, { company, title, jd: "Build and maintain reliable services as a " + title + " at " + company + ".",
          requestId: "demo-job-" + index, allowDuplicate: false });
        if (!result.application) throw new Error("A matching demo job already exists under a different request.");
        let job = result.application;
        const path = ["Saved", ...steps];
        const current = path.indexOf(job.status);
        if (current < 0) continue;
        for (const status of path.slice(current + 1)) {
          const versionId = status === "Applied" ? await version(index === 0 ? 1 : 2) : undefined;
          job = await transition(owner, job.id, { status, versionId });
        }
      }
      await version(2);
      const previous = await tables().versions.findOne({ owner, uploadRequest: "demo-v1" });
      if (previous) await deleteVersion(owner, previous.id);
    } finally {
      await users.updateOne({ _id: user._id, seedToken: token }, { $unset: { seedToken: "", seedUntil: "" } });
    }
  } finally { await mongoose.disconnect(); }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await seed(process.env.MONGODB_URI ?? "mongodb://127.0.0.1:27017/job_tracker", process.env.DEMO_PASSWORD);
  console.log("Demo ready:", email);
}
