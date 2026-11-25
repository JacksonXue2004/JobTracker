import type { RequestHandler, CookieOptions } from "express";
import { emailInput, registration, loginInput, tokenInput, resetInput } from "@tracker/shared";
import { AuthService, sessionAge } from "../services/auth.js";
import { ApiError } from "../services/errors.js";
import type { Purpose } from "../repositories/auth.js";

function parse<T>(schema: { safeParse(input: unknown): { success: true; data: T } | { success: false } }, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) throw new ApiError(400, "INVALID_INPUT", "Check your email, password or link and try again.");
  return result.data;
}
export function controllers(service: AuthService, secure: boolean) {
  const cookie = secure ? "__Host-jt_session" : "jt_session";
  const options: CookieOptions = { httpOnly: true, sameSite: "lax", secure, path: "/" };
  const requestLink = (purpose: Purpose): RequestHandler => async (req, res) => {
    await service.requestLink(parse(emailInput, req.body).email, purpose);
    res.sendStatus(202);
  };
  return {
    register: async (req, res) => { await service.register(parse(registration, req.body)); res.sendStatus(202); },
    resend: requestLink("verification"),
    forgot: requestLink("reset"),
    verify: async (req, res) => { await service.verifyEmail(parse(tokenInput, req.body).token); res.sendStatus(204); },
    reset: async (req, res) => {
      const { token, password } = parse(resetInput, req.body);
      await service.resetPassword(token, password);
      res.sendStatus(204);
    },
    login: async (req, res) => {
      const { token, user } = await service.login(parse(loginInput, req.body));
      res.cookie(cookie, token, { ...options, maxAge: sessionAge }).json({ user });
    },
    me: async (req, res) => { res.json({ user: await service.current(req.cookies[cookie]) }); },
    logout: async (req, res) => {
      await service.logout(req.cookies[cookie]);
      res.clearCookie(cookie, options).sendStatus(204);
    }
  } satisfies Record<string, RequestHandler>;
}
