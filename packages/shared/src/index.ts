import { z } from "zod";

const email = z.string().trim().max(254).pipe(z.email()).transform(value => value.toLowerCase());
export const newPassword = z.string().min(12, "Use at least 12 characters.").max(128);
export const emailInput = z.object({ email }).strict();
export const registration = emailInput.extend({ password: newPassword });
export const loginInput = emailInput.extend({ password: z.string().min(1).max(128) });
export const tokenInput = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export const resetInput = tokenInput.extend({ password: newPassword });
export type Credentials = z.infer<typeof loginInput>;
export interface Account { id: string; email: string }
export interface AccountResponse { user: Account }
export type ErrorCode = "INVALID_INPUT" | "INVALID_CREDENTIALS" | "UNVERIFIED" | "INVALID_LINK" | "UNAUTHENTICATED" | "BAD_ORIGIN" | "RATE_LIMITED" | "MAIL_UNAVAILABLE" | "INTERNAL" | "NOT_FOUND" | "CONFLICT" | "DUPLICATE" | "INVALID_TRANSITION" | "FILE_TYPE" | "TOO_LARGE";
export * from "./tracker.js";
export * from "./recommendations.js";
export * from "./extension.js";
export interface ErrorResponse { error: { code: ErrorCode; message: string } }
