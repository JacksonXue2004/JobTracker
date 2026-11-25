import type { Request, Response, RequestHandler } from "express";
import { pipeline } from "node:stream/promises";
import { applicationInput, groupInput, transitionInput } from "@tracker/shared";
import { missing, job, publicJob } from "../repositories/tracker.js";
import * as jobs from "../services/applications.js";
import * as library from "../services/resumes.js";
import { ApiError } from "../services/errors.js";

export function parse<T>(schema: { safeParse(data: unknown): { success: true; data: T } | { success: false } }, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) throw new ApiError(400, "INVALID_INPUT", "Check the submitted fields and try again.");
  return result.data;
}
function filename(req: Request) {
  let name = "";
  try { name = decodeURIComponent(req.get("X-Filename") ?? ""); } catch { /* invalid URI encoding */ }
  if (!name || name.length > 255 || /[\\/\x00-\x1f\x7f]/.test(name)) throw new ApiError(400, "INVALID_INPUT", "Invalid filename.");
  return name;
}
const id = (req: Request) => String(req.params.id);
export function respondSave(res: Response, result: Awaited<ReturnType<typeof jobs.save>>) {
  if (result.duplicate) {
    res.status(409).json({ error: { code: "DUPLICATE", message: "Possible duplicate application." }, existing: result.duplicate });
  } else res.status(result.replay ? 200 : 201).json(result.application);
}
export const tracker = {
  list: async (_req, res) => { res.json(await jobs.listings(res.locals.account.id)); },
  detail: async (req, res) => { res.json(publicJob(await job(res.locals.account.id, id(req)))); },
  save: async (req, res) => {
    const result = await jobs.save(res.locals.account.id, parse(applicationInput, req.body));
    respondSave(res, result);
  },
  change: async (req, res) => { res.json(await jobs.transition(res.locals.account.id, id(req), parse(transitionInput, req.body))); },
  remove: async (req, res) => { await jobs.deleteJob(res.locals.account.id, id(req)); res.sendStatus(204); },
  resume: async (req, res) => {
    const row = await job(res.locals.account.id, id(req));
    if (!row.resume || !row.fileId || !row.mime) throw missing();
    res.attachment(row.resume.filename).type(row.mime).set("X-Content-Type-Options", "nosniff");
    if (row.mime === "application/pdf" && req.query.view === "1") {
      res.set("Content-Disposition", res.get("Content-Disposition")!.replace(/^attachment/, "inline"));
      res.set("Content-Security-Policy", "sandbox");
    }
    await pipeline(library.download(row.fileId), res);
  },
  groups: async (_req, res) => { res.json(await library.groups(res.locals.account.id)); },
  createGroup: async (req, res) => {
    const input = parse(groupInput, req.body);
    res.status(201).json(await library.createGroup(res.locals.account.id, input.name, input.requestId));
  },
  versions: async (req, res) => { res.json(await library.versions(res.locals.account.id, id(req))); },
  upload: async (req, res) => {
    const requestId = parse(groupInput.shape.requestId, req.get("Idempotency-Key"));
    if (!Buffer.isBuffer(req.body)) throw new ApiError(400, "INVALID_INPUT", "Upload the file as application/octet-stream.");
    const version = await library.upload(res.locals.account.id, id(req), requestId, filename(req), req.body);
    res.status(201).json({ id: version });
  },
  deleteVersion: async (req, res) => { await library.deleteVersion(res.locals.account.id, id(req)); res.sendStatus(204); },
  stats: async (_req, res) => { res.json(await jobs.stats(res.locals.account.id)); },
  deleteAccount: async (_req, res) => {
    await jobs.deleteAccount(res.locals.account.id, res.locals.account.email);
    res.clearCookie(res.locals.sessionCookie, { path: "/", httpOnly: true, sameSite: "lax", secure: res.locals.sessionCookie.startsWith("__Host-") });
    res.sendStatus(204);
  }
} satisfies Record<string, RequestHandler>;
