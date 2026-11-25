import { z } from "zod";
import { applicationInput } from "./tracker.js";

export const extensionId = "fmdoemjgfjchbfpemomedddalejngnkk";
export const extensionOrigin = "chrome-extension://" + extensionId;
export const extensionCallback =
  "https://" + extensionId + ".chromiumapp.org/connect";
export const authorizeInput = z
  .object({
    redirectUri: z.literal(extensionCallback),
    challenge: z.string().regex(/^[\w-]{43}$/),
    state: z.string().uuid(),
  })
  .strict();
export const exchangeInput = z
  .object({
    redirectUri: z.literal(extensionCallback),
    verifier: z.string().regex(/^[\w-]{43,128}$/),
    code: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();
export const captureFields = ["company", "title", "jd"] as const;
const outcome = z.enum(["accepted", "corrected", "filled", "selected", "page"]);
export const captureInfo = z
  .object({
    platform: z.enum(["greenhouse", "lever", "ashby", "generic"]),
    mode: z.enum(["recognized", "page", "selection"]),
    detected: z
      .object({ company: z.boolean(), title: z.boolean(), jd: z.boolean() })
      .strict(),
    edited: z
      .object({ company: z.boolean(), title: z.boolean(), jd: z.boolean() })
      .strict(),
    fields: z
      .object({ company: outcome, title: outcome, jd: outcome })
      .strict(),
  })
  .strict();
export type CaptureInfo = z.infer<typeof captureInfo>;
export const extensionSave = applicationInput.extend({ capture: captureInfo });
