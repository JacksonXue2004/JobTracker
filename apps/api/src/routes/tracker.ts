import { recommendationRouter } from "./recommendations.js";
import express from "express";
import { maxResumeBytes } from "@tracker/shared";
import { tracker } from "../controllers/tracker.js";
import type { AuthService } from "../services/auth.js";

export function trackerRouter(auth: AuthService, secure: boolean) {
  const r = express.Router();
  const cookie = secure ? "__Host-jt_session" : "jt_session";
  r.use(async (req, res, next) => {
    res.locals.account = await auth.current(req.cookies[cookie]);
    res.locals.sessionCookie = cookie;
    next();
  });
  r.use("/recommendations/rank", express.json({limit:"12mb"}));
  r.use(express.json({limit:"2mb"}));
  r.use("/recommendations",recommendationRouter());
  r.get("/applications", tracker.list);
  r.post("/applications", tracker.save);
  r.get("/applications/:id", tracker.detail);
  r.delete("/applications/:id", tracker.remove);
  r.post("/applications/:id/transitions", tracker.change);
  r.get("/applications/:id/resume", tracker.resume);
  r.get("/resume-groups", tracker.groups);
  r.post("/resume-groups", tracker.createGroup);
  r.get("/resume-groups/:id/versions", tracker.versions);
  r.post("/resume-groups/:id/versions", express.raw({ type: "application/octet-stream", limit: maxResumeBytes, inflate: false }), tracker.upload);
  r.delete("/resume-versions/:id", tracker.deleteVersion);
  r.get("/stats", tracker.stats);
  r.delete("/account", tracker.deleteAccount);
  return r;
}
