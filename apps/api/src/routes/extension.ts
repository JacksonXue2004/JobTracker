import express from "express";
import {
  authorizeInput,
  exchangeInput,
  extensionOrigin,
  extensionSave,
} from "@tracker/shared";
import { checkOrigin } from "../middleware/security.js";
import {
  authorize,
  exchange,
  extensionOwner,
  disconnect,
} from "../services/extension.js";
import { ApiError } from "../services/errors.js";
import { save } from "../services/applications.js";
import type { AuthService } from "../services/auth.js";
import { respondSave } from "../controllers/tracker.js";

export function extensionRouter(
  origin: string,
  auth: AuthService,
  cookie: string,
) {
  const r = express.Router();
  r.use(express.json({ limit: "2mb" }));
  r.post("/authorize", checkOrigin(origin), async (req, res) => {
    const input = authorizeInput.safeParse(req.body);
    if (!input.success)
      throw new ApiError(
        400,
        "INVALID_INPUT",
        "Invalid extension connection request.",
      );
    const account = await auth.current(req.cookies[cookie]);
    const code = await authorize(
      account.id,
      req.cookies[cookie],
      input.data.challenge,
    );
    const redirect = new URL(input.data.redirectUri);
    redirect.search = new URLSearchParams({
      code,
      state: input.data.state,
    }).toString();
    res.json({ redirect: redirect.href });
  });
  r.use(checkOrigin(extensionOrigin));
  r.post("/token", async (req, res) => {
    const input = exchangeInput.safeParse(req.body);
    if (!input.success)
      throw new ApiError(
        400,
        "INVALID_INPUT",
        "Invalid authorization code or verifier.",
      );
    res.json(await exchange(input.data.code, input.data.verifier));
  });
  r.use((req, res, next) => {
    const token = /^Bearer ([a-f0-9]{64})$/.exec(
      req.get("Authorization") ?? "",
    )?.[1];
    if (!token)
      throw new ApiError(
        401,
        "UNAUTHENTICATED",
        "Connect your Job Tracker account.",
      );
    res.locals.token = token;
    next();
  });
  r.post("/applications", async (req, res) => {
    const owner = await extensionOwner(res.locals.token);
    const input = extensionSave.safeParse(req.body);
    if (!input.success)
      throw new ApiError(
        400,
        "INVALID_INPUT",
        "Check the company, title, description and URL.",
      );
    const { capture, ...data } = input.data;
    respondSave(
      res,
      await save(owner, data, { capture, token: res.locals.token }),
    );
  });
  r.delete("/session", async (_req, res) => {
    await disconnect(res.locals.token);
    res.sendStatus(204);
  });
  return r;
}
