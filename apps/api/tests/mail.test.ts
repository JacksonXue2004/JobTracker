import { afterEach, expect, it, vi } from "vitest";
import { GmailMailer } from "../src/services/mail.js";
const credentials = { clientId: "client", clientSecret: "secret", refreshToken: "refresh" };
afterEach(() => vi.unstubAllGlobals());
it("sends a plain-text message over Gmail HTTPS using OAuth", async () => {
  const fetcher = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ access_token: "access" }))
    .mockResolvedValueOnce(Response.json({ id: "sent" }));
  vi.stubGlobal("fetch", fetcher);
  const link = "https://example.com/verify#token=test";
  await new GmailMailer(credentials).send("demo@example.com", "verification", link);
  const [url, options] = fetcher.mock.calls[1]!;
  expect(url).toBe("https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
  expect(options?.headers).toMatchObject({ Authorization: "Bearer access" });
  const message = Buffer.from(JSON.parse(String(options?.body)).raw, "base64url").toString();
  expect(message).toContain("To: demo@example.com\r\n");
  expect(message).toContain(link);
});
it("surfaces a provider failure without exposing credentials", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 429 })));
  await expect(new GmailMailer(credentials).send("demo@example.com", "reset", "link")).rejects.toMatchObject({ status: 503, code: "MAIL_UNAVAILABLE" });
});
