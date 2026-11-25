import type { ErrorCode } from "@tracker/shared";
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: ErrorCode, message: string) { super(message); }
}
export const invalidLink = () => new ApiError(400, "INVALID_LINK", "This link has expired or has already been used.");
