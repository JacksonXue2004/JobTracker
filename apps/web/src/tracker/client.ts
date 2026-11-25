import type { Group, Listing, Statistics, Version } from "@tracker/shared";

export interface Duplicate { id: string; title: string; company: string }
export class TrackerError extends Error {
  constructor(message: string, readonly existing?: Duplicate) { super(message); }
}
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  let reply: Response;
  try { reply = await fetch("/api/" + path, { ...init, credentials: "same-origin", signal: AbortSignal.timeout(75000) }); }
  catch { throw new TrackerError("Connection interrupted. Try again with the same details."); }
  if (!reply.ok) {
    if (reply.status === 401) { location.replace("/"); throw new TrackerError("Your session has ended."); }
    const body = await reply.json().catch(() => null);
    throw new TrackerError(body?.error?.message ?? "The request failed. Please try again.", body?.existing);
  }
  return reply.status === 204 ? undefined as T : reply.json();
}
export const post = <T,>(path: string, data: object) => api<T>(path, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data)
});
export interface LibraryGroup extends Group { versions: Version[] }
export interface Data { jobs: Listing[]; library: LibraryGroup[]; stats: Statistics }
export async function loadData(): Promise<Data> {
  const [jobs, groups, stats] = await Promise.all([api<Listing[]>("applications"), api<Group[]>("resume-groups"), api<Statistics>("stats")]);
  const library = await Promise.all(groups.map(async group => ({ ...group, versions: await api<Version[]>("resume-groups/" + group.id + "/versions") })));
  return { jobs, library, stats };
}
export type Run = (action: () => Promise<void>) => Promise<void>;
export function date(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));
}
