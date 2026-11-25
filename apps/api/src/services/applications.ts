import { extensionOwner } from "./extension.js";
import type { CaptureInfo } from "@tracker/shared";
import { randomUUID } from "node:crypto";
import mongoose, { Types } from "mongoose";
import { transitions, type ApplicationInput, type TransitionInput, type RejectStage, type Statistics, type Listing } from "@tracker/shared";
import { conflict, job, missing, mutate, publicJob, tables } from "../repositories/tracker.js";
import { digest } from "./auth.js";
import { ApiError } from "./errors.js";
import { releaseFile } from "./resumes.js";

function normalized(value: string) { return value.normalize("NFKC").replace(/\s+/gu, ""); }
export async function save(owner: string, input: ApplicationInput, origin?: { capture: CaptureInfo; token: string } | "recommendation") {
  const { company, title, url, jd, requestId, allowDuplicate } = input;
  const extension = typeof origin === "object" ? origin : undefined;
  const source = extension ? "extension" as const : origin === "recommendation" ? "recommendation" as const : "manual" as const;
  const contents = [company, title, jd, url];
  const payload = digest(JSON.stringify(extension ? [...contents, "extension", extension.capture] : source === "recommendation" ? [...contents, source] : contents));
  const fingerprint = digest(JSON.stringify([normalized(title), normalized(jd)]));
  return mutate(owner, async session => {
    const t = tables();
    if (extension) await extensionOwner(extension.token, session);
    const receipt = await t.receipts.findOne({ owner, requestId }, { session });
    if (receipt) {
      if (receipt.fingerprint !== payload) throw conflict();
      return { application: publicJob(await job(owner, receipt.jobId, session)), replay: true };
    }
    if (!allowDuplicate) {
      const existing = await t.jobs.findOne({ owner, fingerprint }, { session, projection: { id: 1, company: 1, title: 1, _id: 0 } });
      if (existing) return { duplicate: { id: existing.id, company: existing.company, title: existing.title } };
    }
    const id = randomUUID();
    const at = new Date();
    const row = { _id: id, id, owner, company, title, jd, ...(url && { url }), fingerprint,
      status: "Saved" as const, source, createdAt: at.toISOString() };
    await t.jobs.insertOne(row, { session });
    await t.receipts.insertOne({ _id: randomUUID(), owner, requestId, jobId: id, fingerprint: payload }, { session });
    await t.events.insertOne({ _id: randomUUID(), owner, jobId: id, kind: "created", source: row.source, ...(extension && { capture: extension.capture }), to: "Saved", at }, { session });
    return { application: publicJob(row), replay: false };
  });
}
export function listings(owner: string) {
  return tables().jobs.find({ owner }).project<Listing>({ _id: 0, id: 1, title: 1, company: 1, status: 1, createdAt: 1 }).sort({ createdAt: -1 }).toArray();
}
export async function transition(owner: string, id: string, { status, versionId }: TransitionInput) {
  return mutate(owner, async session => {
    const t = tables();
    const row = await job(owner, id, session);
    const from = row.status;
    if (!transitions[from].includes(status)) throw new ApiError(409, "INVALID_TRANSITION", "Cannot move from " + from + " to " + status + ".");
    if (status === "Applied") {
      if (!versionId) throw new ApiError(400, "INVALID_INPUT", "Select the resume version you submitted.");
      const version = await t.versions.findOne({ _id: versionId, owner }, { session });
      if (!version) throw missing();
      const group = await t.groups.findOne({ _id: version.groupId, owner }, { session });
      if (!group) throw missing();
      const increment = await t.files.updateOne({ _id: version.fileId, "metadata.owner": owner }, { $inc: { "metadata.refs": 1 } }, { session });
      if (!increment.matchedCount) throw new Error("Missing version file");
      row.fileId = version.fileId;
      row.mime = version.mime;
      row.resume = { group: group.name, number: version.number, filename: version.filename };
      row.appliedAt = new Date().toISOString();
    } else if (versionId) throw new ApiError(400, "INVALID_INPUT", "Select a resume only when applying.");
    if (status === "Rejected") row.rejectedAtStage = from as RejectStage;
    row.status = status;
    await t.jobs.replaceOne({ _id: id, owner }, row, { session });
    await t.events.insertOne({ _id: randomUUID(), owner, jobId: id, kind: "transition", from, to: status, source: row.source, at: new Date() }, { session });
    return publicJob(row);
  });
}
export async function deleteJob(owner: string, id: string) {
  await mutate(owner, async session => {
    const row = await tables().jobs.findOneAndDelete({ _id: id, owner }, { session });
    if (!row) throw missing();
    if (row.fileId) await releaseFile(owner, row.fileId, session);
  });
}
export async function stats(owner: string): Promise<Statistics> {
  const counts = { Saved: 0, Applied: 0, OA: 0, Interview: 0, Offer: 0, Rejected: 0 };
  const rejected = { Applied: 0, OA: 0, Interview: 0 };
  const rows = await tables().jobs.aggregate<{ _id: { status: keyof typeof counts; stage?: RejectStage }; n: number }>([
    { $match: { owner } }, { $group: { _id: { status: "$status", stage: "$rejectedAtStage" }, n: { $sum: 1 } } }
  ]).toArray();
  let totalApplied = 0;
  for (const { _id, n } of rows) {
    counts[_id.status] += n;
    if (_id.status !== "Saved") totalApplied += n;
    if (_id.stage) rejected[_id.stage] += n;
  }
  return { counts, rejected, totalApplied, interviewed: counts.Interview + counts.Offer + rejected.Interview };
}
export async function deleteAccount(owner: string, email: string) {
  await mutate(owner, async session => {
    const t = tables();
    const files = t.files.find({ "metadata.owner": owner }, { projection: { _id: 1 }, session });
    for await (const file of files) await t.chunks.deleteMany({ files_id: file._id }, { session });
    await t.files.deleteMany({ "metadata.owner": owner }, { session });
    await t.jobs.deleteMany({ owner }, { session });
    await t.groups.deleteMany({ owner }, { session });
    await t.versions.deleteMany({ owner }, { session });
    await t.events.deleteMany({ owner }, { session });
    await t.receipts.deleteMany({ owner }, { session });
    const db = mongoose.connection.db!;
    const userId = new Types.ObjectId(owner);
    await db.collection("extensionCredentials").deleteMany({ owner }, { session });
    await db.collection("sessions").deleteMany({ userId }, { session });
    await db.collection<{ _id: string }>("authlimits").deleteMany({ emailKey: digest(email) }, { session });
    await db.collection("users").deleteOne({ _id: userId }, { session });
  });
}
