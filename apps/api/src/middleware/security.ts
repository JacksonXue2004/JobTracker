import type { RequestHandler, ErrorRequestHandler, Response } from "express";
import { ApiError } from "../services/errors.js";
import { digest } from "../services/auth.js";
import { incrementLimit } from "../repositories/auth.js";
import { emailInput, type ErrorResponse } from "@tracker/shared";

export const checkOrigin = (origin: string): RequestHandler => (req, _res, next) => {
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && req.get("origin") !== origin) throw new ApiError(403, "BAD_ORIGIN", "Request origin is not allowed.");
  next();
};
// Counts one more request for a key in the current 15-minute window and refuses it past the maximum.
async function charge(res: Response, key: string, max: number, emailKey?: string) {
  const windowMs = 15 * 60_000;
  const bucket = Math.floor(Date.now() / windowMs);
  const expiresAt = new Date((bucket + 1) * windowMs);
  if (await incrementLimit(digest(bucket + ":" + key), expiresAt, emailKey) > max) {
    res.set("Retry-After", String(Math.max(1, Math.ceil((expiresAt.getTime() - Date.now()) / 1000))));
    throw new ApiError(429, "RATE_LIMITED", "Too many attempts. Please try again later.");
  }
}
// req.ip is the visitor's address only when the app trusts the proxy in front of it (see createApp).
export const rateLimit: RequestHandler = async (req, res, next) => {
  await charge(res, "ip:" + req.ip, 100);
  const parsed = emailInput.safeParse({ email: req.body?.email });
  if (parsed.success) await charge(res, req.path + ":" + parsed.data.email, req.path === "/login" ? 12 : 5, digest(parsed.data.email));
  next();
};
// Caps how often one signed-in user may call an endpoint that does heavy work for them.
export const userLimit = (name: string, max: number): RequestHandler => async (_req, res, next) => {
  await charge(res, name + ":" + res.locals.account.id, max);
  next();
};
export const handleError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (res.headersSent) { _next(err); return; }
  let problem: ApiError;
  if (err instanceof ApiError) problem = err;
  else if (err?.type === "entity.too.large") problem = new ApiError(413, "TOO_LARGE", "The submitted content exceeds the size limit.");
  else if (err?.type === "entity.parse.failed") {
    problem = new ApiError(400, "INVALID_INPUT", "Invalid request body.");
  } else {
    console.error("Unexpected API failure", err?.name);
    problem = new ApiError(500, "INTERNAL", "The request could not be completed.");
  }
  const body: ErrorResponse = { error: { code: problem.code, message: problem.message } };
  res.status(problem.status).json(body);
};
