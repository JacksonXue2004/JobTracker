import type { ErrorCode, ErrorResponse, AccountResponse } from "@tracker/shared";
export class RequestFailure extends Error {
  constructor(message: string, readonly code?: ErrorCode) { super(message); }
}
export async function request(path: string, payload?: object): Promise<Response> {
  let response: Response;
  try {
    response = await fetch("/api/auth/" + path, {
      method: payload ? "POST" : "GET", credentials: "same-origin", signal: AbortSignal.timeout(75000),
      headers: payload ? { "Content-Type": "application/json" } : {}, body: payload ? JSON.stringify(payload) : undefined
    });
  } catch { throw new RequestFailure("Connection interrupted. Check your connection and try again."); }
  if (!response.ok) {
    const body = await response.json().catch(() => null) as ErrorResponse | null;
    throw new RequestFailure(body?.error?.message ?? "Service unavailable. Please try again.", body?.error?.code);
  }
  return response;
}
export const currentAccount = async () => (await (await request("me")).json() as AccountResponse).user;
