import mongoose, { Types, type ClientSession } from "mongoose";
import type { Application, Group, Version, Status, CaptureInfo } from "@tracker/shared";
import { ApiError } from "../services/errors.js";

interface Owned { _id: string; owner: string }
interface JobRow extends Owned, Application { fingerprint: string; fileId?: Types.ObjectId; mime?: string }
interface GroupRow extends Owned, Group { nextNumber: number }
interface VersionRow extends Owned, Version { uploadRequest: string; fileId: Types.ObjectId; mime: string }
interface FileRow {
  _id: Types.ObjectId; length: number; chunkSize: number; uploadDate: Date; filename: string;
  metadata: { owner: string; sha256: string; refs: number };
}
interface Chunk { files_id: Types.ObjectId; n: number; data: Buffer }
interface Receipt extends Owned { requestId: string; fingerprint: string; jobId: string }
interface Event extends Owned { capture?: CaptureInfo; jobId: string; kind: "created" | "transition"; from?: Status; to: Status; source: Application["source"]; at: Date }

export function tables() {
  const db = mongoose.connection.db!;
  return {
    jobs: db.collection<JobRow>("applications"), groups: db.collection<GroupRow>("resumeGroups"),
    versions: db.collection<VersionRow>("resumeVersions"), receipts: db.collection<Receipt>("saveRequests"),
    events: db.collection<Event>("jobEvents"), files: db.collection<FileRow>("resumes.files"),
    chunks: db.collection<Chunk>("resumes.chunks")
  };
}
export async function initTracker() {
  const t = tables();
  await Promise.all([
    t.jobs.createIndex({ owner: 1, fingerprint: 1 }), t.groups.createIndex({ owner: 1 }),
    // The job list sorts newest first, and the stats only count by status, so neither has to load whole
    // applications (each can carry a JD of up to 200,000 characters).
    t.jobs.createIndex({ owner: 1, createdAt: -1 }), t.jobs.createIndex({ owner: 1, status: 1, rejectedAtStage: 1 }),
    t.versions.createIndex({ owner: 1, groupId: 1, number: 1 }, { unique: true }),
    t.receipts.createIndex({ owner: 1, requestId: 1 }, { unique: true }), t.events.createIndex({ owner: 1, at: 1 }),
    t.files.createIndex({ "metadata.owner": 1, "metadata.sha256": 1 }, { unique: true }),
    t.files.createIndex({ filename: 1, uploadDate: 1 }), t.chunks.createIndex({ files_id: 1, n: 1 }, { unique: true })
  ]);
}
// Every mutation, including account removal, first writes the same per-user fence.
// MongoDB retries write conflicts with a fresh snapshot, including concurrent first saves.
export async function mutate<T>(owner: string, action: (session: ClientSession) => Promise<T>) {
  return mongoose.connection.transaction(async session => {
    const active = await mongoose.connection.db!.collection("users").updateOne(
      { _id: new Types.ObjectId(owner) }, { $inc: { writeFence: 1 } }, { session });
    if (!active.matchedCount) throw new ApiError(401, "UNAUTHENTICATED", "Sign in to continue.");
    return action(session);
  }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
}
export const missing = () => new ApiError(404, "NOT_FOUND", "This item could not be found.");
export const conflict = () => new ApiError(409, "CONFLICT", "This request ID was already used with different details.");
export function publicJob(row: JobRow): Application {
  const { _id, owner, fingerprint, fileId, mime, ...job } = row;
  return job;
}
export async function job(owner: string, id: string, session?: ClientSession) {
  const row = await tables().jobs.findOne({ _id: id, owner }, { session });
  if (!row) throw missing();
  return row;
}
