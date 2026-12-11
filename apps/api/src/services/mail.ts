import type { Purpose } from "../repositories/auth.js";
import { ApiError } from "./errors.js";

export interface Mailer {
  send(to: string, purpose: Purpose, link: string): Promise<void>;
  /** False when no delivery is set up at all, so every send would fail. */
  readonly configured?: boolean;
}
export const mailUnavailable = () => new ApiError(503, "MAIL_UNAVAILABLE", "Email delivery is temporarily unavailable. Please try again later.");
export class GmailMailer implements Mailer {
  constructor(private readonly credentials: { clientId?: string; clientSecret?: string; refreshToken?: string }) {}
  get configured() {
    const { clientId, clientSecret, refreshToken } = this.credentials;
    return Boolean(clientId && clientSecret && refreshToken);
  }
  async send(to: string, purpose: Purpose, link: string) {
    const { clientId, clientSecret, refreshToken } = this.credentials;
    const failure = mailUnavailable();
    if (!clientId || !clientSecret || !refreshToken) throw failure;
    try {
      const response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", signal: AbortSignal.timeout(15000),
        body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" })
      });
      if (!response.ok) throw failure;
      const { access_token } = await response.json() as { access_token?: string };
      if (!access_token) throw failure;
      const subject = purpose === "verification" ? "Verify your Job Tracker email" : "Reset your Job Tracker password";
      const raw = Buffer.from(["To: " + to, "Subject: " + subject, "MIME-Version: 1.0",
        "Content-Type: text/plain; charset=UTF-8", "", subject + ":", link, "",
        "If you did not request this, you can ignore this email."].join("\r\n")).toString("base64url");
      const sent = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
        method: "POST", signal: AbortSignal.timeout(15000),
        headers: { Authorization: "Bearer " + access_token, "Content-Type": "application/json" }, body: JSON.stringify({ raw })
      });
      if (!sent.ok) throw failure;
    } catch { throw failure; }
  }
}
