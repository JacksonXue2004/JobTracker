import { randomUUID } from "node:crypto";
import mongoose, { Types, type ClientSession } from "mongoose";
import { fileTypeFromBuffer } from "file-type";
import * as compound from "cfb";
import { maxResumeBytes, type Version } from "@tracker/shared";
import { conflict, missing, mutate, tables } from "../repositories/tracker.js";
import { ApiError } from "./errors.js";
import { digest } from "./auth.js";
import { createHash } from "node:crypto";

export async function createGroup(owner: string, name: string, requestId: string) {
  const id = digest(owner + ":group:" + requestId);
  return mutate(owner, async session => {
    const groups = tables().groups;
    const previous = await groups.findOne({ _id: id, owner }, { session });
    if (previous && previous.name !== name) throw conflict();
    if (!previous) await groups.insertOne({ _id: id, owner, id, name, nextNumber: 0 }, { session });
    return { id, name };
  });
}
export function groups(owner: string) {
  return tables().groups.find({ owner }).project<{ id: string; name: string }>({ _id: 0, id: 1, name: 1 }).sort({ name: 1 }).toArray();
}
export async function versions(owner: string, groupId: string) {
  if (!await tables().groups.findOne({ _id: groupId, owner })) throw missing();
  return tables().versions.find({ owner, groupId }).project<Version>({ _id: 0, owner: 0, fileId: 0, mime: 0 }).sort({ number: -1 }).toArray();
}
async function detect(filename: string, bytes: Buffer) {
  const ext = filename.split(".").pop()?.toLowerCase();
  try {
    const type = await fileTypeFromBuffer(bytes);
    if (type && type.ext === ext && (ext === "pdf" || ext === "docx")) return type.mime;
    if (ext === "doc" && type?.ext === "cfb") {
      const tree = compound.read(bytes, { type: "buffer" });
      if (compound.find(tree, "/WordDocument")) return "application/msword";
    }
  } catch { /* Incomplete or malformed container. */ }
  throw new ApiError(415, "FILE_TYPE", "Choose a PDF, DOC or DOCX file with matching contents.");
}
export async function upload(owner: string, groupId: string, requestId: string, filename: string, bytes: Buffer) {
  if (bytes.length > maxResumeBytes) throw new ApiError(413, "TOO_LARGE", "Choose a file of 8 MiB or less.");
  const mime = await detect(filename, bytes);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return mutate(owner, async session => {
    const t = tables();
    const replay = await t.versions.findOne({ owner, uploadRequest: requestId }, { session });
    if (replay) {
      const file = await t.files.findOne({ _id: replay.fileId }, { session });
      if (file?.metadata.sha256 !== sha256 || replay.filename !== filename || replay.groupId !== groupId) throw conflict();
      return replay.id;
    }
    const group = await t.groups.findOneAndUpdate({ _id: groupId, owner }, { $inc: { nextNumber: 1 } }, { session, returnDocument: "after" });
    if (!group) throw missing();
    const previous = await t.files.findOneAndUpdate({ "metadata.owner": owner, "metadata.sha256": sha256 }, { $inc: { "metadata.refs": 1 } }, { session });
    const fileId = previous?._id ?? new Types.ObjectId();
    if (!previous) {
      const chunkSize = 255 * 1024;
      const chunks = [];
      for (let offset = 0; offset < bytes.length; offset += chunkSize) {
        chunks.push({ files_id: fileId, n: chunks.length, data: bytes.subarray(offset, offset + chunkSize) });
      }
      await t.chunks.insertMany(chunks, { session });
      await t.files.insertOne({ _id: fileId, filename, length: bytes.length, chunkSize, uploadDate: new Date(),
        metadata: { owner, sha256, refs: 1 } }, { session });
    }
    const id = randomUUID();
    await t.versions.insertOne({ _id: id, id, owner, groupId, fileId, mime, filename, uploadRequest: requestId,
      number: group.nextNumber, uploadedAt: new Date().toISOString() }, { session });
    return id;
  });
}
export async function releaseFile(owner: string, fileId: Types.ObjectId, session: ClientSession) {
  const t = tables();
  const file = await t.files.findOneAndUpdate({ _id: fileId, "metadata.owner": owner, "metadata.refs": { $gt: 0 } },
    { $inc: { "metadata.refs": -1 } }, { session, returnDocument: "after" });
  if (!file) throw new Error("Missing referenced file");
  if (!file.metadata.refs) {
    await t.chunks.deleteMany({ files_id: fileId }, { session });
    await t.files.deleteOne({ _id: fileId }, { session });
  }
}
export async function deleteVersion(owner: string, id: string) {
  await mutate(owner, async session => {
    const version = await tables().versions.findOneAndDelete({ _id: id, owner }, { session });
    if (!version) throw missing();
    await releaseFile(owner, version.fileId, session);
  });
}
export function download(fileId: Types.ObjectId) {
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db!, { bucketName: "resumes" }).openDownloadStream(fileId);
}
