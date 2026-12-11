import { extensionRouter } from "./routes/extension.js";
import express from "express";
import mongoose from "mongoose";
import { trackerRouter } from "./routes/tracker.js";
import cookieParser from "cookie-parser";
import { authRouter } from "./routes/auth.js";
import { AuthService } from "./services/auth.js";
import type { Mailer } from "./services/mail.js";
import { checkOrigin, handleError } from "./middleware/security.js";
import { ApiError } from "./services/errors.js";

export interface AppOptions {
  /** Express "trust proxy": true, a hop count, or proxy addresses. Unset trusts no proxy. */
  trustProxy?: boolean | number | string;
}
export function createApp(origin: string, mailer: Mailer, options: AppOptions = {}) {
  const app = express();
  app.disable("x-powered-by");
  // Behind a proxy every request arrives from the proxy's address; trusting it makes req.ip the
  // visitor's address from X-Forwarded-For, so the per-IP sign-in limit counts each visitor separately.
  if (options.trustProxy !== undefined) app.set("trust proxy", options.trustProxy);
  app.get("/healthz", (_req, res) => {
    res.set("Cache-Control", "no-store").sendStatus(mongoose.connection.readyState === 1 ? 200 : 503);
  });
  app.use((_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  const auth = new AuthService(mailer, origin);
  const secure = new URL(origin).protocol === "https:";
  app.use(cookieParser());
  app.use("/api/extension", extensionRouter(origin, auth, secure ? "__Host-jt_session" : "jt_session"));
  app.use(checkOrigin(origin));
  app.use("/api/auth", express.json({ limit: "8kb" }), authRouter(auth, secure));
  app.use("/api", trackerRouter(auth, secure));
  app.use(() => { throw new ApiError(404, "NOT_FOUND", "Endpoint not found."); });
  app.use(handleError);
  return app;
}
