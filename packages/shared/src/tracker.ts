import { z } from "zod";

export const statuses = ["Saved", "Applied", "OA", "Interview", "Offer", "Rejected"] as const;
export type Status = typeof statuses[number];
export const rejectStages = ["Applied", "OA", "Interview"] as const;
export type RejectStage = typeof rejectStages[number];
export const transitions: Record<Status, readonly Status[]> = {
  Saved: ["Applied"], Applied: ["OA", "Interview", "Rejected"], OA: ["Interview", "Rejected"],
  Interview: ["Offer", "Rejected"], Offer: [], Rejected: []
};
export const groupInput = z.object({ name: z.string().trim().min(1).max(120), requestId: z.uuid() }).strict();
export const applicationInput = z.object({
  company: z.string().trim().min(1).max(200), title: z.string().trim().min(1).max(300),
  jd: z.string().min(1).max(200000).refine(value => !!value.trim(), "Enter a job description."),
  url: z.url({ protocol: /^https?$/ }).max(2048).optional(),
  requestId: z.uuid(), allowDuplicate: z.boolean().default(false)
}).strict();
export type ApplicationInput = z.infer<typeof applicationInput>;
export const transitionInput = z.object({
  status: z.enum(statuses), versionId: z.uuid().optional()
}).strict();
export type TransitionInput = z.infer<typeof transitionInput>;
export interface Group { id: string; name: string }
export interface Version { id: string; groupId: string; number: number; filename: string; uploadedAt: string }
export interface Snapshot { group: string; number: number; filename: string }
export interface Listing {
  id: string; company: string; title: string; status: Status; createdAt: string;
}
export interface Application extends Listing {
  source: "manual" | "extension" | "recommendation"; jd: string; url?: string;
  appliedAt?: string; rejectedAtStage?: RejectStage; resume?: Snapshot;
}
export interface Statistics { counts: Record<Status, number>; rejected: Record<RejectStage, number>; totalApplied: number; interviewed: number }
export const maxResumeBytes = 8 * 1024 * 1024;
