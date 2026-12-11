import { randomBytes, createHash } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import type { Account, Credentials } from "@tracker/shared";
import * as repo from "../repositories/auth.js";
import { mailUnavailable, type Mailer } from "./mail.js";
import { ApiError, invalidLink } from "./errors.js";

export const sessionAge = 7 * 24 * 3600_000;
const randomToken = () => randomBytes(32).toString("hex");
export const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const hashPassword = (password: string) => hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
const dummyHash = hashPassword(randomToken());
function issue(purpose: repo.Purpose) {
  const token = randomToken();
  const lifetime = purpose === "verification" ? 24 * 3600_000 : 30 * 60_000;
  return { token, challenge: { digest: digest(token), expiresAt: new Date(Date.now() + lifetime) } };
}
export class AuthService {
  constructor(private readonly mailer: Mailer, private readonly origin: string) {}
  private send(email: string, purpose: repo.Purpose, token: string) {
    const path = purpose === "verification" ? "/verify" : "/reset";
    return this.mailer.send(email, purpose, this.origin + path + "#token=" + token);
  }
  async register({ email, password }: Credentials) {
    // With no mail delivery set up nobody could verify, so refuse before storing anything.
    if (this.mailer.configured === false) throw mailUnavailable();
    const { token, challenge } = issue("verification");
    if (await repo.createUser(email, await hashPassword(password), challenge)) {
      // A failed send is answered like a sent one, as in requestLink: a 503 only for new addresses would
      // tell a caller which addresses already have accounts. The user can ask for a new link.
      try { await this.send(email, "verification", token); }
      catch { console.error("Account email delivery failed:", "verification"); }
    }
  }
  async requestLink(email: string, purpose: repo.Purpose) {
    const { token, challenge } = issue(purpose);
    if (await repo.replaceChallenge(email, purpose, challenge)) {
      // Preserve the same reply for registered and unknown addresses even during delivery outages.
      try { await this.send(email, purpose, token); }
      catch { console.error("Account email delivery failed:", purpose); }
    }
  }
  async verifyEmail(token: string) {
    if (!await repo.consumeChallenge("verification", digest(token))) throw invalidLink();
  }
  async resetPassword(token: string, password: string) {
    if (!await repo.consumeChallenge("reset", digest(token), await hashPassword(password))) throw invalidLink();
  }
  async login({ email, password }: Credentials) {
    const user = await repo.userByEmail(email);
    const matches = await verify(user?.passwordHash ?? await dummyHash, password);
    if (!user || !matches) throw new ApiError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");
    if (!user.verifiedAt) throw new ApiError(403, "UNVERIFIED", "Verify your email before signing in.");
    const token = randomToken();
    await repo.addSession(digest(token), user._id, user.sessionVersion, new Date(Date.now() + sessionAge));
    return { token, user: { id: String(user._id), email: user.email } };
  }
  async current(token?: string): Promise<Account> {
    const user = token && await repo.sessionOwner(digest(token));
    if (!user) throw new ApiError(401, "UNAUTHENTICATED", "Sign in to continue.");
    return { id: String(user._id), email: user.email };
  }
  async logout(token?: string) { if (token) await repo.revokeSession(digest(token)); }
}
