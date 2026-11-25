import { Router } from "express";
import { controllers } from "../controllers/auth.js";
import { AuthService } from "../services/auth.js";
import { rateLimit } from "../middleware/security.js";

export function authRouter(service: AuthService, secure: boolean) {
  const router = Router();
  const c = controllers(service, secure);
  router.get("/me", c.me);
  router.post("/logout", c.logout);
  router.post("/register", rateLimit, c.register);
  router.post("/resend-verification", rateLimit, c.resend);
  router.post("/forgot-password", rateLimit, c.forgot);
  router.post("/verify-email", rateLimit, c.verify);
  router.post("/reset-password", rateLimit, c.reset);
  router.post("/login", rateLimit, c.login);
  return router;
}
